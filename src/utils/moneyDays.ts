import type { LedgerLine } from "@/utils/moneyAccounts";

/**
 * ── The book day by day (2026-12-25, owner: "convenient, satisfying") ──
 *
 * What went out and came in on each day (the calendar and the "Today" card), and what the OTHER admins wrote down since this phone last looked: four
 * people keep one book, and nobody should have to hunt for what is new in it. A transfer moves no money out of the company, so it is counted as an entry
 * and in no sum. Pure: no React, no Firestore.
 */

export interface DaySum { out: number; in: number; count: number }

const paise = (n: number): number => Math.round(n * 100);

/** Every day that has an entry. */
export function daySums(lines: Pick<LedgerLine, "date" | "kind" | "amount">[]): Map<string, DaySum> {
  const days = new Map<string, DaySum>();
  for (const l of lines) {
    const d = days.get(l.date) ?? { out: 0, in: 0, count: 0 };
    d.count++;
    if (l.kind === "expense") d.out = (paise(d.out) + paise(l.amount)) / 100;
    if (l.kind === "income") d.in = (paise(d.in) + paise(l.amount)) / 100;
    days.set(l.date, d);
  }
  return days;
}

/** The days of a month ("yyyy-MM") in weeks that begin on Sunday; null = a place before the 1st. */
export function monthGrid(month: string): (string | null)[] {
  const [y, m] = month.split("-").map(Number);
  const lead = new Date(y, m - 1, 1).getDay(), length = new Date(y, m, 0).getDate();
  return [...Array<null>(lead).fill(null), ...Array.from({ length }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`)];
}

export const monthStep = (month: string, by: number): string => {
  const [y, m] = month.split("-").map(Number), d = new Date(y, m - 1 + by, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

/**
 * How strongly a day is coloured, 0 to 4, beside the dearest day of its month. By the square root: one rent of 25,000 would leave every other day of the
 * month equally pale.
 */
export const heatOf = (out: number, most: number): number => (out <= 0 || most <= 0 ? 0 : Math.min(4, Math.max(1, Math.ceil(Math.sqrt(out / most) * 4))));

export interface FromOther { uid: string; keys: string[]; out: number; in: number; /** Seconds: the newest of them. */ last: number }

/** Older news than this is no news. */
const NEWS_DAYS = 14;

/**
 * What each of the others has written down since `since` (seconds, for that person), whoever wrote last first. `mine` = the logins of the person looking. An entry
 * that has only just left this phone, or came by itself (a sale, a salary), is nobody's news here.
 */
export function newFromOthers(lines: Pick<LedgerLine, "key" | "kind" | "amount" | "auto" | "addedBy" | "createdAtSec">[], mine: string, since: (uid: string) => number, now: number): FromOther[] {
  const old = now / 1000 - NEWS_DAYS * 86400, people = new Map<string, FromOther>();
  for (const l of lines) {
    if (l.auto || !l.addedBy || l.addedBy === mine || !(l.createdAtSec > Math.max(old, since(l.addedBy)))) continue;
    const p = people.get(l.addedBy) ?? { uid: l.addedBy, keys: [], out: 0, in: 0, last: 0 };
    p.keys.push(l.key);
    if (l.kind === "expense") p.out = (paise(p.out) + paise(l.amount)) / 100;
    if (l.kind === "income") p.in = (paise(p.in) + paise(l.amount)) / 100;
    p.last = Math.max(p.last, l.createdAtSec);
    people.set(l.addedBy, p);
  }
  return [...people.values()].sort((a, b) => b.last - a.last);
}
