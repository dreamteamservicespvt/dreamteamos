import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/services/firebase", () => ({ auth: { currentUser: null }, db: {} }));
import { draftProblem, keptDrafts, matchDrafts, missingIn, readDrafts, saveOf, type DraftBook } from "@/utils/nidhiDrafts";
import { lookUp, type LookBook } from "@/utils/nidhiLookup";
import { NIDHI_TOOLS, talkPrompt } from "@/utils/nidhi";
import { saidDrafts } from "@/utils/nidhiWords";
import { buildLedger, type MoneyAccount, type Transfer } from "@/utils/moneyAccounts";
import { endName, standingsOf } from "@/utils/moneyLent";
import { Line, begin, calls, hand, settle, texts, today, world } from "./nidhiWorld";

/** "Ravi ki 2000 appu ichanu": Nidhi writes it as money that comes back, never as an expense. */

const account = (id: string, name: string, kind: MoneyAccount["kind"]): MoneyAccount => ({ id, name, kind, openingBalance: 10_000, openingDate: "2026-12-10", salesLand: id === "dts", archived: false, order: 1 });
const accounts = [account("dts", "DTS", "bank"), account("cash", "Cash", "cash")];
const t = (id: string, date: string, fromId: string, toId: string, amount: number): Transfer => ({ id, date, fromId, toId, amount, note: "", createdAtSec: 1 });
const transfers = [t("a", "2026-12-20", "cash", "with:Ravi", 2_000), t("b", "2026-12-21", "with:Suresh Babu", "dts", 5_000), t("c", "2026-12-12", "cash", "with:Kiran", 100), t("d", "2026-12-14", "with:Kiran", "cash", 100)];
const book: DraftBook & LookBook = {
  today, accounts, ledger: buildLedger({ entries: [], transfers, leads: [], payroll: [], accounts }), categories: () => ["Miscellaneous"], categoryOf: () => undefined, usualAccount: () => "dts",
  nameOf: (id) => endName(id) || (accounts.find((a) => a.id === id)?.name ?? ""), standings: standingsOf(transfers),
};
const read = (o: object) => readDrafts([o], book);
const one = (o: object) => read(o).drafts[0];

describe("a loan told to her", () => {
  it("given: out of the account, to the person, and no expense", () => {
    const d = one({ type: "gave", amount: 2500, person: "ravi", what_for: "appu ichanu", paid_by: "cash" });
    expect(d).toMatchObject({ kind: "transfer", amount: 2500, accountId: "cash", toId: "with:Ravi", category: "Money given", description: "", guessed: { account: false } });
    expect(saveOf(d)).toEqual({ type: "transfer", input: { date: today, amount: 2500, fromId: "cash", toId: "with:Ravi", note: "" } });
    expect(draftProblem(d, today)).toBeNull();
  });
  it("got: from the person, into the account; what it was for stays", () => {
    expect(one({ type: "got", amount: 5000, person: "Suresh", what_for: "Bike repair", account: "DTS" })).toMatchObject({ accountId: "with:Suresh", toId: "dts", category: "Money got", description: "Bike repair" });
  });
  it("nobody named: she asks for the name, nothing is drafted", () => {
    const r = read({ type: "gave", amount: 500, what_for: "appu" });
    expect(r.drafts).toEqual([]);
    expect(r.refused[0]).toContain("person's name");
  });
  it("a name longer than the database takes is cut", () => expect(one({ type: "gave", amount: 5, person: "x".repeat(80) }).toId!.length).toBeLessThanOrEqual(40));
  it("before the account's first day it counts for the person alone", () => {
    const d = one({ type: "gave", amount: 900, person: "Ravi", date: "2026-12-01" });
    expect(d).toMatchObject({ accountId: "outside", toId: "with:Ravi" });
    expect(missingIn(d)).toBeNull();
  });
  it("the same one twice is noticed, another person's or the other way is not", () => {
    const same = { type: "gave", amount: 2000, person: "RAVI", date: "2026-12-20" };
    expect(one(same).twin?.key).toBe("transfer#a");
    expect(one({ ...same, person: "Mani" }).twin).toBeUndefined();
    expect(one({ ...same, type: "got" }).twin).toBeUndefined();
  });
  it("kept while the app was closed, it is still with that person", () => {
    const d = one({ type: "got", amount: 700, person: "Mani", account: "cash" });
    expect(keptDrafts([JSON.parse(JSON.stringify(d))], book)[0]).toMatchObject({ accountId: "with:Mani", toId: "cash" });
  });
  it("two people, one corrected: each stays with its own", () => {
    const was = [one({ type: "gave", amount: 100, person: "Ravi" }), one({ type: "gave", amount: 200, person: "Mani" })];
    const now = [one({ type: "gave", amount: 250, person: "Mani" }), one({ type: "gave", amount: 100, person: "Ravi" })];
    expect(matchDrafts(was, now).map((m) => m.at)).toEqual([1, 0]);
  });
  it("asks in words that say who and which way, and never sound saved", () => {
    const gave = one({ type: "gave", amount: 2000, person: "Ravi", account: "cash" }), got = one({ type: "got", amount: 2000, person: "Ravi", account: "cash" });
    for (const turn of [0, 1]) {
      expect(saidDrafts([gave], null, book.nameOf, turn)).toMatch(/Ravi ki.*Cash nunchi.*Save cheyyana\?$/);
      expect(saidDrafts([got], null, book.nameOf, turn)).toMatch(/Ravi nunchi.*Cash lo.*Save cheyyana\?$/);
    }
    expect(saidDrafts([{ ...gave, amount: null }], "amount", book.nameOf, 0)).toBe("Ravi ki entha ichharu?");
  });
});

describe("who owes us", () => {
  it("the sums to her, the names only on the screen", () => {
    const { card, tell } = lookUp({ about: "lent" }, book);
    expect(card).toMatchObject({ type: "people", owed: 2000, owe: 5000, people: [{ name: "Suresh Babu", net: -5000 }, { name: "Ravi", net: 2000 }] });
    expect(JSON.stringify(tell)).not.toMatch(/Ravi|Suresh|Kiran/);
    expect(String(tell.comes_back)).toContain("₹2,000");
  });
  it("one person they named", () => {
    expect(String(lookUp({ about: "lent", person: "suresh" }, book).tell.we_owe)).toContain("₹5,000");
    expect(lookUp({ about: "lent", person: "Kiran" }, book).tell.standing).toContain("nothing is open");
    expect(lookUp({ about: "lent", person: "Nobody" }, book)).toMatchObject({ card: null, tell: { error: expect.stringContaining("Nothing was lent") } });
  });
  it("nothing open", () => expect(lookUp({ about: "lent" }, { ...book, standings: [] })).toMatchObject({ card: null, tell: { lent: "nothing is open" } }));
});

describe("in the talk", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-23T11:00:00+05:30")); Line.all = []; });
  afterEach(() => { vi.useRealTimers(); });
  it("her tool knows both ways, and what is on the screen is told as she gave it", async () => {
    expect(JSON.stringify(NIDHI_TOOLS)).toContain('"gave","got"');
    expect(talkPrompt({ today, name: "Srinu", accounts: [], usual: {}, expenseCategories: [], incomeCategories: [], habits: [], month: { from: "2026-12-10", to: "2027-01-09" } })).toContain("never an expense or an income");
    const w = world(), line = await begin(w);
    const got = await hand(line, "draft_entries", { entries: [{ type: "gave", amount: 2000, person: "Ravi", account: "cash" }] });
    expect(got.on_screen).toEqual([{ type: "gave", amount: 2000, what_for: "", person: "Ravi", account: "Cash", date: today }]);
  });
  it("written and said yes to, it is in the book as a transfer to that person", async () => {
    const w = world();
    w.answers.push(calls("draft_entries", { entries: [{ type: "gave", amount: 2000, person: "Ravi", account: "cash" }] }));
    w.nidhi.ask("Ravi ki 2000 appu ichanu"); await settle();
    w.nidhi.ask("avunu"); await settle();
    expect(w.saved).toMatchObject([{ kind: "transfer", accountId: "cash", toId: "with:Ravi" }]);
    expect(texts(w.nidhi).some((x) => x.startsWith("saved:"))).toBe(true);
  });
});
