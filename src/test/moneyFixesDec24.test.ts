import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Mistakes found in the bug hunt of 2026-12-24: each one here was a wrong figure or a lost change on somebody's screen. */
vi.mock("firebase/firestore", async () => await import("@/test/memoryFirestore"));
vi.mock("@/services/firebase", () => ({ db: {} }));

import * as mem from "@/test/memoryFirestore";
import { setBillAside } from "@/services/moneyAccounts";
import { updateMoneyEntry } from "@/services/moneyBook";
import { keepListening, whenTroubled } from "@/services/moneyListen";
import { accountFields, toMoneyAccount } from "@/utils/moneyAccounts";
import { whyNotSaved, type MoneyEntry } from "@/utils/moneyBook";
import { asideKey, billsAside } from "@/utils/moneyRepeat";

const coded = (code: string) => Object.assign(new Error(code), { code });

describe("a part of the book that stops answering", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("is asked again by itself, told once, and is never taken for an empty list", () => {
    const ends: ((e: Error) => void)[] = [], told = vi.fn(), word = vi.fn(), refused = vi.fn(), quiet = whenTroubled(told);
    const stop = keepListening((onEnd) => { ends.push(onEnd); return () => {}; }, word, refused);
    ends[0](coded("resource-exhausted"));
    expect([told.mock.calls.length, word.mock.calls, refused.mock.calls.length]).toEqual([1, [[false]], 0]);
    vi.advanceTimersByTime(3000);
    expect(ends).toHaveLength(2);
    ends[1](coded("unavailable"));
    expect(told).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(8000);
    expect(ends).toHaveLength(3);
    stop(); quiet();
  });

  it("refused is final, and closed is closed", () => {
    const ends: ((e: Error) => void)[] = [], refused = vi.fn();
    const listen = (onEnd: (e: Error) => void) => { ends.push(onEnd); return () => {}; };
    keepListening(listen, () => {}, refused);
    ends[0](coded("permission-denied"));
    vi.advanceTimersByTime(120_000);
    expect([refused.mock.calls.length, ends.length]).toEqual([1, 1]);
    const stop = keepListening(listen, () => {}, refused);
    ends[1](coded("unavailable"));
    stop();
    vi.advanceTimersByTime(120_000);
    expect(ends).toHaveLength(2);
  });
});

describe("two people correct the same entry", () => {
  const was: MoneyEntry = { id: "e1", kind: "expense", date: "2026-12-20", category: "Rent", description: "Office", amount: 100, accountId: "bank", paymentMode: "upi", addedBy: "a" } as MoneyEntry;
  beforeEach(() => { mem.__reset(); });

  it("the amount of one and the words of the other are both kept", async () => {
    mem.__seed("expenses/e1", { ...was, description: "Office rent, December" }); // the other one saved first
    await updateMoneyEntry(was, { ...was, amount: 250 }, "b", "2026-12-24");
    expect(mem.__read("expenses/e1")).toMatchObject({ amount: 250, description: "Office rent, December", updatedBy: "b" });
  });

  it("another account takes the old way of paying with it", async () => {
    mem.__seed("expenses/e1", { ...was });
    await updateMoneyEntry(was, { ...was, accountId: "cash" }, "b", "2026-12-24");
    expect(mem.__read("expenses/e1")).toMatchObject({ accountId: "cash" });
    expect(mem.__read("expenses/e1")).not.toHaveProperty("paymentMode");
  });

  it("deleted meanwhile, it says so and does not blame the connection", () => {
    expect(whyNotSaved(coded("not-found"))).toContain("deleted");
  });
});

it("an account of ₹0 that somebody typed is known from one nobody was asked about", () => {
  const input = { name: "Cash", kind: "cash", openingBalance: 0, openingDate: "2026-12-24", salesLand: false } as const;
  expect(toMoneyAccount("cash", accountFields({ ...input, asOfNow: true })).typed).toBe(true);
  expect(toMoneyAccount("cash", accountFields({ ...input })).typed).toBeUndefined();
});

describe("a usual bill put aside", () => {
  it("is written where only the admins read, once, and taken back from wherever it stands", async () => {
    mem.__reset();
    const acct = (id: string, order: number, billsAside?: string[]) => { const raw = { name: id, kind: "bank", openingBalance: 1, openingDate: "2026-12-01", order, ...(billsAside ? { billsAside } : {}) }; mem.__seed(`money_accounts/${id}`, raw); return toMoneyAccount(id, raw); };
    const key = asideKey("2026-12", "Rent|office rent");
    await setBillAside(key, true, [acct("cash", 2), acct("bank", 1)]);
    expect([mem.__read("money_accounts/bank")?.billsAside, mem.__read("money_accounts/cash")?.billsAside]).toEqual([[key], undefined]);
    const both = [acct("bank", 1, [key]), acct("cash", 2, [key, asideKey("2026-11", "x")])];
    expect([billsAside(both, "2026-12"), billsAside(both, "2026-11"), billsAside(both, "2026-1")]).toEqual([["Rent|office rent", "Rent|office rent"], ["x"], []]);
    await setBillAside(key, false, both);
    expect([mem.__read("money_accounts/bank")?.billsAside, mem.__read("money_accounts/cash")?.billsAside]).toEqual([[], [asideKey("2026-11", "x")]]);
  });
});
