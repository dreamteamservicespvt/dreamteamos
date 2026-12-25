import { describe, expect, it } from "vitest";
import { isSum, press, sumInWords, totalOf, type PadKey } from "@/utils/amountSum";
import { sameToday, suggestionsFor } from "@/utils/moneySuggest";
import type { MoneyEntry } from "@/utils/moneyBook";

const keys = (s: string) => [...s].reduce((sum, k) => press(sum, k as PadKey), "");

describe("the amount as a small sum", () => {
  it("adds, takes away, and multiplies first", () => {
    expect(totalOf(keys("120+45"))).toBe("165");
    expect(totalOf(keys("3*20+15"))).toBe("75");
    expect(totalOf(keys("500-120-30"))).toBe("350");
    expect(totalOf(keys("10+2*3"))).toBe("16");
  });
  it("counts in paise", () => {
    expect(totalOf(keys("0.1+0.2"))).toBe("0.3");
    expect(totalOf(keys("2*82.55"))).toBe("165.1");
    expect(totalOf(keys("1.5*1.5"))).toBe("2.25");
  });
  it("a plain number stays as it was typed", () => {
    for (const n of ["", "0", "120", "82.", "82.50"]) { expect(isSum(n)).toBe(false); expect(totalOf(n)).toBe(n); }
  });
  it("a sign at the end waits, and a second sign takes its place", () => {
    expect(totalOf(keys("120+"))).toBe("120");
    expect(keys("120+-")).toBe("120-");
    expect(keys("+")).toBe("");
    expect(keys("82.+5")).toBe("82+5");
  });
  it("refuses a second point, a third paisa and a leading zero", () => {
    expect(keys("1.2.5")).toBe("1.25");
    expect(keys("1.257")).toBe("1.25");
    expect(keys("007")).toBe("7");
    expect(keys(".5")).toBe("0.5");
    expect(keys("12+.5")).toBe("12+0.5");
    expect(keys("12345678901")).toBe("123456789");
  });
  it("back takes one, clear takes all", () => {
    expect(press("120+4", "back")).toBe("120+");
    expect(press("", "back")).toBe("");
    expect(press("120+4", "clear")).toBe("");
  });
  it("can end below nothing, which the form refuses", () => expect(totalOf(keys("5-20"))).toBe("-15"));
  it("is read with the signs people know", () => expect(sumInWords("1200+3*20-5")).toBe("1200 + 3 × 20 \u2212 5"));
});

const e = (id: string, over: Partial<MoneyEntry>): MoneyEntry => ({ id, kind: "expense", date: "2026-12-20", category: "Travel", description: "Petrol", amount: 500, createdAtSec: 1, ...over });

describe("what was typed before", () => {
  const book = [
    e("1", { date: "2026-12-10", amount: 400, accountId: "bank" }), e("2", { amount: 500, accountId: "cash" }),
    e("3", { category: "Internet", description: "Jio Fiber", party: "Jio", amount: 999, date: "2026-12-05" }),
    e("4", { category: "Salaries", description: "Petta", amount: 9000 }), e("5", { kind: "income", description: "Petty refund" }),
    e("6", { category: "Pest control", description: "Pest control", amount: 700 }), e("7", { description: "Pens", category: "Office", date: "2026-01-02" }),
  ];
  it("offers what begins like it, with the last time's amount, account and category", () => {
    const got = suggestionsFor(book, "expense", "description", "pe", "2026-12-25");
    expect(got.map((s) => s.description)).toEqual(["Petrol", "Pens"]);
    expect(got[0]).toMatchObject({ amount: 500, accountId: "cash", category: "Travel", times: 2 });
  });
  it("finds a later word, not the middle of one", () => {
    expect(suggestionsFor(book, "expense", "description", "fib", "2026-12-25")).toHaveLength(1);
    expect(suggestionsFor(book, "expense", "description", "iber", "2026-12-25")).toHaveLength(0);
  });
  it("nothing typed: only what is still in use, the commonest first", () => {
    expect(suggestionsFor(book, "expense", "description", "", "2026-12-25").map((s) => s.description)).toEqual(["Petrol", "Jio Fiber"]);
  });
  it("does not offer what stands there already", () => expect(suggestionsFor(book, "expense", "description", "Petrol", "2026-12-25")).toHaveLength(0));
  it("goes by the name in the other field", () => expect(suggestionsFor(book, "expense", "party", "ji", "2026-12-25")[0]).toMatchObject({ party: "Jio", description: "Jio Fiber" }));
});

describe("the same in the book today", () => {
  const book = [e("1", { date: "2026-12-25", amount: 120, category: "Tea" })];
  it("is found by day, kind and amount, and by category once one is chosen", () => {
    expect(sameToday(book, { kind: "expense", date: "2026-12-25", amount: 120, category: "" })?.id).toBe("1");
    expect(sameToday(book, { kind: "expense", date: "2026-12-25", amount: 120, category: "Tea" })?.id).toBe("1");
    expect(sameToday(book, { kind: "expense", date: "2026-12-25", amount: 120, category: "Travel" })).toBeUndefined();
    expect(sameToday(book, { kind: "income", date: "2026-12-25", amount: 120, category: "" })).toBeUndefined();
    expect(sameToday(book, { kind: "expense", date: "2026-12-25", amount: 0, category: "" })).toBeUndefined();
  });
});
