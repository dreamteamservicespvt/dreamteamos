process.env.TZ = "Asia/Kolkata";

/**
 * Income & Expenses: the four admins read and write it (2026-12-21); any other role is view only. The redesigned page
 * (2026-12-21, accounts) shows what each account holds, with sales and entries moving the balances.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { format, subDays } from "date-fns";

vi.mock("firebase/firestore", async () => import("./memoryFirestore"));
vi.mock("@/services/firebase", () => ({ db: {}, auth: {} }));
vi.mock("@/services/moneyReceipt", () => ({ attachReceipt: vi.fn(), readingFrom: vi.fn(), readReceipt: vi.fn(), EMPTY_READING: {} }));

const mem = await import("./memoryFirestore");
const { default: IncomeExpenses } = await import("@/pages/shared/IncomeExpenses");
const { useAuthStore } = await import("@/store/authStore");

const today = new Date(), day = (back: number) => format(subDays(today, back), "yyyy-MM-dd");
const as = (role: string) => useAuthStore.setState({ user: { uid: "u1", name: "Srinu", role, isActive: true } as never, loading: false });
const open = () => render(<MemoryRouter><IncomeExpenses /></MemoryRouter>);

beforeEach(() => {
  localStorage.clear(); mem.__reset();
  const account = (id: string, over: object) => mem.__seed(`money_accounts/${id}`, { openingDate: day(3), salesLand: false, archived: false, ...over });
  account("dts", { name: "DTS", kind: "bank", openingBalance: 10000, salesLand: true, order: 1 });
  account("cash", { name: "Cash", kind: "cash", openingBalance: 500, order: 2 });
  const at = mem.Timestamp.fromDate(today);
  mem.__seed("users/u1", { uid: "u1", name: "Srinu" });
  mem.__seed("expenses/x1", { date: day(0), category: "Rent", description: "Office rent", amount: 200, accountId: "cash", addedBy: "u1", createdAt: at });
  mem.__seed("leads/l1", { displayName: "Shree Stores", createdAt: at, lastUpdated: at, saleDone: true, saleItems: [{ saleId: "l1_1", category: "poster", packageKey: "p", amount: 999, verificationStatus: "verified", submittedAt: at }] });
});

afterEach(cleanup);

describe("Income & Expenses by role", () => {
  it.each(["tech_admin", "sales_admin", "main_admin", "accounts_admin"])("%s can add", async (role) => {
    as(role); open();
    await waitFor(() => expect(document.querySelector('[data-test="manage-accounts"]')).toBeTruthy());
    expect(screen.getByLabelText("Add income")).toBeTruthy();
    expect(screen.getByLabelText("Add expense")).toBeTruthy();
    expect(screen.queryByText(/view only/i)).toBeNull();
  });
  it("a team leader sees it view only", async () => {
    as("tech_team_leader"); open();
    await waitFor(() => expect(screen.getByText(/view only/i)).toBeTruthy());
    expect(screen.queryByLabelText("Add income")).toBeNull();
    expect(document.querySelector('[data-test="manage-accounts"]')).toBeNull();
  });
});

describe("the accounts view", () => {
  beforeEach(() => as("main_admin"));
  it("shows each account's balance: opening + the approved sale (sales account) − the cash expense", async () => {
    open();
    // DTS 10,000 + 999 sale; Cash 500 − 200; total 11,299
    await waitFor(() => expect(document.querySelector('[data-test="hero-total"]')?.textContent).toMatch(/11,299/));
    expect(document.querySelector('[data-test="account-DTS"]')!.textContent).toMatch(/10,999/);
    expect(document.querySelector('[data-test="account-Cash"]')!.textContent).toMatch(/300/);
  });
  it("tapping an account narrows the hero to it", async () => {
    open();
    await waitFor(() => expect(document.querySelector('[data-test="account-Cash"]')?.textContent).toMatch(/300/));
    fireEvent.click(document.querySelector('[data-test="account-Cash"]')!);
    expect(document.querySelector('[data-test="hero-total"]')!.textContent).toMatch(/300/);
  });
  it("lists the sale as an Auto line and the entry with its account and author", async () => {
    open();
    await waitFor(() => expect(screen.getAllByText(/by Srinu/).length).toBeGreaterThan(0));
    expect(screen.getAllByText("Office rent").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Auto").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Shree Stores/).length).toBeGreaterThan(0);
  });
  it("the add sheet asks for an account and refuses an empty amount", async () => {
    open();
    await waitFor(() => expect(document.querySelector('[data-test="account-DTS"]')).toBeTruthy());
    fireEvent.click(screen.getByLabelText("Add expense"));
    await waitFor(() => expect(document.querySelector('[data-test="save-money"]')).toBeTruthy());
    expect(screen.getByRole("group", { name: "Paid from" })).toBeTruthy();
    fireEvent.click(document.querySelector('[data-test="save-money"]')!);
    await waitFor(() => expect(document.querySelector('[data-test="money-error"]')).toBeTruthy());
    expect(mem.__all("expenses")).toHaveLength(1);
  });
});
