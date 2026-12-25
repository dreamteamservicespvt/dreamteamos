import { addDays, differenceInCalendarDays, format } from "date-fns";
import { categoryLabel } from "./serviceCatalog.js";
import { collectionKey, paymentEvents, saleItemsOf } from "./salePayments.js";
import { saleIdOf } from "./saleIdentity.js";
import { isApprovedSale, isAwaitingApproval } from "./salesRevenue.js";
import { inCalendar, lastWritten, readVoice, type MoneyEntry, type VoiceNote } from "./moneyBook.js";
import { loanOf } from "./moneyLent.js";
import type { CommissionSettlement, Lead, PaidBy, SaleDetail } from "../types/index.js";
import type { PayrollLine } from "../types/payroll.js";

/**
 * ── Money accounts: WHERE the company's money is (2026-12-21) ──
 *
 * The owner's sketch: "Money on Banks" — DTS, a second bank, Srinu's own account — and Cash. The team types in what each
 * holds today (the opening balance), and from then on every rupee has an account:
 *   - an expense / other income says which account it went through (`accountId`);
 *   - a TRANSFER moves money between two accounts (cash taken out of the bank, a personal account repaid);
 *   - an approved sale's money lands, by itself, in the account marked "sales land here" — or, when the client paid in
 *     cash, in the Cash account (2026-12-22);
 *   - a salary paid through Payroll, and an incentive paid through Settlements, leave that same sales account.
 * The last two are computed here from the leads and the payment records, never stored: a stored copy could drift from
 * the sale or the payment it came from. The one thing stored about them is an admin's correction of WHERE one of them went
 * (`holds`): a salary handed over in cash, a sale the client paid into the owner's own account.
 *
 * An account's balance is the one that was TYPED, and what moved after it: the typed one already includes everything before it, so
 * counting an old sale again would add it twice. Its entries are shown from the day its first balance was typed (`bookStart`).
 *
 * Pure: no React, no Firestore. The server reads it too (`api/money`), so what it imports is written with a relative path ending in `.js`.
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
  /** What it held when that was typed, in rupees (may be negative: an overdraft). */
  openingBalance: number;
  /** The day it was typed for (`yyyy-MM-dd`): with nothing `inside`, what the account held as that day began. */
  openingDate: string;
  /**
   * The day its first balance was typed: its entries are shown from then on (2026-12-23). A balance typed again later is a new number to count
   * from, and must not take the month's entries off the page. Absent = `openingDate`.
   */
  since?: string;
  /** Somebody has said what it holds. ₹0 is an answer too; without this it only means that nobody was asked yet. */
  typed?: boolean;
  /** Approved sales and Payroll's salaries go through this account. At most one is used (the first, by order). */
  salesLand: boolean;
  archived: boolean;
  order: number;
  /** Automatic lines an admin moved INTO this account by hand, by line key (2026-12-22). A key is held by one account at most. */
  holds?: string[];
  /**
   * Lines of `openingDate` whose money the typed balance held already, by line key; `accountsChange` writes them. Everything the app knew of
   * that day when somebody read the balance off the bank, and what waited for approval: a client pays at nine, the balance is typed at ten,
   * the sale is approved at eleven. They are shown and summed like any other line, but they never move the balance that was typed, also not
   * when one of them is corrected or deleted later (2026-12-23). An `outside` one approved before the balance was typed AGAIN is in both: the new
   * number held its cash already (2026-12-26).
   */
  inside?: string[];
  /**
   * The other way round: older cash sales that waited for approval when the box was counted. Cash is approved when it is handed over, so they count then.
   * A key once written stays: without it a sale from before the book would leave the list at the next typed balance.
   */
  outside?: string[];
  /** The balances somebody read off the bank (or counted in the cash box) and typed in, newest first (2026-12-22, `utils/moneyCheck`). */
  checks?: BalanceCheck[];
  /** Usual bills somebody said "not this month" to, as `moneyRepeat.asideKey`. Kept on an account because only the four admins can read those. */
  billsAside?: string[];
  /** Somebody wants to be told when it holds less than this (2026-12-25, `utils/moneyLimits`). Absent = no limit. */
  lowAt?: number;
}

/**
 * What the bank, or the cash box, really held at the END of one day. Whether the app agrees is worked out from the ledger each
 * time it is shown and never stored: an entry corrected later settles the check by itself, and one broken later shows again.
 */
export interface BalanceCheck {
  /** `yyyy-MM-dd`. */
  date: string;
  balance: number;
  /** What the app held when it was typed in. A check made on its own day is judged by this: what is entered later that day must not break it. */
  app?: number;
  /** When it was typed in (ms). */
  at: number;
  byUid?: string;
  byName?: string;
}

export interface Transfer {
  id: string;
  date: string;
  amount: number;
  fromId: string;
  toId: string;
  note?: string;
  addedBy?: string;
  /** The picture and the words it was made from, when it was told to Nidhi (`MoneyEntry` has the same two). */
  receiptUrl?: string;
  voice?: VoiceNote;
  createdAtSec: number;
  pending?: true;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const KINDS = new Set<string>(ACCOUNT_KINDS.map((k) => k.key));
export const MAX_BALANCE = 10_00_00_00_000; // a thousand crore: anything above is a typo

/** The checks on an account's document, newest day first, one per day (a day checked again keeps the later answer). */
function readChecks(raw: unknown): BalanceCheck[] {
  const byDay = new Map<string, BalanceCheck>();
  for (const item of Array.isArray(raw) ? raw : []) {
    const c = item as Record<string, unknown> | null;
    const balance = Number(c?.balance), at = Number(c?.at), app = Number(c?.app ?? NaN);
    if (!c || typeof c.date !== "string" || !DATE_RE.test(c.date) || !Number.isFinite(balance)) continue;
    const check: BalanceCheck = {
      date: c.date, balance, at: Number.isFinite(at) ? at : 0, ...(Number.isFinite(app) ? { app } : {}),
      ...(typeof c.byUid === "string" ? { byUid: c.byUid } : {}), ...(typeof c.byName === "string" ? { byName: c.byName } : {}),
    };
    const had = byDay.get(check.date);
    if (!had || check.at >= had.at) byDay.set(check.date, check);
  }
  return [...byDay.values()].sort((a, b) => (a.date < b.date ? 1 : -1));
}

const readKeys = (raw: unknown): string[] => (Array.isArray(raw) ? raw.filter((k): k is string => typeof k === "string" && k !== "") : []);

export function toMoneyAccount(id: string, raw: Record<string, unknown>): MoneyAccount {
  const opening = Number(raw.openingBalance);
  const order = Number(raw.order);
  const isDay = (day: unknown): day is string => typeof day === "string" && DATE_RE.test(day);
  // Typed in the first hours of 23 Dec, by a version that wrote `inside` and not yet `since`: its book began that day.
  const since = isDay(raw.since) ? raw.since : Array.isArray(raw.inside) && isDay(raw.openingDate) ? raw.openingDate : undefined;
  return {
    id,
    name: typeof raw.name === "string" ? raw.name.trim() : "",
    kind: typeof raw.kind === "string" && KINDS.has(raw.kind) ? (raw.kind as AccountKind) : "bank",
    openingBalance: Number.isFinite(opening) ? opening : 0,
    openingDate: isDay(raw.openingDate) ? raw.openingDate : "",
    salesLand: raw.salesLand === true,
    archived: raw.archived === true,
    order: Number.isFinite(order) ? order : 0,
    ...(since ? { since } : {}),
    ...(raw.typed === true ? { typed: true } : {}),
    holds: readKeys(raw.holds),
    inside: readKeys(raw.inside),
    outside: readKeys(raw.outside),
    checks: readChecks(raw.checks),
    ...(Array.isArray(raw.billsAside) ? { billsAside: readKeys(raw.billsAside) } : {}),
    ...(typeof raw.lowAt === "number" && Number.isFinite(raw.lowAt) ? { lowAt: raw.lowAt } : {}),
  };
}

export interface AccountInput {
  name: string;
  kind: AccountKind;
  openingBalance: number;
  openingDate: string;
  salesLand: boolean;
  /** The balance was read off the bank (or counted) this moment, so it already holds what moved earlier today: `accountsChange`. */
  asOfNow?: boolean;
  /** `since`, `inside` and `outside` of `MoneyAccount`, worked out by `accountsChange`. Absent = as they are. */
  since?: string;
  inside?: string[];
  outside?: string[];
  /** `MoneyAccount.lowAt`; null takes the limit away, absent leaves it as it is. */
  lowAt?: number | null;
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
    ...(input.since ? { since: input.since } : {}),
    ...(input.asOfNow ? { typed: true } : {}),
    ...(input.inside ? { inside: input.inside } : {}),
    ...(input.outside ? { outside: input.outside } : {}),
    ...(input.lowAt !== undefined ? { lowAt: input.lowAt === null ? null : Math.round(input.lowAt * 100) / 100 } : {}),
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
    receiptUrl: typeof raw.receiptUrl === "string" && raw.receiptUrl ? raw.receiptUrl : undefined,
    voice: readVoice(raw.voice),
    createdAtSec: typeof created?.seconds === "number" ? created.seconds : 0,
    ...(raw.createdAt === null && { pending: true as const }),
  };
}

export interface TransferInput { date: string; amount: number; fromId: string; toId: string; note?: string }

export function validateTransfer(input: TransferInput, today: string): string | null {
  if (!inCalendar(input.date)) return "Pick the date.";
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

/** Where money a client hands over in CASH goes: the first live Cash account, else null (then the sales account takes it, so it is never lost). */
export function cashAccountOf(accounts: MoneyAccount[]): MoneyAccount | null {
  return [...accounts].filter((a) => !a.archived && a.kind === "cash").sort((a, b) => a.order - b.order)[0] ?? null;
}

export const sortAccounts = (accounts: MoneyAccount[]): MoneyAccount[] =>
  [...accounts].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));

// ── The ledger: one list of every movement ─────────────────────────────────────────────────────────────────────────

export type LineSource = "entry" | "sale" | "salary" | "incentive" | "transfer";

export interface LedgerLine {
  /** Unique and stable (a sale's line is `<saleId>#<payment id>`, the key incentives use too): `holds` keeps these. */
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
  /** A sale, a salary or an incentive: computed from the sale / Payroll / Settlements, so it cannot be edited or deleted here. */
  auto: boolean;
  /** Automatic lines moved by hand only: the account it would be in by itself. */
  homeAccountId?: string;
  /** Sales only: how the client paid. */
  paidBy?: PaidBy;
  /** Automatic lines: the picture (or PDF) that proves the payment, and who took or made it. */
  proofUrl?: string;
  byUid?: string;
  entry?: MoneyEntry;
  transfer?: Transfer;
  createdAtSec: number;
  /** Not answered by the server yet (`moneyBook.lastWritten`). */
  pending?: true;
}

const dayOf = (ts: unknown): string | null => {
  const seconds = (ts as { seconds?: number } | undefined)?.seconds;
  return seconds ? format(new Date(seconds * 1000), "yyyy-MM-dd") : null;
};

/** An automatic line before it has a place: null when no account is marked for sales. */
const inBooks = (lines: LedgerLine[]) => lines.filter((l) => l.accountId);

/**
 * Every approved sale's money, one line per payment: a UPI or bank payment into the sales account, cash into the Cash account.
 * Rejected and awaiting-approval sales are not money yet. With no account marked for sales the team keeps them out of the
 * books on purpose, cash ones too. `counts`: another choice of sales, for the balance check, which asks about the ones still waiting.
 */
export const saleLines = (leads: Lead[], accounts: MoneyAccount[], counts?: (item: SaleDetail) => boolean): LedgerLine[] => inBooks(saleMoney(leads, accounts, counts));

function saleMoney(leads: Lead[], accounts: MoneyAccount[], counts: (item: SaleDetail) => boolean = isApprovedSale): LedgerLine[] {
  const bank = salesAccountOf(accounts);
  const cash = bank && (cashAccountOf(accounts) ?? bank);
  const lines: LedgerLine[] = [];
  for (const lead of leads) {
    const client = (lead.realName || lead.displayName || "").trim() || "Client";
    saleItemsOf(lead).forEach((item, index) => {
      if (!counts(item)) return;
      const saleId = saleIdOf(lead.id, item, index);
      const seen = new Set<string>();
      for (const p of paymentEvents(item, lead)) {
        if (!p.day || !(p.amount > 0)) continue;
        // Two payments written with the same id (a double tap) stay two, as they do for incentives (utils/salesPay).
        let key = collectionKey(saleId, p.id);
        while (seen.has(key)) key += "~";
        seen.add(key);
        lines.push({
          key, source: "sale", kind: "income", date: p.day, amount: p.amount, accountId: (p.paidBy === "cash" ? cash : bank)?.id ?? null,
          category: "Sales", description: `${client} · ${categoryLabel(item.category)}`,
          paidBy: p.paidBy, proofUrl: p.proofUrl ?? undefined, byUid: p.byId ?? lead.assignedTo ?? undefined,
          auto: true, createdAtSec: 0,
        });
      }
    });
  }
  return lines;
}

const isPaidLine = (l: PayrollLine) => l.paymentStatus === "completed" || l.paymentStatus === "transferred";

/** Every salary Payroll paid, out of the sales account (the company's main bank). */
export const salaryLines = (payroll: PayrollLine[], accounts: MoneyAccount[]): LedgerLine[] => inBooks(salaryMoney(payroll, accounts));

function salaryMoney(payroll: PayrollLine[], accounts: MoneyAccount[]): LedgerLine[] {
  const accountId = salesAccountOf(accounts)?.id ?? null;
  const lines: LedgerLine[] = [];
  for (const l of payroll) {
    if (!isPaidLine(l) || !(Math.round(l.netSalary) > 0)) continue;
    const date = dayOf(l.paidAt);
    if (!date) continue;
    lines.push({
      key: `salary#${l.id}`,
      // Pay Salary shows, copies and transfers whole rupees; Profit & Loss counts them the same way.
      source: "salary", kind: "expense", date, amount: Math.round(l.netSalary), accountId,
      category: "Salary", description: `${l.memberName || "Team member"} · ${l.month}`,
      proofUrl: l.receiptUrl || undefined, byUid: l.paidBy || undefined,
      auto: true, createdAtSec: 0,
    });
  }
  return lines;
}

/**
 * Every incentive Settlements paid, out of the sales account (2026-12-22). Sales Payroll pays the same incentives with the
 * salary, inside `netSalary`, and leaves out what Settlements paid (`utils/salesPay`), so no rupee is counted twice.
 */
export const incentiveLines = (settlements: CommissionSettlement[], accounts: MoneyAccount[]): LedgerLine[] => inBooks(incentiveMoney(settlements, accounts));

function incentiveMoney(settlements: CommissionSettlement[], accounts: MoneyAccount[]): LedgerLine[] {
  const accountId = salesAccountOf(accounts)?.id ?? null;
  const lines: LedgerLine[] = [];
  for (const s of settlements) {
    const date = dayOf(s.paidAt);
    if (!date || !(s.amount > 0)) continue;
    const periods = [...(s.periods ?? [])].sort();
    const months = periods.length > 1 ? `${periods[0]} to ${periods[periods.length - 1]}` : periods[0] ?? "";
    lines.push({
      key: `incentive#${s.id}`,
      source: "incentive", kind: "expense", date, amount: s.amount, accountId,
      category: "Incentives", description: `${s.memberName || "Team member"} · ${months}`,
      byUid: s.adminId || undefined,
      auto: true, createdAtSec: 0,
    });
  }
  return lines;
}

/** Automatic lines in the account that keeps them (`holds`), else where they go by themselves. */
function placed(lines: LedgerLine[], accounts: MoneyAccount[]): LedgerLine[] {
  const heldBy = new Map<string, string>();
  for (const a of accounts) for (const key of a.holds ?? []) heldBy.set(key, a.id);
  return inBooks(lines.map((l) => {
    const to = heldBy.get(l.key);
    return to && to !== l.accountId ? { ...l, accountId: to, homeAccountId: l.accountId ?? undefined } : l;
  }));
}

export function entryLine(e: MoneyEntry): LedgerLine {
  return {
    key: `${e.kind}#${e.id}`, source: "entry", kind: e.kind, date: e.date, amount: e.amount, accountId: e.accountId ?? null,
    category: e.category, description: e.description, party: e.party, addedBy: e.addedBy, auto: false, entry: e, createdAtSec: e.createdAtSec, pending: e.pending,
  };
}

export function transferLine(t: Transfer): LedgerLine {
  return {
    key: `transfer#${t.id}`, source: "transfer", kind: "transfer", date: t.date, amount: t.amount, accountId: t.fromId, toAccountId: t.toId,
    category: "Transfer", description: t.note ?? "", addedBy: t.addedBy, auto: false, transfer: t, createdAtSec: t.createdAtSec, pending: t.pending,
  };
}

/** Everything money is counted from, besides the accounts themselves. */
export interface MoneyRecords {
  entries: MoneyEntry[];
  transfers: Transfer[];
  leads: Lead[];
  payroll: PayrollLine[];
  settlements?: CommissionSettlement[];
}
export interface LedgerInput extends MoneyRecords { accounts: MoneyAccount[] }

type AutoMoney = Pick<MoneyRecords, "leads" | "payroll" | "settlements">;
const autoMoney = ({ leads, payroll, settlements = [] }: AutoMoney, accounts: MoneyAccount[]): LedgerLine[] =>
  [...saleMoney(leads, accounts), ...salaryMoney(payroll, accounts), ...incentiveMoney(settlements, accounts)];
const autoLines = (records: AutoMoney, accounts: MoneyAccount[]): LedgerLine[] => placed(autoMoney(records, accounts), accounts);

/** What clients have paid into a bank and nobody has approved yet. Cash is handed over when it is approved. */
const paidWaiting = (leads: Lead[], accounts: MoneyAccount[]): LedgerLine[] => saleMoney(leads, accounts, isAwaitingApproval).filter((l) => l.paidBy !== "cash");

/** Every movement, newest day first; inside a day the one written last first. */
export function buildLedger({ entries, transfers, accounts, ...auto }: LedgerInput): LedgerLine[] {
  const lines = [...entries.map(entryLine), ...transfers.map(transferLine), ...autoLines(auto, accounts)];
  return lines.sort((a, b) => (a.date === b.date ? lastWritten(a, b) || (a.key < b.key ? 1 : -1) : a.date < b.date ? 1 : -1));
}

// ── Balances and statistics ────────────────────────────────────────────────────────────────────────────────────────

export interface AccountFigures {
  /** The typed balance and what moved since then (or what that comes to at the end of `upTo`). */
  balance: number;
  /** Money in / out inside the window, transfers included (they are movements of this account). */
  inflow: number;
  outflow: number;
}

const paise = (n: number) => Math.round(n * 100);

/** The part of a line that moves a balance — what a form can say before anything is saved. */
export type Movement = Pick<LedgerLine, "kind" | "date" | "amount" | "accountId" | "toAccountId"> & { key?: string };

const isOneOf = (keys: string[] | undefined, line: Movement): boolean => !!line.key && !!keys?.length && keys.includes(line.key);

/** The balance typed for this account held the line's money already. A line dated anew to a later day is no longer in it. */
export const isInside = (line: Movement, account: MoneyAccount): boolean => line.date <= account.openingDate && isOneOf(account.inside, line);

/** The first day of an account's book; "" while no balance was typed for it. */
export const bookStart = (account: Pick<MoneyAccount, "since" | "openingDate">): string =>
  account.since && account.since < account.openingDate ? account.since : account.openingDate;

/** What a line did to one account, in paise, whenever that was; 0 when it does not touch it. */
function movedBy(line: Movement, account: MoneyAccount): number {
  if (line.kind === "transfer") {
    if (line.accountId === account.id) return -paise(line.amount);
    if (line.toAccountId === account.id) return paise(line.amount);
    return 0;
  }
  if (line.accountId !== account.id) return 0;
  return line.kind === "income" ? paise(line.amount) : -paise(line.amount);
}

const isInBook = (line: Movement, account: MoneyAccount): boolean => !!account.openingDate && (line.date >= bookStart(account) || isOneOf(account.outside, line));

/** What a line of the account's book came to, in paise: its money in or out, also when the balance was typed after it. */
export const partOf = (line: Movement, account: MoneyAccount): number => (isInBook(line, account) ? movedBy(line, account) : 0);

/** How a line moves the balance that was typed, in paise: 0 when it does not touch the account, is older than that balance, or was in it already. */
export function effectOn(line: Movement, account: MoneyAccount): number {
  const fx = account.openingDate ? movedBy(line, account) : 0;
  return fx && ((line.date < account.openingDate && !isOneOf(account.outside, line)) || isInside(line, account)) ? 0 : fx;
}

// ── Changing the accounts must not change the past (2026-12-22) ─────────────────────────────────────────────────────

/** One account as it was typed. A new one comes with the id it is going to have. */
export interface AccountEdit { id: string; existing?: MoneyAccount; input: AccountInput }

/** The accounts as they will be with all of it saved. One account at most takes the sales. */
function accountsWith(edits: AccountEdit[], accounts: MoneyAccount[]): MoneyAccount[] {
  return edits.reduce((all, { id, existing, input }) => {
    const last = all.reduce((m, a) => Math.max(m, a.order), 0);
    const saved: MoneyAccount = { id, archived: false, order: last + 1, ...existing, ...input };
    return [...all.filter((a) => a.id !== id).map((a) => (input.salesLand && a.salesLand ? { ...a, salesLand: false } : a)), saved];
  }, accounts);
}

/**
 * The automatic lines each account must keep, by id, so that a change of the accounts moves none of them. Where a sale or a salary
 * goes is worked out from the accounts as they are now: with another account taking the sales from today, or the Cash account archived,
 * all the old money would jump over as well, and both balances would be wrong at once. What is known at the change stays where it was
 * (`holds`); what comes after it goes the new way.
 * Between two accounts whose balance was `typed` for now it may go: each of them holds what is its own already.
 * A payment that still waits for its approval is kept as well (2026-12-23): the client paid into the account of that day. Cash is not handed over yet.
 */
export function linesToKeep(records: MoneyRecords, before: MoneyAccount[], after: MoneyAccount[], typed: ReadonlySet<string> = new Set()): Map<string, string[]> {
  const keep = new Map<string, string[]>();
  const lines = (accounts: MoneyAccount[]) => [...autoLines(records, accounts), ...placed(paidWaiting(records.leads, accounts), accounts)];
  const then = new Map(lines(after).map((l) => [l.key, l]));
  const shows = (l: LedgerLine | undefined, accounts: MoneyAccount[]) => {
    const account = l && accounts.find((a) => a.id === l.accountId);
    return !!account && partOf(l, account) !== 0;
  };
  for (const l of lines(before)) {
    const next = then.get(l.key);
    // A line in neither of their books is older than both.
    if (next?.accountId === l.accountId || !(shows(l, before) || shows(next, after))) continue;
    if (typed.has(l.accountId!) && typed.has(next?.accountId ?? "")) continue;
    keep.set(l.accountId!, [...(keep.get(l.accountId!) ?? []), l.key]);
  }
  return keep;
}

/**
 * What to store when accounts are added or changed: `keep` for the others (`linesToKeep`), and the balance of THESE.
 *
 * A balance typed for now is stored as it was typed. It already holds the sale that came in this morning, so every line of today the app
 * knows is written down as `inside` it, and so is what a client paid today and nobody has approved yet. All of them, whichever account they
 * are in now: an entry put into the right account at noon did not move this money at noon.
 * With another day than today it is what the account held as THAT day began: every line of the day counts.
 *
 * Cash is another matter: it is approved when it is handed over, so until then it is not in the box, whichever day that is counted for.
 * A cash sale from before the day is written down as `outside`, and once it is approved a balance typed after that holds it (`inside` as well).
 */
export function accountsChange(records: MoneyRecords, accounts: MoneyAccount[], edits: AccountEdit[]): { inputs: AccountInput[]; keep: Map<string, string[]> } {
  const keep = linesToKeep(records, accounts, accountsWith(edits, accounts), new Set(edits.filter((e) => e.input.asOfNow).map((e) => e.id)));
  const waiting = saleMoney(records.leads, accounts, isAwaitingApproval);
  const known = [...records.entries.map(entryLine), ...records.transfers.map(transferLine), ...autoMoney(records, accounts), ...waiting.filter((l) => l.paidBy !== "cash")];
  const cash = waiting.filter((l) => l.paidBy === "cash"), stillWaits = new Set(cash.map((l) => l.key));
  const inputs = edits.map((e): AccountInput => {
    const { openingDate: day, asOfNow } = e.input;
    if (!asOfNow && e.existing?.openingDate === day) return e.input;
    const had = e.existing?.since, late = e.existing?.outside ?? [];
    const cameLate = known.filter((l) => l.date < day && late.includes(l.key) && !stillWaits.has(l.key));
    return {
      ...e.input,
      since: had && had < day ? had : day,
      inside: [...(asOfNow ? known.filter((l) => l.date >= day) : []), ...cameLate].map((l) => l.key),
      outside: [...new Set([...late, ...cash.filter((l) => l.date < day).map((l) => l.key)])],
    };
  });
  return { inputs, keep };
}

/**
 * Each account's balance now (or at the end of `upTo`), and its money in and out inside `window` (null = all of it).
 * Integer paise inside, so 0.1 + 0.2 stays 0.30. An earlier day is worked out backwards from now: what was typed is what is known.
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
      balance += effectOn(line, a);
      const fx = partOf(line, a);
      if (!fx) continue;
      if (opts.upTo && line.date > opts.upTo) { balance -= fx; continue; }
      const inWindow = !opts.window || (line.date >= opts.window.from && line.date <= opts.window.to);
      if (inWindow) { if (fx > 0) inflow += fx; else outflow -= fx; }
    }
    out.set(a.id, { balance: balance / 100, inflow: inflow / 100, outflow: outflow / 100 });
  }
  return out;
}

/** The first day of the books: the earliest of the accounts in use. "" before the first of them. */
export const booksStart = (accounts: MoneyAccount[]): string => accounts.filter((a) => !a.archived && a.openingDate).map(bookStart).sort()[0] ?? "";

/**
 * What each account holds, for the forms. An archived one that is older than the books in use is left out (2026-12-26): its lines are read only from the first day of
 * the books, so what it holds cannot be said.
 */
export function knownBalances(accounts: MoneyAccount[], lines: LedgerLine[], today: string): Map<string, number> {
  const from = booksStart(accounts) || today, figures = accountFigures(accounts, lines);
  return new Map(accounts.filter((a) => !a.archived || a.openingDate >= from).map((a) => [a.id, figures.get(a.id)?.balance ?? 0]));
}

/**
 * Does this line belong to the books? (2026-12-21, owner: "forget the old history; I tell what cash and bank hold today, count from
 * then".) Once accounts exist, a line is shown only from the first day of its account's book: an older sale, entry or salary is neither shown
 * nor added, and an entry with no account (from before accounts) is left out too. With no account at all, everything shows so the
 * page still works before the first setup. A transfer is in the books when it is in those of either end.
 * `accounts`: all of them. One that is not used any more leaves the total, not the list: its entries stay, as far back as the books in use go.
 */
export function isCounted(line: Movement, accounts: MoneyAccount[]): boolean {
  if (accounts.every((a) => a.archived)) return true;
  const shown = (id: string | null | undefined) => {
    const a = id ? accounts.find((x) => x.id === id) : undefined;
    return !!a && isInBook(line, a) && (!a.archived || line.date >= booksStart(accounts));
  };
  return shown(line.accountId) || (line.kind === "transfer" && shown(line.toAccountId));
}

/**
 * What an account will hold once a form is saved: its balance now, with what the edited line had done to it taken back,
 * plus what the new one does. The add sheet shows it while the amount is typed, so an extra zero or the wrong account is
 * seen before it is saved. `then`: the account as the form will leave it, when it also says what the typed balance held (`inside`).
 */
export function balanceAfter(account: MoneyAccount, balance: number, next: Movement, previous?: Movement, then = account): number {
  return (paise(balance) - (previous ? effectOn(previous, account) : 0) + effectOn(next, then)) / 100;
}

export interface BalancePoint {
  date: string;
  /** What the accounts held together at the end of that day (for the first point: before anything moved that day). */
  balance: number;
}

/**
 * The most steps the balance line takes. A screen cannot show more, and without a limit one opening date saved with a mistyped
 * year ("0202") would be a line of 660,000 days, and the page would hang for everybody.
 */
const MOST_STEPS = 800;

/**
 * The balance day by day inside `window` (null = since the books opened), for the line under the total.
 *
 * It starts on the day EVERY given account had its book. Before that an account's balance is simply not known, and
 * starting earlier would draw a jump on that day that no money made. The first point is the balance before that day's
 * movements, so books opened today already draw a line; the last is today, or the period's last day if that is earlier.
 * Empty when the window is entirely before the books opened. After some two years it takes every second day, then every third …
 * (`MOST_STEPS`): each point is still exactly what was held at the end of its day, and the last day is always there.
 */
export function balanceSeries(accounts: MoneyAccount[], ledger: LedgerLine[], window: { from: string; to: string } | null, today: string): BalancePoint[] {
  const opened = accounts.map(bookStart).sort().pop();
  if (!opened) return [];
  const start = window && window.from > opened ? window.from : opened;
  const end = window && window.to < today ? window.to : today;
  if (start > end) return [];

  // From what is held now, back to the morning of the first day.
  let balance = accounts.reduce((sum, a) => sum + paise(a.openingBalance), 0);
  const byDay = new Map<string, number>();
  for (const line of ledger) {
    balance += accounts.reduce((sum, a) => sum + effectOn(line, a), 0);
    const fx = accounts.reduce((sum, a) => sum + partOf(line, a), 0);
    if (!fx || line.date < start) continue;
    balance -= fx;
    if (line.date <= end) byDay.set(line.date, (byDay.get(line.date) ?? 0) + fx);
  }

  const points: BalancePoint[] = [{ date: start, balance: balance / 100 }];
  const moves = [...byDay].sort(([a], [b]) => (a < b ? -1 : 1));
  const first = new Date(`${start}T00:00:00`);
  const days = differenceInCalendarDays(new Date(`${end}T00:00:00`), first);
  const step = Math.max(1, Math.ceil(days / MOST_STEPS));
  for (let i = 0, done = 0; i <= Math.ceil(days / step); i++) {
    const date = format(addDays(first, Math.min(days, i * step)), "yyyy-MM-dd");
    for (; done < moves.length && moves[done][0] <= date; done++) balance += moves[done][1];
    points.push({ date, balance: balance / 100 });
  }
  return points;
}

/**
 * How a line reads: +1 money in, −1 money out, 0 neither. A transfer is neither for the company as a whole, but looking at
 * ONE account it came in or went out. Money given to a person or got back from one really left, or came.
 */
export function signOf(line: LedgerLine, accountId?: string): 1 | -1 | 0 {
  if (line.kind === "income") return 1;
  if (line.kind === "expense") return -1;
  if (!accountId) { const loan = loanOf(line); return !loan ? 0 : loan.way === "got" ? 1 : -1; }
  return line.toAccountId === accountId ? 1 : line.accountId === accountId ? -1 : 0;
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
  if (Number.isNaN(d.getTime())) return date || "No date";
  return format(d, d.getFullYear() === t.getFullYear() ? "EEE, d MMM" : "EEE, d MMM yyyy");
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
