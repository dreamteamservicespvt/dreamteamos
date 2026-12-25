import type { Asking, Told } from "@/services/pageReader";
import { plainRows, readPicture, secretsIn, type Patch, type PictureRead } from "@/utils/pictureDetails";
import { readUpiLink } from "@/utils/moneyDetails";
import type { ReadPage } from "@/utils/textInPicture";

/**
 * A photo of a passbook, a cheque, a card, a PAN, an Aadhaar … → its fields, and the photo itself made small enough to be kept. All of it happens on this
 * device: no part of the photo and no word of it is sent anywhere (owner's papers; the free AI keys would let their maker use them). The reader
 * (`pageReader`, about 16 MB) is fetched before the first photo is read, and the phone keeps it.
 */

const READS = 1800, KEEPS = 1600, ROOM = 640_000, RESTS = 90_000;
/** Nothing heard for so long: it does not work on this phone. The reader itself may take longer to come than a line to be read. */
const COMES_MS = 60_000, SILENCE_MS = 40_000;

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
    x.imageSmoothingQuality = "high"; x.drawImage(img, 0, 0, c.width, c.height);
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

/** Set upright. Its paper is put straight again: whatever is drawn on it afterwards (the patch over a CVV) stands where the reader saw it. */
export const turned = (c: HTMLCanvasElement, quarters: 1 | 2 | 3): HTMLCanvasElement => {
  const t = document.createElement("canvas");
  [t.width, t.height] = quarters === 2 ? [c.width, c.height] : [c.height, c.width];
  const x = t.getContext("2d")!;
  x.translate(t.width / 2, t.height / 2); x.rotate((quarters * Math.PI) / 2); x.drawImage(c, -c.width / 2, -c.height / 2);
  x.setTransform(1, 0, 0, 1, 0, 0);
  return t;
};

export function cover(c: HTMLCanvasElement, patches: Patch[]): void {
  const x = c.getContext("2d")!;
  // 2026-12-25: on a photo taken sideways the paper was still turned from `turned`, the patch went elsewhere, and the CVV stood open in the kept photo.
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.fillStyle = "#111";
  for (const p of patches) { x.beginPath(); p.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.closePath(); x.fill(); }
}

// ── The reader ────────────────────────────────────────────────────────────────────

/** `coming`: how much of the reader is here, 0–1. `line`: the corners of one more line that was read, 0–1 of the photo. */
export type HowFar = { coming: number } | { line: [number, number][]; done: number; of: number };
interface Job { tell: (how: HowFar) => void; yes: (page: ReadPage | null) => void; no: (e: Error) => void }
interface Reader { read: (pic: { data: Uint8ClampedArray; w: number; h: number }, tell: Job["tell"], gone: () => boolean) => Promise<ReadPage | null>; stop: () => void }
let reader: Reader | null = null, busy = 0, resting: ReturnType<typeof setTimeout> | undefined;
/** Its memory is given back a while after the last photo; its files stay on the phone. */
const rest = () => { clearTimeout(resting); resting = setTimeout(() => { if (!busy) reader?.stop(); }, RESTS); };

function getReader(): Reader {
  if (reader) return reader;
  const worker = new Worker(new URL("./pageReader.ts", import.meta.url), { type: "module" });
  const jobs = new Map<number, Job>();
  let ready = false, coming = 0, ids = 0, silence: ReturnType<typeof setTimeout> | undefined;
  const heard = () => { clearTimeout(silence); if (!ready || jobs.size) silence = setTimeout(stop, ready ? SILENCE_MS : COMES_MS); };
  const stop = () => {
    clearTimeout(silence); worker.terminate();
    if (reader === me) reader = null;
    jobs.forEach((j) => j.no(new Error("the reader is gone"))); jobs.clear();
  };
  worker.onerror = stop;
  worker.onmessage = ({ data }: MessageEvent<Told>) => {
    if ("failed" in data) { stop(); return; }
    if ("ready" in data) ready = true;
    else if ("coming" in data) { coming = data.coming; jobs.forEach((j) => j.tell({ coming })); }
    else {
      const job = jobs.get(data.id);
      if ("page" in data) { jobs.delete(data.id); job?.yes(data.page); } else job?.tell(data);
    }
    heard();
  };
  const post = (what: Asking, move: Transferable[] = []) => worker.postMessage(what, move);
  const me: Reader = {
    stop,
    read: (pic, tell, gone) => new Promise((yes, no) => {
      const id = ++ids, watch = setInterval(() => { if (gone()) { clearInterval(watch); post({ stop: id }); } }, 300);
      const over = <T,>(then: (v: T) => void) => (v: T) => { clearInterval(watch); then(v); };
      jobs.set(id, { tell, yes: over(yes), no: over(no) });
      if (!ready) tell({ coming });
      post({ id, pic }, [pic.data.buffer]);
      heard();
    }),
  };
  heard();
  return (reader = me);
}
/** Somebody is about to take a photo: by the time it is there, so is the reader. */
export function warmReader(): void { try { getReader(); rest(); } catch { /* takePhoto says so */ } }
/** The same, only because the screen was opened: not on a connection that is paid by the megabyte or is slow. */
export function warmReaderQuietly(): void {
  const line = (navigator as unknown as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (!line?.saveData && !/2g|3g/.test(line?.effectiveType ?? "")) warmReader();
}

async function qrIn(c: HTMLCanvasElement): Promise<string> {
  const Detector = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => { detect: (c: HTMLCanvasElement) => Promise<{ rawValue: string }[]> } }).BarcodeDetector;
  if (!Detector) return "";
  try { return (await new Detector({ formats: ["qr_code"] }).detect(c)).map((x) => x.rawValue).find((v) => /^upi:/i.test(v)) ?? ""; } catch { return ""; }
}

export interface TakenPhoto extends PictureRead {
  /** The photo as it will be kept: upright, small, and with a CVV covered. */
  photo: Uint8Array;
  /** The CVV was found and covered (a lone number that may be something else is covered too, and not said). */
  covered: boolean;
  /** The side of a card with the CVV, and none was found to cover. */
  missed: boolean;
  /** Every row as it was read, for a detail with rows of its own. */
  rows: string;
  /** The reader did not come or did not work here: the photo is there, the fields have to be typed. */
  failed: boolean;
}

const EMPTY: PictureRead = { drafts: [], leftOut: [], unsure: [] };

export async function takePhoto(file: Blob, gone: () => boolean, tell: (how: HowFar) => void = () => undefined): Promise<TakenPhoto> {
  let c = await drawn(file, READS), read = EMPTY, rows = "", failed = false, covered = false, missed = false;
  busy++;
  try {
    const upi = readUpiLink(await qrIn(c));
    const { data, width: w, height: h } = c.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height);
    const page = await getReader().read({ data, w, h }, tell, gone);
    if (page) {
      if (page.quarters) c = turned(c, page.quarters);
      read = readPicture(page.lines); rows = plainRows(page.lines);
      const secrets = secretsIn(page.lines);
      cover(c, secrets.patches); covered = secrets.sure; missed = secrets.missed;
    } else failed = !gone();
    if (upi) read = { ...read, drafts: [upi, ...read.drafts.filter((d) => d.kind !== "upi")], unsure: read.unsure.filter((u) => !u.startsWith("upi.")) };
  } catch { failed = true; } finally { busy--; rest(); }
  return { ...read, rows, failed, covered, missed, photo: await toKeep(c) };
}
