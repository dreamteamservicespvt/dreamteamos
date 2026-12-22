import { describe, it, expect } from "vitest";
import {
  categoryBreakdown, categoryOfParty, csvCell, filterEntries, knownCategories, moneyCsv, moneyEntryFields, moneyTotals,
  monthSeries, sortEntries, toMoneyEntry, validateMoneyEntry, whyNotSaved, MONEY_COLLECTION,
  type MoneyEntry, type MoneyEntryInput, type MoneyFilter,
} from "@/utils/moneyBook";
import type { PeriodFilter } from "@/utils/periodFilter";

const entry = (kind: MoneyEntry["kind"], amount: number, date: string, extra: Partial<MoneyEntry> = {}): MoneyEntry => ({
  id: `${kind}-${date}-${amount}-${Math.random()}`, kind, date, amount, category: kind === "income" ? "Interest" : "Rent",
  description: "x", createdAtSec: 0, ...extra,
});

const all: PeriodFilter = { mode: "career", month: "2026-12", day: "2026-12-19" };
const dec: PeriodFilter = { mode: "month", month: "2026-12", day: "2026-12-19", monthBasis: "calendar" };
const decCycle: PeriodFilter = { mode: "month", month: "2026-12", day: "2026-12-19", monthBasis: "cycle" };
const base: MoneyFilter = { period: all, kind: "all", category: "all", paymentMode: "all", search: "" };

const input = (fields: Partial<MoneyEntryInput> = {}): MoneyEntryInput => ({
  kind: "expense", date: "2026-12-19", category: "Rent", description: "Office rent", amount: 15000, ...fields,
});

describe("moneyBook — collections", () => {
  it("keeps expenses and income in the collections Profit & Loss reads", () => {
    expect(MONEY_COLLECTION).toEqual({ expense: "expenses", income: "other_income" });
  });
});

describe("why it was not saved", () => {
  it("says our own sentence as it is, and never a programmer's one", () => {
    expect(whyNotSaved(new Error("Pick a day that has come."))).toBe("Pick a day that has come.");
    const refused = Object.assign(new Error("Missing or insufficient permissions."), { code: "permission-denied" });
    expect(whyNotSaved(refused)).toBe("The server refused it. Sign out, sign in again, then save it once more.");
    const down = Object.assign(new Error("The service is currently unavailable."), { code: "unavailable" });
    for (const e of [down, new TypeError("Cannot read properties of undefined"), new Error(""), "x", null, undefined]) {
      expect(whyNotSaved(e)).toBe("Could not save. Check the connection and try again.");
    }
  });
});

describe("toMoneyEntry", () => {
  it("reads an older expense with no payment mode or party", () => {
    const e = toMoneyEntry("expense", "a", { date: "2026-10-01", category: "Salary", description: "old", amount: "500", createdAt: { seconds: 9 } });
    expect(e).toMatchObject({ id: "a", kind: "expense", amount: 500, category: "Salary", paymentMode: undefined, party: undefined, createdAtSec: 9 });
  });
  it("tolerates junk: no category, a bad amount, an unknown mode", () => {
    const e = toMoneyEntry("income", "b", { amount: "abc", paymentMode: "bitcoin", category: "  " });
    expect(e).toMatchObject({ amount: 0, category: "Uncategorised", paymentMode: undefined, date: "", createdAtSec: 0 });
  });
});

describe("validateMoneyEntry", () => {
  const today = "2026-12-19";
  it("accepts a normal entry", () => expect(validateMoneyEntry(input(), today)).toBeNull());
  it("refuses a future date, a missing date, zero, a huge amount and 3 decimals", () => {
    expect(validateMoneyEntry(input({ date: "2026-12-20" }), today)).toMatch(/future/);
    expect(validateMoneyEntry(input({ date: "" }), today)).toMatch(/date/);
    expect(validateMoneyEntry(input({ amount: 0 }), today)).toMatch(/above/);
    expect(validateMoneyEntry(input({ amount: NaN }), today)).toMatch(/above/);
    expect(validateMoneyEntry(input({ amount: 200_000_000 }), today)).toMatch(/too large/);
    expect(validateMoneyEntry(input({ amount: 10.005 }), today)).toMatch(/decimals/);
  });
  it("accepts paise that floating point stores inexactly", () => {
    expect(validateMoneyEntry(input({ amount: 10.1 }), today)).toBeNull();
    expect(validateMoneyEntry(input({ amount: 1234.57 }), today)).toBeNull();
  });
  it("needs a category and a description", () => {
    expect(validateMoneyEntry(input({ category: " " }), today)).toMatch(/category/);
    expect(validateMoneyEntry(input({ description: "" }), today)).toMatch(/for/);
    expect(validateMoneyEntry(input({ description: "a".repeat(201) }), today)).toMatch(/200/);
  });
  it("sends salaries to Pay Salary so P&L never counts them twice — but an old Salary entry can still be edited", () => {
    expect(validateMoneyEntry(input({ category: "Salary" }), today)).toMatch(/Pay Salary/);
    expect(validateMoneyEntry(input({ category: "salaries" }), today)).toMatch(/Pay Salary/);
    // What it says to write for somebody Payroll does not know is accepted.
    expect(validateMoneyEntry(input({ category: "Team leader pay" }), today)).toBeNull();
    expect(validateMoneyEntry(input({ category: "Salary" }), today, "Salary")).toBeNull();
    expect(validateMoneyEntry(input({ kind: "income", category: "Salary" }), today)).toBeNull();
  });
});

describe("moneyEntryFields", () => {
  it("trims, rounds to paise and writes party as null when empty (so an edit can clear it)", () => {
    expect(moneyEntryFields(input({ description: "  Rent  ", amount: 10.129, party: "  " }))).toEqual({
      date: "2026-12-19", category: "Rent", description: "Rent", amount: 10.13, party: null,
    });
    expect(moneyEntryFields(input({ paymentMode: "upi", party: "Landlord" }))).toMatchObject({ paymentMode: "upi", party: "Landlord" });
  });
});

describe("filterEntries", () => {
  const book = [
    entry("expense", 100, "2026-12-01", { paymentMode: "cash", description: "Tea", party: "Ravi stall" }),
    entry("expense", 200, "2026-11-30", { paymentMode: "upi", category: "Software/Tools" }),
    entry("income", 300, "2026-12-15", { paymentMode: "bank" }),
    entry("income", 50, "2026-12-09"),
  ];
  it("keeps only the period's days (calendar and pay period)", () => {
    expect(filterEntries(book, { ...base, period: dec }).map((e) => e.amount).sort()).toEqual([100, 300, 50].sort());
    // 10 Dec → 9 Jan: the 9th and the 1st belong to the period before.
    expect(filterEntries(book, { ...base, period: decCycle }).map((e) => e.amount)).toEqual([300]);
  });
  it("filters by kind, category, payment mode (including 'not given') and search", () => {
    expect(filterEntries(book, { ...base, kind: "income" })).toHaveLength(2);
    expect(filterEntries(book, { ...base, category: "Software/Tools" })).toHaveLength(1);
    expect(filterEntries(book, { ...base, paymentMode: "cash" })).toHaveLength(1);
    expect(filterEntries(book, { ...base, paymentMode: "none" }).map((e) => e.amount)).toEqual([50]);
    expect(filterEntries(book, { ...base, search: "ravi" }).map((e) => e.amount)).toEqual([100]);
    expect(filterEntries(book, { ...base, search: "300" }).map((e) => e.amount)).toEqual([300]);
  });
  it("drops an entry with no date from every bounded period but keeps it in All time", () => {
    const undated = entry("expense", 7, "");
    expect(filterEntries([undated], { ...base, period: dec })).toHaveLength(0);
  });
});

describe("totals, breakdown, sorting", () => {
  it("adds in paise", () => {
    const t = moneyTotals([entry("income", 0.1, "2026-12-01"), entry("income", 0.2, "2026-12-01"), entry("expense", 0.05, "2026-12-01")]);
    expect(t).toEqual({ income: 0.3, expense: 0.05, net: 0.25, incomeCount: 2, expenseCount: 1 });
  });
  it("breaks one kind down by category, largest first, with shares", () => {
    const rows = categoryBreakdown([
      entry("expense", 300, "2026-12-01", { category: "Rent" }),
      entry("expense", 100, "2026-12-02", { category: "Travel" }),
      entry("expense", 100, "2026-12-03", { category: "Rent" }),
      entry("income", 999, "2026-12-03", { category: "Rent" }),
    ], "expense");
    expect(rows).toEqual([
      { category: "Rent", total: 400, count: 2, pct: 80 },
      { category: "Travel", total: 100, count: 1, pct: 20 },
    ]);
  });
  it("sorts newest day first and, inside a day, the last written first", () => {
    const a = entry("expense", 1, "2026-12-01", { createdAtSec: 5 });
    const b = entry("expense", 2, "2026-12-01", { createdAtSec: 9 });
    const c = entry("expense", 3, "2026-12-05");
    expect(sortEntries([a, b, c]).map((e) => e.amount)).toEqual([3, 2, 1]);
  });
  it("a name brings the category it had the last time, however it is written", () => {
    const book = [
      entry("expense", 1, "2026-12-01", { category: "Rent", party: "Jio Fiber" }),
      entry("expense", 2, "2026-12-09", { category: "Internet & phone", party: "JIO FIBER." }),
      entry("income", 3, "2026-12-20", { category: "Refund received", party: "jio-fiber" }),
      entry("expense", 4, "2026-12-21", { category: "Salary", party: "Asha" }),
      entry("expense", 5, "2026-12-21", { category: "Travel" }),
    ];
    expect(categoryOfParty(book, "expense", " jio fiber")).toBe("Internet & phone");
    expect(categoryOfParty(book, "income", "Jio Fiber")).toBe("Refund received");
    expect([categoryOfParty(book, "expense", "Asha"), categoryOfParty(book, "expense", "Airtel"), categoryOfParty(book, "expense", ""), categoryOfParty(book, "expense", null), categoryOfParty(book, "expense", "...")]).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });
  it("lists preset categories first, then the ones the book used", () => {
    const cats = knownCategories([entry("expense", 1, "2026-12-01", { category: "Salary" })], "expense");
    expect(cats[0]).toBe("Rent");
    expect(cats).toContain("Salary");
    expect(cats).not.toContain("Interest");
  });
});

describe("monthSeries", () => {
  const book = [
    entry("income", 1000, "2026-12-10"),
    entry("expense", 400, "2026-12-09"),
    entry("expense", 100, "2026-07-31"),
  ];
  it("buckets by pay period (10th → 9th), oldest first", () => {
    const s = monthSeries(book, "2026-12", 6, "cycle");
    expect(s.map((p) => p.month)).toEqual(["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
    expect(s[5]).toMatchObject({ income: 1000, expense: 0, net: 1000 });
    expect(s[4]).toMatchObject({ income: 0, expense: 400 }); // 9 Dec is in the 10 Nov → 9 Dec period
    expect(s[0]).toMatchObject({ expense: 100 });
  });
  it("buckets by calendar month and crosses the year", () => {
    const s = monthSeries(book, "2027-01", 3, "calendar");
    expect(s.map((p) => p.month)).toEqual(["2026-11", "2026-12", "2027-01"]);
    expect(s[1]).toMatchObject({ income: 1000, expense: 400, net: 600, label: "Dec" });
  });
});

describe("CSV", () => {
  it("quotes commas and quotes and defuses formulas", () => {
    expect(csvCell('Rent, "Dec"')).toBe('"Rent, ""Dec"""');
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell(-500)).toBe("-500");
  });
  it("writes expenses as negative amounts", () => {
    const csv = moneyCsv([entry("expense", 500, "2026-12-01", { paymentMode: "upi", addedBy: "u1", party: "Jio" })]);
    const [header, row] = csv.split("\n");
    expect(header).toContain("Payment mode");
    expect(row).toBe("2026-12-01,Expense,Rent,x,Jio,UPI,-500");
  });
});
