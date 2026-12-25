import workerPath from "tesseract.js/dist/worker.min.js?url";
import corePath from "tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url";
import { cleanGray } from "@/utils/pictureClean";
import { readPicture, rowsOf, secretBoxes, plainRows, type PictureRead, type SeenWord } from "@/utils/pictureDetails";
import { readUpiLink } from "@/utils/moneyDetails";

/**
 * A photo of a passbook, a cheque, a card or a PAN → its fields, and the photo itself made small enough to be kept. All of it happens on this device:
 * no part of the photo and no word of it is sent anywhere (owner's bank papers; the free AI keys would let their maker use them). The reader
 * (Tesseract, Apache-2.0; about 6 MB with its English) is fetched when the first photo is read, and the browser keeps it.
 */

const READS = 1800, KEEPS = 1600, ROOM = 640_000, PATIENCE = 60_000, RESTS = 90_000;

// ── The photo ─────────────────────────────────────────────────────────────────────

/** Drawn upright (as the camera meant it) on a canvas; where it was taken goes with the rest of the file's notes. */
async function drawn(file: Blob, side: number): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await new Promise<void>((yes, no) => { img.onload = () => yes(); img.onerror = () => no(new Error("not a picture")); });
    const w = img.naturalWidth, h = img.naturalHeight, by = Math.min(1, side / Math.max(w, h));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * by)); c.height = Math.max(1, Math.round(h * by));
    const x = c.getContext("2d", { willReadFrequently: true })!;
    x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
    x.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally { URL.revokeObjectURL(url); }
}

const jpeg = (c: HTMLCanvasElement, q: number): Promise<Blob> => new Promise((yes, no) => c.toBlob((b) => (b ? yes(b) : no(new Error("no picture"))), "image/jpeg", q));

/** As good as it can be within what one document holds. */
export async function toKeep(c: HTMLCanvasElement): Promise<Uint8Array> {
  let from = c;
  for (let side = KEEPS; ; side = Math.round(side * 0.8)) {
    if (Math.max(from.width, from.height) > side) {
      const by = side / Math.max(c.width, c.height), small = document.createElement("canvas");
      small.width = Math.round(c.width * by); small.height = Math.round(c.height * by);
      const x = small.getContext("2d")!;
      x.imageSmoothingQuality = "high"; x.drawImage(c, 0, 0, small.width, small.height);
      from = small;
    }
    for (const q of [0.84, 0.72, 0.6]) { const b = await jpeg(from, q); if (b.size <= ROOM || (side < 500 && q === 0.6)) return new Uint8Array(await b.arrayBuffer()); }
  }
}

const turned = (c: HTMLCanvasElement, quarter: 1 | 3): HTMLCanvasElement => {
  const t = document.createElement("canvas");
  t.width = c.height; t.height = c.width;
  const x = t.getContext("2d", { willReadFrequently: true })!;
  x.translate(t.width / 2, t.height / 2); x.rotate((quarter * Math.PI) / 2); x.drawImage(c, -c.width / 2, -c.height / 2);
  return t;
};

function grayOf(c: HTMLCanvasElement): Uint8Array {
  const { data } = c.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height), out = new Uint8Array(c.width * c.height);
  for (let i = 0; i < out.length; i++) out[i] = (data[i * 4] * 77 + data[i * 4 + 1] * 150 + data[i * 4 + 2] * 29) >> 8;
  return out;
}
/** The plainest picture there is: a head and the points. Nothing has to be packed and unpacked again. */
const asFile = (g: Uint8Array, w: number, h: number): Blob => new Blob([`P5\n${w} ${h}\n255\n`, g as BlobPart]);

// ── The reader ────────────────────────────────────────────────────────────────────

type Reader = Awaited<ReturnType<typeof import("tesseract.js")["createWorker"]>>;
let reader: Promise<Reader> | null = null;
let resting: ReturnType<typeof setTimeout> | undefined;
const stop = () => { const was = reader; reader = null; void was?.then((r) => r.terminate()).catch(() => undefined); };

function getReader(): Promise<Reader> {
  clearTimeout(resting);
  return (reader ??= (async () => {
    const { createWorker, PSM } = await import("tesseract.js");
    const w = await createWorker("eng", 1, { workerPath, corePath, workerBlobURL: false, langPath: "/dts-money/read/1", gzip: true });
    await w.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
    return w;
  })().catch((e) => { reader = null; throw e; }));
}
/** The photo is being chosen: by the time it is there, so is the reader. */
export const warmReader = (): void => { void getReader().then(rest, () => undefined); };
const rest = () => { clearTimeout(resting); resting = setTimeout(stop, RESTS); };

async function wordsIn(r: Reader, g: Uint8Array, w: number, h: number): Promise<{ words: SeenWord[]; rows: string[] }> {
  const { data } = await r.recognize(asFile(g, w, h) as never, {}, { text: false, blocks: true });
  const lines = (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines));
  const slopes = lines.filter((l) => l.baseline.x1 - l.baseline.x0 > w / 8).map((l) => (l.baseline.y1 - l.baseline.y0) / (l.baseline.x1 - l.baseline.x0)).sort((a, b) => a - b);
  const words = lines.flatMap((l) => l.words.filter((q) => q.confidence > 20).map((q) => ({ text: q.text, ...q.bbox })));
  return { words, rows: rowsOf(words, slopes[slopes.length >> 1] ?? 0) };
}

async function qrIn(c: HTMLCanvasElement): Promise<string> {
  const Detector = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => { detect: (c: HTMLCanvasElement) => Promise<{ rawValue: string }[]> } }).BarcodeDetector;
  if (!Detector) return "";
  try { return (await new Detector({ formats: ["qr_code"] }).detect(c)).map((x) => x.rawValue).find((v) => /^upi:/i.test(v)) ?? ""; } catch { return ""; }
}

/** The page draws once more before the next piece of work. */
const breathe = () => new Promise<void>((done) => setTimeout(done, 30));

export interface TakenPhoto extends PictureRead {
  /** The photo as it will be kept: upright, small, and with a CVV covered. */
  photo: Uint8Array;
  /** Something in it was covered. */
  covered: boolean;
  /** Every row as it was read, for a detail with rows of its own. */
  rows: string;
  /** The reader did not come or did not work here: the photo is there, the fields have to be typed. */
  failed: boolean;
}

const EMPTY: PictureRead = { drafts: [], leftOut: [], unsure: [] };

export async function takePhoto(file: Blob, gone: () => boolean): Promise<TakenPhoto> {
  let c = await drawn(file, READS), read = EMPTY, rows = "", failed = false;
  const boxes: SeenWord[] = [], late = Date.now() + PATIENCE;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const upi = readUpiLink(await qrIn(c));
    const tooLate = new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error("too slow")), PATIENCE); });
    await Promise.race([tooLate, (async () => {
      const r = await getReader();
      const look = async (from: HTMLCanvasElement) => {
        const g = grayOf(from), seen: string[][] = [], found: SeenWord[] = [];
        let best = EMPTY;
        for (const way of ["raw", "dark", "light"] as const) {
          if (gone() || Date.now() > late || (way === "light" && best.drafts.length)) break;
          await breathe();
          const one = await wordsIn(r, way === "raw" ? g : cleanGray(g, from.width, from.height, way === "light"), from.width, from.height);
          seen.push(one.rows); found.push(...one.words);
          best = readPicture(seen);
        }
        return { best, seen, found };
      };
      let hit = await look(c);
      // Nothing at all: the phone may have been held on its side.
      if (!hit.best.drafts.length && !upi) for (const quarter of [1, 3] as const) {
        if (gone() || Date.now() > late) break;
        const t = turned(c, quarter), next = await look(t);
        if (next.best.drafts.length) { hit = next; c = t; break; }
      }
      read = hit.best; rows = plainRows(hit.seen); boxes.push(...secretBoxes(hit.found));
    })()]);
    if (upi) read = { ...read, drafts: [upi, ...read.drafts.filter((d) => d.kind !== "upi")], unsure: read.unsure.filter((u) => !u.startsWith("upi.")) };
  } catch { failed = true; stop(); } finally { clearTimeout(timer); if (reader) rest(); }
  const x = c.getContext("2d")!;
  x.fillStyle = "#111";
  for (const b of boxes) { const by = (b.y1 - b.y0) * 0.35; x.fillRect(b.x0 - by, b.y0 - by, b.x1 - b.x0 + by * 2, b.y1 - b.y0 + by * 2); }
  return { ...read, rows, failed, covered: boxes.length > 0, photo: await toKeep(c) };
}
