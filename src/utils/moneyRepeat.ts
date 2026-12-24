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
  return accounts.flatMap((a) => a.billsAside ?? []).filter((k) => k.startsWith(start)).map((k) => k.slice(start.length));
}

/** From which day the entries are needed to answer `billsDue` on `today`. */
export const billsFrom = (today: string): string => `${monthsFrom(today.slice(0, 7), -3)}-01`;

/**
 * The bills that are due about now and not in the book yet this month, the earliest first. `since` = the day the book is counted from: a bill of
 * an earlier day was paid out of the balance typed on that day, and adding it now would take it off twice.
 */
export function billsDue(entries: MoneyEntry[], today: string, since = ""): Bill[] {
  const month = today.slice(0, 7);
  const earlier = [1, 2, 3].map((n) => monthsFrom(month, -n));
  const groups = new Map<string, MoneyEntry[]>();
  for (const e of entries) {
    if (e.kind !== "expense" || !(e.date.slice(0, 7) === month || earlier.includes(e.date.slice(0, 7)))) continue;
    const key = keyOf(e);
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  const bills: Bill[] = [];
  for (const [key, list] of groups) {
    if (list.some((e) => e.date.slice(0, 7) === month)) continue;
    const months = earlier.filter((m) => list.some((e) => e.date.startsWith(m)));
    const often = Math.max(...months.map((m) => list.filter((e) => e.date.startsWith(m)).length));
    const known = MONTHLY.has(list[0].category) ? months[0] === earlier[0] : months.length >= 2;
    if (!known || often > 2) continue;
    const last = list.reduce((a, b) => (b.date > a.date ? b : a));
    const days = list.map((e) => Number(e.date.slice(8))).sort((a, b) => a - b);
    const usual = Math.min(days[Math.floor((days.length - 1) / 2)], daysIn(month));
    const day = `${month}-${two(usual)}`;
    if (Number(today.slice(8)) < usual - DAYS_BEFORE || day < since) continue;
    bills.push({ key, last, day, title: wordsLater(last.description, last.date, monthsBetween(last.date, today)).trim() || last.category });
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
