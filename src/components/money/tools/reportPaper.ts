import { categoryLook } from "@/components/money/categoryStyle";
import { shareText } from "@/components/money/screen";
import { formatMoney } from "@/utils/formatters";
import type { MoneyReport, ReportShare } from "@/utils/moneyReport";

/** An A4 page at 96 dots an inch. Drawn, not typeset by the PDF maker: its own fonts have neither ₹ nor Telugu. */
export const PAPER = { width: 794, height: 1123, scale: 2 };
const FONT = `-apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, "Segoe UI", Roboto, "Noto Sans Telugu", "Nirmala UI", sans-serif`;
const INK = "#0b0b0d", GREY = "#62626a", LINE = "#dcdce2", SOFT = "#f4f4f7", UP = "#18793a", DOWN = "#c21b29", SIDE = 52;

export function drawReport(canvas: HTMLCanvasElement, r: MoneyReport, company: string): void {
  canvas.width = PAPER.width * PAPER.scale; canvas.height = PAPER.height * PAPER.scale;
  const c = canvas.getContext("2d");
  if (!c) throw new Error("This browser cannot draw the page.");
  c.scale(PAPER.scale, PAPER.scale);
  c.fillStyle = "#fff"; c.fillRect(0, 0, PAPER.width, PAPER.height);
  c.textBaseline = "alphabetic";
  const right = PAPER.width - SIDE, full = right - SIDE;
  /** One line of words, made smaller until it fits, and cut only when it would become too small to read. */
  const text = (words: string, x: number, y: number, size: number, { bold = 400, color = INK, end = false, most = full }: { bold?: number; color?: string; end?: boolean; most?: number } = {}) => {
    let s = size;
    const font = () => { c.font = `${bold} ${s}px ${FONT}`; };
    font();
    while (c.measureText(words).width > most && s > size * 0.72) { s -= 0.5; font(); }
    let out = words;
    while (out.length > 1 && c.measureText(out).width > most) out = `${[...out.replace(/…$/, "")].slice(0, -1).join("").trimEnd()}…`;
    c.fillStyle = color; c.textAlign = end ? "right" : "left"; c.fillText(out, x, y);
  };
  const box = (x: number, y: number, w: number, h: number, radius: number, color: string) => { c.fillStyle = color; c.beginPath(); if (c.roundRect) c.roundRect(x, y, w, h, Math.min(radius, w / 2, h / 2)); else c.rect(x, y, w, h); c.fill(); };
  const rule = (y: number) => { c.fillStyle = LINE; c.fillRect(SIDE, y, full, 1); };

  text(company, SIDE, 74, 15, { bold: 600, color: GREY, most: full * .6 });
  text(r.period, right, 74, 15, { color: GREY, end: true, most: full * .38 });
  text("Money report", SIDE, 112, 34, { bold: 700, most: full * .6 });
  text(r.of, right, 111, 17, { bold: 600, end: true, most: full * .38 });

  const third = (full - 24) / 3;
  ([["Came in", r.income, UP], ["Went out", r.expense, DOWN], [r.net < 0 ? "More out than in" : "Left over", r.net, r.net < 0 ? DOWN : INK]] as const).forEach(([name, value, color], i) => {
    const x = SIDE + i * (third + 12);
    box(x, 140, third, 92, 14, SOFT);
    text(name, x + 16, 170, 14, { color: GREY, most: third - 32 });
    text(formatMoney(value), x + 16, 208, 25, { bold: 700, color, most: third - 32 });
  });

  let y = 280;
  if (r.accounts.length > 0) {
    text("Accounts", SIDE, y, 18, { bold: 650 });
    const cols = [right - 372, right - 248, right - 124, right];
    ["At the start", "In", "Out", "At the end"].forEach((h, i) => text(h, cols[i], y, 13, { color: GREY, end: true, most: 116 }));
    y += 12; rule(y);
    for (const a of r.accounts) {
      y += 30;
      text(a.name, SIDE, y, 15, { bold: 550, most: full - 372 - 124 });
      [a.start, a.inflow, a.outflow, a.end].forEach((v, i) => text(formatMoney(v), cols[i], y, 15, { bold: i === 3 ? 650 : 400, color: v < 0 ? DOWN : INK, end: true, most: 116 }));
      y += 12; rule(y);
    }
    if (r.moreAccounts > 0) { y += 22; text(`and ${r.moreAccounts} more ${r.moreAccounts === 1 ? "account" : "accounts"}`, SIDE, y, 13, { color: GREY }); }
    // Without it the accounts and the three boxes do not add up, and whoever gets the page cannot know why.
    if (r.lent !== 0) { y += 24; text(r.lent < 0 ? `${formatMoney(-r.lent)} of what left the accounts was lent or paid back. It is not in \u201CWent out\u201D.` : `${formatMoney(r.lent)} of what came into the accounts was borrowed or came back. It is not in \u201CCame in\u201D.`, SIDE, y, 13, { color: GREY }); }
    const { came, went, moved } = r.archived;
    const past = [came !== 0 && `${formatMoney(came)} came in`, went !== 0 && `${formatMoney(went)} went out`, moved !== 0 && `${formatMoney(Math.abs(moved))} was moved ${moved > 0 ? "to" : "from"} them`].filter(Boolean);
    if (past.length > 0) { y += r.lent !== 0 ? 19 : 24; text(`Archived accounts, not in this list: ${past.join(", ")}.`, SIDE, y, 13, { color: GREY }); }
    y += 46;
  }

  /** Many accounts and many categories: the lines stand closer, and the page still ends above its foot. */
  const rows = r.out.length + r.came.length, bare = 60 + [r.out, r.came].filter((s) => s.length === 0).length * 20;
  const k = rows > 0 ? Math.min(1, (PAPER.height - 66 - y - bare) / (rows * 39)) : 1;
  const shares = (title: string, rows: ReportShare[], none: string) => {
    text(title, SIDE, y, 18, { bold: 650 });
    y += 10;
    if (rows.length === 0) { y += 20; text(none, SIDE, y, 14, { color: GREY }); y += 40; return; }
    const most = Math.max(...rows.map((s) => s.pct), 1);
    for (const s of rows) {
      y += 24 * k;
      text(s.name, SIDE, y, 15, { most: full - 230 });
      text(formatMoney(s.total), right - 72, y, 15, { bold: 600, end: true, most: 150 });
      text(shareText(s.pct), right, y, 13.5, { color: GREY, end: true, most: 66 });
      y += 8 * k;
      box(SIDE, y, full, 5, 2.5, SOFT);
      box(SIDE, y, Math.max(5, (full * s.pct) / most), 5, 2.5, categoryLook(s.name).hue);
      y += 7 * k;
    }
    y += 40;
  };
  shares("What it went out for", r.out, "Nothing went out.");
  shares("Where it came from", r.came, "Nothing came in.");

  text(`${r.count} ${r.count === 1 ? "entry" : "entries"}. Money moved between the accounts is not counted as in or out.`, SIDE, PAPER.height - 40, 12, { color: GREY, most: full * .7 });
  text(r.made, right, PAPER.height - 40, 12, { color: GREY, end: true, most: full * .28 });
}

/** The page as a PDF. Its maker is fetched only now. */
export async function reportFile(canvas: HTMLCanvasElement, name: string): Promise<File> {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4", compress: true });
  pdf.addImage(canvas.toDataURL("image/jpeg", .93), "JPEG", 0, 0, 210, 297);
  return new File([pdf.output("blob")], name, { type: "application/pdf" });
}
