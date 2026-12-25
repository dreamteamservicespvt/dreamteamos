import { isCardNumber, isGstin, readDetails, usualTitle, type DetailDraft, type DetailKind, type ReadDetails } from "@/utils/moneyDetails";

/**
 * What the reader on the phone saw in a photo (words, each with its place) → the fields of "My details". The photo is read two or three times, each
 * time cleaned another way (`pictureClean`); where the readings do not agree, or nothing confirms a number, the field is marked: "look at this one".
 */

export interface SeenWord { text: string; x0: number; y0: number; x1: number; y1: number }

/** The words as rows, the way a person reads a passbook: "A/c No" and the number far to the right of it are one row. `slope`: how the photo leans. */
export function rowsOf(words: SeenWord[], slope = 0): string[] {
  const at = words.filter((w) => w.text.trim()).map((w) => ({ w, tall: w.y1 - w.y0, mid: (w.y0 + w.y1) / 2 - slope * ((w.x0 + w.x1) / 2) })).sort((a, b) => a.mid - b.mid);
  const rows: (typeof at)[] = [];
  for (const one of at) {
    const row = rows[rows.length - 1], mid = row && row.reduce((s, x) => s + x.mid, 0) / row.length;
    if (row && Math.abs(one.mid - mid) < Math.max(one.tall, row[0].tall) * 0.5) row.push(one); else rows.push([one]);
  }
  return rows.map((row) => row.sort((a, b) => a.w.x0 - b.w.x0).map((x) => x.w.text.trim()).join(" "));
}

/** What a camera makes of printed words: "Alc No", "[A/e No.", "IFSC Gode". Only labels are put right; a number is never changed here. */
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

/** Fields that prove themselves, by a check digit. */
const proves = (kind: DetailKind, key: string, v: string): boolean => (kind === "card" && key === "number" && isCardNumber(v)) || (key === "gstin" && isGstin(v));

export function readPicture(readings: string[][]): PictureRead {
  const reads = readings.map((rows) => readDetails(rows.map(mendRow).join("\n")));
  const leftOut = [...new Set(reads.flatMap((r) => r.leftOut))], unsure: string[] = [];
  const kinds = [...new Set(reads.flatMap((r) => r.drafts.map((d) => d.kind)))];
  const drafts: DetailDraft[] = [];
  for (const kind of kinds) {
    const seen = reads.map((r) => r.drafts.find((d) => d.kind === kind)).filter((d): d is DetailDraft => !!d);
    const fields: Record<string, string> = {};
    for (const key of [...new Set(seen.flatMap((d) => Object.keys(d.fields)))]) {
      const votes = new Map<string, number>();
      for (const d of seen) if (d.fields[key]) votes.set(d.fields[key], (votes.get(d.fields[key]) ?? 0) + 1);
      const [best, n] = [...votes].sort((a, b) => Number(proves(kind, key, b[0])) - Number(proves(kind, key, a[0])) || b[1] - a[1] || b[0].length - a[0].length)[0];
      fields[key] = best;
      if (!proves(kind, key, best) && (n < 2 || votes.size > 1)) unsure.push(`${kind}.${key}`);
    }
    drafts.push({ kind, fields, extras: [], title: usualTitle({ kind, fields }) });
  }
  // A lone address or phone beside a bank's page is the bank's, not something to keep.
  const real = drafts.filter((d) => !["address", "upi"].includes(d.kind));
  return { drafts: real.length && drafts.some((d) => d.kind === "address") ? drafts.filter((d) => d.kind !== "address") : drafts, leftOut, unsure };
}

/** The card is wanted as text on its own? Then every row, for a detail with rows of its own. */
export const plainRows = (readings: string[][]): string => (readings[0] ?? []).map((r) => r.trim()).filter((r) => /[A-Za-z0-9]{3}/.test(r)).slice(0, 12).join("\n");

/** Where a CVV stands in the photo: the box over it, to be covered before the photo is kept. */
export function secretBoxes(words: SeenWord[]): SeenWord[] {
  const out: SeenWord[] = [];
  words.forEach((w) => {
    if (!/^\W*(?:cvv2?|cvc2?|cvn|csc)\W*\d{0,4}\W*$/i.test(w.text)) return;
    const tall = w.y1 - w.y0;
    if (/\d{3}/.test(w.text)) out.push(w);
    // The number beside it or under it.
    for (const n of words) if (/^\W*\d{3,4}\W*$/.test(n.text) && Math.abs((n.y0 + n.y1) / 2 - (w.y0 + w.y1) / 2) < tall * 3 && n.x0 > w.x0 - tall * 4 && n.x0 < w.x1 + tall * 9) out.push(n);
  });
  return out;
}
