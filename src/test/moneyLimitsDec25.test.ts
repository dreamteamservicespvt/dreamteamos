process.env.TZ = "Asia/Kolkata";
import { describe, expect, it } from "vitest";
import { budgetRows, crossed, isLarge, levelEvent, levelsOf, toMoneySettings, whyNoLimit } from "@/utils/moneyLimits";
import { eventNews, isQuiet, largeNews, plainNews, readMoneyEvent, weekNews, type MoneyEvent } from "@/utils/moneyNews";
import { billsAhead, billsDue } from "@/utils/moneyRepeat";
import type { MoneyEntry } from "@/utils/moneyBook";

/** Limits, budgets, the week's words, quiet hours and the bills to come (2026-12-25, the owner's plan parts 6 and 7). */
const spent = (category: string, amount: number, date = "2026-12-20") => ({ kind: "expense" as const, category, amount, date });
const days = { from: "2026-12-10", to: "2027-01-09" };

describe("what is kept", () => {
  it("only real amounts, and nothing at all when the document is strange", () => {
    expect(toMoneySettings({ budgets: { Travel: 5000.005, Food: 0, Rent: -3, Ads: "9", " ": 5, Tea: Infinity }, big: 10000 })).toEqual({ budgets: { Travel: 5000.01 }, big: 10000 });
    expect(toMoneySettings(undefined)).toEqual({ budgets: {} });
    expect(toMoneySettings({ budgets: null, big: "x" })).toEqual({ budgets: {} });
  });
  it("says why an amount cannot be a limit", () => { expect(whyNoLimit(0)).toBeTruthy(); expect(whyNoLimit(NaN)).toBeTruthy(); expect(whyNoLimit(1e12)).toBeTruthy(); expect(whyNoLimit(500)).toBeNull(); });
});

describe("budgets", () => {
  it("counts the expenses of these days, to the paisa, the fullest first", () => {
    const rows = budgetRows([spent("Travel", 0.1), spent("Travel", 0.2), spent("Travel", 900, "2026-12-09"), { ...spent("Travel", 50), kind: "income" as never }, spent("Food", 850)], { Travel: 100, Food: 1000, Rent: 5 }, days);
    expect(rows).toEqual([
      { category: "Food", limit: 1000, spent: 850, left: 150, mark: 80 }, { category: "Rent", limit: 5, spent: 0, left: 5, mark: 0 }, { category: "Travel", limit: 100, spent: 0.3, left: 99.7, mark: 0 },
    ].sort((a, b) => b.spent / b.limit - a.spent / a.limit));
  });
  it("marks exactly at 80 and at the whole", () => {
    const mark = (n: number) => budgetRows([spent("Travel", n)], { Travel: 1000 }, days)[0].mark;
    expect([799.99, 800, 999.99, 1000, 1500].map(mark)).toEqual([0, 80, 80, 100, 100]);
  });
});

describe("what is told", () => {
  const cash = { id: "cash", name: "Cash", lowAt: 1000, archived: false }, held = (n: number) => new Map([["cash", { balance: n }]]);
  const at = (n: number, over = {}) => levelsOf([{ ...cash, ...over }], held(n), [], days.from);
  it("an account that goes under its limit, once; not one that was under it, came back, or got its limit just now", () => {
    expect(crossed(at(1000), at(999.5))).toMatchObject([{ id: "low_cash", now: 999.5, limit: 1000 }]);
    expect(crossed(at(900), at(200))).toEqual([]);
    expect(crossed(at(900), at(2000))).toEqual([]);
    expect(crossed(at(900, { lowAt: undefined }), at(900))).toEqual([]);
    expect(crossed(at(1500), at(1500, { lowAt: 2000 }))).toEqual([]);
    expect(at(5, { archived: true })).toEqual([]);
  });
  it("a budget at 80 and again at the whole; a new month begins anew", () => {
    const b = (n: number, from = days.from) => levelsOf([], new Map(), budgetRows([spent("Travel", n)], { Travel: 1000 }, days), from);
    expect(crossed(b(100), b(850))[0].mark).toBe(80); expect(crossed(b(850), b(990))).toEqual([]); expect(crossed(b(100), b(2000))[0].mark).toBe(100);
    expect(crossed(b(100), b(2000, "2027-01-10"))).toEqual([]);
  });
  it("the same id on every device; one for each day, category and mark, also in Telugu", () => {
    const [low] = at(5), id = (name: string, mark: number) => levelEvent({ id: `budget_2026-12-10_${name}`, kind: "budget", name, now: 1, limit: 1, mark }, "2026-12-25", "x").id;
    expect(levelEvent(low, "2026-12-25", "").id).toBe("low_cash_2026-12-25");
    expect(id("ప్రయాణం", 80)).toBe(id("ప్రయాణం", 80));
    expect(new Set([id("ప్రయాణం", 80), id("భోజనం", 80), id("ప్రయాణం", 100), id("Travel", 80)]).size).toBe(4);
    expect(id("x".repeat(60), 80).length).toBeLessThanOrEqual(60);
  });
  it("its words survive the way to the server", () => {
    const event = { ...levelEvent(at(800)[0], "2026-12-25", ""), at: 5 } as MoneyEvent;
    expect(eventNews(readMoneyEvent(event)!, "x")).toEqual({ type: "money_low", title: "Cash is down to ₹800", body: "You are told when it holds less than ₹1,000." });
    expect(eventNews({ ...event, amount: -50 }, "x").title).toBe("Cash is ₹50 below zero");
    const b = (amount: number, mark = 80) => eventNews(readMoneyEvent({ id: "b", at: 5, act: "limit", amount, before: 1000, category: "Travel", description: "10 Dec – 09 Jan 2027", mark })!, "x");
    expect(b(850)).toEqual({ type: "money_budget", title: "Travel: ₹150 left of its budget", body: "₹850 spent of ₹1,000 (10 Dec – 09 Jan 2027)." });
    expect(b(1000, 100).title).toBe("Travel: the whole budget is used"); expect(b(1200, 100).title).toBe("Travel is ₹200 over its budget");
    expect(JSON.stringify([plainNews(event, "x"), plainNews({ ...event, mark: 80, category: "Travel" }, "x")])).not.toMatch(/₹|Cash|Travel/);
    expect(readMoneyEvent({ id: "b", at: 5, act: "limit", amount: 1 })).toBeNull();
  });
  it("a large expense: new, or grown large; never an income, several at once, or the same one with other words", () => {
    const e = { act: "added", what: "expense", amount: 50000 } as const;
    expect(isLarge(e, 50000)).toBe(true); expect(isLarge(e, undefined)).toBe(false); expect(isLarge({ ...e, amount: 49999 }, 50000)).toBe(false);
    expect(isLarge({ ...e, what: "income" }, 50000)).toBe(false); expect(isLarge({ ...e, count: 3 }, 50000)).toBe(false); expect(isLarge({ ...e, act: "deleted" }, 50000)).toBe(false);
    expect(isLarge({ ...e, act: "changed", before: 100 }, 50000)).toBe(true); expect(isLarge({ ...e, act: "changed", before: 60000 }, 50000)).toBe(false);
    expect(largeNews({ ...e, id: "a", at: 1, category: "Ads" }, "Anil")).toMatchObject({ title: "Large expense: ₹50,000 · Ads", body: "added by Anil" });
  });
});

describe("the week and the quiet hours", () => {
  it("the week in one notice", () => {
    expect(weekNews({ expense: 12400, income: 50000, most: { category: "Ads spend", amount: 6000 }, before: 14500 }))
      .toEqual({ type: "money_week", title: "This week: ₹12,400 spent", body: "₹50,000 came in. Most on Ads spend: ₹6,000. ₹2,100 less than last week." });
    expect(weekNews({ expense: 100, income: 0, before: 100 }).body).toBe("The same as last week.");
    expect(weekNews({ expense: 0, income: 700 })).toMatchObject({ title: "This week: ₹700 came in, nothing spent", body: "Everything is in the book." });
  });
  it("over midnight, within a day, off, and broken times", () => {
    const night = { quiet: { from: "22:00", to: "08:00" } }, m = (h: number, min = 0) => h * 60 + min;
    expect([m(21, 59), m(22), m(3), m(7, 59), m(8)].map((x) => isQuiet(night, x))).toEqual([false, true, true, true, false]);
    expect([m(12), m(13), m(14)].map((x) => isQuiet({ quiet: { from: "13:00", to: "14:00" } }, x))).toEqual([false, true, false]);
    for (const quiet of [undefined, false as const, { from: "9", to: "10:00" }, { from: "10:00", to: "10:00" }]) expect(isQuiet({ quiet }, m(10))).toBe(false);
  });
});

describe("the bills to come", () => {
  const entry = (id: string, date: string, category: string, description: string, amount: number): MoneyEntry => ({ id, kind: "expense", date, category, description, amount }) as MoneyEntry;
  const book = [
    entry("r1", "2026-11-05", "Rent", "Office rent Nov", 25000), entry("n1", "2026-11-28", "Internet & phone", "Airtel", 999),
    entry("g1", "2026-10-03", "Gifts", "Flowers", 300), entry("g2", "2026-11-03", "Gifts", "Flowers", 300), entry("g3", "2026-12-03", "Gifts", "Flowers", 320),
  ];
  it("this month's open ones first, late ones said as late; then next month's, with an open one taken as paid", () => {
    expect(billsAhead(book, "2026-12-25", "2027-01-24").map((b) => [b.title, b.day, b.last.amount, b.late, b.next])).toEqual([
      ["Office rent Dec", "2026-12-05", 25000, true, false], ["Airtel", "2026-12-28", 999, false, false],
      ["Flowers", "2027-01-03", 320, false, true], ["Office rent Jan", "2027-01-05", 25000, false, true],
    ]);
  });
  it("put aside this month, it is not said; before the book began neither", () => {
    expect(billsAhead(book, "2026-12-25", "2027-01-24", "2026-12-20", ["Internet & phone|airtel"]).map((b) => b.title)).toEqual(["Flowers"]);
  });
  it("not this month is this month only: the next one is asked for, also after several", () => {
    const rent = [book[0]], dec = "2026-12|Rent|office rent", jan = "2027-01|Rent|office rent";
    expect(billsDue(rent, "2027-01-05")).toEqual([]); // nobody said why December has none
    expect(billsDue(rent, "2027-01-05", "", [dec]).map((b) => b.title)).toEqual(["Office rent Jan"]);
    expect(billsDue(rent, "2027-02-05", "", [dec])).toEqual([]);
    expect(billsDue(rent, "2027-02-05", "", [dec, jan]).map((b) => b.title)).toEqual(["Office rent Feb"]);
    expect(billsAhead(rent, "2026-12-25", "2027-01-24", "", ["Rent|office rent"], [dec]).map((b) => [b.title, b.next])).toEqual([["Office rent Jan", true]]);
    expect(billsDue([], "2027-01-05", "", [dec])).toEqual([]);
  });
  it("the offer on the page is as before: from three days ahead", () => {
    expect(billsDue(book, "2026-12-24").map((b) => b.title)).toEqual(["Office rent Dec"]);
    expect(billsDue(book, "2026-12-25").map((b) => b.title)).toEqual(["Office rent Dec", "Airtel"]);
  });
});
