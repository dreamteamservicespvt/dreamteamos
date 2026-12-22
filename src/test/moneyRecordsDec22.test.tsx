process.env.TZ = "Asia/Kolkata";

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { MoneyAccount } from "@/utils/moneyAccounts";

/**
 * What the money book reads (2026-12-22): only what moved since the books were opened. The page is opened many times a day on a phone, and
 * the free plan's reads are shared by the whole of DTS-OS. Whatever is left out here would be missing from a balance, so it is tested line by line.
 */
vi.mock("firebase/firestore", async () => import("./memoryFirestore"));
vi.mock("@/services/firebase", () => ({ db: {}, auth: {} }));
const mem = await import("./memoryFirestore");
const { reachOf, useMoneyRecords, usePeopleNames } = await import("@/hooks/useMoneyRecords");
const { fetchAutoRecords } = await import("@/services/moneyAuto");

const TODAY = "2026-12-22";
const ts = (day: string, time = "12:00:00") => mem.Timestamp.fromDate(new Date(`${day}T${time}`));
const account = (id: string, over: object = {}) => mem.__seed(`money_accounts/${id}`, { name: id, kind: "bank", openingBalance: 100, openingDate: "2026-12-10", salesLand: id === "dts", archived: false, order: 1, ...over });
const lead = (id: string, written: string, over: object = {}) => mem.__seed(`leads/${id}`, { displayName: id, saleDone: true, lastUpdated: ts(written), createdAt: ts("2026-10-01"), saleItems: [], ...over });
const paid = (id: string, day: string) => mem.__seed(`payroll_lines/${id}`, { memberName: id, netSalary: 1, paymentStatus: "completed", paidAt: ts(day) });
const settled = (id: string, day: string) => mem.__seed(`commission_settlements/${id}`, { memberName: id, amount: 1, paidAt: ts(day) });
const spent = (id: string, date: string) => mem.__seed(`expenses/${id}`, { date, category: "Rent", description: id, amount: 1, accountId: "dts" });
const ids = (list: { id: string }[] | undefined) => (list ?? []).map((x) => x.id).sort();
const trouble = vi.fn();
const book = () => renderHook(() => useMoneyRecords("u1", TODAY, trouble));
const ready = async (view: ReturnType<typeof book>) => { await waitFor(() => expect(view.result.current.loading).toBe(false)); return view.result.current; };

beforeEach(() => {
  mem.__reset(); trouble.mockClear();
  lead("before", "2026-12-09"); lead("that-morning", "2026-12-10", { lastUpdated: ts("2026-12-10", "00:00:00") }); lead("after", "2026-12-20"); lead("no-sale", "2026-12-20", { saleDone: false });
  paid("old", "2026-12-09"); paid("new", "2026-12-11"); settled("old", "2026-11-01"); settled("new", "2026-12-12");
  spent("ancient", "2026-05-01"); spent("autumn", "2026-10-05"); spent("now", "2026-12-21");
});
afterEach(cleanup);

describe("how far back the books are read", () => {
  const acc = (openingDate: string, archived = false) => ({ openingDate, archived }) as MoneyAccount;
  it("from the earliest live account; entries three months at least, for the usual bills", () => {
    expect(reachOf([acc("2026-12-20"), acc("2026-12-10"), acc("2025-01-01", true)], TODAY)).toEqual({ auto: "2026-12-10", entries: "2026-09-01" });
    expect(reachOf([acc("2026-06-15")], TODAY)).toEqual({ auto: "2026-06-15", entries: "2026-06-15" });
    // Typed again yesterday, its entries stay on the page, so they are still read.
    expect(reachOf([{ ...acc("2026-12-21"), since: "2026-06-15" }], TODAY)).toEqual({ auto: "2026-06-15", entries: "2026-06-15" });
  });
  it("before the first account: every entry, and today's sales for the balance about to be typed", () => {
    expect(reachOf([], TODAY)).toEqual({ auto: TODAY, entries: "" });
    expect(reachOf([acc("")], TODAY)).toEqual({ auto: TODAY, entries: "" });
  });
});

describe("the records of the book", () => {
  it("are what moved since it was opened, and nothing older", async () => {
    account("dts");
    const { records, accounts } = await ready(book());
    expect(ids(accounts)).toEqual(["dts"]);
    expect(ids(records.leads)).toEqual(["after", "that-morning"]);
    expect(ids(records.payroll)).toEqual(["new"]);
    expect(ids(records.settlements)).toEqual(["new"]);
    expect(ids(records.entries)).toEqual(["autumn", "now"]);
    expect(trouble).not.toHaveBeenCalled();
  });
  it("without the index they are read the dearer way, with the same figures", async () => {
    account("dts"); mem.__missingIndex("leads");
    const { records } = await ready(book());
    expect(ids(records.leads)).toEqual(["after", "before", "that-morning"]); // the ledger leaves out what is older by itself
    expect(trouble).not.toHaveBeenCalled();
    expect(ids((await fetchAutoRecords("2026-12-10")).leads)).toEqual(["after", "before", "that-morning"]);
  });
  it("are live: a sale approved now arrives by itself", async () => {
    account("dts");
    const view = book(); await ready(view);
    act(() => lead("before", "2026-12-22"));
    await waitFor(() => expect(ids(view.result.current.records.leads)).toEqual(["after", "before", "that-morning"]));
  });
  it("an account opened for an earlier day widens them, and no balance shows until they are here", async () => {
    account("dts");
    const seen: [boolean, number][] = [];
    const view = renderHook(() => { const b = useMoneyRecords("u1", TODAY, trouble); seen.push([b.loading, b.records.leads.length]); return b; });
    await waitFor(() => expect(view.result.current.loading).toBe(false));
    act(() => account("cash", { openingDate: "2026-10-01", kind: "cash" }));
    await waitFor(() => expect(view.result.current.records.leads).toHaveLength(3));
    await waitFor(() => expect(view.result.current.loading).toBe(false));
    // Two accounts known and only the narrow records: that render must say it is still loading.
    expect(seen.filter(([loading]) => !loading).map(([, n]) => n)).toEqual(expect.arrayContaining([2, 3]));
    const known = seen.findIndex(([loading, n], i) => i > 0 && loading && n === 2 && !seen[i - 1][0]);
    expect(known).toBeGreaterThan(0);
  });
  it("a balance typed again for today asks for nothing more", async () => {
    account("dts");
    const view = book(); await ready(view);
    act(() => account("dts", { openingDate: TODAY }));
    await waitFor(() => expect(view.result.current.accounts[0].openingDate).toBe(TODAY));
    expect(view.result.current.loading).toBe(false);
    expect(view.result.current.records.leads).toHaveLength(2);
  });
  it("for an earlier day they are read once; while loading, a change of the accounts is refused", async () => {
    account("dts");
    const view = book();
    await expect(view.result.current.bookSince(TODAY)).rejects.toThrow("still loading");
    const { bookSince, records } = await ready(view);
    expect((await bookSince("2026-12-15")).records).toBe(records);
    const { records: wide } = await bookSince("2026-10-01");
    expect(ids(wide.leads)).toEqual(["after", "before", "that-morning"]);
    expect(ids(wide.payroll)).toEqual(["new", "old"]);
    expect(wide.entries).toBe(records.entries);
  });
  it("a balance typed for now waits for the server: what this phone had kept may be without this morning's sale", async () => {
    account("dts"); mem.__unanswered("leads");
    const view = book();
    act(() => mem.__answer("leads")); await ready(view);
    expect((await view.result.current.bookSince(TODAY, true)).accounts.map((a) => a.id)).toEqual(["dts"]);

    // Another phone, that only has its own memory yet.
    cleanup(); mem.__unanswered("expenses");
    const slow = book(); await ready(slow);
    let answer: unknown;
    const asked = slow.result.current.bookSince(TODAY, true).then((b) => { answer = b.records; });
    await act(async () => { await new Promise((r) => setTimeout(r, 150)); });
    expect(answer).toBeUndefined();
    act(() => mem.__answer("expenses"));
    await asked;
    expect(ids((answer as { entries: { id: string }[] }).entries)).toEqual(["autumn", "now"]);
  });
  it("without internet it says so at once, and nothing is typed on top of old figures", async () => {
    account("dts"); mem.__unanswered("payroll_lines");
    const { bookSince, records } = await ready(book());
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    await expect(bookSince(TODAY, true)).rejects.toThrow("needs the internet");
    expect((await bookSince(TODAY)).records).toBe(records); // a new name or an archived account can wait
    online.mockRestore();
  });
  it("a refused read says so once and never leaves the page waiting", async () => {
    account("dts"); mem.__failReads("leads"); mem.__failReads("payroll_lines");
    const { records } = await ready(book());
    expect([records.leads, records.payroll]).toEqual([[], []]);
    expect(trouble).toHaveBeenCalledTimes(1); // the salaries may be closed to somebody; the sales may not
  });
  it("a phone that has not reached the server yet does not say there are no accounts: a second set would be typed", async () => {
    account("dts"); mem.__unanswered("money_accounts");
    const view = book();
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(view.result.current).toMatchObject({ loading: true, refused: false, accounts: [] });
    act(() => mem.__answer("money_accounts"));
    expect((await ready(view)).accounts.map((a) => a.id)).toEqual(["dts"]);
  });
  it("there really are none: the page hears it as soon as the server says so", async () => {
    mem.__unanswered("money_accounts");
    const view = book();
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(view.result.current.loading).toBe(true);
    act(() => mem.__answer("money_accounts"));
    expect((await ready(view)).accounts).toEqual([]);
  });
  it("accounts that may not be read are no empty book either", async () => {
    account("dts"); mem.__failReads("money_accounts");
    const view = book();
    await waitFor(() => expect(view.result.current.refused).toBe(true));
    expect(view.result.current.loading).toBe(true);
  });
});

describe("the names of the people", () => {
  it("each read once, empty until it comes", async () => {
    mem.__seed("users/a", { name: "Srinu" }); mem.__seed("users/b", { name: " Govardhan " });
    const view = renderHook(({ uids }) => usePeopleNames(uids), { initialProps: { uids: ["a", undefined, "a"] as (string | undefined)[] } });
    expect(view.result.current("a")).toBe("");
    await waitFor(() => expect(view.result.current("a")).toBe("Srinu"));
    const before = view.result.current;
    view.rerender({ uids: ["a", "b", "gone"] });
    await waitFor(() => expect(view.result.current("b")).toBe("Govardhan"));
    await waitFor(() => expect(view.result.current("gone")).toBe("Team member"));
    expect(view.result.current(undefined)).toBe("");
    // A list that keeps its rows must hear that a name has come.
    expect(view.result.current).not.toBe(before);
  });
});
