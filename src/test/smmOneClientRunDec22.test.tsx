/**
 * A client's second month is a renewal, never a new client (owner, 2026-12-22) — the real services on the
 * in-memory Firestore, the clock on 22 Dec 2026: a second month sold through the ordinary Add Sale, months already
 * split into two cards, a month renewed twice, two shops on one number, and one card per client on the board.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("firebase/firestore", async () => await import("./memoryFirestore"));
vi.mock("@/services/firebase", () => ({ db: {}, auth: {} }));
vi.mock("@/services/notifications", () => ({ sendNotification: vi.fn(async () => undefined), notifyTechTeamLeaders: vi.fn(async () => undefined) }));
vi.mock("@/services/orderChat", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/orderChat")>()),
  ensureSaleOrderChat: vi.fn(async () => undefined), attachAssignmentToChat: vi.fn(async () => undefined),
  createOrderChat: vi.fn(async () => undefined), joinMonthRoom: vi.fn(async () => undefined),
}));
vi.mock("@/services/adLanguages", () => ({ watchAdLanguages: () => () => {}, rememberAdLanguage: vi.fn(), mergeAdLanguages: () => ["Telugu"] }));

const mem = await import("./memoryFirestore");
const smm = await import("@/services/smm");
const { useAuthStore } = await import("@/store/authStore");
const { splitMonths, openMonthOf, sameBusinessName, comingMonths } = await import("@/utils/smmRun");
const { oldClientMonths } = await import("@/utils/smmLifecycle");
const SaleForm = (await import("@/components/sales/SaleForm")).default;
const SocialMedia = (await import("@/pages/shared/SocialMedia")).default;
import type { SmmCampaign } from "@/types/smm";
import type { AppUser, Lead } from "@/types";

const TODAY = "2026-12-22";
const PHONE = "919876543210";
const none = { state: "none", at: null, byName: null, note: null, nextCampaignId: null };
function month(id: string, start: string, end: string, over: Record<string, unknown> = {}): SmmCampaign {
  return {
    id, orderId: id, leadId: "l1", saleItemKey: "l1__0", origin: "sale", clientPhone: "+919876543210", clientPhoneId: PHONE,
    clientName: "Lakshmi", businessName: "Lakshmi Jewellers", packageKey: "Plus Package", packageLabel: "Plus Package", amount: 10000,
    cycle: { month: start.slice(0, 7), startDate: start, endDate: end }, platforms: ["instagram"],
    commitments: { poster: 2, ai_ad: 0, real_video: 0 }, items: [], ads: [], budgetPayments: [],
    team: { creator: null, publisher: null, marketer: null, assistants: [] }, soldBy: "anil", soldByName: "Anil", watchers: ["anil"],
    status: "active", renewal: none, clipsPerVideo: 6, pageLinks: null, renewalOf: null, monthNumber: 1, ...over,
  } as unknown as SmmCampaign;
}
const seed = (m: SmmCampaign) => { const { id, ...rest } = m; mem.__seed(`smm_campaigns/${id}`, rest); };
const read = (id: string) => mem.__read(`smm_campaigns/${id}`) as unknown as SmmCampaign;
const sell = (id: string, over: Partial<Parameters<typeof smm.ensureCampaignForOrder>[0]> = {}) => smm.ensureCampaignForOrder({
  orderId: id, leadId: "l1", saleItemKey: "l1__1", clientPhone: "+919876543210", clientPhoneId: PHONE, clientName: "Lakshmi",
  businessName: "lakshmi jewellers.", packageKey: "Plus Package", packageLabel: "Plus Package", amount: 10000, platforms: ["instagram"],
  commitments: { poster: 2, ai_ad: 0, real_video: 0 }, soldBy: "anil", soldByName: "Anil", soldOn: TODAY, ...over,
});
const as = (role: string, uid: string) => useAuthStore.setState({ user: { uid, name: uid, role, isActive: true } as unknown as AppUser });

configure({ testIdAttribute: "data-test" });
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${TODAY}T10:00:00`));
  mem.__reset();
  localStorage.clear();
  as("tech_admin", "tech");
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("a second month sold without pressing Renew", () => {
  it("is Month 2 of the same client, on the old end date, and the old month is filed as renewed", async () => {
    seed(month("m1", "2026-11-20", "2026-12-20"));
    await sell("m2");
    expect(read("m2")).toMatchObject({ renewalOf: "m1", monthNumber: 2 });
    expect(read("m2").cycle.startDate).toBe("2026-12-20");
    expect(read("m1")).toMatchObject({ status: "renewed", renewal: { state: "won", nextCampaignId: "m2" } });
  });
  it("starts on the sale day for a client who came back after a gap, even one marked not renewing", async () => {
    seed(month("m1", "2026-09-01", "2026-10-01", { status: "lapsed", renewal: { ...none, state: "lost" } }));
    await sell("m2");
    expect(read("m2")).toMatchObject({ renewalOf: "m1", monthNumber: 2 });
    expect(read("m2").cycle.startDate).toBe(TODAY);
  });
  it("stays a first month for another business on the number, a said-so one, and a new client", async () => {
    seed(month("m1", "2026-11-20", "2026-12-20"));
    await sell("a", { businessName: "Ravi Tiles" });
    await sell("b", { separateBusiness: true });
    await sell("c", { clientPhoneId: "910000000000" });
    for (const id of ["a", "b", "c"]) expect(read(id)).toMatchObject({ renewalOf: null, monthNumber: 1 });
    expect(read("b").separateBusiness).toBe(true);
    expect(read("m1").renewal.nextCampaignId).toBeNull();
  });
  it("Renew on a month already renewed carries on from the last month, not a second Month 2", async () => {
    seed(month("m1", "2026-10-20", "2026-11-20", { status: "renewed", renewal: { ...none, state: "won", nextCampaignId: "m2" } }));
    seed(month("m2", "2026-11-20", "2026-12-20", { renewalOf: "m1", monthNumber: 2 }));
    await sell("m3", { renewalOf: "m1" });
    expect(read("m3")).toMatchObject({ renewalOf: "m2", monthNumber: 3 });
    expect(read("m1").renewal.nextCampaignId).toBe("m2");
  });
});

describe("months already split", () => {
  it("joins the certain pair and numbers the months after it, once", async () => {
    const a = month("m1", "2026-10-20", "2026-11-20");
    const b = month("m2", "2026-11-18", "2026-12-18", { renewal: { ...none, state: "won", nextCampaignId: "m3" } });
    const c = month("m3", "2026-12-18", "2027-01-18", { renewalOf: "m2", monthNumber: 2 });
    [a, b, c].forEach(seed);
    expect(await smm.joinSplitMonthsOnOpen([a, b, c])).toBe(1);
    expect(read("m1")).toMatchObject({ status: "renewed", renewal: { state: "won", nextCampaignId: "m2" } });
    expect(read("m2")).toMatchObject({ renewalOf: "m1", monthNumber: 2, cycle: b.cycle });
    expect(read("m3").monthNumber).toBe(3);
    expect(await smm.joinAsRenewal("m1", "m2", "x")).toBe(false);
  });
  it("asks about two names on one number and one name on two numbers; leaves side-by-side months alone", () => {
    const a = month("a", "2026-11-20", "2026-12-20");
    const shop = month("b", "2026-12-20", "2027-01-20", { businessName: "Ravi Tiles" });
    expect(splitMonths([a, shop])).toMatchObject({ join: [], ask: [{ prev: { id: "a" }, next: { id: "b" } }] });
    expect(splitMonths([a, { ...shop, separateBusiness: true }]).ask).toEqual([]);
    const phone2 = month("c", "2026-12-20", "2027-01-20", { clientPhoneId: "911" });
    expect(splitMonths([a, phone2]).ask).toHaveLength(1);
    expect(splitMonths([a, month("d", "2026-11-22", "2026-12-22")])).toEqual({ join: [], ask: [] });
    expect(splitMonths([{ ...a, renewal: { ...none, state: "lost" } } as SmmCampaign, month("e", "2026-12-20", "2027-01-20")]).join).toEqual([]);
  });
  it("reads names and the last open month", () => {
    expect(sameBusinessName("Sri Sai Silks", "sri sai silks, Kakinada")).toBe(true);
    expect(sameBusinessName("Sri", "Sri Sai Silks")).toBe(false);
    expect(sameBusinessName("శ్రీ సాయి", "శ్రీ లక్ష్మి")).toBe(false);
    expect(openMonthOf([month("a", "2026-10-01", "2026-11-01", { renewal: { ...none, state: "won", nextCampaignId: "gone" } })])?.id).toBe("a");
  });
  it("a month continued on another number is not an old client", () => {
    const a = month("a", "2026-11-20", "2026-12-20", { status: "renewed", renewal: { ...none, state: "won", nextCampaignId: "b" } });
    expect(oldClientMonths([a, month("b", "2026-12-20", "2027-01-20", { clientPhoneId: "911", renewalOf: "a" })], TODAY).old).toEqual([]);
  });
});

describe("one card per client on the board", () => {
  const running = month("m1", "2026-11-25", "2026-12-25", { renewal: { ...none, state: "won", nextCampaignId: "m2" } });
  const coming = month("m2", "2026-12-25", "2027-01-25", { renewalOf: "m1", monthNumber: 2 });
  it("a month renewed early is a line on the running month's card until that month ends", async () => {
    [running, coming].forEach(seed);
    render(<MemoryRouter><SocialMedia /></MemoryRouter>);
    await waitFor(() => expect(screen.getAllByTestId("smm-campaign-card")).toHaveLength(1));
    expect(screen.getByTestId("smm-count-ongoing").textContent).toBe("1");
    expect(screen.getByTestId("smm-card-next").textContent).toMatch(/Month 2 starts/);
    expect(comingMonths([running, coming], new Set(["m1"]), "2026-12-25").size).toBe(0);
  });
  it("opening the board joins two cards into one, and asks about two names", async () => {
    seed(month("m1", "2026-11-20", "2026-12-20"));
    seed(month("m2", "2026-12-20", "2027-01-20"));
    seed(month("x1", "2026-11-20", "2026-12-20", { clientPhoneId: "922" }));
    seed(month("x2", "2026-12-20", "2027-01-20", { clientPhoneId: "922", businessName: "Ravi Tiles" }));
    render(<MemoryRouter><SocialMedia /></MemoryRouter>);
    await waitFor(() => expect(read("m2").renewalOf).toBe("m1"));
    fireEvent.click(await screen.findByTestId("smm-join-yes"));
    await waitFor(() => expect(read("x2").renewalOf).toBe("x1"));
    await waitFor(() => expect(screen.getByTestId("smm-count-expired").textContent).toBe("0"));
  });
});

describe("the ordinary Add Sale form", () => {
  const lead = { id: "l1", phone: "+919876543210", displayName: "Lakshmi", assignedTo: "anil", status: "answered" } as unknown as Lead;
  it("opens as the renewal by itself, and a different business makes it a first month", async () => {
    as("sales_member", "anil");
    seed(month("m1", "2026-11-20", "2026-12-20"));
    render(<MemoryRouter><SaleForm lead={lead} updateLead={async () => undefined} onDone={() => undefined} /></MemoryRouter>);
    expect(screen.queryByTestId("sale-renewal")).toBeNull();
    fireEvent.change(screen.getByTestId("sale-category"), { target: { value: "social_media_management" } });
    expect((await screen.findByTestId("sale-renewal")).textContent).toContain("Lakshmi Jewellers");
    const start = () => (screen.getByTestId("sale-smm-start-date") as HTMLInputElement).value;
    expect(start()).toBe("2026-12-20");
    expect((screen.getByTestId("sale-package") as HTMLSelectElement).value).toBe("Plus Package");
    expect(screen.getByTestId("smm-platform-instagram").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByTestId("sale-other-business-check"));
    expect(screen.queryByTestId("sale-renewal")).toBeNull();
    expect(start()).toBe(TODAY);
    // Another service: nothing of the renewal is left on the form.
    fireEvent.change(screen.getByTestId("sale-category"), { target: { value: "promotional" } });
    expect(screen.queryByTestId("sale-other-business")).toBeNull();
  });
});
