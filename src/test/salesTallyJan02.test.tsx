/** One number for "sales" on every sales page (owner, 2027-01-02: "anni tally avvali, annitlo oke count"). */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

const day = (ago: number) => ({ seconds: Math.floor(Date.now() / 1000) - ago * 86400 });
const sale = (ago: number, verificationStatus: string, amount = 500) => ({ submittedAt: day(ago), verificationStatus, amount, category: "wishes" });
const lead = (id: string, created: number, saleItems: object[]) =>
  ({ id, phone: id, assignedTo: "s1", status: "answered", saleDone: saleItems.length > 0, createdAt: day(created), lastUpdated: day(0), saleItems });
/** Today: 3 sales (one customer bought twice, one is an old number), one refused. Long ago: 1. */
const leads = [
  lead("1", 0, [sale(0, "verified"), sale(0, "pending")]),
  lead("2", 200, [sale(0, "verified")]),
  lead("3", 0, [sale(0, "rejected")]),
  lead("4", 200, [sale(200, "verified")]),
  lead("5", 0, []),
];

vi.mock("@/services/firebase", () => ({ db: {}, auth: {} }));
vi.mock("@/services/teamLeads", () => ({
  fetchTeamMembers: async () => [{ uid: "s1", name: "Ravi Kumar", role: "sales_member", isActive: true }],
  subscribeTeamLeads: (_: string[], cb: (l: unknown[]) => void) => { cb(leads); return () => {}; },
}));
vi.mock("@/services/scheduleRelease", () => ({ processScheduledPools: async () => ({ released: 0 }) }));
vi.mock("@/store/authStore", () => {
  const state = { user: { uid: "a1", role: "sales_admin", name: "Admin" } };
  return { useAuthStore: Object.assign((pick?: (s: typeof state) => unknown) => (pick ? pick(state) : state), { getState: () => state }) };
});
vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });

import SalesAnalytics from "@/pages/sales-admin/Analytics";
import SalesDashboard from "@/pages/sales-admin/Dashboard";

const box = (label: string) => screen.getAllByText(label)[0].parentElement?.parentElement?.textContent ?? "";
beforeEach(() => localStorage.clear());

it("Analytics counts the sales made in the period, whatever day the number came in, never a refused one", async () => {
  render(<MemoryRouter><SalesAnalytics /></MemoryRouter>);
  await waitFor(() => expect(box("Sales")).toMatch(/Sales\D*3$/));
  expect(box("Revenue (approved)")).toMatch(/1,000/);
  fireEvent.click(screen.getByText("All Time"));
  await waitFor(() => expect(box("Sales")).toMatch(/Sales\D*4$/));
});

it("the Sales Dashboard says the same", async () => {
  render(<MemoryRouter><SalesDashboard /></MemoryRouter>);
  fireEvent.click(await screen.findByText("Career"));
  await waitFor(() => expect(box("Sales Closed")).toMatch(/Sales Closed\D*4$/));
});
