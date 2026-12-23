import { addDays, format, startOfISOWeek } from "date-fns";
import { categoryBreakdown, inCalendar } from "./moneyBook";
import { accountFigures, asEntries, booksStart, ledgerTotals, totalBalance, touchesAccount, type LedgerLine, type MoneyAccount } from "./moneyAccounts";
import { accountNamed } from "./nidhiDrafts";
import { NIDHI_PERIODS, type NidhiPeriod } from "./nidhi";
import { defaultPeriodFilter, periodBounds, shiftMonth } from "./periodFilter";
import { teluguNumberWords } from "./spokenNumbers";
import { amountDigits } from "./tenglish";

/**
 * ── What Nidhi answers about the money (2026-12-23) ──
 *
 * She asks, the book answers: the same ledger and the same sums as the page, so what she says is what the page shows. Every answer comes in two
 * parts: `card`, which the person sees (with names and full lines), and `tell`, the few words and figures she gets to speak with. Names of
 * clients, payees and staff are in the card only; they never leave the phone.
 *
 * Pure: no React, no Firestore.
 */

export interface LookBook {
  today: string;
  /** Accounts in use. */
  accounts: MoneyAccount[];
  /** Every counted movement. */
  ledger: LedgerLine[];
  /** Is this the person's name for it, too: the account's name, for a search. */
  nameOf: (accountId: string | null | undefined) => string;
  /** What they asked to be reminded of, the nearest first. */
  reminders?: Note[];
}
export interface Note { what: string; date: string }

export interface FiguresCard {
  type: "figures";
  title: string;
  about: "balance" | "spent" | "received" | "overview";
  /** The big number. */
  value: number;
  spent?: number;
  received?: number;
  /** The biggest categories of what is asked. */
  rows: { category: string; total: number; pct: number }[];
  accounts?: { id: string; balance: number }[];
  /** The same number of days before: more or less, in percent. */
  before?: { label: string; value: number; pct: number };
}
/** `lines`: the newest few; `keys`: all of them, for the list on the page. */
export interface LinesCard { type: "lines"; title: string; lines: LedgerLine[]; keys: string[]; spent: number; received: number }
export interface NotesCard { type: "notes"; title: string; notes: Note[] }
export type AnswerCard = FiguresCard | LinesCard | NotesCard;
export interface Answer { card: AnswerCard | null; tell: Record<string, unknown> }

// ── Periods ───────────────────────────────────────────────────────────────────────────────────────────────────────

const day = (d: Date): string => format(d, "yyyy-MM-dd");
const at = (d: string): Date => new Date(`${d}T00:00:00`);
const plus = (d: string, n: number): string => day(addDays(at(d), n));
const shortDay = (d: string, today: string): string => format(at(d), d.slice(0, 4) === today.slice(0, 4) ? "d MMM" : "d MMM yyyy");

export interface Span { from: string; to: string; label: string }

/** A period she names, as days; null = all of the book. The month is the page's own, 10th to 9th. */
export function spanOf(period: unknown, today: string, from?: unknown, to?: unknown): Span | null {
  const p: NidhiPeriod = NIDHI_PERIODS.find((x) => x === period) ?? (inCalendar(from) ? "dates" : "this_month");
  /** Its name says which one it is: "This month (10 Dec – 9 Jan)", without a year. */
  const plainDay = (d: string) => format(at(d), "d MMM");
  const named = (a: string, b: string, name: string): Span => ({ from: a, to: b, label: `${name} (${a === b ? plainDay(a) : `${plainDay(a)} – ${plainDay(b)}`})` });
  const month = { ...defaultPeriodFilter("cycle"), month: cycleMonth(today) };
  switch (p) {
    case "today": return { from: today, to: today, label: "Today" };
    case "yesterday": { const y = plus(today, -1); return { from: y, to: y, label: "Yesterday" }; }
    case "this_week": return named(day(startOfISOWeek(at(today))), today, "This week");
    case "last_week": { const mon = plus(day(startOfISOWeek(at(today))), -7); return named(mon, plus(mon, 6), "Last week"); }
    case "last_month": { const b = periodBounds(shiftMonth(month, -1))!; return named(b.from, b.to, "Last month"); }
    case "last_7_days": return named(plus(today, -6), today, "Last 7 days");
    case "last_30_days": return named(plus(today, -29), today, "Last 30 days");
    case "all_time": return null;
    case "dates": {
      if (!inCalendar(from) && !inCalendar(to)) return spanOf("this_month", today);
      const a = inCalendar(from) ? from : (to as string), b = inCalendar(to) ? to : today;
      const [x, y] = a <= b ? [a, b] : [b, a];
      return { from: x, to: y, label: x === y ? shortDay(x, today) : `${shortDay(x, today)} – ${shortDay(y, today)}` };
    }
    default: { const b = periodBounds(month)!; return named(b.from, b.to, "This month"); }
  }
}
/** The month the 10th → 9th period of a day starts in. */
function cycleMonth(d: string): string {
  const x = at(d);
  if (x.getDate() < 10) x.setDate(0);
  return format(x, "yyyy-MM");
}

// ── Figures to say ────────────────────────────────────────────────────────────────────────────────────────────────

/** An amount with the Telugu words for it: she reads the words, so a figure is never misread. A long one is said in round numbers, as people do. */
export function sayMoney(n: number): string {
  const whole = Math.abs(n), step = whole < 10_000 ? 1 : whole < 100_000 ? 100 : whole < 10_000_000 ? 1000 : 100_000;
  const round = Math.round(whole / step) * step;
  return `${n < 0 ? "−" : ""}₹${amountDigits(whole)} (${n < 0 ? "మైనస్ " : ""}${Math.abs(round - whole) >= 1 ? "దాదాపు " : ""}${teluguNumberWords(round)})`;
}

const rupee = (n: number): number => Math.round(n * 100) / 100;

function remindersOf(book: LookBook): Answer {
  const notes = (book.reminders ?? []).slice(0, 12);
  if (notes.length === 0) return { card: null, tell: { reminders: "none", note: "Offer to note one." } };
  return {
    card: { type: "notes", title: "Reminders", notes },
    tell: { reminders: notes.map((n) => `${n.what}: ${format(at(n.date), "d MMMM")}`), note: "They see the list. One is taken away under the three dots at the top of this screen." },
  };
}

/** "All accounts", "total": no account in particular. */
const EVERY = /^\s*(all|any|every|each|total|overall|everything|anni|motham|none|null)?(\s+(the\s+)?accounts?)?\s*$/i;

/** `look_up`: how much, for which days, on what. */
export function lookUp(raw: unknown, book: LookBook): Answer {
  const o = (raw ?? {}) as Record<string, unknown>;
  if (o.about === "reminders") return remindersOf(book);
  const asked = (["balance", "spent", "received", "overview"] as const).find((a) => a === o.about) ?? "overview";
  if (book.accounts.length === 0) return { card: null, tell: { error: "There are no accounts yet. Ask them to type the balances first, on the page." } };
  const called = typeof o.account === "string" && !EVERY.test(o.account) ? o.account.trim() : "", account = accountNamed(called, book.accounts);
  // The whole book's figure said as the one of that account would be believed.
  if (called && !account) return { card: null, tell: { error: `No account in use is called “${called.slice(0, 40)}”. There are: ${book.accounts.map((a) => a.name).join(", ")}. Ask which one they mean.` } };

  if (asked === "balance") {
    const figures = accountFigures(book.accounts, book.ledger), shown = account ? [account] : book.accounts;
    const total = account ? figures.get(account.id)?.balance ?? 0 : totalBalance(book.accounts, figures);
    return {
      card: { type: "figures", about: asked, title: account ? account.name : "Total money", value: total, rows: [], accounts: account ? undefined : shown.map((a) => ({ id: a.id, balance: figures.get(a.id)?.balance ?? 0 })) },
      tell: { [account ? account.name : "total"]: sayMoney(total), ...(account ? {} : { accounts: Object.fromEntries(shown.map((a) => [a.name, sayMoney(figures.get(a.id)?.balance ?? 0)])) }) },
    };
  }

  const span = spanOf(o.period, book.today, o.from, o.to), start = booksStart(book.accounts);
  const known = new Set(book.ledger.map((l) => l.category));
  const wanted = typeof o.category === "string" ? [...known].find((c) => c.toLowerCase() === (o.category as string).trim().toLowerCase()) ?? o.category.trim() : "";
  const within = (s: { from: string; to: string } | null) => book.ledger.filter((l) => l.kind !== "transfer" && (!s || (l.date >= s.from && l.date <= s.to))
    && (!account || touchesAccount(l, account.id)) && (!wanted || l.category === wanted));
  // Of one category nothing is "left over": it is money that goes, or money that comes.
  const kinds = new Set(book.ledger.filter((l) => l.category === wanted && l.kind !== "transfer").map((l) => l.kind));
  const about = wanted && asked === "overview" && kinds.size < 2 ? (kinds.has("income") ? "received" : "spent") : asked;
  const lines = within(span), t = ledgerTotals(lines);
  const side = about === "received" ? "income" as const : "expense" as const;
  const value = about === "received" ? t.income : about === "spent" ? t.expense : t.net;
  const shares = categoryBreakdown(asEntries(lines), side).slice(0, 5).map(({ category, total, pct }) => ({ category, total, pct }));
  const of = [wanted, account?.name].filter(Boolean).join(", ");
  const label = span?.label ?? (start ? `Since ${shortDay(start, book.today)}` : "All time");

  // Compared with as many days before it, and only when the book was open on all of them: half a month is less than a whole one without anybody saving.
  let before: FiguresCard["before"];
  if (span && about !== "overview") {
    const until = span.to < book.today ? span.to : book.today;
    const length = Math.round((at(until).getTime() - at(span.from).getTime()) / 86_400_000) + 1;
    const then = o.period === "this_month" || o.period === undefined
      ? (() => { const f = spanOf("last_month", book.today)!.from; return { from: f, to: plus(f, length - 1) }; })()
      : { from: plus(span.from, -length), to: plus(span.from, -1) };
    if (length > 0 && start && then.from >= start) {
      const was = ledgerTotals(within(then))[side];
      if (was > 0) before = { label: `${shortDay(then.from, book.today)}${then.to === then.from ? "" : ` – ${shortDay(then.to, book.today)}`}`, value: was, pct: Math.round(((value - was) / was) * 100) };
    }
  }

  const tell: Record<string, unknown> = {
    period: label, ...(of ? { only: of } : {}),
    ...(about !== "received" ? { spent: sayMoney(t.expense), number_of_expenses: t.expenseCount } : {}),
    ...(about !== "spent" ? { received: sayMoney(t.income) } : {}),
    ...(about === "overview" ? { left_over: sayMoney(t.net) } : {}),
    ...(!wanted && shares.length > 0 ? { biggest: shares.map((s) => `${s.category}: ${sayMoney(s.total)}, ${Math.round(s.pct)}%`) } : {}),
    ...(before ? { same_days_before: sayMoney(before.value), change: `${Math.abs(before.pct)}% ${before.pct > 0 ? "more" : before.pct < 0 ? "less" : "(the same)"}` } : {}),
  };
  if (lines.length === 0) tell.nothing = "There is nothing in the book for this.";
  if (start && (!span || span.from < start)) tell.note = `The book was opened on ${format(at(start), "d MMMM")}; nothing before that day is in it.`;
  return {
    card: { type: "figures", about, title: of ? `${of} · ${label}` : label, value: rupee(value), ...(about === "overview" ? { spent: t.expense, received: t.income } : {}), rows: wanted ? [] : shares, before },
    tell,
  };
}

/** Lines in one card; the page has the rest. */
export const MOST_LINES = 6;

/** `find_entries`: the lines themselves, for the eyes only. */
export function findEntries(raw: unknown, book: LookBook): Answer {
  const o = (raw ?? {}) as Record<string, unknown>;
  const kind = (["expense", "income", "transfer"] as const).find((k) => k === o.type);
  const span = o.period === undefined && !o.from && !o.to ? null : spanOf(o.period, book.today, o.from, o.to);
  const category = typeof o.category === "string" ? o.category.trim().toLowerCase() : "", amount = Number(o.amount);
  const words = typeof o.words === "string" ? o.words.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1) : [];
  const hay = (l: LedgerLine) => `${l.description} ${l.category} ${l.party ?? ""} ${book.nameOf(l.accountId)} ${l.toAccountId ? book.nameOf(l.toAccountId) : ""}`.toLowerCase();
  const found = book.ledger.filter((l) => (!kind || l.kind === kind) && (!span || (l.date >= span.from && l.date <= span.to))
    && (!category || l.category.toLowerCase() === category) && (!(amount > 0) || Math.abs(l.amount - amount) < 1) && words.every((w) => hay(l).includes(w)));
  const t = ledgerTotals(found);
  const title = [words.length > 0 ? `“${words.join(" ")}”` : category ? found[0]?.category ?? String(o.category) : kind ? { expense: "Money out", income: "Money in", transfer: "Transfers" }[kind] : "Entries", span?.label].filter(Boolean).join(" · ");
  if (found.length === 0) return { card: null, tell: { found: 0, note: "Nothing like that is in the book. Say so, and ask for another word or another time." } };
  const days = found.map((l) => l.date).sort();
  return {
    card: { type: "lines", title, lines: found.slice(0, MOST_LINES), keys: found.map((l) => l.key), spent: t.expense, received: t.income },
    tell: {
      found: found.length, on_screen: Math.min(found.length, MOST_LINES),
      ...(t.expenseCount > 0 ? { paid_out: sayMoney(t.expense) } : {}), ...(t.incomeCount > 0 ? { came_in: sayMoney(t.income) } : {}),
      last_on: days[days.length - 1], ...(found.length === 1 ? { category: found[0].category } : { first_on: days[0] }),
      note: "They see the list. Do not read it out; say how many and what it comes to.",
    },
  };
}
