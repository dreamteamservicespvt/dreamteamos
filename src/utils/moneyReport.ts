import { loanOf } from "@/utils/moneyLent";
import { balanceSeries, ledgerTotals, partOf, type LedgerLine, type MoneyAccount } from "@/utils/moneyAccounts";

/**
 * ── The month on one page (2026-12-25, owner's plan part 7) ──
 *
 * What came in and went out, what each account held at the start and at the end, and what it was for. It is made to be sent to somebody, so
 * it names no person: no client, no payee, nobody's salary, only the categories. Pure; `components/money/tools/reportPaper` draws it.
 */
export interface ReportShare { name: string; total: number; /** Of the whole, 0 to 100. */ pct: number }
export interface ReportAccount { name: string; start: number; inflow: number; outflow: number; end: number }
export interface MoneyReport {
  /** Whose money: "All accounts", or one account's name. */
  of: string;
  period: string;
  income: number; expense: number; net: number; count: number;
  accounts: ReportAccount[];
  /** What came from people into these accounts less what was given to them: in the accounts' columns, but neither income nor expense. */
  lent: number;
  /** What went through accounts that are archived now: in the three boxes, and in no line of the table (2026-12-26). `moved`: from the accounts in it to those. */
  archived: { came: number; went: number; moved: number };
  /** More accounts than fit are said in a line. */
  moreAccounts: number;
  out: ReportShare[]; came: ReportShare[];
  made: string;
}

const MOST_SHARES = 8, MOST_ACCOUNTS = 6;
const paise = (n: number) => Math.round(n * 100);

/** The largest first; what does not fit is one line, so that the lines always add up to the sum. */
export function sharesOf(lines: LedgerLine[], kind: "income" | "expense", most = MOST_SHARES): ReportShare[] {
  const sums = new Map<string, number>();
  for (const l of lines) if (l.kind === kind) sums.set(l.category, (sums.get(l.category) ?? 0) + paise(l.amount));
  const all = [...sums.values()].reduce((a, b) => a + b, 0);
  const rows = [...sums].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const kept = rows.length > most ? rows.slice(0, most - 1) : rows, rest = rows.slice(kept.length);
  if (rest.length > 0) kept.push([`${rest.length} others`, rest.reduce((n, r) => n + r[1], 0)]);
  return kept.map(([name, sum]) => ({ name, total: sum / 100, pct: all ? (sum * 100) / all : 0 }));
}

/** `lines` = the ledger of these accounts; days are inclusive, null = since the books opened. */
export function reportOf({ of, period, accounts, gone = [], lines, bounds, today, made }: {
  of: string; period: string; accounts: MoneyAccount[];
  /** The archived accounts, for a report of all the money: they have no line in the table. */
  gone?: MoneyAccount[];
  lines: LedgerLine[]; bounds: { from: string; to: string } | null; today: string; made: string;
}): MoneyReport {
  const inside = lines.filter((l) => !bounds || (l.date >= bounds.from && l.date <= bounds.to));
  const { income, expense, net, incomeCount, expenseCount } = ledgerTotals(inside);
  const held = accounts.flatMap((a): ReportAccount[] => {
    const points = balanceSeries([a], lines, bounds, today);
    if (points.length === 0) return []; // its book began later
    let inflow = 0, outflow = 0;
    for (const l of inside) { const moved = partOf(l, a); if (moved > 0) inflow += moved; else outflow -= moved; }
    return [{ name: a.name, start: points[0].balance, inflow: inflow / 100, outflow: outflow / 100, end: points[points.length - 1].balance }];
  });
  const lent = inside.reduce((n, l) => (l.kind === "transfer" && loanOf(l) ? n + accounts.reduce((m, a) => m + partOf(l, a), 0) : n), 0) / 100;
  const archived = { came: 0, went: 0, moved: 0 };
  for (const l of inside) {
    if (!gone.some((a) => a.id === l.accountId || a.id === l.toAccountId)) continue;
    if (l.kind === "transfer") { if (!loanOf(l)) archived.moved -= accounts.reduce((m, a) => m + partOf(l, a), 0) / 100; }
    else archived[l.kind === "income" ? "came" : "went"] += l.amount;
  }
  for (const k of ["came", "went", "moved"] as const) archived[k] = paise(archived[k]) / 100 || 0;
  return {
    of, period, lent, archived, income, expense, net, count: incomeCount + expenseCount, accounts: held.slice(0, MOST_ACCOUNTS), moreAccounts: Math.max(0, held.length - MOST_ACCOUNTS),
    out: sharesOf(inside, "expense"), came: sharesOf(inside, "income", 5), made,
  };
}
