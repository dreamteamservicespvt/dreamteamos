/** What the sixth read-through of the night found (2026-12-26). */
import { describe, expect, it } from "vitest";
import { knownBalances, type LedgerLine, type MoneyAccount } from "@/utils/moneyAccounts";
import type { MoneyEntry } from "@/utils/moneyBook";
import { neverKept, withoutSecrets } from "@/utils/moneyDetails";
import { billsAhead, billsDue } from "@/utils/moneyRepeat";
import { englishNumberWords, teluguNumberWords } from "@/utils/spokenNumbers";

const rent = (date: string) => ({ id: date, kind: "expense", date, category: "Rent", description: "Office rent", amount: 25000, addedBy: "u" }) as unknown as MoneyEntry;
const due = (days: string[], today: string) => billsDue(days.map(rent), today).map((b) => b.day);

describe("rent paid some days early", () => {
  it("is not asked for again, also when the month before was paid early too", () => {
    const days = ["2026-10-01", "2026-11-01", "2026-11-29", "2026-12-30"];
    expect(due(days, "2027-01-01")).toEqual([]);
    expect(due([...days].reverse(), "2027-01-02")).toEqual([]);
    expect(due(days.slice(0, 3), "2026-12-01")).toEqual([]);
    // December's was paid in November; January's is still open.
    expect(due(days.slice(0, 3), "2026-12-30")).toEqual([]);
    expect(due(days.slice(0, 3), "2027-01-01")).toEqual(["2027-01-01"]);
    expect(billsAhead(days.map(rent), "2027-01-01", "2027-01-31").filter((b) => !b.next)).toEqual([]);
  });
  it("a bill that comes twice in every month is not taken for one paid early", () => {
    expect(due(["2026-10-01", "2026-10-28", "2026-11-01", "2026-11-28"], "2026-12-28")).toHaveLength(1);
  });
});

describe("a PIN in front of its word", () => {
  it("goes, also with other digits before it", () => {
    for (const line of ["Card 4567 8901 2345 6789 4821 is my pin", "Locker 12 4821 is the pin", "4821 is my pin"]) {
      expect(neverKept(line)).toBe("PIN");
      const { lines, leftOut } = withoutSecrets(line);
      expect(lines.join(" ")).not.toContain("4821");
      expect(leftOut).toEqual(["PIN"]);
    }
    expect(withoutSecrets("Card 4567 8901 2345 6789 4821 is my pin").lines.join(" ")).toContain("4567 8901 2345 6789");
  });
  it("a place's six digits stay", () => {
    expect(neverKept("533001 is my pin")).toBeNull();
    expect(withoutSecrets("533001 is my pin").lines).toEqual(["533001 is my pin"]);
  });
});

describe("what an account holds, in the forms", () => {
  const acc = (id: string, over: Partial<MoneyAccount>) => ({ id, name: id, kind: "bank", openingBalance: 1000, openingDate: "2026-11-01", salesLand: false, archived: false, order: 1, ...over }) as MoneyAccount;
  const spent = { key: "e", kind: "expense", date: "2026-11-20", amount: 300, accountId: "newer" } as LedgerLine;
  it("is not said of an archived account older than the books that are read", () => {
    const known = knownBalances([acc("bank", {}), acc("old", { archived: true, openingDate: "2026-01-01" }), acc("newer", { archived: true, openingDate: "2026-11-10" })], [spent], "2026-12-26");
    expect([...known]).toEqual([["bank", 1000], ["newer", 700]]);
  });
});

it("numbers are said as before from both files", () => {
  expect(teluguNumberWords(25000)).toBe("ఇరవై ఐదు వేలు");
  expect(englishNumberWords(125000)).toBe("one lakh twenty-five thousand");
});
