import { addDays, format, startOfISOWeek } from "date-fns";
import { categoryBreakdown, inCalendar } from "./moneyBook";
import { accountFigures, asEntries, balanceSeries, booksStart, ledgerTotals, totalBalance, touchesAccount, type BalancePoint, type LedgerLine, type MoneyAccount } from "./moneyAccounts";
import { accountNamed } from "./nidhiDrafts";
import { lentTotals, type Standing } from "./moneyLent";
import { NIDHI_CHARTS, NIDHI_PERIODS, type NidhiChart, type NidhiPeriod } from "./nidhi";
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
  /** How it stands with everybody money was lent to or borrowed from (`moneyLent.standingsOf`). */
  standings?: Standing[];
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
  charts?: CardCharts;
}
/** What the charts on the card are drawn from: the same lines as its figures. For the eyes only, nothing of it is in `tell`. */
export interface CardCharts {
  /** The one they asked for. Without it the card opens with the one that suits the question. */
  asked?: NidhiChart;
  /** The one category this is about: its slices are what it was paid for. */
  of?: string;
  slices: Slice[];
  steps: Step[];
  /** What the accounts held at the end of each of the last days. */
  held?: BalancePoint[];
}
/** `rest`: how many small ones are in it together. */
export interface Slice { name: string; total: number; pct: number; rest?: number }
/** One day; a month of the book when it is a long time (`to`: its last day). */
export interface Step { from: string; to: string; spent: number; received: number }
/** `lines`: the newest few; `keys`: all of them, for the list on the page. */
export interface LinesCard { type: "lines"; title: string; lines: LedgerLine[]; keys: string[]; spent: number; received: number }
export interface NotesCard { type: "notes"; title: string; notes: Note[] }
export interface PeopleCard { type: "people"; title: string; people: { key: string; name: string; net: number; since: string }[]; owed: number; owe: number }
export type AnswerCard = FiguresCard | LinesCard | NotesCard | PeopleCard;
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

/** Who has our money, and whom we owe. She gets the sums; a name only when the person said it to her. */
function lentOf(book: LookBook, asked: unknown): Answer {
  const all = book.standings ?? [], open = all.filter((s) => s.net !== 0), { owed, owe } = lentTotals(all);
  const said = typeof asked === "string" ? asked.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim() : "";
  const card = (some: Standing[], title: string): PeopleCard => ({ type: "people", title, people: some.slice(0, 12).map(({ key, name, net, since }) => ({ key, name, net, since })), ...lentTotals(some) });
  if (said) {
    const words = (s: Standing) => ` ${s.name.toLowerCase()} `, fits = all.filter((s) => words(s).includes(` ${said} `));
    if (fits.length === 0) return { card: null, tell: { error: "Nothing was lent to or borrowed from that person. Say so, and offer to write it down." } };
    if (fits.length > 1) return { card: card(fits, "Given and owed"), tell: { note: "Several people have that name. They see the list: ask which one they mean." } };
    const [s] = fits;
    return {
      card: card([s], "Given and owed"),
      tell: { person: "the one they named", ...(s.net === 0 ? { standing: "nothing is open, all of it came back" } : { [s.net > 0 ? "owes_us" : "we_owe"]: sayMoney(Math.abs(s.net)), since: format(at(s.since), "d MMMM") }) },
    };
  }
  if (open.length === 0) return { card: null, tell: { lent: "nothing is open", note: "Nobody owes them anything and they owe nobody, as far as the book knows." } };
  return {
    card: card(open, "Given and owed"),
    tell: { ...(owed > 0 ? { comes_back: sayMoney(owed), from_people: open.filter((s) => s.net > 0).length } : {}), ...(owe > 0 ? { to_give_back: sayMoney(owe), to_people: open.filter((s) => s.net < 0).length } : {}), note: "The names are on the screen, you do not have them." },
  };
}

// ── Charts ────────────────────────────────────────────────────────────────────────────────────────────────────────

const inPaise = (n: number): number => Math.round(n * 100);

/** Six at most can be told apart: from the sixth on they are one, "Other", and all together are exactly the whole. */
export const MOST_SLICES = 6;
export function slicesOf(parts: { name: string; total: number }[]): Slice[] {
  const sum = (list: { total: number }[]) => list.reduce((n, p) => n + inPaise(p.total), 0), all = sum(parts);
  const slice = (name: string, paise: number): Slice => ({ name, total: paise / 100, pct: all > 0 ? (paise / all) * 100 : 0 });
  const sorted = [...parts].sort((a, b) => b.total - a.total), few = sorted.slice(0, sorted.length > MOST_SLICES ? MOST_SLICES - 1 : MOST_SLICES), rest = sorted.slice(few.length);
  return [...few.map((p) => slice(p.name, inPaise(p.total))), ...(rest.length > 0 ? [{ ...slice("Other", sum(rest)), rest: rest.length }] : [])];
}

/** What a category was paid for: "Tea and snacks" and "tea and snacks" are one. */
function thingsOf(lines: LedgerLine[]): { name: string; total: number }[] {
  const things = new Map<string, { name: string; total: number }>();
  for (const l of lines) {
    const name = l.description.trim() || l.party || l.category, key = name.toLowerCase(), thing = things.get(key) ?? { name, total: 0 };
    things.set(key, { ...thing, total: rupee(thing.total + l.amount) });
  }
  return [...things.values()];
}

/** More columns than this are too thin for a finger: from there on each one is a month of the book, 10th to 9th. */
const MOST_DAYS = 45;
/** Every day (or month) from the first to the last. A day with nothing is a zero, and is there. */
export function stepsOf(lines: LedgerLine[], from: string, to: string): Step[] {
  const months = at(to).getTime() - at(from).getTime() > MOST_DAYS * 86_400_000, steps = new Map<string, Step>();
  const keyOf = (d: string) => (months ? cycleMonth(d) : d);
  for (let a = from; a <= to;) {
    const end = months ? periodBounds({ ...defaultPeriodFilter("cycle"), month: cycleMonth(a) })!.to : a, b = end < to ? end : to;
    steps.set(keyOf(a), { from: a, to: b, spent: 0, received: 0 });
    a = plus(b, 1);
  }
  for (const l of lines) {
    const s = steps.get(keyOf(l.date));
    if (s && l.kind !== "transfer") s[l.kind === "income" ? "received" : "spent"] += inPaise(l.amount);
  }
  return [...steps.values()].map((s) => ({ ...s, spent: s.spent / 100, received: s.received / 100 }));
}

/** "All accounts", "total": no account in particular. */
const EVERY = /^\s*(all|any|every|each|total|overall|everything|anni|motham|none|null)?(\s+(the\s+)?accounts?)?\s*$/i;

/** `look_up`: how much, for which days, on what. */
export function lookUp(raw: unknown, book: LookBook): Answer {
  const o = (raw ?? {}) as Record<string, unknown>;
  if (o.about === "reminders") return remindersOf(book);
  if (o.about === "lent") return lentOf(book, o.person);
  const asked = (["balance", "spent", "received", "overview"] as const).find((a) => a === o.about) ?? "overview";
  if (book.accounts.length === 0) return { card: null, tell: { error: "There are no accounts yet. Ask them to type the balances first, on the page." } };
  const called = typeof o.account === "string" && !EVERY.test(o.account) ? o.account.trim() : "", account = accountNamed(called, book.accounts);
  // The whole book's figure said as the one of that account would be believed.
  if (called && !account) return { card: null, tell: { error: `No account in use is called “${called.slice(0, 40)}”. There are: ${book.accounts.map((a) => a.name).join(", ")}. Ask which one they mean.` } };

  const chart = NIDHI_CHARTS.find((c) => c === o.chart), drawn = chart ? { asked: chart } : {};
  if (asked === "balance") {
    const figures = accountFigures(book.accounts, book.ledger), shown = account ? [account] : book.accounts;
    const total = account ? figures.get(account.id)?.balance ?? 0 : totalBalance(book.accounts, figures);
    return {
      card: { type: "figures", about: asked, title: account ? account.name : "Total money", value: total, rows: [], accounts: account ? undefined : shown.map((a) => ({ id: a.id, balance: figures.get(a.id)?.balance ?? 0 })),
        charts: { ...drawn, slices: [], steps: [], held: balanceSeries(shown, book.ledger, { from: plus(book.today, -29), to: book.today }, book.today) } },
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
  const categories = categoryBreakdown(asEntries(lines), side), shares = categories.slice(0, 5).map(({ category, total, pct }) => ({ category, total, pct }));
  const of = [wanted, account?.name].filter(Boolean).join(", ");
  const label = span?.label ?? (start ? `Since ${shortDay(start, book.today)}` : "All time");

  // Compared with as many days before it, and only when the book was open on all of them: half a month is less than a whole one without anybody saving.
  let before: FiguresCard["before"];
  if (span && about !== "overview") {
    const until = span.to < book.today ? span.to : book.today;
    const length = Math.round((at(until).getTime() - at(span.from).getTime()) / 86_400_000) + 1;
    const then = o.period === "this_month" || o.period === undefined
      ? (() => { const m = spanOf("last_month", book.today)!, to = plus(m.from, length - 1); return { from: m.from, to: to < m.to ? to : m.to }; })()
      : { from: plus(span.from, -length), to: plus(span.from, -1) };
    if (length > 0 && start && then.from >= start) {
      const was = ledgerTotals(within(then))[side];
      if (was > 0) before = { label: `${shortDay(then.from, book.today)}${then.to === then.from ? "" : ` – ${shortDay(then.to, book.today)}`}`, value: was, pct: Math.round(((value - was) / was) * 100) };
    }
  }

  // From the first day asked for that is in the book, to today; a line outside of them still has its column.
  const days = lines.map((l) => l.date).sort(), until = span && span.to < book.today ? span.to : book.today, opened = [span?.from ?? days[0], start].filter(Boolean).sort().pop()!;
  const charts: CardCharts | undefined = lines.length === 0 ? undefined : {
    ...drawn, ...(wanted ? { of: wanted } : {}),
    slices: slicesOf(wanted ? thingsOf(lines.filter((l) => l.kind === side)) : categories.map((c) => ({ name: c.category, total: c.total }))),
    steps: stepsOf(lines, days[0] < opened || !span ? days[0] : opened, days[days.length - 1] > until ? days[days.length - 1] : until),
  };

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
    card: { type: "figures", about, title: of ? `${of} · ${label}` : label, value: rupee(value), ...(about === "overview" ? { spent: t.expense, received: t.income } : {}), rows: wanted ? [] : shares, before, charts },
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
  const words = typeof o.words === "string" ? o.words.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w.length > 1) : [];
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
