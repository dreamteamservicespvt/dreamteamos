import type { MoneyEntry, MoneyKind } from "./moneyBook.js";

/**
 * ── What was typed before, offered again (2026-12-25) ──
 *
 * "Petrol", "Ravi", "Jio Fiber": most of a new entry stands in an older one. While "What for" or "Paid to" is typed, the older ones that begin like it are
 * offered, and one tap fills the rest: the category it was filed under, the account, and the amount when none is typed yet. Nothing is filled in without
 * that tap (the owner's rule: no category chooses itself). Pure.
 */
export interface Suggestion {
  key: string;
  category: string;
  description: string;
  party: string;
  /** The last time's. */
  amount: number;
  accountId?: string;
  date: string;
  times: number;
}

const flat = (s: string | null | undefined): string => (s ?? "").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
/** Begins a word of it: "fib" finds "Jio Fiber", "io" does not. */
const begins = (words: string, typed: string): boolean => ` ${words}`.includes(` ${typed}`);

/** `by`: the field that is being filled. Nothing typed: what is used the most lately. Something typed: only what fits it, and never what stands there already. */
export function suggestionsFor(entries: MoneyEntry[], kind: MoneyKind, by: "description" | "party", typed: string, today: string, most = 3): Suggestion[] {
  const want = flat(typed), old = new Date(Date.parse(`${today}T00:00:00Z`) - 120 * 86_400_000).toISOString().slice(0, 10);
  const found = new Map<string, Suggestion & { at: number; recent: number }>();
  for (const e of entries) {
    if (e.kind !== kind || /^salar(y|ies)$/i.test(e.category)) continue;
    // A category written down again as the description says nothing.
    const what = flat(e.description) === flat(e.category) ? "" : e.description.trim(), who = (e.party ?? "").trim();
    const own = by === "party" ? who : what;
    if (!own || (want && (!begins(flat(own), want) || flat(own) === want))) continue;
    if (!want && e.date < old) continue;
    const key = by === "party" ? flat(who) : `${flat(what)}|${flat(who)}`, at = Date.parse(e.date) / 1000 + (e.pending ? 9e9 : e.createdAtSec) / 1e6, had = found.get(key);
    const times = (had?.times ?? 0) + 1, recent = (had?.recent ?? 0) + (e.date >= old ? 1 : 0);
    found.set(key, had && had.at >= at ? { ...had, times, recent }
      : { key, category: e.category, description: what, party: who, amount: e.amount, accountId: e.accountId, date: e.date, times, at, recent });
  }
  return [...found.values()].sort((a, b) => b.recent - a.recent || b.at - a.at).slice(0, most).map(({ at: _, recent: _r, ...s }) => s);
}

/** The same thing on the same day in the book already: two people add one bill, or one person adds it twice. */
export function sameToday(entries: MoneyEntry[], next: { kind: MoneyKind; date: string; amount: number; category: string }): MoneyEntry | undefined {
  if (!(next.amount > 0)) return undefined;
  return entries.find((e) => e.kind === next.kind && e.date === next.date && Math.abs(e.amount - next.amount) < 0.005 && (!next.category || e.category === next.category));
}
