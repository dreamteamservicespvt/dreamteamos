import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, configure, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

/**
 * A new sale to an existing client comes up first in My Leads (2027-01-02, owner).
 *
 * Reported: a sale recorded from My Clients did not show in My Leads the way a sale on a fresh
 * number does. On the Leads tab the just-sold old client sat under every custom entry; on the Sales
 * tab its new sale came after that client's older sales, so it was often past the first 20 rows.
 */

// Like a real Firestore time: whole seconds plus milliseconds, and toMillis().
const at = (iso: string) => {
  const ms = Date.parse(iso) + 437;
  return { seconds: Math.floor(ms / 1000), nanoseconds: (ms % 1000) * 1e6, toMillis: () => ms };
};
const sale = (id: string, when: string, amount: number) => ({
  saleId: id, category: "wishes", packageKey: "30 Seconds + Poster", amount, verificationStatus: "pending",
  submittedAt: at(when), paymentScreenshotUrl: "https://img/p.png",
});

const leads = [
  // A number the member typed in this morning, not called yet.
  { id: "custom", phone: "9000000001", displayName: "New number", status: "not_called", isCustomEntry: true,
    assignedTo: "u1", createdAt: at("2026-08-01T09:00:00") },
  // An old client: bought in July, bought again today at noon (from My Clients).
  { id: "old", phone: "9000000002", displayName: "Old client", status: "answered", saleDone: true, isCustomEntry: true,
    assignedTo: "u1", createdAt: at("2026-07-01T09:00:00"),
    saleItems: [sale("old_july", "2026-07-02T10:00:00", 999), sale("old_today", "2026-08-01T12:00:00", 1499)] },
  // Numbers to call, never touched: the queue, oldest first, under the custom entry.
  { id: "q_late", phone: "9000000005", displayName: "Queue 2", status: "not_called",
    assignedTo: "u1", createdAt: at("2026-08-01T11:00:00") },
  { id: "q_early", phone: "9000000004", displayName: "Queue 1", status: "not_called",
    assignedTo: "u1", createdAt: at("2026-08-01T08:00:00") },
  // Another client, sold on 20 July only.
  { id: "mid", phone: "9000000003", displayName: "July client", status: "answered", saleDone: true,
    assignedTo: "u1", createdAt: at("2026-07-19T09:00:00"), saleItems: [sale("mid_1", "2026-07-20T10:00:00", 999)] },
];

vi.mock("@/services/firebase", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  collection: vi.fn(), query: vi.fn(), where: vi.fn(), doc: vi.fn(), updateDoc: vi.fn(),
  deleteDoc: vi.fn(), serverTimestamp: vi.fn(),
  Timestamp: { now: () => at("2026-08-01T13:00:00"), fromMillis: (ms: number) => ({ seconds: Math.floor(ms / 1000) }) },
  onSnapshot: () => () => {},
}));
const AUTH = { user: { uid: "u1", name: "Anil", role: "sales_member" } };
vi.mock("@/store/authStore", () => ({ useAuthStore: (sel: (s: unknown) => unknown) => sel(AUTH) }));
vi.mock("@/services/duplicateLeads", () => ({
  findMemberDuplicates: async () => ({}),
  resolveNonSaleDuplicates: async () => ({ resolvedMyLeadIds: new Set(), frozeMineCount: 0, wonCount: 0 }),
}));
vi.mock("@/services/adLanguages", () => ({
  watchAdLanguages: () => () => {}, rememberAdLanguage: vi.fn(), mergeAdLanguages: (a: string[] | null) => a ?? ["Telugu", "Hindi", "English"],
}));
vi.mock("@/services/activityLog", () => ({ logActivity: vi.fn(async () => undefined) }));
vi.mock("@/services/cloudinary", () => ({ uploadToCloudinary: vi.fn() }));
vi.mock("@/services/numberLock", () => ({
  claimNumber: vi.fn(), applySaleFreeze: vi.fn(), releaseLockForLead: vi.fn(),
  buildLeadFreezeFields: vi.fn(), fetchNumberLock: async () => null, clearSaleFreeze: vi.fn(),
}));
vi.mock("@/services/orders", () => ({ addOrderUpdateNote: vi.fn() }));
vi.mock("@/services/sales", () => ({
  recordSale: vi.fn(), updateSale: vi.fn(), deleteSale: vi.fn(), deleteLeadWithSales: vi.fn(), mutateSaleItems: vi.fn(),
  isSaleWriteError: () => false,
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/components/dashboard/DayPicker", () => ({ default: () => null }));
vi.mock("@/components/sales/NumberTimelineButton", () => ({ default: () => null }));
vi.mock("@/components/work/ExtendPromiseButton", () => ({ default: () => null }));

const MyLeads = (await import("@/pages/sales-member/MyLeads")).default;
const { useSalesLeadsStore } = await import("@/store/salesLeadsStore");
const { useSalesOrdersStore } = await import("@/store/salesOrdersStore");

configure({ testIdAttribute: "data-test" });
beforeEach(() => { vi.setSystemTime(new Date("2026-08-01T13:00:00")); });
afterEach(() => { vi.useRealTimers(); cleanup(); });

function renderMyLeads() {
  useSalesLeadsStore.getState().setLeads("u1", leads as never);
  useSalesOrdersStore.getState().setOrders("u1", [] as never);
  render(<MemoryRouter><MyLeads /></MemoryRouter>);
}
const ids = (testId: string) => screen.getAllByTestId(testId).map((el) => el.getAttribute("data-lead-id"));

describe("a new sale to an existing client", () => {
  it("puts that client first on the Leads tab, above this morning's custom entry", () => {
    renderMyLeads();
    expect(ids("lead-card")).toEqual(["old", "custom", "q_early", "q_late"]);
  });

  it("puts that sale first on the Sales tab, latest sale first", () => {
    renderMyLeads();
    fireEvent.click(screen.getAllByRole("button", { name: /^Sales \(/ })[0]);
    expect(ids("sales-tab-row")).toEqual(["old", "mid", "old"]);
  });
});
