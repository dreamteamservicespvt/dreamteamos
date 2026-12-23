import type { MoneyEntry } from "./moneyBook.js";
import { billWords } from "./moneyRepeat.js";

/**
 * ── The usual small things: tea, petrol, water (2026-12-23) ──
 *
 * Like "order again" in a food app: what is paid every few days is offered with one tap, with the amount and the account of the last times. The
 * bills of the month are another matter (`moneyRepeat`): they come once, and are asked for when they are due.
 *
 * Something is usual when it was entered by hand on three different days of the last thirty, or on two of the last seven. Pure.
 */
export interface Habit {
  key: string;
  category: string;
  description: string;
  party?: string;
  /** The amount it nearly always is: the commonest of the last five times, else the last one. */
  amount: number;
  accountId?: string;
  /** In the book today already. */
  today: boolean;
  last: MoneyEntry;
}

const dayBack = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

/** The usual ones, the likeliest first; what is not in the book today comes before what is. `inUse`: only accounts that still exist are offered again. */
export function habitsOf(entries: MoneyEntry[], today: string, inUse: (accountId: string) => boolean = () => true): Habit[] {
  const month = dayBack(today, 30), week = dayBack(today, 7), fortnight = dayBack(today, 14);
  const groups = new Map<string, MoneyEntry[]>();
  for (const e of entries) {
    if (e.kind !== "expense" || e.date <= month || e.date > today || /^salar(y|ies)$/i.test(e.category)) continue;
    const key = `${e.category}|${billWords(e.description) || billWords(e.party ?? "")}`;
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  const out: (Habit & { score: number })[] = [];
  for (const [key, all] of groups) {
    const list = [...all].sort((a, b) => (a.date === b.date ? b.createdAtSec - a.createdAtSec : a.date < b.date ? 1 : -1));
    const days = [...new Set(list.map((e) => e.date))];
    if (days.length < 3 && days.filter((d) => d > week).length < 2) continue;
    const recent = list.slice(0, 5), times = (n: number) => recent.filter((e) => e.amount === n).length;
    const amount = recent.reduce((best, e) => (times(e.amount) > times(best.amount) ? e : best)).amount;
    const last = list[0];
    out.push({
      key, category: last.category, description: last.description, party: last.party, amount, last, today: days[0] === today,
      accountId: last.accountId && inUse(last.accountId) ? last.accountId : undefined,
      score: days.filter((d) => d > fortnight).length + days.length / 4,
    });
  }
  return out.sort((a, b) => Number(a.today) - Number(b.today) || b.score - a.score || (a.last.date < b.last.date ? 1 : -1)).map(({ score: _, ...h }) => h);
}
