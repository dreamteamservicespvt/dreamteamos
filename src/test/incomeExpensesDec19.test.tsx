process.env.TZ = "Asia/Kolkata";

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

/**
 * Income & Expenses (2026-12-19): the page writes expenses to `expenses` and income to `other_income` (what
 * Profit & Loss reads), its cards add up for the chosen period, and it refuses what P&L would count twice.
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
const field = (id: string) => document.getElementById(id) as HTMLInputElement;
const fill = (id: string, value: string) => fireEvent.change(field(id), { target: { value } });

describe("Income & Expenses page", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(ONE_AM_IST));
    mem.__reset();
    useAuthStore.setState({ user: { uid: "acc", name: "Accounts", role: "accounts_admin", isActive: true } as unknown as AppUser, loading: false });
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it("adds an expense to `expenses` and an income to `other_income`, dated the India day", async () => {
    renderPage();
    fireEvent.click(screen.getByText("Expense", { selector: "[data-test=add-expense]" }));
    expect(field("money-date").value).toBe("2026-12-20");
    fill("money-amount", "15000");
    fill("money-category", "Rent");
    fill("money-description", "Office rent, December");
    fill("money-party", "Landlord");
    fireEvent.click(tid("money-save"));
    await vi.waitFor(() => expect(mem.__all("expenses")).toHaveLength(1));
    expect(mem.__all("expenses")[0]).toMatchObject({
      date: "2026-12-20", category: "Rent", description: "Office rent, December", amount: 15000, paymentMode: "upi", party: "Landlord", addedBy: "acc",
    });
    await vi.waitFor(() => expect(document.getElementById("money-amount")).toBeNull());

    fireEvent.click(screen.getByText("Income", { selector: "[data-test=add-income]" }));
    fill("money-amount", "4000.5");
    fill("money-description", "Logo design, walk-in client");
    fireEvent.click(tid("money-save"));
    await vi.waitFor(() => expect(mem.__all("other_income")).toHaveLength(1));
    expect(mem.__all("other_income")[0]).toMatchObject({ amount: 4000.5, category: "Service income (not a sale in the app)", party: null });
    expect(mem.__all("expenses")).toHaveLength(1);
  });

  it("adds up the pay period: money in − money out = balance; an older day stays out", async () => {
    mem.__seed("expenses/e1", { date: "2026-12-12", category: "Rent", description: "Rent", amount: 10000 });
    mem.__seed("expenses/e2", { date: "2026-12-01", category: "Travel", description: "Bus", amount: 999 }); // before 10 Dec
    mem.__seed("other_income/i1", { date: "2026-12-15", category: "Interest", description: "Bank interest", amount: 2500 });
    renderPage();
    await vi.waitFor(() => expect(tid("total-expense").textContent).toBe("₹10,000"));
    expect(tid("total-income").textContent).toBe("₹2,500");
    expect(tid("total-net").textContent).toBe("-₹7,500");
    const list = tid("money-list");
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(within(list).queryByText("Bus")).toBeNull();

    // The Income tab shows only income.
    fireEvent.click(screen.getByRole("button", { name: "Income", pressed: false }));
    expect(within(tid("money-list")).getAllByRole("listitem")).toHaveLength(1);
  });

  it("refuses a Salary expense and a future date, and stores nothing", async () => {
    renderPage();
    fireEvent.click(screen.getByText("Expense", { selector: "[data-test=add-expense]" }));
    fill("money-amount", "20000");
    fill("money-category", "__custom__");
    fill("money-custom-category", "Salary");
    fill("money-description", "Asha's salary");
    fireEvent.click(tid("money-save"));
    expect((await vi.waitFor(() => tid("money-error"))).textContent).toMatch(/Payroll/);

    fill("money-category", "Rent");
    fill("money-date", "2026-12-21");
    fireEvent.click(tid("money-save"));
    expect(tid("money-error").textContent).toMatch(/future/);
    expect(mem.__all("expenses")).toHaveLength(0);
  });

  it("edits an older entry in place (its own Salary category kept) and deletes one", async () => {
    mem.__seed("expenses/old", { date: "2026-12-11", category: "Salary", description: "Old salary entry", amount: 500 });
    renderPage();
    await vi.waitFor(() => expect(screen.getByText("Old salary entry")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(field("money-category").value).toBe("Salary");
    fill("money-amount", "650");
    fireEvent.click(tid("money-save"));
    await vi.waitFor(() => expect(mem.__read("expenses/old")).toMatchObject({ amount: 650, category: "Salary", updatedBy: "acc" }));

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete" }));
    await vi.waitFor(() => expect(mem.__all("expenses")).toHaveLength(0));
  });
});
