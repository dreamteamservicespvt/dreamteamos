import { addMonths, differenceInCalendarDays, format } from "date-fns";
import type { AccountFigures, LedgerLine, MoneyAccount } from "@/utils/moneyAccounts";
import { nameKey } from "@/utils/moneyBook";
import { formatMoney } from "@/utils/formatters";
import type { Standing } from "@/utils/moneyLent";
import type { Feeling } from "@/utils/nidhiFeelings";

/**
 * ── What Nidhi noticed (2026-12-25, owner: "better, more convenient") ──
 *
 * Things in the book that a person would like to be told and has no time to look for: the same payment written twice, an account below zero, cash that will not
 * last, a bill that costs more than it always did, a category that runs away or was held in. Worked out on the phone from the book alone; nothing is asked of Google
 * and nothing is guessed: each one names its figures and opens the entries it speaks of. One at a time, the most pressing first; put away, it does not come back.
 *
 * Quiet on purpose: every rule needs enough behind it (several entries, two earlier months), because a card that cries wolf is not read any more. Pure.
 */
export interface Notice {
  /** The same for as long as it is the same matter: what was put away stays away. */
  id: string;
  title: string;
  text: string;
  /** Her face for it; `else` those that say nearly the same, for one that is not filmed yet. */
  feels: Feeling[];
  /** Good news has another colour. */
  good?: boolean;
  go: { to: "lines"; title: string; keys: string[] } | { to: "category"; category: string } | { to: "account"; id: string } | { to: "talk" } | { to: "income" } | { to: "person"; key: string };
}

export interface NoticeBook {
  lines: LedgerLine[];
  accounts: Pick<MoneyAccount, "id" | "name" | "kind" | "archived" | "openingDate">[];
  figures: ReadonlyMap<string, Pick<AccountFigures, "balance">>;
  today: string;
  /** The first day of this pay month. */
  from: string;
  /** The first day the book knows. */
  since: string;
  /** They have a tile of their own that says it. */
  budgeted: readonly string[];
  /** Who still has our money, and whom we owe, the most open first. */
  standings?: readonly Standing[];
}

const at = (day: string): Date => new Date(`${day}T12:00:00`);
const say = (d: Date): string => format(d, "yyyy-MM-dd");
const cents = (n: number): number => Math.round(n * 100);
const sum = (lines: LedgerLine[]): number => lines.reduce((n, l) => n + cents(l.amount), 0) / 100;
const dayWords = (day: string, today: string): string => {
  const ago = differenceInCalendarDays(at(today), at(day));
  return ago === 0 ? "today" : ago === 1 ? "yesterday" : `on ${format(at(day), "d MMM")}`;
};
/** ₹1,284.50 a day is not how anybody thinks of it. */
const about = (n: number): string => formatMoney(n >= 1000 ? Math.round(n / 100) * 100 : n >= 100 ? Math.round(n / 10) * 10 : Math.round(n));
/** Typed by a person: what comes by itself from sales and payroll cannot be a slip of a finger. */
const typed = (l: LedgerLine): boolean => !!l.entry && !l.auto;
const whatOf = (l: LedgerLine): string => l.entry!.description.trim() || l.category;
const sameThing = (l: LedgerLine): string => [l.kind, cents(l.amount), l.category, nameKey(l.entry!.description), nameKey(l.entry!.party), l.accountId ?? ""].join("|");

/** The same amount for the same thing, twice on one day, in the last three days. Not when that is usual for it (two teas a day). */
function twice({ lines, today }: NoticeBook): Notice[] {
  const days = new Map<string, Map<string, LedgerLine[]>>();
  for (const l of lines) {
    if (!typed(l) || l.amount < 50) continue;
    const k = sameThing(l), byDay = days.get(k) ?? new Map<string, LedgerLine[]>();
    byDay.set(l.date, [...(byDay.get(l.date) ?? []), l]);
    days.set(k, byDay);
  }
  const found: Notice[] = [];
  for (const [k, byDay] of days) {
    const pairs = [...byDay].filter(([, ls]) => ls.length > 1);
    if (pairs.length !== 1) continue;
    const [[day, ls]] = pairs, ago = differenceInCalendarDays(at(today), at(day));
    if (ago < 0 || ago > 3) continue;
    found.push({
      id: `twice|${day}|${k}`, title: "Written twice?", feels: ["doubt-lips", "really", "think-side"],
      text: `${formatMoney(ls[0].amount)} for ${whatOf(ls[0])} is there ${ls.length === 2 ? "twice" : `${ls.length} times`} ${dayWords(day, today)}.`,
      go: { to: "lines", title: `${whatOf(ls[0])}, ${dayWords(day, today)}`, keys: ls.map((l) => l.key) },
    });
  }
  return found;
}

/** Nobody has less than nothing in the hand: money that came in is not in the book. (A bank may be overdrawn; that is told as it is.) */
function belowZero({ accounts, figures, today }: NoticeBook): Notice[] {
  return accounts.flatMap((a) => {
    const left = a.archived || !a.openingDate ? 0 : figures.get(a.id)?.balance ?? 0;
    if (left >= 0) return [];
    return [{
      id: `zero|${a.id}|${today.slice(0, 7)}`, title: `${a.name} is below zero`, feels: ["confused", "doubt-lips"],
      text: a.kind === "cash" ? `It shows ${formatMoney(left)}. Some cash that came in is not written down.` : `It shows ${formatMoney(left)}. Is something missing in the book?`,
      go: { to: "account", id: a.id },
    } satisfies Notice];
  });
}

/** At the pace of the last two weeks, the cash is gone in less than five days. */
function cashRunsOut({ lines, accounts, figures, today }: NoticeBook): Notice[] {
  return accounts.flatMap((a) => {
    const left = a.kind === "cash" && !a.archived && a.openingDate ? figures.get(a.id)?.balance ?? 0 : 0;
    if (left <= 0) return [];
    const from = say(new Date(at(today).getTime() - 13 * 86_400_000));
    const spent = lines.filter((l) => l.kind === "expense" && typed(l) && l.accountId === a.id && l.date >= from && l.date <= today);
    if (spent.length < 5 || a.openingDate > from) return [];
    const aDay = sum(spent) / 14, days = Math.floor(left / aDay);
    if (days >= 5) return [];
    return [{
      id: `runs-out|${a.id}|${today}`, title: `${a.name} will not last long`, feels: ["tell-soft", "think-side", "worried"],
      text: `${formatMoney(left)} is left. About ${about(aDay)} goes out a day, so ${days < 1 ? "it may end today" : `it is enough for about ${days === 1 ? "1 day" : `${days} days`}`}.`,
      go: { to: "account", id: a.id },
    } satisfies Notice];
  });
}

/** What cost the same at least twice before, a month apart, and now costs a tenth more. */
function dearer({ lines, today }: NoticeBook): Notice[] {
  const things = new Map<string, LedgerLine[]>();
  for (const l of lines) {
    if (l.kind !== "expense" || !typed(l) || l.date > today) continue;
    const words = nameKey(l.entry!.description), k = `${l.category}|${words}|${nameKey(l.entry!.party)}`;
    if (words.length < 3) continue;
    things.set(k, [...(things.get(k) ?? []), l]);
  }
  const found: Notice[] = [];
  for (const [k, all] of things) {
    const [now, a, b] = [...all].sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : 0));
    if (!b || differenceInCalendarDays(at(today), at(now.date)) > 7 || cents(a.amount) !== cents(b.amount)) continue;
    const apart = (x: LedgerLine, y: LedgerLine) => differenceInCalendarDays(at(x.date), at(y.date));
    if (apart(now, a) < 20 || apart(a, b) < 20 || now.amount < a.amount * 1.1 || now.amount - a.amount < 50) continue;
    found.push({
      id: `dearer|${k}|${now.date}`, title: `${whatOf(now)} costs more now`, feels: ["really", "wow"],
      text: `It was ${formatMoney(a.amount)} each time. This time ${formatMoney(now.amount)}: ${formatMoney((cents(now.amount) - cents(a.amount)) / 100)} more.`,
      go: { to: "lines", title: whatOf(now), keys: all.map((l) => l.key) },
    });
  }
  return found;
}

/** Money that has been with somebody for a month, and nothing moved for two weeks: what is easily forgotten. Once in thirty days for each, one at a time. */
function lentLong({ standings = [], today }: NoticeBook): Notice[] {
  const ago = (day: string) => differenceInCalendarDays(at(today), at(day));
  const s = standings.find((p) => p.net !== 0 && ago(p.since) >= 30 && ago(p.last) >= 14);
  if (!s) return [];
  const figure = formatMoney(Math.abs(s.net)), days = ago(s.since), since = `Open since ${format(at(s.since), s.since.slice(0, 4) === today.slice(0, 4) ? "d MMM" : "d MMM yyyy")}, ${days} days.`;
  return [{
    id: `lent|${s.key}|${s.since}|${Math.floor(days / 30)}`, feels: ["tell-soft", "think-side"], go: { to: "person", key: s.key },
    ...(s.net > 0 ? { title: `${s.name} still has ${figure}`, text: `${since} A reminder is ready to send.` } : { title: `You still owe ${s.name} ${figure}`, text: since }),
  }];
}

/** This pay month so far, beside the same number of days of the (two or three) months before. Two earlier months must be whole in the book. */
function pace({ lines, today, from, since, budgeted }: NoticeBook): { more: Notice[]; less: Notice[] } {
  const none = { more: [], less: [] }, gone = differenceInCalendarDays(at(today), at(from)) + 1;
  if (gone < 5) return none;
  const before = [1, 2, 3].map((n) => say(addMonths(at(from), -n))).filter((start) => start >= since);
  if (before.length < 2) return none;
  const spent = lines.filter((l) => l.kind === "expense" && typed(l));
  const upTo = (start: string, category: string) => {
    const last = say(new Date(at(start).getTime() + (gone - 1) * 86_400_000));
    return spent.filter((l) => l.category === category && l.date >= start && l.date <= last);
  };
  const more: (Notice & { by: number })[] = [], less: (Notice & { by: number })[] = [];
  for (const category of new Set(spent.filter((l) => l.date >= say(addMonths(at(from), -before.length))).map((l) => l.category))) {
    if (budgeted.includes(category)) continue;
    const now = upTo(from, category), then = before.map((start) => upTo(start, category)), is = sum(now), was = sum(then.flat()) / before.length;
    // Many small ones only: a rent that was paid two days earlier is no news.
    if (then.some((ls) => ls.length < 3)) continue;
    if (now.length >= 3 && is >= was * 1.5 && is - was >= 500) more.push({
      by: is - was, id: `more|${category}|${from}`, title: `More on ${category} this time`, feels: ["think-chin", "worried", "think"],
      text: `${formatMoney(is)} so far this pay month. By this day it is usually about ${about(was)}.`, go: { to: "category", category },
    });
    if (gone >= 15 && was >= 1000 && is <= was * 0.6) less.push({
      by: was - is, id: `less|${category}|${from}`, title: `Less on ${category}. Well done!`, feels: ["proud", "thumbs-up", "smile-big"], good: true,
      text: `${formatMoney(is)} so far this pay month. By this day it is usually about ${about(was)}.`, go: { to: "category", category },
    });
  }
  const first = (list: (Notice & { by: number })[]): Notice[] => list.sort((a, b) => b.by - a.by).slice(0, 1).map(({ by: _, ...n }) => n);
  return { more: first(more), less: first(less) };
}

/** A book that was written nearly every day has been silent for three. */
function silent({ lines, today }: NoticeBook): Notice[] {
  const days = [...new Set(lines.filter((l) => l.entry || l.transfer).map((l) => l.date).filter((d) => d <= today))].sort().reverse();
  const [last] = days, ago = last ? differenceInCalendarDays(at(today), at(last)) : 0;
  if (ago < 3 || ago > 30 || days.filter((d) => differenceInCalendarDays(at(last), at(d)) < 14).length < 7) return [];
  return [{ id: `silent|${last}`, title: `Nothing written for ${ago} days`, feels: ["caring", "tell-soft"], text: `The last entry is from ${format(at(last), "EEEE, d MMM")}. Tell me what was paid, I write it down.`, go: { to: "talk" } }];
}

/** More has come in already than in the whole pay month before. */
function betterMonth({ lines, today, from, since }: NoticeBook): Notice[] {
  const start = say(addMonths(at(from), -1));
  if (start < since) return [];
  const came = lines.filter((l) => l.kind === "income"), now = sum(came.filter((l) => l.date >= from && l.date <= today)), was = sum(came.filter((l) => l.date >= start && l.date < from));
  if (was < 1000 || now <= was) return [];
  return [{
    id: `better|${from}`, title: "A better month already", feels: ["fist-pump", "smile-big", "happy"], good: true,
    text: `${formatMoney(now)} came in so far. The whole pay month before it was ${formatMoney(was)}.`, go: { to: "income" },
  }];
}

/** The most pressing first. */
export function noticesOf(book: NoticeBook): Notice[] {
  const { more, less } = pace(book);
  return [...twice(book), ...belowZero(book), ...cashRunsOut(book), ...dearer(book), ...lentLong(book), ...silent(book), ...more, ...betterMonth(book), ...less];
}
