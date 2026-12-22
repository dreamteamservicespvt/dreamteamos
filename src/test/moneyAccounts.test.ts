import { describe, it, expect } from "vitest";
import {
  accountFigures, buildLedger, byPerson, ledgerTotals, saleLines, salaryLines, salesAccountOf, totalBalance, touchesAccount,
  validateAccount, validateTransfer, type MoneyAccount, type Transfer,
} from "@/utils/moneyAccounts";
import type { MoneyEntry } from "@/utils/moneyBook";
import type { Lead } from "@/types";
import type { PayrollLine } from "@/types/payroll";

const acc = (id: string, over: Partial<MoneyAccount> = {}): MoneyAccount => ({
  id, name: id, kind: "bank", openingBalance: 0, openingDate: "2026-12-01", salesLand: false, archived: false, order: 0, ...over,
});
const ts = (day: string) => ({ seconds: Math.floor(new Date(`${day}T12:00:00`).getTime() / 1000) });
const entry = (id: string, kind: "income" | "expense", date: string, amount: number, accountId?: string, addedBy = "u1"): MoneyEntry =>
  ({ id, kind, date, category: "Rent", description: id, amount, accountId, addedBy, createdAtSec: 0 });
const lead = (id: string, day: string, amount: number, status: string, extra: object = {}): Lead => ({
  id, displayName: "Shree Stores", createdAt: ts(day),
  saleItems: [{ saleId: `${id}_1`, category: "poster", packageKey: "p", amount, verificationStatus: status, submittedAt: ts(day), ...extra }],
} as unknown as Lead);
const paid = (id: string, day: string, net: number, status = "completed"): PayrollLine =>
  ({ id, month: "2026-12", memberName: "Ravi", netSalary: net, paymentStatus: status, paidAt: ts(day) } as unknown as PayrollLine);

describe("balances", () => {
  const dts = acc("dts", { openingBalance: 100000, salesLand: true });
  const cash = acc("cash", { kind: "cash", openingBalance: 5000 });
  const me = acc("me", { kind: "personal", openingBalance: 0 });
  const accounts = [dts, cash, me];

  it("opening + income - expense per account, an older entry in no balance", () => {
    const ledger = buildLedger({
      accounts, leads: [], payroll: [],
      entries: [entry("a", "income", "2026-12-05", 2000, "dts"), entry("b", "expense", "2026-12-06", 500, "cash"), entry("c", "expense", "2026-12-06", 300)],
      transfers: [],
    });
    const f = accountFigures(accounts, ledger);
    expect(f.get("dts")!.balance).toBe(102000);
    expect(f.get("cash")!.balance).toBe(4500);
    expect(f.get("me")!.balance).toBe(0);
    expect(totalBalance(accounts, f)).toBe(106500);
    expect(ledgerTotals(ledger)).toMatchObject({ income: 2000, expense: 800, net: 1200 });
  });

  it("ignores a line dated before the account's opening date (the opening balance already holds it)", () => {
    const ledger = buildLedger({ accounts, leads: [], payroll: [], transfers: [], entries: [entry("old", "expense", "2026-11-20", 999, "dts")] });
    expect(accountFigures(accounts, ledger).get("dts")!.balance).toBe(100000);
  });

  it("a transfer moves money between two accounts and is neither income nor expense", () => {
    const t: Transfer = { id: "t1", date: "2026-12-07", amount: 3000, fromId: "dts", toId: "cash", createdAtSec: 0 };
    const ledger = buildLedger({ accounts, leads: [], payroll: [], entries: [], transfers: [t] });
    const f = accountFigures(accounts, ledger);
    expect(f.get("dts")!.balance).toBe(97000);
    expect(f.get("cash")!.balance).toBe(8000);
    expect(totalBalance(accounts, f)).toBe(105000);
    expect(ledgerTotals(ledger)).toMatchObject({ income: 0, expense: 0 });
    expect(touchesAccount(ledger[0], "cash")).toBe(true);
    expect(touchesAccount(ledger[0], "me")).toBe(false);
  });

  it("window figures count only the period; the balance counts everything", () => {
    const ledger = buildLedger({ accounts, leads: [], payroll: [], transfers: [], entries: [entry("a", "income", "2026-12-05", 100, "dts"), entry("b", "income", "2026-12-15", 50, "dts")] });
    const f = accountFigures(accounts, ledger, { window: { from: "2026-12-10", to: "2026-12-20" } }).get("dts")!;
    expect(f).toEqual({ balance: 100150, inflow: 50, outflow: 0 });
  });

  it("keeps paise exact", () => {
    const ledger = buildLedger({ accounts: [acc("x", { openingBalance: 0.1 })], leads: [], payroll: [], transfers: [], entries: [entry("a", "income", "2026-12-02", 0.2, "x")] });
    expect(accountFigures([acc("x", { openingBalance: 0.1 })], ledger).get("x")!.balance).toBe(0.3);
  });
});

describe("automatic lines", () => {
  const dts = acc("dts", { salesLand: true });
  it("approved sales land in the sales account, one line per payment; pending and rejected do not", () => {
    const lines = saleLines([
      lead("l1", "2026-12-04", 999, "verified"),
      lead("l2", "2026-12-04", 500, "pending"),
      lead("l3", "2026-12-04", 700, "rejected"),
    ], [dts]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ source: "sale", kind: "income", amount: 999, accountId: "dts", date: "2026-12-04", auto: true });
    expect(lines[0].description).toContain("Shree Stores");
  });
  it("a part-paid sale lands each payment on its own day", () => {
    const l = lead("l4", "2026-12-04", 1000, "verified", { partialPayment: true, payments: [{ id: "pay_opening", amount: 400, collectedAt: ts("2026-12-04") }, { id: "p1", amount: 600, collectedAt: ts("2026-12-12") }] });
    const lines = saleLines([l], [dts]);
    expect(lines.map((x) => [x.date, x.amount])).toEqual([["2026-12-04", 400], ["2026-12-12", 600]]);
  });
  it("no sales account = sales are in no balance", () => {
    expect(saleLines([lead("l1", "2026-12-04", 999, "verified")], [acc("cash", { kind: "cash" })])).toEqual([]);
    expect(salaryLines([paid("s1", "2026-12-10", 20000)], [acc("cash", { kind: "cash" })])).toEqual([]);
  });
  it("paid salaries leave the sales account; unpaid ones do not", () => {
    const lines = salaryLines([paid("s1", "2026-12-10", 20000), paid("s2", "2026-12-10", 9000, "transferred"), paid("s3", "2026-12-10", 5000, "pending")], [dts]);
    expect(lines.map((l) => l.amount)).toEqual([20000, 9000]);
    expect(lines[0]).toMatchObject({ kind: "expense", source: "salary", accountId: "dts", auto: true });
  });
  it("sales account = the first live one marked for it", () => {
    expect(salesAccountOf([acc("a"), acc("b", { salesLand: true, archived: true }), acc("c", { salesLand: true, order: 2 }), acc("d", { salesLand: true, order: 1 })])!.id).toBe("d");
    expect(salesAccountOf([acc("a")])).toBeNull();
  });
});

describe("statistics and checks", () => {
  it("byPerson counts only hand-made money, per person", () => {
    const ledger = buildLedger({ accounts: [acc("dts", { salesLand: true })], leads: [lead("l1", "2026-12-04", 999, "verified")], payroll: [], transfers: [],
      entries: [entry("a", "income", "2026-12-05", 100, "dts", "u1"), entry("b", "expense", "2026-12-05", 40, "dts", "u2"), entry("c", "expense", "2026-12-05", 10, "dts", "u1")] });
    expect(byPerson(ledger)).toEqual([{ uid: "u1", income: 100, expense: 10, count: 2 }, { uid: "u2", income: 0, expense: 40, count: 1 }]);
  });
  it("validates an account", () => {
    const ok = { name: "DTS", kind: "bank" as const, openingBalance: 5000, openingDate: "2026-12-01", salesLand: true };
    expect(validateAccount(ok, "2026-12-21", [])).toBeNull();
    expect(validateAccount({ ...ok, name: " " }, "2026-12-21", [])).toMatch(/name/);
    expect(validateAccount(ok, "2026-12-21", [{ id: "z", name: "dts" }])).toMatch(/already/);
    expect(validateAccount(ok, "2026-12-21", [{ id: "z", name: "dts" }], "z")).toBeNull();
    expect(validateAccount({ ...ok, openingDate: "2027-01-01" }, "2026-12-21", [])).toMatch(/future/);
    expect(validateAccount({ ...ok, openingBalance: NaN }, "2026-12-21", [])).toMatch(/rupees/);
    expect(validateAccount({ ...ok, openingBalance: -2500.5 }, "2026-12-21", [])).toBeNull();
  });
  it("validates a transfer", () => {
    const ok = { date: "2026-12-20", amount: 100, fromId: "a", toId: "b" };
    expect(validateTransfer(ok, "2026-12-21")).toBeNull();
    expect(validateTransfer({ ...ok, toId: "a" }, "2026-12-21")).toMatch(/different/);
    expect(validateTransfer({ ...ok, amount: 0 }, "2026-12-21")).toMatch(/₹0/);
    expect(validateTransfer({ ...ok, date: "2026-12-22" }, "2026-12-21")).toMatch(/future/);
  });
});

import { readingFrom } from "@/services/moneyReceipt";
describe("payment screenshot reading", () => {
  it("parses a good answer, with or without a code fence", () => {
    const j = '{"amount":1250.5,"date":"2026-12-20","direction":"paid","party":" Sri Lakshmi Stores ","note":"stationery"}';
    expect(readingFrom(j)).toEqual({ amount: 1250.5, date: "2026-12-20", direction: "paid", party: "Sri Lakshmi Stores", note: "stationery" });
    expect(readingFrom("```json\n" + j + "\n```").amount).toBe(1250.5);
  });
  it("drops what is not trustworthy", () => {
    expect(readingFrom("not json")).toMatchObject({ amount: null, date: null });
    expect(readingFrom('{"amount":"abc","date":"yesterday","direction":"sideways"}')).toEqual({ amount: null, date: null, direction: null, party: null, note: null });
    expect(readingFrom('{"amount":-5}').amount).toBeNull();
    expect(readingFrom('{"amount":9999999999}').amount).toBeNull();
    expect(readingFrom(null).amount).toBeNull();
  });
});
