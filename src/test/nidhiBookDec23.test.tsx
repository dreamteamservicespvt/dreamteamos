process.env.TZ = "Asia/Kolkata";

import { useCallback, useEffect, useMemo, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook } from "@testing-library/react";
import { __all, __read, __refuseWrites, __reset, __seed } from "./memoryFirestore";
import type { MoneyEvent } from "@/utils/moneyNews";

/**
 * From what Nidhi understood into the book (2026-12-23): `useNidhiBook` on a page that listens to the store as the real one does. What is written, what
 * the others hear and when, what Undo leaves behind, and what of the book goes to Google with every talk.
 */
const h = vi.hoisted(() => ({
  user: null as { uid: string; getIdToken: () => Promise<string> } | null,
  told: [] as Record<string, unknown>[],
  /** The server takes its time: a batch is in the book on this device at once, and answered when this is over. */
  answer: null as Promise<void> | null,
}));
vi.mock("firebase/firestore", async () => {
  const m = await import("./memoryFirestore");
  const slow = (db: unknown) => { const b = m.writeBatch(db), commit = b.commit; b.commit = async () => { const wait = h.answer; await commit(); if (wait) await wait; }; return b; };
  return { ...m, writeBatch: slow };
});
vi.mock("@/services/firebase", () => ({ db: {}, auth: { get currentUser() { return h.user; } } }));
vi.mock("@/services/nidhi/kept", () => ({ keepFor: async () => undefined, letGo: async () => undefined }));

import { useNidhiBook } from "@/components/money/nidhi/useNidhiBook";
import Reminders, { useReminders } from "@/components/money/Reminders";
import VoicePlayer from "@/components/money/VoicePlayer";
import { addMoneyEntry, listenMoneyBook } from "@/services/moneyBook";
import { addTransfer, listenMoneyAccounts, listenTransfers } from "@/services/moneyAccounts";
import { accountFigures, buildLedger, isCounted, type LedgerLine, type MoneyAccount, type Transfer } from "@/utils/moneyAccounts";
import { categoriesByUse, categoryOfParty, toMoneyEntry, type MoneyEntry, type MoneyKind } from "@/utils/moneyBook";
import { habitsOf } from "@/utils/moneyHabits";
import { eventNews, readMoneyEvent } from "@/utils/moneyNews";
import { isDue, remindersIn, toTell } from "@/utils/moneyReminders";
import { draftOfHabit } from "@/utils/nidhiAtHand";
import { draftProblem, matchDrafts, missingIn, readDrafts, type Draft } from "@/utils/nidhiDrafts";

const today = "2026-12-23";
const seedAccount = (id: string, name: string, kind: string, openingBalance: number, more: object = {}) =>
  __seed(`money_accounts/${id}`, { name, kind, openingBalance, openingDate: "2026-12-10", since: "2026-12-10", salesLand: id === "dts", archived: false, order: 1, ...more });
let n = 0;
const seedExpense = (date: string, amount: number, category: string, description: string, more: object = {}) =>
  __seed(`expenses/s${++n}`, { date, amount, category, description, party: null, accountId: "cash", addedBy: "boss", createdAt: { seconds: n }, ...more });
const draft = (over: Partial<Draft> = {}): Draft => ({ kind: "expense", amount: 350.5, date: today, category: "Food & refreshments", description: "Tea", accountId: "cash", guessed: {}, ...over });
const petrol = draft({ amount: 500, category: "Travel", description: "Petrol", party: "Ramesh", paymentMode: "upi", accountId: "dts" });
const balancePaid = draft({ kind: "income", amount: 60_000.75, category: "Other income", description: "Website balance", party: "Lakshmi Stores", accountId: "dts" });
const toCash = draft({ kind: "transfer", amount: 5_000, category: "Transfer", description: "", accountId: "dts", toId: "cash" });

const refused = vi.fn(), saved = vi.fn();
/** The page around it, as `IncomeExpenses` wires it. */
function usePage(uid = "boss") {
  const [accounts, setAccounts] = useState<MoneyAccount[]>([]), [entries, setEntries] = useState<MoneyEntry[]>([]), [transfers, setTransfers] = useState<Transfer[]>([]);
  useEffect(() => { const off = [listenMoneyAccounts(setAccounts, () => undefined), listenMoneyBook((e) => setEntries(e)), listenTransfers((t) => setTransfers(t))]; return () => off.forEach((o) => o()); }, []);
  const live = useMemo(() => accounts.filter((a) => !a.archived), [accounts]);
  const ledger = useMemo(() => buildLedger({ entries, transfers, leads: [], payroll: [], accounts }).filter((l) => isCounted(l, accounts)), [entries, transfers, accounts]);
  const nameOf = useCallback((id: string | null | undefined) => accounts.find((a) => a.id === id)?.name ?? "No account", [accounts]);
  const eventOf = useCallback((l: LedgerLine) => ({ what: l.kind, key: l.key, amount: l.amount, category: l.category }), []);
  const at = useNidhiBook({
    uid, name: "Srinu Chalamalasetti", today, online: true, accounts: live, ledger, entries, categories: useCallback((k: MoneyKind) => categoriesByUse(entries, k), [entries]),
    categoryOf: useCallback((k: MoneyKind, p: string | null | undefined) => categoryOfParty(entries, k, p), [entries]), usualAccount: useCallback(() => "dts", []), rememberAccount: vi.fn(), nameOf, reminders: [], standings: [], eventOf, onSaved: saved, onRefused: refused,
  });
  return { ...at, holds: (id: string) => accountFigures(accounts, ledger).get(id)?.balance };
}
const rest = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const page = async () => { const p = renderHook(() => usePage()); await rest(); return p; };
type Page = Awaited<ReturnType<typeof page>>;
const save = async (p: Page, ...drafts: Draft[]) => { let r!: Awaited<ReturnType<Page["result"]["current"]["book"]["save"]>>; await act(async () => { const job = p.result.current.book.save(drafts); await vi.advanceTimersByTimeAsync(5); r = await job; }); return r; };
const undo = (p: Page, refs: Parameters<Page["result"]["current"]["book"]["undo"]>[0]) => act(async () => { await p.result.current.book.undo(refs); });
const news = () => h.told.map((e) => `${e.act} ${e.what} ${e.amount}`);
const books = () => [...__all("expenses"), ...__all("other_income"), ...__all("money_transfers")];
const look = (state: string) => Object.defineProperty(document, "visibilityState", { configurable: true, value: state });
const internet = (on: boolean) => Object.defineProperty(navigator, "onLine", { configurable: true, value: on });

beforeEach(() => {
  __reset(); localStorage.clear(); vi.useFakeTimers(); vi.setSystemTime(new Date(`${today}T11:00:00+05:30`)); look("visible"); internet(true); n = 0;
  Object.assign(h, { told: [], answer: null, user: { uid: "boss", getIdToken: async () => "token" } }); refused.mockClear(); saved.mockClear();
  vi.stubGlobal("fetch", async (_: string, o: { body: string }) => { h.told.push(JSON.parse(o.body).event); return { status: 200, ok: true, json: async () => ({}) }; });
  seedAccount("dts", "DTS", "bank", 100_000); seedAccount("cash", "Cash", "cash", 3_000, { order: 2 });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("several things in one breath", () => {
  it("an expense, an income and a transfer are written field by field as the forms write them", async () => {
    const p = await page(); await save(p, petrol, balancePaid, toCash);
    const got = { out: __all("expenses")[0], in: __all("other_income")[0], move: __all("money_transfers")[0] };
    for (const d of Object.values(got)) expect(Object.values(d)).not.toContain(undefined);
    __reset();
    await addMoneyEntry({ kind: "expense", date: today, category: "Travel", description: "Petrol", amount: 500, party: "Ramesh", accountId: "dts", paymentMode: "upi" }, "boss", today);
    await addMoneyEntry({ kind: "income", date: today, category: "Other income", description: "Website balance", amount: 60_000.75, party: "Lakshmi Stores", accountId: "dts" }, "boss", today);
    await addTransfer({ date: today, amount: 5_000, fromId: "dts", toId: "cash", note: "" }, "boss", today);
    const plain = (d: object) => ({ ...d, id: "", createdAt: "" });
    expect(plain(got.out)).toEqual(plain(__all("expenses")[0])); expect(plain(got.in)).toEqual(plain(__all("other_income")[0])); expect(plain(got.move)).toEqual(plain(__all("money_transfers")[0]));
  });
  it("paise stay exact, in the entry, in the balance and in what the others hear", async () => {
    const p = await page(); await save(p, draft({ amount: 350.5 }), draft({ amount: 0.1, description: "x" }), draft({ amount: 0.2, description: "y" }));
    expect(__all("expenses").map((e) => e.amount)).toEqual([350.5, 0.1, 0.2]); expect(p.result.current.holds("cash")).toBe(2_649.2);
    await rest(10_001);
    expect(h.told).toHaveLength(1); expect(h.told[0]).toMatchObject({ count: 3, amount: 350.8, account: "Cash" });
  });
  it.each(["expenses", "other_income", "money_transfers"])("%s is refused: none of the three is written, and nobody hears of it", async (which) => {
    const p = await page(); __refuseWrites(which);
    await expect(p.result.current.book.save([petrol, balancePaid, toCash])).rejects.toMatchObject({ code: "permission-denied" });
    await rest(11_000);
    expect(books()).toEqual([]); expect(h.told).toEqual([]); expect(saved).not.toHaveBeenCalled(); expect(localStorage.getItem("dts.money.outbox")).toBeNull();
  });
  it("one above ten crore: all of them wait; ten crore itself is saved", async () => {
    const p = await page();
    await expect(p.result.current.book.save([petrol, draft({ amount: 100_000_001 })])).rejects.toThrow("too large"); expect(books()).toEqual([]);
    await save(p, draft({ amount: 100_000_000 })); expect(__all("expenses")[0].amount).toBe(100_000_000);
    const b = p.result.current.book; expect(["100000000", 100_000_001].map((amount) => missingIn(readDrafts([{ amount, what_for: "Land" }], b).drafts[0]))).toEqual([null, "amount"]);
  });
  it("each kind is one piece of news, in words the server takes", async () => {
    const p = await page(); await save(p, petrol, draft({ date: "2026-12-22" }), toCash); await rest(10_001);
    expect(h.told.map((e) => eventNews(readMoneyEvent(e)!, "Srinu"))).toEqual([
      { type: "money_added", title: "₹850.50 spent · 2 expenses", body: "Petrol, Tea · added by Srinu" }, { type: "money_added", title: "₹5,000 moved · DTS → Cash", body: "added by Srinu" }]);
  });
});

describe("the balance that was typed", () => {
  beforeEach(() => seedAccount("cash", "Cash", "cash", 3_000, { openingDate: "2026-12-20" }));
  it("a day before it stays out of it, a day after moves it, its own day by what was said", async () => {
    const p = await page();
    await save(p, draft({ amount: 100, date: "2026-12-19" })); expect(p.result.current.holds("cash")).toBe(3_000);
    await save(p, draft({ amount: 100, date: "2026-12-21" })); expect(p.result.current.holds("cash")).toBe(2_900);
    await save(p, draft({ amount: 100, date: "2026-12-20" })); expect(p.result.current.holds("cash")).toBe(2_800);
    const { refs } = await save(p, draft({ amount: 100, date: "2026-12-20", held: true })); expect(p.result.current.holds("cash")).toBe(2_800);
    expect(__read("money_accounts/cash")!.inside).toEqual([`expense#${refs[0].id}`]); expect(__read("money_accounts/dts")!.inside).toBeUndefined();
    await undo(p, refs); expect(p.result.current.holds("cash")).toBe(2_800); expect(__all("expenses")).toHaveLength(3);
  });
  it("cash taken out before the box was counted: only the bank goes down", async () => {
    const p = await page(); await save(p, { ...toCash, date: "2026-12-20", held: true });
    expect([p.result.current.holds("dts"), p.result.current.holds("cash")]).toEqual([95_000, 3_000]);
  });
  it("the account was put away while the draft was waiting: it is not saved into it", async () => {
    // Its money is in no total any more: ₹500 are "spent" and the money the page shows stays as it was. The page never offers such an account.
    const p = await page(), waiting = readDrafts([{ amount: 500, what_for: "Tea", account: "Cash" }], p.result.current.book).drafts;
    act(() => seedAccount("cash", "Cash", "cash", 3_000, { archived: true })); await rest();
    await act(async () => { await p.result.current.book.save(waiting).catch(() => undefined); });
    expect(__all("expenses").filter((e) => e.accountId === "cash")).toEqual([]);
  });
});

describe("taken back", () => {
  it("within ten seconds: nothing is left and nobody hears of it, not even after a new start", async () => {
    const p = await page(), { refs } = await save(p, petrol, balancePaid, toCash);
    await rest(9_000); await undo(p, refs); await rest(60_000);
    expect(books()).toEqual([]); expect(h.told).toEqual([]); expect(localStorage.getItem("dts.money.outbox")).toBeNull(); expect(p.result.current.holds("dts")).toBe(100_000);
  });
  it("later: the others heard of it, and hear of this, each line for itself", async () => {
    const p = await page(), { refs } = await save(p, petrol, draft()); await rest(10_001);
    expect(news()).toEqual(["added expense 850.5"]);
    await undo(p, refs); await rest();
    expect(news().slice(1).sort()).toEqual(["deleted expense 350.5", "deleted expense 500"]);
  });
  it("it did not work: the entry stays, and so does its news", async () => {
    const p = await page(), { refs } = await save(p, petrol); __refuseWrites("expenses");
    await expect(p.result.current.book.undo(refs)).rejects.toThrow(); await rest(11_000);
    expect(books()).toHaveLength(1); expect(news()).toEqual(["added expense 500"]);
  });
  it("deleted by hand before: Undo is quiet", async () => {
    const p = await page(), { refs } = await save(p, petrol); await rest(10_001);
    await act(async () => { const { deleteDoc, doc } = await import("./memoryFirestore"); await deleteDoc(doc({}, "expenses", refs[0].id)); });
    await undo(p, refs); await rest(); expect(news()).toEqual(["added expense 500"]);
  });
  it("Undo in time on a slow line: still nobody hears of it", async () => {
    // Pressed after eight seconds, answered after eleven: the ten seconds go on running meanwhile, and every phone rings twice.
    const p = await page(), { refs } = await save(p, petrol); await rest(8_000);
    h.answer = new Promise((done) => setTimeout(done, 3_000));
    await act(async () => { const job = p.result.current.book.undo(refs); await vi.advanceTimersByTimeAsync(3_100); await job; }); await rest(60_000);
    expect(books()).toEqual([]); expect(news()).toEqual([]);
  });
});

describe("closed, and without internet", () => {
  it("the app goes into the background right after saving: the others are told at once, and once", async () => {
    const p = await page(); await save(p, petrol); look("hidden"); act(() => { document.dispatchEvent(new Event("visibilitychange")); }); await rest();
    expect(news()).toEqual(["added expense 500"]); act(() => { window.dispatchEvent(new Event("pagehide")); }); p.unmount(); await rest(20_000); expect(h.told).toHaveLength(1);
  });
  it("the page is left: told at once", async () => { const p = await page(); await save(p, petrol); p.unmount(); await rest(); expect(news()).toEqual(["added expense 500"]); });
  it("no internet: kept, in the book, and told when it is back, under the name of who did it", async () => {
    const p = await page(), online = globalThis.fetch;
    vi.stubGlobal("fetch", async () => { throw new TypeError("Failed to fetch"); }); internet(false); h.answer = new Promise(() => undefined);
    expect((await save(p, petrol, balancePaid)).kept).toBe(true); expect(books()).toHaveLength(2); expect(p.result.current.holds("dts")).toBe(159_500.75);
    await rest(10_001); p.unmount();
    const waiting = JSON.parse(localStorage.getItem("dts.money.outbox")!) as { uid: string; event: MoneyEvent }[]; expect(waiting.map((w) => [w.uid, w.event.amount])).toEqual([["boss", 500], ["boss", 60_000.75]]);
    vi.stubGlobal("fetch", online); const { flushMoneyNews } = await import("@/services/moneyNews");
    h.user = { uid: "govardhan", getIdToken: async () => "t" }; await flushMoneyNews(); expect(h.told).toEqual([]);
    h.user = { uid: "boss", getIdToken: async () => "t" }; await flushMoneyNews(); await flushMoneyNews(); expect(news()).toEqual(["added expense 500", "added income 60000.75"]);
  });
  it("taken back without internet: nobody ever hears of either", async () => {
    const p = await page(); internet(false); h.answer = new Promise(() => undefined);
    const { refs } = await save(p, petrol); await act(async () => { const j = p.result.current.book.undo(refs); await vi.advanceTimersByTimeAsync(5); await j; }); await rest(60_000);
    expect(books()).toEqual([]); expect(h.told).toEqual([]);
  });
  it("kept, and refused by the server later: said here once, told to nobody", async () => {
    const p = await page(); internet(false);
    let no!: (e: Error) => void; h.answer = new Promise((_, r) => { no = r; }); h.answer.catch(() => undefined);
    expect((await save(p, petrol)).kept).toBe(true); no(Object.assign(new Error("no"), { code: "permission-denied" })); await rest(30_000);
    expect(refused).toHaveBeenCalledTimes(1); expect(h.told).toEqual([]);
  });
});

describe("what goes to Google with every talk", () => {
  const usual = (description: string, category: string, more: object = {}) => { for (const day of ["2026-12-19", "2026-12-20", "2026-12-21"]) seedExpense(day, 120, category, description, more); };
  const brief = async () => JSON.stringify((await page()).result.current.book.brief);
  it("no client, no payee, no balance", async () => {
    usual("Auto Ramesh", "Travel", { party: "Ramesh" }); usual("Suresh", "Repairs & maintenance", { party: "Suresh" });
    __seed("other_income/i1", { date: today, amount: 60_000, category: "Other income", description: "Lakshmi Stores website", party: "Lakshmi Stores", accountId: "dts" });
    const b = await brief(); expect(JSON.parse(b).habits).toHaveLength(2); expect(b).toContain('"name":"Srinu"');
    expect(b).not.toMatch(/Ramesh|Suresh|Lakshmi|Chalamalasetti|100000|60000|3000/);
  });
  it("a payee written only in the words of an entry stays on the phone, too", async () => { usual("Auto Ramesh", "Travel"); expect(await brief()).not.toMatch(/Ramesh/); });
  it("a phone number in the words of an entry stays on the phone", async () => { usual("Recharge 9848012345", "Internet & phone"); expect(await brief()).not.toMatch(/9848012345/); });
});

describe("the usual things", () => {
  const usual = async () => (await page()).result.current.habits;
  it("tea written in ten ways is one tea; the rent of the month is not offered", async () => {
    ["Tea", "tea", "TEA", "Tea 2", "tea.", "Tea ", "3 tea", "Tea!", "tea (4)", "Tea"].forEach((words, i) => seedExpense(`2026-12-${11 + i}`, i % 3 ? 350 : 380, "Food & refreshments", words));
    seedExpense("2026-12-05", 25_000, "Rent", "Office rent Dec"); seedExpense("2026-11-25", 25_000, "Rent", "Office rent Nov");
    const all = await usual(); expect(all).toHaveLength(1); expect(all[0]).toMatchObject({ amount: 350, accountId: "cash", today: false });
  });
  it("one tap writes it for today; its account is gone: into the usual one", async () => {
    for (const d of ["19", "20", "21"]) seedExpense(`2026-12-${d}`, 350.5, "Food & refreshments", "Tea");
    seedAccount("cash", "Cash", "cash", 3_000, { archived: true });
    const p = await page(), [tea] = p.result.current.habits, d = draftOfHabit(tea, today, "dts"); expect(draftProblem(d, today)).toBeNull();
    await save(p, d); expect(__all("expenses").at(-1)).toMatchObject({ amount: 350.5, date: today, accountId: "dts", description: "Tea", party: null }); expect(p.result.current.habits[0].today).toBe(true);
  });
  it("two different things are not one: 'Market' and 'Decoration' are no months", async () => {
    // Every word that begins like a month is thrown out (mar…, dec…, may…, jun…): both are "" then, and one tap writes "Decoration" with the amount of the market.
    seedExpense("2026-12-18", 300, "Miscellaneous", "Market"); seedExpense("2026-12-20", 300, "Miscellaneous", "Market"); seedExpense("2026-12-21", 300, "Miscellaneous", "Market"); seedExpense("2026-12-22", 2_000, "Miscellaneous", "Decoration");
    expect((await usual()).map((x) => [x.description, x.amount])).toEqual([["Market", 300]]);
  });
  it("a tie goes to the latest amount, and a day to come is nobody's habit", () => {
    const e = (date: string, amount: number) => toMoneyEntry("expense", date, { date, amount, category: "Travel", description: "Petrol", createdAt: { seconds: 1 } });
    expect(habitsOf([e("2026-12-20", 500), e("2026-12-22", 600)], today)[0]).toMatchObject({ amount: 600 }); expect(habitsOf([e("2026-12-24", 500), e("2026-12-25", 500), e("2026-12-26", 500)], today)).toEqual([]);
  });
});

describe("drafts", () => {
  it("a day that is in no calendar is not written into the book", async () => {
    // "31 November": the browser reads it as 1 December, the book keeps "2026-11-31", and neither November nor December (calendar months) shows the money.
    seedAccount("cash", "Cash", "cash", 3_000, { since: "2026-11-01", openingDate: "2026-11-01" });
    const p = await page(), { drafts } = readDrafts([{ amount: 500, what_for: "Tea", account: "Cash", date: "2026-11-31" }], p.result.current.book);
    for (const d of drafts) expect(d.date).not.toBe("2026-11-31");
  });
  it("put right, each keeps its own place: the tea stays the tea when the list is turned round", () => {
    const tea = draft({ amount: 20 }), tea2 = draft({ amount: 40 });
    expect(matchDrafts([tea, petrol], [{ ...petrol, amount: 600 }, tea])).toEqual([{ at: 1, sure: true }, { at: 0, sure: true }]);
    expect(matchDrafts([tea, tea2], [{ ...tea2, amount: 45 }, tea]).map((m) => m.at)).toEqual([1, 0]); expect(matchDrafts([tea], [petrol, tea]).map((m) => m.at)).toEqual([-1, 0]);
  });
});

describe("reminders", () => {
  const seen = async (uid: string) => { const r = renderHook((p: { uid: string }) => useReminders(p.uid, true), { initialProps: { uid } }); await rest(); return r; };
  it("noted for the one who asked, beside what is in that document, and for nobody else", async () => {
    __seed("notification_state/boss", { clearedUpTo: 5, moneyNews: { a: { title: "x", at: 1 } } }); const p = await page();
    await act(async () => { await p.result.current.book.remind("GST", "2027-01-20"); vi.advanceTimersByTime(5); await p.result.current.book.remind("GST", "2027-01-20"); });
    expect(__read("notification_state/boss")).toMatchObject({ clearedUpTo: 5, moneyNews: { a: { title: "x" } } });
    const mine = await seen("boss"); expect(mine.result.current.reminders.map((r) => r.what)).toEqual(["GST", "GST"]); expect((await seen("govardhan")).result.current.reminders).toEqual([]);
    await act(async () => { await mine.result.current.drop(mine.result.current.reminders[0]); }); expect(mine.result.current.reminders).toHaveLength(1); // the other one stays
  });
  it("yesterday's and today's stand there, 31 February comes on 1 March; put off, the phone is told again", async () => {
    const r = (date: string, more = {}) => ({ what: date, date, at: 1, ...more });
    __seed("notification_state/boss", { moneyReminders: { a: r(today), b: r("2026-12-22", { told: "2026-12-22" }), c: r("2027-02-31"), d: null, e: { what: " ", date: today } } });
    const all = remindersIn(__read("notification_state/boss")); expect(all.map((x) => x.id)).toEqual(["b", "a", "c"]); expect(toTell(all, today).map((x) => x.id)).toEqual(["a"]);
    expect(isDue(all[2], "2027-02-28")).toBe(false); expect(isDue(all[2], "2027-03-01")).toBe(true);
    const mine = await seen("boss"); await act(async () => { await mine.result.current.put(all[0], "2026-12-24"); });
    expect(toTell(mine.result.current.reminders, "2026-12-24").map((x) => x.id)).toEqual(["a", "b"]);
    const done = vi.fn(); render(<Reminders due={all.slice(0, 2)} today={today} onDone={done} onTomorrow={vi.fn()} />); fireEvent.click(document.querySelectorAll('[data-test="reminder-done"]')[1]); expect(done).toHaveBeenCalledWith(all[1]);
  });
});

describe("a recording", () => {
  it("stops when the app is put away: nobody hears it behind the lock", () => {
    const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined); render(<VoicePlayer voice={{ url: "https://x/a.wav", seconds: 6 }} />);
    const look = (state: string) => { Object.defineProperty(document, "visibilityState", { configurable: true, value: state }); document.dispatchEvent(new Event("visibilitychange")); };
    look("visible"); expect(pause).not.toHaveBeenCalled(); look("hidden"); expect(pause).toHaveBeenCalledTimes(1); look("visible"); pause.mockRestore();
  });
  it("does not play: said, and a second tap tries again", async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockRejectedValueOnce(new Error("no")).mockResolvedValue(undefined);
    render(<VoicePlayer voice={{ url: "https://x/a.wav", seconds: 67, text: "Tea 350" }} />); const tap = () => { fireEvent.click(document.querySelector('[data-test="voice-play"]')!); return rest(); };
    expect(document.body.textContent).toContain("1:07"); await tap(); expect(document.querySelector('[role="alert"]')).toBeTruthy();
    await tap(); expect(document.querySelector('[role="alert"]')).toBeNull(); expect(play).toHaveBeenCalledTimes(2); play.mockRestore();
  });
});
