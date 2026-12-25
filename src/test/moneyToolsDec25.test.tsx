process.env.TZ = "Asia/Kolkata";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { AppUser, Lead } from "@/types";
import { owingClients, reminderText } from "@/utils/moneyCollect";
import { reportOf, sharesOf } from "@/utils/moneyReport";
import type { LedgerLine, MoneyAccount } from "@/utils/moneyAccounts";

/**
 * The tools under the accounts (2026-12-25, owner's plan parts 6 and 7): budgets, what is coming, what clients owe, the report on one page,
 * the whole book searched, and the two notices that lead in here ("Paid, add it", a limit).
 */
const toast = vi.hoisted(() => vi.fn());
const told = vi.hoisted(() => vi.fn((_event: Record<string, unknown>) => "id1"));
vi.mock("firebase/firestore", () => import("./memoryFirestore"));
vi.mock("@/services/firebase", () => ({ db: {}, auth: {} }));
vi.mock("@/services/moneyNews", () => ({ tellMoney: told, holdMoneyNews: told, sendMoneyNews: vi.fn(), forgetMoneyNews: vi.fn(), startMoneyNews: () => () => {} }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }), toast }));
vi.mock("@/components/money/nidhi/engine", () => ({ makeNidhi: () => { throw new Error("not loaded"); } }));
/** jsdom draws nothing: what is given to the paper is looked at instead. */
const drawn = vi.hoisted(() => vi.fn());
vi.mock("@/components/money/tools/reportPaper", () => ({ drawReport: drawn, reportFile: async (_c: unknown, name: string) => new File(["%PDF"], name, { type: "application/pdf" }) }));

(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
const mem = await import("./memoryFirestore");
const { default: IncomeExpenses } = await import("@/pages/shared/IncomeExpenses");
const { useAuthStore } = await import("@/store/authStore");
type Shell = Parameters<typeof IncomeExpenses>[0]["shell"];

const find = (name: string) => document.querySelector<HTMLElement>(`[data-test="${name}"]`);
const tid = (name: string) => { const el = find(name); if (!el) throw new Error(`no [data-test=${name}]`); return el; };
const all = (name: string) => [...document.querySelectorAll<HTMLElement>(`[data-test="${name}"]`)];
const come = (name: string) => waitFor(() => tid(name));
const tap = (name: string) => fireEvent.click(tid(name));
const sheet = () => document.querySelector(".mn-sheet");
const titles = () => toast.mock.calls.map((c) => c[0].title);
const limits = () => told.mock.calls.map((c) => c[0]).filter((e) => e.act === "limit");
const start = async (to = "/money", shell?: Shell) => {
  render(<MemoryRouter initialEntries={[to]}><IncomeExpenses shell={shell} /></MemoryRouter>);
  await waitFor(() => expect(tid("hero")).not.toHaveAttribute("aria-busy"));
};
const expense = (id: string, over: object = {}) => mem.__seed(`expenses/${id}`, { date: "2026-12-21", category: "Food", description: "Lunch", amount: 500, accountId: "cash", addedBy: "u2", ...over });
const rent = (over: object = {}) => expense("rent", { date: "2026-11-20", category: "Rent", description: "Office rent Nov", amount: 25000, accountId: "dts", party: "Landlord", ...over });
const book = (id: string) => mem.__read(`expenses/${id}`);
const added = () => mem.__all("expenses").filter((e) => e.date === "2026-12-22");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-22T06:00:00.000Z"));
  vi.clearAllMocks(); localStorage.clear(); mem.__reset();
  mem.__seed("money_accounts/dts", { name: "DTS", kind: "bank", openingBalance: 100000, openingDate: "2026-12-10", salesLand: true, archived: false, order: 1 });
  mem.__seed("money_accounts/cash", { name: "Cash", kind: "cash", openingBalance: 5000, openingDate: "2026-12-10", salesLand: false, archived: false, order: 2 });
  expense("e1");
  useAuthStore.setState({ user: { uid: "me", name: "Anil", role: "tech_admin", isActive: true } as unknown as AppUser, loading: false });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("the tiles", () => {
  it("say how things stand; My details stands first in the app only", async () => {
    rent();
    await start("/money", { title: "Money", tools: null, onDetails: vi.fn() });
    expect(tid("tools").querySelectorAll("button")).toHaveLength(5);
    expect(tid("tools").querySelector("button")).toBe(tid("my-details"));
    await waitFor(() => expect(tid("coming").getAttribute("aria-label")).toContain("₹50,000 in 30 days"));
    expect(tid("budget").getAttribute("aria-label")).toContain("Set a limit");
    cleanup();
    await start();
    expect(find("my-details")).toBeNull();
    expect(tid("tools").querySelectorAll("button")).toHaveLength(4);
  });
  it("a reader sees no client's debts", async () => {
    useAuthStore.setState({ user: { uid: "x", name: "Lead", role: "tech_team_leader", isActive: true } as unknown as AppUser });
    await start();
    expect(find("collect")).toBeNull();
  });
});

describe("budgets", () => {
  it("one is set, shown with what is gone, changed and removed", async () => {
    await start();
    await waitFor(() => expect(tid("budget").getAttribute("aria-label")).toContain("Set a limit"));
    tap("budget");
    fireEvent.click(await come("budget-add"));
    fireEvent.click(all("budget-category").find((b) => b.textContent === "Food")!);
    fireEvent.change(tid("budget-amount"), { target: { value: "0" } });
    tap("budget-save");
    await come("budget-error");
    expect(mem.__read("money_settings/book")).toBeUndefined();
    fireEvent.change(tid("budget-amount"), { target: { value: "2000" } });
    tap("budget-save");
    await waitFor(() => expect(mem.__read("money_settings/book")).toMatchObject({ budgets: { Food: 2000 } }));
    const row = await come("budget-row");
    expect(row.textContent).toContain("₹500 of ₹2,000");
    expect(tid("budget").getAttribute("aria-label")).toContain("25% used");
    fireEvent.click(row.querySelector("button")!);
    fireEvent.click(await come("budget-remove"));
    await waitFor(() => expect(mem.__read("money_settings/book")).toMatchObject({ budgets: {} }));
    await waitFor(() => expect(find("budget-row")).toBeNull());
  });
  it("only this pay month counts, and the link of the notice opens it", async () => {
    mem.__seed("money_settings/book", { budgets: { Food: 400 } });
    mem.__seed("money_accounts/cash", { name: "Cash", kind: "cash", openingBalance: 5000, openingDate: "2026-12-01", salesLand: false, archived: false, order: 2 });
    expense("before", { date: "2026-12-09", amount: 900 });
    await start("/money?do=budget");
    expect((await come("budget-row")).textContent).toContain("₹500 of ₹400 · ₹100 over");
  });
});

describe("a limit that is crossed", () => {
  it("is told once, when it happens; what stood there already is not", async () => {
    mem.__seed("money_settings/book", { budgets: { Food: 1000 } });
    mem.__seed("money_accounts/cash", { name: "Cash", kind: "cash", openingBalance: 5000, openingDate: "2026-12-10", salesLand: false, archived: false, order: 2, lowAt: 4300 });
    await start();
    await waitFor(() => expect(tid("budget").getAttribute("aria-label")).toContain("50% used"));
    expect(limits()).toEqual([]);
    act(() => expense("e2", { amount: 350 }));
    await waitFor(() => expect(limits()).toHaveLength(2));
    expect(limits()).toEqual(expect.arrayContaining([
      expect.objectContaining({ account: "Cash", amount: 4150, before: 4300 }),
      expect.objectContaining({ category: "Food", amount: 850, before: 1000, mark: 80 }),
    ]));
    act(() => expense("e3", { amount: 10 }));
    await waitFor(() => expect(tid("budget").getAttribute("aria-label")).toContain("86% used"));
    expect(limits()).toHaveLength(2);
    act(() => expense("e4", { amount: 200 }));
    await waitFor(() => expect(limits()).toHaveLength(3));
    expect(limits()[2]).toMatchObject({ mark: 100 });
  });
  it("a budget set under what is spent already rings nobody", async () => {
    await start();
    act(() => mem.__seed("money_settings/book", { budgets: { Food: 100 } }));
    await waitFor(() => expect(tid("budget").getAttribute("aria-label")).toContain("₹400 over"));
    expect(limits()).toEqual([]);
  });
});

describe("“Paid, add it” on a notice", () => {
  const paid = (key: string): Shell => ({ title: "Money", tools: null, takeBills: async () => (key ? [key] : []) });
  const keyOfRent = async () => {
    const { billsDue } = await import("@/utils/moneyRepeat");
    return billsDue([{ id: "rent", kind: "expense", ...book("rent") } as never], "2026-12-22")[0].key;
  };
  it("writes it down as last time, for today, with an Undo", async () => {
    rent();
    await start("/money?do=paid", paid(await keyOfRent()));
    await waitFor(() => expect(added()).toHaveLength(1));
    expect(added()[0]).toMatchObject({ category: "Rent", amount: 25000, accountId: "dts", description: "Office rent Dec", party: "Landlord" });
    await waitFor(() => expect(titles()).toContain("Office rent Dec added"));
    expect(sheet()).toBeNull();
    act(() => { toast.mock.calls.find((c) => c[0].title === "Office rent Dec added")![0].action.props.onClick(); });
    await waitFor(() => expect(added()).toHaveLength(0));
  });
  it("two answered at once are both added, with one Undo for both", async () => {
    rent(); expense("net", { date: "2026-11-21", category: "Internet & phone", description: "Fibre", amount: 999, accountId: "cash" });
    const { billsDue } = await import("@/utils/moneyRepeat");
    const keys = billsDue(["rent", "net"].map((id) => ({ id, kind: "expense", ...book(id) }) as never), "2026-12-22").map((b) => b.key);
    expect(keys).toHaveLength(2);
    await start("/money?do=paid", { title: "Money", tools: null, takeBills: async () => keys });
    await waitFor(() => expect(added()).toHaveLength(2));
    await waitFor(() => expect(titles()).toContain("2 bills added"));
    const said = toast.mock.calls.find((c) => c[0].title === "2 bills added")![0];
    expect(said.description).toContain("₹25,999");
    expect(sheet()).toBeNull();
    act(() => { said.action.props.onClick(); });
    await waitFor(() => expect(added()).toHaveLength(0));
  });
  it("adds nothing when somebody was faster", async () => {
    rent();
    const key = await keyOfRent();
    expense("rent2", { date: "2026-12-20", category: "Rent", description: "Office rent Dec", amount: 25000, accountId: "dts", party: "Landlord" });
    await start("/money?do=paid", paid(key));
    await waitFor(() => expect(titles()).toContain("Nothing to add"));
    expect(added()).toHaveLength(0);
  });
  it("opens the form when only a person knows whether today's balance held it", async () => {
    rent();
    mem.__seed("money_accounts/dts", { name: "DTS", kind: "bank", openingBalance: 100000, openingDate: "2026-12-22", since: "2026-12-10", salesLand: true, archived: false, order: 1 });
    await start("/money?do=paid", paid(await keyOfRent()));
    expect((await come("amount") as HTMLInputElement).value).toBe("25,000");
    expect(added()).toHaveLength(0);
  });
  it("without the bill's name it leads to the bills", async () => {
    rent();
    await start("/money?do=paid", paid(""));
    await come("amount");
    expect(added()).toHaveLength(0);
  });
});

describe("coming up", () => {
  it("the bills of the next 30 days, what is left after them, and one tap to add", async () => {
    rent();
    mem.__seed("notification_state/me", { moneyReminders: { r1: { what: "GST", date: "2027-01-05" }, r2: { what: "Later", date: "2027-03-05" } } });
    await start();
    await waitFor(() => expect(tid("coming").getAttribute("aria-label")).toContain("₹50,000"));
    tap("coming");
    expect((await come("coming-after")).textContent).toBe("₹54,500");
    // December's is late, January's falls inside the 30 days: only the first can be added now.
    expect(all("coming-bill").map((b) => b.textContent)).toEqual([expect.stringContaining("Was due 20 Dec"), expect.stringContaining("20 Jan")]);
    expect(all("coming-reminder").map((b) => b.textContent)).toEqual([expect.stringContaining("GST")]);
    expect(all("coming-add")).toHaveLength(1);
    fireEvent.click(tid("coming-add"));
    expect((await come("amount") as HTMLInputElement).value).toBe("25,000");
  });
});

const sale = (over: object = {}) => ({ saleId: "s1", amount: 5000, partialPayment: true, payments: [{ id: "p1", amount: 2000, collectedAt: new Date("2026-12-12T06:00:00Z") }], category: "ai_ads", verificationStatus: "verified", saleDate: "2026-12-12", ...over });
const lead = (id: string, items: object[], over: object = {}) => ({ id, displayName: "Ravi Traders", phone: "9876543210", saleDone: true, saleItems: items, ...over }) as unknown as Lead;

describe("what clients owe", () => {
  it("one line for each client, approved sales only, the largest first", () => {
    const list = owingClients([
      lead("a", [sale(), sale({ saleId: "s2", amount: 1000, payments: [{ id: "p2", amount: 400, collectedAt: new Date("2026-12-13T06:00:00Z") }] })]),
      lead("b", [sale({ amount: 9000 })], { displayName: "Big" }),
      lead("c", [sale({ verificationStatus: "pending" })]), lead("d", [sale({ verificationStatus: "rejected" })]),
    ]);
    expect(list.map((o) => [o.name, o.total, o.sales.length])).toEqual([["Big", 7000, 1], ["Ravi Traders", 3600, 2]]);
  });
  it("the message is exact, friendly, and calls nobody by a number", () => {
    const [one] = owingClients([lead("a", [sale()])]);
    expect(reminderText(one, "Dream Team Services")).toMatch(/^Hello Ravi Traders, this is Dream Team Services\. A small reminder: ₹3,000 is still to be paid for .+ \(₹2,000 of ₹5,000 received, thank you\)\./);
    expect(reminderText({ ...one, name: "9876543210" }, "DTS")).toMatch(/^Hello, this is DTS/);
    expect(reminderText({ ...one, total: 3600, sales: [one.sales[0], { ...one.sales[0], pending: 600 }] }, "DTS")).toContain("₹3,600 is still to be paid:\n• ");
  });
  it("on the screen: the client, the words, WhatsApp with them", async () => {
    const { id: _id, ...data } = lead("a", [sale()]);
    mem.__seed("leads/a", { ...data, lastUpdated: "2026-12-12" });
    await start();
    tap("collect");
    expect((await come("collect-total")).textContent).toBe("₹3,000");
    tap("collect-client");
    fireEvent.change(await come("collect-text"), { target: { value: "Pay please" } });
    expect(tid("collect-whatsapp").getAttribute("href")).toMatch(/9876543210.*Pay%20please/);
  });
});

describe("the whole book", () => {
  it("is searched, also outside the days on the screen; the days come back with the search gone", async () => {
    mem.__seed("money_accounts/cash", { name: "Cash", kind: "cash", openingBalance: 5000, openingDate: "2026-11-01", salesLand: false, archived: false, order: 2 });
    expense("old", { date: "2026-11-15", description: "Printer ink", category: "Office", amount: 750 });
    await start();
    expect(document.body.textContent).not.toContain("Printer ink");
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    fireEvent.change(await screen.findByRole("searchbox"), { target: { value: "printer" } });
    await waitFor(() => expect(document.querySelector(".mn-activity")!.textContent).toContain("Printer ink"));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(document.body.textContent).not.toContain("Printer ink"));
  });
});

const L = (over: Partial<LedgerLine>): LedgerLine => ({ key: `k${Math.random()}`, kind: "expense", date: "2026-12-15", amount: 100, category: "Food", description: "Raju", accountId: "a", addedBy: "u", ...over }) as LedgerLine;
const A = (id: string, over: object = {}) => ({ id, name: id.toUpperCase(), kind: "bank", openingBalance: 1000, openingDate: "2026-12-01", salesLand: false, archived: false, order: 1, ...over }) as unknown as MoneyAccount;

describe("the report", () => {
  const made = { of: "All accounts", period: "December", today: "2026-12-22", made: "", bounds: { from: "2026-12-10", to: "2026-12-31" } };
  it("start and in, less out, is the end, for every account; a transfer is neither income nor expense", () => {
    const r = reportOf({ ...made, accounts: [A("a"), A("b")], lines: [
      L({ date: "2026-12-05", amount: 200 }), L({ amount: 300.5 }), L({ kind: "income", category: "Sales", amount: 700 }), L({ kind: "transfer", category: "Transfer", amount: 400, toAccountId: "b" }),
    ] });
    expect(r).toMatchObject({ income: 700, expense: 300.5, net: 399.5 });
    expect(r.accounts).toEqual([{ name: "A", start: 800, inflow: 700, outflow: 700.5, end: 799.5 }, { name: "B", start: 1000, inflow: 400, outflow: 0, end: 1400 }]);
    for (const a of r.accounts) expect(Math.round((a.start + a.inflow - a.outflow - a.end) * 100)).toBe(0);
  });
  it("the shares add up to the sum, however many there are, and nobody is named", () => {
    const lines = Array.from({ length: 12 }, (_, i) => L({ category: `C${i}`, amount: i + 1, party: "Suresh" }));
    const shares = sharesOf(lines, "expense");
    expect(shares).toHaveLength(8);
    expect(shares[7].name).toBe("5 others");
    expect(shares.reduce((n, s) => n + s.total, 0)).toBe(78);
    expect(JSON.stringify(reportOf({ ...made, accounts: [A("a")], lines }))).not.toMatch(/Suresh|Raju/);
  });
  it("is made of what the screen shows, and can be saved", async () => {
    await start();
    tap("report");
    await waitFor(() => expect(tid("report-save")).toBeEnabled());
    expect(drawn.mock.calls[0][1]).toMatchObject({ of: "All accounts", expense: 500, income: 0, made: "Made on 22 Dec 2026" });
    expect(drawn.mock.calls[0][1].accounts.map((a: { end: number }) => a.end)).toEqual([100000, 4500]);
  });
});
