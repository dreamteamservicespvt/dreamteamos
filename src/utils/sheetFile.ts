/**
 * ── The cells of an Excel file (2026-12-22) ──
 *
 * Banks hand out statements as Excel files, old (.xls) and new (.xlsx). The monthly balance check needs their cells as text and nothing else: no
 * styles, no formulas, no writing. That is these two small readers; a spreadsheet library is ten times the size, and the free one on
 * npm is no longer looked after. A file this cannot read says so, and the PDF or CSV of the same statement works.
 *
 * Both give every sheet as rows of text. A date comes as Excel keeps it, the number of days since 1899 (`utils/bankStatement` reads it).
 */

/** The file is locked with a password. */
export class LockedSheet extends Error {}

/** Rounded to paise. A day with its time in the last minutes (46371.998) must not become the next day. */
const asText = (n: number): string => {
  if (!Number.isFinite(n)) return "";
  const round = Math.round(n * 100) / 100;
  return String(round % 1 === 0 && round - n > 1e-6 && n > 36_526 && n < 73_416 ? Math.floor(n) : round);
};

/** Puts a cell in its place; the ones left out stay empty. */
function put(rows: string[][], row: number, col: number, text: string): void {
  if (row > 65_535 || col > 255) return;
  const cells = (rows[row] ??= []);
  while (cells.length < col) cells.push("");
  cells[col] = text.trim();
}
const filled = (rows: string[][]): string[][] => rows.filter((r) => r?.some(Boolean));

// ── .xlsx: a zip of XML files ──────────────────────────────────────────────────────────────────────────────────────

/** Unpacks the files of a zip whose names fit. */
async function unzip(bytes: Uint8Array, wanted: RegExp): Promise<Map<string, string>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("not a zip");
  const out = new Map<string, string>();
  let at = view.getUint32(end + 16, true);
  for (let n = view.getUint16(end + 10, true); n > 0 && view.getUint32(at, true) === 0x02014b50; n--) {
    const packed = view.getUint16(at + 10, true), size = view.getUint32(at + 20, true), nameLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    const local = view.getUint32(at + 42, true);
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    if (!wanted.test(name)) continue;
    const from = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = bytes.slice(from, from + size);
    out.set(name, packed === 0 ? new TextDecoder().decode(data) : await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text());
  }
  return out;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const plain = (xml: string): string => xml.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) =>
  (hex || dec ? String.fromCodePoint(Math.min(0x10ffff, parseInt(hex ?? dec, hex ? 16 : 10))) : ENTITIES[name] ?? all));
/** The text inside every <t> of a piece, one after the other; the small letters above Japanese words (<rPh>) left out. */
const wordsIn = (xml: string): string => [...xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, "").matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((m) => plain(m[1])).join("");

export async function readXlsx(bytes: Uint8Array): Promise<string[][][]> {
  const files = await unzip(bytes, /^xl\/(sharedStrings|worksheets\/[^/]+)\.xml$/i);
  const strings = [...(files.get("xl/sharedStrings.xml") ?? "").matchAll(/<(?:\w+:)?si(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?si>/g)].map((m) => wordsIn(m[1]));
  return [...files].filter(([name]) => /worksheets/i.test(name)).map(([, xml]) => {
    const rows: string[][] = [];
    for (const row of xml.matchAll(/<(?:\w+:)?row\b[^>]*>([\s\S]*?)<\/(?:\w+:)?row>/g)) {
      const cells: string[][] = [];
      let next = 0;
      for (const c of row[1].matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
        const letters = /\br="([A-Z]+)/.exec(c[1])?.[1];
        const col = letters ? [...letters].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1 : next;
        next = col + 1;
        const type = /\bt="(\w+)"/.exec(c[1])?.[1] ?? "n", inside = c[2] ?? "";
        const value = plain(/<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(inside)?.[1] ?? "");
        const text = type === "s" ? strings[Number(value)] ?? "" : type === "inlineStr" ? wordsIn(inside) : type === "n" ? (value ? asText(Number(value)) : "") : value;
        if (text) put(cells, 0, col, text);
      }
      if (cells[0]) rows.push(cells[0]);
    }
    return filled(rows);
  });
}

// ── .xls: records (BIFF) inside a small file system of its own (OLE) ───────────────────────────────────────────────

/** The workbook's stream out of the file system it sits in. */
function workbookOf(bytes: Uint8Array): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sector = 1 << view.getUint16(30, true), small = 1 << view.getUint16(32, true);
  const at = (n: number) => (n + 1) * sector;
  const END = 0xfffffffa; // from here up a number is a mark, not a place
  const table: number[] = [];
  const list = Array.from({ length: 109 }, (_, i) => view.getUint32(76 + i * 4, true));
  for (let n = view.getUint32(68, true), left = view.getUint32(72, true); n < END && left > 0; left--) {
    for (let i = 0; i < sector / 4 - 1; i++) list.push(view.getUint32(at(n) + i * 4, true));
    n = view.getUint32(at(n) + sector - 4, true);
  }
  for (const n of list) if (n < END) for (let i = 0; i < sector / 4; i++) table.push(view.getUint32(at(n) + i * 4, true));

  const chain = (first: number, next: number[]) => {
    const places: number[] = [];
    for (let n = first; n < END && n !== undefined && places.length <= next.length; n = next[n]) places.push(n);
    return places;
  };
  const joined = (first: number): Uint8Array => {
    const places = chain(first, table), out = new Uint8Array(places.length * sector);
    places.forEach((n, i) => out.set(bytes.subarray(at(n), at(n) + sector), i * sector));
    return out;
  };

  const names = joined(view.getUint32(48, true)), entry = new DataView(names.buffer);
  let root: number | null = null, book: { first: number; size: number } | null = null;
  for (let e = 0; e + 128 <= names.length; e += 128) {
    const name = new TextDecoder("utf-16le").decode(names.subarray(e, e + Math.max(0, Math.min(64, entry.getUint16(e + 64, true)) - 2)));
    const first = entry.getUint32(e + 116, true);
    if (names[e + 66] === 5) root = first;
    else if (/^(workbook|book)$/i.test(name)) book = { first, size: entry.getUint32(e + 120, true) };
    else if (/^encryptedpackage$/i.test(name)) throw new LockedSheet(); // a new Excel file with a password is kept in the old wrapping
  }
  if (!book) throw new Error("no workbook inside");
  if (book.size >= view.getUint32(56, true) || root === null) return joined(book.first).subarray(0, book.size);
  // A short stream is kept in small pieces inside another one.
  const pieces = joined(root), sizes = joined(view.getUint32(60, true)), smallView = new DataView(sizes.buffer);
  const smallTable = Array.from({ length: sizes.length / 4 }, (_, i) => smallView.getUint32(i * 4, true));
  const places = chain(book.first, smallTable), out = new Uint8Array(places.length * small);
  places.forEach((n, i) => out.set(pieces.subarray(n * small, (n + 1) * small), i * small));
  return out.subarray(0, book.size);
}

const letters = (bytes: Uint8Array, wide: boolean) => new TextDecoder(wide ? "utf-16le" : "windows-1252").decode(bytes);

/** The shared strings, which run on over several records; a string cut in its middle says again how wide its letters are. */
function sharedStrings(parts: Uint8Array[]): string[] {
  let part = 0, at = 8;
  const more = () => part < parts.length && (at < parts[part].length || part + 1 < parts.length);
  const byte = () => { while (part < parts.length && at >= parts[part].length) { part++; at = 0; } return parts[part]?.[at++] ?? 0; };
  const short = () => byte() + byte() * 256;
  const skip = (n: number) => { for (; n > 0 && more(); n--) byte(); };
  const total = new DataView(parts[0].buffer, parts[0].byteOffset).getUint32(4, true);
  const out: string[] = [];
  while (out.length < total && more()) {
    let left = short();
    let flags = byte();
    const runs = flags & 8 ? short() : 0, extra = flags & 4 ? short() + short() * 65_536 : 0;
    let text = "";
    while (left > 0 && part < parts.length) {
      if (at >= parts[part].length) { part++; at = 0; if (part >= parts.length) break; flags = parts[part][at++]; }
      const width = flags & 1 ? 2 : 1, n = Math.min(left, Math.floor((parts[part].length - at) / width));
      if (n === 0) { at = parts[part].length; continue; }
      text += letters(parts[part].subarray(at, at + n * width), width === 2);
      at += n * width;
      left -= n;
    }
    skip(runs * 4 + extra);
    out.push(text);
  }
  return out;
}

export function readXls(bytes: Uint8Array): string[][][] {
  const book = workbookOf(bytes), view = new DataView(book.buffer, book.byteOffset, book.byteLength);
  const sheets: string[][][] = [];
  let strings: string[] = [], rows: string[][] | null = null, waiting: [number, number] | null = null, old = false;

  /** A number packed into 30 bits: a whole one or the front half of a longer one, perhaps in hundredths. */
  const packed = (at: number): number => {
    const raw = view.getInt32(at, true);
    let n: number;
    if (raw & 2) n = raw >> 2;
    else { const d = new DataView(new ArrayBuffer(8)); d.setInt32(4, raw & ~3, true); n = d.getFloat64(0, true); }
    return raw & 1 ? n / 100 : n;
  };
  const textAt = (at: number, end: number): string => {
    const n = view.getUint16(at, true), wide = !old && (book[at + 2] & 1) === 1, from = at + (old ? 2 : 3);
    return letters(book.subarray(from, Math.min(end, from + n * (wide ? 2 : 1))), wide);
  };

  for (let at = 0; at + 4 <= book.length;) {
    const id = view.getUint16(at, true), size = view.getUint16(at + 2, true), d = at + 4, end = Math.min(book.length, d + size);
    at = d + size;
    if (id === 0x0809) { // a new part begins: the workbook itself, or one sheet
      old = view.getUint16(d, true) < 0x0600;
      rows = view.getUint16(d + 2, true) === 0x0010 ? [] : null;
      if (rows) sheets.push(rows);
    } else if (id === 0x002f) throw new LockedSheet();
    else if (id === 0x00fc) {
      const parts = [book.subarray(d, end)];
      while (at + 4 <= book.length && view.getUint16(at, true) === 0x003c) { const n = view.getUint16(at + 2, true); parts.push(book.subarray(at + 4, at + 4 + n)); at += 4 + n; }
      strings = sharedStrings(parts);
    } else if (id === 0x0207 && rows && waiting) { put(rows, ...waiting, textAt(d, end)); waiting = null; } // the words a formula gave
    else if (rows && size >= 6) {
      const row = view.getUint16(d, true), col = view.getUint16(d + 2, true);
      if (id === 0x00fd) put(rows, row, col, strings[view.getUint32(d + 6, true)] ?? "");
      else if (id === 0x0204 || id === 0x00d6) put(rows, row, col, textAt(d + 6, end));
      else if (id === 0x0203) put(rows, row, col, asText(view.getFloat64(d + 6, true)));
      else if (id === 0x027e) put(rows, row, col, asText(packed(d + 6)));
      else if (id === 0x00bd) for (let c = 0; d + 4 + c * 6 + 6 <= end - 2; c++) put(rows, row, col + c, asText(packed(d + 6 + c * 6)));
      else if (id === 0x0006) {
        if (view.getUint16(d + 12, true) !== 0xffff) put(rows, row, col, asText(view.getFloat64(d + 6, true)));
        else if (book[d + 6] === 0) waiting = [row, col];
      }
    }
  }
  return sheets.map(filled);
}
