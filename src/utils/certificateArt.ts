/**
 * The certificate of discipline, drawn on a canvas (2026-12-30). One drawing serves the screen, the picture and the
 * PDF, so what is downloaded is exactly what was seen (html2canvas drew other documents differently, see `idCardExport`).
 *
 * All black, by the team's word (the first one had a light side and a thin serif, and was turned down): the logo's
 * violet-to-cyan line, orange for what was earned, and a wide letter that sits with the letters of the logo.
 * The ring is the week itself, one segment for each day kept, around the streak's own fire.
 */
import textFont from "@/assets/fonts/dm-sans-400-600.woff2";
import wideFont from "@/assets/fonts/archivo-expanded-700.woff2";
import fireArt from "@/assets/streak/certificate-fire.webp";
import type { Certificate } from "@/utils/dailyStreak";

/** A4 on its side, in drawing units. */
export const ART = { w: 1684, h: 1190 } as const;

export const BLACK = "#0A0A0C";
export const WHITE = "#FFFFFF";
export const SOFT = "#D6D4D8";
export const QUIET = "#A3A1A8";
export const RULE = "#2E2D33";
export const ORANGE = "#FF7A1A";
export const WIDE = '"DTS Wide", "Arial Black", system-ui, sans-serif';
export const SANS = '"DTS Text", "DM Sans", system-ui, sans-serif';

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const parts = (d: string) => { const [y, m, day] = d.split("-").map(Number); return { y, m: MONTHS[m - 1], day }; };

/** "4 to 9 January 2027", "29 March to 3 April 2027", "28 December 2026 to 2 January 2027". */
export function weekWords(from: string, to: string): string {
  const a = parts(from), b = parts(to);
  if (a.y !== b.y) return `${a.day} ${a.m} ${a.y} to ${b.day} ${b.m} ${b.y}`;
  if (a.m !== b.m) return `${a.day} ${a.m} to ${b.day} ${b.m} ${b.y}`;
  return `${a.day} to ${b.day} ${b.m} ${b.y}`;
}

let ready: Promise<void> | null = null;
/** The drawing's own two letters come with the app, so a slow line never swaps them for the phone's. */
export function brandFonts(): Promise<void> {
  return (ready ??= Promise.all([
    new FontFace("DTS Wide", `url(${wideFont})`, { weight: "700" }),
    new FontFace("DTS Text", `url(${textFont})`, { weight: "400 600" }),
  ].map(async (face) => { document.fonts.add(await face.load()); })).then(() => undefined, () => { ready = null; }));
}

export const picture = (src: string) => new Promise<HTMLImageElement | null>((done) => {
  const img = new Image();
  img.onload = () => done(img);
  img.onerror = () => done(null);
  img.src = src;
});

/** Letters set apart by hand: `letterSpacing` on a canvas is missing in older Safari. Returns the width. */
function spaced(c: CanvasRenderingContext2D, text: string, x: number, y: number, gap: number): number {
  let at = x;
  for (const ch of text) { c.fillText(ch, at, y); at += c.measureText(ch).width + gap; }
  return at - x - gap;
}

export function wrap(c: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (line && c.measureText(next).width > width) { lines.push(line); line = word; } else line = next;
  }
  return line ? [...lines, line] : lines;
}

export async function drawCertificate(canvas: HTMLCanvasElement, cert: Certificate, scale = 2, preview = false): Promise<void> {
  const [, logo, fire] = await Promise.all([brandFonts(), picture("/white_logo.png"), picture(fireArt)]);
  const { w, h } = ART;
  canvas.width = w * scale;
  canvas.height = h * scale;
  const c = canvas.getContext("2d");
  if (!c) throw new Error("Canvas is unavailable");
  c.setTransform(scale, 0, 0, scale, 0, 0);
  c.textBaseline = "alphabetic";
  c.fillStyle = BLACK;
  c.fillRect(0, 0, w, h);

  // ── Fine woven lines, as on a bank paper, in the logo's violet to cyan; they fade out before the words ──
  const brand = c.createLinearGradient(0, 0, w, 0);
  brand.addColorStop(0, "#7E57C2");
  brand.addColorStop(1, "#35C6D8");
  c.save();
  c.beginPath();
  c.rect(46, 46, w - 92, h - 92);
  c.clip();
  const woven = c.createLinearGradient(620, 0, w, 0);
  woven.addColorStop(0, "rgba(126,87,194,0)");
  woven.addColorStop(0.45, "rgba(126,87,194,0.55)");
  woven.addColorStop(1, "rgba(53,198,216,0.8)");
  c.strokeStyle = woven;
  c.lineWidth = 1;
  for (let n = 0; n < 40; n++) {
    c.globalAlpha = 0.16 + 0.4 * (n / 39);
    c.beginPath();
    for (let x = 620; x <= w; x += 6) {
      const y = 830 + n * 7.5 + Math.sin(x / 170 + n * 0.1) * (78 - n * 1.5) + Math.sin(x / 74 - n * 0.08) * 15;
      if (x === 620) c.moveTo(x, y); else c.lineTo(x, y);
    }
    c.stroke();
  }
  c.restore();
  c.strokeStyle = brand;
  c.lineWidth = 2;
  c.strokeRect(44, 44, w - 88, h - 88);

  // ── The week as a ring, one segment for each day kept, around the fire ──
  const cx = 1306, cy = 452, r = 216;
  // The lines pass behind the ring, never through it.
  const clear = c.createRadialGradient(cx, cy, r, cx, cy, r + 130);
  clear.addColorStop(0, BLACK);
  clear.addColorStop(1, "rgba(10,10,12,0)");
  c.fillStyle = clear;
  c.fillRect(cx - r - 130, cy - r - 130, (r + 130) * 2, (r + 130) * 2);
  const step = (Math.PI * 2) / cert.days;
  const gap = cert.days > 1 ? 0.1 : 0;
  c.lineWidth = 16;
  c.lineCap = "butt";
  c.strokeStyle = ORANGE;
  for (let n = 0; n < cert.days; n++) {
    c.beginPath();
    c.arc(cx, cy, r, -Math.PI / 2 + n * step + gap / 2, -Math.PI / 2 + (n + 1) * step - gap / 2);
    c.stroke();
  }
  if (fire) c.drawImage(fire, cx - 176, cy - 176, 352, 352);
  c.textAlign = "center";
  c.fillStyle = WHITE;
  c.font = `700 46px ${WIDE}`;
  c.fillText(`${cert.days} ${cert.days === 1 ? "day" : "days"} kept`, cx, cy + r + 78);

  // ── The words ──
  const x = 124, right = w - 124, width = 830;
  c.textAlign = "left";
  if (logo) c.drawImage(logo, x, 112, 250, 250 * (logo.naturalHeight / logo.naturalWidth));
  c.fillStyle = WHITE;
  c.font = `700 88px ${WIDE}`;
  c.fillText("Certificate", x - 5, 366);
  c.fillText("of Discipline", x - 5, 464);

  c.fillStyle = QUIET;
  c.font = `400 28px ${SANS}`;
  c.fillText("Presented to", x, 556);

  let size = 64;
  const name = cert.name.trim();
  const fits = () => { c.font = `700 ${size}px ${WIDE}`; return c.measureText(name).width <= width; };
  while (!fits() && size > 46) size -= 2;
  c.fillStyle = ORANGE;
  if (fits()) c.fillText(name, x - 2, 636);
  else {
    // A long name keeps its weight on two lines rather than shrinking to a caption.
    size = 44;
    let lines: string[] = [];
    do { c.font = `700 ${size}px ${WIDE}`; lines = wrap(c, name, width); size -= 2; } while ((lines.length > 2 || lines.some((l) => c.measureText(l).width > width)) && size > 18);
    lines.forEach((l, n) => c.fillText(l, x - 2, 608 + n * 50));
  }

  c.fillStyle = SOFT;
  c.font = `400 30px ${SANS}`;
  const said = `for keeping ${cert.days === 1 ? "the working day" : `all ${cert.days} working days`} of ${weekWords(cert.from, cert.to)}: planned each morning, every work completed, and the report sent each evening.`;
  wrap(c, said, width - 40).forEach((l, n) => c.fillText(l, x, 716 + n * 44));

  const facts: [string, string][] = [[String(cert.tasks), cert.tasks === 1 ? "work completed" : "works completed"], [String(cert.streak), cert.streak === 1 ? "day streak" : "days in a row"]];
  facts.forEach(([n, label], at) => {
    const fx = x + at * 290;
    c.fillStyle = WHITE;
    c.font = `700 60px ${WIDE}`;
    c.fillText(n, fx - 2, 908);
    c.fillStyle = QUIET;
    c.font = `400 26px ${SANS}`;
    c.fillText(label, fx, 948);
  });

  // ── Who gave it, when, and its number ──
  c.fillStyle = BLACK;
  c.fillRect(45.5, 1000, w - 91, h - 1046);
  c.fillStyle = RULE;
  c.fillRect(x, 1000, right - x, 1.5);
  c.fillStyle = WHITE;
  c.font = `600 26px ${SANS}`;
  c.fillText("Dream Team Services", x, 1054);
  c.fillStyle = QUIET;
  c.font = `400 23px ${SANS}`;
  c.fillText("Kakinada, Andhra Pradesh", x, 1089);
  c.textAlign = "right";
  const on = parts(new Date(cert.createdMs + 5.5 * 3_600_000).toISOString().slice(0, 10));
  c.fillText(`Issued on ${on.day} ${on.m} ${on.y}`, right, 1054);
  c.textAlign = "left";
  const no = cert.number;
  c.font = `500 21px ${SANS}`;
  const noWidth = [...no].reduce((n, ch) => n + c.measureText(ch).width + 1.2, -1.2);
  spaced(c, no, right - noWidth, 1089, 1.2);

  // A preview can never pass for an earned certificate, on a screenshot either.
  if (preview) {
    c.save();
    c.translate(w / 2, h / 2);
    c.rotate(-0.42);
    c.textAlign = "center";
    c.globalAlpha = 0.16;
    c.fillStyle = WHITE;
    c.font = `700 290px ${SANS}`;
    c.fillText("PREVIEW", 0, 80);
    c.restore();
  }
}

const fileName = (cert: Certificate, ext: string) => `DTS_Discipline_${cert.name.trim().replace(/[^\p{L}\p{M}\p{N}]+/gu, "_") || "Certificate"}_${cert.from}.${ext}`;

export function save(url: string, name: string) {
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export async function downloadCertificate(cert: Certificate, as: "png" | "pdf"): Promise<void> {
  const canvas = document.createElement("canvas");
  await drawCertificate(canvas, cert, 2);
  if (as === "png") return save(canvas.toDataURL("image/png"), fileName(cert, "png"));
  const { default: jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  pdf.addImage(canvas.toDataURL("image/jpeg", 0.95), "JPEG", 0, 0, 297, 210);
  pdf.save(fileName(cert, "pdf"));
}
