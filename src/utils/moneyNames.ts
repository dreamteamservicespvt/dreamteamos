import { lastWritten, nameKey } from "./moneyBook.js";
import type { LedgerLine } from "./moneyAccounts.js";

/**
 * ── Everything with one name (2026-12-25) ──
 *
 * "How much did we pay Ravi in all?" An entry typed by hand keeps the name in `party`; a sale, a salary and an incentive carry it at the front of their
 * description ("Client · Poster", "Asha · 2026-11"). Both count as one name, however it was spelled ("JIO FIBER." and "Jio Fiber"). A name is all the book
 * knows: two people of the same name stand together here. Pure.
 */

/** Who paid or was paid; "" when the line does not say (a transfer, an entry without a name). */
export function whoOf(l: LedgerLine): string {
  if (l.kind === "transfer") return "";
  if (!l.auto) return (l.party ?? "").trim();
  const cut = l.description.lastIndexOf(" · "), who = cut < 0 ? "" : l.description.slice(0, cut).trim();
  // What a sale without a client's name is written as.
  return who === "Client" ? "" : who;
}

export const whoKey = (l: LedgerLine): string => nameKey(whoOf(l));

export interface NameShare { key: string; name: string; total: number; count: number }

const later = (a: LedgerLine, b: LedgerLine): number => (a.date === b.date ? lastWritten(a, b) : a.date < b.date ? 1 : -1);

/** The names money went to (or came from), the most first. Each as it was written the last time. */
export function namesOf(lines: LedgerLine[], kind: "income" | "expense"): NameShare[] {
  const map = new Map<string, { last: LedgerLine; sum: number; count: number }>();
  for (const l of lines) {
    if (l.kind !== kind) continue;
    const key = whoKey(l);
    if (!key) continue;
    const had = map.get(key), sum = (had?.sum ?? 0) + Math.round(l.amount * 100);
    map.set(key, { last: had && later(had.last, l) <= 0 ? had.last : l, sum, count: (had?.count ?? 0) + 1 });
  }
  return [...map].map(([key, r]) => ({ key, name: whoOf(r.last), total: r.sum / 100, count: r.count })).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}

export interface NameBook { key: string; name: string; income: number; expense: number; incomeCount: number; expenseCount: number; lines: LedgerLine[] }

/** All there is with one name, the newest first; null when nothing is left of it. */
export function nameBook(lines: LedgerLine[], key: string): NameBook | null {
  const own = key ? lines.filter((l) => whoKey(l) === key).sort(later) : [];
  if (own.length === 0) return null;
  const of = (kind: "income" | "expense") => own.filter((l) => l.kind === kind);
  const sum = (some: LedgerLine[]) => some.reduce((n, l) => n + Math.round(l.amount * 100), 0) / 100;
  const inn = of("income"), out = of("expense");
  return { key, name: whoOf(own[0]), income: sum(inn), expense: sum(out), incomeCount: inn.length, expenseCount: out.length, lines: own };
}

/** The names a search means: a word of the name begins with what is typed. The one with the most entries first. */
export function namesLike(lines: LedgerLine[], typed: string, most = 2): { key: string; name: string; count: number }[] {
  const flat = (s: string) => ` ${s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim()}`;
  const want = flat(typed);
  if (want.length < 3) return [];
  const map = new Map<string, { last: LedgerLine; count: number }>();
  for (const l of lines) {
    const who = whoOf(l);
    if (!who || !flat(who).includes(want)) continue;
    const key = nameKey(who), had = map.get(key);
    if (key) map.set(key, { last: had && later(had.last, l) <= 0 ? had.last : l, count: (had?.count ?? 0) + 1 });
  }
  return [...map].map(([key, r]) => ({ key, name: whoOf(r.last), count: r.count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, most);
}
