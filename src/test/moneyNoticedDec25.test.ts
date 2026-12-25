import { describe, expect, it } from "vitest";
import type { LedgerLine } from "@/utils/moneyAccounts";
import { EVERY_FEELING } from "@/utils/nidhiFeelings";
import { standingsOf } from "@/utils/moneyLent";
import { noticesOf, type NoticeBook } from "@/utils/moneyNotice";

/** "Nidhi noticed" (2026-12-25, night): what is said, and above all when nothing is. */
let n = 0;
const line = (date: string, amount: number, over: Partial<LedgerLine> & { party?: string } = {}): LedgerLine => {
  const key = `expense#${++n}`, l = { key, source: "entry", kind: "expense", date, amount, accountId: "cash", category: "Food", description: "Lunch", auto: false, createdAtSec: 0, ...over } as LedgerLine;
  return { ...l, entry: l.auto || l.kind === "transfer" ? undefined : ({ id: key, kind: l.kind, date, amount, category: l.category, description: l.description, party: over.party ?? null } as unknown as LedgerLine["entry"]) };
};
const TODAY = "2026-12-25";
const book = (lines: LedgerLine[], over: Partial<NoticeBook> = {}): NoticeBook => ({
  lines, accounts: [{ id: "cash", name: "Cash", kind: "cash", archived: false, openingDate: "2026-08-01" }, { id: "bank", name: "Bank", kind: "bank", archived: false, openingDate: "2026-08-01" }] as NoticeBook["accounts"],
  figures: new Map([["cash", { balance: 50_000 }], ["bank", { balance: 90_000 }]]), today: TODAY, from: "2026-12-09", since: "2026-08-01", budgeted: [], ...over,
});
const titles = (b: NoticeBook) => noticesOf(b).map((x) => x.title);

describe("what Nidhi noticed", () => {
  it("nothing in an ordinary book, and nothing in an empty one", () => {
    expect(noticesOf(book([]))).toEqual([]);
    expect(noticesOf(book([line(TODAY, 120), line("2026-12-24", 80), line("2026-12-23", 95)]))).toEqual([]);
  });

  it("money that has been with somebody for a month, once in thirty days; not a fresh loan, one that moves, or one that is even", () => {
    const loan = (date: string, amount: number, name: string, way: "gave" | "got" = "gave") => ({ id: `t${++n}`, date, amount, note: "", createdAtSec: 0, fromId: way === "gave" ? "cash" : `with:${name}`, toId: way === "gave" ? `with:${name}` : "cash" }) as never;
    const said = (...all: never[]) => noticesOf(book([], { standings: standingsOf(all) }));
    const [x, ...more] = said(loan("2026-11-10", 2000, "Ravi"), loan("2026-11-01", 500, "Asha"));
    expect(more).toEqual([]);
    expect(x).toMatchObject({ title: "Ravi still has ₹2,000", text: "Open since 10 Nov, 45 days. A reminder is ready to send.", go: { to: "person", key: "ravi" } });
    expect(said(loan("2026-10-10", 2000, "Ravi"))[0].id).not.toBe(x.id);
    expect(said(loan("2025-12-01", 700, "Asha", "got"))[0]).toMatchObject({ title: "You still owe Asha ₹700", text: "Open since 1 Dec 2025, 389 days." });
    expect(said(loan("2026-11-26", 2000, "Ravi"))).toEqual([]);
    expect(said(loan("2026-10-01", 2000, "Ravi"), loan("2026-12-15", 500, "Ravi", "got"))).toEqual([]);
    expect(said(loan("2026-10-01", 2000, "Ravi"), loan("2026-11-01", 2000, "Ravi", "got"))).toEqual([]);
  });

  it("the same payment written twice on one day, with both entries behind it", () => {
    const a = line("2026-12-24", 2500, { description: "Office rent", category: "Rent", party: "Ravi" }), b = line("2026-12-24", 2500, { description: "office  rent", category: "Rent", party: "ravi" });
    const [x] = noticesOf(book([a, b, line(TODAY, 100)]));
    expect(x).toMatchObject({ title: "Written twice?", go: { to: "lines", keys: [a.key, b.key] } });
    expect(x.text).toContain("is there twice yesterday");
  });
  it("not when that is usual, small, older than three days, to somebody else, out of another account or automatic", () => {
    const pair = (day: string, amount: number, first = {}, second = first) => [line(day, amount, first), line(day, amount, second)];
    expect(titles(book([...pair(TODAY, 60), ...pair("2026-12-20", 60)]))).toEqual([]);
    expect(titles(book(pair(TODAY, 20)))).toEqual([]);
    expect(titles(book(pair("2026-12-21", 500)))).toEqual([]);
    expect(titles(book(pair(TODAY, 500, { party: "Ravi" }, { party: "Asha" })))).toEqual([]);
    expect(titles(book(pair(TODAY, 500, { accountId: "bank" }, { accountId: "cash" })))).toEqual([]);
    expect(titles(book(pair(TODAY, 500, { auto: true, source: "salary" })))).toEqual([]);
  });

  it("an account below zero; not one that is archived or was never started", () => {
    const figures = new Map([["cash", { balance: -350 }], ["bank", { balance: 0 }]]);
    expect(noticesOf(book([], { figures }))[0]).toMatchObject({ title: "Cash is below zero", go: { to: "account", id: "cash" } });
    expect(noticesOf(book([], { figures, accounts: [{ id: "cash", name: "Cash", kind: "cash", archived: true, openingDate: "2026-08-01" }] as NoticeBook["accounts"] }))).toEqual([]);
    expect(noticesOf(book([], { figures, accounts: [{ id: "cash", name: "Cash", kind: "cash", archived: false, openingDate: "" }] as NoticeBook["accounts"] }))).toEqual([]);
  });

  it("cash that will not last, at the pace of two weeks", () => {
    const days = ["12", "14", "16", "18", "20", "22", "24"].map((d, i) => line(`2026-12-${d}`, 1000, { description: `Thing ${i}` }));
    const [x] = noticesOf(book(days, { figures: new Map([["cash", { balance: 1200 }]]) }));
    expect(x.title).toBe("Cash will not last long");
    expect(x.text).toMatch(/1,200 is left\. About .*500 goes out a day, so it is enough for about 2 days\./);
    expect(titles(book(days, { figures: new Map([["cash", { balance: 2600 }]]) }))).toEqual([]);
    expect(titles(book(days.slice(0, 4), { figures: new Map([["cash", { balance: 1200 }]]) }))).toEqual([]);
  });

  it("a bill that costs more than it did both times before", () => {
    const net = (date: string, amount: number) => line(date, amount, { description: "Internet", category: "Internet", accountId: "bank" });
    const [x] = noticesOf(book([net("2026-10-20", 799), net("2026-11-20", 799), net("2026-12-21", 999)]));
    expect(x.title).toBe("Internet costs more now");
    expect(x.text).toContain("200 more");
    expect(titles(book([net("2026-10-20", 700), net("2026-11-20", 799), net("2026-12-21", 999)]))).toEqual([]); // it was never the same
    expect(titles(book([net("2026-12-19", 799), net("2026-12-20", 799), net("2026-12-21", 999)]))).toEqual([]); // not a monthly thing
    expect(titles(book([net("2026-10-20", 799), net("2026-11-20", 799), net("2026-12-10", 999)]))).toEqual([]); // old news
  });

  it("more, or less, on a category than by the same day of the months before", () => {
    const month = (from: number, m: string, each: number, category = "Petrol") => [0, 3, 6, 9].map((d) => line(`2026-${m}-${String(from + d).padStart(2, "0")}`, each, { category, description: `x${m}${d}`, accountId: "bank" }));
    const usual = [...month(9, "09", 300), ...month(9, "10", 300), ...month(9, "11", 300)];
    const up = noticesOf(book([...usual, ...month(9, "12", 600)]));
    expect(up).toHaveLength(1);
    expect(up[0]).toMatchObject({ title: "More on Petrol this time", go: { to: "category", category: "Petrol" } });
    expect(up[0].good).toBeUndefined();
    expect(noticesOf(book([...usual, ...month(9, "12", 100)]))[0]).toMatchObject({ title: "Less on Petrol. Well done!", good: true });
    expect(titles(book([...usual, ...month(9, "12", 600)], { budgeted: ["Petrol"] }))).toEqual([]); // its budget says it
    expect(titles(book([...usual, ...month(9, "12", 600)], { since: "2026-11-01" }))).toEqual([]); // one earlier month proves nothing
    expect(titles(book([...usual, ...month(9, "12", 330)]))).toEqual([]);
  });

  it("a book written daily that has been silent; never one that is used now and then", () => {
    const daily = Array.from({ length: 9 }, (_, i) => line(`2026-12-${String(13 + i).padStart(2, "0")}`, 100 + i, { description: `d${i}`, accountId: "bank" }));
    expect(noticesOf(book(daily))[0]).toMatchObject({ title: "Nothing written for 4 days", go: { to: "talk" } });
    expect(titles(book([...daily, line(TODAY, 77)]))).toEqual([]);
    expect(titles(book(daily.slice(6)))).toEqual([]);
  });

  it("more has come in than in the whole month before", () => {
    const came = (date: string, amount: number) => line(date, amount, { kind: "income", auto: true, source: "sale", category: "Sales" });
    expect(noticesOf(book([came("2026-11-20", 40_000), came("2026-12-20", 41_000)]))[0]).toMatchObject({ title: "A better month already", good: true, go: { to: "income" } });
    expect(titles(book([came("2026-11-20", 40_000), came("2026-12-20", 40_000)]))).toEqual([]);
    expect(titles(book([came("2026-12-20", 40_000)]))).toEqual([]);
  });

  it("the pressing ones first, each with a face she has, and none twice", () => {
    const found = noticesOf(book([line(TODAY, 500), line(TODAY, 500)], { figures: new Map([["cash", { balance: -1 }]]) }));
    expect(found.map((x) => x.title)).toEqual(["Written twice?", "Cash is below zero"]);
    expect(new Set(found.map((x) => x.id)).size).toBe(2);
    for (const x of found) for (const f of x.feels) expect(EVERY_FEELING).toContain(f);
  });
});
