import type { MoneyEntry } from "./moneyBook.js";

/**
 * ── The bills that come every month (2026-12-22) ──
 *
 * Rent, current, internet, a tool's subscription: the same expense on about the same day, month after month. When one of them has not
 * been added yet this month, the page offers it with everything filled in and the morning notice names it: a bill nobody typed is the
 * most common reason the app's balance is higher than the bank's.
 *
 * Nobody sets anything up. A bill is an expense entered by hand in two of the last three months, once or twice a month (tea every day is not
 * a bill); for the categories that are monthly by nature, last month alone is enough. It is the same bill when the category and the words
 * agree, with months, numbers and dates left out of the words: "Office rent Nov" and "Office rent December" are one.
 *
 * Pure: no React, no Firestore. The server reads it too (`api/money`).
 */

export interface Bill {
  /** The same every month, for "Not this month". */
  key: string;
  /** The last time it was paid: a new entry starts from this one. */
  last: MoneyEntry;
  /** What it is called this month: "Office rent Nov" of last month is "Office rent Dec" now. */
  title: string;
  /** The day it is usually paid on, in this month (`yyyy-MM-dd`). */
  day: string;
}

/** One earlier month is enough for these. */
const MONTHLY = new Set(["Rent", "Electricity", "Internet & phone", "Software/Tools"]);
/** Offered from this many days before its usual day. */
const DAYS_BEFORE = 3;

/** Whole names only: "market", "decoration" and "marriage" are no months. */
const MONTH_WORD = /^(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sept?(ember)?|oct(ober)?|nov(ember)?|dec(ember)?)$/;

/** "Office rent, Dec 2026" → "office rent". */
export const billWords = (text: string): string =>
  text.toLowerCase().split(/[^\p{L}\p{M}]+/u).filter((w) => w && !MONTH_WORD.test(w)).join(" ");

const SHORT = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const LONG = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const NAMED = /\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\b(?:([\s,.'’-]{1,2})(\d{4})\b)?/gi;

/**
 * The words of a bill as they are written `by` months later: "Rent Nov 2026" → "Rent Dec 2026". Only a month that belongs to the payment (its
 * own, or the one before or after it) moves on: "Diwali Oct 2020 dues" stays what it is.
 */
export function wordsLater(text: string, paidOn: string, by: number): string {
  const paid = Number(paidOn.slice(5, 7)) - 1;
  return text.replace(NAMED, (whole, name: string, gap: string | undefined, year: string | undefined) => {
    const at = SHORT.indexOf(name.slice(0, 3).toLowerCase()), apart = (at - paid + 12) % 12;
    if (apart > 1 && apart < 11) return whole;
    const next = at + by, full = name.length > 4 || LONG[at] === name.toLowerCase();
    const word = (full ? LONG : SHORT)[((next % 12) + 12) % 12];
    const same = name === name.toUpperCase() ? word.toUpperCase() : name[0] === name[0].toUpperCase() ? word[0].toUpperCase() + word.slice(1) : word;
    return same + (year ? gap! + (Number(year) + Math.floor(next / 12)) : "");
  });
}

const keyOf = (e: MoneyEntry): string => `${e.category}|${billWords(e.party || "") || billWords(e.description)}`;

const two = (n: number) => String(n).padStart(2, "0");
/** `2026-12` moved by whole months. */
function monthsFrom(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  const at = y * 12 + (m - 1) + by;
  return `${Math.floor(at / 12)}-${two((at % 12) + 1)}`;
}
const monthsBetween = (from: string, to: string): number => (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7));
const daysIn = (month: string): number => { const [y, m] = month.split("-").map(Number); return new Date(y, m, 0).getDate(); };

/** "Not this month", as it is kept on an account (`MoneyAccount.billsAside`): the month and the bill. */
export const asideKey = (month: string, bill: string): string => `${month}|${bill}`;
/** Which bills were put aside for this month, whichever account it was written on. */
export function billsAside(accounts: { billsAside?: string[] }[], month: string): string[] {
  const start = asideKey(month, "");
  return everAside(accounts).filter((k) => k.startsWith(start)).map((k) => k.slice(start.length));
}
/** The same of every month, as they are kept: a bill nobody paid in November because it was put aside is asked for in December all the same. */
export const everAside = (accounts: { billsAside?: string[] }[]): string[] => accounts.flatMap((a) => a.billsAside ?? []);

/** From which day the entries are needed to answer `billsDue` on `today`. */
export const billsFrom = (today: string): string => `${monthsFrom(today.slice(0, 7), -3)}-01`;

/**
 * The bills that are due about now and not in the book yet this month, the earliest first. `since` = the day the book is counted from: a bill of
 * an earlier day was paid out of the balance typed on that day, and adding it now would take it off twice. `ever`: `everAside`.
 */
export const billsDue = (entries: MoneyEntry[], today: string, since = "", ever: string[] = []): Bill[] =>
  billsOf(entries, today.slice(0, 7), (day) => Number(today.slice(8)) >= Number(day.slice(8)) - DAYS_BEFORE && day >= since, ever);

export interface ComingBill extends Bill { /** Its day is over and it is not in the book. */ late: boolean; /** It belongs to next month: nothing to add yet. */ next: boolean }

/**
 * The usual bills of the coming days (2026-12-25), the ones of this month that are still open first, whenever their day was. Next month's are worked out as
 * they will be then: what is open now is taken as paid on its day; what was put aside this month (`aside`) comes again then.
 */
export function billsAhead(entries: MoneyEntry[], today: string, until: string, since = "", aside: string[] = [], ever: string[] = []): ComingBill[] {
  const month = today.slice(0, 7), next = monthsFrom(month, 1);
  const all = [...ever, ...aside.map((k) => asideKey(month, k))];
  const open = billsOf(entries, month, (day) => day >= since, all).filter((b) => !aside.includes(b.key));
  const then = until.slice(0, 7) > month ? billsOf([...entries, ...open.map((b) => ({ ...b.last, date: b.day, description: b.title }))], next, (day) => day <= until, all) : [];
  return [...open.filter((b) => b.day <= until).map((b) => ({ ...b, late: b.day < today, next: false })), ...then.map((b) => ({ ...b, late: false, next: true }))];
}

/** So many days before its day a bill may be paid already: December's rent on 30 November. */
const EARLY = 5;
const dayNumber = (day: string): number => Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
/**
 * The month each payment of one bill is for, the oldest first. One made in the days before the bill's usual day of the next month is the next month's, when its own
 * month is paid for already (2026-12-25: asked for again on the 1st, it was booked twice), also by one that was itself early: rent paid on 29 November for
 * December and on 30 December for January. Not with a bill that comes twice in a month.
 */
function monthsPaid(list: MoneyEntry[], usual: number): Map<MoneyEntry, string> {
  const paid = new Map<MoneyEntry, string>(), taken = new Set<string>();
  for (const e of [...list].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))) {
    const own = e.date.slice(0, 7), next = monthsFrom(own, 1), away = dayNumber(`${next}-${two(Math.min(usual, daysIn(next)))}`) - dayNumber(e.date);
    const month = taken.has(own) && !taken.has(next) && away <= EARLY ? next : own;
    if (taken.has(month)) return new Map(list.map((o) => [o, o.date.slice(0, 7)]));
    paid.set(e, month); taken.add(month);
  }
  return paid;
}

/** The bills of one month that are not in the book yet, those whose usual day is `wanted`. */
function billsOf(entries: MoneyEntry[], month: string, wanted: (day: string) => boolean, ever: string[]): Bill[] {
  const earlier = [1, 2, 3].map((n) => monthsFrom(month, -n));
  const groups = new Map<string, MoneyEntry[]>();
  for (const e of entries) {
    if (e.kind !== "expense" || !(e.date.slice(0, 7) === month || earlier.includes(e.date.slice(0, 7)))) continue;
    const key = keyOf(e);
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  const bills: Bill[] = [];
  for (const [key, list] of groups) {
    const days = list.map((e) => Number(e.date.slice(8))).sort((a, b) => a - b), middle = days[Math.floor((days.length - 1) / 2)];
    const paid = monthsPaid(list, middle), paidFor = [...paid.values()];
    if (paidFor.includes(month) || list.some((e) => e.date.startsWith(month))) continue;
    const months = earlier.filter((m) => paidFor.includes(m));
    const often = Math.max(...months.map((m) => paidFor.filter((p) => p === m).length));
    // The month before; when it was put aside then, the one before that.
    const newest = earlier.find((m) => months.includes(m) || !ever.includes(asideKey(m, key)));
    const known = MONTHLY.has(list[0].category) ? months.length > 0 && months[0] === newest : months.length >= 2;
    if (!known || often > 2) continue;
    const last = list.reduce((a, b) => (b.date > a.date ? b : a));
    const usual = Math.min(middle, daysIn(month));
    const day = `${month}-${two(usual)}`;
    if (!wanted(day)) continue;
    bills.push({ key, last, day, title: wordsLater(last.description, last.date, monthsBetween(paid.get(last)!, month)).trim() || last.category });
  }
  // Written in other words this month ("Shop rent" for "Office rent"): a new one stands for the bill of its kind nearest in amount.
  for (const list of groups.values()) {
    if (!MONTHLY.has(list[0].category) || !list.every((e) => e.date.startsWith(month))) continue;
    for (const e of list) {
      const apart = (b: Bill) => (b.last.category === e.category ? Math.abs(b.last.amount - e.amount) : Infinity);
      const at = bills.reduce((best, b, i) => (apart(b) < (best < 0 ? Infinity : apart(bills[best])) ? i : best), -1);
      if (at >= 0) bills.splice(at, 1);
    }
  }
  return bills.sort((a, b) => (a.day === b.day ? b.last.amount - a.last.amount : a.day < b.day ? -1 : 1));
}

/** What they come to together, going by the last time. */
export const billsSum = (bills: Bill[]): number => bills.reduce((n, b) => n + Math.round(b.last.amount * 100), 0) / 100;
