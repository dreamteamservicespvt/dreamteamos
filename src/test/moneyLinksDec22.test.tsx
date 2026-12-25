process.env.TZ = "Asia/Kolkata";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import type { AppUser } from "@/types";

/**
 * The links that lead into Income & Expenses (2026-12-22): from a notification, from the phone's shortcuts, from a screenshot shared to the
 * app. And the usual bills nobody has added yet, which one of them leads to (when a bill is due is in `moneyNewsDec22`).
 */
const toast = vi.hoisted(() => vi.fn());
const told = vi.hoisted(() => vi.fn(() => "id1"));
const [sent, forgotten] = vi.hoisted(() => [vi.fn(), vi.fn()]);
vi.mock("firebase/firestore", () => import("./memoryFirestore"));
vi.mock("@/services/firebase", () => ({ db: {}, auth: {} }));
vi.mock("@/services/moneyReceipt", () => ({ attachReceipt: vi.fn(async () => ({ url: "https://pictures/1.jpg", found: null })) }));
vi.mock("@/services/moneyNews", () => ({ tellMoney: told, holdMoneyNews: told, sendMoneyNews: sent, forgetMoneyNews: forgotten, startMoneyNews: () => () => {} }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }), toast }));
/** Nidhi's part of the app cannot be fetched: the page works without her. (With her: `nidhiWiringDec23`.) */
vi.mock("@/components/money/nidhi/engine", () => ({ makeNidhi: () => { throw new Error("not loaded"); } }));

(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
const mem = await import("./memoryFirestore");
const { default: IncomeExpenses } = await import("@/pages/shared/IncomeExpenses");
const { useAuthStore } = await import("@/store/authStore");
type Shell = Parameters<typeof IncomeExpenses>[0]["shell"];

const find = (name: string) => document.querySelector<HTMLElement>(`[data-test="${name}"]`);
const tid = (name: string) => { const el = find(name); if (!el) throw new Error(`no [data-test=${name}]`); return el; };
const all = (name: string) => [...document.querySelectorAll<HTMLElement>(`[data-test="${name}"]`)];
const come = (name: string) => waitFor(() => tid(name));
const amount = () => (tid("amount") as HTMLInputElement).value;
const sheet = () => document.querySelector(".mn-sheet");
const titles = () => toast.mock.calls.map((c) => c[0].title);

let address = "", go: (to: string) => void = () => {};
const Where = () => { const at = useLocation(); address = at.pathname + at.search; const nav = useNavigate(); go = (to) => act(() => nav(to)); return null; };
const start = (to: string, shell?: Shell) => render(<MemoryRouter initialEntries={[to]}><Where /><IncomeExpenses shell={shell} /></MemoryRouter>);
const ready = () => waitFor(() => expect(tid("hero")).not.toHaveAttribute("aria-busy"));
const last = (id: string, over: object = {}) => mem.__seed(`expenses/${id}`, { date: "2026-11-20", category: "Rent", description: "Office rent Nov", amount: 25000, accountId: "dts", party: "Landlord", addedBy: "u2", ...over });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-22T06:00:00.000Z"));
  vi.clearAllMocks(); localStorage.clear(); mem.__reset(); address = "";
  mem.__seed("money_accounts/dts", { name: "DTS", kind: "bank", openingBalance: 100000, openingDate: "2026-12-10", salesLand: true, archived: false, order: 1 });
  mem.__seed("money_accounts/cash", { name: "Cash", kind: "cash", openingBalance: 5000, openingDate: "2026-12-10", salesLand: false, archived: false, order: 2 });
  mem.__seed("expenses/e1", { date: "2026-12-21", category: "Travel", description: "Petrol", amount: 500, accountId: "cash", addedBy: "u2" });
  useAuthStore.setState({ user: { uid: "me", name: "Anil", role: "tech_admin", isActive: true } as unknown as AppUser, loading: false });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("a link into the page", () => {
  it("opens the entry it names, once, and leaves the page's own address behind", async () => {
    start("/tech-admin/money?entry=expense%23e1&keep=1");
    await waitFor(() => expect(sheet()?.textContent).toContain("Petrol"));
    expect(address).toBe("/tech-admin/money?keep=1");
  });
  it("the same entry can be opened again from the next notification", async () => {
    start("/money?entry=expense%23e1");
    await waitFor(() => expect(sheet()?.textContent).toContain("Petrol"));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(sheet()).toBeNull());
    go("/money?entry=expense%23e1");
    await waitFor(() => expect(sheet()?.textContent).toContain("Petrol"));
  });
  it("says so when the entry is not there any more, also when the page is drawn again meanwhile", async () => {
    const { rerender } = start("/money?entry=expense%23gone");
    await ready();
    const again = setInterval(() => rerender(<MemoryRouter initialEntries={["/money"]}><Where /><IncomeExpenses /></MemoryRouter>), 1500);
    await waitFor(() => expect(titles()).toContain("That entry is not in the list"), { timeout: 9500 }).finally(() => clearInterval(again));
    expect(address).toBe("/money");
    expect(sheet()).toBeNull();
  }, 12000);
  it("opens the form for each of the three kinds, and nothing for a word it does not know", async () => {
    for (const kind of ["expense", "income", "transfer"]) {
      start(`/money?add=${kind}`);
      await come("amount");
      expect(sheet()?.textContent?.toLowerCase()).toContain(kind);
      cleanup();
    }
    start("/money?add=everything");
    await ready();
    expect(sheet()).toBeNull();
    expect(address).toBe("/money");
  });
  it("puts the picture another app sent into the form", async () => {
    const picture = new File(["x"], "shared-payment", { type: "image/png" });
    const takePicture = vi.fn(async () => picture);
    start("/money?add=expense&shared=1", { title: "Money", tools: null, takePicture });
    await come("amount");
    expect(takePicture).toHaveBeenCalledTimes(1);
    const { attachReceipt } = await import("@/services/moneyReceipt");
    await waitFor(() => expect(attachReceipt).toHaveBeenCalled());
    expect((attachReceipt as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]).toBe(picture);
  });
  it("waits behind the lock, and behind a form that is open", async () => {
    const page = (locked: boolean) => <MemoryRouter initialEntries={["/money?entry=expense%23e1"]}><Where /><IncomeExpenses shell={{ title: "Money", tools: null, locked }} /></MemoryRouter>;
    const { rerender } = render(page(true));
    await ready();
    expect(sheet()).toBeNull();
    rerender(page(false));
    await waitFor(() => expect(sheet()?.textContent).toContain("Petrol"));
    cleanup();

    start("/money");
    await ready();
    fireEvent.click(tid("add-expense"));
    fireEvent.change(await come("amount"), { target: { value: "75" } });
    go("/money?entry=expense%23e1");
    expect(amount()).toBe("75");
    expect(sheet()?.textContent).not.toContain("Petrol");
  });
  it("a reader cannot be led into a form", async () => {
    useAuthStore.setState({ user: { uid: "lead", name: "Lead", role: "tech_team_leader", isActive: true } as unknown as AppUser });
    start("/money?add=expense");
    await ready();
    expect(sheet()).toBeNull();
  });
});

describe("the usual bills", () => {
  it("nothing is asked before the balances are typed", async () => {
    mem.__seed("money_accounts/dts", { name: "DTS", kind: "bank", openingBalance: 0, openingDate: "2026-12-10", salesLand: true, archived: false, order: 1 });
    mem.__seed("money_accounts/cash", { name: "Cash", kind: "cash", openingBalance: 0, openingDate: "2026-12-10", archived: false, order: 2 });
    last("r");
    start("/money");
    await ready();
    expect(find("usual-bills")).toBeNull();
  });
  it("one tap fills the form with last month's words, amount and account; saved, it is asked no more", async () => {
    last("r");
    start("/money");
    await come("usual-bills");
    expect(tid("usual-bills").textContent).toContain("Office rent Dec");
    expect(tid("usual-bills").textContent).toContain("₹25,000 on 20 Nov");
    fireEvent.click(tid("bill-add"));
    await come("amount");
    expect(amount()).toBe("25,000");
    expect(sheet()?.textContent).toContain("Filled in from 20 Nov");
    fireEvent.change(tid("amount"), { target: { value: "26000" } });
    fireEvent.click(tid("save-money"));
    await waitFor(() => expect(find("usual-bills")).toBeNull());
    const saved = mem.__all("expenses").find((e) => e.amount === 26000);
    expect(saved).toMatchObject({ date: "2026-12-22", category: "Rent", description: "Office rent Dec", party: "Landlord", accountId: "dts" });
    expect(told).toHaveBeenCalledWith(expect.objectContaining({ act: "added", amount: 26000 }));
    expect(sent).toHaveBeenCalledWith("id1");
    expect(forgotten).not.toHaveBeenCalled();
  });
  it("the server refuses it: the form stays, says what to do, and nobody hears of an entry that is not there", async () => {
    last("r");
    start("/money");
    fireEvent.click(await come("bill-add"));
    await come("amount");
    mem.__refuseWrites("expenses");
    fireEvent.click(tid("save-money"));
    await waitFor(() => expect(sheet()?.textContent).toContain("The server refused it. Sign out, sign in again"));
    expect(amount()).toBe("25,000");
    expect(mem.__all("expenses").filter((e) => e.date === "2026-12-22")).toEqual([]);
    expect(forgotten).toHaveBeenCalledWith("id1");
    expect(sent).not.toHaveBeenCalled();
  });
  it("not this month: gone until the next one, and the tap can be taken back", async () => {
    last("r");
    const first = start("/money");
    fireEvent.click(await come("bill-skip"));
    await waitFor(() => expect(find("usual-bills")).toBeNull());
    const said = toast.mock.calls.at(-1)![0];
    expect(said.title).toBe("Office rent Dec: not this month");
    first.unmount();
    start("/money"); // opened again on this device
    await ready();
    expect(find("usual-bills")).toBeNull();
    cleanup();
    vi.setSystemTime(new Date("2027-01-21T06:00:00.000Z"));
    last("d", { date: "2026-12-20", description: "Office rent Dec" });
    start("/money");
    await come("usual-bills");
    expect(tid("usual-bills").textContent).toContain("Office rent Jan");
  });
  it("the reminder's link: one bill opens its form, several show the list, none says that all is done", async () => {
    last("r");
    start("/money?do=bills");
    await come("amount");
    expect(amount()).toBe("25,000");
    expect(address).toBe("/money");
    cleanup();

    last("i", { category: "Internet & phone", description: "Fibre", amount: 1899, date: "2026-11-18" });
    start("/money?do=bills");
    await come("usual-bills");
    await waitFor(() => expect(address).toBe("/money"));
    expect(all("bill-add")).toHaveLength(2);
    expect(sheet()).toBeNull();
    cleanup();

    mem.__seed("expenses/r2", { date: "2026-12-20", category: "Rent", description: "Office rent Dec", amount: 25000, accountId: "dts", addedBy: "u2" });
    mem.__seed("expenses/i2", { date: "2026-12-18", category: "Internet & phone", description: "Fibre", amount: 1899, accountId: "dts", addedBy: "u2" });
    start("/money?do=bills");
    await waitFor(() => expect(titles()).toContain("No usual bill is waiting"));
  });
  it("many are two and a button for the rest", async () => {
    for (const [i, [category, description]] of [["Rent", "Office"], ["Internet & phone", "Fibre"], ["Electricity", "Current"], ["Software/Tools", "ChatGPT"], ["Software/Tools", "Flow"]].entries()) last(`b${i}`, { category, description, party: null, date: `2026-11-1${i + 1}`, amount: 100 * (i + 1) });
    start("/money");
    await come("usual-bills");
    expect(all("bill-add")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "3 more usual bills" }));
    expect(all("bill-add")).toHaveLength(5);
  });
  it("a reader is not asked to add bills", async () => {
    last("r");
    useAuthStore.setState({ user: { uid: "lead", name: "Lead", role: "tech_team_leader", isActive: true } as unknown as AppUser });
    start("/money");
    await ready();
    expect(find("usual-bills")).toBeNull();
  });
});
