import { nameKey } from "./moneyBook.js";
import type { Transfer, TransferInput } from "./moneyAccounts.js";

/**
 * ── Given and owed (2026-12-25) ──
 *
 * Money lent to somebody, or borrowed, is neither an expense nor an income: it comes back. Written as an expense it makes the month look worse than it
 * was, and then nobody remembers who still has it. So it is a transfer whose other end is a person ("with:Ravi") in place of an account: the account it
 * left holds less, income and expense stay what they are, and what stands open with each person is worked out from these transfers alone.
 *
 * The other end can also be `OUTSIDE`: money given before the book was begun, or not out of one of its accounts. It counts for the person and for
 * nothing else (`isCounted` finds no account of the book in it).
 *
 * Pure. The server reads it too (`utils/moneyAccounts`): relative imports end in `.js`.
 */

const WITH = "with:";
/** The database takes 40 letters for an end of a transfer. */
export const LONGEST_NAME = 40 - WITH.length;
export const OUTSIDE = "outside";

const tidy = (name: string): string => name.replace(/\s+/g, " ").trim();
export const withPerson = (name: string): string => WITH + tidy(name);
/** The person this end of a transfer is; "" when it is an account. */
export const personOf = (id: string | null | undefined): string => (id?.startsWith(WITH) ? id.slice(WITH.length).trim() : "");

/** What it is called where the name of an account is asked for; "" = it is an account. */
export const endName = (id: string | null | undefined): string => personOf(id) || (id === OUTSIDE ? "No account" : "");

export type LoanWay = "gave" | "got";
/** Where the category of an entry stands. */
export const LOAN_NAME: Record<LoanWay, string> = { gave: "Money given", got: "Money got" };
/** `accountId`: null when it went through none of the accounts. */
export interface Loan { name: string; key: string; way: LoanWay; accountId: string | null }

/** What a movement is between us and a person; null when it is none. */
export function loanOf(m: { accountId?: string | null; toAccountId?: string | null }): Loan | null {
  const to = personOf(m.toAccountId), from = personOf(m.accountId), name = to || from;
  if (!name) return null;
  const through = to ? m.accountId : m.toAccountId;
  return { name, key: nameKey(name), way: to ? "gave" : "got", accountId: !through || through === OUTSIDE ? null : through };
}
export const loanOfTransfer = (t: Pick<Transfer, "fromId" | "toId">): Loan | null => loanOf({ accountId: t.fromId, toAccountId: t.toId });

export interface LoanInput { way: LoanWay; name: string; amount: number; date: string; accountId: string | null; note?: string }

/** Why it cannot be saved, for what a transfer does not check by itself. */
export function whyNoLoan(input: Pick<LoanInput, "name">): string | null {
  if (!nameKey(input.name)) return "Type the person's name.";
  if (tidy(input.name).length > LONGEST_NAME) return `Keep the name under ${LONGEST_NAME} letters.`;
  return null;
}
export function loanTransfer({ way, name, amount, date, accountId, note }: LoanInput): TransferInput {
  const person = withPerson(name), account = accountId ?? OUTSIDE;
  return { date, amount, note, fromId: way === "gave" ? account : person, toId: way === "gave" ? person : account };
}

export interface LoanLine extends Loan { t: Transfer }
export interface Standing {
  key: string;
  /** As it was written the last time. */
  name: string;
  /** Above zero they owe us, below it we owe them. */
  net: number;
  gave: number;
  got: number;
  /** The day this debt began: the first entry after everything was even. */
  since: string;
  /** The day something last happened. */
  last: string;
  /** The newest first. */
  lines: LoanLine[];
}

const paise = (n: number): number => Math.round(n * 100);
const newer = (a: Transfer, b: Transfer): number => (a.date === b.date ? b.createdAtSec - a.createdAtSec : a.date < b.date ? 1 : -1);

/** Everybody money was given to or got from: who has the most open first, those who are even at the end. */
export function standingsOf(transfers: Transfer[]): Standing[] {
  const map = new Map<string, LoanLine[]>();
  for (const t of transfers) {
    const loan = loanOfTransfer(t);
    if (loan?.key) map.set(loan.key, [...(map.get(loan.key) ?? []), { ...loan, t }]);
  }
  return [...map].map(([key, own]) => {
    const lines = own.sort((a, b) => newer(a.t, b.t));
    let gave = 0, got = 0, net = 0, since = "";
    for (const l of [...lines].reverse()) {
      const sum = paise(l.t.amount), was = net;
      if (l.way === "gave") { gave += sum; net += sum; } else { got += sum; net -= sum; }
      // Even before, or the debt turned round: from here on it is another one.
      if (was === 0 || Math.sign(was) !== Math.sign(net)) since = l.t.date;
    }
    return { key, name: lines[0].name, net: net / 100, gave: gave / 100, got: got / 100, since, last: lines[0].t.date, lines };
  }).sort((a, b) => Math.abs(b.net) - Math.abs(a.net) || (a.last < b.last ? 1 : a.last > b.last ? -1 : a.name.localeCompare(b.name)));
}

/** All that comes back to us, and all we have to give back. */
export function lentTotals(all: Standing[]): { owed: number; owe: number } {
  const sum = (some: Standing[]) => Math.abs(some.reduce((n, s) => n + paise(s.net), 0)) / 100;
  return { owed: sum(all.filter((s) => s.net > 0)), owe: sum(all.filter((s) => s.net < 0)) };
}

/** How it stands with somebody, in words; `figure` is the sum as the screen writes it. */
export function standingWords(name: string, net: number, figure: string): string {
  return net > 0 ? `${name} owes you ${figure}` : net < 0 ? `you owe ${name} ${figure}` : `you and ${name} are even`;
}

/** What one entry does to `net`. */
export const loanEffect = (way: LoanWay, amount: number): number => (way === "gave" ? amount : -amount);
export const addUp = (...sums: number[]): number => sums.reduce((n, s) => n + paise(s), 0) / 100;

/** A friendly word to somebody who still has our money. The person sends it; the app never does. */
export const lentReminder = (name: string, figure: string, since: string): string =>
  `Hi ${name}, a small reminder: ${figure} is still open between us, since ${since}. Please send it when you can. Thank you!`;
