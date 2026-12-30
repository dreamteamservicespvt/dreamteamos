/**
 * The month report as a PDF (2026-12-30): black A4 pages in the certificate's look. Drawn on a canvas, not typed into the
 * PDF, because people write their works in Telugu too and the PDF's own fonts have no Telugu.
 */
import { format } from "date-fns";
import { BLACK, brandFonts, ORANGE, picture, QUIET, RULE, SANS, SOFT, WHITE, WIDE, wrap } from "@/utils/certificateArt";
import { KIND_WORDS, monthGrid, remarkWords, statusWords, type MonthReport, type ReportDay } from "@/utils/monthReport";

const W = 1190, H = 1684, M = 84;
const PANEL = "#17171B";
const PART = "#5A3014";
const VIOLET = "#A78BFA";
const GREEN = "#4ADE80";
const RED = "#F87171";
const at = (d: string) => new Date(`${d}T00:00:00`);
export const monthWords = (month: string) => format(at(`${month}-01`), "MMMM yyyy");

type Ctx = CanvasRenderingContext2D;
const text = (c: Ctx, s: string, x: number, y: number, font: string, color: string, align: CanvasTextAlign = "left") => { c.font = font; c.fillStyle = color; c.textAlign = align; c.fillText(s, x, y); c.textAlign = "left"; };
function box(c: Ctx, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
/** One line, cut with "…" when too long. */
function fit(c: Ctx, s: string, width: number): string {
  if (c.measureText(s).width <= width) return s;
  let t = [...s];
  while (t.length && c.measureText(`${t.join("")}…`).width > width) t = t.slice(0, -1);
  return `${t.join("").trimEnd()}…`;
}

/** A long single word (a pasted link) is cut to the width; `wrap` alone would let it run off the page. */
const lines = (c: Ctx, s: string, width: number) => wrap(c, s.replace(/\s+/g, " ").trim(), width).map((l) => fit(c, l, width));

export async function drawMonthReport(r: MonthReport, who: string, coming: readonly { date: string; label: string }[], scale = 1.6): Promise<HTMLCanvasElement[]> {
  const [, logo] = await Promise.all([brandFonts(), picture("/white_logo.png")]);
  const pages: HTMLCanvasElement[] = [];
  const page = (): Ctx => {
    const el = document.createElement("canvas");
    el.width = W * scale; el.height = H * scale;
    const c = el.getContext("2d");
    if (!c) throw new Error("Canvas is unavailable");
    c.setTransform(scale, 0, 0, scale, 0, 0);
    c.fillStyle = BLACK; c.fillRect(0, 0, W, H);
    pages.push(el);
    return c;
  };

  // ── First page: who, the figures, the calendar, the holidays ahead ──
  let c = page();
  if (logo) c.drawImage(logo, M, 78, 210, 210 * (logo.naturalHeight / logo.naturalWidth));
  text(c, "Monthly report", W - M, 118, `500 28px ${SANS}`, QUIET, "right");
  text(c, monthWords(r.month), W - M, 158, `600 30px ${SANS}`, WHITE, "right");
  let size = 58;
  do { c.font = `700 ${size}px ${WIDE}`; size -= 2; } while (c.measureText(who).width > W - M * 2 && size > 24);
  text(c, fit(c, who, W - M * 2), M - 2, 304, c.font, WHITE);

  const figures: [string, string][] = [[String(r.planned), r.planned === 1 ? "day planned" : "days planned"], [`${r.completed}/${r.works}`, "works completed"], [`${r.percent}%`, "of all works"], [String(r.kept), r.kept === 1 ? "streak day" : "streak days"]];
  const fw = (W - M * 2 - 48) / 4;
  figures.forEach(([n, label], i) => {
    const x = M + i * (fw + 16);
    c.fillStyle = PANEL; box(c, x, 350, fw, 142, 18); c.fill();
    text(c, n, x + 22, 420, `700 44px ${WIDE}`, i === 2 ? ORANGE : WHITE);
    text(c, label, x + 22, 462, `400 23px ${SANS}`, QUIET);
  });

  const byDate = new Map(r.days.map((d) => [d.date, d]));
  const grid = monthGrid(r.month);
  const cw = (W - M * 2 - 6 * 10) / 7, ch = 112, top = 588;
  ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].forEach((d, i) => text(c, d, M + i * (cw + 10) + 14, top - 18, `500 22px ${SANS}`, QUIET));
  grid.forEach((date, i) => {
    const d = date && byDate.get(date);
    if (!d) return;
    const x = M + (i % 7) * (cw + 10), y = top + Math.floor(i / 7) * (ch + 10);
    const full = d.kind === "worked" && d.done === d.total;
    c.fillStyle = full ? ORANGE : d.kind === "worked" ? PART : PANEL; box(c, x, y, cw, ch, 14); c.fill();
    if (d.holiday !== null) { c.strokeStyle = VIOLET; c.lineWidth = 2.5; box(c, x + 1.5, y + 1.5, cw - 3, ch - 3, 13); c.stroke(); }
    text(c, String(at(d.date).getDate()), x + 14, y + 38, `700 26px ${WIDE}`, full ? BLACK : d.kind === "worked" || d.kind === "holiday" ? WHITE : QUIET);
    const note = d.kind === "worked" ? `${d.done} of ${d.total}` : d.kind === "holiday" ? d.holiday || "Holiday" : d.kind === "leave" ? "Leave" : d.kind === "none" ? "No plan" : "";
    c.font = `500 20px ${SANS}`;
    text(c, fit(c, note, cw - 24), x + 14, y + 90, c.font, full ? BLACK : d.kind === "holiday" ? VIOLET : d.kind === "none" ? RED : SOFT);
  });
  let y = top + (grid.length / 7) * (ch + 10) + 34;
  const keys: [string, string, boolean][] = [["All completed", ORANGE, true], ["Some left", PART, true], ["Holiday", VIOLET, false]];
  let kx = M;
  for (const [label, color, solid] of keys) {
    c.fillStyle = color; c.strokeStyle = color; c.lineWidth = 2.5; box(c, kx + 1, y - 19, 22, 22, 6);
    if (solid) c.fill(); else c.stroke();
    text(c, label, kx + 34, y, `400 22px ${SANS}`, SOFT);
    kx += 34 + c.measureText(label).width + 36;
  }
  if (coming.length) {
    y += 66;
    text(c, "Next holidays", M, y, `600 28px ${SANS}`, WHITE);
    for (const h of coming) {
      if (y + 40 > H - 100) break;
      y += 40;
      text(c, format(at(h.date), "EEE, d MMM yyyy"), M, y, `500 24px ${SANS}`, VIOLET);
      c.font = `400 24px ${SANS}`;
      text(c, fit(c, h.label, W - M * 2 - 260), M + 260, y, c.font, SOFT);
    }
  }

  // ── Then day by day: every work, and how it ended ──
  const bottom = H - 110;
  const start = () => { c = page(); text(c, "Day by day", M, 116, `700 38px ${WIDE}`, WHITE); c.font = `400 24px ${SANS}`; text(c, fit(c, `${who}, ${monthWords(r.month)}`, 560), W - M, 114, c.font, QUIET, "right"); y = 160; };
  const list = r.days.filter((d) => d.kind !== "ahead" && d.kind !== "before" && d.kind !== "sunday");
  if (list.length) start();
  const head = (d: ReportDay, more: boolean) => {
    text(c, `${format(at(d.date), "EEE, d MMM")}${more ? " (continued)" : ""}`, M, y + 40, `600 28px ${SANS}`, WHITE);
    const side = d.kind === "worked" ? `${d.done} of ${d.total} completed${d.reported ? "" : ", report not sent"}` : d.kind === "holiday" ? `Holiday: ${d.holiday}` : KIND_WORDS[d.kind];
    c.font = `500 24px ${SANS}`;
    text(c, fit(c, side, 640), W - M, y + 40, c.font, d.kind === "holiday" ? VIOLET : d.kind === "none" ? RED : d.done === d.total && d.kind === "worked" ? ORANGE : SOFT, "right");
    y += 62;
  };
  for (const d of list) {
    if (y + (d.kind === "worked" ? 150 : 80) > bottom) start();
    head(d, false);
    for (const it of d.items) {
      c.font = `400 25px ${SANS}`;
      const words = lines(c, it.text, W - M * 2 - 250);
      c.font = `400 22px ${SANS}`;
      const said = it.remark ? lines(c, remarkWords(it), W - M * 2 - 250) : [];
      const need = words.length * 34 + said.length * 30 + 12;
      if (y + need > bottom && y > 300) { start(); head(d, true); }
      const color = it.status === "done" ? GREEN : it.status === "not_done" ? RED : QUIET;
      c.fillStyle = color; c.beginPath(); c.arc(M + 10, y + 18, 7, 0, Math.PI * 2); c.fill();
      words.forEach((l, n) => text(c, l, M + 36, y + 27 + n * 34, `400 25px ${SANS}`, SOFT));
      text(c, statusWords(it), W - M, y + 27, `500 22px ${SANS}`, color, "right");
      y += words.length * 34;
      said.forEach((l) => { text(c, l, M + 36, y + 24, `400 22px ${SANS}`, QUIET); y += 30; });
      y += 12;
    }
    c.fillStyle = RULE; c.fillRect(M, y + 8, W - M * 2, 1.5);
    y += 22;
  }
  pages.forEach((el, i) => {
    const g = el.getContext("2d")!;
    text(g, "Dream Team Services", M, H - 52, `500 21px ${SANS}`, QUIET);
    text(g, `${i + 1} of ${pages.length}`, W - M, H - 52, `500 21px ${SANS}`, QUIET, "right");
  });
  return pages;
}

export async function downloadMonthReport(r: MonthReport, who: string, coming: readonly { date: string; label: string }[]): Promise<void> {
  const [pages, { default: jsPDF }] = await Promise.all([drawMonthReport(r, who, coming), import("jspdf")]);
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  pages.forEach((p, i) => { if (i) pdf.addPage(); pdf.addImage(p.toDataURL("image/jpeg", 0.9), "JPEG", 0, 0, 210, 297); });
  pdf.save(`DTS_Report_${who.trim().replace(/[^\p{L}\p{M}\p{N}]+/gu, "_") || "Member"}_${r.month}.pdf`);
}
