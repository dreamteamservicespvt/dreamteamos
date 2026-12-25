import { describe, expect, it } from "vitest";
import { addUp, endName, lentReminder, lentTotals, loanEffect, loanOf, loanTransfer, OUTSIDE, personOf, standingsOf, standingWords, whyNoLoan, withPerson } from "@/utils/moneyLent";
import type { Transfer } from "@/utils/moneyAccounts";

let n = 0;
const t = (over: Partial<Transfer>): Transfer => ({ id: `t${++n}`, date: "2026-12-20", amount: 100, fromId: "cash", toId: withPerson("Ravi"), note: "", createdAtSec: n, ...over } as Transfer);

describe("Given and owed", () => {
  it("knows a person from an account", () => {
    expect(personOf(withPerson("  Ravi   Kumar "))).toBe("Ravi Kumar");
    expect(personOf("cash")).toBe("");
    expect(personOf(null)).toBe("");
    expect(endName("cash")).toBe("");
    expect(endName(OUTSIDE)).toBe("No account");
    expect(loanOf({ accountId: "cash", toAccountId: "dts" })).toBeNull();
  });
  it("reads which way the money went, and through which account", () => {
    expect(loanOf({ accountId: "cash", toAccountId: "with:Ravi" })).toMatchObject({ name: "Ravi", way: "gave", accountId: "cash" });
    expect(loanOf({ accountId: "with:Ravi", toAccountId: "dts" })).toMatchObject({ name: "Ravi", way: "got", accountId: "dts" });
    expect(loanOf({ accountId: OUTSIDE, toAccountId: "with:Ravi" })).toMatchObject({ way: "gave", accountId: null });
  });
  it("writes a loan as a transfer and reads the same back", () => {
    for (const way of ["gave", "got"] as const) for (const accountId of ["cash", null]) {
      const w = loanTransfer({ way, name: "Ravi", amount: 5, date: "2026-12-20", accountId });
      expect(loanOf({ accountId: w.fromId, toAccountId: w.toId })).toMatchObject({ way, name: "Ravi", accountId });
    }
  });
  it("puts one person together however the name is written, to the paisa", () => {
    const [s, ...more] = standingsOf([
      t({ amount: 0.1, date: "2026-12-01" }), t({ amount: 0.2, toId: "with:RAVI", date: "2026-12-02" }),
      t({ amount: 0.1, fromId: "with:Ravi", toId: "cash", date: "2026-12-03" }), t({ fromId: "cash", toId: "dts" }),
    ]);
    expect(more).toEqual([]);
    expect(s).toMatchObject({ name: "Ravi", net: 0.2, gave: 0.3, got: 0.1, since: "2026-12-01", last: "2026-12-03" });
    expect(s.lines.map((l) => l.t.date)).toEqual(["2026-12-03", "2026-12-02", "2026-12-01"]);
  });
  it("counts the days of a debt from the first entry after everything was even", () => {
    const [s] = standingsOf([t({ date: "2026-10-01" }), t({ fromId: "with:Ravi", toId: "cash", date: "2026-10-09" }), t({ date: "2026-12-05", amount: 40 }), t({ date: "2026-12-09", amount: 1 })]);
    expect(s).toMatchObject({ net: 41, since: "2026-12-05" });
  });
  it("puts the most open first, the settled last, and adds both sides apart", () => {
    const all = standingsOf([
      t({ toId: "with:Even" }), t({ fromId: "with:Even", toId: "cash" }),
      t({ toId: "with:Small", amount: 50 }), t({ fromId: "with:Bank uncle", toId: "dts", amount: 9000 }), t({ toId: "with:Sita", amount: 700 }),
    ]);
    expect(all.map((s) => s.name)).toEqual(["Bank uncle", "Sita", "Small", "Even"]);
    expect(lentTotals(all)).toEqual({ owed: 750, owe: 9000 });
    expect(lentTotals([])).toEqual({ owed: 0, owe: 0 });
  });
  it("asks for a name it can keep", () => {
    expect(whyNoLoan({ name: "  " })).toMatch(/name/);
    expect(whyNoLoan({ name: "x".repeat(36) })).toMatch(/35/);
    expect(whyNoLoan({ name: "x".repeat(35) })).toBeNull();
    expect(withPerson("x".repeat(35)).length).toBe(40);
  });
  it("says how it stands, before and after an entry, to the paisa", () => {
    expect([standingWords("Ravi", 5, "\u20B95"), standingWords("Ravi", -5, "\u20B95"), standingWords("Ravi", 0, "\u20B90")]).toEqual(["Ravi owes you \u20B95", "you owe Ravi \u20B95", "you and Ravi are even"]);
    expect(addUp(0.1, loanEffect("gave", 0.2))).toBe(0.3);
    expect(addUp(0.3, loanEffect("got", 0.3))).toBe(0);
    expect(lentReminder("Ravi", "\u20B9500", "3 Dec")).toBe("Hi Ravi, a small reminder: \u20B9500 is still open between us, since 3 Dec. Please send it when you can. Thank you!");
  });
});
