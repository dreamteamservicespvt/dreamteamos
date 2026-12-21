/**
 * Income & Expenses is read by the tech and sales admin (2026-12-21) and written only by the main and accounts admin.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { useAuthStore } from "@/store/authStore";

vi.mock("recharts", () => {
  const Stub = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return { Bar: Stub, BarChart: Stub, CartesianGrid: Stub, Legend: Stub, ResponsiveContainer: Stub, Tooltip: Stub, XAxis: Stub, YAxis: Stub };
});
vi.mock("@/services/moneyBook", () => ({
  listenMoneyBook: (cb: (e: unknown[], loaded: boolean) => void) => { cb([], true); return () => {}; },
  addMoneyEntry: vi.fn(), updateMoneyEntry: vi.fn(), deleteMoneyEntry: vi.fn(),
}));
import IncomeExpenses from "@/pages/shared/IncomeExpenses";

const as = (role: string) => useAuthStore.setState({ user: { uid: "u1", role } as never });
const open = () => render(<MemoryRouter><IncomeExpenses /></MemoryRouter>);

describe("Income & Expenses by role", () => {
  beforeEach(() => vi.clearAllMocks());
  it.each(["tech_admin", "sales_admin"])("%s sees the book view only", async (role) => {
    as(role); open();
    await waitFor(() => expect(screen.getByText(/view only/i)).toBeTruthy());
    expect(screen.queryByLabelText("Add income")).toBeNull();
    expect(screen.queryByLabelText("Add expense")).toBeNull();
  });
  it.each(["main_admin", "accounts_admin"])("%s can add", async (role) => {
    as(role); open();
    await waitFor(() => expect(screen.getByLabelText("Add income")).toBeTruthy());
    expect(screen.getByLabelText("Add expense")).toBeTruthy();
    expect(screen.queryByText(/view only/i)).toBeNull();
  });
});
