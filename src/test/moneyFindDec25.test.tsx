process.env.TZ = "Asia/Kolkata";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { AppUser } from "@/types";
import type { LedgerLine } from "@/utils/moneyAccounts";
import { nameBook, namesLike, namesOf, whoOf } from "@/utils/moneyNames";

/**
 * Adding in one look and finding again (2026-12-25, night): the form's own number pad, what was typed before, the same thing twice on one day; a tap on
 * "Money in" / "Money out", everything with one name, and what a filtered list comes to.
 */
vi.mock("firebase/firestore", () => import("./memoryFirestore"));
vi.mock("@/services/firebase", () => ({ db: {}, auth: {} }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }), toast: vi.fn() }));
vi.mock("@/components/money/nidhi/engine", () => ({ makeNidhi: () => { throw new Error("not loaded"); } }));
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
const mem = await import("./memoryFirestore");
const { default: IncomeExpenses } = await import("@/pages/shared/IncomeExpenses");
const { useAuthStore } = await import("@/store/authStore");

const line = (key: string, over: Partial<LedgerLine> = {}): LedgerLine => ({ key, source: "entry", kind: "expense", date: "2026-12-20", amount: 100, accountId: "cash", category: "Food", description: "Lunch", auto: false, createdAtSec: 0, ...over }) as LedgerLine;

describe("whose line it is", () => {
  it("the name typed by hand, or the front of an automatic line", () => {
    expect(whoOf(line("a", { party: " Ravi " }))).toBe("Ravi");
    expect(whoOf(line("a"))).toBe("");
    expect(whoOf(line("a", { auto: true, source: "salary", description: "Asha · 2026-11" }))).toBe("Asha");
    expect(whoOf(line("a", { auto: true, source: "sale", kind: "income", description: "A · B Stores · Poster" }))).toBe("A · B Stores");
    expect(whoOf(line("a", { auto: true, source: "sale", kind: "income", description: "Client · Poster" }))).toBe("");
    expect(whoOf(line("a", { kind: "transfer", party: "Ravi" }))).toBe("");
  });
  const lines = [
    line("1", { party: "JIO FIBER.", amount: 0.1, date: "2026-11-01" }), line("2", { party: "Jio Fiber", amount: 0.2, date: "2026-12-01" }),
    line("3", { party: "Ravi", amount: 900 }), line("4", { party: "ravi", amount: 250, kind: "income", date: "2026-12-21" }), line("5"),
  ];
  it("one name however it was spelled, as it was written the last time, counted in paise", () => {
    expect(namesOf(lines, "expense")).toEqual([{ key: "ravi", name: "Ravi", total: 900, count: 1 }, { key: "jiofiber", name: "Jio Fiber", total: 0.3, count: 2 }]);
    expect(namesOf(lines, "income").map((n) => n.name)).toEqual(["ravi"]);
  });
  it("everything with it, the newest first; nothing for a name that is gone", () => {
    expect(nameBook(lines, "ravi")).toMatchObject({ name: "ravi", income: 250, expense: 900, incomeCount: 1, expenseCount: 1 });
    expect(nameBook(lines, "ravi")!.lines.map((l) => l.key)).toEqual(["4", "3"]);
    expect(nameBook(lines, "")).toBeNull();
    expect(nameBook(lines, "gone")).toBeNull();
  });
  it("a search means a name from the beginning of a word, and two letters on", () => {
    expect(namesLike(lines, "fib").map((n) => n.key)).toEqual(["jiofiber"]);
    expect(namesLike(lines, "iber")).toEqual([]);
    expect(namesLike(lines, "r")).toEqual([]);
  });
});

type Shell = Parameters<typeof IncomeExpenses>[0]["shell"];
const find = (name: string) => document.querySelector<HTMLElement>(`[data-test="${name}"]`);
const tid = (name: string) => { const el = find(name); if (!el) throw new Error(`no [data-test=${name}]`); return el; };
const all = (name: string) => [...document.querySelectorAll<HTMLElement>(`[data-test="${name}"]`)];
const come = (name: string) => waitFor(() => tid(name));
const tap = (name: string) => fireEvent.click(tid(name));
const rows = () => [...document.querySelectorAll('[data-test="money-list"] .mn-row')].length;
const title = () => document.querySelector(".mn-sheet h2")?.textContent;
const start = async (shell?: Shell) => {
  render(<MemoryRouter initialEntries={["/money"]}><IncomeExpenses shell={shell} /></MemoryRouter>);
  await waitFor(() => expect(tid("hero")).not.toHaveAttribute("aria-busy"));
};
const seed = (id: string, over: object = {}, where = "expenses") => mem.__seed(`${where}/${id}`, { date: "2026-12-21", category: "Food", description: "Lunch", amount: 500, accountId: "cash", addedBy: "me", ...over });
const onPhone = (coarse: boolean) => { window.matchMedia = ((q: string) => ({ matches: coarse && q.includes("coarse"), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as unknown as typeof window.matchMedia; };
const usual = window.matchMedia;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-22T06:00:00.000Z"));
  localStorage.clear(); mem.__reset();
  mem.__seed("money_accounts/dts", { name: "DTS", kind: "bank", openingBalance: 100000, openingDate: "2026-12-10", salesLand: true, archived: false, order: 1 });
  mem.__seed("money_accounts/cash", { name: "Cash", kind: "cash", openingBalance: 5000, openingDate: "2026-12-10", salesLand: false, archived: false, order: 2 });
  seed("e1"); seed("e2", { description: "Camera rent", category: "Rent", party: "Ravi", amount: 900 }); seed("i1", { description: "Deposit back", category: "Refund", party: "Ravi", amount: 250 }, "other_income");
  useAuthStore.setState({ user: { uid: "me", name: "Anil", role: "tech_admin", isActive: true } as unknown as AppUser, loading: false });
});
afterEach(() => { cleanup(); vi.useRealTimers(); window.matchMedia = usual; });

describe("finding", () => {
  it("Money out shows only what went out, and what it comes to", async () => {
    await start();
    expect(find("list-sums")).toBeNull();
    tap("flow-expense");
    await waitFor(() => expect(rows()).toBe(2));
    expect(tid("list-sums").textContent).toBe("2 entriesOut ₹1,400");
    tap("flow-income");
    await waitFor(() => expect(rows()).toBe(1));
    expect(tid("list-sums").textContent).toBe("1 entryIn ₹250");
  });
  it("an entry leads to everything with its name, and back; the X closes both", async () => {
    await start();
    fireEvent.click([...document.querySelectorAll<HTMLElement>('[data-test="money-list"] .mn-row-main')].find((b) => b.textContent!.includes("Camera rent"))!);
    fireEvent.click(await come("detail-name"));
    expect((await come("name-total")).textContent).toBe("₹900");
    expect(tid("name-income").textContent).toBe("₹250");
    expect(all("name-line")).toHaveLength(2);
    // The other entry of that name lies over it; its name uncovers the same sheet again.
    fireEvent.click(all("name-line").find((b) => b.textContent!.includes("Deposit"))!);
    fireEvent.click(await come("detail-name"));
    await waitFor(() => { tid("name-sheet"); expect(find("detail-name")).toBeNull(); });
    fireEvent.click(document.querySelector<HTMLElement>('.mn-sheet [aria-label="Back"]')!);
    await come("detail-name");
    await waitFor(() => expect(find("name-sheet")).toBeNull());
    expect(tid("detail-name").textContent).toContain("Ravi");
  });
  it("a search offers the name itself", async () => {
    await start({ title: "Money", tools: null });
    fireEvent.click(document.querySelector<HTMLElement>('.mn-head [aria-label="Search"]')!);
    fireEvent.change(document.querySelector<HTMLInputElement>('input[type="search"]')!, { target: { value: "rav" } });
    fireEvent.click((await come("names-like")).querySelector("button")!);
    await come("name-sheet");
    expect(title()).toBe("Ravi");
  });
});

describe("adding", () => {
  it("a computer has its own keys; a phone gets the pad, and a sum typed on it stands as its total", async () => {
    await start();
    tap("add-expense");
    await come("amount");
    expect(find("pad")).toBeNull();
    cleanup(); onPhone(true);
    await start();
    tap("add-expense-bar");
    const pad = await come("pad");
    expect(tid("amount")).toHaveAttribute("inputmode", "none");
    for (const k of ["1", "2", "Plus", "5"]) fireEvent.pointerDown([...pad.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === k)!);
    expect((tid("amount") as HTMLInputElement).value).toBe("17");
    expect(tid("sum").textContent).toContain("12 + 5");
  });
  it("what was typed before fills the rest, and the same thing on the same day is said", async () => {
    await start();
    tap("add-expense");
    await come("amount");
    fireEvent.focus(document.querySelector<HTMLInputElement>('.mn-sheet input[placeholder]:not([data-test="amount"])')!);
    await come("earlier");
    fireEvent.click(all("earlier").find((b) => b.textContent!.includes("Camera rent"))!);
    expect((tid("amount") as HTMLInputElement).value).toBe("900");
    expect(find("twin")).toBeNull();
    fireEvent.change(document.querySelector<HTMLInputElement>('.mn-sheet input[type="date"]')!, { target: { value: "2026-12-21" } });
    expect((await come("twin")).textContent).toContain("₹900");
  });
});
