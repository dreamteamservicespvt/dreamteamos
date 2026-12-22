import { addDays, differenceInCalendarDays, format } from "date-fns";
import { csvCell, type MonthPoint } from "./moneyBook";
import { periodBounds, periodLabel, shiftMonth, withinPeriod, type MonthBasis, type PeriodFilter } from "./periodFilter";
import { computeProfit, type ComputeProfitInput, type ProfitBreakdown } from "./profitAnalytics";
import { pendingSales, saleDay, saleItemsOf } from "./salePayments";
import { isApprovedSale, revenueTotals } from "./salesRevenue";
import { categoryLabel } from "./serviceCatalog";
import type { Lead } from "@/types";

/**
 * What the Profit & Loss page shows around the figures of `computeProfit` (2026-12-23, with the page's new look). That calculation is the
 * only one and is not repeated here: these functions ask it for other days (the days before, the last months), or split one of its totals
 * into lines that add up to it again.
 */

/** Everything the calculation reads, without the days it is asked for. */
export type ProfitRecords = Omit<ComputeProfitInput, "filter">;

/** The leads with a sale on them. The rest change no figure and are ten times as many, and one screen makes eight of these sums. */
export const withSales = (leads: Lead[]): Lead[] => leads.filter((lead) => saleItemsOf(lead).length > 0);

/** The first sale's local day: where "all time" begins. */
export function firstSaleDay(leads: Lead[]): string | undefined {
  let first: string | undefined;
  for (const lead of leads) for (const item of saleItemsOf(lead)) {
    const day = saleDay(item, lead);
    if (day && (!first || day < first)) first = day;
  }
  return first;
}

const asDate = (day: string): Date => new Date(`${day}T00:00:00`);
const plusDays = (day: string, n: number): string => format(addDays(asDate(day), n), "yyyy-MM-dd");
const range = (filter: PeriodFilter, from: string, to: string): PeriodFilter => ({ ...filter, mode: "range", range: { from: asDate(from), to: asDate(to) } });

/**
 * The days to set these against: as many, right before them. A month still running is set against the FIRST days of the month before, as
 * many as it has had itself; against a whole month it would look like a loss until its last week. Null = nothing lies before ("all time").
 */
export function daysBefore(filter: PeriodFilter, today: string): PeriodFilter | null {
  const bounds = periodBounds(filter);
  if (!bounds || bounds.from > today) return null;
  if (filter.mode === "month") {
    const before = shiftMonth(filter, -1);
    if (bounds.to < today) return before;
    const { from, to } = periodBounds(before)!;
    const sameDay = plusDays(from, differenceInCalendarDays(asDate(today), asDate(bounds.from)));
    return range(filter, from, sameDay < to ? sameDay : to);
  }
  const last = plusDays(bounds.from, -1);
  if (filter.mode === "day") return { ...filter, day: last };
  return range(filter, plusDays(last, -differenceInCalendarDays(asDate(bounds.to), asDate(bounds.from))), last);
}

/** The first day anything is written down for. Before it the company was not in the app yet. */
function firstDay({ leads, expenses, otherIncome, earliestDate }: ProfitRecords): string | undefined {
  const days = [earliestDate ?? firstSaleDay(leads), ...expenses.map((e) => e.date), ...(otherIncome ?? []).map((r) => r.date)].filter((d): d is string => !!d);
  return days.length ? days.reduce((first, d) => (d < first ? d : first)) : undefined;
}

/**
 * The profit of the days before, or null when they all lie before the first day anything is written down for. A quiet day after that is
 * still compared with: nothing was sold on it, and its salaries were a cost.
 */
export function profitBefore(records: ProfitRecords, filter: PeriodFilter, today: string): { filter: PeriodFilter; profit: ProfitBreakdown } | null {
  const days = daysBefore(filter, today), first = firstDay(records);
  if (!days || !first || periodBounds(days)!.to < first) return null;
  return { filter: days, profit: computeProfit({ ...records, filter: days }) };
}

const paise = (n: number): number => Math.round(n * 100) / 100;

/** The last months ending with `endMonth`, oldest first, in the shape of the money page's own chart. */
export function profitMonths(records: ProfitRecords, endMonth: string, count = 6, basis: MonthBasis = "cycle"): MonthPoint[] {
  const last: PeriodFilter = { mode: "month", month: endMonth, day: `${endMonth}-01`, monthBasis: basis };
  return Array.from({ length: count }, (_, i) => {
    const filter = shiftMonth(last, i - count + 1);
    const p = computeProfit({ ...records, filter });
    return {
      month: filter.month,
      label: format(asDate(`${filter.month}-01`), "MMM"),
      fullLabel: periodLabel(filter),
      income: paise(p.totalIncome),
      expense: paise(p.totalCost),
      net: paise(p.netProfit),
    };
  });
}

/** One line of "Where it came from" or "Where it went"; its name is also what its sign and colour go by (`categoryStyle`). */
export interface ProfitRow { name: string; note: string; total: number; pct: number }

const many = (n: number, one: string, more: string): string => (n === 1 ? `1 ${one}` : `${n} ${more}`);

function rowsOf(map: Map<string, { total: number; note: string }>, all: number): ProfitRow[] {
  return [...map.entries()]
    .map(([name, r]) => ({ name, note: r.note, total: paise(r.total), pct: all > 0 ? (r.total / all) * 100 : 0 }))
    .filter((r) => r.total !== 0)
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}

/** Adds one record to its line, and counts it. */
function gather<T>(records: T[], nameOf: (r: T) => string, amountOf: (r: T) => number, one: string, more: string): Map<string, { total: number; note: string }> {
  const map = new Map<string, { total: number; count: number; note: string }>();
  for (const r of records) {
    const name = nameOf(r), row = map.get(name) ?? { total: 0, count: 0, note: "" };
    row.total += amountOf(r) || 0;
    row.count += 1;
    row.note = many(row.count, one, more);
    map.set(name, row);
  }
  return map;
}

/** The approved sales by what was sold, and the income written down by hand by its category. Together: `profit.totalIncome`. */
export function incomeRows(records: ProfitRecords, filter: PeriodFilter, profit: ProfitBreakdown): ProfitRow[] {
  const sold = records.leads.flatMap((lead) => saleItemsOf(lead).filter((item) => isApprovedSale(item) && withinPeriod(saleDay(item, lead) ?? undefined, filter)));
  const byService = gather(sold, (s) => categoryLabel(s.category), (s) => s.amount, "sale", "sales");
  const byCategory = gather((records.otherIncome ?? []).filter((r) => withinPeriod(r.date, filter)), (r) => r.category || "Other income", (r) => r.amount, "entry", "entries");
  // One name on both sides (a service called like a category somebody typed) must not swallow one of them.
  for (const [name, row] of byCategory) byService.set(byService.has(name) ? `${name}, not a sale` : name, row);
  return rowsOf(byService, profit.totalIncome);
}

export const TECH_SALARIES = "Tech salaries";
export const SALES_SALARIES = "Sales salaries";
export const INCENTIVES = "Incentives";

/** The salaries, the incentives and every expense category. Together: `profit.totalCost`. */
export function costRows(records: ProfitRecords, filter: PeriodFilter, profit: ProfitBreakdown): ProfitRow[] {
  const map = gather(records.expenses.filter((e) => withinPeriod(e.date, filter)), (e) => e.category || "Uncategorised", (e) => e.amount, "entry", "entries");
  // The same for the three the app works out by itself: an entry somebody typed under one of their names stays a line of its own.
  for (const name of [TECH_SALARIES, SALES_SALARIES, INCENTIVES]) {
    const typed = map.get(name);
    if (typed) { map.delete(name); map.set(`${name}, typed by hand`, typed); }
  }
  map.set(TECH_SALARIES, { total: profit.techSalary, note: "Tech team" });
  map.set(SALES_SALARIES, { total: profit.salesSalary, note: "Sales team" });
  map.set(INCENTIVES, { total: profit.salesCommission, note: "On sales money collected" });
  return rowsOf(map, profit.totalCost);
}

/** Sales of these days that are not finished: not approved yet (no part of the figures), or approved with money still to come (in them in full). */
export interface StillOpen { awaiting: number; awaitingCount: number; toCollect: number; toCollectCount: number }

export function stillOpen(leads: Lead[], filter: PeriodFilter): StillOpen {
  const { awaiting, awaitingCount } = revenueTotals(leads, { inDay: (day) => withinPeriod(day, filter) });
  const owing = pendingSales(leads).filter((s) => isApprovedSale(s.item) && withinPeriod(s.soldOn ?? undefined, filter));
  return { awaiting, awaitingCount, toCollect: owing.reduce((sum, s) => sum + s.pending, 0), toCollectCount: owing.length };
}

const rupees = (n: number): string => `₹${Math.round(n).toLocaleString("en-IN")}`;

/** The margin as people say it: "₹34 of every ₹100 stays". Empty while nothing has come in. */
export function keepsText({ totalIncome, totalCost, netProfit }: Pick<ProfitBreakdown, "totalIncome" | "totalCost" | "netProfit">): string {
  if (totalIncome <= 0) return totalCost > 0 ? "Nothing has come in yet, only costs" : "";
  if (netProfit < 0) return `${rupees((totalCost / totalIncome) * 100)} spent for every ₹100 that came in`;
  const stays = (netProfit / totalIncome) * 100;
  if (stays === 0) return "Everything that came in was spent";
  return stays < 1 ? "Under ₹1 of every ₹100 stays" : `${rupees(stays)} of every ₹100 stays`;
}

/** Is a team worth its cost? The page's old marks: twice its cost is good, once is only even. */
export type TeamMark = "good" | "even" | "low";
export const teamMark = (ratio: number): TeamMark => (ratio >= 200 ? "good" : ratio >= 100 ? "even" : "low");

/** The page as a sheet: every line of both sides, the totals, the result, and what is still open. */
export function profitCsv({ days, income, costs, profit, open }: { days: string; income: ProfitRow[]; costs: ProfitRow[]; profit: ProfitBreakdown; open: StillOpen }): string {
  const rows: (string | number)[][] = [
    ["Profit & Loss", days, "", ""],
    ["Part", "Item", "Note", "Amount (INR)"],
    ...income.map((r) => ["Came in", r.name, r.note, r.total]),
    ["Came in", "Total", "", paise(profit.totalIncome)],
    ...costs.map((r) => ["Costs", r.name, r.note, -r.total]),
    ["Costs", "Total", "", -paise(profit.totalCost)],
    ["Result", profit.netProfit < 0 ? "Net loss" : "Net profit", "", paise(profit.netProfit)],
    ["Still open", "Waiting for approval (not counted above)", many(open.awaitingCount, "sale", "sales"), open.awaiting],
    ["Still open", "Still to collect (counted above)", many(open.toCollectCount, "sale", "sales"), open.toCollect],
  ];
  return rows.map((r) => r.map(csvCell).join(",")).join("\n");
}
