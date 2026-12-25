import { bringsLabel, checkDetail, DETAIL_FIELDS, fieldProblem, isCardNumber, isGstin, isLabel, readDetails, usualTitle, type Detail, type DetailDraft, type ReadDetails } from "@/utils/moneyDetails";
import { cellsOfText, certain, papersIn, rowsWithNames, type Cell } from "@/utils/papers";
import type { ReadLine } from "@/utils/textInPicture";

/**
 * What the reader on the phone saw in a photo (lines, each with its place; `utils/textInPicture`) → the fields of "My details". Whatever has no check
 * digit and was not read well, twice the same, is named in `unsure`: only that is ever asked of the person.
 */

/** Set straight, as if the photo had been taken exactly upright: what stands on one line has one height. */
export function cellsOf(lines: ReadLine[]): Cell[] {
  const long = lines.filter((l) => l.half > l.tall * 1.5), lean = long.map((l) => Math.atan2(l.uy, l.ux)).sort((a, b) => a - b)[long.length >> 1] ?? 0;
  const c = Math.cos(lean), s = Math.sin(lean);
  return lines.filter((l) => l.text.trim() && l.sure > 0.55).flatMap((l): Cell[] => {
    const x = l.cx * c + l.cy * s, y = l.cy * c - l.cx * s, one = { x0: x - l.half, x1: x + l.half, y, tall: l.tall * 2, least: l.least, sure: l.sure, each: l.each }, from = l.text.length - l.text.trimStart().length;
    // Two columns that ran into each other: "PADMA PRIYA KOTHAPALLESC : CNRB0523105". The name lost its end there.
    const m = /^(.*?\S)\s*(IFS[CG]|.?FSC|ESC|SC)\s*(?:Code)?\s*:\s*([A-Z]{4}[0O][A-Z0-9]{6})$/i.exec(l.text.trim());
    if (m && !/^\W*(?:rtgs|neft|bank)?\W*(?:if?s?)?$/i.test(m[1])) { const cut = one.x0 + (one.x1 - one.x0) * (m[1].length / l.text.length); return [{ ...one, text: m[1], x1: cut, each: l.each.slice(from, from + m[1].length).map((e, i) => (/^IFSC$/.test(m[2]) || i < m[1].length - 2 ? e : 0)) }, { ...one, text: `IFSC : ${m[3]}`, each: [1, 1, 1, 1, 1, 1, 1, ...l.each.slice(from + l.text.trim().length - m[3].length)], x0: cut + one.tall }]; }
    return [{ ...one, text: l.text.trim(), each: l.each.slice(from) }];
  });
}

/** The cells as rows, the way a person reads a passbook: "A/c No" and the number far to the right of it are one row, two columns side by side are two. */
export function rowsOf(cells: Cell[]): string[] {
  const rows: Cell[][] = [];
  for (const one of [...cells].sort((a, b) => a.y - b.y)) {
    const row = rows[rows.length - 1], mid = row && row.reduce((n, x) => n + x.y, 0) / row.length;
    if (row && Math.abs(one.y - mid) < Math.max(one.tall, row[0].tall) * 0.5) row.push(one); else rows.push([one]);
  }
  return rows.flatMap((row) => {
    const out: string[] = [];
    let before: Cell | null = null;
    for (const c of row.sort((a, b) => a.x0 - b.x0)) {
      const last = out[out.length - 1];
      const joins = before && (/^\s*:/.test(c.text) || /:\s*$/.test(last) || isLabel(last) || (!bringsLabel(c.text) && (c.x0 - before.x1 < Math.max(c.tall, before.tall) * 1.2 || (/^[\d ]+$/.test(c.text) && /\d$/.test(last)))));
      // A label in a column of its own: said with a colon, or "Name" beside "RAVI KUMAR" would only be three words.
      if (joins) out[out.length - 1] = isLabel(last) && !/:\s*$/.test(last) && !/^\s*:/.test(c.text) && !isLabel(c.text) ? `${last} : ${c.text}` : `${last} ${c.text}`; else out.push(c.text);
      before = c;
    }
    return out;
  });
}

/** What a camera makes of printed words: "Alc No", "IFSC Gode". Only labels are put right; a number is never changed here. */
export function mendRow(row: string): string {
  return row
    .replace(/^[\s[\]{}|_\\«»“”"'`~=—–-]+/, "").replace(/[\s[\]{}|_\\«»=—–]+$/, "")
    .replace(/\bA\s?[l1I|/\\]\s?[ce]\b\.?/g, "A/c").replace(/\b[Ii1l]FS[CG]\b/g, "IFSC").replace(/\bIFSC\s*[CG]ode\b/i, "IFSC Code")
    // The fifth of an IFSC, and a gap inside it.
    .replace(/\b([A-Z]{4})\s?[0OQD]\s?((?:[A-Z0-9]\s?){5}[A-Z0-9])\b(?=\s|$|[.,|\]])/g, (all, bank: string, rest: string) => { const r = rest.replace(/\s/g, ""); return (r.match(/\d/g)?.length ?? 0) >= 4 ? `${bank}0${r}` : all; });
}

export interface PictureRead extends ReadDetails {
  /** "bank.number": nobody could confirm it. */
  unsure: string[];
}

const bare = (s: string): string => s.replace(/[\s.:,/-]/g, "").toUpperCase().replace(/O/g, "0");
export function readPicture(lines: ReadLine[]): PictureRead {
  const cells = cellsOf(lines), rows = rowsOf(cells).map(mendRow), { drafts: found, leftOut } = readDetails(rows.join("\n"), cells), unsure: string[] = [];
  const papers = papersIn(cells);
  const drafts = found.map((d) => {
    const own = papers.find((p) => p.kind === d.kind);
    for (const [key, v] of Object.entries(d.fields)) {
      // "Savings", "Debit", "Male": only a known word becomes one of these, so being found is being certain.
      if (key === "type" || key === "gender") continue;
      if (own?.fields[key] ? own.proven.includes(key) : (d.kind === "card" && key === "number" && isCardNumber(v)) || (key === "gstin" && isGstin(v))) continue;
      const at = cells.filter((c) => bare(c.text).includes(bare(v)));
      // Worked out from something else (the bank out of the IFSC, "Savings"): not in the photo as it stands, and as right as that is.
      if (own?.fields[key] || (at.length ? !at.some((c) => certain(c, v)) : key !== "bank")) unsure.push(`${d.kind}.${key}`);
    }
    return d;
  });
  if (!drafts.length) {
    const extras = rowsWithNames(cellsOfText(rows.join("\n")));
    if (extras.length > 1) drafts.push({ kind: "other", fields: {}, extras, title: headline(cells) });
  }
  // A lone address or phone beside a bank's page is the bank's, not something to keep.
  const real = drafts.filter((d) => !["address", "upi"].includes(d.kind));
  return { drafts: real.length ? drafts.filter((d) => d.kind !== "address") : drafts, leftOut, unsure };
}

/** The biggest line near the top names a paper nobody here knows. */
function headline(cells: Cell[]): string {
  const from = Math.min(...cells.map((c) => c.y)), to = Math.max(...cells.map((c) => c.y));
  return (cells.filter((c) => c.y < from + (to - from) * 0.4 && /[A-Za-z]{4}/.test(c.text) && !c.text.includes(":") && c.sure > 0.9).sort((a, b) => b.tall - a.tall)[0]?.text ?? "").slice(0, 60);
}

const SAME: Partial<Record<string, string>> = { bank: "number", card: "number", upi: "upi", pan: "pan", gst: "gstin" };
/** The names on the two agree: one word of three letters or more is in both (a camera may misread the other). Null: one of them has none. */
function sameName(a: DetailDraft, b: DetailDraft): boolean | null {
  const words = (d: DetailDraft) => (d.fields.name ?? "").toUpperCase().split(/[^\p{L}\p{M}]+/u).filter((w) => w.length > 2);
  const x = words(a), y = words(b);
  return x.length && y.length ? x.some((w) => y.includes(w)) : null;
}
/** Do the two speak of the same thing? A number that differs says no; one side of a card may not carry it. Without a number on both, a bank account of another name or another IFSC is another account. */
export function sameThing(a: DetailDraft, b: DetailDraft): boolean {
  if (a.kind !== b.kind || a.kind === "other" || a.kind === "address") return false;
  const key = SAME[a.kind] ?? "number", x = a.fields[key], y = b.fields[key];
  if (x && y) return x === y;
  return a.kind !== "bank" || (sameName(a, b) !== false && (!a.fields.ifsc || !b.fields.ifsc || a.fields.ifsc === b.fields.ifsc));
}
/** Front and back, or two photos of one passbook: one detail. What was already there stays. */
export function joined(a: DetailDraft, b: DetailDraft): DetailDraft {
  const fields = { ...b.fields, ...Object.fromEntries(Object.entries(a.fields).filter(([, v]) => v)) }, named = a.title && a.title !== usualTitle(a);
  return { ...a, fields, title: named ? a.title : usualTitle({ kind: a.kind, fields }) };
}

/** The photo's text as it stands, for a paper with nothing recognisable in it. */
export const plainRows = (lines: ReadLine[]): string => rowsOf(cellsOf(lines)).map((r) => r.trim()).filter((r) => /[A-Za-z0-9]{3}/.test(r)).slice(0, 12).join("\n");

/** A place in the photo, as its four corners. */
export type Patch = [number, number][];
/**
 * Where a CVV stands: to be covered before the photo is kept. With its word beside it, or (on the back of a card, where it mostly has none) as a lone group of
 * three digits, or as the last three behind the card's four in the signature strip. An American Express has four, alone, on its front.
 * `sure`: one of them stands where a CVV stands (its word or the signature beside it, or behind the card's last four). Any other lone group is covered too, but it may
 * be something else: "covered" is said, and nobody is asked to look, only when it is sure.
 */
export function secretsIn(lines: ReadLine[]): { patches: Patch[]; sure: boolean; missed: boolean } {
  const out: Patch[] = [], all = lines.map((l) => l.text).join(" ");
  // The last four of each card number, line by line: joined with the next line's digits it would be no number any more.
  const ends = lines.flatMap((l) => l.text.match(/(?:\d[ -]?){12,18}\d/g) ?? []).map((n) => n.replace(/\D/g, "")).filter(isCardNumber).map((n) => n.slice(-4));
  const card = ends.length > 0 || (all.match(/(?:\d[ -]?){12,18}\d/g) ?? []).some((n) => isCardNumber(n.replace(/\D/g, ""))) || /valid\s*thru|\bcvv|authori[sz]ed\s*signature|\bvisa\b|mastercard|\brupay\b/i.test(all);
  // Its number in its own three groups is enough, also with a digit misread.
  const amex = /american\s*express|\bamex\b/i.test(all) || /(?:^|\D)3[47]\d{2}[ -]\d{6}[ -]\d{5}(?!\d)/.test(all) || [...all.matchAll(/(?:^|\D)(3[47]\d{13})(?!\d)/g)].some((m) => isCardNumber(m[1]));
  const word = /\b(?:cvv2?|cvc2?|cvn|csc|cid)\b/i, side = /\bcvv|\bcvc|\bcvn\b|authori[sz]ed\s*sign|not\s*valid\s*unless/i;
  /** What only a card's back says. With the number there too (cards of today), the one lone group of three is the CVV. */
  const back = side.test(all) || (card && /if\s*found|not\s*transferable/i.test(all)), alone = back && ends.length > 0 && lines.filter((l) => /^\W*\d{3}\W*$/.test(l.text)).length === 1;
  /** How far o stands from l: along its row, and across it. */
  const off = (l: ReadLine, o: ReadLine) => { const dx = o.cx - l.cx, dy = o.cy - l.cy; return { along: dx * l.ux + dy * l.uy, across: Math.abs(dy * l.ux - dx * l.uy) }; };
  const near = (l: ReadLine, what: RegExp) => lines.some((o) => { const d = off(l, o); return o !== l && what.test(o.text) && d.across < l.tall * 8 && Math.abs(d.along) < o.half + l.half + l.tall * 14; });
  /** In the band of the signature: the strip runs across the whole card, the CVV stands at its end. */
  const signed = (l: ReadLine) => lines.some((o) => o !== l && side.test(o.text) && off(l, o).across < l.tall * 8);
  /** The first four of an American Express number whose other groups were read apart, behind it in the same row. */
  const first = (l: ReadLine) => lines.some((o) => { const d = off(l, o); return o !== l && /^\W*\d{6}(?!\d)/.test(o.text) && d.along > 0 && d.across < l.tall; });
  /** An American Express's code: the only four digits alone, above its number and to the right; no year, no 1800 number, not the beginning of the card's own. */
  const code = (l: ReadLine) => !/^\W*(?:19|20|3[47]|18[06]0)/.test(l.text) && lines.filter((o) => /^\W*\d{4}\W*$/.test(o.text)).length === 1 && lines.some((o) => {
    if (o === l || !/(?:^|\D)3[47]\d{2}[ -]?\d{6}[ -]?\d{5}(?!\d)/.test(o.text)) return false;
    const dx = l.cx - o.cx, dy = l.cy - o.cy;
    return dx * o.ux + dy * o.uy > 0 && dy * o.ux - dx * o.uy < -o.tall / 2;
  });
  let sure = false;
  /** The letters from..to of a line, with some air. */
  const patch = (l: ReadLine, from: number, to: number) => {
    const span = l.half * 2, per = span / Math.max(1, l.text.length), at = (i: number) => (l.at?.[i] ?? (i + 0.5) / l.text.length) * span - l.half;
    const a = at(from) - per * 0.9, b = at(to) + per * 0.9, t = l.tall * 1.25;
    out.push(([[a, -t], [b, -t], [b, t], [a, t]] as const).map(([u, v]) => [l.cx + l.ux * u - l.uy * v, l.cy + l.uy * u + l.ux * v]));
  };
  for (const l of lines) {
    const said = /\b(?:cvv2?|cvc2?|cvn|csc|cid)\b\W*(?:no\.?\W*)?(\d{3,4})(?!\d)/i.exec(l.text);
    if (said) { const i = said.index + said[0].length - said[1].length; patch(l, i, i + said[1].length - 1); sure = true; continue; }
    const lone = /^\W*(\d{3})\W*$/.exec(l.text) ?? (amex && !first(l) ? /^\W*(\d{4})\W*$/.exec(l.text) : null) ?? (card ? /^\W*(?:\d{4}|[X*]{4})\s+(\d{3})\W*$/.exec(l.text) : null);
    if (!lone) continue;
    const strip = /(\d{4}|[X*]{4})\s+\d{3}\W*$/.exec(l.text)?.[1];
    // Four and three may be the bank's 1800 number.
    const fits = near(l, word) || (lone[1].length === 4 ? code(l) : strip ? /\D/.test(strip) || ends.includes(strip) || (signed(l) && !/^18[06]0$/.test(strip)) : alone || signed(l));
    if (fits) sure = true;
    if (fits || card || amex) { const i = l.text.indexOf(lone[1], lone[0].length - lone[1].length - 2 < 0 ? 0 : lone[0].trimEnd().length - lone[1].length); patch(l, Math.max(0, i), Math.max(0, i) + lone[1].length - 1); }
  }
  // The side of a card where the CVV stands (an American Express: either), and nothing there that is surely it.
  return { patches: out, sure, missed: !sure && (amex || back) };
}

// ── Several photos, and what is there already ───────────────────────────────────────

export interface Found { draft: DetailDraft; /** "bank.number": nobody could confirm it. */ unsure: string[]; /** Which of the photos show it. */ shots: number[]; had?: Detail }
const same = (a: string | undefined, b: string | undefined): boolean => !!a && !!b && bare(a) === bare(b);
/** What the photos show, each thing once: front and back are one card, and what was kept before is filled up, not kept twice. */
export function gathered(shots: Pick<PictureRead, "drafts" | "unsure">[], all: Detail[] = []): Found[] {
  const out: Found[] = [];
  shots.forEach((shot, n) => {
    for (const draft of shot.drafts) {
      const at = out.findIndex((f) => sameThing(f.draft, draft)), was = out[at], unsure = shot.unsure.filter((u) => u.startsWith(`${draft.kind}.`));
      if (!was) { out.push({ draft, unsure, shots: [n] }); continue; }
      const doubt = (list: string[], key: string) => list.includes(`${draft.kind}.${key}`);
      // The certain one of two wins; the same in both photos is certain.
      const better = Object.fromEntries(Object.entries(draft.fields).filter(([k, v]) => v && doubt(was.unsure, k) && !doubt(unsure, k)));
      const both = joined({ ...was.draft, fields: { ...was.draft.fields, ...better } }, draft);
      const open = Object.keys(both.fields).filter((k) => !same(was.draft.fields[k], draft.fields[k]) && (both.fields[k] === was.draft.fields[k] ? doubt(was.unsure, k) : doubt(unsure, k)));
      // The number of one photo and the IFSC of another, with nothing that says they belong together: somebody looks before money is sent there.
      const [number, code] = was.draft.fields.number ? [was.draft, draft] : [draft, was.draft];
      if (draft.kind === "bank" && !code.fields.number && !number.fields.ifsc && both.fields.ifsc && !sameName(was.draft, draft) && !open.includes("ifsc")) open.push("ifsc");
      out[at] = { draft: both, unsure: open.map((k) => `${draft.kind}.${k}`), shots: [...was.shots, n] };
    }
    // The back of a card has nothing that can be read as a card: it goes with the front.
    if (!shot.drafts.length && shots.length > 1 && out.length) out[out.length - 1].shots.push(n);
  });
  return out.map((f) => {
    // A date or a name half read is worth nothing: left empty, it does not stand in the way of the rest.
    const fields = Object.fromEntries(Object.entries(f.draft.fields).filter(([k, v]) => { const at = DETAIL_FIELDS[f.draft.kind].find((x) => x.key === k); return !at || at.must || !fieldProblem(f.draft.kind, at, v); }));
    return { ...f, draft: { ...f.draft, fields } };
  }).map((f) => {
    const key = SAME[f.draft.kind] ?? "number", had = all.find((d) => d.kind === f.draft.kind && same(d.fields[key], f.draft.fields[key]));
    if (!had) return f;
    const { id: _id, owner: _owner, photos: _photos, ...kept } = had;
    return { ...f, had, draft: joined(kept, f.draft), unsure: f.unsure.filter((u) => !had.fields[u.split(".")[1]]) };
  });
}
/**
 * A CVV may still stand open in one of its photos: somebody has to look before it is kept (a CVV is never kept). So it is with a photo that could not be
 * read, with a card's back (or an American Express) on which nothing was found that is surely the CVV, and with a photo that shows nothing known, next to a card.
 */
export function cvvMayShow(f: Pick<Found, "shots">, shots: (Pick<PictureRead, "drafts"> & { covered?: boolean; failed?: boolean; missed?: boolean })[]): boolean {
  const cards = shots.some((s) => s.drafts.some((d) => d.kind === "card"));
  return f.shots.some((n) => { const s = shots[n]; return !!s.failed || !!s.missed || (cards && !s.drafts.length && !s.covered); });
}
/** Everything it must have is there and certain: it can be kept without a question. */
export function isSettled({ draft, unsure }: Pick<Found, "draft" | "unsure">): boolean {
  return draft.kind !== "other" && "ok" in checkDetail(draft) && !DETAIL_FIELDS[draft.kind].some((f) => f.must && unsure.includes(`${draft.kind}.${f.key}`));
}
