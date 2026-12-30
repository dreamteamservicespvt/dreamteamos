/**
 * The new ID card, drawn on a canvas (2026-12-30). One drawing serves the 3D page, the profile, the
 * picture and the PDF, so all of them are the same card (as `certificateArt` does; html2canvas drew
 * the old card differently from the screen).
 *
 * Measured from the owner's final Canva template, 638 × 1063 (54 × 90 mm). Names of any length must
 * fit: a text first gets smaller, then takes two lines, and only then gets smaller again.
 */
import "@fontsource/arimo/latin-700.css";
import "@fontsource/archivo/latin-500.css";
import "@fontsource/archivo/latin-600.css";
import "@fontsource/archivo/latin-700.css";
import QRCode from "qrcode";
import { code128Bars, QUIET_ZONE } from "@/utils/code128";
import { cardScanUrl, type PublicIdCard } from "@/utils/publicIdCard";
import { prettyDate } from "@/utils/idCard";

/** The template's own size: every number below is in these units. */
export const CARD_ART = { w: 638, h: 1063, radius: 26 } as const;
/** Printed size, the template's shape at the width of a badge holder. */
export const CARD_ART_MM = { width: 54, height: 90 } as const;

/** Printed on every card, so fixed here and not read from Settings: a card cannot change after printing. */
const RETURN_TO = ["50-6-23, Vishnalayam", "Street, Jagannaickpur,", "Kakinada 533002"];
export const RETURN_PHONE = "99599 35203";
export const RETURN_SITE = "thedreamteamservices.com";

const INK = "#0E0E12";
const PURPLE = "#4B35B4";
const LABEL = "#54535A";
const BOLD = (px: number) => `700 ${px}px Arimo, Arial, Helvetica, sans-serif`;
const TEXT = (px: number, weight = 500) => `${weight} ${px}px Archivo, Arial, sans-serif`;

/** The middle of the photo, which name and role stand under. */
const MIDDLE = 318.7;

type Ctx = CanvasRenderingContext2D;
export type CardFace = Pick<PublicIdCard, "employeeId" | "code" | "name" | "role" | "photoUrl" | "joiningDate" | "phone" | "emergencyPhone" | "city">;

const pictures = new Map<string, Promise<HTMLImageElement | null>>();
/**
 * A picture, once. `crossOrigin` so the card can also be downloaded; a photo host that does not allow
 * that still has to show on screen, so it is tried again without.
 */
function picture(src: string): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  const load = (cors: boolean) => new Promise<HTMLImageElement | null>((done) => {
    const img = new Image();
    if (cors) img.crossOrigin = "anonymous";
    img.onload = () => done(img);
    img.onerror = () => done(null);
    img.src = src;
  });
  let kept = pictures.get(src);
  if (!kept) {
    kept = load(true).then((img) => img ?? load(false));
    pictures.set(src, kept);
    // One that did not come is asked for again next time.
    void kept.then((img) => { if (!img) pictures.delete(src); });
  }
  return kept;
}

let fonts: Promise<unknown> | null = null;
/** Not longer than 4 seconds: a card in the phone's own letters is better than no card. */
function cardFonts(): Promise<unknown> {
  return (fonts ??= Promise.race([
    Promise.all([BOLD(57), TEXT(28), TEXT(28, 600), TEXT(28, 700)].map((f) => document.fonts?.load(f).catch(() => []))),
    new Promise((r) => setTimeout(r, 4000)),
  ]));
}

/**
 * How a text fits a box: one line if it stays readable, else two: as many words as fit on the
 * first line, the rest under it, as on the printed cards.
 * `width` measures at 100 px, so this has no canvas in it and can be tested.
 */
export function fitText(
  text: string,
  width: (t: string) => number,
  box: { max: number; oneLineMin: number; twoLineMax: number; min: number; w: number },
): { lines: string[]; size: number } {
  const sizeFor = (t: string) => (box.w / Math.max(1, width(t))) * 100;
  const one = sizeFor(text);
  const words = text.split(" ");
  if (one >= box.oneLineMin || words.length === 1) return { lines: [text], size: Math.min(box.max, one) };
  let best = { lines: [text], size: 0 };
  // From the fullest first line down. A little smaller is fine if more words stay on that line.
  for (let i = words.length - 1; i > 0; i--) {
    const lines = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
    const size = Math.min(...lines.map(sizeFor));
    if (size >= box.twoLineMax * 0.9) return { lines, size: Math.min(box.twoLineMax, size) };
    if (size > best.size) best = { lines, size };
  }
  return { lines: best.lines, size: Math.max(box.min, Math.min(box.twoLineMax, best.size)) };
}

function fitted(c: Ctx, text: string, box: Parameters<typeof fitText>[2]) {
  c.font = BOLD(100);
  return fitText(text, (t) => c.measureText(t).width, box);
}

/** Letters set apart by hand: `letterSpacing` on a canvas is missing in older Safari. Centred on x. */
function spacedCentre(c: Ctx, text: string, x: number, y: number, gap: number) {
  c.textAlign = "left";
  const widths = [...text].map((ch) => c.measureText(ch).width);
  let at = x - (widths.reduce((a, b) => a + b, 0) + gap * (text.length - 1)) / 2;
  [...text].forEach((ch, i) => { c.fillText(ch, at, y); at += widths[i] + gap; });
}

function rounded(c: Ctx, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function start(canvas: HTMLCanvasElement, scale: number): Ctx | null {
  canvas.width = CARD_ART.w * scale;
  canvas.height = CARD_ART.h * scale;
  const c = canvas.getContext("2d");
  if (!c) return null;
  c.setTransform(scale, 0, 0, scale, 0, 0);
  c.textBaseline = "alphabetic";
  c.imageSmoothingQuality = "high";
  c.fillStyle = "#FFFFFF";
  c.fillRect(0, 0, CARD_ART.w, CARD_ART.h);
  return c;
}

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? "") + (words.length > 1 ? words[words.length - 1][0] : "")).toUpperCase();
}

export async function drawCardFront(canvas: HTMLCanvasElement, card: CardFace, scale = 2): Promise<void> {
  const [, logo, photo] = await Promise.all([cardFonts(), picture("/id-card-logo.png"), picture(card.photoUrl)]);
  const c = start(canvas, scale);
  if (!c) return;
  const { w, h } = CARD_ART;

  if (logo) c.drawImage(logo, 159, 49, 318.5, (318.5 * logo.naturalHeight) / logo.naturalWidth);

  // ── The photo, filling its box from the middle ──
  const box = { x: 58.5, y: 219.5, w: 520, h: 512 };
  c.save();
  rounded(c, box.x, box.y, box.w, box.h, 34);
  c.clip();
  c.fillStyle = "#E3E4E8";
  c.fillRect(box.x, box.y, box.w, box.h);
  if (photo) {
    const k = Math.max(box.w / photo.naturalWidth, box.h / photo.naturalHeight);
    const pw = photo.naturalWidth * k, ph = photo.naturalHeight * k;
    c.drawImage(photo, box.x + (box.w - pw) / 2, box.y + (box.h - ph) / 2, pw, ph);
  } else {
    c.fillStyle = PURPLE;
    c.font = BOLD(150);
    c.textAlign = "center";
    c.fillText(initials(card.name), w / 2, box.y + box.h / 2 + 52);
  }
  c.restore();

  // ── Name and role, in capitals on this side only, each always one line; the role never wider than the photo ──
  c.textAlign = "center";
  c.fillStyle = INK;
  const line = (text: string, max: number, wide: number, middle: number) => {
    const { size } = fitted(c, text, { max, oneLineMin: 0, twoLineMax: 0, min: 0, w: wide });
    c.font = BOLD(size);
    c.fillText(text, MIDDLE, middle + size * 0.355);
  };
  line(card.name.toUpperCase(), 55.8, 567, 788.5);
  c.fillStyle = PURPLE;
  line(card.role.toUpperCase(), 31.3, 518, 851);

  // ── The barcode: the ID itself, for the office's door reader later. Every bar on whole pixels of the
  // canvas, or a reader sees grey edges. No ID yet in the admin's preview: the place stays empty. ──
  if (card.employeeId) {
    const { bars, width } = code128Bars(card.employeeId);
    const module = Math.max(1, Math.floor((452 / (width + 2 * QUIET_ZONE)) * scale + 0.35)) / scale;
    const left = Math.round(((w - width * module) / 2) * scale) / scale;
    c.fillStyle = "#000000";
    for (const [at, wide] of bars) c.fillRect(left + at * module, 891, wide * module, 61);
    c.fillStyle = INK;
    c.font = TEXT(24.5, 600);
    spacedCentre(c, card.employeeId, w / 2, 986, 3.1);
  }

  // ── Three colour bars ──
  c.fillStyle = "#382A81";
  c.fillRect(0, 1022, 213, h - 1022);
  c.fillStyle = "#000000";
  c.fillRect(213, 1022, 212, h - 1022);
  c.fillStyle = "#0A6272";
  c.fillRect(425, 1022, w - 425, h - 1022);
}

/** Plain square dots in the white box on the back, each on whole pixels. */
function drawQr(c: Ctx, text: string, scale: number) {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: "Q" });
  const dot = Math.round((187 / modules.size) * scale) / scale;
  const at = (n: number, from: number) => Math.round((from - (modules.size * dot) / 2) * scale) / scale + n * dot;
  c.fillStyle = INK;
  for (let y = 0; y < modules.size; y++) {
    for (let x = 0; x < modules.size; x++) if (modules.get(y, x)) c.fillRect(at(x, 166.5), at(y, 867.5), dot, dot);
  }
}

export async function drawCardBack(canvas: HTMLCanvasElement, card: CardFace, scale = 2): Promise<void> {
  const [, logo] = await Promise.all([cardFonts(), picture("/id-card-logo.png")]);
  const c = start(canvas, scale);
  if (!c) return;
  const { w, h } = CARD_ART;

  // ── The dark half: two lights on black, added to each other ──
  c.fillStyle = "#000000";
  c.fillRect(0, 540, w, h - 540);
  c.globalCompositeOperation = "lighter";
  const light = (x: number, y: number, r: number, rgb: string, alpha: number) => {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    ([[0, 1], [0.2, 0.86], [0.4, 0.62], [0.6, 0.36], [0.8, 0.13], [1, 0]] as const).forEach(([at, a]) => g.addColorStop(at, `rgba(${rgb},${a * alpha})`));
    c.fillStyle = g;
    c.fillRect(0, 540, w, h - 540);
  };
  light(130, 712, 345, "56,42,129", 0.95);
  light(540, 1000, 395, "10,102,120", 0.92);
  c.globalCompositeOperation = "source-over";

  // ── The white part over it, with the template's two round corners ──
  c.fillStyle = "#FFFFFF";
  c.beginPath();
  c.moveTo(0, 0);
  c.lineTo(w, 0);
  const bend = Math.acos(190 / 218);
  c.arc(w - 190, 455, 218, bend, Math.PI / 2);
  c.arc(190, 455, 218, Math.PI / 2, Math.PI - bend);
  c.closePath();
  c.fill();

  if (logo) c.drawImage(logo, 171, 57, 295.5, (295.5 * logo.naturalHeight) / logo.naturalWidth);

  const rows: [string, string][] = [
    ["Employee Name", card.name],
    ["Employee Code", card.employeeId],
    ["Join Date", prettyDate(card.joiningDate) ?? ""],
    ["Contact No", card.phone],
    ["Emergency No", card.emergencyPhone],
    ["City", card.city],
  ];
  c.textAlign = "left";
  // A value of two lines starts level with its label and moves every row under it down.
  let down = 0;
  rows.forEach(([label, value], i) => {
    const y = 267.5 + i * 56.1 + down;
    c.fillStyle = LABEL;
    c.font = TEXT(28.4);
    c.fillText(label, 83, y);
    c.fillStyle = INK;
    const fit = fitted(c, value, { max: 30.6, oneLineMin: 25, twoLineMax: 28.3, min: 14, w: 279 });
    c.font = BOLD(fit.size);
    if (fit.lines.length === 1) c.fillText(value, 325, y + 0.8);
    else {
      fit.lines.forEach((line, n) => c.fillText(line, 325, y + 0.8 + n * 32.9));
      down += 23.3;
    }
  });

  // ── The person's own QR: any phone camera opens this card with it (`cardScanUrl`) ──
  c.fillStyle = "#FFFFFF";
  rounded(c, 56.5, 757.5, 220, 220, 20);
  c.fill();
  const address = cardScanUrl(card);
  if (address) drawQr(c, address, scale);

  c.fillStyle = "#FFFFFF";
  c.font = TEXT(24.6);
  c.fillText("If found, please return to", 300, 774);
  c.font = TEXT(25, 600);
  RETURN_TO.forEach((line, i) => c.fillText(line, 300, 813.5 + i * 35.4));
  c.font = TEXT(32.6, 700);
  c.fillText(RETURN_PHONE, 300, 934.5);
  c.font = TEXT(22, 600);
  c.fillText(RETURN_SITE, 300, 973);
}
