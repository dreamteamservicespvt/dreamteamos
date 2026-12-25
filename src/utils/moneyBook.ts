import { format } from "date-fns";
import { periodBounds, periodLabel, withinPeriod, type MonthBasis, type PeriodFilter } from "./periodFilter.js";

/**
 * ── The money book: every rupee in and out that is not a sale or a salary (2026-12-19) ──
 *
 * The owner asked for an "income expense manager for DTS". Expenses were already written (`expenses`, the
 * accounts admin's Daily Expenses and the main admin's Accounts), but nothing ever wrote `other_income` —
 * the collection Profit & Loss already ADDS to revenue (`profitAnalytics.computeProfit`). So the company
 * could record what it spent but never what came in outside a sale, and P&L always showed ₹0 other income.
 *
 * One book, two collections, no migration:
 *   - an EXPENSE is a doc in `expenses` (the shape P&L reads: date, category, description, amount);
 *   - an INCOME is a doc in `other_income` (the same shape).
 * Both may carry the optional `paymentMode` and `party` (who was paid / who paid). Absent = an older entry.
 *
 * What does NOT belong here, so nothing is counted twice in P&L:
 *   - sales — they are revenue from the Sales module (approved sales, `utils/salesRevenue`);
 *   - salaries and incentives — Payroll's records (`payroll_lines`) are P&L's salary cost. "Salary" is
 *     therefore not offered as an expense category any more; older entries keep theirs.
 *   - loans and money the owners put in — they are not income, and P&L would count them as profit.
 *
 * Pure: no React, no Firestore. The page (`pages/shared/IncomeExpenses.tsx`) and the service
 * (`services/moneyBook.ts`) are the only callers.
 */

export type MoneyKind = "income" | "expense";

export type PaymentMode = "cash" | "upi" | "bank" | "card" | "cheque" | "other";

export const PAYMENT_MODES: { key: PaymentMode; label: string }[] = [
  { key: "upi", label: "UPI" },
  { key: "cash", label: "Cash" },
  { key: "bank", label: "Bank transfer" },
  { key: "card", label: "Card" },
  { key: "cheque", label: "Cheque" },
  { key: "other", label: "Other" },
];

export const paymentModeLabel = (mode: PaymentMode | undefined): string =>
  PAYMENT_MODES.find((m) => m.key === mode)?.label ?? "Not given";

/** The collection each kind lives in — the ones Profit & Loss already reads. */
export const MONEY_COLLECTION: Record<MoneyKind, "expenses" | "other_income"> = {
  expense: "expenses",
  income: "other_income",
};

export const EXPENSE_CATEGORIES = [
  "Rent",
  "Electricity",
  "Internet & phone",
  "Software/Tools",
  "Ads spend",
  "Marketing",
  "Office supplies",
  "Equipment",
  "Travel",
  "Food & refreshments",
  "Repairs & maintenance",
  "Taxes & fees",
  "Infrastructure",
  "Miscellaneous",
] as const;

export const INCOME_CATEGORIES = [
  "Service income (not a sale in the app)",
  "Refund received",
  "Interest",
  "Commission received",
  "Rent received",
  "Other income",
] as const;

export const categoriesFor = (kind: MoneyKind): readonly string[] =>
  kind === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;

/** What somebody said to Nidhi for an entry, kept with it (2026-12-23): the recording, its words, and how it looks as a line of bars. */
export interface VoiceNote {
  url: string;
  seconds: number;
  /** In Tenglish, as it was heard. */
  text?: string;
  /** One letter for each bar, "a" (quiet) to "z" (loud). */
  wave?: string;
}

export function readVoice(raw: unknown): VoiceNote | undefined {
  const v = raw as Record<string, unknown> | null | undefined;
  if (!v || typeof v.url !== "string" || !/^https:\/\//.test(v.url)) return undefined;
  const seconds = Number(v.seconds);
  return {
    url: v.url, seconds: Number.isFinite(seconds) && seconds > 0 ? seconds : 0,
    ...(typeof v.text === "string" && v.text.trim() ? { text: v.text.trim() } : {}), ...(typeof v.wave === "string" && /^[a-z]+$/.test(v.wave) ? { wave: v.wave.slice(0, 80) } : {}),
  };
}

/** One row of the book, whichever collection it came from. */
export interface MoneyEntry {
  id: string;
  kind: MoneyKind;
  /** `yyyy-MM-dd`, the LOCAL day the money moved. */
  date: string;
  category: string;
  description: string;
  amount: number;
  paymentMode?: PaymentMode;
  /** Who was paid (expense) or who paid (income). */
  party?: string;
  addedBy?: string;
  /** The account the money went through (`money_accounts`, 2026-12-21); absent = an older entry, in no balance. */
  accountId?: string;
  /** A picture of the payment (a screenshot or receipt), uploaded to Cloudinary. */
  receiptUrl?: string;
  /** What was said for it, when it was told to Nidhi. */
  voice?: VoiceNote;
  /** Seconds of `createdAt`, to order entries of one day; 0 when not yet written. */
  createdAtSec: number;
  /** Written on this phone and not yet answered by the server (no internet, or a second ago): the newest there is. */
  pending?: true;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** A day that exists. "2026-11-31" does not, though a browser reads it as 1 December: written down, the money would be in no month at all. */
export const inCalendar = (v: unknown): v is string => {
  if (typeof v !== "string" || !DATE_RE.test(v)) return false;
  const at = Date.parse(`${v}T00:00:00Z`);
  return !Number.isNaN(at) && new Date(at).toISOString().startsWith(v);
};
const MODES = new Set<string>(PAYMENT_MODES.map((m) => m.key));

/** Inside one day: what was written last first. The server gives the time of writing, so an entry it has not answered yet has none, and is the newest. */
export const lastWritten = (a: { createdAtSec: number; pending?: true }, b: { createdAtSec: number; pending?: true }): number =>
  Number(!!b.pending) - Number(!!a.pending) || b.createdAtSec - a.createdAtSec;

/** Read a stored doc into a `MoneyEntry`, tolerating older and partial shapes. */
export function toMoneyEntry(kind: MoneyKind, id: string, raw: Record<string, unknown>): MoneyEntry {
  const amount = Number(raw.amount);
  const created = raw.createdAt as { seconds?: number } | null | undefined;
  const mode = typeof raw.paymentMode === "string" && MODES.has(raw.paymentMode) ? (raw.paymentMode as PaymentMode) : undefined;
  return {
    id,
    kind,
    date: typeof raw.date === "string" ? raw.date : "",
    category: typeof raw.category === "string" && raw.category.trim() ? raw.category.trim() : "Uncategorised",
    description: typeof raw.description === "string" ? raw.description : "",
    amount: Number.isFinite(amount) ? amount : 0,
    paymentMode: mode,
    party: typeof raw.party === "string" && raw.party.trim() ? raw.party.trim() : undefined,
    addedBy: typeof raw.addedBy === "string" ? raw.addedBy : undefined,
    accountId: typeof raw.accountId === "string" && raw.accountId ? raw.accountId : undefined,
    receiptUrl: typeof raw.receiptUrl === "string" && raw.receiptUrl ? raw.receiptUrl : undefined,
    voice: readVoice(raw.voice),
    createdAtSec: typeof created?.seconds === "number" ? created.seconds : 0,
    ...(raw.createdAt === null && { pending: true as const }),
  };
}

/** What a person types into the add / edit form. */
export interface MoneyEntryInput {
  kind: MoneyKind;
  date: string;
  category: string;
  description: string;
  amount: number;
  paymentMode?: PaymentMode;
  party?: string;
  accountId?: string;
  receiptUrl?: string;
}

/** Ten crore: no single DTS entry comes near it, so anything above is a typo (an extra zero or two). */
export const MAX_AMOUNT = 10_00_00_000;

/** Why an entry cannot be saved, in plain words, or null when it can. */
export function validateMoneyEntry(
  input: MoneyEntryInput,
  today: string,
  /** On an edit: the entry's category as stored — an older "Salary" entry can still be corrected. */
  storedCategory?: string,
): string | null {
  if (!inCalendar(input.date)) return "Pick the date.";
  if (input.date > today) return "The date cannot be in the future.";
  if (!Number.isFinite(input.amount) || input.amount <= 0) return "Enter an amount above ₹0.";
  if (input.amount > MAX_AMOUNT) return "That amount looks too large. Check the zeros.";
  // Compared with a tolerance: 10.1 × 100 is 1010.0000000000001 in floating point.
  if (Math.abs(Math.round(input.amount * 100) - input.amount * 100) > 1e-6) return "Use at most 2 decimals (paise).";
  const category = input.category.trim();
  if (!category) return "Choose a category.";
  if (category.length > 60) return "Keep the category under 60 letters.";
  if (input.kind === "expense" && /^salar(y|ies)$/i.test(category) && category !== storedCategory?.trim()) {
    return "Salaries come in by themselves from Pay Salary. For somebody who is not listed there, tap + Other and write it another way, like “Team leader pay”.";
  }
  const description = input.description.trim();
  if (!description) return "Write what it was for.";
  if (description.length > 200) return "Keep the description under 200 letters.";
  if ((input.party ?? "").trim().length > 100) return "Keep the name under 100 letters.";
  if (input.paymentMode && !MODES.has(input.paymentMode)) return "Choose how it was paid.";
  if (input.receiptUrl && !/^https:\/\//.test(input.receiptUrl)) return "The attached picture is not a valid link.";
  return null;
}

/**
 * Why something was not saved, in words for a person. A sentence of our own is said as it is. What the database throws carries a `code` and
 * a line for programmers ("Missing or insufficient permissions."): a refusal is nearly always a sign-in that ended (a changed password).
 */
export function whyNotSaved(e: unknown): string {
  const code = (e as { code?: unknown } | null | undefined)?.code;
  if (typeof code === "string" && /permission-denied|unauthenticated/.test(code)) return "The server refused it. Sign out, sign in again, then save it once more.";
  if (typeof code === "string" && /not-found/.test(code)) return "Somebody has deleted this one meanwhile. Close it, and add it anew if it is still needed.";
  if (e instanceof Error && e.name === "Error" && code === undefined && e.message) return e.message;
  return "Could not save. Check the connection and try again.";
}

/** The fields stored in Firestore for an input (no timestamps — the service adds those). */
export function moneyEntryFields(input: MoneyEntryInput): Record<string, unknown> {
  const fields: Record<string, unknown> = {
    date: input.date,
    category: input.category.trim(),
    description: input.description.trim(),
    amount: Math.round(input.amount * 100) / 100,
  };
  if (input.paymentMode) fields.paymentMode = input.paymentMode;
  const party = (input.party ?? "").trim();
  fields.party = party || null;
  if (input.accountId) fields.accountId = input.accountId;
  // Only when the form says something about it, so an edit through an older path never wipes a stored picture.
  if ("receiptUrl" in input) fields.receiptUrl = input.receiptUrl || null;
  return fields;
}

export interface MoneyFilter {
  period: PeriodFilter;
  kind: "all" | MoneyKind;
  category: string; // "all" or a category
  paymentMode: "all" | PaymentMode | "none";
  search: string;
}

/** Newest day first; inside a day, the one written last first. */
export function sortEntries(entries: MoneyEntry[]): MoneyEntry[] {
  return [...entries].sort((a, b) => (a.date === b.date ? lastWritten(a, b) : a.date < b.date ? 1 : -1));
}

export function filterEntries(entries: MoneyEntry[], f: MoneyFilter): MoneyEntry[] {
  const q = f.search.trim().toLowerCase();
  return entries.filter((e) => {
    if (!withinPeriod(e.date, f.period)) return false;
    if (f.kind !== "all" && e.kind !== f.kind) return false;
    if (f.category !== "all" && e.category !== f.category) return false;
    if (f.paymentMode === "none" ? !!e.paymentMode : f.paymentMode !== "all" && e.paymentMode !== f.paymentMode) return false;
    if (q) {
      const hay = `${e.description} ${e.category} ${e.party ?? ""} ${e.amount}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export interface MoneyTotals {
  income: number;
  expense: number;
  /** income − expense. */
  net: number;
  incomeCount: number;
  expenseCount: number;
}

/** Rupees added in paise, so 0.1 + 0.2 stays 0.30. */
export function moneyTotals(entries: MoneyEntry[]): MoneyTotals {
  let inc = 0, exp = 0, incomeCount = 0, expenseCount = 0;
  for (const e of entries) {
    const paise = Math.round(e.amount * 100);
    if (e.kind === "income") { inc += paise; incomeCount++; } else { exp += paise; expenseCount++; }
  }
  return { income: inc / 100, expense: exp / 100, net: (inc - exp) / 100, incomeCount, expenseCount };
}

export interface CategoryShare { category: string; total: number; count: number; pct: number }

/** One kind's money by category, largest first; `pct` of that kind's total. */
export function categoryBreakdown(entries: MoneyEntry[], kind: MoneyKind): CategoryShare[] {
  const map = new Map<string, { total: number; count: number }>();
  let all = 0;
  for (const e of entries) {
    if (e.kind !== kind) continue;
    const row = map.get(e.category) ?? { total: 0, count: 0 };
    row.total += e.amount;
    row.count++;
    map.set(e.category, row);
    all += e.amount;
  }
  return [...map.entries()]
    .map(([category, r]) => ({ category, total: Math.round(r.total * 100) / 100, count: r.count, pct: all > 0 ? (r.total / all) * 100 : 0 }))
    .sort((a, b) => b.total - a.total || a.category.localeCompare(b.category));
}

export interface MonthPoint { month: string; label: string; fullLabel: string; income: number; expense: number; net: number }

/**
 * The last `count` months ending with `endMonth` (`yyyy-MM`), oldest first — calendar months or the
 * 10th → 9th pay periods, the same basis as the page's period filter so the chart and the cards agree.
 */
export function monthSeries(entries: MoneyEntry[], endMonth: string, count = 6, basis: MonthBasis = "cycle"): MonthPoint[] {
  const [y, m] = endMonth.split("-").map(Number);
  const points: MonthPoint[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const month = format(new Date(y, m - 1 - i, 1), "yyyy-MM");
    const filter: PeriodFilter = { mode: "month", month, day: `${month}-01`, monthBasis: basis };
    const bounds = periodBounds(filter)!;
    let inc = 0, exp = 0;
    for (const e of entries) {
      if (e.date < bounds.from || e.date > bounds.to) continue;
      if (e.kind === "income") inc += Math.round(e.amount * 100); else exp += Math.round(e.amount * 100);
    }
    points.push({
      month,
      label: format(new Date(`${month}-01T00:00:00`), "MMM"),
      fullLabel: periodLabel(filter),
      income: inc / 100,
      expense: exp / 100,
      net: (inc - exp) / 100,
    });
  }
  return points;
}

/** Every category the book has used for a kind, the preset ones first (for filters and the edit form). */
export function knownCategories(entries: MoneyEntry[], kind: "all" | MoneyKind): string[] {
  const kinds: MoneyKind[] = kind === "all" ? ["income", "expense"] : [kind];
  const preset = kinds.flatMap((k) => [...categoriesFor(k)]);
  const used = entries.filter((e) => kinds.includes(e.kind)).map((e) => e.category);
  const extra = [...new Set(used)].filter((c) => !preset.includes(c)).sort((a, b) => a.localeCompare(b));
  return [...new Set([...preset, ...extra])];
}

/**
 * A kind's categories for the add sheet: the ones the book really uses first (most used first), then the presets in their
 * usual order. The team files most entries under four or five of the fourteen, and those should not need a search.
 */
export function categoriesByUse(entries: MoneyEntry[], kind: MoneyKind): string[] {
  const count = new Map<string, number>();
  for (const e of entries) if (e.kind === kind) count.set(e.category, (count.get(e.category) ?? 0) + 1);
  const all = knownCategories(entries, kind);
  return [...all].sort((a, b) => (count.get(b) ?? 0) - (count.get(a) ?? 0) || all.indexOf(a) - all.indexOf(b));
}

/** "Jio Fiber", "JIO FIBER." and "jio-fiber" are one shop. A vowel sign (\p{M}) is part of a name: without it రవి and రావు were one person. */
export const nameKey = (name: string | null | undefined) => (name ?? "").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "");

/**
 * What this shop or person was filed under the last time: a payment that fills the form in by itself (a screenshot, a line of the bank
 * statement) then opens on the right category. Nothing for a new name; "Salary" is not offered, those come from Payroll.
 */
export function categoryOfParty(entries: MoneyEntry[], kind: MoneyKind, party: string | null | undefined): string | undefined {
  const key = nameKey(party);
  if (!key) return undefined;
  let last: MoneyEntry | undefined;
  for (const e of entries) if (e.kind === kind && nameKey(e.party) === key && (!last || e.date > last.date) && !/^salar(y|ies)$/i.test(e.category)) last = e;
  return last?.category;
}

/**
 * One CSV cell: quoted when it holds a comma, quote or line break, and a leading = + - @ made plain text,
 * so a description like "=HYPERLINK(...)" cannot run as a formula when the file is opened in a spreadsheet.
 */
export function csvCell(value: string | number): string {
  let s = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function moneyCsv(entries: MoneyEntry[]): string {
  const header = ["Date", "Type", "Category", "Description", "Paid to / received from", "Payment mode", "Amount (INR)"];
  const rows = entries.map((e) => [
    e.date,
    e.kind === "income" ? "Income" : "Expense",
    e.category,
    e.description,
    e.party ?? "",
    e.paymentMode ? paymentModeLabel(e.paymentMode) : "",
    e.kind === "income" ? e.amount : -e.amount,
  ]);
  return [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\n");
}
