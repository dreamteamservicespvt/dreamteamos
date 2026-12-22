import { describe, it, expect } from "vitest";
import { accountFigures, buildLedger, isCounted, type MoneyAccount, type Transfer } from "@/utils/moneyAccounts";
import type { MoneyEntry } from "@/utils/moneyBook";

const acc = (id: string, over: Partial<MoneyAccount> = {}): MoneyAccount => ({
  id, name: id, kind: "bank", openingBalance: 0, openingDate: "2026-12-21", salesLand: false, archived: false, order: 0, ...over,
});
const entry = (id: string, kind: "income" | "expense", date: string, amount: number, accountId?: string): MoneyEntry =>
  ({ id, kind, date, category: "Rent", description: id, amount, accountId, createdAtSec: 0 });
const tr = (id: string, date: string, fromId: string, toId: string): Transfer => ({ id, date, amount: 100, fromId, toId, createdAtSec: 0 });

describe("the books start from the balance the owner types", () => {
  const dts = acc("dts", { openingBalance: 250000 });
  const cash = acc("cash", { kind: "cash", openingBalance: 12000, openingDate: "2026-12-10" });
  const accounts = [dts, cash];
  const ledger = buildLedger({
    accounts, leads: [], payroll: [],
    entries: [
      entry("old", "income", "2026-12-19", 35937, "dts"), entry("new", "income", "2026-12-22", 500, "dts"),
      entry("cashnew", "expense", "2026-12-12", 200, "cash"), entry("noacc", "expense", "2026-12-30", 100)],
    transfers: [tr("t-old", "2026-12-05", "dts", "cash"), tr("t-mid", "2026-12-15", "dts", "cash")],
  });
  const kept = ledger.filter((l) => isCounted(l, accounts)).map((l) => l.key).sort();

  it("hides everything dated before its account's opening date, and entries with no account", () => {
    expect(kept).toEqual(["expense#cashnew", "income#new", "transfer#t-mid"]);
  });

  it("a transfer counts from the day either end opened", () => {
    expect(isCounted(ledger.find((l) => l.key === "transfer#t-mid")!, accounts)).toBe(true);
    expect(isCounted(ledger.find((l) => l.key === "transfer#t-old")!, accounts)).toBe(false);
  });

  it("the balance is the typed amount plus only what came after", () => {
    expect(accountFigures(accounts, ledger).get("dts")!.balance).toBe(250000 + 500);
  });

  it("before any account exists, everything still shows", () => {
    expect(ledger.every((l) => isCounted(l, []))).toBe(true);
  });
});
