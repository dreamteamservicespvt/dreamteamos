process.env.TZ = "Asia/Kolkata";

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Lead, SaleDetail } from "@/types";
import type { PayrollLine } from "@/types/payroll";
import type { AccountInput, MoneyAccount, MoneyRecords } from "@/utils/moneyAccounts";
import type { BankStatement } from "@/utils/bankStatement";

/**
 * The count begins with the balance somebody types (owner, 2026-12-22: "the first time we say how much is in the bank, from then on it must
 * count by itself"), and a later change of the accounts never changes what is already counted.
 */

vi.mock("firebase/firestore", async () => import("./memoryFirestore"));
vi.mock("@/services/firebase", () => ({ db: {}, auth: {} }));

const mem = await import("./memoryFirestore");
const { addAccount, setAccountArchived, updateAccount } = await import("@/services/moneyAccounts");
const { accountFigures, buildLedger, isCounted, saleLines, toMoneyAccount } = await import("@/utils/moneyAccounts");
const { matchStatement, whyApart } = await import("@/utils/moneyCheck");
const { isAwaitingApproval } = await import("@/utils/salesRevenue");
const { toMoneyEntry } = await import("@/utils/moneyBook");

const TODAY = "2026-12-23", BEFORE = "2026-12-22";
const ts = (day: string, time = "09:00:00") => ({ seconds: Math.floor(new Date(`${day}T${time}`).getTime() / 1000) });
const lead = (id: string, day: string, amount: number, over: Partial<SaleDetail> = {}): Lead => ({
  id, displayName: `Client ${id}`, assignedTo: "s1", createdAt: ts(day),
  saleItems: [{ saleId: `${id}_1`, category: "poster", packageKey: "p", amount, verificationStatus: "verified", submittedAt: ts(day), ...over }],
}) as unknown as Lead;
const salary = (id: string, day: string, netSalary: number) => ({ id, month: "2026-11", memberName: "Ravi", netSalary, paymentStatus: "completed", paidAt: ts(day) }) as unknown as PayrollLine;
const spent = (id: string, day: string, amount: number, accountId: string) => toMoneyEntry("expense", id, { date: day, amount, category: "Office", description: id, accountId });
const book = (over: Partial<MoneyRecords> = {}): MoneyRecords => ({ entries: [], transfers: [], leads: [], payroll: [], ...over });

const all = (): MoneyAccount[] => mem.__all("money_accounts").map((d) => toMoneyAccount(d.id, d)).sort((a, b) => a.order - b.order);
const the = (name: string) => all().find((a) => a.name === name)!;
/** Every balance as the page shows it. */
const held = (records: MoneyRecords): Record<string, number> => {
  const accounts = all(), figures = accountFigures(accounts, buildLedger({ ...records, accounts }));
  return Object.fromEntries(accounts.map((a) => [a.name, figures.get(a.id)!.balance]));
};
const shown = (records: MoneyRecords) => buildLedger({ ...records, accounts: all() }).filter((l) => isCounted(l, all())).map((l) => l.key).sort();
const approved = (records: MoneyRecords): MoneyRecords => ({
  ...records, leads: records.leads.map((l) => ({ ...l, saleItems: l.saleItems!.map((s) => ({ ...s, verificationStatus: "verified" as const })) })),
});

const input = (over: Partial<AccountInput> = {}): AccountInput => ({ name: "DTS", kind: "bank", openingBalance: 50000, openingDate: TODAY, salesLand: true, asOfNow: true, ...over });
const add = (over: Partial<AccountInput>, records: MoneyRecords, today = TODAY) => addAccount(input(over), "u1", today, all(), records);
const change = (name: string, over: Partial<AccountInput>, records: MoneyRecords, today = TODAY) => {
  const a = the(name);
  return updateAccount(a, { name: a.name, kind: a.kind, openingBalance: a.openingBalance, openingDate: a.openingDate, salesLand: a.salesLand, ...over }, "u1", today, all(), records);
};

beforeEach(() => mem.__reset());

describe("the count starts from the typed balance", () => {
  const records = book({
    leads: [lead("old", BEFORE, 9000), lead("early", TODAY, 1000)],
    payroll: [salary("p1", BEFORE, 20000), salary("p2", TODAY, 3000)],
    entries: [spent("yesterday", BEFORE, 700, "x"), spent("tea", TODAY, 60, "x")],
  });

  it("right after saving the account holds exactly what was typed, whatever came before", async () => {
    await add({}, records);
    expect(held(records)).toEqual({ DTS: 50000 });
    // Older sales and salaries are neither shown nor counted.
    expect(shown(records)).toEqual(["early_1#opening", "salary#p2"]);
  });

  it("and from then on every sale, salary and entry moves it by itself", async () => {
    await add({}, records);
    const id = the("DTS").id;
    const later = book({ ...records, leads: [...records.leads, lead("new", TODAY, 2500), lead("next", "2026-12-24", 400)], payroll: [...records.payroll, salary("p3", "2026-12-24", 5000)], entries: [...records.entries, spent("rent", TODAY, 1000, id)] });
    expect(held(later)).toEqual({ DTS: 50000 + 2500 + 400 - 5000 - 1000 });
  });

  it("test balances typed before the real start are gone with the first real one", async () => {
    // Made by the version of 21 Dec: neither `inside` nor `since`.
    mem.__seed("money_accounts/old", { name: "DTS", kind: "bank", openingBalance: 10, openingDate: "2026-12-21", salesLand: true, archived: false, order: 1 });
    const testing = book({ ...records, entries: [spent("trial", "2026-12-21", 123, "old")] });
    expect(held(testing).DTS).not.toBe(50000);
    expect(shown(testing)).toContain("expense#trial");
    await change("DTS", { openingBalance: 50000, openingDate: TODAY, asOfNow: true }, testing);
    expect(held(testing)).toEqual({ DTS: 50000 });
    expect(shown(testing)).toEqual(["early_1#opening", "salary#p2"]);
  });

  it("a balance of zero is a balance too", async () => {
    await add({ openingBalance: 0 }, records);
    expect(held(records)).toEqual({ DTS: 0 });
  });
});

describe("a sale paid before the balance was typed and approved after it", () => {
  const morning = book({ leads: [lead("paid", TODAY, 1500, { verificationStatus: "pending" }), lead("cash", TODAY, 800, { verificationStatus: "pending", paidBy: "cash" })] });

  it("is in the typed balance already, so its approval adds nothing", async () => {
    await add({}, morning);
    expect(the("DTS").inside).toEqual(["paid_1#opening"]);
    expect(held(morning)).toEqual({ DTS: 50000 });
    const noon = approved(morning);
    // Only the cash one: cash is approved when it is handed over.
    expect(held(noon)).toEqual({ DTS: 50800 });
    expect(shown(noon)).toEqual(["cash_1#opening", "paid_1#opening"]);
  });

  it("one recorded after it is new money", async () => {
    await add({}, morning);
    const noon = approved(book({ leads: [...morning.leads, lead("noon", TODAY, 2000, { verificationStatus: "pending" })] }));
    expect(held(noon)).toEqual({ DTS: 52800 });
  });

  it("typed again the same day it is still inside; typed on another day the count is new", async () => {
    await add({}, morning);
    const noon = approved(book({ leads: [morning.leads[0], lead("noon", TODAY, 2000, { verificationStatus: "pending" })] }));
    await change("DTS", { openingBalance: 60000, asOfNow: true }, noon);
    expect(held(noon)).toEqual({ DTS: 60000 });
    expect(the("DTS").inside).toEqual(["paid_1#opening", "noon_1#opening"]);

    await change("DTS", { openingBalance: 70000, openingDate: "2026-12-24", asOfNow: true }, noon, "2026-12-24");
    expect(the("DTS").inside).toEqual([]);
    expect(held(noon)).toEqual({ DTS: 70000 });
    expect(shown(noon)).toEqual(["noon_1#opening", "paid_1#opening"]);
  });

  it("a new name or type leaves the balance and what is inside it alone", async () => {
    await add({}, morning);
    await change("DTS", { name: "DTS Axis" }, approved(morning));
    expect(the("DTS Axis")).toMatchObject({ inside: ["paid_1#opening"], openingBalance: 50000 });
  });

  it("the bank statement finds it: nothing to add, nothing to start again", async () => {
    await add({}, morning);
    const records = approved(book({ leads: [morning.leads[0], lead("noon", TODAY, 2000)] }));
    const account = the("DTS"), ledger = buildLedger({ ...records, accounts: [account] }).filter((l) => isCounted(l, [account]));
    const bank = (lines: [string, number][], began: number): BankStatement => ({
      lines: lines.map(([date, amount]) => ({ date, amount, text: "UPI" })), from: TODAY, to: "2026-12-24", closing: began + lines.reduce((s, [, a]) => s + a, 0), gaps: 0,
    });
    const right = matchStatement({ account, ledger, awaiting: [], statement: bank([[TODAY, 1500], [TODAY, 2000]], 48500), today: "2026-12-24" });
    expect(right).toMatchObject({ off: 0, found: 2, missing: [], extra: [], before: 0 });
    expect(right.opening).toBeUndefined();
    // The same while nobody has approved it yet.
    const pending = { ...records, leads: [morning.leads[0], records.leads[1]] };
    const waiting = matchStatement({
      account, ledger: buildLedger({ ...pending, accounts: [account] }), awaiting: saleLines(pending.leads, [account], isAwaitingApproval), statement: bank([[TODAY, 1500], [TODAY, 2000]], 48500), today: "2026-12-24",
    });
    expect(waiting).toMatchObject({ off: 0, found: 2, missing: [], extra: [], before: 0 });

    // It reached the bank only the day after: the typed balance did not hold it, and starting from the bank's own figure puts it right.
    const late = matchStatement({ account, ledger, awaiting: [], statement: bank([[TODAY, 2000], ["2026-12-24", 1500]], 50000), today: "2026-12-24" });
    expect(late).toMatchObject({ off: 1500, missing: [], extra: [], opening: 50000, before: 0 });
    await change("DTS", { openingBalance: late.opening!, inside: [] }, records);
    expect(held(records)).toEqual({ DTS: 53500 });

    // Not in the bank at all: the balance is right, and the sale is named, because the list says it came in.
    const never = matchStatement({ account, ledger, awaiting: [], statement: bank([[TODAY, 2000]], 50000), today: "2026-12-24" });
    expect(never).toMatchObject({ off: 0, missing: [], extra: [{ key: "paid_1#opening" }], before: 0 });
    expect(never.opening).toBeUndefined();
  });

  it("the bank's own charge of that morning, which nobody had entered, was in the typed balance as well", async () => {
    // 48,500 at the start of the day, the sale's 1,500, a charge of 500: 49,500 is typed. The rent is paid and entered after it.
    await add({ openingBalance: 49500 }, morning);
    const records = approved(book({ leads: [morning.leads[0]], entries: [spent("rent", TODAY, 2000, the("DTS").id)] }));
    const account = the("DTS"), ledger = buildLedger({ ...records, accounts: [account] }).filter((l) => isCounted(l, [account]));
    const statement: BankStatement = { lines: [1500, -500, -2000].map((amount) => ({ date: TODAY, amount, text: "UPI" })), from: TODAY, to: TODAY, closing: 47500, gaps: 0 };
    const found = matchStatement({ account, ledger, awaiting: [], statement, today: TODAY });
    expect(found).toMatchObject({ off: 0, found: 2, missing: [], extra: [], before: 0 });
    expect(found.opening).toBeUndefined();
  });

  it("“start from … instead” still means what the day began with", async () => {
    // One sale waited when the balance was typed. Another was paid before it as well, and nobody had written it down yet.
    await add({}, book({ leads: [morning.leads[0]] }));
    const done = approved(book({ leads: [lead("early", TODAY, 1000), morning.leads[0]] })), account = the("DTS"), ledger = buildLedger({ ...done, accounts: [account] });
    expect(held(done)).toEqual({ DTS: 51000 });
    const [start] = whyApart({ account, accounts: [account], ledger, awaiting: [], check: { date: TODAY, balance: 50000 } });
    expect(start).toMatchObject({ kind: "start", opening: 47500 });
    await change("DTS", { openingBalance: start.opening!, inside: [] }, done);
    expect(held(done)).toEqual({ DTS: 50000 });
  });

  it("a second account typed a moment later: the sale still goes where it was paid", async () => {
    await add({}, morning);
    await add({ name: "Cash", kind: "cash", openingBalance: 500, salesLand: false }, morning);
    expect(held(approved(morning))).toEqual({ DTS: 50000, Cash: 1300 });
    expect(saleLines(morning.leads, all(), isAwaitingApproval)).toHaveLength(2);
  });
});

describe("a change of the accounts moves no old money", () => {
  const records = book({
    leads: [lead("a", "2026-12-23", 1000), lead("b", "2026-12-24", 700, { paidBy: "cash" })],
    payroll: [salary("p", "2026-12-24", 3000)],
  });
  const NOW = "2026-12-25";
  const after = book({ ...records, leads: [...records.leads, lead("c", NOW, 400), lead("d", NOW, 90, { paidBy: "cash" })] });

  async function open() {
    await add({}, book());
    await add({ name: "Cash", kind: "cash", openingBalance: 500, salesLand: false }, book());
    await add({ name: "Nova", openingBalance: 100, salesLand: false }, book());
    expect(held(records)).toEqual({ DTS: 48000, Cash: 1200, Nova: 100 });
  }

  it("another account takes the sales from now on: only the new ones go there", async () => {
    await open();
    await change("Nova", { salesLand: true }, records, NOW);
    expect(all().filter((a) => a.salesLand).map((a) => a.name)).toEqual(["Nova"]);
    expect(held(records)).toEqual({ DTS: 48000, Cash: 1200, Nova: 100 });
    expect(held(after)).toEqual({ DTS: 48000, Cash: 1290, Nova: 500 });
  });

  it("no account takes them any more: the old ones stay, new ones are left out", async () => {
    await open();
    await change("DTS", { salesLand: false }, records, NOW);
    expect(held(records)).toEqual({ DTS: 48000, Cash: 1200, Nova: 100 });
    expect(held(after)).toEqual({ DTS: 48000, Cash: 1200, Nova: 100 });
  });

  it("the Cash account is archived, and restored", async () => {
    await open();
    await setAccountArchived(the("Cash"), true, all(), records);
    expect(held(records)).toEqual({ DTS: 48000, Cash: 1200, Nova: 100 });
    // Cash has no box of its own now: it goes where the other sales go, so it is never lost.
    expect(held(after)).toEqual({ DTS: 48490, Cash: 1200, Nova: 100 });
    await setAccountArchived(the("Cash"), false, all(), after);
    expect(held(after)).toEqual({ DTS: 48490, Cash: 1200, Nova: 100 });
  });

  it("the account the sales come into is archived and restored: it takes them again, unless another one has them now (2026-12-26)", async () => {
    await open();
    await setAccountArchived(the("DTS"), true, all(), records);
    expect(held(after)).toEqual({ DTS: 48000, Cash: 1200, Nova: 100 });
    await setAccountArchived(the("DTS"), false, all(), records);
    expect(held(after)).toEqual({ DTS: 48400, Cash: 1290, Nova: 100 });
    await setAccountArchived(the("DTS"), true, all(), records);
    await change("Nova", { salesLand: true }, records, NOW);
    await setAccountArchived(the("DTS"), false, all(), records);
    expect(all().filter((a) => a.salesLand).map((a) => a.name)).toEqual(["Nova"]);
    expect(held(after)).toEqual({ DTS: 48000, Cash: 1290, Nova: 500 });
  });

  it("a type corrected from Bank to Cash takes no cash that was counted elsewhere", async () => {
    await add({}, book());
    await add({ name: "Box", openingBalance: 500, salesLand: false }, book());
    expect(held(records)).toEqual({ DTS: 48700, Box: 500 });
    await change("Box", { kind: "cash" }, records, NOW);
    expect(held(records)).toEqual({ DTS: 48700, Box: 500 });
    expect(held(after)).toEqual({ DTS: 49100, Box: 590 });
  });
});
