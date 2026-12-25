/**
 * ── Reading a bank statement (2026-12-22) ──
 *
 * The owner asked for a monthly check that finds a missed entry. A number alone says THAT something is missing; the statement
 * says WHAT. Every Indian bank prints its own layout, so nothing here knows a bank by name. Two things are the same on all of them:
 *   - a movement starts with its date;
 *   - the running balance after it is the balance before it plus or minus its amount.
 * The second one is what this file trusts. It tells money in from money out without knowing which column is which, it says when a
 * line was skipped, and it proves the whole reading: when every line adds up, no figure was misread.
 *
 * What comes in is already text: rows of cells from a CSV or an Excel file (`readTable`), or words with their places on the page
 * from a PDF (`readPages`). Opening the file is `services/statementFile`. It happens on the device: a statement is never uploaded.
 *
 * Pure: no React, no Firestore, no DOM. Money is in integer paise until it leaves.
 */

export interface BankLine {
  /** `yyyy-MM-dd`. */
  date: string;
  /** Rupees: above zero came into the account, below zero went out. */
  amount: number;
  /** The bank's own words for it. */
  text: string;
}

export interface BankStatement {
  /** Oldest first. */
  lines: BankLine[];
  /** The days it covers: what it says about itself, else the days of its first and last line. */
  from: string;
  to: string;
  /** What the account held at the end of `to`; absent when the statement prints no balances. */
  closing?: number;
  /** Places where the bank's own balances do not add up to the lines that were read: something there was missed. */
  gaps: number;
}

// ── Dates ──────────────────────────────────────────────────────────────────────────────────────────────────────────

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = `(${MONTHS.join("|")})[a-z]*`;
const DATE_SHAPES: [RegExp, (m: RegExpMatchArray) => [string, string, string]][] = [
  [/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})(?!\d)/, (m) => [m[1], m[2], m[3]]],
  [/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?!\d)/, (m) => [m[3], m[2], m[1]]],
  [new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)?[\\s/.-]?\\s?${MONTH}[\\s/.,-]*(\\d{4}|\\d{2})(?!\\d|,\\d)`, "i"), (m) => [m[3], m[2], m[1]]],
  [new RegExp(`^${MONTH}[\\s.-]*(\\d{1,2}),?\\s+(\\d{4})(?!\\d)`, "i"), (m) => [m[3], m[1], m[2]]],
];
/** "1 Nov" with its year on the line below, as SBI prints it. */
const NO_YEAR = new RegExp(`^(\\d{1,2})[\\s-]?${MONTH}(?![a-z\\d])`, "i");

const pad = (n: number) => String(n).padStart(2, "0");

/** The date a text begins with, written any of the ways a bank writes it (always day before month), and what follows it. */
export function readDate(text: string): { date: string; rest: string } | null {
  const s = text.trim();
  for (const [shape, parts] of DATE_SHAPES) {
    const m = shape.exec(s);
    if (!m) continue;
    const [y, mo, d] = parts(m);
    const year = y.length === 2 ? 2000 + Number(y) : Number(y);
    const month = /^\d/.test(mo) ? Number(mo) : MONTHS.indexOf(mo.slice(0, 3).toLowerCase()) + 1;
    if (month < 1 || month > 12 || Number(d) < 1 || Number(d) > new Date(year, month, 0).getDate() || year < 2000 || year > 2100) continue;
    return { date: `${year}-${pad(month)}-${pad(Number(d))}`, rest: s.slice(m[0].length) };
  }
  return null;
}

/** Excel keeps a date as the number of days since 1899. */
function excelDate(text: string): string | null {
  const n = /^\d{5}(\.\d+)?$/.test(text.trim()) ? Math.floor(Number(text)) : 0;
  return n > 36525 && n < 73416 ? new Date(Date.UTC(1899, 11, 30 + n)).toISOString().slice(0, 10) : null;
}

interface Period { from?: string; to?: string }

/** "Statement from 01/11/2026 to 30/11/2026", or a line for each: the days a statement says it covers, added to `said`. */
function readPeriod(text: string, said: Period): void {
  let done = 0;
  for (let i = 0; i < text.length; i++) {
    if (i > 0 && /[a-z\d]/i.test(text[i - 1]) && /[a-z\d]/i.test(text[i])) continue; // only where a word begins
    const found = readDate(text.slice(i));
    if (!found) continue;
    const word = text.slice(done, i);
    if (/\b(to|till|upto|end)\b|[-\u2013]\s*$/i.test(word) && (done > 0 || !/\bfrom\b/i.test(word))) said.to ??= found.date;
    else if (/\b(from|between|start|period)\b/i.test(word)) said.from ??= found.date;
    done = text.length - found.rest.length;
    i = done - 1;
  }
}

// ── Money ──────────────────────────────────────────────────────────────────────────────────────────────────────────

const MONEY = /^\(?([+\u2212-])?\s*(?:₹|rs\.?|inr)?\s*([+\u2212-])?\s*(\d[\d,]*(?:\.\d{1,2})?)\s*\)?\s*\(?\s*(cr|dr|c|d)?\.?\s*\)?$/i;

/** "1,20,450.00 Cr" → 12045000 paise and which side the bank marked it with. `strict`: with its paise, as every bank prints money on paper. */
export function readMoney(text: string, strict = false): { paise: number; side: 1 | -1 | 0 } | null {
  const s = text.trim();
  const m = MONEY.exec(s);
  if (!m || (strict && !/\.\d{2}(?!\d)/.test(s))) return null;
  const paise = Math.round(Number(m[3].replace(/,/g, "")) * 100);
  if (!Number.isFinite(paise)) return null;
  const mark = (m[4] ?? "").toLowerCase();
  const minus = (m[1] ?? m[2] ?? "+") !== "+" || (/^\(/.test(s) && !mark);
  return { paise, side: mark.startsWith("d") || minus ? -1 : mark.startsWith("c") ? 1 : 0 };
}

// ── From drafts to lines: the running balance decides ──────────────────────────────────────────────────────────────

/** One movement before it is known which way it went. All paise. */
interface Draft {
  date: string;
  text: string;
  /** What the columns or a Dr / Cr say, when they say it. */
  signed: number | null;
  /** The figures on the line that may be its amount, and where each ends on the page. */
  figures: { paise: number; end: number }[];
  balance: number | null;
}

const OPENING = /opening bal|brought forward|\bb\s?\/?\s?f\b|balance forward/i;
const CLOSING = /closing bal|carried forward|\bc\s?\/\s?f\b/i;
/** Two figures of one column end this near to each other on a page (points; a column is some sixty wide). */
const SAME_COLUMN = 12;

function settle(drafts: Draft[], opening: number | null, said: Period): BankStatement | null {
  if (drafts.length === 0) return null;
  const fits = (d: Draft, step: number) => step !== 0 && (d.signed !== null ? Math.abs(d.signed) === Math.abs(step) : d.figures.some((f) => f.paise === Math.abs(step)));
  const stepAt = (list: Draft[], i: number, start: number | null) => {
    const before = i > 0 ? list[i - 1].balance : start;
    return before === null || list[i].balance === null ? null : list[i].balance! - before;
  };
  const agree = (list: Draft[]) => list.reduce((n, d, i) => { const step = stepAt(list, i, null); return n + (step !== null && fits(d, step) ? 1 : 0); }, 0);

  // Some banks print the newest line first. Only one way round adds up.
  const turned = [...drafts].reverse();
  const newestFirst = agree(turned) > agree(drafts) || (agree(turned) === agree(drafts) && drafts[0].date > drafts[drafts.length - 1].date);
  const list = newestFirst ? turned : drafts;

  // Where money in and money out end on the page, learned from the lines the balance has already decided.
  const ends: Record<"in" | "out", number[]> = { in: [], out: [] };
  list.forEach((d, i) => {
    const step = stepAt(list, i, opening);
    const figure = step === null ? undefined : d.figures.find((f) => f.paise === Math.abs(step));
    if (step && figure) ends[step > 0 ? "in" : "out"].push(figure.end);
  });
  const middle = (all: number[]) => all.reduce((sum, n) => sum + n, 0) / all.length;
  /** For the one line without a balance before it: the side whose column it stands in. With one side known, the other is wherever that is not. */
  const byPlace = (d: Draft): number | null => {
    const figure = d.figures[0];
    // A table has no places (every end is 0): one column of amounts without a sign says nothing about the way.
    if (!figure || figure.end === 0 || (!ends.in.length && !ends.out.length)) return null;
    const fromIn = ends.in.length ? Math.abs(figure.end - middle(ends.in)) : null, fromOut = ends.out.length ? Math.abs(figure.end - middle(ends.out)) : null;
    const into = fromIn !== null && fromOut !== null ? fromIn < fromOut : fromIn !== null ? fromIn < SAME_COLUMN : fromOut! >= SAME_COLUMN;
    return into ? figure.paise : -figure.paise;
  };

  let gaps = 0;
  const lines: BankLine[] = [];
  list.forEach((d, i) => {
    const step = stepAt(list, i, opening);
    let paise: number | null;
    if (step !== null && fits(d, step)) paise = step;
    else {
      if (step !== null) gaps++;
      paise = d.signed ?? byPlace(d);
      if (paise === null) { if (step === null) gaps++; return; }
    }
    lines.push({ date: d.date, amount: paise / 100, text: tidy(d.text) });
  });
  if (lines.length === 0) return null;

  const first = lines[0].date, last = lines[lines.length - 1].date;
  const closing = list[list.length - 1].balance;
  return {
    lines, from: said.from && said.from < first ? said.from : first, to: said.to && said.to > last ? said.to : last,
    ...(closing === null ? {} : { closing: closing / 100 }), gaps,
  };
}

const tidy = (text: string) => text.replace(/\s+/g, " ").replace(/^[\s|:*-]+|[\s|:*-]+$/g, "").slice(0, 160);

// ── A table: CSV, Excel, or the web page some banks call Excel ─────────────────────────────────────────────────────

type Role = "date" | "valueDate" | "text" | "out" | "in" | "both" | "amount" | "balance" | "ref";

/** What a column heading means, whatever the bank calls it. */
function roleOf(heading: string): Role | null {
  const s = ` ${heading.toLowerCase().replace(/[^a-z]+/g, " ").trim()} `;
  if (s.length < 4 || s.length > 46) return null;
  if (/balance| bal /.test(s)) return "balance";
  const out = /withdraw|debit| dr |paid out|money out/.test(s), into = /deposit|credit| cr |paid in|money in/.test(s);
  if (out && into) return "both"; // "Dr / Cr": the word, or the amount with its word; what is in it decides
  if (out) return "out";
  if (into) return "in";
  if (/ date | dt /.test(s)) return /value/.test(s) ? "valueDate" : "date";
  if (/ type /.test(s)) return "both";
  if (/ id | no |ref|cheque|chq|utr|instr/.test(s)) return "ref";
  if (/narration|description|particular|remark|detail/.test(s)) return "text";
  return /amount| amt /.test(s) ? "amount" : null;
}

/**
 * The rows of a text file, whatever stands between its cells: the mark most lines agree on. A cell in quotes may hold that mark, and
 * some banks write ="01-11-2026" to keep Excel from changing a date. A quote nobody closed is a plain character.
 */
export function splitRows(text: string): string[][] {
  const lines = text.slice(0, 40_000).split(/\r?\n/);
  const by = ["\t", ",", ";", "|", "~", "^"]
    .map((mark) => ({ mark, n: lines.filter((l) => l.split(mark).length > 3).length }))
    .reduce((best, one) => (one.n > best.n ? one : best)).mark;
  const read = (quotes: boolean): string[][] | null => {
    const rows: string[][] = [];
    let row: string[] = [], cell = "", inside = false;
    const endCell = () => { row.push(cell.trim()); cell = ""; };
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (inside) {
        if (c !== '"') cell += c;
        else if (text[i + 1] === '"') { cell += c; i++; }
        else inside = false;
      } else if (quotes && c === '"' && /^\s*=?$/.test(cell)) { inside = true; cell = ""; }
      else if (c === by) endCell();
      else if (c === "\n") { endCell(); rows.push(row); row = []; }
      else if (c !== "\r") cell += c;
    }
    endCell();
    rows.push(row);
    return inside ? null : rows.filter((r) => r.some(Boolean));
  };
  return read(true) ?? read(false)!;
}

type Columns = Map<number, Role>;

function headingsOf(row: string[]): Columns | null {
  const columns: Columns = new Map();
  row.forEach((cell, i) => {
    const role = roleOf(cell);
    if (role) columns.set(i, role);
  });
  const roles = new Set(columns.values());
  const dated = roles.has("date") || roles.has("valueDate"), money = roles.has("out") || roles.has("in") || roles.has("amount") || roles.has("both");
  return dated && money && columns.size >= 3 ? columns : null;
}

/** Rows of cells, as a CSV or an Excel sheet holds them. Null when no row reads as a statement's headings. */
export function readTable(rows: string[][]): BankStatement | null {
  let columns: Columns | null = null;
  let opening: number | null = null;
  const said: Period = {};
  const drafts: Draft[] = [];
  /** Does this file keep its days as Excel numbers? Its first movement says; after that "45210" in a day's column is a sum of money. */
  let serial: boolean | null = null;

  for (const row of rows) {
    const whole = row.join(" ");
    const headings = headingsOf(row);
    if (headings) { columns ??= headings; continue; } // the same headings come back on every page
    if (!columns) { readPeriod(whole, said); continue; }

    const at = (role: Role): string[] => [...columns!].filter(([, r]) => r === role).map(([i]) => (row[i] ?? "").trim());
    const money = (role: Role) => at(role).map((c) => readMoney(c)).find((m) => m && m.paise > 0) ?? null;
    const days = [...at("date"), ...at("valueDate")], written = days.map((c) => readDate(c)?.date).find(Boolean);
    const day = written ?? (serial === false ? undefined : days.map(excelDate).find(Boolean)) ?? null;
    const words = at("text").filter(Boolean).join(" ") || row.filter((c, i) => !columns!.has(i) && /[a-z]{3}/i.test(c)).join(" ");

    const held = at("balance").map((c) => readMoney(c)).find(Boolean) ?? null;
    // "Dr" beside the balance (or in it) means the account is overdrawn. The word stands in the column after the balance.
    const balanceAt = [...columns].find(([, r]) => r === "balance")?.[0] ?? -1;
    const heldSide = held?.side || (/^\(?dr?\b/i.test((row[balanceAt + 1] ?? "").trim()) && columns.get(balanceAt + 1) === "both" ? -1 : 1);
    const balance = held ? held.paise * heldSide : null;

    if (OPENING.test(whole) && drafts.length === 0) { opening = balance ?? money("in")?.paise ?? opening; continue; }
    if (!day && (CLOSING.test(whole) || /\btotal\b/i.test(whole))) continue;

    const out = money("out"), into = money("in");
    let signed: number | null = null;
    let figure = 0;
    if (out || into) signed = (into?.paise ?? 0) - (out?.paise ?? 0);
    else {
      const one = money("amount") ?? money("both");
      const mark = [...columns].filter(([i, r]) => r === "both" && i !== balanceAt + 1).map(([i]) => (row[i] ?? "").trim())[0] ?? "";
      const side = one?.side || (/^\(?(d|dr|debit|paid|withdraw)/i.test(mark) ? -1 : /^\(?(c|cr|credit|received|deposit)/i.test(mark) ? 1 : 0);
      if (one) { figure = one.paise; if (side) signed = one.paise * side; }
    }

    const last = drafts[drafts.length - 1];
    if (signed === null && !figure) {
      // No amount: the rest of a long description, or a line about the balance only.
      if (!day && last && words && balance === null) last.text += ` ${words}`;
      continue;
    }
    // A bank that prints each day once. Its balance goes on from the row before; the figures under a table (the totals) do not.
    const step = last && balance !== null && last.balance !== null ? Math.abs(balance - last.balance) : 0;
    const goesOn = step > 0 && (step === Math.abs(signed ?? figure) || step === Math.abs(last.signed ?? last.figures[0]?.paise ?? 0));
    const date = day ?? (goesOn ? last.date : null);
    if (!date) continue;
    serial ??= !written;
    drafts.push({ date, text: words, signed, figures: figure ? [{ paise: figure, end: 0 }] : [], balance });
  }
  // One column of amounts where only what went out has a sign: the rest came in.
  if (drafts.some((d) => d.signed !== null && d.signed < 0) && drafts.every((d) => d.signed === null || d.signed < 0)) {
    for (const d of drafts) d.signed ??= d.figures[0].paise;
  }
  return settle(drafts, opening, said);
}

// ── A page: words with their places, from a PDF ────────────────────────────────────────────────────────────────────

/** One word on a page; `y` grows downwards. */
export interface Word { text: string; x: number; end: number; y: number; height: number }

interface PageRow { y: number; page: number; words: Word[] }

/** The words of each line, left to right. Some files place every letter by itself: letters that touch are one word again. */
function rowsOf(pages: Word[][]): PageRow[] {
  const rows: PageRow[] = [];
  pages.forEach((words, page) => {
    let row: PageRow | null = null;
    for (const w of [...words].sort((a, b) => a.y - b.y || a.x - b.x)) {
      if (!row || w.y - row.y > Math.max(2, w.height * 0.45)) { row = { y: w.y, page, words: [] }; rows.push(row); }
      row.words.push(w);
    }
  });
  for (const r of rows) {
    r.words = r.words.sort((a, b) => a.x - b.x).reduce<Word[]>((line, w) => {
      const last = line[line.length - 1];
      if (last && w.x - last.end < w.height * 0.12) line[line.length - 1] = { ...last, text: last.text + w.text, end: w.end };
      else line.push(w);
      return line;
    }, []);
  }
  return rows;
}

/** The day a row starts with, how many of its words that took, and what was left of the last one. A row may be numbered first. */
function dayOfRow(row: PageRow, next: PageRow | undefined): { date: string; used: number; rest: string; yearBelow?: boolean } | null {
  for (const skip of /^\d{1,5}[.)]?$/.test(row.words[0]?.text ?? "") ? [0, 1] : [0]) {
    const words = row.words.slice(skip, skip + 3).map((w) => w.text);
    // First, or "25 Nov 25 Nov" (the day, then the value date) would be read as a day of 2025.
    const short = NO_YEAR.exec(words.join(" "));
    const year = short && next?.page === row.page ? next.words.find((w) => /^20\d{2}$/.test(w.text) && Math.abs(w.x - row.words[skip].x) < 30) : undefined;
    const whole = short && year ? readDate(`${short[0]} ${year.text}`) : null;
    if (whole) return { date: whole.date, used: skip + short![0].trim().split(/\s+/).length, rest: "", yearBelow: true };
    for (let n = 1; n <= words.length; n++) {
      const found = readDate(words.slice(0, n).join(" "));
      if (found) return { date: found.date, used: skip + n, rest: found.rest.replace(/^[\s,-]*\d{1,2}:\d{2}(:\d{2})?/, "") }; // the time of day is no part of the words
    }
  }
  return null;
}

/** Every word of every page. Null when no line reads as a movement (a scanned picture, or not a statement). */
export function readPages(pages: Word[][]): BankStatement | null {
  const rows = rowsOf(pages);
  const drafts: Draft[] = [];
  const homes: { y: number; page: number; yearBelow?: boolean }[] = [];
  const loose: { row: PageRow; before: number }[] = [];
  let opening: number | null = null;
  const said: Period = {};

  rows.forEach((row, i) => {
    const whole = row.words.map((w) => w.text).join(" ");
    const figures = row.words.flatMap((w, at) => {
      const m = readMoney(w.text, true);
      if (!m) return [];
      // "1,234.00 Cr" in two words.
      const mark = m.side === 0 && /^\(?(cr|dr)\.?\)?$/i.exec(row.words[at + 1]?.text ?? "");
      return [{ paise: m.paise, side: mark ? (/d/i.test(mark[0]) ? -1 : 1) : m.side, x: w.x, end: w.end }];
    });
    const day = dayOfRow(row, rows[i + 1]);
    if (OPENING.test(whole) && figures.length > 0 && drafts.length === 0) {
      const f = figures[figures.length - 1];
      opening = f.paise * (f.side || 1);
      return;
    }
    if (!day || figures.length === 0 || (figures.length === 1 && CLOSING.test(whole))) {
      const headings = new Set(row.words.map((w) => roleOf(w.text)).filter(Boolean)).size >= 3; // they come back on every page
      if (!day && figures.length === 0 && !headings) loose.push({ row, before: drafts.length });
      if (drafts.length === 0) readPeriod(whole, said);
      return;
    }
    const held = figures.length > 1 ? figures[figures.length - 1] : null;
    const rest = (held ? figures.slice(0, -1) : figures).filter((f) => f.paise > 0);
    if (rest.length === 0) return; // the balance only: nothing moved
    const words = row.words.slice(day.used).filter((w) => !readMoney(w.text, true) && !/^(\(?(cr|dr)\.?\)?|inr|rs\.?|₹|-)$/i.test(w.text));
    // The value date is printed beside the first one.
    const text = [day.rest, ...words.map((w) => w.text)].join(" ").trim();
    drafts.push({
      date: day.date,
      text: readDate(text)?.rest ?? (day.yearBelow ? text.replace(NO_YEAR, "") : text),
      signed: rest.length === 1 && rest[0].side ? rest[0].paise * rest[0].side : null,
      figures: rest.map(({ paise, end }) => ({ paise, end })),
      balance: held ? held.paise * (held.side || 1) : null,
    });
    homes.push({ y: row.y, page: row.page, yearBelow: day.yearBelow });
  });

  // The other lines of a long description. A bank that centres them prints some above the line that carries the date.
  const centred = loose.some((l) => l.before === 0 && homes[0] && l.row.page === homes[0].page && homes[0].y - l.row.y > 0 && homes[0].y - l.row.y < 16);
  for (const { row, before } of loose) {
    const near = [before - 1, before].filter((n) => homes[n]?.page === row.page).sort((a, b) => Math.abs(homes[a].y - row.y) - Math.abs(homes[b].y - row.y));
    const to = centred ? near[0] : before - 1;
    if (to === undefined || to < 0 || homes[to]?.page !== row.page || Math.abs(homes[to].y - row.y) > 60) continue;
    const words = row.words.map((w) => w.text).join(" ").replace(homes[to].yearBelow ? /^(20\d{2}(\s+|$)){1,2}/ : "", "");
    if (/^page\b|generated|statement|www\.|computer/i.test(words) || OPENING.test(words) || CLOSING.test(words)) continue;
    drafts[to].text = homes[to].y > row.y ? `${words} ${drafts[to].text}` : `${drafts[to].text} ${words}`;
  }
  return settle(drafts, opening, said);
}

// ── Making the bank's words readable ───────────────────────────────────────────────────────────────────────────────

/** Codes that stand between slashes in a UPI or NEFT line and are nobody's name. */
const CODE = /^(upi|upiar|upiout|upiin|imps|neft|rtgs|nach|ach|ecs|pos|tpt|inb|inet|mob|mb|mmt|p2a|p2m|p2p|dr|cr|db|to|by|from|payment|pay|paid|collect|transfer|trf|trfr|tfr|na|null|none|ref|no|txn|[a-z]{4}0[a-z\d]{6}|sbin|barb|hdfc|icic|utib|kkbk|yesb|punb|cnrb|ubin|idib|airp|pytm|ibkl|fdrl|indb|ratn|idfb|\W*\d[\d\W]*)$/i;

/**
 * Who a line is about: "UPI/DR/633112345678/RAVI TEJA/SBIN/ravi@ybl/Rent" → "Ravi Teja". The bank's whole text when no part of it
 * looks like a name.
 */
export function bankName(text: string): string {
  const name = text.split(/[/|:*_-]/).map((part) => {
    const words = part.replace(/@.*$/, "").trim().split(/\s+/);
    while (words.length && CODE.test(words[0])) words.shift();
    while (words.length && CODE.test(words[words.length - 1])) words.pop();
    return words.join(" ");
  }).filter((p) => /[a-z]{3}/i.test(p)).sort((a, b) => score(b) - score(a))[0];
  const said = (name || text).trim();
  // Capitals only: "RAVI TEJA" → "Ravi Teja", but SMS and ATM stay.
  return said !== said.toUpperCase() ? said : said.replace(/[A-Z]+/g, (w) => (w.length < 4 && (!/[AEIOU]/.test(w) || /^(ATM|EMI|UPI|SBI|LIC)$/.test(w)) ? w : w[0] + w.slice(1).toLowerCase()));
}
/** Two words of letters are most likely a person or a shop; a handle such as "ravi.k99" is less. */
const score = (p: string) => (/^[a-z .&']+$/i.test(p) ? 20 : 0) + (p.includes(" ") ? 10 : 0) + Math.min(p.length, 9);

/** What a line most likely was, from the bank's own words: the form opens on it, and the person decides. */
export function bankGuess(text: string, out: boolean): { mode: "expense" | "income" | "transfer"; category?: string } {
  // Before the machine and the card: "ATM ANNUAL CHARGES" is a fee. A "RECHARGE" is none.
  if (out && /\bcharges?\b|\bchrg|\bchgs?\b|\bfee\b|\bgst\b|\btax\b|penal|\bmin bal/i.test(text)) return { mode: "expense", category: "Taxes & fees" };
  // "SELF" on a cheque is cash for oneself; "SELF CARE SALON" is a shop.
  if (/\batm\b|cash\s?(wdl|withdraw|wd)|\bself\b(?!\s+(?!chq|cheque|wdl|withdraw)[a-z])|\bcash dep|by cash|\bcdm\b/i.test(text)) return { mode: "transfer" };
  if (!out && /\bint(erest)?\b[. ]?(pd|paid|cr)|interest/i.test(text)) return { mode: "income", category: "Interest" };
  if (!out && /refund|reversal|\brev\b/i.test(text)) return { mode: "income", category: "Refund received" };
  return { mode: out ? "expense" : "income" };
}
