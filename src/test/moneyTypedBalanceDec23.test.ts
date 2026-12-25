process.env.TZ = "Asia/Kolkata";

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Lead, SaleDetail } from "@/types";
import type { PayrollLine } from "@/types/payroll";
import type { AccountInput, MoneyAccount, MoneyRecords } from "@/utils/moneyAccounts";

/**
 * The number somebody types is the balance, and nothing about the hours before it can move it afterwards (2026-12-23). Before, the app kept
 * "typed less what moved today" and counted today's lines on top: a line of that morning corrected at noon moved the balance that was typed at ten.
 * And typing it again took every older entry off the page.
 */

vi.mock("firebase/firestore", async () => import("./memoryFirestore"));
vi.mock("@/services/firebase", () => ({ db: {}, auth: {} }));

const mem = await import("./memoryFirestore");
const { addAccount, addTransfer, saveAccounts, setAccountArchived, setInside, updateAccount } = await import("@/services/moneyAccounts");
const { accountFigures, balanceAfter, balanceSeries, booksStart, buildLedger, entryLine, isCounted, ledgerTotals, toMoneyAccount, toTransfer, totalBalance } = await import("@/utils/moneyAccounts");
const { heldOn } = await import("@/utils/moneyCheck");
const { toMoneyEntry } = await import("@/utils/moneyBook");

const D22 = "2026-12-22", D23 = "2026-12-23", D24 = "2026-12-24", D26 = "2026-12-26";
const ts = (day: string, time = "09:00:00") => ({ seconds: Math.floor(new Date(`${day}T${time}`).getTime() / 1000) });
const lead = (id: string, day: string, amount: number, over: Partial<SaleDetail> = {}): Lead => ({
  id, displayName: `Client ${id}`, assignedTo: "s1", createdAt: ts(day),
  saleItems: [{ saleId: `${id}_1`, category: "poster", packageKey: "p", amount, verificationStatus: "verified", submittedAt: ts(day), ...over }],
}) as unknown as Lead;
const waits: Partial<SaleDetail> = { verificationStatus: "pending" }, inCash: Partial<SaleDetail> = { ...waits, paidBy: "cash" };
const salary = (id: string, day: string, netSalary: number) => ({ id, month: "2026-11", memberName: "Ravi", netSalary, paymentStatus: "completed", paidAt: ts(day) }) as unknown as PayrollLine;
const spent = (id: string, day: string, amount: number, accountId: string) => toMoneyEntry("expense", id, { date: day, amount, category: "Office", description: id, accountId });
const book = (over: Partial<MoneyRecords> = {}): MoneyRecords => ({ entries: [], transfers: [], leads: [], payroll: [], ...over });
const approved = (records: MoneyRecords): MoneyRecords => ({ ...records, leads: records.leads.map((l) => ({ ...l, saleItems: l.saleItems!.map((s) => ({ ...s, verificationStatus: "verified" as const })) })) });

const all = (): MoneyAccount[] => mem.__all("money_accounts").map((d) => toMoneyAccount(d.id, d)).sort((a, b) => a.order - b.order);
const the = (name: string) => all().find((a) => a.name === name)!;
const lines = (records: MoneyRecords) => buildLedger({ ...records, accounts: all() }).filter((l) => isCounted(l, all()));
const held = (records: MoneyRecords): Record<string, number> => {
  const figures = accountFigures(all(), lines(records));
  return Object.fromEntries(all().map((a) => [a.name, figures.get(a.id)!.balance]));
};
const shown = (records: MoneyRecords) => lines(records).map((l) => l.key).sort();

const input = (over: Partial<AccountInput> = {}): AccountInput => ({ name: "DTS", kind: "bank", openingBalance: 50000, openingDate: D23, salesLand: true, asOfNow: true, ...over });
const add = (over: Partial<AccountInput>, records = book(), today = D23, id = String(over.name ?? "DTS").toLowerCase()) => addAccount(input({ openingDate: today, ...over }), "u1", today, all(), records, id);
const retype = (name: string, openingBalance: number, day: string, records: MoneyRecords, over: Partial<AccountInput> = {}) => {
  const a = the(name);
  return updateAccount(a, { name: a.name, kind: a.kind, salesLand: a.salesLand, openingBalance, openingDate: day, asOfNow: true, ...over }, "u1", day, all(), records);
};

beforeEach(() => mem.__reset());

describe("the typed balance does not move with the hours before it", () => {
  const tea = (amount: number, day = D23) => book({ entries: [spent("tea", day, amount, "dts")] });

  it("a line of that morning is in the list and in the day's sums, and the balance is the number that was typed", async () => {
    await add({}, tea(60));
    expect(the("DTS")).toMatchObject({ openingBalance: 50000, since: D23, inside: ["expense#tea"] });
    expect(held(tea(60))).toEqual({ DTS: 50000 });
    expect(shown(tea(60))).toEqual(["expense#tea"]);
    expect(ledgerTotals(lines(tea(60))).expense).toBe(60);
    expect(accountFigures(all(), lines(tea(60))).get("dts")).toMatchObject({ outflow: 60 });
  });

  it("corrected or deleted later, it moves nothing; dated to a later day it counts from there", async () => {
    await add({}, tea(60));
    expect(held(tea(600))).toEqual({ DTS: 50000 });
    expect(held(book())).toEqual({ DTS: 50000 });
    expect(held(tea(60, D24))).toEqual({ DTS: 49940 });
  });

  it("put into the right account later, it still moves neither: both were read off after it", async () => {
    await add({}, tea(60));
    await add({ name: "Cash", kind: "cash", openingBalance: 500, salesLand: false }, tea(60));
    expect(held(book({ entries: [spent("tea", D23, 60, "cash")] }))).toEqual({ DTS: 50000, Cash: 500 });
  });

  it("what the balance was that morning is worked back from it", async () => {
    await add({}, tea(60));
    const after = book({ entries: [...tea(60).entries, spent("rent", D24, 1000, "dts")] });
    expect(balanceSeries(all(), lines(after), null, D24)).toEqual([{ date: D23, balance: 50060 }, { date: D23, balance: 50000 }, { date: D24, balance: 49000 }]);
    expect(heldOn(the("DTS"), lines(after), D23)).toBe(50000);
  });

  it("only somebody who was there knows whether a line entered later was paid before: it can be said, and taken back", async () => {
    await add({});
    expect(held(tea(60))).toEqual({ DTS: 49940 });
    await setInside("expense#tea", true, [the("DTS")], "u1");
    expect(held(tea(60))).toEqual({ DTS: 50000 });
    await setInside("expense#tea", false, [the("DTS")], "u1");
    expect(held(tea(60))).toEqual({ DTS: 49940 });
  });

  it("the form says what the account will hold, also when it says the balance held it already", async () => {
    await add({}, tea(60));
    const dts = the("DTS"), before = entryLine(tea(60).entries[0]), next = { ...before, amount: 600 };
    expect(balanceAfter(dts, 50000, next, before)).toBe(50000);
    expect(balanceAfter(dts, 50000, { ...next, key: "new" }, undefined)).toBe(49400);
    expect(balanceAfter(dts, 50000, { ...next, key: "new" }, undefined, { ...dts, inside: ["new"] })).toBe(50000);
    expect(balanceAfter(dts, 50000, next, before, { ...dts, inside: [] })).toBe(49400);
  });
});

describe("typed again on a later day", () => {
  const month = book({
    leads: [lead("a", D24, 2000)], payroll: [salary("p", D24, 5000)],
    entries: [spent("before", D22, 10, "dts"), spent("rent", D24, 1000, "dts")],
  });

  it("the balance is the new number, and the month's entries stay on the page", async () => {
    await add({});
    expect(held(month)).toEqual({ DTS: 46000 });
    await retype("DTS", 45000, D26, month);
    expect(the("DTS")).toMatchObject({ since: D23, openingDate: D26, openingBalance: 45000 });
    expect(held(month)).toEqual({ DTS: 45000 });
    expect(shown(month)).toEqual(["a_1#opening", "expense#rent", "salary#p"]);
    expect(booksStart(all())).toBe(D23);
    const later = book({ ...month, entries: [...month.entries, spent("tea", D26, 40, "dts")] });
    expect(held(later)).toEqual({ DTS: 44960 });
    // The line of the balance still goes back to the first day, worked back from what is known now.
    expect(balanceSeries(all(), lines(later), null, D26)[0]).toEqual({ date: D23, balance: 49000 });
  });

  it("an account of the first hours of 23 Dec, which has no `since` yet, keeps its entries too", async () => {
    mem.__seed("money_accounts/dts", { name: "DTS", kind: "bank", openingBalance: 50000, openingDate: D23, salesLand: true, archived: false, order: 1, inside: [] });
    await retype("DTS", 45000, D26, month);
    expect(shown(month)).toEqual(["a_1#opening", "expense#rent", "salary#p"]);
  });

  it("counted from an earlier day by hand: the book is longer, and every line of that day counts", async () => {
    await add({});
    await retype("DTS", 100, D22, month, { asOfNow: false });
    expect(the("DTS")).toMatchObject({ since: D22, inside: [] });
    expect(held(month)).toEqual({ DTS: 100 - 10 + 2000 - 1000 - 5000 });
  });
});

describe("what waits for approval", () => {
  it("cash of an older day was not in the box that was counted: it comes in when it is approved", async () => {
    const records = book({ leads: [lead("old", D22, 800, inCash), lead("bank", D22, 900, waits)] });
    await add({}, records);
    await add({ name: "Cash", kind: "cash", openingBalance: 500, salesLand: false }, records);
    expect(the("Cash").outside).toEqual(["old_1#opening"]);
    expect(held(records)).toEqual({ DTS: 50000, Cash: 500 });
    // The bank payment of that day was in the bank when its balance was read.
    expect(held(approved(records))).toEqual({ DTS: 50000, Cash: 1300 });
    expect(shown(approved(records))).toEqual(["old_1#opening"]);
    expect(accountFigures(all(), lines(approved(records))).get("cash")).toMatchObject({ balance: 1300, inflow: 800 });
  });

  it("once it is approved, the box counted again holds it: the sale stays in the list and the new number is the balance (2026-12-26)", async () => {
    const records = book({ leads: [lead("old", D22, 800, inCash), lead("older", "2026-12-01", 70, inCash)] });
    await add({ name: "Cash", kind: "cash", openingBalance: 500 }, records);
    const one = book({ leads: [approved(records).leads[0], records.leads[1]] });
    expect(held(one)).toEqual({ Cash: 1300 });
    await retype("Cash", 1250, D24, one);
    expect(the("Cash")).toMatchObject({ inside: ["old_1#opening"] });
    expect(held(one)).toEqual({ Cash: 1250 });
    expect(shown(one)).toEqual(["old_1#opening"]);
    // The other one still waited, and its cash comes in after both of the balances.
    expect(held(approved(records))).toEqual({ Cash: 1320 });
    await retype("Cash", 1300, D26, approved(records));
    expect(held(approved(records))).toEqual({ Cash: 1300 });
    expect(shown(approved(records))).toEqual(["old_1#opening", "older_1#opening"]);
    // A new name, or the balance put right for the same day, takes neither of them out.
    const cash = the("Cash");
    await updateAccount(cash, { name: "Box", kind: "cash", openingBalance: 1300, openingDate: D26, salesLand: true }, "u1", D26, all(), approved(records));
    expect(held(approved(records))).toEqual({ Box: 1300 });
  });

  it("the same when the box is counted for the start of a day by hand", async () => {
    const records = book({ leads: [lead("old", "2026-12-20", 800, inCash)] });
    await add({ name: "Cash", kind: "cash", openingBalance: 500, openingDate: D22, asOfNow: false }, records);
    expect(held(approved(records))).toEqual({ Cash: 1300 });
  });

  it("another account takes the sales while a payment waits: the money stays where the client paid it", async () => {
    const records = book({ leads: [lead("paid", D24, 1500, waits), lead("cash", D24, 70, inCash)] });
    await add({}); await add({ name: "Nova", openingBalance: 100, salesLand: false });
    const nova = the("Nova");
    await updateAccount(nova, { name: "Nova", kind: "bank", openingBalance: 100, openingDate: D23, salesLand: true }, "u1", D26, all(), records);
    expect(the("DTS").holds).toEqual(["paid_1#opening"]);
    // Cash has not changed hands yet, so it goes the new way.
    expect(held(approved(records))).toEqual({ DTS: 51500, Nova: 170 });
  });
});

describe("an account that is not used any more", () => {
  const records = book({ entries: [spent("old rent", D24, 1000, "old"), spent("tea", D24, 50, "dts")] });
  it("leaves the total, and its entries stay in the list and in the sums", async () => {
    await add({}); await add({ name: "Old", openingBalance: 3000, salesLand: false });
    await setAccountArchived(the("Old"), true, all(), records);
    expect(shown(records)).toEqual(["expense#old rent", "expense#tea"]);
    expect(ledgerTotals(lines(records)).expense).toBe(1050);
    expect(totalBalance(all(), accountFigures(all(), lines(records)))).toBe(49950);
  });
  it("only as far back as the books that are used: a trial account of last summer brings nothing with it", async () => {
    mem.__seed("money_accounts/trial", { name: "Trial", kind: "bank", openingBalance: 1, openingDate: "2026-06-01", salesLand: false, archived: true, order: 9 });
    await add({});
    const old = book({ entries: [spent("summer", "2026-07-01", 5, "trial"), spent("later", D24, 6, "trial")] });
    expect(shown(old)).toEqual(["expense#later"]);
  });
  it("with every account archived the list is whole again, as before the first one", async () => {
    await add({}); await setAccountArchived(the("DTS"), true, all(), records);
    expect(shown(book({ entries: [spent("summer", "2026-07-01", 5, "x")] }))).toEqual(["expense#summer"]);
  });
});

describe("small things that add up", () => {
  it("a salary is whole rupees, as Pay Salary transfers it", async () => {
    await add({});
    expect(held(book({ payroll: [salary("p", D24, 18333.33)] }))).toEqual({ DTS: 50000 - 18333 });
  });
  it("a transfer made before one of its accounts was typed moves only the other", async () => {
    await add({}); await add({ name: "Cash", kind: "cash", openingBalance: 500, salesLand: false });
    await addTransfer({ date: D24, amount: 200, fromId: "dts", toId: "cash" }, "u1", D24, "t1");
    const records = book({ transfers: mem.__all("money_transfers").map((d) => toTransfer(d.id, d)) });
    await retype("Cash", 700, D26, records);
    expect(held(records)).toEqual({ DTS: 49800, Cash: 700 });
  });
  it("several balances at once are one change", async () => {
    const records = book({ entries: [spent("tea", D23, 60, "cash")] });
    await saveAccounts([
      { id: "bank", input: input({ name: "DTS bank" }) }, { id: "cash", input: input({ name: "Cash", kind: "cash", openingBalance: 900, salesLand: false }) },
    ], "u1", D23, [], records);
    expect(held(records)).toEqual({ "DTS bank": 50000, Cash: 900 });
  });
});
