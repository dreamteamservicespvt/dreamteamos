import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { SaleDetail } from "@/types";

/**
 * "How did the client pay?" (2026-12-22) on the real sale form and Collect payment: the answer is saved with the money it is about,
 * the proof stays required for cash too, and an older sale opens as what it always counted as, UPI / bank.
 */

configure({ testIdAttribute: "data-test" });

const at = (iso: string) => ({ seconds: Math.floor(Date.parse(iso) / 1000) });
const updateSale = vi.fn(async (p: { next: unknown }) => ({ changed: true, changes: [{ text: "x", money: true }], item: p.next, itemIndex: 0, hasWork: false, orderId: "o1" }));
const recordSale = vi.fn(async (p: { item: unknown }) => ({ saleId: "l1_1", orderId: "o_l1_1", itemIndex: 0, item: p.item, lead: {} }));
const mutateSaleItems = vi.fn(async (leadId: string, _ids: string[], fn: (it: unknown) => unknown) => {
  const lead = leads.find((l) => l.id === leadId)!;
  return { lead, changed: [{ item: fn(lead.saleItems![0]) }] };
});
const upload = vi.fn(async () => "https://example.test/cash.png");
const toast = vi.fn();

const old = { saleId: "l2_1", category: "promotional", packageKey: "p1", amount: 1000, verificationStatus: "pending", submittedAt: at("2026-12-10T10:00:00"), paymentScreenshotUrl: "https://example.test/paid.png" };
const leads: { id: string; phone: string; displayName: string; status: string; saleDone?: boolean; assignedTo: string; createdAt: unknown; saleItems?: object[] }[] = [
  { id: "l1", phone: "9876543210", displayName: "Ravi", status: "answered", assignedTo: "u1", createdAt: at("2026-12-22T09:00:00") },
];

vi.mock("@/services/firebase", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  collection: vi.fn(), query: vi.fn(), where: vi.fn(), doc: vi.fn(), updateDoc: vi.fn(), deleteDoc: vi.fn(), serverTimestamp: vi.fn(),
  getDocs: async () => ({ docs: [] }), getDoc: async () => ({ exists: () => false }),
  Timestamp: { now: () => at("2026-12-22T12:00:00"), fromDate: (d: Date) => ({ seconds: Math.floor(d.getTime() / 1000) }), fromMillis: (ms: number) => ({ seconds: Math.floor(ms / 1000) }) },
  onSnapshot: (_q: unknown, next: (snap: unknown) => void) => { next({ docs: [] }); return () => {}; },
}));
const AUTH = { user: { uid: "u1", name: "Jyothika", role: "sales_member" } };
vi.mock("@/store/authStore", () => ({ useAuthStore: (sel: (s: unknown) => unknown) => sel(AUTH) }));
vi.mock("@/services/duplicateLeads", () => ({ findMemberDuplicates: async () => ({}), resolveNonSaleDuplicates: async () => ({ resolvedMyLeadIds: new Set(), frozeMineCount: 0, wonCount: 0 }) }));
vi.mock("@/services/adLanguages", () => ({ watchAdLanguages: () => () => {}, rememberAdLanguage: vi.fn(), mergeAdLanguages: (a: string[] | null) => a ?? ["Telugu"] }));
vi.mock("@/services/activityLog", () => ({ logActivity: vi.fn() }));
vi.mock("@/services/cloudinary", () => ({ uploadToCloudinary: upload }));
vi.mock("@/services/numberLock", () => ({
  claimNumber: vi.fn(), applySaleFreeze: vi.fn(), releaseLockForLead: vi.fn(), buildLeadFreezeFields: vi.fn(), fetchNumberLock: async () => null, clearSaleFreeze: vi.fn(), clearedLeadFreezeFields: vi.fn(),
}));
vi.mock("@/services/orders", () => ({ upsertOrderForSale: vi.fn(), cancelOrderForSale: vi.fn(), addOrderUpdateNote: vi.fn(), orderDocId: () => "o1" }));
vi.mock("@/services/sales", () => ({ recordSale, updateSale, deleteSale: vi.fn(), deleteLeadWithSales: vi.fn(), mutateSaleItems, isSaleWriteError: () => false }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/components/dashboard/DayPicker", () => ({ default: () => null }));
vi.mock("@/components/sales/NumberTimelineButton", () => ({ default: () => null }));

const MyLeads = (await import("@/pages/sales-member/MyLeads")).default;
const { useSalesLeadsStore } = await import("@/store/salesLeadsStore");

const sold = (item: object) => { leads[1] = { id: "l2", phone: "9876543211", displayName: "Sita", status: "answered", saleDone: true, assignedTo: "u1", createdAt: at("2026-12-22T09:00:00"), saleItems: [item] }; };
const open = () => { useSalesLeadsStore.getState().setLeads("u1", leads as never); return render(<MemoryRouter><MyLeads /></MemoryRouter>); };
const cash = () => screen.getByTestId("paid-by-cash") as HTMLInputElement;
const bank = () => screen.getByTestId("paid-by-bank") as HTMLInputElement;
/** The payment's own file field: the label that holds the words about the proof. */
const proofField = (words: RegExp) => screen.getAllByText(words).map((e) => e.closest("label")?.querySelector("input[type=file]")).find(Boolean) as HTMLInputElement;

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-22T13:00:00")); vi.clearAllMocks(); leads.length = 1; });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("a new sale", () => {
  it("opens on UPI / bank; paid in cash it still needs a picture, and is saved as cash", async () => {
    open();
    fireEvent.click(screen.getAllByText("Add Sale")[0]);
    expect(bank().checked).toBe(true);
    expect(screen.queryByTestId("paid-by-cash-note")).toBeNull();
    expect(await screen.findByText("Upload screenshot to continue")).toBeTruthy();

    fireEvent.click(cash());
    expect(screen.getByTestId("paid-by-cash-note").textContent).toMatch(/hand it over at the office/);
    expect(screen.getByTestId("save-sale")).toBeDisabled();
    expect(screen.getByText("Upload a photo of the cash to continue")).toBeTruthy();

    fireEvent.change(proofField(/photo of the cash or receipt/), { target: { files: [new File(["x"], "cash.png", { type: "image/png" })] } });
    await screen.findByText("Cash photo uploaded");
    const phone = document.querySelector<HTMLInputElement>('input[type="tel"]');
    if (phone && !phone.value) fireEvent.change(phone, { target: { value: "9876543210" } });
    await waitFor(() => expect(screen.getByTestId("save-sale")).toBeEnabled());
    fireEvent.click(screen.getByTestId("save-sale"));
    await waitFor(() => expect(recordSale).toHaveBeenCalled());
    expect(recordSale.mock.calls[0][0].item).toMatchObject({ paidBy: "cash", paymentScreenshotUrl: "https://example.test/cash.png", partialPayment: false });
  });

  it("an advance in cash carries it on the payment itself too", async () => {
    open();
    fireEvent.click(screen.getAllByText("Add Sale")[0]);
    fireEvent.click(cash());
    fireEvent.change(proofField(/photo of the cash or receipt/), { target: { files: [new File(["x"], "cash.png", { type: "image/png" })] } });
    await screen.findByText("Cash photo uploaded");
    fireEvent.click(screen.getByTestId("advance-block-toggle"));
    fireEvent.click(screen.getByTestId("advance-toggle"));
    await waitFor(() => expect(screen.getByTestId("save-sale")).toBeEnabled());
    fireEvent.click(screen.getByTestId("save-sale"));
    await waitFor(() => expect(recordSale).toHaveBeenCalled());
    const item = recordSale.mock.calls[0][0].item as SaleDetail;
    expect(item.paidBy).toBe("cash");
    expect(item.payments).toHaveLength(1);
    expect(item.payments![0]).toMatchObject({ paidBy: "cash", note: "Advance at sale" });
  });
});

describe("a sale already recorded", () => {
  const edit = () => { open(); fireEvent.click(screen.getByTestId("sale-edit")); };

  it("an older one opens as UPI / bank; saving it untouched writes nothing, correcting it to cash is saved", async () => {
    sold(old);
    edit();
    expect(bank().checked).toBe(true);
    expect(screen.queryByTestId("paid-in-cash")).toBeNull();
    fireEvent.click(cash());
    fireEvent.click(screen.getByText(/^Save changes/));
    await waitFor(() => expect(updateSale).toHaveBeenCalled());
    expect(updateSale.mock.calls[0][0].next).toMatchObject({ paidBy: "cash" });
  });

  it("a cash one says so on its card and opens as cash", () => {
    sold({ ...old, paidBy: "cash" });
    edit();
    expect(screen.getByTestId("paid-in-cash").textContent).toContain("Paid in cash");
    expect(cash().checked).toBe(true);
  });

  it("a balance collected in cash is written on that payment, and the money taken at the sale stays UPI", async () => {
    sold({ ...old, verificationStatus: "verified", partialPayment: true, payments: [{ id: "adv", amount: 400, collectedAt: at("2026-12-10T10:00:00") }] });
    open();
    fireEvent.click(await screen.findByText(/Pending payments ·/));
    fireEvent.click(screen.getByTestId("pending-collect"));
    await screen.findByTestId("collect-payment");
    fireEvent.click(cash());
    fireEvent.click(screen.getByTestId("collect-save"));
    await waitFor(() => expect(mutateSaleItems).toHaveBeenCalled());
    const { changed } = await (mutateSaleItems.mock.results[0].value as Promise<{ changed: { item: SaleDetail }[] }>);
    expect(changed[0].item.payments!.map((p) => [p.amount, p.paidBy])).toEqual([[400, undefined], [600, "cash"]]);
  });
});
