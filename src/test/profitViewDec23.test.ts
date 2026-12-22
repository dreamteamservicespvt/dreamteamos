import { describe, expect, it } from "vitest";
import { periodBounds, type PeriodFilter } from "@/utils/periodFilter";
import { computeProfit, type ExpenseRecord, type OtherIncomeRecord } from "@/utils/profitAnalytics";
import {
  costRows, daysBefore, firstSaleDay, incomeRows, INCENTIVES, keepsText, profitBefore, profitCsv, profitMonths, SALES_SALARIES, stillOpen, teamMark,
  TECH_SALARIES, withSales, type ProfitRecords,
} from "@/utils/profitView";
import type { AppUser, Lead } from "@/types";

/** The lines around the Profit & Loss figures (2026-12-23): they must add up to `computeProfit`'s own totals, whatever the days are. */

const at = (day: string) => ({ seconds: new Date(`${day}T12:00:00`).getTime() / 1000 });
const month = (m: string): PeriodFilter => ({ mode: "month", month: m, day: `${m}-15`, monthBasis: "cycle" });
const day = (d: string): PeriodFilter => ({ mode: "day", month: d.slice(0, 7), day: d, monthBasis: "cycle" });
const range = (from: string, to: string): PeriodFilter => ({ ...day(from), mode: "range", range: { from: new Date(`${from}T00:00:00`), to: new Date(`${to}T00:00:00`) } });
const career: PeriodFilter = { ...month("2026-07"), mode: "career" };

let n = 0;
const sale = (amount: number, on: string, over: Record<string, unknown> = {}, assignedTo = "s1"): Lead => ({
  id: `l${(n += 1)}`, assignedTo, createdAt: at(on),
  saleItems: [{ category: "promotional", packageKey: "p", amount, verificationStatus: "verified", submittedAt: at(on), ...over }],
} as unknown as Lead);
const person = (uid: string, role: string, salary: number): AppUser => ({ uid, name: uid, role, salary, isActive: true, email: "", createdAt: null } as unknown as AppUser);
const spent = (amount: number, date: string, category: string): ExpenseRecord => ({ id: `e${(n += 1)}`, amount, date, category });
const got = (amount: number, date: string, category: string): OtherIncomeRecord => ({ id: `o${(n += 1)}`, amount, date, category });

const records = (over: Partial<ProfitRecords> = {}): ProfitRecords => ({
  users: [person("t1", "tech_member", 12400), person("s1", "sales_member", 9300)],
  leads: [], assignments: [], expenses: [], otherIncome: [], todayStr: "2026-12-23", ...over,
});
const bounds = (f: PeriodFilter | null) => f && periodBounds(f);
const sum = (rows: { total: number }[]) => Math.round(rows.reduce((s, r) => s + r.total * 100, 0)) / 100;

describe("the days before", () => {
  it("sets a running month against as many first days of the month before", () => {
    // 10 – 23 Dec is 14 days.
    expect(bounds(daysBefore(month("2026-12"), "2026-12-23"))).toEqual({ from: "2026-11-10", to: "2026-11-23" });
    expect(bounds(daysBefore(month("2026-12"), "2026-12-10"))).toEqual({ from: "2026-11-10", to: "2026-11-10" });
  });

  it("never runs past the end of a shorter month before", () => {
    // 10 Mar – 9 Apr has 31 days, 10 Feb – 9 Mar has 28.
    expect(bounds(daysBefore(month("2026-03"), "2026-04-09"))).toEqual({ from: "2026-02-10", to: "2026-03-09" });
  });

  it("sets an ended month against the whole month before", () => {
    expect(bounds(daysBefore(month("2026-11"), "2026-12-23"))).toEqual({ from: "2026-10-10", to: "2026-11-09" });
    const calendar: PeriodFilter = { ...month("2026-11"), monthBasis: "calendar" };
    expect(bounds(daysBefore(calendar, "2026-12-23"))).toEqual({ from: "2026-10-01", to: "2026-10-31" });
  });

  it("goes one day, or as many days, back", () => {
    expect(bounds(daysBefore(day("2026-12-01"), "2026-12-23"))).toEqual({ from: "2026-11-30", to: "2026-11-30" });
    expect(bounds(daysBefore(range("2026-12-01", "2026-12-07"), "2026-12-23"))).toEqual({ from: "2026-11-24", to: "2026-11-30" });
  });

  it("has nothing before all time, or before days that have not come", () => {
    expect(daysBefore(career, "2026-12-23")).toBeNull();
    expect(daysBefore(month("2027-02"), "2026-12-23")).toBeNull();
  });

  it("compares with nothing before the first day that is written down", () => {
    const young = records({ leads: [sale(5000, "2026-12-12")] });
    expect(profitBefore(young, month("2026-12"), "2026-12-23")).toBeNull(); // salaries alone are no month to compare with
    expect(profitBefore(records(), month("2026-12"), "2026-12-23")).toBeNull();
    const noted = records({ leads: [sale(5000, "2026-12-12")], expenses: [spent(800, "2026-11-20", "Travel")] });
    expect(profitBefore(noted, month("2026-12"), "2026-12-23")!.profit.expenses).toBe(800);
  });

  it("compares with a quiet day too: its salaries were a cost", () => {
    const all = records({ leads: [sale(3000, "2026-12-07"), sale(5000, "2026-12-12")] });
    const before = profitBefore(all, day("2026-12-12"), "2026-12-23")!;
    expect(bounds(before.filter)).toEqual({ from: "2026-12-11", to: "2026-12-11" });
    expect(before.profit.salesRevenue).toBe(0);
    expect(before.profit.netProfit).toBeLessThan(0);
  });

  it("takes only as many days of the month before", () => {
    const busy = records({ leads: [sale(5000, "2026-12-12"), sale(3000, "2026-11-12"), sale(9000, "2026-11-30")] });
    const before = profitBefore(busy, month("2026-12"), "2026-12-23")!;
    expect(before.profit.salesRevenue).toBe(3000); // 30 Nov is after the 14th day
  });
});

describe("the lines add up", () => {
  const all = records({
    leads: [
      sale(4990, "2026-12-11"), sale(999, "2026-12-15"), sale(10000, "2026-12-20", { category: "social_media_management" }),
      sale(7000, "2026-12-21", { verificationStatus: "pending" }), sale(8000, "2026-12-21", { verificationStatus: "rejected" }),
      sale(3000, "2026-11-20"), sale(0, "2026-12-18", { category: "logo" }),
    ],
    expenses: [spent(12000, "2026-12-10", "Rent"), spent(450.5, "2026-12-12", "Travel"), spent(99.75, "2026-12-13", "Travel"), spent(700, "2026-11-30", "Travel")],
    otherIncome: [got(1200.25, "2026-12-14", "Interest"), got(50, "2026-10-14", "Interest")],
  });
  const profit = computeProfit({ ...all, filter: month("2026-12") });

  it("splits what came in by what was sold and by category, up to the same total", () => {
    const rows = incomeRows(all, month("2026-12"), profit);
    expect(rows.map((r) => [r.name, r.total, r.note])).toEqual([
      ["Social Media Management (Monthly)", 10000, "1 sale"], ["Promotional Ad", 5989, "2 sales"], ["Interest", 1200.25, "1 entry"],
    ]);
    expect(sum(rows)).toBe(profit.totalIncome);
    expect(rows.reduce((s, r) => s + r.pct, 0)).toBeCloseTo(100, 6);
  });

  it("splits the costs into salaries, incentives and expenses, up to the same total", () => {
    const rows = costRows(all, month("2026-12"), profit);
    expect(rows.map((r) => r.name).sort()).toEqual(["Rent", "Travel", TECH_SALARIES, SALES_SALARIES, ...(profit.salesCommission ? [INCENTIVES] : [])].sort());
    expect(rows.find((r) => r.name === "Travel")).toMatchObject({ total: 550.25, note: "2 entries" });
    expect(sum(rows)).toBeCloseTo(profit.totalCost, 2);
  });

  it("keeps two things of one name apart", () => {
    const same = records({ leads: [sale(500, "2026-12-11", { category: "logo" })], otherIncome: [got(300, "2026-12-11", "Logo Design")], expenses: [spent(40, "2026-12-11", INCENTIVES), spent(15, "2026-12-12", TECH_SALARIES)] });
    const p = computeProfit({ ...same, filter: month("2026-12") });
    expect(incomeRows(same, month("2026-12"), p).map((r) => [r.name, r.total])).toEqual([["Logo Design", 500], ["Logo Design, not a sale", 300]]);
    const typed = costRows(same, month("2026-12"), p).filter((r) => r.name.endsWith(", typed by hand"));
    expect(typed.map((r) => [r.name, r.total])).toEqual([[`${INCENTIVES}, typed by hand`, 40], [`${TECH_SALARIES}, typed by hand`, 15]]);
    expect(sum(costRows(same, month("2026-12"), p))).toBeCloseTo(p.totalCost, 2);
  });

  it("gives the same figures without the leads that carry no sale", () => {
    const empty = { id: "x", assignedTo: "s1", createdAt: at("2026-12-12") } as unknown as Lead;
    const more = { ...all, leads: [empty, ...all.leads, { ...empty, id: "y", saleItems: [] } as Lead] };
    expect(withSales(more.leads)).toHaveLength(all.leads.length);
    expect(computeProfit({ ...more, leads: withSales(more.leads), filter: month("2026-12") })).toEqual(computeProfit({ ...more, filter: month("2026-12") }));
  });

  it("knows the first sale's day", () => {
    expect(firstSaleDay(all.leads)).toBe("2026-11-20");
    expect(firstSaleDay([])).toBeUndefined();
  });

  it("writes them as a sheet, costs with a minus", () => {
    const open = stillOpen(all.leads, month("2026-12"));
    const csv = profitCsv({ days: "10 Dec – 9 Jan", income: incomeRows(all, month("2026-12"), profit), costs: costRows(all, month("2026-12"), profit), profit, open });
    expect(csv).toContain("Came in,Promotional Ad,2 sales,5989");
    expect(csv).toContain("Costs,Travel,2 entries,-550.25");
    expect(csv).toContain(`Came in,Total,,${profit.totalIncome}`);
    expect(csv).toContain("Still open,Waiting for approval (not counted above),1 sale,7000");
    const evil = profitCsv({ days: "x", income: [{ name: "=1+1", note: "", total: 1, pct: 100 }], costs: [], profit, open });
    expect(evil).toContain("'=1+1");
  });
});

describe("the last months", () => {
  it("asks the same calculation for each, oldest first", () => {
    const all = records({ leads: [sale(5000, "2026-12-12"), sale(3000, "2026-11-12"), sale(900, "2026-08-01")], expenses: [spent(100.5, "2026-12-11", "Rent")] });
    const series = profitMonths(all, "2026-12");
    expect(series.map((p) => p.month)).toEqual(["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
    expect(series.map((p) => p.income)).toEqual([900, 0, 0, 0, 3000, 5000]); // 1 Aug lies in the pay month that began on 10 Jul
    const dec = computeProfit({ ...all, filter: month("2026-12") });
    expect(series[5]).toMatchObject({ label: "Dec", expense: Math.round(dec.totalCost * 100) / 100, net: Math.round(dec.netProfit * 100) / 100 });
  });

  it("crosses a new year", () => {
    expect(profitMonths(records(), "2027-02", 4).map((p) => p.month)).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
  });
});

describe("what is still open", () => {
  it("tells sales waiting for approval from approved ones with money to come", () => {
    const leads = [
      sale(5000, "2026-12-12", { partialPayment: true, payments: [{ id: "a", amount: 2000, collectedAt: at("2026-12-12") }] }),
      sale(1000, "2026-12-12"),
      sale(7000, "2026-12-13", { verificationStatus: "pending", partialPayment: true, payments: [{ id: "b", amount: 1000, collectedAt: at("2026-12-13") }] }),
      sale(6000, "2026-11-12", { partialPayment: true, payments: [{ id: "c", amount: 1000, collectedAt: at("2026-11-12") }] }),
    ];
    expect(stillOpen(leads, month("2026-12"))).toEqual({ awaiting: 7000, awaitingCount: 1, toCollect: 3000, toCollectCount: 1 });
    expect(stillOpen(leads, career)).toEqual({ awaiting: 7000, awaitingCount: 1, toCollect: 8000, toCollectCount: 2 });
  });
});

describe("in words", () => {
  const p = (totalIncome: number, totalCost: number) => ({ totalIncome, totalCost, netProfit: totalIncome - totalCost });
  it("says the margin as rupees of every ₹100", () => {
    expect(keepsText(p(10000, 6600))).toBe("₹34 of every ₹100 stays");
    expect(keepsText(p(10000, 9950))).toBe("Under ₹1 of every ₹100 stays");
    expect(keepsText(p(10000, 10000))).toBe("Everything that came in was spent");
    expect(keepsText(p(10000, 13000))).toBe("₹130 spent for every ₹100 that came in");
    expect(keepsText(p(100, 5000))).toBe("₹5,000 spent for every ₹100 that came in");
    expect(keepsText(p(0, 5000))).toBe("Nothing has come in yet, only costs");
    expect(keepsText(p(0, 0))).toBe("");
  });
  it("keeps the old marks for a team's return", () => {
    expect([350, 200, 199, 100, 99, 0].map(teamMark)).toEqual(["good", "good", "even", "even", "low", "low"]);
  });
});
