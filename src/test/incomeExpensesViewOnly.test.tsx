/**
 * Income & Expenses: the four admins read and write it (2026-12-21); any other role is view only. The redesigned page
 * (2026-12-21, accounts) shows what each account holds, with sales and entries moving the balances.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { format } from "date-fns";
import { useAuthStore } from "@/store/authStore";

const today = format(new Date(), "yyyy-MM-dd");
const ts = (day: string) => ({ seconds: Math.floor(new Date(`${day}T12:00:00`).getTime() / 1000) });

vi.mock("recharts", () => {
  const Stub = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return { Bar: Stub, BarChart: Stub, CartesianGrid: Stub, Legend: Stub, ResponsiveContainer: Stub, Tooltip: Stub, XAxis: Stub, YAxis: Stub };
});
vi.mock("firebase/firestore", async (orig) => ({ ...(await orig<object>()), collection: vi.fn(), onSnapshot: vi.fn(() => () => {}) }));
vi.mock("@/services/firebase", () => ({ db: {} }));
vi.mock("@/hooks/useFirestore", () => ({
  useFirestoreCollection: (name: string) => ({
    loading: false,
    data: name === "leads"
      ? [{ id: "l1", displayName: "Shree Stores", createdAt: ts("2026-12-10"), saleItems: [{ saleId: "l1_1", category: "poster", packageKey: "p", amount: 999, verificationStatus: "verified", submittedAt: ts("2026-12-10") }] }]
      : [{ uid: "u1", name: "Srinu" }],
  }),
}));
const addEntry = vi.fn(async () => "e1");
vi.mock("@/services/moneyBook", () => ({
  listenMoneyBook: (cb: (e: unknown[], loaded: boolean) => void) => {
    cb([{ id: "x1", kind: "expense", date: today, category: "Rent", description: "Office rent", amount: 200, accountId: "cash", addedBy: "u1", createdAtSec: 1 }], true);
    return () => {};
  },
  addMoneyEntry: (...a: unknown[]) => addEntry(...(a as [])), updateMoneyEntry: vi.fn(), deleteMoneyEntry: vi.fn(),
}));
vi.mock("@/services/moneyAccounts", () => ({
  listenMoneyAccounts: (cb: (a: unknown[], loaded: boolean) => void) => {
    cb([
      { id: "dts", name: "DTS", kind: "bank", openingBalance: 10000, openingDate: "2026-12-01", salesLand: true, archived: false, order: 1 },
      { id: "cash", name: "Cash", kind: "cash", openingBalance: 500, openingDate: "2026-12-01", salesLand: false, archived: false, order: 2 },
    ], true);
    return () => {};
  },
  listenTransfers: (cb: (t: unknown[], loaded: boolean) => void) => { cb([], true); return () => {}; },
  addAccount: vi.fn(), updateAccount: vi.fn(), setAccountArchived: vi.fn(), addTransfer: vi.fn(), updateTransfer: vi.fn(), deleteTransfer: vi.fn(),
}));
vi.mock("@/services/moneyReceipt", () => ({ attachReceipt: vi.fn(), readingFrom: vi.fn(), readReceipt: vi.fn(), EMPTY_READING: {} }));
import IncomeExpenses from "@/pages/shared/IncomeExpenses";

const as = (role: string) => useAuthStore.setState({ user: { uid: "u1", role } as never });
const open = () => render(<MemoryRouter><IncomeExpenses /></MemoryRouter>);

describe("Income & Expenses by role", () => {
  beforeEach(() => vi.clearAllMocks());
  it.each(["tech_admin", "sales_admin", "main_admin", "accounts_admin"])("%s can add", async (role) => {
    as(role); open();
    await waitFor(() => expect(screen.getByLabelText("Add income")).toBeTruthy());
    expect(screen.getByLabelText("Add expense")).toBeTruthy();
    expect(document.querySelector('[data-test="manage-accounts"]')).toBeTruthy();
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
  beforeEach(() => { vi.clearAllMocks(); as("main_admin"); });
  it("shows each account's balance: opening + the approved sale (sales account) − the cash expense", async () => {
    open();
    // DTS 10,000 + 999 sale; Cash 500 − 200; total 11,299
    await waitFor(() => expect(document.querySelector('[data-test="hero-total"]')?.textContent).toMatch(/11,299/));
    expect(document.querySelector('[data-test="hero-total"]')!.textContent).toMatch(/11,299/);
    expect(document.querySelector('[data-test="account-DTS"]')!.textContent).toMatch(/10,999/);
    expect(document.querySelector('[data-test="account-Cash"]')!.textContent).toMatch(/300/);
  });
  it("tapping an account narrows the hero to it", async () => {
    open();
    await waitFor(() => expect(document.querySelector('[data-test="account-Cash"]')).toBeTruthy());
    fireEvent.click(document.querySelector('[data-test="account-Cash"]')!);
    expect(document.querySelector('[data-test="hero-total"]')!.textContent).toMatch(/300/);
  });
  it("lists the sale as an Auto line and the entry with its account and author", async () => {
    open();
    await waitFor(() => expect(screen.getByText("Office rent")).toBeTruthy());
    expect(screen.getAllByText("Auto").length).toBeGreaterThan(0);
    expect(screen.getByText(/Shree Stores/)).toBeTruthy();
    expect(screen.getByText(/by Srinu/)).toBeTruthy();
  });
  it("the add sheet asks for an account and refuses an empty amount", async () => {
    open();
    await waitFor(() => expect(screen.getByLabelText("Add expense")).toBeTruthy());
    fireEvent.click(screen.getByLabelText("Add expense"));
    await waitFor(() => expect(document.querySelector('[data-test="save-money"]')).toBeTruthy());
    expect(screen.getByRole("group", { name: "Paid from" })).toBeTruthy();
    fireEvent.click(document.querySelector('[data-test="save-money"]')!);
    await waitFor(() => expect(document.querySelector('[data-test="money-error"]')).toBeTruthy());
    expect(addEntry).not.toHaveBeenCalled();
  });
});
