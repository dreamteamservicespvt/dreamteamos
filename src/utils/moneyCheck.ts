import { addDays, format } from "date-fns";
import type { BankLine, BankStatement } from "./bankStatement.js";
import { accountFigures, effectOn, isInside, partOf, type BalanceCheck, type LedgerLine, type MoneyAccount, type Movement } from "./moneyAccounts.js";

/**
 * ── Does the app hold what the bank holds? (2026-12-22) ──
 *
 * The owner asked for it once a month, "so a missed entry is found". Two ways in:
 *   - type what the bank app (or the cash box) shows for a day: `whyApart` says where a difference most likely comes from;
 *   - open the bank's statement: `matchStatement` sets every line of it against the book, and says what the bank has and the app
 *     does not (to add), and what the app has and the bank does not (to correct).
 * Only what was typed or read is stored, as a check on the account (`MoneyAccount.checks`). Whether the app agrees is worked out from the ledger each
 * time, so an entry corrected later settles it by itself.
 *
 * Pure: no React, no Firestore. Differences are bank minus app: above zero, the bank holds more than the app says.
 */

const paise = (n: number) => Math.round(n * 100);
const dayNo = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000;

/** The last day of the month before `today`: what a monthly check is for. */
export const lastMonthEnd = (today: string): string => format(addDays(new Date(`${today.slice(0, 7)}-01T00:00:00`), -1), "yyyy-MM-dd");

/** What the app says an account held at the end of a day; null for a day before its books were opened. */
export function heldOn(account: MoneyAccount, ledger: LedgerLine[], day: string): number | null {
  if (!account.openingDate || day < account.openingDate) return null;
  return accountFigures([account], ledger, { upTo: day }).get(account.id)!.balance;
}

/** An account's newest check and how far apart the two are now (0 = they agree). Null: not checked since its books were opened. */
export function checkState(account: MoneyAccount, ledger: LedgerLine[]): { check: BalanceCheck; off: number } | null {
  const check = account.checks?.find((c) => c.date >= account.openingDate);
  const held = check ? heldOn(account, ledger, check.date) : null;
  if (!check || held === null) return null;
  // Made on its own day it says how things stood at that moment: what was entered later that day is not a difference.
  const thatDay = format(new Date(check.at), "yyyy-MM-dd") <= check.date;
  if (thatDay && check.app !== undefined && paise(check.app) === paise(check.balance)) return { check, off: 0 };
  return { check, off: (paise(check.balance) - paise(held)) / 100 };
}

/**
 * The accounts whose last month nobody has checked yet. A personal account is left alone: the team cannot look into that bank. A check
 * of any later day counts too, because it covers the month.
 */
export function checksDue(accounts: MoneyAccount[], today: string): { day: string; accounts: MoneyAccount[] } {
  const day = lastMonthEnd(today);
  return {
    day,
    accounts: accounts.filter((a) => !a.archived && a.kind !== "personal" && !!a.openingDate && a.openingDate <= day && !a.checks?.some((c) => c.date >= day)),
  };
}

// ── Only a number was typed: where does the difference come from? ──────────────────────────────────────────────────

export interface Reason {
  /**
   * `start` the starting balance already held that day's movements · `awaiting` a sale's payment waits for approval · `transfer` another account is apart
   * by the same amount the other way · `twice` one payment is in the app two times · `side` money in was entered as money out, or the other way ·
   * `elsewhere` it is in another account · `later` it is dated a little after the day · `only` one entry is for exactly this amount.
   */
  kind: "start" | "awaiting" | "transfer" | "twice" | "side" | "elsewhere" | "later" | "only";
  /** The movement to look at. */
  line?: LedgerLine;
  /** `start`: what the starting balance should be, in rupees. */
  opening?: number;
  /** `transfer`: the other account. */
  other?: MoneyAccount;
}

const words = (l: Pick<LedgerLine, "description" | "party">) => `${l.description} ${l.party ?? ""}`.toLowerCase().trim();

/** The line's effect if it had gone through `account`, in paise. */
const effectIfHere = (l: LedgerLine, account: MoneyAccount): number[] => {
  const here = (over: Partial<Movement>) => effectOn({ ...l, ...over }, account);
  // A transfer has two ends, and either of them may be the wrong one.
  return l.kind === "transfer" ? [here({ accountId: account.id, toAccountId: undefined }), here({ accountId: null, toAccountId: account.id })] : [here({ accountId: account.id })];
};
const touches = (l: LedgerLine, account: MoneyAccount) => l.accountId === account.id || l.toAccountId === account.id;
/** What the typed balance held already of its own day (`MoneyAccount.inside`), with what each line did to the bank that day. */
const insideOf = (account: MoneyAccount, lines: LedgerLine[]) => lines.filter((l) => l.date === account.openingDate && isInside(l, account)).map((line) => ({ line, fx: partOf(line, account) })).filter((l) => l.fx !== 0);

/**
 * The most likely reasons for a difference, the surest first, at most three. Each one, put right, makes the two agree to the
 * paisa: nothing here is "about" the amount.
 */
export function whyApart({ account, accounts, ledger, awaiting, check }: {
  account: MoneyAccount;
  accounts: MoneyAccount[];
  ledger: LedgerLine[];
  /** Payments of sales that wait for approval, so the ledger does not have them yet (`saleLines` with `isAwaitingApproval`). */
  awaiting: LedgerLine[];
  check: Pick<BalanceCheck, "date" | "balance">;
}): Reason[] {
  const held = heldOn(account, ledger, check.date);
  const off = held === null ? 0 : paise(check.balance) - paise(held);
  if (!off) return [];
  const day = dayNo(check.date);
  // Newest first, and what somebody typed before what came by itself.
  const mine = ledger.map((line) => ({ line, fx: effectOn(line, account), day: dayNo(line.date) })).filter((l) => l.fx !== 0);
  const until = mine.filter((l) => l.day <= day).sort((a, b) => Number(a.line.auto) - Number(b.line.auto) || b.day - a.day);
  const found: Reason[] = [];
  const add = (reason: Reason | null | undefined | false) => {
    if (reason && !found.some((r) => r.line && r.line.key === reason.line?.key)) found.push(reason);
  };

  // What was entered for that day after the balance was typed. "Start from" is always what the account held as the day began, with every
  // movement of the day counted on top of it.
  const firstDay = until.filter((l) => l.line.date === account.openingDate).reduce((sum, l) => sum + l.fx, 0);
  const inside = insideOf(account, [...ledger, ...awaiting]).reduce((sum, l) => sum + l.fx, 0);
  add(firstDay === -off && { kind: "start", opening: (paise(account.openingBalance) + off - inside) / 100 });

  const waiting = awaiting.find((l) => l.date <= check.date && effectOn(l, account) === off);
  add(waiting && { kind: "awaiting", line: waiting });

  const other = accounts.find((a) => {
    const state = a.id !== account.id && !a.archived ? checkState(a, ledger) : null;
    return state && paise(state.off) === -off && Math.abs(dayNo(state.check.date) - day) <= 7;
  });
  add(other && { kind: "transfer", other });

  const same = until.filter((l) => l.fx === -off);
  const twice = same.find((a) => !a.line.auto && same.some((b) => b !== a && Math.abs(a.day - b.day) <= 3
    && (b.line.auto || a.line.category === b.line.category || words(a.line) === words(b.line))));
  add(twice && { kind: "twice", line: twice.line });

  const side = until.find((l) => !l.line.auto && l.fx * 2 === -off);
  add(side && { kind: "side", line: side.line });

  const elsewhere = ledger.filter((l) => !touches(l, account) && l.date <= check.date && day - dayNo(l.date) <= 45 && effectIfHere(l, account).includes(off))
    .sort((a, b) => Number(a.auto) - Number(b.auto) || (a.date < b.date ? 1 : -1))[0];
  add(elsewhere && { kind: "elsewhere", line: elsewhere });

  const later = mine.find((l) => l.day > day && l.day - day <= 3 && l.fx === off);
  add(later && { kind: "later", line: later.line });

  add(same[0] && { kind: "only", line: same[0].line });
  return found.slice(0, 3);
}

// ── The statement was opened: line against line ────────────────────────────────────────────────────────────────────

export interface MissingLine {
  bank: BankLine;
  /** The same money, in the app, in another account: it is moved there, not added again. */
  elsewhere?: LedgerLine;
  /** A sale's payment that waits for approval: it comes in by itself, so adding it would count it twice. */
  awaiting?: LedgerLine;
}

export interface StatementResult {
  /** The days that were compared. */
  from: string;
  to: string;
  /** What the bank holds at the end of `to` minus what the app says; null when the statement prints no balance. */
  off: number | null;
  /** Lines of the statement the app has too. */
  found: number;
  /** In the bank, not in the app; the newest first, as everywhere on the page. */
  missing: MissingLine[];
  /** In the app, not in the bank. */
  extra: LedgerLine[];
  /** In both, but the app dates them after `to`: they are why the balances of that day differ. */
  late: LedgerLine[];
  /** The bank began the day the books were opened with this much, and the app did not. */
  opening?: number;
  /** What was apart already before the first day that was compared. */
  before: number;
}

/** `held`: the typed balance held this line of the bank already, and the app has it too. */
interface Side<T> { of: T; fx: number; day: number; done: boolean; held?: boolean }

/** Words of a movement that the bank's own words hold too: tells two payments of the same amount apart. */
function alike(line: LedgerLine, bank: BankLine): number {
  const text = bank.text.toLowerCase();
  return new Set(words(line).split(/[^a-z\d]+/).filter((w) => w.length > 2 && text.includes(w))).size;
}

/** The only two or three of `parts` that add up to `whole`; null when none do, or when more than one choice does. */
function onlySum<T>(whole: number, parts: Side<T>[]): Side<T>[] | null {
  const near = parts.slice(0, 14);
  const sums: Side<T>[][] = [];
  near.forEach((a, i) => near.slice(i + 1).forEach((b, j) => {
    if (a.fx + b.fx === whole) sums.push([a, b]);
    for (const c of near.slice(i + j + 2)) if (a.fx + b.fx + c.fx === whole) sums.push([a, b, c]);
  }));
  return sums.length === 1 ? sums[0] : null;
}

export function matchStatement({ account, ledger, awaiting, statement, today }: {
  account: MoneyAccount;
  ledger: LedgerLine[];
  awaiting: LedgerLine[];
  statement: BankStatement;
  today: string;
}): StatementResult {
  const opened = account.openingDate;
  // "1 Dec to 31 Dec", taken on the 15th: the bank says nothing about the days after its last line.
  const to = statement.to <= today ? statement.to : statement.lines[statement.lines.length - 1].date;
  const from = statement.from > opened ? statement.from : opened;

  const bank: Side<BankLine>[] = statement.lines.filter((l) => l.date >= opened).map((of) => ({ of, fx: paise(of.amount), day: dayNo(of.date), done: false }));
  // What the typed balance held already is a line of the statement as well, though it does not move that balance.
  const inside: Side<LedgerLine>[] = insideOf(account, [...ledger, ...awaiting]).map(({ line, fx }) => ({ of: line, fx, day: dayNo(line.date), done: false }));
  const app: Side<LedgerLine>[] = [...ledger.map((of) => ({ of, fx: effectOn(of, account), day: dayNo(of.date), done: false })).filter((l) => l.fx !== 0), ...inside];
  const late: LedgerLine[] = [];
  const pair = (banks: Side<BankLine>[], lines: Side<LedgerLine>[]) => {
    for (const side of [...banks, ...lines]) side.done = true;
    if (lines.every((l) => inside.includes(l))) for (const b of banks) b.held = true;
    for (const l of lines) if (l.of.date > to) late.push(l.of);
  };

  // One line, one entry: the same amount the same way, the nearest day first. A payment can reach the bank some days after it was typed.
  const byAmount = new Map<number, Side<LedgerLine>[]>();
  for (const l of app) byAmount.set(l.fx, [...(byAmount.get(l.fx) ?? []), l]);
  const pairs = bank.flatMap((b) => (byAmount.get(b.fx) ?? []).map((a) => ({ b, a, days: Math.abs(a.day - b.day), alike: alike(a.of, b.of) })))
    .filter((p) => p.days <= 10).sort((x, y) => x.days - y.days || y.alike - x.alike);
  const open = (p: (typeof pairs)[number]) => !p.a.done && !p.b.done;
  for (const p of pairs) if (p.days <= 4 && open(p)) pair([p.b], [p.a]);
  // Further apart only when nothing else could be meant.
  const rest = pairs.filter(open);
  for (const p of rest) if (open(p) && !rest.some((q) => q !== p && open(q) && (q.a === p.a || q.b === p.b))) pair([p.b], [p.a]);

  // One payment for two entries, or two for one.
  const near = <T,>(one: { fx: number; day: number }, all: Side<T>[]) => all.filter((x) => !x.done && Math.sign(x.fx) === Math.sign(one.fx) && Math.abs(x.day - one.day) <= 2);
  for (const b of bank) { const parts = b.done ? null : onlySum(b.fx, near(b, app)); if (parts) pair([b], parts); }
  for (const a of app) { const parts = a.done ? null : onlySum(a.fx, near(a, bank)); if (parts) pair(parts, [a]); }

  let missing = bank.filter((b) => !b.done);
  const extra = app.filter((a) => !a.done && a.of.date >= from && a.of.date <= to && !awaiting.includes(a.of));
  const sum = (sides: { fx: number }[]) => sides.reduce((total, s) => total + s.fx, 0);

  // The day the books were opened: did the balance typed in that day hold its movements already? The statement knows, when it covers the day.
  const covers = statement.closing !== undefined && statement.gaps === 0 && statement.from <= opened && opened <= to;
  const typed = paise(account.openingBalance) - sum(inside.filter((l) => l.done));
  let opening: number | undefined;
  if (covers) {
    const began = paise(statement.closing!) - sum(bank);
    if (began !== typed) {
      let running = began, already = -1;
      bank.some((b, i) => {
        if (b.of.date !== opened) return true;
        if (b.done) return !b.held; // entered after the balance was typed, so it is counted twice: then the starting balance is wrong
        running += b.fx;
        if (running === typed) already = i;
        return already >= 0;
      });
      if (already >= 0) missing = missing.filter((b) => bank.indexOf(b) > already);
      else opening = began;
    }
  }

  const held = heldOn(account, ledger, to);
  const off = statement.closing === undefined || held === null ? null : paise(statement.closing) - paise(held);
  const explained = sum(missing) - sum(extra.filter((a) => !inside.includes(a))) + late.reduce((total, l) => total + effectOn(l, account), 0) + (opening === undefined ? 0 : opening - typed);

  const taken = new Set<string>();
  const claim = (b: Side<BankLine>, lines: LedgerLine[], fits: (l: LedgerLine) => boolean): LedgerLine | undefined => {
    const line = lines.filter((l) => !taken.has(l.key) && Math.abs(dayNo(l.date) - b.day) <= 4 && fits(l)).sort((x, y) => alike(y, b.of) - alike(x, b.of) || Math.abs(dayNo(x.date) - b.day) - Math.abs(dayNo(y.date) - b.day))[0];
    if (line) taken.add(line.key);
    return line;
  };
  return {
    from, to,
    off: off === null ? null : off / 100,
    found: bank.filter((b) => b.done).length,
    missing: missing.map((b) => {
      const waits = claim(b, awaiting, (l) => effectOn(l, account) === b.fx);
      const elsewhere = waits ? undefined : claim(b, ledger, (l) => !touches(l, account) && effectIfHere(l, account).includes(b.fx));
      return { bank: b.of, ...(waits ? { awaiting: waits } : {}), ...(elsewhere ? { elsewhere } : {}) };
    }).reverse(),
    extra: extra.map((a) => a.of),
    late,
    ...(opening === undefined ? {} : { opening: opening / 100 }),
    before: off === null ? 0 : (off - explained) / 100,
  };
}
