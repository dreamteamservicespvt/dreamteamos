process.env.TZ = "Asia/Kolkata";

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

/**
 * Income & Expenses (2026-12-19, rebuilt around accounts 2026-12-21): the page writes expenses to `expenses` and income to
 * `other_income` (what Profit & Loss reads) with the account that paid, its figures add up for the chosen period, and it
 * refuses what P&L would count twice.
 */

vi.mock("firebase/firestore", async () => await import("./memoryFirestore"));
vi.mock("@/services/firebase", () => ({ db: {}, auth: {} }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
const tid = (name: string) => { const el = document.querySelector(`[data-test="${name}"]`); if (!el) throw new Error(`no [data-test=${name}]`); return el as HTMLElement; };
const mem = await import("./memoryFirestore");
const { default: IncomeExpenses } = await import("@/pages/shared/IncomeExpenses");
const { useAuthStore } = await import("@/store/authStore");
import type { AppUser } from "@/types";

/** 01:00 IST on 20 December 2026 — still the 19th in UTC. */
const ONE_AM_IST = "2026-12-19T19:30:00.000Z";

const renderPage = () => render(<MemoryRouter><IncomeExpenses /></MemoryRouter>);
const byLabel = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const type = (label: string, value: string) => fireEvent.change(byLabel(label), { target: { value } });
const typeAmount = (value: string) => fireEvent.change(tid("amount"), { target: { value } });
const seedAccount = () => mem.__seed("money_accounts/dts", { name: "DTS", kind: "bank", openingBalance: 50000, openingDate: "2026-12-01", salesLand: true, archived: false, order: 1 });

describe("Income & Expenses page", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(ONE_AM_IST));
    mem.__reset();
    seedAccount();
    useAuthStore.setState({ user: { uid: "acc", name: "Accounts", role: "accounts_admin", isActive: true } as unknown as AppUser, loading: false });
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it("adds an expense to `expenses` and an income to `other_income`, dated the India day, with the account", async () => {
    renderPage();
    await vi.waitFor(() => expect(tid("account-DTS")).toBeTruthy());
    fireEvent.click(tid("add-expense"));
    expect(byLabel("Pick a date").value).toBe("2026-12-20");
    typeAmount("15000");
    fireEvent.click(screen.getByRole("button", { name: "Rent" }));
    type("What was it for", "Office rent, December");
    type("Paid to", "Landlord");
    fireEvent.click(tid("save-money"));
    await vi.waitFor(() => expect(mem.__all("expenses")).toHaveLength(1));
    expect(mem.__all("expenses")[0]).toMatchObject({
      date: "2026-12-20", category: "Rent", description: "Office rent, December", amount: 15000, party: "Landlord", addedBy: "acc", accountId: "dts",
    });
    await vi.waitFor(() => expect(document.querySelector("[data-test=amount]")).toBeNull());

    fireEvent.click(tid("add-income"));
    typeAmount("4000.5");
    type("What was it for", "Logo design, walk-in client");
    fireEvent.click(screen.getByRole("button", { name: "Service income" }));
    fireEvent.click(tid("save-money"));
    await vi.waitFor(() => expect(mem.__all("other_income")).toHaveLength(1));
    expect(mem.__all("other_income")[0]).toMatchObject({ amount: 4000.5, category: "Service income (not a sale in the app)", party: null, accountId: "dts" });
    expect(mem.__all("expenses")).toHaveLength(1);
  });

  it("adds up the pay period: money in − money out; an older day stays out of the period but moves the balance", async () => {
    mem.__seed("expenses/e1", { date: "2026-12-12", category: "Rent", description: "Rent", amount: 10000, accountId: "dts" });
    mem.__seed("expenses/e2", { date: "2026-12-01", category: "Travel", description: "Bus", amount: 999, accountId: "dts" }); // before 10 Dec
    mem.__seed("other_income/i1", { date: "2026-12-15", category: "Interest", description: "Bank interest", amount: 2500, accountId: "dts" });
    renderPage();
    await vi.waitFor(() => expect(tid("total-expense").textContent).toMatch(/10,000/));
    expect(tid("total-income").textContent).toMatch(/2,500/);
    // 50,000 opening − 10,000 − 999 + 2,500
    expect(tid("hero-total").textContent).toMatch(/41,501/);
    const list = tid("money-list");
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(within(list).queryByText("Bus")).toBeNull();

    // The In filter shows only income.
    fireEvent.click(screen.getByRole("button", { name: "In", pressed: false }));
    expect(within(tid("money-list")).getAllByRole("listitem")).toHaveLength(1);
  });

  it("refuses a Salary expense and a future date, and stores nothing", async () => {
    renderPage();
    await vi.waitFor(() => expect(tid("account-DTS")).toBeTruthy());
    fireEvent.click(tid("add-expense"));
    typeAmount("20000");
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    fireEvent.click(screen.getByRole("button", { name: "+ Other" }));
    type("Category name", "Salary");
    type("What was it for", "Asha's salary");
    fireEvent.click(tid("save-money"));
    expect((await vi.waitFor(() => tid("money-error"))).textContent).toMatch(/Pay Salary/);

    fireEvent.click(screen.getByRole("button", { name: "Rent" }));
    type("Pick a date", "2026-12-21");
    fireEvent.click(tid("save-money"));
    expect(tid("money-error").textContent).toMatch(/future/);
    expect(mem.__all("expenses")).toHaveLength(0);
  });

  it("edits an older entry in place (its own Salary category kept) and deletes one", async () => {
    mem.__seed("expenses/old", { date: "2026-12-11", category: "Salary", description: "Old salary entry", amount: 500, accountId: "dts" });
    renderPage();
    await vi.waitFor(() => expect(screen.getByText("Old salary entry")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.getByRole("button", { name: "Salary", pressed: true })).toBeTruthy();
    typeAmount("650");
    fireEvent.click(tid("save-money"));
    await vi.waitFor(() => expect(mem.__read("expenses/old")).toMatchObject({ amount: 650, category: "Salary", updatedBy: "acc" }));
    await vi.waitFor(() => expect(document.querySelector("[data-test=amount]")).toBeNull());

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete" }));
    await vi.waitFor(() => expect(mem.__all("expenses")).toHaveLength(0));
  });

  it("moves money between two accounts without touching income or expense", async () => {
    mem.__seed("money_accounts/cash", { name: "Cash", kind: "cash", openingBalance: 1000, openingDate: "2026-12-01", salesLand: false, archived: false, order: 2 });
    renderPage();
    await vi.waitFor(() => expect(tid("account-Cash")).toBeTruthy());
    fireEvent.click(tid("add-transfer"));
    typeAmount("3000");
    fireEvent.click(within(screen.getByRole("group", { name: "To" })).getByRole("button", { name: "Cash" }));
    fireEvent.click(tid("save-money"));
    await vi.waitFor(() => expect(mem.__all("money_transfers")).toHaveLength(1));
    expect(mem.__all("money_transfers")[0]).toMatchObject({ amount: 3000, fromId: "dts", toId: "cash", addedBy: "acc" });
    await vi.waitFor(() => expect(tid("account-DTS").textContent).toMatch(/47,000/));
    expect(tid("account-Cash").textContent).toMatch(/4,000/);
    expect(mem.__all("expenses")).toHaveLength(0);
  });
});
