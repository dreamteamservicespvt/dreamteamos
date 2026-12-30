/**
 * The certificate of discipline, drawn on a canvas (2026-12-30). One drawing serves the screen, the picture and the
 * PDF, so what is downloaded is exactly what was seen (html2canvas drew other documents differently, see `idCardExport`).
 *
 * The look is the DTS brand: the black of the logo with its violet-to-cyan line, the app's orange for what was earned.
 * The ring is the week itself: one segment for each day kept.
 */
import type { Certificate } from "@/utils/dailyStreak";

/** A4 on its side, in drawing units. */
export const ART = { w: 1684, h: 1190, panel: 520 } as const;

const INK = "#0B0B0D";
const PAPER = "#FCFBF9";
const ORANGE = "#F97316";
const QUIET = "#5F5B57";
const SERIF = '"Bodoni Moda", "Bodoni 72", Didot, Georgia, serif';
const SANS = '"DM Sans", system-ui, sans-serif';
/** The cut drawn for 28 pt: the one for large sizes has hairlines that vanish in print and on WhatsApp. */
const FONT_LINK = "https://fonts.googleapis.com/css2?family=Bodoni+Moda:opsz,wght@28,500;28,600&display=swap";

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
/** The certificate's own serif, loaded only when one is opened. Offline it falls back to the phone's serif. */
export function certificateFonts(): Promise<void> {
  return (ready ??= (async () => {
    if (!document.querySelector(`link[href="${FONT_LINK}"]`)) {
      await new Promise<void>((done) => {
        const link = Object.assign(document.createElement("link"), { rel: "stylesheet", href: FONT_LINK, onload: () => done(), onerror: () => done() });
        document.head.appendChild(link);
        setTimeout(done, 5000);
      });
    }
    const load = Promise.all([`500 80px ${SERIF}`, `600 80px ${SERIF}`, `400 24px ${SANS}`, `500 24px ${SANS}`, `600 24px ${SANS}`].map((f) => document.fonts.load(f).catch(() => [])));
    await Promise.race([load, new Promise((r) => setTimeout(r, 6000))]);
  })());
}

const picture = (src: string) => new Promise<HTMLImageElement | null>((done) => {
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

function wrap(c: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (line && c.measureText(next).width > width) { lines.push(line); line = word; } else line = next;
  }
  return line ? [...lines, line] : lines;
}

export async function drawCertificate(canvas: HTMLCanvasElement, cert: Certificate, scale = 2): Promise<void> {
  const [, logo] = await Promise.all([certificateFonts(), picture("/white_logo.png")]);
  const { w, h, panel } = ART;
  canvas.width = w * scale;
  canvas.height = h * scale;
  const c = canvas.getContext("2d");
  if (!c) throw new Error("Canvas is unavailable");
  c.setTransform(scale, 0, 0, scale, 0, 0);
  c.textBaseline = "alphabetic";

  c.fillStyle = PAPER;
  c.fillRect(0, 0, w, h);

  // ── The black panel: fine woven lines, as on a bank paper, in the logo's violet to cyan ──
  c.save();
  c.beginPath();
  c.rect(0, 0, panel, h);
  c.clip();
  c.fillStyle = INK;
  c.fillRect(0, 0, panel, h);
  const brand = c.createLinearGradient(0, 0, panel, 0);
  brand.addColorStop(0, "#7E57C2");
  brand.addColorStop(1, "#35C6D8");
  c.strokeStyle = brand;
  c.lineWidth = 0.9;
  for (let i = 0; i < 34; i++) {
    c.globalAlpha = 0.1 + 0.32 * (i / 33);
    c.beginPath();
    for (let x = -10; x <= panel + 10; x += 5) {
      const y = 900 + i * 9 + Math.sin(x / 92 + i * 0.13) * (62 - i * 1.1) + Math.sin(x / 41 - i * 0.09) * 13;
      if (x < 0) c.moveTo(x, y); else c.lineTo(x, y);
    }
    c.stroke();
  }
  c.restore();
  c.globalAlpha = 1;
  c.fillStyle = ORANGE;
  c.fillRect(panel, 0, 8, h);

  if (logo) {
    const lw = 300;
    c.drawImage(logo, (panel - lw) / 2, 88, lw, lw * (logo.naturalHeight / logo.naturalWidth));
  }

  // ── The week as a ring: one segment for each day kept ──
  const cx = panel / 2, cy = 560, r = 146;
  const step = (Math.PI * 2) / cert.days;
  const gap = cert.days > 1 ? 0.13 : 0;
  c.lineWidth = 15;
  c.lineCap = "butt";
  c.strokeStyle = ORANGE;
  for (let i = 0; i < cert.days; i++) {
    c.beginPath();
    c.arc(cx, cy, r, -Math.PI / 2 + i * step + gap / 2, -Math.PI / 2 + (i + 1) * step - gap / 2);
    c.stroke();
  }
  c.textAlign = "center";
  c.fillStyle = "#FFFFFF";
  c.font = `500 150px ${SERIF}`;
  c.fillText(String(cert.days), cx, cy + 40);
  c.font = `500 23px ${SANS}`;
  c.fillStyle = "#D9D6D2";
  c.fillText(cert.days === 1 ? "day kept" : "days kept", cx, cy + 82);

  // ── The words ──
  const x = panel + 104, right = w - 100, width = right - x;
  c.textAlign = "left";
  c.fillStyle = INK;
  c.font = `500 104px ${SERIF}`;
  c.fillText("Certificate", x - 5, 210);
  c.fillText("of Discipline", x - 5, 318);

  c.fillStyle = QUIET;
  c.font = `400 27px ${SANS}`;
  c.fillText("Presented to", x, 432);

  let size = 82;
  const name = cert.name.trim();
  const fits = () => { c.font = `600 ${size}px ${SERIF}`; return c.measureText(name).width <= width; };
  while (!fits() && size > 56) size -= 2;
  c.fillStyle = "#C2500A";
  if (fits()) c.fillText(name, x - 2, 528);
  else {
    // A long name keeps its weight on two lines rather than shrinking to a caption.
    size = 50;
    let lines: string[] = [];
    do { c.font = `600 ${size}px ${SERIF}`; lines = wrap(c, name, width); size -= 2; } while ((lines.length > 2 || lines.some((l) => c.measureText(l).width > width)) && size > 20);
    lines.forEach((l, i) => c.fillText(l, x - 2, 490 + i * 54));
  }
  c.fillStyle = "#DAD5CE";
  c.fillRect(x, 564, width, 1.5);

  c.fillStyle = "#2B2927";
  c.font = `400 29px ${SANS}`;
  const said = `for keeping ${cert.days === 1 ? "the working day" : `all ${cert.days} working days`} of ${weekWords(cert.from, cert.to)}: planned each morning, every work completed, and the report sent each evening.`;
  wrap(c, said, width).forEach((l, i) => c.fillText(l, x, 626 + i * 44));

  const facts: [string, string][] = [[String(cert.tasks), cert.tasks === 1 ? "work completed" : "works completed"], [String(cert.streak), cert.streak === 1 ? "day streak" : "days in a row"]];
  facts.forEach(([n, label], i) => {
    const fx = x + i * 300;
    c.fillStyle = INK;
    c.font = `500 76px ${SERIF}`;
    c.fillText(n, fx - 2, 868);
    c.fillStyle = QUIET;
    c.font = `400 25px ${SANS}`;
    c.fillText(label, fx, 908);
  });

  c.fillStyle = "#DAD5CE";
  c.fillRect(x, 990, width, 1.5);
  c.fillStyle = INK;
  c.font = `600 26px ${SANS}`;
  c.fillText("Dream Team Services", x, 1040);
  c.fillStyle = QUIET;
  c.font = `400 22px ${SANS}`;
  c.fillText("Kakinada, Andhra Pradesh", x, 1074);
  c.textAlign = "right";
  const on = parts(new Date(cert.createdMs + 5.5 * 3_600_000).toISOString().slice(0, 10));
  c.fillText(`Issued on ${on.day} ${on.m} ${on.y}`, right, 1040);
  c.textAlign = "left";
  const no = cert.number;
  c.font = `500 20px ${SANS}`;
  const noWidth = [...no].reduce((n, ch) => n + c.measureText(ch).width + 1.2, -1.2);
  spaced(c, no, right - noWidth, 1074, 1.2);
}

const fileName = (cert: Certificate, ext: string) => `DTS_Discipline_${cert.name.trim().replace(/[^\p{L}\p{M}\p{N}]+/gu, "_") || "Certificate"}_${cert.from}.${ext}`;

function save(url: string, name: string) {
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
