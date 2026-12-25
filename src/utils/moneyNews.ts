import { formatMoney } from "./formatters.js";
import { moneyRouteOf } from "./moneyApp.js";

/**
 * ── Telling the others when money moves (2026-12-22) ──
 *
 * The owner: "when an expense is added, notifications should go, in the app and also on top of the phone, like Instagram's". An admin's
 * device reports WHAT happened (`MoneyEvent`, `services/moneyNews`); the server (`api/money`) writes the words into the bell of each of the four
 * admins, and rings the phones that have DTS Money. The words are made here, once, so the bell, the banner and the phone say the same.
 *
 * Pure: no React, no Firestore; read by the server, the app and the tests.
 */

export type MoneyAct = "added" | "changed" | "deleted" | "balance" | "checked" | "limit";
export type MoneyWhat = "expense" | "income" | "transfer";

export interface MoneyEvent {
  /** One per event, made by the device: sent again after a bad connection, it is still told once. */
  id: string;
  /** When it happened, in ms. */
  at: number;
  act: MoneyAct;
  what?: MoneyWhat;
  /** The line's key in the ledger (`expense#<id>`), to open it from the notification. */
  key?: string;
  /** The entry's amount; for `balance` and `checked`, what the account really holds. */
  amount: number;
  /** `changed`: the amount before. `checked`: what the app held. `limit`: the limit itself (`amount` = where it stands now). */
  before?: number;
  category?: string;
  description?: string;
  party?: string;
  /** The account's name; for a transfer where it came from. */
  account?: string;
  to?: string;
  /** The entry's own day (`yyyy-MM-dd`) when it is not the day it was typed; `checked`: the day that was checked. */
  day?: string;
  /** `balance`: every account typed together. */
  accounts?: { name: string; amount: number }[];
  /** `limit` of a budget: 80 or 100, the part of it that is used. Absent = an account that ran low. */
  mark?: number;
  /** Several entries of one kind, said in one breath to Nidhi: one piece of news, `amount` is what they come to and `description` names them. */
  count?: number;
}

const ACTS = new Set<string>(["added", "changed", "deleted", "balance", "checked", "limit"]);
const WHATS = new Set<string>(["expense", "income", "transfer"]);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const word = (v: unknown, max: number): string | undefined => {
  const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  return s ? s.slice(0, max) : undefined;
};
const rupees = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 100) / 100 : undefined);

/** What a device sent, checked and cut to size; null when it is not an event. */
export function readMoneyEvent(raw: unknown): MoneyEvent | null {
  const e = raw as Record<string, unknown> | null;
  if (!e || typeof e !== "object") return null;
  const amount = rupees(e.amount), id = word(e.id, 60);
  if (!id || amount === undefined || typeof e.at !== "number" || !Number.isFinite(e.at) || e.at <= 0 || !ACTS.has(String(e.act))) return null;
  const act = e.act as MoneyAct;
  if (act === "limit") {
    if (rupees(e.before) === undefined || !word(e.mark === undefined ? e.account : e.category, 60)) return null;
  } else if (act !== "balance" && act !== "checked" && !WHATS.has(String(e.what))) return null;
  const accounts = (Array.isArray(e.accounts) ? e.accounts : []).slice(0, 12)
    .map((a) => ({ name: word((a as { name?: unknown } | null)?.name, 40) ?? "", amount: rupees((a as { amount?: unknown } | null)?.amount) ?? 0 })).filter((a) => a.name);
  const event: MoneyEvent = {
    id, at: e.at, act, amount,
    what: WHATS.has(String(e.what)) ? (e.what as MoneyWhat) : undefined,
    key: word(e.key, 200), before: rupees(e.before), category: word(e.category, 60), description: word(e.description, 200), party: word(e.party, 100),
    account: word(e.account, 40), to: word(e.to, 40), day: DAY.test(String(e.day)) ? String(e.day) : undefined,
    accounts: accounts.length ? accounts : undefined,
    mark: act === "limit" && e.mark !== undefined ? (Number(e.mark) >= 100 ? 100 : 80) : undefined,
    count: typeof e.count === "number" && Number.isInteger(e.count) && e.count > 1 && e.count <= 50 ? e.count : undefined,
  };
  return event;
}

export interface MoneyNews { type: string; title: string; body: string }

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** `2026-12-22` → "22 Dec". */
const dayWord = (day: string): string => `${Number(day.slice(8))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;
/** "A", "A and B", "A, B and C". */
const inWords = (names: string[]): string => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);
const list = (...parts: (string | false | undefined)[]): string => parts.filter(Boolean).join(" · ");

const KINDS: Record<MoneyWhat, string> = { expense: "expenses", income: "incomes", transfer: "transfers" };
/** What the entry is, in two words: its category, or the way a transfer went. */
const nameOf = (e: MoneyEvent): string => (e.count ? `${e.count} ${KINDS[e.what ?? "expense"]}` : e.what === "transfer" ? `${e.account ?? "?"} → ${e.to ?? "?"}` : e.category ?? (e.what === "income" ? "Income" : "Expense"));
/** The rest of it: what for, who with, through which account. */
const restOf = (e: MoneyEvent): string => list(
  e.description !== e.category && e.description,
  e.party && (e.what === "income" ? `from ${e.party}` : `to ${e.party}`),
  e.what !== "transfer" && e.account,
  e.day && `dated ${dayWord(e.day)}`,
);

/** The words of one event, as the others read them. `who` did it. */
export function eventNews(e: MoneyEvent, who: string): MoneyNews {
  const amount = formatMoney(e.amount);
  switch (e.act) {
    case "added":
      return {
        type: "money_added",
        title: e.what === "transfer" ? `${amount} moved · ${nameOf(e)}` : `${amount} ${e.what === "income" ? "came in" : "spent"} · ${nameOf(e)}`,
        body: list(restOf(e), `added by ${who}`),
      };
    case "changed":
      return {
        type: "money_changed",
        title: e.before !== undefined && e.before !== e.amount ? `${formatMoney(e.before)} is now ${amount} · ${nameOf(e)}` : `Changed: ${amount} · ${nameOf(e)}`,
        body: list(restOf(e), `changed by ${who}`),
      };
    case "deleted":
      return { type: "money_deleted", title: `Deleted: ${amount} · ${nameOf(e)}`, body: list(restOf(e), `deleted by ${who}`) };
    case "balance": {
      const all = e.accounts ?? [];
      return all.length > 1
        ? { type: "money_balance", title: `Counting starts from ${amount}`, body: list(...all.map((a) => `${a.name} ${formatMoney(a.amount)}`), `typed by ${who}`) }
        : { type: "money_balance", title: `${all[0]?.name ?? e.account ?? "The account"} holds ${amount}`, body: `Typed by ${who}. Everything after this moves it.` };
    }
    case "checked": {
      const account = e.account ?? "The account";
      const apart = e.before === undefined ? 0 : Math.round((e.amount - e.before) * 100) / 100;
      const when = e.day ? ` for ${dayWord(e.day)}` : "";
      return apart === 0
        ? { type: "money_check", title: `${account} matches: ${amount}`, body: `Checked${when} by ${who}.` }
        : { type: "money_check", title: `${account}: ${formatMoney(Math.abs(apart))} apart`, body: `It really holds ${amount}, the app says ${formatMoney(e.before!)}. Checked${when} by ${who}.` };
    }
    case "limit": {
      const limit = formatMoney(e.before ?? 0);
      if (e.mark === undefined) {
        return { type: "money_low", title: e.amount < 0 ? `${e.account} is ${formatMoney(-e.amount)} below zero` : `${e.account} is down to ${amount}`, body: `You are told when it holds less than ${limit}.` };
      }
      const left = Math.round(((e.before ?? 0) - e.amount) * 100) / 100, days = e.description ? ` (${e.description})` : "";
      return left < 0
        ? { type: "money_budget", title: `${e.category} is ${formatMoney(-left)} over its budget`, body: `${amount} spent of ${limit}${days}.` }
        : { type: "money_budget", title: left === 0 ? `${e.category}: the whole budget is used` : `${e.category}: ${formatMoney(left)} left of its budget`, body: `${amount} spent of ${limit}${days}.` };
    }
  }
}

/**
 * The same for DTS-OS's own bell, for somebody without the app. Every member of the staff can read that collection (`notifications`), so it
 * says who did what, without a figure and without a word of the entry itself.
 */
export function plainNews(e: MoneyEvent, who: string): MoneyNews {
  const thing = e.count ? `${e.count} ${KINDS[e.what ?? "expense"]}` : e.what === "transfer" ? "a transfer" : e.what === "income" ? "an income entry" : "an expense";
  if (e.act === "limit") return { type: eventNews(e, who).type, title: e.mark === undefined ? "An account is running low" : "A budget is nearly used, or over", body: "Open Income & Expenses to see it." };
  const title = e.act === "balance" ? `${who} typed what the accounts hold` : e.act === "checked" ? `${who} checked an account against the bank` : `${who} ${e.act} ${thing}`;
  return { type: eventNews(e, who).type, title, body: "Open Income & Expenses to see it." };
}

/** One large expense: the same news, said so that nobody takes it for a cup of tea. */
export const largeNews = (e: MoneyEvent, who: string): MoneyNews => ({ ...eventNews(e, who), title: `Large expense: ${formatMoney(e.amount)} · ${nameOf(e)}` });

/** For the lock screen of a phone nobody can say is still its owner's: there is news, and not what. */
export const UNSAID: Pick<MoneyNews, "title" | "body"> = { title: "News from the money book", body: "Open the app to read it." };

export interface DaySummary { income: number; expense: number; /** Entries and transfers typed by hand that day. */ byHand: number; total: number }

/** The evening notice: what moved today, or a question when nobody typed anything. */
export function eveningNews(d: DaySummary): MoneyNews {
  const holds = `The accounts hold ${formatMoney(d.total)}.`;
  const moved = [d.income > 0 && `${formatMoney(d.income)} in`, d.expense > 0 && `${formatMoney(d.expense)} out`].filter(Boolean).join(", ");
  if (d.byHand === 0) {
    return { type: "money_evening", title: "Spent anything today?", body: `${moved ? `Today: ${moved}, by itself. ` : ""}No expense was added today. ${holds}` };
  }
  return { type: "money_evening", title: moved ? `Today: ${moved}` : "Today: money moved between accounts", body: holds };
}

export interface WeekSummary { expense: number; income: number; most?: { category: string; amount: number }; /** What the week before cost; absent when the book does not reach back over all of it. */ before?: number }

/** Sunday evening: the week in one notice. */
export function weekNews(w: WeekSummary): MoneyNews {
  const apart = w.before === undefined ? 0 : Math.round((w.expense - w.before) * 100) / 100;
  return {
    type: "money_week",
    title: w.expense > 0 ? `This week: ${formatMoney(w.expense)} spent` : `This week: ${formatMoney(w.income)} came in, nothing spent`,
    body: [
      w.expense > 0 && w.income > 0 && `${formatMoney(w.income)} came in.`,
      w.most && `Most on ${w.most.category}: ${formatMoney(w.most.amount)}.`,
      w.before !== undefined && (apart === 0 ? "The same as last week." : `${formatMoney(Math.abs(apart))} ${apart > 0 ? "more" : "less"} than last week.`),
    ].filter(Boolean).join(" ") || "Everything is in the book.",
  };
}

/** The month is over: does each account still hold what the app says? `day` = the last day of that month. */
export const checkNews = (day: string, names: string[]): MoneyNews => ({
  type: "money_check_due",
  title: `${FULL[Number(day.slice(5, 7)) - 1]} is over: check the balance`,
  body: `Does ${inWords(names)} hold what the app says? It takes a minute, and no entry stays missing.`,
});

/** The usual bills that are not in the book yet. */
export function billNews(bills: { title: string; amount: number }[]): MoneyNews {
  if (bills.length === 1) {
    const [b] = bills;
    return { type: "money_bills", title: `${b.title}: paid this month?`, body: `It was ${formatMoney(b.amount)} last time, and it is not added yet. Tap to add it.` };
  }
  return { type: "money_bills", title: `${bills.length} usual bills are not added yet`, body: `${inWords(bills.slice(0, 4).map((b) => b.title))}${bills.length > 4 ? " …" : ""}. Paid already? Add them.` };
}

/** What this person asked Nidhi to be reminded of (`moneyReminders`), on its day. */
export const askedNews = (due: { what: string }[]): MoneyNews => ({
  type: "money_asked",
  title: due.length === 1 ? due[0].what : `${due.length} reminders for today`,
  body: due.length === 1 ? "You asked Nidhi to remind you today." : `${inWords(due.slice(0, 4).map((r) => r.what))}${due.length > 4 ? " …" : ""}.`,
});

/** For somebody without the app, where the whole staff could read it (`plainNews`): that there is one, and not what. */
export const ASKED_PLAIN: MoneyNews = { type: "money_asked", title: "A reminder in the money book", body: "Open Income & Expenses to see it." };

// ── Who hears what ─────────────────────────────────────────────────────────────────────────────────────────────────

/** `users/{uid}.moneyNotify`: what rings this person's phone. Absent = on. The bell in the app keeps everything either way. */
export interface MoneyNotify {
  /** Somebody else added, changed or deleted something. */
  entries?: boolean;
  /** The same for what the person did themselves (a quiet copy, like a bank's message). */
  own?: boolean;
  evening?: boolean;
  /** The month-end check and the usual bills. */
  reminders?: boolean;
  /** Sunday evening, the week in one notice (2026-12-25). */
  week?: boolean;
  /** An account that runs low, a budget nearly used, a large expense. */
  limits?: boolean;
  /** Between these two times ("22:00", "08:00") nothing makes a sound. Absent or false = never quiet. */
  quiet?: { from: string; to: string } | false;
}
export const wantsNews = (prefs: MoneyNotify | null | undefined, what: Exclude<keyof MoneyNotify, "quiet">): boolean => prefs?.[what] !== false;

export const QUIET = { from: "22:00", to: "08:00" };
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
const minuteOf = (time: unknown): number | null => { const t = TIME.exec(String(time)); return t ? Number(t[1]) * 60 + Number(t[2]) : null; };
/** Is it this person's quiet time? `minute` = the minute of the day in India. The same time twice is no time at all. */
export function isQuiet(prefs: MoneyNotify | null | undefined, minute: number): boolean {
  const from = prefs?.quiet ? minuteOf(prefs.quiet.from) : null, to = prefs?.quiet ? minuteOf(prefs.quiet.to) : null;
  if (from === null || to === null || from === to) return false;
  return from < to ? minute >= from && minute < to : minute >= from || minute < to;
}

// ── Where one person's news is kept ────────────────────────────────────────────────────────────────────────────────

/**
 * `notification_state/{uid}`: the one document that only this person can open (Firestore rules, since 2026-10-13). DTS-OS keeps there how far
 * the bell was cleared; since 2026-12-23 it also holds the person's money news, with its amounts, and the phones it rings. The book is open to
 * the four admins alone, so a copy of it may not lie where the whole staff can read (`notifications`), and nobody else may put a phone on the list.
 */
export const BELL = "notification_state";

export interface KeptNews extends MoneyNews {
  /** When it happened, in ms. */
  at: number;
  read?: boolean;
  /** Their own doing: in the list as read, on the phone without a sound. */
  own?: boolean;
  /** The entry it is about, to open it. */
  key?: string;
  /** Opens this inside the app instead of an entry (`do=check`). */
  open?: string;
  what?: MoneyWhat;
  category?: string;
}
export interface MoneyPhone { token: string; platform: string; /** The last time its owner opened the app on it, in ms. */ seenAt: number }
/** Our part of that document: the news by its event, the phones by the device. */
export interface MoneyBell {
  moneyNews?: Record<string, KeptNews>;
  moneyPhones?: Record<string, MoneyPhone>;
  /** What this person asked to be reminded of (`utils/moneyReminders`). */
  moneyReminders?: Record<string, { what: string; date: string; at: number; told?: string }>;
  /** Usual bills somebody answered with "Tomorrow" on the notice itself (2026-12-25): the bill's key, and the day to say it again. */
  moneyLater?: Record<string, { bill: string; date: string }>;
}

/** So many pieces of news are kept for a person; then the oldest fall off. */
export const NEWS_KEPT = 60;
const when = (n: Partial<KeptNews> | null | undefined): number => (typeof n?.at === "number" ? n.at : 0);

/** The newest first. One that fell off while it was being marked as read leaves only that mark behind: not news. */
export const newsIn = (bell: MoneyBell | undefined): [string, KeptNews][] =>
  Object.entries(bell?.moneyNews ?? {}).filter(([, n]) => !!n?.title && when(n) > 0).sort(([, a], [, b]) => b.at - a.at);

/** What falls off when this comes in. Null: this person was told already, or it is older than everything that is kept. */
export function roomFor(bell: MoneyBell | undefined, id: string, at: number): string[] | null {
  const had: Record<string, Partial<KeptNews>> = bell?.moneyNews ?? {};
  if (had[id]) return null;
  const off = Object.entries({ ...had, [id]: { at } }).sort(([, a], [, b]) => when(b) - when(a)).slice(NEWS_KEPT).map(([key]) => key);
  return off.includes(id) ? null : off;
}

export interface ListedPhone { device: string; token: string; seenAt: number; platform?: string }
export const phonesIn = (bell: MoneyBell | undefined): ListedPhone[] =>
  Object.entries(bell?.moneyPhones ?? {}).filter(([, p]) => typeof p?.token === "string" && !!p.token).map(([device, p]) => ({ device, token: p.token, seenAt: Number(p.seenAt) || 0, ...(typeof p.platform === "string" ? { platform: p.platform } : {}) }));

/** Where a notification leads inside DTS-OS, for this person: the entry itself when there still is one. */
export const moneyLink = (role: string | undefined, key?: string): string => `${moneyRouteOf(role)}${key ? `?entry=${encodeURIComponent(key)}` : ""}`;
