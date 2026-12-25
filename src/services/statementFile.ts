import { readPages, readTable, splitRows, type BankStatement, type Word } from "@/utils/bankStatement";
import { LockedSheet, readXls, readXlsx } from "@/utils/sheetFile";

/**
 * ── Opening a bank statement (2026-12-22) ──
 *
 * PDF, Excel or CSV, whatever the bank gave. **The file never leaves the device**: it is not uploaded, not kept, and not shown to
 * Gemini. It holds every payment and every name in the account, and the check needs none of that anywhere else. A password is used to open the file
 * and forgotten.
 *
 * The kind is told from the file's first bytes, not from its name: "statement.xls" from one bank is a web page, from another plain text.
 *
 * Load this file only when somebody picks a statement (`import()`), and the PDF reader (Mozilla's pdf.js) only for a PDF.
 */

/** `locked-sheet`: an Excel file with a password; only a PDF can be opened with one here. */
export type StatementProblem = "password" | "wrong-password" | "locked-sheet" | "scan" | "unread" | "big" | "offline";

export class StatementError extends Error {
  constructor(public problem: StatementProblem) {
    super(problem);
    this.name = "StatementError";
  }
}

const BIGGEST = 25 * 1024 * 1024;
const MOST_PAGES = 300;

export async function openStatement(file: Blob, password?: string): Promise<BankStatement> {
  if (file.size > BIGGEST) throw new StatementError("big");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let statement: BankStatement | null;
  try { statement = await read(bytes, password); }
  catch (e) {
    if (e instanceof StatementError) throw e;
    if (e instanceof LockedSheet) throw new StatementError("locked-sheet");
    console.warn("[money] The statement could not be read:", e);
    statement = null;
  }
  if (!statement) throw new StatementError("unread");
  return statement;
}

async function read(bytes: Uint8Array, password?: string): Promise<BankStatement | null> {
  const start = String.fromCharCode(...bytes.subarray(0, 1024));
  if (start.includes("%PDF-")) return readPages(await wordsOfPdf(bytes, password));
  if (start.startsWith("PK\u0003\u0004")) return fullest(await readXlsx(bytes));
  if (start.startsWith("\u00d0\u00cf\u0011\u00e0")) return fullest(readXls(bytes));
  const text = decode(bytes);
  return /<(table|html|tr)\b/i.test(text.slice(0, 5000)) ? fullest([rowsOfPage(text)]) : readTable(splitRows(text));
}

/** The sheet that holds the statement: the one with the most movements. */
function fullest(sheets: string[][][]): BankStatement | null {
  return sheets.map(readTable).reduce<BankStatement | null>((best, s) => (s && (!best || s.lines.length > best.lines.length) ? s : best), null);
}

function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { return new TextDecoder("windows-1252").decode(bytes); }
}

/** The table rows of a web page some banks save as ".xls". Read as a document nobody shows: nothing in it runs or loads. */
function rowsOfPage(html: string): string[][] {
  const page = new DOMParser().parseFromString(html, "text/html");
  return [...page.querySelectorAll("tr")].map((tr) => [...tr.cells].flatMap((c) => [(c.textContent ?? "").replace(/\s+/g, " ").trim(), ...Array(Math.min(20, Math.max(0, c.colSpan - 1))).fill("")]));
}

async function wordsOfPdf(bytes: Uint8Array, password?: string): Promise<Word[][]> {
  const [pdf, worker] = await Promise.all([import("pdfjs-dist/legacy/build/pdf.mjs"), import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url")])
    .catch(() => { throw new StatementError("offline"); });
  pdf.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdf.getDocument({ data: bytes, password, isEvalSupported: false, disableFontFace: true, stopAtErrors: false, verbosity: 0 });
  try {
    const doc = await task.promise.catch((e: { name?: string; code?: number }) => {
      if (e?.name !== "PasswordException") throw e;
      throw new StatementError(e.code === pdf.PasswordResponses.INCORRECT_PASSWORD ? "wrong-password" : "password");
    });
    if (doc.numPages > MOST_PAGES) throw new StatementError("big"); // not half of it, as if it were the whole
    const pages: Word[][] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const { transform } = page.getViewport({ scale: 1 });
      const { items } = await page.getTextContent();
      pages.push(items.flatMap((item) => ("str" in item ? wordsOf(item.str, item.width, pdf.Util.transform(transform, item.transform)) : [])));
      page.cleanup();
    }
    if (pages.every((p) => p.length === 0)) throw new StatementError("scan");
    return pages;
  } finally {
    void task.destroy();
  }
}

/** A run of text is one or more words; the room between them is shared out by their letters. */
function wordsOf(text: string, width: number, [, , c, d, x, y]: number[]): Word[] {
  const letter = width / Math.max(1, text.length), height = Math.hypot(c, d);
  return [...text.matchAll(/\S+/g)].map((m) => ({ text: m[0], x: x + m.index! * letter, end: x + (m.index! + m[0].length) * letter, y, height }));
}
