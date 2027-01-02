/**
 * Performance pass of 2027-01-02, as the user sees it.
 *
 * 1. The sales member's Dashboard draws at once: the check-in card and the page are there while the
 *    leads are still loading; only the lead figures wait (as grey bars), and Check Out waits for them
 *    because its report is built from the leads. Once the leads land the figures are the same as before.
 * 2. Clients (shared) draws 20 cards at a time with My Leads' "Show more" button, while the count
 *    above the list counts every matching client; a new search starts the list at its top again.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("firebase/firestore", async () => await import("./memoryFirestore"));
vi.mock("@/services/firebase", () => ({ db: {} }));
// The Dashboard's other cards read their own data; they are not what is tested here.
vi.mock("@/components/payroll/SalaryCreditedBanner", () => ({ default: () => null }));
vi.mock("@/components/smm/SmmRenewalsCard", () => ({ default: () => <div data-test="smm-card" /> }));
vi.mock("@/components/sales/SalesEarningsCard", () => ({ default: () => <div data-test="earnings-card" /> }));
vi.mock("@/hooks/useSalesEarnings", () => ({ useSalesEarnings: () => ({ loading: false, salary: {} }) }));
vi.mock("@/services/salesCheckin", () => ({
  recordCheckIn: vi.fn(), recordCheckOut: vi.fn(), buildCheckInMessage: () => "", reportWhatsAppUrl: () => "",
  buildCheckOutReport: () => ({ reportText: "", totalSalesAmount: 0, salesCount: 0 }),
  // Checked in, not out: the Check Out button is on screen.
  watchTodayCheckin: (_uid: string, cb: (c: unknown) => void) => { cb({ checkInAt: { seconds: 1 } }); return () => undefined; },
}));
vi.mock("@/services/clients", () => ({
  clientsQuery: () => ({ type: "query", path: "clients", constraints: [] }),
  watchClientBackfill: () => () => undefined,
  updateClientProfile: vi.fn(), assignUpsellLead: vi.fn(), backfillClientsFromDeliveredWork: vi.fn(), recordClientBackfill: vi.fn(),
}));

const mem = await import("./memoryFirestore");
const { useAuthStore } = await import("@/store/authStore");
const { useSalesLeadsStore } = await import("@/store/salesLeadsStore");
const { default: SalesMemberDashboard } = await import("@/pages/sales-member/Dashboard");
const { default: Clients } = await import("@/pages/shared/Clients");

(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

const nowSeconds = () => Math.floor(Date.now() / 1000);

beforeEach(() => {
  mem.__reset();
  useSalesLeadsStore.getState().reset();
});
afterEach(() => {
  cleanup();
  useAuthStore.setState({ user: null });
});

describe("sales member Dashboard while the leads load", () => {
  it("shows the page and the check-in card at once, the lead figures as placeholders, and Check Out waits", async () => {
    useAuthStore.setState({ user: { uid: "m1", role: "sales_member", name: "Kusuma" } as never });
    const { container } = render(<MemoryRouter><SalesMemberDashboard /></MemoryRouter>);

    expect(screen.getByText("Dashboard")).toBeTruthy();
    expect(screen.getByText("Welcome back, Kusuma")).toBeTruthy();
    expect(container.querySelector('[data-test="smm-card"]')).toBeTruthy();
    expect(container.querySelector('[data-test="earnings-card"]')).toBeTruthy();
    expect(screen.getByText("Total Leads")).toBeTruthy();
    expect(container.querySelectorAll('[data-test="lead-figure-loading"]').length).toBeGreaterThan(0);
    const checkOut = screen.getByText("Check Out").closest("button")!;
    expect(checkOut.disabled).toBe(true);

    // The leads arrive: the figures replace the placeholders, and Check Out is free.
    act(() => {
      useSalesLeadsStore.getState().setLeads("m1", [
        { id: "a", status: "answered", createdAt: { seconds: nowSeconds() }, saleDone: true,
          saleItems: [{ amount: 5000, verificationStatus: "pending", submittedAt: { seconds: nowSeconds() } }] },
        { id: "b", status: "not_called", createdAt: { seconds: nowSeconds() } },
      ] as never);
    });
    await waitFor(() => expect(container.querySelectorAll('[data-test="lead-figure-loading"]').length).toBe(0));
    expect(checkOut.disabled).toBe(false);
    const statValue = (label: string) => screen.getByText(label).closest("div")!.parentElement!.querySelector("p")!.textContent;
    expect(statValue("Total Leads")).toBe("2");
    expect(statValue("Called")).toBe("1");
    expect(statValue("Sales Done")).toBe("1");
    expect(statValue("Pending Verify")).toBe("1");
    expect(screen.getByText("50.0%")).toBeTruthy(); // conversion: 1 buyer of 2 leads
  });
});

describe("Clients — 20 at a time", () => {
  it("draws 20 cards, counts all of them, shows more on request and starts again on a new search", async () => {
    useAuthStore.setState({ user: { uid: "t1", role: "tech_admin", name: "Ravi" } as never });
    for (let i = 1; i <= 45; i++) {
      const n = String(i).padStart(2, "0");
      mem.__seed(`clients/9000000${n}`, {
        phoneId: `9000000${n}`, phone: `9000000${n}`, name: i <= 30 ? `Shop ${n}` : `Cafe ${n}`, workCount: 1,
        works: [{ category: "promotional", amount: 1000, deliveredAt: { seconds: nowSeconds() - i } }],
      });
    }
    const { container } = render(<MemoryRouter><Clients /></MemoryRouter>);
    const cards = () => container.querySelectorAll("button.text-left.bg-card").length;

    await waitFor(() => expect(cards()).toBe(20));
    expect(screen.getByText(/^45 clients/)).toBeTruthy();
    fireEvent.click(screen.getByText("Show 20 more (25 remaining)"));
    expect(cards()).toBe(40);
    fireEvent.click(screen.getByText("Show 5 more (5 remaining)"));
    expect(cards()).toBe(45);
    expect(container.querySelector('[data-test="show-more"]')).toBeNull();

    // A new search: every match counted, the list back at its first 20.
    fireEvent.change(screen.getByPlaceholderText(/Search clients/), { target: { value: "shop" } });
    await waitFor(() => expect(screen.getByText(/^30 clients/)).toBeTruthy());
    expect(cards()).toBe(20);
    expect(screen.getByText("Show 10 more (10 remaining)")).toBeTruthy();
  });
});
