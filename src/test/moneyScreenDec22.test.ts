process.env.TZ = "Asia/Kolkata";

import { describe, it, expect, vi } from "vitest";
import { accountSkins } from "@/components/money/accountStyle";
import { axisEnds, dayName, niceTop, softLine } from "@/components/money/chartMath";
import { categoryLook, shortCategory } from "@/components/money/categoryStyle";
import { lineTitle, lineWhat } from "@/components/money/lineWords";
import { cleanAmount, emsOf, groupDigits, liftSpeed, periodTitle, shareText } from "@/components/money/screen";
import { formatMoney } from "@/utils/formatters";
import {
  accountFigures, balanceAfter, balanceSeries, buildLedger, dayHeading, signOf, totalBalance, type LedgerLine, type MoneyAccount, type Movement, type Transfer,
} from "@/utils/moneyAccounts";
import { categoriesByUse, knownCategories, type MoneyEntry } from "@/utils/moneyBook";
import { reachesToday, stepPeriod, type PeriodFilter } from "@/utils/periodFilter";
import type { Lead } from "@/types";
import type { PayrollLine } from "@/types/payroll";

/**
 * What the redesigned Income & Expenses screen (2026-12-22) works out before it draws: exact rupees, the balance line, what an
 * account will hold after a form is saved, the period steps and the words on a row. The page itself is in
 * `incomeExpensesDesignDec22.test.tsx`.
 */

const acc = (id: string, over: Partial<MoneyAccount> = {}): MoneyAccount => ({
  id, name: id, kind: "bank", openingBalance: 0, openingDate: "2026-12-01", salesLand: false, archived: false, order: 0, ...over,
});
const entry = (id: string, kind: "income" | "expense", date: string, amount: number, accountId?: string, over: Partial<MoneyEntry> = {}): MoneyEntry =>
  ({ id, kind, date, category: "Rent", description: id, amount, accountId, createdAtSec: 0, ...over });
const moved = (id: string, date: string, amount: number, fromId: string, toId: string, note?: string): Transfer => ({ id, date, amount, fromId, toId, note, createdAtSec: 0 });
const ledgerOf = (accounts: MoneyAccount[], entries: MoneyEntry[], transfers: Transfer[] = []) => buildLedger({ accounts, entries, transfers, leads: [], payroll: [] });
const ts = (day: string) => ({ seconds: Math.floor(new Date(`${day}T12:00:00`).getTime() / 1000) });

describe("formatMoney: rupees exactly", () => {
  it.each([
    [12000, "₹12,000"], [1475.5, "₹1,475.50"], [-300, "\u2212₹300"], [0, "₹0"], [-0, "₹0"], [123456789.5, "₹12,34,56,789.50"],
    [0.1 + 0.2, "₹0.30"], [999.999, "₹1,000"], [-0.001, "₹0"], [Number.NaN, "₹0"],
  ])("%s is %s", (n, text) => expect(formatMoney(n)).toBe(text));
});

describe("the balance line", () => {
  const dts = acc("dts", { openingBalance: 1000 });
  const cash = acc("cash", { kind: "cash", openingBalance: 200, openingDate: "2026-12-05" });
  const both = [dts, cash];
  const ledger = ledgerOf(both, [
    entry("logo", "income", "2026-12-03", 500, "dts"), entry("tea", "expense", "2026-12-06", 100, "cash"), entry("bus", "expense", "2026-12-07", 50.25, "dts"),
  ], [moved("t", "2026-12-08", 300, "dts", "cash")]);
  const read = (accounts: MoneyAccount[], window: { from: string; to: string } | null, today = "2026-12-09") => balanceSeries(accounts, ledger, window, today).map((p) => [p.date.slice(5), p.balance]);

  it("starts when every account was open, from what they held before that day, and ends today", () => {
    expect(read(both, null)).toEqual([["12-05", 1700], ["12-05", 1700], ["12-06", 1600], ["12-07", 1549.75], ["12-08", 1549.75], ["12-09", 1549.75]]);
  });
  it("of one account: a transfer moves it", () => {
    expect(read([cash], null)).toEqual([["12-05", 200], ["12-05", 200], ["12-06", 100], ["12-07", 100], ["12-08", 400], ["12-09", 400]]);
  });
  it("of a period: what came before is in its first point, and a finished period ends on its own last day", () => {
    expect(read(both, { from: "2026-12-07", to: "2026-12-31" })).toEqual([["12-07", 1600], ["12-07", 1549.75], ["12-08", 1549.75], ["12-09", 1549.75]]);
    expect(read(both, { from: "2026-12-06", to: "2026-12-07" })).toEqual([["12-06", 1700], ["12-06", 1600], ["12-07", 1549.75]]);
  });
  it("one day still has a beginning and an end", () => {
    expect(read(both, { from: "2026-12-06", to: "2026-12-06" })).toEqual([["12-06", 1700], ["12-06", 1600]]);
  });
  it("is empty before the books opened, and with no account", () => {
    expect(read(both, { from: "2026-11-10", to: "2026-12-04" })).toEqual([]);
    expect(read([], null)).toEqual([]);
  });
  it("walks over the end of a year", () => {
    expect(balanceSeries([dts], [], { from: "2026-12-30", to: "2027-01-02" }, "2027-01-05").map((p) => p.date)).toEqual(["2026-12-30", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
  });

  it("over years it takes fewer steps, each still exactly that day's balance, and it always has the last day", () => {
    const old = acc("old", { openingBalance: 1000, openingDate: "2019-04-01" });
    const book = ledgerOf([old], Array.from({ length: 90 }, (_, i) => entry(`e${i}`, i % 3 ? "income" : "expense", `20${20 + (i % 7)}-${String((i % 12) + 1).padStart(2, "0")}-${String((i % 28) + 1).padStart(2, "0")}`, 100 + i, "old")));
    const points = balanceSeries([old], book, null, "2026-12-09");
    expect(points.length).toBeLessThanOrEqual(802);
    expect([points[0].date, points[1].date, points[points.length - 1].date]).toEqual(["2019-04-01", "2019-04-01", "2026-12-09"]);
    for (const p of points.slice(1)) {
      const held = book.filter((l) => l.date <= p.date).reduce((sum, l) => sum + (l.kind === "income" ? l.amount : -l.amount), 1000);
      expect(p.balance).toBeCloseTo(held, 6);
    }
    // Under two years nothing is left out.
    expect(balanceSeries([old], book, { from: "2025-01-01", to: "2026-12-09" }, "2026-12-09")).toHaveLength(709);
  });
  it("a mistyped year cannot make it a line of six hundred thousand days", () => {
    const slip = acc("slip", { openingBalance: 500, openingDate: "0202-12-05" });
    const book = ledgerOf([slip], [entry("tea", "expense", "2026-12-06", 100, "slip")]);
    const points = balanceSeries([slip], book, null, "2026-12-09");
    expect(points.length).toBeLessThanOrEqual(802);
    expect(points[points.length - 1]).toEqual({ date: "2026-12-09", balance: 400 });
  });

  it("always ends on the total the page shows above it, whatever is in the book", () => {
    let seed = 7;
    const random = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    const day = (n: number) => `2026-${n < 30 ? "11" : "12"}-${String((n % 30) + 1).padStart(2, "0")}`; // 60 days, up to 30 December
    for (let round = 0; round < 40; round++) {
      const accounts = [0, 1, 2].slice(0, 1 + random(3)).map((i) => acc(`a${i}`, { openingBalance: random(100000) / 100, openingDate: day(random(50)) }));
      const any = () => accounts[random(accounts.length)].id;
      const book = ledgerOf(accounts,
        Array.from({ length: random(30) }, (_, i) => entry(`e${i}`, random(2) ? "income" : "expense", day(random(60)), (1 + random(500000)) / 100, any())),
        Array.from({ length: random(6) }, (_, i) => moved(`t${i}`, day(random(60)), (1 + random(90000)) / 100, any(), any())).filter((t) => t.fromId !== t.toId));
      const points = balanceSeries(accounts, book, null, "2026-12-30");
      expect(points[points.length - 1].balance).toBeCloseTo(totalBalance(accounts, accountFigures(accounts, book)), 6);
    }
  });
});

describe("what an account will hold after saving", () => {
  const dts = acc("dts", { openingBalance: 1000 }), cash = acc("cash");
  const next = (over: Partial<Movement>): Movement => ({ kind: "expense", date: "2026-12-10", amount: 250, accountId: "dts", ...over });

  it("a new expense, income and transfer", () => {
    expect(balanceAfter(dts, 1000, next({}))).toBe(750);
    expect(balanceAfter(dts, 1000, next({ kind: "income" }))).toBe(1250);
    const transfer = next({ kind: "transfer", toAccountId: "cash" });
    expect(balanceAfter(dts, 1000, transfer)).toBe(750);
    expect(balanceAfter(cash, 40, transfer)).toBe(290);
  });
  it("an edit takes back what the entry had done first, also when it moves to another account", () => {
    const before = next({ amount: 100 });
    expect(balanceAfter(dts, 900, next({ amount: 150 }), before)).toBe(850);
    expect(balanceAfter(dts, 900, next({ amount: 100, accountId: "cash" }), before)).toBe(1000);
    expect(balanceAfter(cash, 40, next({ amount: 100, accountId: "cash" }), before)).toBe(-60);
  });
  it("nothing before the account's first day, and no stray paise", () => {
    expect(balanceAfter(dts, 1000, next({ date: "2026-11-30" }))).toBe(1000);
    expect(balanceAfter(dts, 0.3, next({ amount: 0.1 }))).toBe(0.2);
  });
});

describe("the words and signs of a row", () => {
  const dts = acc("dts", { name: "DTS", salesLand: true }), cash = acc("cash", { name: "Cash", kind: "cash" });
  const names = (id: string | null | undefined) => (id === "dts" ? "DTS" : id === "cash" ? "Cash" : "No account");
  const ledger = buildLedger({
    accounts: [dts, cash],
    entries: [
      entry("own", "income", "2026-12-04", 900, "dts", { category: "Service income (not a sale in the app)", description: "Logo for a walk-in client" }),
      entry("plain", "expense", "2026-12-04", 900, "dts", { category: "Rent", description: "Rent" }),
    ],
    transfers: [moved("quiet", "2026-12-05", 300, "dts", "cash"), moved("noted", "2026-12-05", 300, "dts", "cash", "For petty cash")],
    leads: [{ id: "l1", displayName: "Shree · Stores", createdAt: ts("2026-12-06"), saleItems: [{ saleId: "l1_1", category: "poster", packageKey: "p", amount: 999, verificationStatus: "verified", submittedAt: ts("2026-12-06") }] } as unknown as Lead],
    payroll: [{ id: "p1", month: "2026-11", memberName: "Ravi", netSalary: 9000, paymentStatus: "completed", paidAt: ts("2026-12-07") } as unknown as PayrollLine],
  });
  const line = (find: (l: LedgerLine) => boolean) => ledger.find(find)!;
  const said = (l: LedgerLine) => [lineTitle(l, names), lineWhat(l, names)];

  it("says who first, then what for, and never the same thing twice", () => {
    expect(said(line((l) => l.key === "income#own"))).toEqual(["Logo for a walk-in client", "Service income"]);
    expect(said(line((l) => l.key === "expense#plain"))).toEqual(["Rent", ""]);
    expect(said(line((l) => l.key === "transfer#quiet"))).toEqual(["DTS → Cash", "Transfer"]);
    expect(said(line((l) => l.key === "transfer#noted"))).toEqual(["For petty cash", "DTS → Cash"]);
    expect(said(line((l) => l.source === "salary"))).toEqual(["Ravi", "Salary, Nov 2026"]);
    expect(lineTitle(line((l) => l.source === "sale"), names)).toBe("Shree · Stores");
  });
  it("a transfer has a sign only when one account is looked at", () => {
    const t = line((l) => l.key === "transfer#quiet");
    expect([signOf(t), signOf(t, "dts"), signOf(t, "cash"), signOf(t, "other")]).toEqual([0, -1, 1, 0]);
    expect([signOf(line((l) => l.key === "income#own")), signOf(line((l) => l.key === "expense#plain"))]).toEqual([1, -1]);
  });
  it("shortens a category's rule, never the whole name", () => {
    expect(shortCategory("Service income (not a sale in the app)")).toBe("Service income");
    expect(shortCategory("(misc)")).toBe("(misc)");
  });
});

describe("the categories of the add sheet", () => {
  it("the most used first, then the usual order, each once", () => {
    const used = (category: string, times: number, kind: "income" | "expense" = "expense") => Array.from({ length: times }, (_, i) => entry(`${category}${i}`, kind, "2026-12-04", 10, "dts", { category }));
    const entries = [...used("Rent", 1), ...used("Team outing", 2), ...used("Travel", 3), ...used("Interest", 9, "income")];
    const got = categoriesByUse(entries, "expense");
    expect(got.slice(0, 3)).toEqual(["Travel", "Team outing", "Rent"]);
    expect(got).not.toContain("Interest");
    expect([...got].sort()).toEqual([...new Set(knownCategories(entries, "expense"))].sort());
    expect(categoriesByUse([], "expense")).toEqual(knownCategories([], "expense"));
  });
});

describe("the dates shown", () => {
  const today = "2026-12-22";
  const period = (over: Partial<PeriodFilter>): PeriodFilter => ({ mode: "month", month: "2026-12", day: today, range: undefined, monthBasis: "cycle", ...over } as PeriodFilter);

  it("steps by a pay month or a day; a range and all time have no neighbour", () => {
    expect(stepPeriod(period({}), -1)).toMatchObject({ mode: "month", month: "2026-11", monthBasis: "cycle" });
    expect(stepPeriod(period({}), 1).month).toBe("2027-01");
    expect(stepPeriod(period({ mode: "day", day: "2027-01-01" }), -1).day).toBe("2026-12-31");
    expect(stepPeriod(period({ mode: "day", day: "2026-02-28" }), 1).day).toBe("2026-03-01");
    const all = period({ mode: "career" });
    expect(stepPeriod(all, 1)).toBe(all);
  });
  it("there is no next once today is inside", () => {
    expect(reachesToday(period({}), today)).toBe(true);
    expect(reachesToday(period({ month: "2026-11" }), today)).toBe(false); // 10 Nov – 9 Dec
    expect(reachesToday(period({ mode: "day" }), today)).toBe(true);
    expect(reachesToday(period({ mode: "day", day: "2026-12-21" }), today)).toBe(false);
    expect(reachesToday(period({ mode: "career" }), today)).toBe(true);
  });
  it("is written short; the year only when it is another one", () => {
    expect(periodTitle(period({}), today)).toBe("10 Dec – 9 Jan");
    expect(periodTitle(period({ month: "2025-03" }), today)).toBe("10 Mar – 9 Apr 2025");
    expect(periodTitle(period({ mode: "day", day: "2026-12-05" }), today)).toBe("5 Dec");
    expect(periodTitle(period({ mode: "career" }), today)).toBe("All time");
  });
  it("never calls two different periods the same: a range over New Year, and the same pay month a year ago", () => {
    const range = (from: string, to: string) => period({ mode: "range", range: { from: new Date(`${from}T00:00:00`), to: new Date(`${to}T00:00:00`) } });
    expect(periodTitle(range("2026-12-01", "2026-12-20"), today)).toBe("1 Dec – 20 Dec");
    expect(periodTitle(range("2025-12-12", "2026-12-22"), today)).toBe("12 Dec 2025 – 22 Dec");
    expect(periodTitle(range("2025-03-01", "2025-04-09"), today)).toBe("1 Mar – 9 Apr 2025");
    expect(periodTitle(range("2024-03-01", "2025-04-09"), today)).toBe("1 Mar 2024 – 9 Apr 2025");
    expect(periodTitle(range("2025-04-09", "2025-04-09"), today)).toBe("9 Apr 2025");
    expect(periodTitle(period({ month: "2025-12" }), today)).toBe("10 Dec 2025 – 9 Jan");
  });
  it("in January the running pay month still says no year, and the one before says its own", () => {
    expect(periodTitle(period({}), "2027-01-05")).toBe("10 Dec – 9 Jan");
    expect(periodTitle(period({ month: "2026-11" }), "2027-01-05")).toBe("10 Nov – 9 Dec 2026");
    expect(periodTitle(period({}), "2027-01-10")).toBe("10 Dec 2026 – 9 Jan");
  });
});

describe("a day's heading", () => {
  it("says the year only when it is not this one", () => {
    expect(["2026-12-22", "2026-12-21", "2026-12-12", "2025-12-12"].map((d) => dayHeading(d, "2026-12-22"))).toEqual(["Today", "Yesterday", "Sat, 12 Dec", "Fri, 12 Dec 2025"]);
    expect(dayHeading("2026-12-31", "2027-01-01")).toBe("Yesterday");
    expect(dayHeading("2026-12-30", "2027-01-01")).toBe("Wed, 30 Dec 2026");
    expect(dayHeading("", "2026-12-22")).toBe("No date");
  });
});

describe("typing an amount", () => {
  it.each([["125000", "1,25,000"], ["1234567.5", "12,34,567.5"], ["1000", "1,000"], ["999", "999"], ["-2500", "\u22122,500"], ["", ""], [".5", ".5"], ["12.", "12."]])("%s reads %s", (raw, shown) => expect(groupDigits(raw)).toBe(shown));
  it.each([["1,25,000", "125000"], ["₹ 1,475.505", "1475.50"], ["12a3", "123"], ["1.2.3", "1.23"], ["007", "7"], ["0", "0"], ["0.5", "0.5"], ["-500", "500"]])("%s is kept as %s", (typed, raw) => expect(cleanAmount(typed)).toBe(raw));
  it("a minus only where an overdraft is allowed", () => {
    expect([cleanAmount("-500", true), cleanAmount("\u2212500", true), cleanAmount("5-00", true)]).toEqual(["-500", "-500", "500"]);
  });
  it("what is shown always reads back as what was typed", () => {
    for (const raw of ["1", "12345", "1234567890", "100000.05", "-98765.4", "0.99"]) expect(cleanAmount(groupDigits(raw), true)).toBe(raw);
  });
  it("a longer figure asks for more room, and small paise for less", () => {
    expect(emsOf("₹1,00,000")).toBeGreaterThan(emsOf("₹99,999"));
    expect(emsOf("₹1,475.50", 0.6)).toBeLessThan(emsOf("₹1,475.50"));
  });
});

describe("the speed of a finger as it lifts", () => {
  /** A finger going at one speed (px per ms), an event every `step` ms. */
  const pull = (speed: number, ms: number, step = 8) => Array.from({ length: Math.floor(ms / step) + 1 }, (_, i) => ({ at: 1000 + i * step, pos: 300 + i * step * speed }));

  it("is the speed it really had, also when the last event hardly moved", () => {
    expect(liftSpeed(pull(-1.2, 160), 1160)).toBeCloseTo(-1.2, 5);
    const flick = pull(-1.2, 160);
    flick.push({ at: 1164, pos: flick[flick.length - 1].pos - 0.2 });
    expect(liftSpeed(flick, 1164)).toBeLessThan(-1);
  });
  it("counts the last tenth of a second only: slow first and quick at the end is a flick, the other way round is not", () => {
    const slow = pull(0.1, 400), quick = slow[slow.length - 1];
    const flick = [...slow, ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((i) => ({ at: quick.at + i * 8, pos: quick.pos + i * 8 * 1.5 }))];
    expect(liftSpeed(flick, quick.at + 104)).toBeCloseTo(1.5, 1);
    const calmed = [...pull(1.5, 200), ...pull(0.05, 120).map((p) => ({ at: p.at + 208, pos: p.pos + 300 }))];
    expect(liftSpeed(calmed, 1328)).toBeCloseTo(0.05, 2);
  });
  it("is nothing for a finger that came to rest before it lifted, for a tap, and without any event", () => {
    expect(liftSpeed(pull(2, 40), 1040 + 120)).toBe(0);
    expect(liftSpeed(pull(2, 40), 1040 + 5000)).toBe(0);
    expect(liftSpeed([{ at: 1000, pos: 300 }], 1080)).toBe(0);
    expect(liftSpeed([], 1080)).toBe(0);
  });
  it("still knows a quick flick when a busy phone sent only a few events", () => {
    expect(liftSpeed([{ at: 1000, pos: 300 }, { at: 1062, pos: 262 }, { at: 1125, pos: 224 }], 1130)).toBeLessThan(-0.5);
  });
});

describe("the charts", () => {
  it("the soft line goes through every day and never past it: no balance nobody held", () => {
    const ys = [40, 40, 12, 88, 87.5, 8, 8, 60, 61, 20];
    const path = softLine(ys.map((y, i) => ({ x: i * 11.111, y })));
    const curves = path.split("C").slice(1).map((c) => c.trim().split(/\s+/).map(Number));
    expect(curves).toHaveLength(ys.length - 1);
    curves.forEach(([, y1, , y2, , end], i) => {
      const from = ys[i], to = ys[i + 1];
      expect(end).toBeCloseTo(to, 1);
      for (let t = 0; t <= 1; t += 0.05) {
        const y = (1 - t) ** 3 * from + 3 * (1 - t) ** 2 * t * y1 + 3 * (1 - t) * t ** 2 * y2 + t ** 3 * end;
        expect(y).toBeGreaterThanOrEqual(Math.min(from, to) - 0.02);
        expect(y).toBeLessThanOrEqual(Math.max(from, to) + 0.02);
      }
    });
  });
  it("one day alone is not the same date written twice under the line", () => {
    // The year is written once it is not this year: the dates below are read in December 2026.
    vi.setSystemTime(new Date("2026-12-23T12:00:00"));
    const line = (...dates: string[]) => dates.map((date) => ({ date, balance: 1 }));
    expect(axisEnds(line("2026-12-10", "2026-12-10", "2026-12-22"), "2026-12-22")).toEqual(["10 Dec", "Today"]);
    expect(axisEnds(line("2026-11-10", "2026-11-10", "2026-12-09"), "2026-12-22")).toEqual(["10 Nov", "9 Dec"]);
    const firstDay = line("2026-12-22", "2026-12-22");
    expect(axisEnds(firstDay, "2026-12-22")).toEqual(["Start of day", "Now"]);
    expect(axisEnds(firstDay, "2026-12-23")).toEqual(["Start of day", "End of day"]);
    expect([0, 1].map((i) => dayName(firstDay, i, "2026-12-22"))).toEqual(["Start of 22 Dec", "Today"]);
    vi.useRealTimers();
  });
  it("the top of the bars is a round figure just above the tallest", () => {
    expect([niceTop(0), niceTop(76654), niceTop(25000), niceTop(100000), niceTop(7)]).toEqual([0, 80000, 30000, 100000, 8]);
    for (let n = 1; n < 1e8; n = n * 1.37 + 1) { expect(niceTop(n)).toBeGreaterThanOrEqual(n); expect(niceTop(n)).toBeLessThan(n * 1.51); }
  });
  it("a share is never rounded to nothing or to everything", () => {
    expect([0, 0.4, 1, 33.4, 99.6, 100].map(shareText)).toEqual(["0%", "under 1%", "1%", "33%", "over 99%", "100%"]);
  });
});

describe("colours", () => {
  /** WCAG contrast of white on a colour. */
  const white = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
  };
  const many = [...Array(5)].flatMap((_, i) => (["bank", "personal", "cash"] as const).map((kind) => acc(`${kind}${i}`, { kind, order: i })));

  it("white is readable on every card and every category", () => {
    for (const pair of accountSkins(many).values()) for (const hex of pair) expect(white(hex)).toBeGreaterThanOrEqual(4.5);
    for (const c of [...knownCategories([], "expense"), ...knownCategories([], "income"), "Salary", "Sales", "Transfer", "Team outing", "Diwali gifts", "బోనస్"]) expect(white(categoryLook(c).hue)).toBeGreaterThanOrEqual(3);
  });
  it("an account keeps its colour when another is archived, and a team's own category keeps its own", () => {
    const before = accountSkins(many), after = accountSkins(many.map((a) => (a.id === "bank0" ? { ...a, archived: true } : a)));
    for (const a of many) expect(after.get(a.id)).toEqual(before.get(a.id));
    expect(categoryLook("Team outing")).toEqual(categoryLook("Team outing"));
  });
});
