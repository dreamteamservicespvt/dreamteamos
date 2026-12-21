import { format } from "date-fns";
import { categoryLabel } from "@/utils/serviceCatalog";
import { paymentEvents, saleItemsOf } from "@/utils/salePayments";
import { isApprovedSale } from "@/utils/salesRevenue";
import type { MoneyEntry } from "@/utils/moneyBook";
import type { Lead } from "@/types";
import type { PayrollLine } from "@/types/payroll";

/**
 * ── Money accounts: WHERE the company's money is (2026-12-21) ──
 *
 * The owner's sketch: "Money on Banks" — DTS, a second bank, Srinu's own account — and Cash. The team types in what each
 * holds today (the opening balance), and from then on every rupee has an account:
 *   - an expense / other income says which account it went through (`accountId`);
 *   - a TRANSFER moves money between two accounts (cash taken out of the bank, a personal account repaid);
 *   - an approved sale's money lands, by itself, in the account marked "sales land here";
 *   - a salary paid through Payroll leaves that same account.
 * The last two are computed here from the leads and the payroll records, never stored: a stored copy could drift from
 * the sale or the payment it came from.
 *
 * An account counts only what is dated on or after its OPENING DATE: the balance typed in already includes everything
 * before it, so counting an old sale again would add it twice.
 *
 * Pure: no React, no Firestore.
 */

export type AccountKind = "bank" | "personal" | "cash";

export const ACCOUNT_KINDS: { key: AccountKind; label: string }[] = [
  { key: "bank", label: "Bank" },
  { key: "personal", label: "Personal" },
  { key: "cash", label: "Cash" },
];

export interface MoneyAccount {
  id: string;
  name: string;
  kind: AccountKind;
  /** What it held on `openingDate`, in rupees (may be negative: an overdraft). */
  openingBalance: number;
  /** `yyyy-MM-dd`. */
  openingDate: string;
  /** Approved sales and Payroll's salaries go through this account. At most one is used (the first, by order). */
  salesLand: boolean;
  archived: boolean;
  order: number;
}

export interface Transfer {
  id: string;
  date: string;
  amount: number;
  fromId: string;
  toId: string;
  note?: string;
  addedBy?: string;
  createdAtSec: number;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const KINDS = new Set<string>(ACCOUNT_KINDS.map((k) => k.key));
export const MAX_BALANCE = 10_00_00_00_000; // a thousand crore: anything above is a typo

export function toMoneyAccount(id: string, raw: Record<string, unknown>): MoneyAccount {
  const opening = Number(raw.openingBalance);
  const order = Number(raw.order);
  return {
    id,
    name: typeof raw.name === "string" ? raw.name.trim() : "",
    kind: typeof raw.kind === "string" && KINDS.has(raw.kind) ? (raw.kind as AccountKind) : "bank",
    openingBalance: Number.isFinite(opening) ? opening : 0,
    openingDate: typeof raw.openingDate === "string" && DATE_RE.test(raw.openingDate) ? raw.openingDate : "",
    salesLand: raw.salesLand === true,
    archived: raw.archived === true,
    order: Number.isFinite(order) ? order : 0,
  };
}

export interface AccountInput {
  name: string;
  kind: AccountKind;
  openingBalance: number;
  openingDate: string;
  salesLand: boolean;
}

/** Why an account cannot be saved, in plain words, or null. `others` = the other accounts (for the name check). */
export function validateAccount(input: AccountInput, today: string, others: Pick<MoneyAccount, "name" | "id">[], selfId?: string): string | null {
  const name = input.name.trim();
  if (!name) return "Give the account a name.";
  if (name.length > 40) return "Keep the name under 40 letters.";
  if (others.some((o) => o.id !== selfId && o.name.trim().toLowerCase() === name.toLowerCase())) return "An account with this name already exists.";
  if (!KINDS.has(input.kind)) return "Choose Bank, Personal or Cash.";
  if (!Number.isFinite(input.openingBalance)) return "Enter the balance in rupees.";
  if (Math.abs(input.openingBalance) > MAX_BALANCE) return "That balance looks too large. Check the zeros.";
  if (Math.abs(Math.round(input.openingBalance * 100) - input.openingBalance * 100) > 1e-6) return "Use at most 2 decimals (paise).";
  if (!DATE_RE.test(input.openingDate)) return "Pick the date this balance is for.";
  if (input.openingDate > today) return "The balance date cannot be in the future.";
  return null;
}

export function accountFields(input: AccountInput): Record<string, unknown> {
  return {
    name: input.name.trim(),
    kind: input.kind,
    openingBalance: Math.round(input.openingBalance * 100) / 100,
    openingDate: input.openingDate,
    salesLand: input.salesLand,
  };
}

export function toTransfer(id: string, raw: Record<string, unknown>): Transfer {
  const amount = Number(raw.amount);
  const created = raw.createdAt as { seconds?: number } | null | undefined;
  return {
    id,
    date: typeof raw.date === "string" ? raw.date : "",
    amount: Number.isFinite(amount) ? amount : 0,
    fromId: typeof raw.fromId === "string" ? raw.fromId : "",
    toId: typeof raw.toId === "string" ? raw.toId : "",
    note: typeof raw.note === "string" && raw.note.trim() ? raw.note.trim() : undefined,
    addedBy: typeof raw.addedBy === "string" ? raw.addedBy : undefined,
    createdAtSec: typeof created?.seconds === "number" ? created.seconds : 0,
  };
}

export interface TransferInput { date: string; amount: number; fromId: string; toId: string; note?: string }

export function validateTransfer(input: TransferInput, today: string): string | null {
  if (!DATE_RE.test(input.date)) return "Pick the date.";
  if (input.date > today) return "The date cannot be in the future.";
  if (!input.fromId) return "Choose where the money comes from.";
  if (!input.toId) return "Choose where the money goes.";
  if (input.fromId === input.toId) return "Choose two different accounts.";
  if (!Number.isFinite(input.amount) || input.amount <= 0) return "Enter an amount above ₹0.";
  if (input.amount > 100_000_000) return "That amount looks too large. Check the zeros.";
  if (Math.abs(Math.round(input.amount * 100) - input.amount * 100) > 1e-6) return "Use at most 2 decimals (paise).";
  if ((input.note ?? "").trim().length > 200) return "Keep the note under 200 letters.";
  return null;
}

export function transferFields(input: TransferInput): Record<string, unknown> {
  const note = (input.note ?? "").trim();
  return { date: input.date, amount: Math.round(input.amount * 100) / 100, fromId: input.fromId, toId: input.toId, note: note || null };
}

/** The account sales and salaries go through: the first live one marked for it, else null (then sales are not in any balance). */
export function salesAccountOf(accounts: MoneyAccount[]): MoneyAccount | null {
  return [...accounts].filter((a) => !a.archived && a.salesLand).sort((a, b) => a.order - b.order)[0] ?? null;
}

export const sortAccounts = (accounts: MoneyAccount[]): MoneyAccount[] =>
  [...accounts].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));

// ── The ledger: one list of every movement ─────────────────────────────────────────────────────────────────────────

export type LineSource = "entry" | "sale" | "salary" | "transfer";

export interface LedgerLine {
  /** Unique and stable (a sale's line is `<saleId>#<payment id>`). */
  key: string;
  source: LineSource;
  /** `transfer` moves money between two of the company's accounts: it is neither income nor expense. */
  kind: "income" | "expense" | "transfer";
  date: string;
  amount: number;
  /** The account the money went in to / out of; for a transfer, where it came FROM. null = no account (an older entry). */
  accountId: string | null;
  /** Transfers only: where it went. */
  toAccountId?: string;
  category: string;
  description: string;
  party?: string;
  addedBy?: string;
  /** A sale or a salary: computed from the sale / Payroll, so it cannot be edited or deleted here. */
  auto: boolean;
  entry?: MoneyEntry;
  transfer?: Transfer;
  createdAtSec: number;
}

const dayOf = (ts: unknown): string | null => {
  const seconds = (ts as { seconds?: number } | undefined)?.seconds;
  return seconds ? format(new Date(seconds * 1000), "yyyy-MM-dd") : null;
};

/** Every approved sale's money, one line per payment, into the sales account. Rejected and awaiting-approval sales are not money yet. */
export function saleLines(leads: Lead[], account: MoneyAccount | null): LedgerLine[] {
  if (!account) return [];
  const lines: LedgerLine[] = [];
  for (const lead of leads) {
    const client = (lead.realName || lead.displayName || "").trim() || "Client";
    for (const item of saleItemsOf(lead)) {
      if (!isApprovedSale(item)) continue;
      const saleId = item.saleId ?? `${lead.id}_${item.packageKey}`;
      for (const p of paymentEvents(item, lead)) {
        if (!p.day || !(p.amount > 0)) continue;
        lines.push({
          key: `${saleId}#${p.id}`,
          source: "sale", kind: "income", date: p.day, amount: p.amount, accountId: account.id,
          category: "Sales", description: `${client} · ${categoryLabel(item.category)}`,
          auto: true, createdAtSec: 0,
        });
      }
    }
  }
  return lines;
}

const isPaidLine = (l: PayrollLine) => l.paymentStatus === "completed" || l.paymentStatus === "transferred";

/** Every salary Payroll paid, out of the sales account (the company's main bank). */
export function salaryLines(payroll: PayrollLine[], account: MoneyAccount | null): LedgerLine[] {
  if (!account) return [];
  const lines: LedgerLine[] = [];
  for (const l of payroll) {
    if (!isPaidLine(l) || !(l.netSalary > 0)) continue;
    const date = dayOf(l.paidAt);
    if (!date) continue;
    lines.push({
      key: `salary#${l.id}`,
      source: "salary", kind: "expense", date, amount: l.netSalary, accountId: account.id,
      category: "Salary", description: `${l.memberName || "Team member"} · ${l.month}`,
      auto: true, createdAtSec: 0,
    });
  }
  return lines;
}

export function entryLine(e: MoneyEntry): LedgerLine {
  return {
    key: `${e.kind}#${e.id}`, source: "entry", kind: e.kind, date: e.date, amount: e.amount, accountId: e.accountId ?? null,
    category: e.category, description: e.description, party: e.party, addedBy: e.addedBy, auto: false, entry: e, createdAtSec: e.createdAtSec,
  };
}

export function transferLine(t: Transfer): LedgerLine {
  return {
    key: `transfer#${t.id}`, source: "transfer", kind: "transfer", date: t.date, amount: t.amount, accountId: t.fromId, toAccountId: t.toId,
    category: "Transfer", description: t.note ?? "", addedBy: t.addedBy, auto: false, transfer: t, createdAtSec: t.createdAtSec,
  };
}

export interface LedgerInput {
  entries: MoneyEntry[];
  transfers: Transfer[];
  leads: Lead[];
  payroll: PayrollLine[];
  accounts: MoneyAccount[];
}

/** Every movement, newest day first; inside a day the one written last first. */
export function buildLedger({ entries, transfers, leads, payroll, accounts }: LedgerInput): LedgerLine[] {
  const sales = salesAccountOf(accounts);
  const lines = [...entries.map(entryLine), ...transfers.map(transferLine), ...saleLines(leads, sales), ...salaryLines(payroll, sales)];
  return lines.sort((a, b) => (a.date === b.date ? b.createdAtSec - a.createdAtSec || (a.key < b.key ? 1 : -1) : a.date < b.date ? 1 : -1));
}

// ── Balances and statistics ────────────────────────────────────────────────────────────────────────────────────────

export interface AccountFigures {
  /** Opening balance + every movement dated on or after the opening date (up to `upTo` when given). */
  balance: number;
  /** Money in / out inside the window, transfers included (they are movements of this account). */
  inflow: number;
  outflow: number;
}

const paise = (n: number) => Math.round(n * 100);

/** The signed effect of a line on one account, in paise; 0 when it does not touch it or predates its opening date. */
function effectOn(line: LedgerLine, account: MoneyAccount): number {
  if (!account.openingDate || line.date < account.openingDate) return 0;
  if (line.kind === "transfer") {
    if (line.accountId === account.id) return -paise(line.amount);
    if (line.toAccountId === account.id) return paise(line.amount);
    return 0;
  }
  if (line.accountId !== account.id) return 0;
  return line.kind === "income" ? paise(line.amount) : -paise(line.amount);
}

/**
 * Each account's balance now (or on `upTo`), and its money in and out inside `window` (null = all of it).
 * Integer paise inside, so 0.1 + 0.2 stays 0.30.
 */
export function accountFigures(
  accounts: MoneyAccount[],
  ledger: LedgerLine[],
  opts: { upTo?: string; window?: { from: string; to: string } | null } = {},
): Map<string, AccountFigures> {
  const out = new Map<string, AccountFigures>();
  for (const a of accounts) {
    let balance = paise(a.openingBalance), inflow = 0, outflow = 0;
    for (const line of ledger) {
      if (opts.upTo && line.date > opts.upTo) continue;
      const fx = effectOn(line, a);
      if (!fx) continue;
      balance += fx;
      const inWindow = !opts.window || (line.date >= opts.window.from && line.date <= opts.window.to);
      if (inWindow) { if (fx > 0) inflow += fx; else outflow -= fx; }
    }
    out.set(a.id, { balance: balance / 100, inflow: inflow / 100, outflow: outflow / 100 });
  }
  return out;
}

export interface BeforeOpening { count: number; income: number; expense: number; earliest: string }

/**
 * What an account's history holds that its balance does NOT count: the entries, sales and salaries dated before its opening
 * date (2026-12-21 owner screenshot: accounts opened today with ₹0 showed "₹0" beside "+₹36,68,146 in", which read as broken).
 * The page says so out loud and offers to count them.
 */
export function beforeOpening(accounts: MoneyAccount[], ledger: LedgerLine[]): Map<string, BeforeOpening> {
  const out = new Map<string, BeforeOpening>();
  for (const a of accounts) {
    let count = 0, inc = 0, exp = 0, earliest = "";
    for (const l of ledger) {
      if (l.kind === "transfer" || l.accountId !== a.id) continue;
      if (a.openingDate && l.date >= a.openingDate) continue;
      count++;
      if (l.kind === "income") inc += paise(l.amount); else exp += paise(l.amount);
      if (l.date && (!earliest || l.date < earliest)) earliest = l.date;
    }
    out.set(a.id, { count, income: inc / 100, expense: exp / 100, earliest });
  }
  return out;
}

/** Is this line dated before its account's opening date (so the balance leaves it out)? Transfers are always counted per end. */
export function isBeforeOpening(line: LedgerLine, accounts: MoneyAccount[]): boolean {
  if (line.kind === "transfer" || !line.accountId) return false;
  const a = accounts.find((x) => x.id === line.accountId);
  return !!a && (!a.openingDate || line.date < a.openingDate);
}

/** The total across the live accounts. */
export function totalBalance(accounts: MoneyAccount[], figures: Map<string, AccountFigures>): number {
  let sum = 0;
  for (const a of accounts) if (!a.archived) sum += paise(figures.get(a.id)?.balance ?? 0);
  return sum / 100;
}

export interface LedgerTotals { income: number; expense: number; net: number; incomeCount: number; expenseCount: number }

/** Income and expense of the given lines, transfers left out (they only move money between accounts). */
export function ledgerTotals(lines: LedgerLine[]): LedgerTotals {
  let inc = 0, exp = 0, incomeCount = 0, expenseCount = 0;
  for (const l of lines) {
    if (l.kind === "income") { inc += paise(l.amount); incomeCount++; }
    else if (l.kind === "expense") { exp += paise(l.amount); expenseCount++; }
  }
  return { income: inc / 100, expense: exp / 100, net: (inc - exp) / 100, incomeCount, expenseCount };
}

/** Does a line touch this account (as the account, or as a transfer's other end)? */
export const touchesAccount = (line: LedgerLine, accountId: string): boolean =>
  line.accountId === accountId || line.toAccountId === accountId;

export interface PersonShare { uid: string; income: number; expense: number; count: number }

/** Who recorded the money: the hand-made lines by `addedBy` (auto lines have no author). */
export function byPerson(lines: LedgerLine[]): PersonShare[] {
  const map = new Map<string, { inc: number; exp: number; count: number }>();
  for (const l of lines) {
    if (l.auto || l.kind === "transfer" || !l.addedBy) continue;
    const row = map.get(l.addedBy) ?? { inc: 0, exp: 0, count: 0 };
    if (l.kind === "income") row.inc += paise(l.amount); else row.exp += paise(l.amount);
    row.count++;
    map.set(l.addedBy, row);
  }
  return [...map.entries()]
    .map(([uid, r]) => ({ uid, income: r.inc / 100, expense: r.exp / 100, count: r.count }))
    .sort((a, b) => b.income + b.expense - (a.income + a.expense));
}

/** One day's heading in the activity list: "Today", "Yesterday", else "Mon, 21 Dec". */
export function dayHeading(date: string, today: string): string {
  if (date === today) return "Today";
  const d = new Date(`${date}T00:00:00`);
  const t = new Date(`${today}T00:00:00`);
  if (Math.round((t.getTime() - d.getTime()) / 86400000) === 1) return "Yesterday";
  return Number.isNaN(d.getTime()) ? date || "No date" : format(d, "EEE, d MMM");
}

export function ledgerCsv(lines: LedgerLine[], nameOf: (id: string | null | undefined) => string): string {
  const cell = (v: string | number): string => {
    let s = String(v);
    if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = ["Date", "Type", "Account", "To account", "Category", "Description", "Paid to / received from", "Amount (INR)"];
  const rows = lines.map((l) => [
    l.date,
    l.kind === "income" ? "Income" : l.kind === "expense" ? "Expense" : "Transfer",
    nameOf(l.accountId), l.toAccountId ? nameOf(l.toAccountId) : "",
    l.category, l.description, l.party ?? "",
    l.kind === "expense" ? -l.amount : l.amount,
  ]);
  return [header, ...rows].map((r) => r.map(cell).join(",")).join("\n");
}

/** The income / expense lines as plain money entries, so the category and month helpers of `utils/moneyBook` can read them. */
export function asEntries(lines: LedgerLine[]): MoneyEntry[] {
  return lines
    .filter((l) => l.kind !== "transfer")
    .map((l) => ({
      id: l.key, kind: l.kind as "income" | "expense", date: l.date, category: l.category, description: l.description,
      amount: l.amount, party: l.party, addedBy: l.addedBy, accountId: l.accountId ?? undefined, createdAtSec: l.createdAtSec,
    }));
}
