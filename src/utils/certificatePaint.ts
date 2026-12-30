/**
 * The drawing of the certificate itself, with no browser in it (2026-12-30), so the app (`certificateArt`) and the server
 * (`api/_certificateImage`, the picture inside the award's notification) draw exactly the same one. Alias-free.
 */
import type { Certificate } from "./dailyStreak.js";

/** A picture already loaded: a browser image or the server's. */
export type Pic = { width: number; height: number; naturalWidth?: number; naturalHeight?: number };
const wOf = (p: Pic) => p.naturalWidth || p.width;
const hOf = (p: Pic) => p.naturalHeight || p.height;

export function initialsOf(name: string | undefined | null): string {
  const words = (name || "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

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

/** The profile photo cut around the face where Cloudinary can do it; else the photo as it is; null = initials are drawn. */
export const facePhoto = (url: string): string => url.replace(/(res\.cloudinary\.com\/[^/]+\/image\/upload\/)/, "$1c_fill,g_face,w_840,h_1050,q_auto:best,f_jpg/");

/** Words around a circle, starting at the top, spread evenly. */
function around(c: CanvasRenderingContext2D, text: string, cx: number, cy: number, r: number) {
  const chars = [...text];
  const total = chars.reduce((n, ch) => n + c.measureText(ch).width, 0);
  const gap = (Math.PI * 2 * r - total) / chars.length;
  let a = -Math.PI / 2;
  c.textAlign = "center";
  for (const ch of chars) {
    const w = c.measureText(ch).width;
    a += (w + gap) / 2 / r;
    c.save(); c.translate(cx + Math.cos(a) * r, cy + Math.sin(a) * r); c.rotate(a + Math.PI / 2); c.fillText(ch, 0, 0); c.restore();
    a += (w + gap) / 2 / r;
  }
  c.textAlign = "left";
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

/** Where the letters DTS stand in the logo's picture: left, top, width, height, as parts of it. */
const LETTERS = [0.0833, 0.0713, 0.8641, 0.5195];

/** The award's own sentence. */
export const certificateWords = (cert: Pick<Certificate, "from" | "to">): string =>
  `in recognition of exemplary discipline, consistency and commitment throughout the week of ${weekWords(cert.from, cert.to)}.`;
/** The month's: first place, in gold, so nobody takes one for the other. */
export const monthWords = (cert: Pick<Certificate, "from">): string =>
  `for securing first place in discipline and consistency across the technical team for the month of ${parts(cert.from).m} ${parts(cert.from).y}.`;
const GOLD = "#E3B34C";

/** The same number of lines, made about equally long, so no word is left alone on the last one. */
function evenly(c: CanvasRenderingContext2D, text: string, width: number): string[] {
  const n = wrap(c, text, width).length;
  let best = width;
  while (best > width / 2 && wrap(c, text, best - 10).length === n) best -= 10;
  return wrap(c, text, best);
}

/** Draws on a context already sized `ART × scale`. */
export function paintCertificate(c: CanvasRenderingContext2D, cert: Certificate, logo: Pic | null, face: Pic | null, scale = 2, preview = false): void {
  const { w, h } = ART;
  const month = cert.kind === "month";
  const ACCENT = month ? GOLD : ORANGE;
  c.setTransform(scale, 0, 0, scale, 0, 0);
  c.textBaseline = "alphabetic";
  c.fillStyle = BLACK;
  c.fillRect(0, 0, w, h);

  const F = 44; // the frame
  const brand = c.createLinearGradient(F, 0, w - F, 0);
  brand.addColorStop(0, month ? "#8A6220" : "#7E57C2");
  brand.addColorStop(1, month ? "#F4D98B" : "#35C6D8");
  c.save();
  c.beginPath();
  c.rect(F, F, w - F * 2, h - F * 2);
  c.clip();

  // ── Fine woven lines, as on a bank paper, behind the photo's side only ──
  const woven = c.createLinearGradient(820, 0, w, 0);
  woven.addColorStop(0, month ? "rgba(227,179,76,0)" : "rgba(126,87,194,0)");
  woven.addColorStop(0.5, month ? "rgba(227,179,76,0.45)" : "rgba(126,87,194,0.5)");
  woven.addColorStop(1, month ? "rgba(244,217,139,0.7)" : "rgba(53,198,216,0.7)");
  c.strokeStyle = woven;
  c.lineWidth = 1;
  for (let n = 0; n < 34; n++) {
    c.globalAlpha = 0.12 + 0.3 * (n / 33);
    c.beginPath();
    for (let x = 820; x <= w; x += 6) {
      const y = 740 + n * 7.5 + Math.sin(x / 170 + n * 0.1) * (70 - n * 1.5) + Math.sin(x / 74 - n * 0.08) * 13;
      if (x === 820) c.moveTo(x, y); else c.lineTo(x, y);
    }
    c.stroke();
  }
  c.globalAlpha = 1;

  // ── Two folded corners in the brand's colours ──
  const band = (from: number, to: number, fill: string | CanvasGradient, flip: boolean) => {
    const X = (v: number) => (flip ? F + v : w - F - v), Y = (v: number) => (flip ? h - F - v : F + v);
    c.fillStyle = fill;
    c.beginPath(); c.moveTo(X(to), Y(0)); c.lineTo(X(from), Y(0)); c.lineTo(X(0), Y(from)); c.lineTo(X(0), Y(to)); c.closePath(); c.fill();
  };
  for (const flip of [false, true]) {
    band(0, 112, brand, flip);
    band(126, 138, ACCENT, flip);
  }
  c.restore();
  c.strokeStyle = brand;
  c.lineWidth = 2.5;
  c.strokeRect(F, F, w - F * 2, h - F * 2);

  // ── The member ──
  const px = 1144, py = 236, pw = 372, ph = 465;
  c.strokeStyle = ACCENT;
  c.lineWidth = 2.5;
  c.strokeRect(px - 20, py + 20, pw, ph);
  c.fillStyle = "#1A1A1F";
  c.fillRect(px, py, pw, ph);
  if (face) {
    // Cut to the frame, kept a little to the top: that is where a face is.
    const k = Math.max(pw / wOf(face), ph / hOf(face));
    const sw = pw / k, sh = ph / k;
    c.drawImage(face as CanvasImageSource, (wOf(face) - sw) / 2, (hOf(face) - sh) * 0.25, sw, sh, px, py, pw, ph);
  } else {
    c.textAlign = "center";
    c.fillStyle = SOFT;
    c.font = `700 112px ${WIDE}`;
    c.fillText(initialsOf(cert.name), px + pw / 2, py + ph / 2 + 40);
    c.textAlign = "left";
  }

  // ── The seal, over the photo's corner ──
  const sx = px + pw - 12, sy = py + ph - 4, sr = 92;
  c.beginPath();
  for (let n = 0; n <= 360; n++) {
    const a = (n / 360) * Math.PI * 2, r = sr + 5 * Math.cos(a * 36);
    if (n) c.lineTo(sx + Math.cos(a) * r, sy + Math.sin(a) * r); else c.moveTo(sx + r, sy);
  }
  c.closePath();
  c.fillStyle = ACCENT;
  c.fill();
  c.fillStyle = BLACK;
  c.beginPath(); c.arc(sx, sy, sr - 9, 0, Math.PI * 2); c.fill();
  c.strokeStyle = ACCENT;
  c.lineWidth = 1.5;
  c.beginPath(); c.arc(sx, sy, sr - 34, 0, Math.PI * 2); c.stroke();
  c.fillStyle = WHITE;
  c.font = `600 14px ${SANS}`;
  around(c, month ? "FIRST PLACE OF THE MONTH \u2022 DREAM TEAM SERVICES \u2022 " : "WEEKLY DISCIPLINE AWARD \u2022 DREAM TEAM SERVICES \u2022 ", sx, sy, sr - 27);
  if (logo) {
    // Only the three letters of the logo.
    const [lx, ly, lw, lh] = LETTERS.map((v, n) => v * (n % 2 ? hOf(logo) : wOf(logo)));
    const dw = 84;
    c.drawImage(logo as CanvasImageSource, lx, ly, lw, lh, sx - dw / 2, sy - (dw * lh) / lw / 2, dw, (dw * lh) / lw);
  }

  // ── The words ──
  const x = 130, right = w - 130, width = 900;
  c.textAlign = "left";
  // The picture of the logo has an empty edge; it is moved so the letters stand on the margin.
  if (logo) c.drawImage(logo as CanvasImageSource, x - 262 * LETTERS[0], 112, 262, 262 * (hOf(logo) / wOf(logo)));
  c.fillStyle = WHITE;
  c.font = `700 92px ${WIDE}`;
  c.fillText("Certificate", x - 6, 380);
  c.fillStyle = ACCENT;
  c.font = `700 46px ${WIDE}`;
  c.fillText(month ? "of Excellence" : "of Discipline", x - 3, 446);

  c.fillStyle = QUIET;
  c.font = `400 28px ${SANS}`;
  c.fillText("This certificate is proudly presented to", x, 536);

  let size = 62;
  const name = cert.name.trim();
  const fits = () => { c.font = `700 ${size}px ${WIDE}`; return c.measureText(name).width <= width; };
  while (!fits() && size > 46) size -= 2;
  c.fillStyle = WHITE;
  if (fits()) c.fillText(name, x - 3, 616);
  else {
    // A long name keeps its weight on two lines rather than shrinking to a caption.
    size = 42;
    let lines: string[] = [];
    do { c.font = `700 ${size}px ${WIDE}`; lines = wrap(c, name, width); size -= 2; } while ((lines.length > 2 || lines.some((l) => c.measureText(l).width > width)) && size > 18);
    lines.forEach((l, n) => c.fillText(l, x - 2, 588 + n * 48));
  }

  c.fillStyle = SOFT;
  c.font = `400 30px ${SANS}`;
  evenly(c, month ? monthWords(cert) : certificateWords(cert), width).forEach((l, n) => c.fillText(l, x, 700 + n * 44));

  // Of that week only. The rate is whole unless a work was left for a genuine reason (`planned`); then both say so.
  const rate = cert.planned ? Math.floor((cert.tasks / cert.planned) * 100) : 100;
  const facts: [string, string][] = [[String(cert.days), cert.days === 1 ? "Working day completed" : "Working days completed"], [cert.planned ? `${cert.tasks}/${cert.planned}` : String(cert.tasks), cert.tasks === 1 && !cert.planned ? "Task completed" : "Tasks completed"], [`${rate}%`, "Task completion rate"]];
  facts.forEach(([n, label], at) => {
    const fx = x + [0, 340, 600][at];
    c.fillStyle = WHITE;
    let figure = 52;
    do { c.font = `700 ${figure}px ${WIDE}`; figure -= 2; } while (c.measureText(n).width > 205 && figure > 24);
    c.fillText(n, fx - 2, 880);
    c.fillStyle = QUIET;
    c.font = `400 25px ${SANS}`;
    c.fillText(label, fx, 920);
  });

  // ── Who gave it, when, and its number ──
  c.fillStyle = BLACK;
  c.fillRect(F + 170, 984, w - F * 2 - 171, h - F - 984 - 2);
  c.fillStyle = "#3A3940";
  c.fillRect(x + 90, 984, right - x - 90, 1.5);
  const on = parts(new Date(cert.createdMs + 5.5 * 3_600_000).toISOString().slice(0, 10));
  const foot: [string, string, number][] = [["Issued by", "Dream Team Services, Kakinada", 220], ["Date of issue", `${on.day} ${on.m} ${on.y}`, 760], ["Certificate number", cert.number, 1130]];
  for (const [label, value, fx] of foot) {
    c.fillStyle = QUIET;
    c.font = `400 22px ${SANS}`;
    c.fillText(label, fx, 1036);
    c.fillStyle = WHITE;
    c.font = `600 27px ${SANS}`;
    c.fillText(value, fx, 1074);
  }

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
