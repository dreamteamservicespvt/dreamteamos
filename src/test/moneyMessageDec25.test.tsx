process.env.TZ = "Asia/Kolkata";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import type { AppUser } from "@/types";

/**
 * A bank's message becomes an entry with one tap (2026-12-25): shared into the app, pasted into the form, or pasted where one talks to Nidhi. What the reader makes of
 * a message is in `bankMessageDec25`; here is what happens with it.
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

const RAJU = "Rs.500.00 debited from A/c XX1234 on 22-12-26 to RAJU STORES. UPI Ref 512345678901. Not you? Call 1800111109";
const share = (text: string) => ({ title: "Money", tools: null, takeText: vi.fn(async () => text) }) as unknown as Shell;
const expenses = () => mem.__all("expenses") as unknown as { amount: number; party?: string; accountId?: string }[];
const tile = (name: string) => all("message-for").find((b) => b.textContent!.startsWith(name))!;

describe("a bank's message", () => {
  it("shared: one tap on what it was for saves it, with the day, the shop and the account, and Undo takes it back", async () => {
    mem.__seed("expenses/e2", { date: "2026-12-12", category: "Office supplies", description: "Pens", party: "Raju Stores", amount: 90, accountId: "dts", addedBy: "me" });
    start("/money?add=message", share(RAJU));
    await come("message-read-as");
    expect(tid("message-read-as").textContent).toMatch(/₹500.*to raju stores.*Today.*1234/i); expect(address).toBe("/money");
    // What this shop was the last time stands first.
    expect(all("message-for")[0].textContent).toContain("Like last time");
    const before = expenses().length; fireEvent.click(all("message-for")[0]);
    await waitFor(() => expect(find("message-read-as")).toBeNull());
    const [made] = expenses().filter((d) => d.amount === 500 && /raju/i.test(d.party ?? ""));
    expect(made).toMatchObject({ date: "2026-12-22", category: "Office supplies", accountId: "dts" }); expect(expenses()).toHaveLength(before + 1);
    const said = toast.mock.calls.at(-1)![0]; expect(said.title).toMatch(/raju stores added/i);
    await act(async () => { said.action.props.onClick(); }); await waitFor(() => expect(expenses()).toHaveLength(before));
  });
  it("nothing is saved by itself, and closing it leaves the book as it was", async () => {
    start("/money?add=message", share(RAJU)); await come("message-read-as"); const before = expenses().length;
    fireEvent.click(screen.getByRole("button", { name: "Close" })); await waitFor(() => expect(sheet()).toBeNull()); expect(expenses()).toHaveLength(before);
  });
  it("in the book already: it is shown, and added only when somebody says so", async () => {
    mem.__seed("expenses/e3", { date: "2026-12-22", category: "Office supplies", description: "Raju", amount: 500, accountId: "dts", addedBy: "u2" });
    start("/money?add=message", share(RAJU)); await come("message-twin"); expect(all("message-for")).toHaveLength(0);
    fireEvent.click(tid("message-anyway")); await come("message-for"); cleanup();
    start("/money?add=message", share(RAJU)); await come("message-open"); fireEvent.click(tid("message-open")); await waitFor(() => expect(sheet()?.textContent).toContain("Raju"));
    await waitFor(() => expect(find("message-twin")).toBeNull());
  });
  it("the same amount out of the cash box a day before is another payment", async () => {
    start("/money?add=message", share(RAJU)); await come("message-for"); expect(find("message-twin")).toBeNull(); // e1: 500 for petrol, from Cash, the day before
  });
  it("which account ends in 1234 is asked once", async () => {
    mem.__seed("money_accounts/hdfc", { name: "HDFC", kind: "bank", openingBalance: 9000, openingDate: "2026-12-10", archived: false, order: 3 });
    start("/money?add=message", share(RAJU)); await come("message-account");
    expect(all("message-account").map((b) => b.textContent)).toEqual(["DTS", "HDFC"]); // never the cash box
    // It stands above the tiles: a tap there saves, and nobody would have looked further down.
    expect(tid("message-account").compareDocumentPosition(tid("message-for")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); expect(sheet()!.textContent).toContain("Which account ends in 1234?");
    fireEvent.click(all("message-account")[1]); fireEvent.click(tile("Travel") ?? all("message-for")[0]);
    await waitFor(() => expect(expenses().some((d) => d.accountId === "hdfc" && d.amount === 500)).toBe(true)); cleanup();
    start("/money?add=message", share(RAJU.replace("500.00", "640.00"))); await come("message-account"); expect(all("message-account")[1]).toHaveAttribute("aria-pressed", "true"); expect(sheet()!.textContent).toContain("Paid from");
  });
  it("cash out of a machine is a transfer to Cash, not an expense", async () => {
    start("/money?add=message", share("Rs.2000.00 withdrawn from A/c XX1234 at ATM KAKINADA on 22-12-26. Avl Bal Rs.9000.00")); await come("message-move");
    expect(tid("message-read-as").textContent).toContain("DTS → Cash"); const before = expenses().length; fireEvent.click(tid("message-move"));
    await waitFor(() => expect(mem.__all("money_transfers")[0]).toMatchObject({ fromId: "dts", toId: "cash", amount: 2000 })); expect(expenses()).toHaveLength(before);
  });
  it("the balance was typed that day: the form opens, which asks whether it held this already", async () => {
    mem.__seed("money_accounts/dts", { name: "DTS", kind: "bank", openingBalance: 100000, openingDate: "2026-12-22", since: "2026-12-10", salesLand: true, archived: false, order: 1 });
    start("/money?add=message", share(RAJU)); await come("message-for"); const before = expenses().length; fireEvent.click(all("message-for")[0]);
    await come("held"); expect(amount()).toBe("500"); expect(expenses()).toHaveLength(before);
  });
  it("change something: the whole form, filled in", async () => {
    start("/money?add=message", share(RAJU)); fireEvent.click(await come("message-form")); await come("amount"); expect(amount()).toBe("500");
    expect((screen.getByLabelText("Paid to") as HTMLInputElement).value).toMatch(/raju/i); expect(find("from-message")).toBeNull();
  });
  it("a one-time code is refused and not shown again; a text without a payment stays to be put right", async () => {
    start("/money?add=message", share("123456 is your OTP for a payment of Rs.500.00 from A/c XX1234")); await come("message-why");
    expect(tid("message-why").textContent).toContain("one-time code"); expect((tid("message-text") as HTMLTextAreaElement).value).toBe(""); expect(document.body.textContent).not.toContain("123456"); cleanup();
    start("/money?add=message", share("See you tomorrow, Ramesh")); await come("message-why"); expect((tid("message-text") as HTMLTextAreaElement).value).toContain("Ramesh");
  });
  it("words that are no bank's, but plain: the form is filled in", async () => {
    start("/money?add=message", share("petrol 300 cash")); await come("amount"); expect(amount()).toBe("300");
  });
});

describe("in the form", () => {
  const clipboard = (text: string) => Object.defineProperty(navigator, "clipboard", { configurable: true, value: { readText: vi.fn(async () => text) } });
  afterEach(() => { delete (navigator as { clipboard?: unknown }).clipboard; });
  it("a tap takes the copied message; anything else that was copied is not even shown", async () => {
    clipboard(RAJU); start("/money?add=expense"); fireEvent.click(await come("from-message")); await come("message-read-as"); cleanup();
    clipboard("my secret password 42"); start("/money?add=expense"); fireEvent.click(await come("from-message")); await come("message-text"); await act(async () => {});
    expect((tid("message-text") as HTMLTextAreaElement).value).toBe(""); expect(document.body.textContent).not.toContain("secret");
  });
  it("without the clipboard it is pasted by hand", async () => {
    start("/money?add=expense"); fireEvent.click(await come("from-message")); await ready(); fireEvent.paste(await come("message-text"), { clipboardData: { getData: () => RAJU, files: [] } });
    await come("message-read-as");
  });
  it("pasted straight into the form it is taken too", async () => {
    start("/money?add=expense"); fireEvent.paste(await come("amount"), { clipboardData: { getData: () => RAJU, files: [] } }); await come("message-read-as");
  });
});
