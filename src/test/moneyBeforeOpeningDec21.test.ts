import { describe, it, expect } from "vitest";
import { accountFigures, beforeOpening, buildLedger, isBeforeOpening, type MoneyAccount } from "@/utils/moneyAccounts";
import type { MoneyEntry } from "@/utils/moneyBook";

const acc = (id: string, over: Partial<MoneyAccount> = {}): MoneyAccount => ({
  id, name: id, kind: "bank", openingBalance: 0, openingDate: "2026-12-21", salesLand: false, archived: false, order: 0, ...over,
});
const entry = (id: string, kind: "income" | "expense", date: string, amount: number, accountId?: string): MoneyEntry =>
  ({ id, kind, date, category: "Rent", description: id, amount, accountId, createdAtSec: 0 });

describe("entries before an account's opening date", () => {
  const dts = acc("dts");
  const ledger = buildLedger({
    accounts: [dts], leads: [], payroll: [], transfers: [],
    entries: [entry("a", "income", "2026-12-19", 35937, "dts"), entry("b", "expense", "2026-12-10", 1000, "dts"), entry("c", "income", "2026-12-22", 50, "dts"), entry("d", "income", "2026-12-01", 9, "other")],
  });

  it("is counted and totalled per account, with the earliest day", () => {
    expect(beforeOpening([dts], ledger).get("dts")).toEqual({ count: 2, income: 35937, expense: 1000, earliest: "2026-12-10" });
  });

  it("explains the zero: the balance leaves those lines out", () => {
    expect(accountFigures([dts], ledger).get("dts")!.balance).toBe(50);
    expect(isBeforeOpening(ledger.find((l) => l.key === "income#a")!, [dts])).toBe(true);
    expect(isBeforeOpening(ledger.find((l) => l.key === "income#c")!, [dts])).toBe(false);
  });

  it("moving the opening date back counts them and clears the notice", () => {
    const moved = acc("dts", { openingDate: "2026-12-10" });
    expect(beforeOpening([moved], ledger).get("dts")!.count).toBe(0);
    expect(accountFigures([moved], ledger).get("dts")!.balance).toBe(35937 - 1000 + 50);
  });

  it("an entry with no account is never flagged", () => {
    expect(isBeforeOpening({ ...ledger[0], accountId: null }, [dts])).toBe(false);
  });
});
