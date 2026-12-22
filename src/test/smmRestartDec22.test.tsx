/**
 * Restarting a month that ended before its work was done (owner, 2026-12-22 — Mee Developers: sold 17 Nov, nothing
 * posted, first post 22 Dec) — real services and the real dialog on the in-memory Firestore, the clock on 22 Dec.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("firebase/firestore", async () => await import("./memoryFirestore"));
vi.mock("@/services/firebase", () => ({ db: {}, auth: {} }));
const sendNotification = vi.fn(async (_p: Record<string, unknown>) => undefined);
vi.mock("@/services/notifications", () => ({ sendNotification, notifyTechTeamLeaders: vi.fn(async () => undefined) }));
vi.mock("@/services/orderChat", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/orderChat")>()),
  ensureSaleOrderChat: vi.fn(async () => undefined), attachAssignmentToChat: vi.fn(async () => undefined),
  createOrderChat: vi.fn(async () => undefined), joinMonthRoom: vi.fn(async () => undefined),
}));

const mem = await import("./memoryFirestore");
const setup = await import("@/services/smmSetup");
const { useAuthStore } = await import("@/store/authStore");
const { restartProblem, restartableMonth, restartedItems } = await import("@/utils/smmRestart");
const { renewalPrefillOf } = await import("@/utils/smmPackage");
const { lifecycleOf } = await import("@/utils/smmLifecycle");
const { SmmSetupDialog } = await import("@/components/smm/SmmSetupForm");
import type { SmmCampaign } from "@/types/smm";
import type { AppUser } from "@/types";

const TODAY = "2026-12-22";
const rekha = { uid: "rekha", name: "Rekha" };
const ACTOR = { uid: "tech", name: "Srinu", role: "tech_admin" } as unknown as Parameters<typeof setup.restartMonth>[2];
const piece = (id: string, status: string, uploadDate: string | null) => ({
  id, kind: "poster", title: id, status, uploadDate, uploadTime: null, platforms: ["instagram"], extra: false,
  approval: { state: status === "posted" ? "approved" : "not_sent", chases: [] },
});
function mee(over: Record<string, unknown> = {}): SmmCampaign {
  return {
    id: "o_l1_1", orderId: "o_l1_1", leadId: "l1", saleItemKey: "l1__0", origin: "sale", clientPhone: "+919876543210", clientPhoneId: "919876543210",
    clientName: "Mee Developers", businessName: "Mee Developers", packageKey: "Starter Package", packageLabel: "Starter Package", amount: 10000,
    cycle: { month: "2026-11", startDate: "2026-11-17", endDate: "2026-12-17" }, platforms: ["instagram"], commitments: { poster: 3, ai_ad: 0, real_video: 0 },
    items: [piece("first", "posted", TODAY), piece("old", "planned", "2026-11-25"), piece("free", "planned", null)], ads: [], budgetPayments: [],
    team: { creator: rekha, publisher: rekha, marketer: rekha, assistants: [] }, soldBy: "pavani", soldByName: "Pavani", watchers: ["pavani", "rekha"],
    status: "active", renewal: { state: "none", nextCampaignId: null }, setupAt: "x", clipsPerVideo: 4, renewalOf: null, monthNumber: 1, ...over,
  } as unknown as SmmCampaign;
}
const seed = (m: SmmCampaign) => { const { id, ...rest } = m; mem.__seed(`smm_campaigns/${id}`, rest); };
const read = (id = "o_l1_1") => ({ ...(mem.__read(`smm_campaigns/${id}`) as unknown as SmmCampaign), id });
const input = (startDate: string, endDate: string) => ({
  businessName: "Mee Developers", commitments: { poster: 3, ai_ad: 0, real_video: 0 }, startDate, endDate, clipsPerVideo: 4, pageLinks: {},
  team: { creator: rekha, publisher: rekha, marketer: rekha, assistants: [] },
}) as unknown as Parameters<typeof setup.restartMonth>[1];

configure({ testIdAttribute: "data-test" });
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${TODAY}T12:00:00`));
  mem.__reset();
  sendNotification.mockClear();
  useAuthStore.setState({ user: { uid: "tech", name: "Srinu", role: "tech_admin", isActive: true } as unknown as AppUser });
  for (const [uid, role] of [["tech", "tech_admin"], ["rekha", "tech_member"], ["pavani", "sales_member"]]) mem.__seed(`users/${uid}`, { name: uid, role, isActive: true });
  mem.__seed("orders/o_l1_1", { id: "o_l1_1", leadId: "l1", status: "assigned", category: "social_media_management", clientPhone: "+919876543210", businessName: "Mee Developers", soldBy: "pavani", amount: 10000 });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("restarting an unfinished month", () => {
  it("runs the same sale's month 22 Dec → 22 Jan, counts today's post, and tells the salesperson and the team", async () => {
    seed(mee({ status: "lapsed", renewal: { state: "lost", nextCampaignId: null }, pileOverride: { pile: "off" } }));
    await setup.restartMonth("o_l1_1", input(TODAY, "2027-01-22"), ACTOR);
    const m = read();
    expect(m).toMatchObject({
      status: "active", orderId: "o_l1_1", amount: 10000, monthNumber: 1, renewalOf: null, pileOverride: null,
      cycle: { startDate: TODAY, endDate: "2027-01-22" }, renewal: { state: "none", nextCampaignId: null },
      restarts: [{ startDate: "2026-11-17", endDate: "2026-12-17", byName: "Srinu" }],
    });
    expect(lifecycleOf(m, TODAY)).toBe("ongoing");
    expect(m.items.map((i) => i.uploadDate)).toEqual([TODAY, null, null]);
    expect(m.items[1].notes).toContain("25 Nov");
    const told = sendNotification.mock.calls.map((c) => c[0]).filter((n) => n.title === "Social media month restarted").map((n) => n.userId);
    expect(told.sort()).toEqual(["pavani", "rekha"]);
  });
  it("keeps delivered posts inside: only the end may move", async () => {
    const m = mee({ items: [piece("a", "posted", "2026-11-20"), piece("b", "planned", null)] });
    seed(m);
    expect(restartableMonth(m, TODAY)).toEqual({ posted: 1, owed: 3 });
    await expect(setup.restartMonth(m.id, input(TODAY, "2027-01-22"), ACTOR)).rejects.toThrow(/already went up from 20 Nov/);
    expect(read().cycle.startDate).toBe("2026-11-17");
    await setup.restartMonth(m.id, input("2026-11-17", "2027-01-05"), ACTOR);
    expect(read().cycle).toMatchObject({ startDate: "2026-11-17", endDate: "2027-01-05" });
  });
  it("stays locked when delivered in full, renewed or history; never over another month", async () => {
    const full = mee({ commitments: { poster: 1, ai_ad: 0, real_video: 0 }, items: [piece("a", "posted", "2026-11-20")] });
    for (const m of [full, mee({ renewal: { state: "won", nextCampaignId: "n" } }), mee({ history: true }), mee({ cycle: { month: "", startDate: "2026-12-10", endDate: "2027-01-10" } })]) {
      expect(restartableMonth(m, TODAY)).toBeNull();
    }
    expect(restartProblem(mee(), { startDate: "2026-11-18", endDate: "2026-12-18" }, TODAY)).toMatch(/not over yet/);
    seed(mee());
    seed(mee({ id: "other", orderId: "other", cycle: { month: "", startDate: "2027-01-10", endDate: "2027-02-10" } }));
    await expect(setup.restartMonth("o_l1_1", input(TODAY, "2027-01-22"), ACTOR)).rejects.toThrow(/overlap/);
    expect(read().cycle.startDate).toBe("2026-11-17");
    expect(restartedItems(mee().items, { startDate: TODAY, endDate: "2027-01-22" }, TODAY)[0].uploadDate).toBe(TODAY);
  });
  it("the Renew form knows nothing was posted, even with a post after the month ended", () => {
    expect(renewalPrefillOf(mee(), TODAY).nothingPosted).toBe(true);
    expect(renewalPrefillOf(mee(), "2026-12-15").nothingPosted).toBeUndefined();
  });
  it("the dialog: Start from today, save — no renewal asked for", async () => {
    seed(mee());
    const user = useAuthStore.getState().user!;
    render(<MemoryRouter><SmmSetupDialog campaign={read()} user={user} onClose={() => undefined} /></MemoryRouter>);
    expect(screen.queryByTestId("smm-setup-locked-banner")).toBeNull();
    fireEvent.click(screen.getByTestId("smm-setup-restart-today"));
    expect((screen.getByTestId("smm-setup-end") as HTMLInputElement).value).toBe("2027-01-22");
    expect(screen.getByTestId("smm-setup-save").textContent).toBe("Restart month");
    fireEvent.click(screen.getByTestId("smm-setup-save"));
    await waitFor(() => expect(read().cycle.endDate).toBe("2027-01-22"));
  });
});
