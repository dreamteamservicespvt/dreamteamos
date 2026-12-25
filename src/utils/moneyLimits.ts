import { formatMoney } from "./formatters.js";
import type { LedgerLine, MoneyAccount } from "./moneyAccounts.js";
import type { MoneyEvent } from "./moneyNews.js";

/**
 * ── Limits a person sets on the money (2026-12-25, owner's plan parts 6 and 7) ──
 *
 * Three of them: an account that must not run low (`MoneyAccount.lowAt`), a budget for a category in one pay month (10th to 9th), and the
 * amount from which one expense is a large one. They change nothing in the book and stop nobody; they only make somebody look in time.
 *
 * They hold for all four admins, so they are in one document (`money_settings/book`) that only those four can open; the low limit is on its account.
 *
 * Pure: no React, no Firestore; the page and the server (`api/money`) ask the same questions here.
 */

export const SETTINGS = { collection: "money_settings", id: "book" } as const;
export const MAX_LIMIT = 10_00_00_000;
/** So many categories can have a budget: more is a mistake, and the document stays small. */
const MOST = 60;

export interface MoneySettings {
  /** Rupees for one pay month, by category. */
  budgets: Record<string, number>;
  /** One expense of this much or more is said louder. */
  big?: number;
}

const limitIn = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) && v > 0 && v <= MAX_LIMIT ? Math.round(v * 100) / 100 : undefined);

export function toMoneySettings(raw: Record<string, unknown> | null | undefined): MoneySettings {
  const budgets = Object.entries((raw?.budgets && typeof raw.budgets === "object" ? raw.budgets : {}) as Record<string, unknown>)
    .flatMap(([name, v]) => { const limit = limitIn(v); return name.trim() && limit ? [[name, limit] as const] : []; }).slice(0, MOST);
  const big = limitIn(raw?.big);
  return { budgets: Object.fromEntries(budgets), ...(big ? { big } : {}) };
}

export interface BudgetRow { category: string; limit: number; spent: number; /** Below zero: over it. */ left: number; mark: 0 | 80 | 100 }

const paise = (n: number) => Math.round(n * 100);

/** Every budget with what went out of it in these days, the fullest first. `lines` = the ledger; days are inclusive. */
export function budgetRows(lines: Pick<LedgerLine, "kind" | "category" | "date" | "amount">[], budgets: Record<string, number>, days: { from: string; to: string }): BudgetRow[] {
  const spent = new Map<string, number>();
  for (const l of lines) if (l.kind === "expense" && l.date >= days.from && l.date <= days.to) spent.set(l.category, (spent.get(l.category) ?? 0) + paise(l.amount));
  return Object.entries(budgets).map(([category, limit]): BudgetRow => {
    const used = spent.get(category) ?? 0, all = paise(limit);
    return { category, limit, spent: used / 100, left: (all - used) / 100, mark: used >= all ? 100 : used * 100 >= all * 80 ? 80 : 0 };
  }).sort((a, b) => b.spent / b.limit - a.spent / a.limit || a.category.localeCompare(b.category));
}

/** How one budget stands, in a few words. */
export const budgetWords = (r: BudgetRow): string =>
  r.left < 0 ? `${formatMoney(-r.left)} over` : r.left === 0 ? "All of it is used" : `${formatMoney(r.left)} left`;

/** How near one limit is, at one moment. */
export interface Level {
  /** The same on every device: the account, or the category in that pay month. */
  id: string;
  kind: "low" | "budget";
  name: string;
  now: number;
  limit: number;
  /** 0 = fine. An account: 1 = under its limit. A budget: 80 or 100. */
  mark: number;
}

export function levelsOf(accounts: Pick<MoneyAccount, "id" | "name" | "lowAt" | "archived">[], balances: ReadonlyMap<string, { balance: number }>, rows: BudgetRow[], from: string): Level[] {
  const low = accounts.flatMap((a): Level[] => {
    const held = balances.get(a.id)?.balance;
    return a.archived || a.lowAt === undefined || held === undefined ? [] : [{ id: `low_${a.id}`, kind: "low", name: a.name, now: held, limit: a.lowAt, mark: held < a.lowAt ? 1 : 0 }];
  });
  return [...low, ...rows.map((r): Level => ({ id: `budget_${from}_${r.category}`, kind: "budget", name: r.category, now: r.spent, limit: r.limit, mark: r.mark }))];
}

/** What got worse from one moment to the next. A limit that is new, or was changed in between, is not news: the person is looking at it. */
export function crossed(was: Level[], now: Level[]): Level[] {
  const before = new Map(was.map((l) => [l.id, l]));
  return now.filter((l) => { const had = before.get(l.id); return !!had && had.limit === l.limit && l.mark > had.mark; });
}

/** What is told of it (`moneyNews.eventNews` makes the words). The id is the same on every device that sees it, so it is told once: an account once a day, a budget once a pay month for each mark. */
export function levelEvent(l: Level, today: string, period: string): Omit<MoneyEvent, "at"> {
  return l.kind === "low"
    ? { id: `${l.id}_${today}`.slice(0, 60), act: "limit", amount: l.now, before: l.limit, account: l.name }
    : { id: shortId(l.id, l.mark), act: "limit", amount: l.now, before: l.limit, category: l.name, description: period, mark: l.mark };
}

/** A category may be in any script and of any length; an id may not. */
function shortId(id: string, mark: number): string {
  let a = 5381, b = 52711;
  for (const c of id) { const n = c.codePointAt(0)!; a = (Math.imul(a, 33) ^ n) >>> 0; b = (Math.imul(b, 31) + n) >>> 0; }
  return `${id.slice(0, 17)}_${a.toString(36)}${b.toString(36)}_${mark}`;
}

/** Is this one entry large enough to be said louder? One that was large already and only had its words changed is not. */
export const isLarge = (e: Pick<MoneyEvent, "act" | "what" | "amount" | "before" | "count">, big: number | undefined): boolean =>
  !!big && e.what === "expense" && !e.count && e.amount >= big && (e.act === "added" || (e.act === "changed" && e.before !== undefined && e.before < big));

/** Why this cannot be a limit, in plain words, or null. */
export function whyNoLimit(amount: number): string | null {
  if (!Number.isFinite(amount) || amount <= 0) return "Enter an amount in rupees.";
  return amount > MAX_LIMIT ? `Keep it under ${formatMoney(MAX_LIMIT)}.` : null;
}
