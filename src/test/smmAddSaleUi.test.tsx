import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

/**
 * Social Media Management, 2026-10-03, through the real components:
 *   • the sale form recording a sale FOR a salesperson — it is theirs (seller, sales admin, freeze),
 *     and who typed it is kept;
 *   • the sale form opened by Renew — on the month's package and video length, and linked to it;
 *   • "Add SMM sale" — an old sale is set up, never sold again; a client with months gets the
 *     salesperson's Renew, not a new sale; a client from before the app gets a month with no sale;
 *   • the board — its tabs, and the buttons each role gets.
 */

const updateLead = vi.fn(async (_id: string, _data: Record<string, unknown>) => undefined);
const upsertOrderForSale = vi.fn(async (_p: Record<string, unknown>) => undefined);
/* A new sale and its order are written together by services/sales since 2026-10-08. */
const recordSale = vi.fn(async (p: { leadId: string; item: Record<string, unknown> }) => ({
  saleId: `${p.leadId}_1`, orderId: `o_${p.leadId}_1`, itemIndex: 0, item: p.item, lead: {},
}));
const logActivity = vi.fn(async (_p: Record<string, unknown>) => undefined);
const applySaleFreeze = vi.fn(async (_p: Record<string, unknown>) => undefined);
const findSmmSalesForPhone = vi.fn();
const setupSaleMonth = vi.fn();
const addNoSaleMonth = vi.fn();
const remindSellerToRenew = vi.fn(async () => undefined);
const fetchClientMonths = vi.fn(async (_phoneId: string) => [] as unknown[]);

let AUTH: { user: Record<string, unknown> } = { user: { uid: "kiran", name: "Kiran", role: "tech_admin" } };

vi.mock("@/services/firebase", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  collection: vi.fn(), query: vi.fn(), where: vi.fn(), doc: vi.fn(), updateDoc: vi.fn(), serverTimestamp: vi.fn(),
  Timestamp: { now: () => ({ seconds: 1_790_000_000 }), fromMillis: (ms: number) => ({ seconds: Math.floor(ms / 1000) }) },
  onSnapshot: () => () => {},
}));
vi.mock("@/store/authStore", () => ({ useAuthStore: (sel: (s: unknown) => unknown) => sel(AUTH) }));
vi.mock("@/services/adLanguages", () => ({
  watchAdLanguages: () => () => {}, rememberAdLanguage: vi.fn(), mergeAdLanguages: (a: string[] | null) => a ?? ["Telugu"],
}));
vi.mock("@/services/activityLog", () => ({ logActivity }));
vi.mock("@/services/cloudinary", () => ({ uploadToCloudinary: vi.fn(async () => "https://img/pay.png") }));
vi.mock("@/services/numberLock", () => ({
  applySaleFreeze, buildLeadFreezeFields: () => ({}), fetchNumberLock: async () => null,
}));
vi.mock("@/services/orders", () => ({ upsertOrderForSale }));
vi.mock("@/services/sales", () => ({
  recordSale, updateSale: vi.fn(), deleteSale: vi.fn(), deleteLeadWithSales: vi.fn(), mutateSaleItems: vi.fn(),
  isSaleWriteError: () => false,
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/services/smm", () => ({
  fetchAssignableMembers: async () => [{ uid: "arjun", name: "Arjun" }, { uid: "divya", name: "Divya" }],
  remindSellerToRenew,
  closeEndedMonthsOnOpen: vi.fn(async () => 0),
  healRenewalLinksOnOpen: vi.fn(async () => 0),
  holdUnrenewedHistoryOnOpen: vi.fn(async () => 0),
  fetchMonthsEndingBetween: vi.fn(async () => []),
  fetchFinishedCampaigns: vi.fn(async () => []),
  fetchClientMonths,
  notifyRenewalsDueOnOpen: vi.fn(async () => undefined),
  watchSmmTeamLeads: () => () => {},
  setSmmTeamLead: vi.fn(),
  fetchCampaign: vi.fn(),
  mutateCampaign: vi.fn(),
}));
vi.mock("@/services/smmSetup", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/smmSetup")>()),
  findSmmSalesForPhone, setupSaleMonth, addNoSaleMonth,
  fetchSalesPeople: async () => [{ uid: "anil", name: "Anil", createdBy: "sadmin" }],
  leadForSeller: vi.fn(),
  updateLeadDoc: vi.fn(),
  notifySellerOfEnteredSale: vi.fn(),
}));
let BOARD: unknown[] = [];
vi.mock("@/hooks/useSmmCampaigns", () => ({ useSmmCampaigns: () => ({ campaigns: BOARD, loading: false }) }));

const SaleForm = (await import("@/components/sales/SaleForm")).default;
const SmmAddSaleDialog = (await import("@/components/smm/SmmAddSaleDialog")).default;
const SocialMedia = (await import("@/pages/shared/SocialMedia")).default;
const { monthCycle } = await import("@/utils/smmPackage");
const { isoDay } = await import("@/utils/smmPlan");

configure({ testIdAttribute: "data-test" });
beforeEach(() => {
  AUTH = { user: { uid: "kiran", name: "Kiran", role: "tech_admin" } };
  for (const f of [updateLead, upsertOrderForSale, recordSale, logActivity, applySaleFreeze, findSmmSalesForPhone, setupSaleMonth, addNoSaleMonth]) f.mockClear();
});
afterEach(cleanup);

const LEAD = { id: "l1", phone: "+919876543210", displayName: "Sri Sai Silks", status: "answered", assignedTo: "anil", saleItems: [] };

async function uploadScreenshot() {
  const input = screen.getByText(/Upload payment screenshot/).closest("label")!.querySelector("input")!;
  fireEvent.change(input, { target: { files: [new File(["x"], "pay.png", { type: "image/png" })] } });
  await screen.findByText(/Payment screenshot uploaded/);
}

describe("the sale form, recording a sale for a salesperson", () => {
  it("makes it the salesperson's sale and keeps who typed it", async () => {
    const onDone = vi.fn();
    render(
      <MemoryRouter>
        <SaleForm lead={LEAD as never} updateLead={updateLead} onDone={onDone} initialCategory="social_media_management"
          lockCategory onBehalfOf={{ uid: "anil", name: "Anil", createdBy: "sadmin" }} />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("sale-on-behalf").textContent).toMatch(/Anil/);
    expect(screen.getByTestId("sale-category-locked").textContent).toMatch(/Social Media/);
    expect(screen.queryByTestId("save-and-add-another")).toBeNull();

    fireEvent.change(screen.getByTestId("sale-package"), { target: { value: "Starter Package" } });
    fireEvent.click(screen.getByTestId("smm-clips-6"));
    expect(screen.getByTestId("smm-clips-label").textContent).toMatch(/6 clips · 48 sec/);
    await uploadScreenshot();
    fireEvent.click(screen.getByTestId("save-sale"));

    await waitFor(() => expect(onDone).toHaveBeenCalled());
    // The sale and its order go to services/sales together, as the salesperson's sale.
    const call = recordSale.mock.calls[0][0] as { leadId: string; item: Record<string, any>; soldByName: string; salesAdminId: string };
    const item = call.item;
    expect(item.enteredBy).toMatchObject({ uid: "kiran", name: "Kiran" });
    expect(item.smm.clipsPerVideo).toBe(6);
    expect(item.verificationStatus).toBe("pending");
    expect(call).toMatchObject({ leadId: "l1", soldByName: "Anil", salesAdminId: "sadmin" });
    expect(upsertOrderForSale).not.toHaveBeenCalled();
    expect(applySaleFreeze.mock.calls[0][0]).toMatchObject({ user: { uid: "anil", name: "Anil" } });
    expect(logActivity.mock.calls[0][0]).toMatchObject({ actorId: "kiran", details: { onBehalfOf: "Anil" } });
    expect(onDone.mock.calls[0][0]).toMatchObject({ leadId: "l1", itemIndex: 0, saleId: "l1_1" });
  });
});

describe("the sale form, opened by Renew", () => {
  it("opens on the month's package and video length, and links the sale to it", async () => {
    AUTH = { user: { uid: "anil", name: "Anil", role: "sales_member", createdBy: "sadmin" } };
    const onDone = vi.fn();
    render(
      <MemoryRouter>
        <SaleForm lead={LEAD as never} updateLead={updateLead} onDone={onDone} renewal={{
          campaignId: "o_prev", businessName: "Sri Sai Silks", packageKey: "Starter Package",
          platforms: ["instagram", "facebook"], clipsPerVideo: 6, monthLabel: "October 2026", nextStart: "2026-11-03",
        }} />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("sale-renewal").textContent).toMatch(/October 2026/);
    expect((screen.getByTestId("sale-package") as HTMLSelectElement).value).toBe("Starter Package");
    expect(screen.getByTestId("smm-clips-6").getAttribute("aria-pressed")).toBe("true");
    await uploadScreenshot();
    fireEvent.click(screen.getByTestId("save-sale"));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    const item = (recordSale.mock.calls[0][0] as { item: Record<string, any> }).item;
    expect(item.smm.renewalOf).toBe("o_prev");
    expect(item.enteredBy).toBeUndefined();
  });
});

describe("Add SMM sale", () => {
  const record = (over: Record<string, unknown> = {}) => ({
    leadId: "l1", itemIndex: 0, sellerUid: "anil", sellerName: "Anil", soldDay: "2026-09-20", orderId: "o1",
    order: null, campaign: null, state: "removed", businessName: "Sri Sai Silks",
    item: {
      category: "social_media_management", packageKey: "Starter Package", amount: 10000, verificationStatus: "verified",
      smm: { platforms: ["instagram"], commitments: { poster: 4, ai_ad: 4, real_video: 0 }, addOns: { realVideos: 0 }, grossAmount: 10000, priceMode: "final", clipsPerVideo: 6 },
    },
    ...over,
  });

  function open() {
    const onCreated = vi.fn();
    render(<MemoryRouter><SmmAddSaleDialog user={{ uid: "kiran", name: "Kiran", role: "tech_admin" } as never} onClose={vi.fn()} onCreated={onCreated} /></MemoryRouter>);
    fireEvent.change(screen.getByTestId("smm-add-sale-phone"), { target: { value: "98765 43210" } });
    fireEvent.click(screen.getByTestId("smm-add-sale-find"));
    return onCreated;
  }

  it("sets an old sale up on its sold date — no new sale offered", async () => {
    findSmmSalesForPhone.mockResolvedValue([record()]);
    setupSaleMonth.mockResolvedValue({ campaignId: "o1", history: false, assign: { created: [{ uid: "arjun", name: "Arjun", id: "w1", accessCode: "1234" }], updated: [], withdrawn: [], keptStarted: [], skippedInactive: [] } });
    const onCreated = open();

    const card = await screen.findByTestId("smm-add-sale-record");
    expect(card.textContent).toMatch(/Sold by Anil/);
    expect(card.textContent).toMatch(/Order removed/);
    expect(screen.queryByTestId("smm-add-sale-new")).toBeNull();
    expect(screen.getByTestId("smm-add-sale-renew-note")).toBeTruthy();

    fireEvent.click(within(card).getByTestId("smm-add-sale-setup"));
    // The name comes from the sale and can be changed here.
    expect((screen.getByTestId("smm-setup-name") as HTMLInputElement).value).toBe("Sri Sai Silks");
    fireEvent.change(screen.getByTestId("smm-setup-name"), { target: { value: "Sri Sai Silks Official" } });
    // The counts start from the sale, and can be changed here.
    expect((screen.getByTestId("smm-setup-count-ai_ad") as HTMLInputElement).value).toBe("4");
    expect((screen.getByTestId("smm-setup-count-poster") as HTMLInputElement).value).toBe("4");
    expect(screen.getByTestId("smm-setup-sold").textContent).toMatch(/Sold as 4 videos · 4 posters/);
    fireEvent.click(screen.getByTestId("smm-setup-more-ai_ad"));
    fireEvent.click(screen.getByTestId("smm-setup-more-ai_ad"));
    expect(screen.getByTestId("smm-setup-sold").textContent).toMatch(/will owe what you set here/);
    expect((screen.getByTestId("smm-setup-start") as HTMLInputElement).value).toBe("2026-09-20");
    expect((screen.getByTestId("smm-setup-end") as HTMLInputElement).value).toBe("2026-10-20"); // same date next month
    // The accounts start from the sale and can be changed here (2026-10-05) — a page box per account.
    expect(screen.getByTestId("smm-setup-platform-instagram").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("smm-setup-platform-youtube").getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByTestId("smm-setup-link-youtube")).toBeNull();
    fireEvent.click(screen.getByTestId("smm-setup-platform-youtube"));
    expect(screen.getByTestId("smm-setup-link-youtube")).toBeTruthy();
    fireEvent.change(await screen.findByTestId("smm-setup-all"), { target: { value: "arjun" } });
    // Wait for the members list to load before choosing.
    await waitFor(() => expect((screen.getByTestId("smm-setup-seat-creator") as HTMLSelectElement).options.length).toBeGreaterThan(1));
    fireEvent.change(screen.getByTestId("smm-setup-all"), { target: { value: "arjun" } });
    fireEvent.click(screen.getByTestId("smm-add-sale-save"));

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith("o1"));
    const args = setupSaleMonth.mock.calls[0][0];
    expect(args).toMatchObject({ leadId: "l1", itemIndex: 0 });
    expect(args.setup).toMatchObject({
      businessName: "Sri Sai Silks Official", startDate: "2026-09-20", endDate: "2026-10-20", clipsPerVideo: 6,
      commitments: { ai_ad: 6, poster: 4, real_video: 0 }, platforms: ["instagram", "youtube"],
    });
    expect(args.setup.team.creator.uid).toBe("arjun");
    expect(args.setup.team.marketer.uid).toBe("arjun");
  });

  it("offers a new sale only for a number with no social media sale at all", async () => {
    findSmmSalesForPhone.mockResolvedValue([]);
    open();
    await screen.findByTestId("smm-add-sale-none");
    expect(screen.getByTestId("smm-add-sale-new")).toBeTruthy();
  });

  it("sends a running client's renewal to the salesperson", async () => {
    findSmmSalesForPhone.mockResolvedValue([record({ state: "live", campaign: { id: "o1", soldBy: "anil", cycle: monthCycle("2026-09-20") } })]);
    open();
    const note = await screen.findByTestId("smm-add-sale-renew-note");
    fireEvent.click(within(note).getByTestId("smm-add-sale-remind"));
    await waitFor(() => expect(remindSellerToRenew).toHaveBeenCalled());
    expect(screen.queryByTestId("smm-add-sale-new")).toBeNull();
  });

  it("adds a month that had no sale — the salesperson's, set up by hand, not a sale", async () => {
    findSmmSalesForPhone.mockResolvedValue([]);
    addNoSaleMonth.mockResolvedValue({ campaignId: "c_pre", history: false, assign: { created: [{ uid: "arjun", name: "Arjun", id: "w1", accessCode: "1234" }], updated: [], withdrawn: [], keptStarted: [], skippedInactive: [] } });
    const onCreated = open();

    fireEvent.click(await screen.findByTestId("smm-add-sale-no-sale"));
    expect(screen.getByTestId("smm-no-sale-note").textContent).toMatch(/not counted in anyone's revenue or commission/);
    // The button says what is still missing, in order.
    expect(screen.getByTestId("smm-no-sale-save").textContent).toMatch(/Choose the salesperson/);
    await waitFor(() => expect((screen.getByTestId("smm-no-sale-seller") as HTMLSelectElement).options.length).toBeGreaterThan(1));
    fireEvent.change(screen.getByTestId("smm-no-sale-seller"), { target: { value: "anil" } });
    expect(screen.getByTestId("smm-no-sale-save").textContent).toMatch(/Give the month a name/);

    // A package fills in its counts and its accounts.
    expect((screen.getByTestId("smm-setup-count-ai_ad") as HTMLInputElement).value).toBe("4");
    fireEvent.change(screen.getByTestId("smm-no-sale-package"), { target: { value: "Plus Package" } });
    expect((screen.getByTestId("smm-setup-count-ai_ad") as HTMLInputElement).value).toBe("6");
    expect((screen.getByTestId("smm-setup-count-poster") as HTMLInputElement).value).toBe("6");
    expect(screen.getByTestId("smm-no-sale-platform-youtube").getAttribute("aria-pressed")).toBe("true");
    fireEvent.change(screen.getByTestId("smm-setup-name"), { target: { value: "Lakshmi Jewellers" } });
    // Its first day is picked, never guessed (2026-10-15): the start opens EMPTY, not on today.
    expect((screen.getByTestId("smm-setup-start") as HTMLInputElement).value).toBe("");
    expect(screen.getByTestId("smm-no-sale-save").textContent).toMatch(/Pick the day the month started/);
    expect(screen.getByTestId("smm-setup-range-missing").textContent).toMatch(/Pick the day the month started/);

    // A month that has not started is new business — a sale — and is refused here.
    const day = (n: number) => isoDay(new Date(Date.now() + n * 86_400_000));
    fireEvent.change(screen.getByTestId("smm-setup-start"), { target: { value: day(3) } });
    expect(screen.getByTestId("smm-no-sale-save").textContent).toMatch(/hasn't started yet is a sale/);
    fireEvent.change(screen.getByTestId("smm-setup-start"), { target: { value: day(-10) } });
    await waitFor(() => expect((screen.getByTestId("smm-setup-seat-creator") as HTMLSelectElement).options.length).toBeGreaterThan(1));
    fireEvent.change(screen.getByTestId("smm-setup-all"), { target: { value: "arjun" } });
    fireEvent.click(screen.getByTestId("smm-no-sale-save"));

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith("c_pre"));
    const args = addNoSaleMonth.mock.calls[0][0];
    expect(args).toMatchObject({
      phone: "+919876543210", seller: { uid: "anil", name: "Anil" }, packageKey: "Plus Package",
      platforms: ["instagram", "facebook", "youtube"], actor: { uid: "kiran" },
    });
    expect(args.setup).toMatchObject({ businessName: "Lakshmi Jewellers", startDate: day(-10), commitments: { ai_ad: 6, poster: 6, real_video: 0 } });
    expect(args.setup.team.creator.uid).toBe("arjun");
    expect(setupSaleMonth).not.toHaveBeenCalled();
  });

  it("offers the view-only Social Media Team Lead nothing to add — and says who records a new sale (2026-10-12)", async () => {
    // 2026-10-05 the lead was given "Add a month that had no sale" (the owner's screenshot: a fresh number and
    // nothing to press); 2026-10-12 the owner made her view-only and took it back. If she reaches this dialog
    // at all (the board no longer offers it to her), she is told who records a sale and offered nothing to add.
    findSmmSalesForPhone.mockResolvedValue([]);
    render(<MemoryRouter><SmmAddSaleDialog user={{ uid: "ravi", name: "Ravi", role: "tech_member", smmLeader: true } as never} onClose={vi.fn()} onCreated={vi.fn()} /></MemoryRouter>);
    fireEvent.change(screen.getByTestId("smm-add-sale-phone"), { target: { value: "98765 43210" } });
    fireEvent.click(screen.getByTestId("smm-add-sale-find"));
    await screen.findByTestId("smm-add-sale-none");
    expect(screen.queryByTestId("smm-add-sale-no-sale")).toBeNull();
    expect(screen.queryByTestId("smm-add-sale-new")).toBeNull();
    expect(screen.getByTestId("smm-add-sale-new-who").textContent).toMatch(/tech admin, the tech team leader or the main\s+admin/);
  });

  it("asks who DID a past month's work — saved by name, no job cards — and passes them on", async () => {
    findSmmSalesForPhone.mockResolvedValue([]);
    addNoSaleMonth.mockResolvedValue({ campaignId: "c_old", history: true, assign: null });
    const onCreated = open();
    fireEvent.click(await screen.findByTestId("smm-add-sale-no-sale"));
    await waitFor(() => expect((screen.getByTestId("smm-no-sale-seller") as HTMLSelectElement).options.length).toBeGreaterThan(1));
    fireEvent.change(screen.getByTestId("smm-no-sale-seller"), { target: { value: "anil" } });
    fireEvent.change(screen.getByTestId("smm-setup-name"), { target: { value: "AIRAVATH" } });
    const day = (n: number) => isoDay(new Date(Date.now() + n * 86_400_000));
    fireEvent.change(screen.getByTestId("smm-setup-start"), { target: { value: day(-45) } });

    expect(screen.getByTestId("smm-setup-history").textContent).toMatch(/Nobody gets a job card/);
    expect(screen.getByTestId("smm-setup-team").textContent).toMatch(/Who did the work/);
    expect(screen.getByTestId("smm-setup-team-help").textContent).toMatch(/No job cards/);
    await waitFor(() => expect((screen.getByTestId("smm-setup-seat-creator") as HTMLSelectElement).options.length).toBeGreaterThan(1));
    fireEvent.change(screen.getByTestId("smm-setup-all"), { target: { value: "divya" } });
    fireEvent.click(screen.getByTestId("smm-no-sale-save"));

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith("c_old"));
    const args = addNoSaleMonth.mock.calls[0][0];
    expect(args.setup).toMatchObject({ businessName: "AIRAVATH", startDate: day(-45) });
    expect(args.setup.team.creator.uid).toBe("divya");
    expect(args.setup.team.publisher.uid).toBe("divya");
  });

  // The owner's AIRAVATH (2026-10-05): the number's only month had no sale, so the lookup said "No social
  // media sale has been recorded", and adding a month said "already has a month on these dates" about a
  // month nobody could find.
  const airavath = {
    id: "c_air", orderId: "", origin: "no_sale", clientPhoneId: "919876543210", businessName: "AIRAVATH", clientName: "AIRAVATH",
    packageLabel: "Starter Package", soldBy: "anil", soldByName: "Govardhan", status: "active", history: true,
    cycle: { month: "2026-08", startDate: "2026-08-25", endDate: "2026-10-04" }, renewal: { state: "none" }, items: [],
  };

  it("lists every month on the number — one with no sale too — with Open month, and offers no new sale", async () => {
    findSmmSalesForPhone.mockResolvedValue([]);
    fetchClientMonths.mockResolvedValueOnce([airavath]);
    open();
    const list = await screen.findByTestId("smm-add-sale-months");
    expect(screen.queryByTestId("smm-add-sale-none")).toBeNull();
    const row = within(list).getByTestId("smm-add-sale-month");
    expect(row.textContent).toMatch(/AIRAVATH/);
    expect(row.textContent).toMatch(/25 Aug → 4 Oct 2026/);
    expect(row.textContent).toMatch(/salesperson Govardhan/);
    expect(row.textContent).toMatch(/No sale/);
    expect(row.getAttribute("data-state")).toBe("On hold");
    expect(within(row).getByTestId("smm-add-sale-month-open").getAttribute("href")).toBe("/smm/c_air");
    expect(fetchClientMonths).toHaveBeenCalledWith("919876543210");
    // A client with a month is renewed by its salesperson — no new sale from here.
    expect(screen.queryByTestId("smm-add-sale-new")).toBeNull();
    expect(screen.getByTestId("smm-add-sale-renew-note")).toBeTruthy();
    // An earlier month can still be added — with the month already there shown beside the dates.
    fireEvent.click(screen.getByTestId("smm-add-sale-no-sale"));
    expect(within(screen.getByTestId("smm-no-sale-existing")).getByTestId("smm-add-sale-month").textContent).toMatch(/AIRAVATH/);
  });

  it("links the month a no-sale month clashes with, right under the form", async () => {
    const { SmmMonthClashError } = await import("@/services/smmSetup");
    findSmmSalesForPhone.mockResolvedValue([]);
    fetchClientMonths.mockResolvedValueOnce([airavath]);
    addNoSaleMonth.mockRejectedValueOnce(new SmmMonthClashError(
      "AIRAVATH already has a month on these dates (25 Aug → 4 Oct 2026). Open it to fill in its work, or correct its dates with Edit setup.",
      "c_air",
    ));
    const onCreated = open();
    fireEvent.click(await screen.findByTestId("smm-add-sale-no-sale"));
    await waitFor(() => expect((screen.getByTestId("smm-no-sale-seller") as HTMLSelectElement).options.length).toBeGreaterThan(1));
    fireEvent.change(screen.getByTestId("smm-no-sale-seller"), { target: { value: "anil" } });
    fireEvent.change(screen.getByTestId("smm-setup-name"), { target: { value: "AIRAVATH" } });
    const day = (n: number) => isoDay(new Date(Date.now() + n * 86_400_000));
    fireEvent.change(screen.getByTestId("smm-setup-start"), { target: { value: day(-42) } });
    fireEvent.click(screen.getByTestId("smm-no-sale-save"));

    const clash = await screen.findByTestId("smm-no-sale-clash");
    expect(clash.textContent).toMatch(/already has a month on these dates/);
    expect(within(clash).getByTestId("smm-no-sale-clash-open").getAttribute("href")).toBe("/smm/c_air");
    expect(onCreated).not.toHaveBeenCalled();
    // New dates are a new question — the old answer goes.
    fireEvent.change(screen.getByTestId("smm-setup-start"), { target: { value: day(-150) } });
    expect(screen.queryByTestId("smm-no-sale-clash")).toBeNull();
  });
});

describe("the board", () => {
  const today = isoDay(new Date());
  const base = {
    leadId: "l1", saleItemKey: "k", origin: "sale", clientPhone: "+919876543210", clientPhoneId: "919876543210",
    clientName: "Ravi", packageKey: "Starter Package", packageLabel: "Starter Package", amount: 10000,
    platforms: ["instagram"], commitments: { poster: 4, ai_ad: 4, real_video: 0 }, items: [], ads: [], budgetPayments: [],
    soldBy: "anil", soldByName: "Anil", watchers: ["anil"], status: "active", renewal: { state: "none" },
  };
  const noTeam = { creator: null, publisher: null, marketer: null, assistants: [] };
  const withTeam = { ...noTeam, creator: { uid: "arjun", name: "Arjun" } };

  beforeEach(() => {
    localStorage.clear();
    const start = new Date(); start.setDate(start.getDate() - 29);
    BOARD = [
      { ...base, id: "a", orderId: "a", businessName: "Needs Team Co", cycle: monthCycle(today), team: noTeam },
      { ...base, id: "b", orderId: "b", businessName: "Ending Soon Co", cycle: monthCycle(isoDay(start)), team: withTeam },
    ];
  });

  it("puts a month with nobody on it under Needs setup, with Set up & assign for the tech side", () => {
    render(<MemoryRouter><SocialMedia /></MemoryRouter>);
    // Ongoing opens first; the health chips under the piles count and filter its cards.
    expect(screen.getAllByTestId("smm-campaign-card")).toHaveLength(2);
    expect(screen.getByTestId("smm-health-setup").textContent).toMatch(/1$/);
    fireEvent.click(screen.getByTestId("smm-health-setup"));
    const cards = screen.getAllByTestId("smm-campaign-card");
    expect(cards).toHaveLength(1);
    expect(within(cards[0]).getByTestId("smm-card-business").textContent).toBe("Needs Team Co");
    expect(within(cards[0]).getByTestId("smm-card-setup")).toBeTruthy();
    expect(screen.getByTestId("smm-add-sale-open")).toBeTruthy();
  });

  it("gives the month's salesperson Renew on a month ending soon — and nobody else", () => {
    AUTH = { user: { uid: "anil", name: "Anil", role: "sales_member" } };
    render(<MemoryRouter><SocialMedia /></MemoryRouter>);
    fireEvent.click(screen.getByTestId("smm-health-renewals"));
    const card = screen.getAllByTestId("smm-campaign-card").find((c) => c.textContent?.includes("Ending Soon Co"))!;
    expect(within(card).getByTestId("smm-card-renew")).toBeTruthy();
    expect(screen.queryByTestId("smm-add-sale-open")).toBeNull();
    cleanup();

    AUTH = { user: { uid: "kiran", name: "Kiran", role: "tech_admin" } };
    render(<MemoryRouter><SocialMedia /></MemoryRouter>);
    fireEvent.click(screen.getByTestId("smm-health-renewals"));
    expect(screen.queryByTestId("smm-card-renew")).toBeNull();
  });

  it("shows Create next renewal only to the main admin and the tech admin — not the team leader (owner, 2026-10-13)", () => {
    const cardOf = () => screen.getAllByTestId("smm-campaign-card").find((c) => c.textContent?.includes("Ending Soon Co"))!;
    for (const role of ["tech_admin", "main_admin"]) {
      AUTH = { user: { uid: "kiran", name: "Kiran", role } };
      render(<MemoryRouter><SocialMedia /></MemoryRouter>);
      expect(within(cardOf()).getByTestId("smm-card-admin-renew").textContent, role).toMatch(/Create next renewal/);
      cleanup();
    }
    for (const user of [
      { uid: "ravi", name: "Ravi", role: "tech_team_leader" },
      { uid: "manasa", name: "Manasa", role: "tech_team_leader", smmLeader: true },
    ]) {
      AUTH = { user };
      render(<MemoryRouter><SocialMedia /></MemoryRouter>);
      expect(within(cardOf()).queryByTestId("smm-card-admin-renew"), user.uid).toBeNull();
      // The team leader still sets months up.
      expect(screen.getAllByTestId("smm-card-setup").length, user.uid).toBeGreaterThan(0);
      cleanup();
    }
    // The salesperson renews through the sale, never through the direct button.
    AUTH = { user: { uid: "anil", name: "Anil", role: "sales_member" } };
    render(<MemoryRouter><SocialMedia /></MemoryRouter>);
    expect(within(cardOf()).getByTestId("smm-card-renew")).toBeTruthy();
    expect(within(cardOf()).queryByTestId("smm-card-admin-renew")).toBeNull();
  });

  it("marks a month that had no sale on its card — and its salesperson still renews it", () => {
    AUTH = { user: { uid: "anil", name: "Anil", role: "sales_member" } };
    const start = new Date(); start.setDate(start.getDate() - 29);
    BOARD = [{
      ...base, id: "n", orderId: "", leadId: "", saleItemKey: "", origin: "no_sale", amount: 0,
      businessName: "Old Client Co", cycle: monthCycle(isoDay(start)), team: withTeam,
    }];
    render(<MemoryRouter><SocialMedia /></MemoryRouter>);
    fireEvent.click(screen.getByTestId("smm-health-renewals"));
    const card = screen.getAllByTestId("smm-campaign-card")[0];
    expect(within(card).getByTestId("smm-card-no-sale").textContent).toBe("No sale");
    expect(within(card).getByTestId("smm-card-team").textContent).toMatch(/salesperson Anil/);
    expect(within(card).getByTestId("smm-card-renew")).toBeTruthy();
  });

  it("says each month's status in words, puts the worst first, and filters by status", () => {
    const late = new Date(); late.setDate(late.getDate() - 2);
    const start = new Date(); start.setDate(start.getDate() - 10);
    const lateItem = { id: "x1", kind: "poster", title: "Diwali offer", uploadDate: isoDay(late), uploadTime: "06:00", platforms: ["instagram"],
      status: "planned", approval: { state: "not_sent", chases: [] }, extra: false, postedAt: null };
    BOARD = [
      { ...base, id: "fine", orderId: "fine", businessName: "Fine Co", cycle: monthCycle(today), team: withTeam },
      { ...base, id: "late", orderId: "late", businessName: "Late Co", cycle: monthCycle(isoDay(start)), team: withTeam, items: [lateItem] },
    ];
    render(<MemoryRouter><SocialMedia /></MemoryRouter>);
    const cards = screen.getAllByTestId("smm-campaign-card");
    expect(within(cards[0]).getByTestId("smm-card-business").textContent).toBe("Late Co");
    expect(within(cards[0]).getByTestId("smm-status").textContent).toContain("Off track");
    expect(within(cards[0]).getByTestId("smm-card-reason").textContent).toContain("1 post is late");
    expect(within(cards[1]).getByTestId("smm-status").textContent).toContain("On track");
    expect(screen.getByTestId("smm-health-off").textContent).toMatch(/1$/);
    fireEvent.click(screen.getByTestId("smm-health-off"));
    expect(screen.getAllByTestId("smm-campaign-card").map((c) => within(c).getByTestId("smm-card-business").textContent)).toEqual(["Late Co"]);
    fireEvent.click(screen.getByTestId("smm-health-ok"));
    expect(screen.getAllByTestId("smm-campaign-card").map((c) => within(c).getByTestId("smm-card-business").textContent)).toEqual(["Fine Co"]);
  });

  it("keeps a month that ended without a renewal on the board, On hold — a past month added later too (2026-10-05)", () => {
    const start = new Date(); start.setDate(start.getDate() - 45);
    const older = new Date(); older.setDate(older.getDate() - 80);
    BOARD = [
      { ...base, id: "fine", orderId: "fine", businessName: "Fine Co", cycle: monthCycle(today), team: withTeam },
      { ...base, id: "ended", orderId: "ended", businessName: "Ended Co", cycle: monthCycle(isoDay(start)), team: withTeam },
      // The owner's AIRAVATH: recorded after it ended, nothing after it — on hold, not filed away.
      { ...base, id: "air", orderId: "", origin: "no_sale", amount: 0, businessName: "AIRAVATH", history: true,
        cycle: monthCycle(isoDay(older)), team: noTeam },
    ];
    render(<MemoryRouter><SocialMedia /></MemoryRouter>);
    // Ongoing holds only the running month; the two ended ones are in Expired.
    expect(screen.getAllByTestId("smm-campaign-card")).toHaveLength(1);
    expect(screen.getByTestId("smm-count-ongoing").textContent).toBe("1");
    expect(screen.getByTestId("smm-count-expired").textContent).toBe("2");
    fireEvent.click(screen.getByTestId("smm-tab-expired"));
    const held = screen.getAllByTestId("smm-campaign-card");
    expect(held.map((c) => within(c).getByTestId("smm-card-business").textContent).sort()).toEqual(["AIRAVATH", "Ended Co"]);
    for (const card of held) {
      expect(within(card).getByTestId("smm-status").textContent).toContain("On hold");
      expect(within(card).getByTestId("smm-card-reason").textContent).toMatch(/not renewed yet/);
    }
    // Not counted as off track, nor as needing a team.
    expect(screen.queryByTestId("smm-health-off")).toBeNull();
    expect(screen.queryByTestId("smm-health-setup")).toBeNull();
    cleanup();

    // Its salesperson renews it from the card — the past month too.
    AUTH = { user: { uid: "anil", name: "Anil", role: "sales_member" } };
    render(<MemoryRouter><SocialMedia /></MemoryRouter>);
    fireEvent.click(screen.getByTestId("smm-tab-expired"));
    const air = screen.getAllByTestId("smm-campaign-card").find((c) => c.textContent?.includes("AIRAVATH"))!;
    expect(within(air).getByTestId("smm-card-renew")).toBeTruthy();
  });

  it("sorts every month into one of five piles — Ongoing opens, and each pile holds only its own (2026-12-19)", () => {
    const endedStart = new Date(); endedStart.setDate(endedStart.getDate() - 45);
    const pausedFrom = new Date(); pausedFrom.setDate(pausedFrom.getDate() - 1);
    const pausedUntil = new Date(); pausedUntil.setDate(pausedUntil.getDate() + 6);
    const lastStart = new Date(); lastStart.setDate(lastStart.getDate() - 100);
    BOARD = [
      { ...base, id: "run", orderId: "run", businessName: "Running Co", cycle: monthCycle(today), team: withTeam },
      { ...base, id: "ended", orderId: "ended", businessName: "Expired Co", cycle: monthCycle(isoDay(endedStart)), team: withTeam },
      { ...base, id: "p", orderId: "p", businessName: "Paused Co", cycle: monthCycle(today), team: withTeam,
        pause: { from: isoDay(pausedFrom), until: isoDay(pausedUntil), reasonKind: "client_asked", endBefore: monthCycle(today).endDate, at: 1, byUid: "anil", byName: "Anil" } },
      { ...base, id: "gone", orderId: "gone", businessName: "Gone Co", clientPhoneId: "g", status: "lapsed", renewal: { state: "lost", note: "too costly" },
        cycle: monthCycle(isoDay(lastStart)), team: withTeam },
      { ...base, id: "old", orderId: "old", businessName: "Old Co", clientPhoneId: "o", status: "completed", cycle: monthCycle(isoDay(lastStart)), team: withTeam },
    ];
    AUTH = { user: { uid: "anil", name: "Anil", role: "sales_member" } };
    render(<MemoryRouter><SocialMedia /></MemoryRouter>);
    const names = () => screen.queryAllByTestId("smm-campaign-card").map((c) => within(c).getByTestId("smm-card-business").textContent);
    expect(names()).toEqual(["Running Co"]);
    expect(["ongoing", "paused", "expired", "off", "old"].map((k) => screen.getByTestId(`smm-count-${k}`).textContent)).toEqual(["1", "1", "1", "1", "1"]);
    for (const [tab, who] of [["paused", "Paused Co"], ["expired", "Expired Co"], ["off", "Gone Co"], ["old", "Old Co"]]) {
      fireEvent.click(screen.getByTestId(`smm-tab-${tab}`));
      expect(names(), tab).toEqual([who]);
    }
  });

  it("lets the month's salesperson note the client's word from the card — and no member of the team (2026-12-19)", () => {
    AUTH = { user: { uid: "anil", name: "Anil", role: "sales_member" } };
    render(<MemoryRouter><SocialMedia /></MemoryRouter>);
    const card = screen.getAllByTestId("smm-campaign-card")[0];
    fireEvent.click(within(card).getByTestId("smm-card-word-open"));
    expect(screen.getByTestId("smm-word-dialog")).toBeTruthy();
    // Off needs the client's words first.
    expect((screen.getByTestId("smm-word-off") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByTestId("smm-word-text"), { target: { value: "shop is closing" } });
    expect((screen.getByTestId("smm-word-off") as HTMLButtonElement).disabled).toBe(false);
    cleanup();

    AUTH = { user: { uid: "arjun", name: "Arjun", role: "tech_member" } };
    render(<MemoryRouter><SocialMedia /></MemoryRouter>);
    expect(screen.queryAllByTestId("smm-card-word-open")).toHaveLength(0);
  });

  it("keeps the charts one switch away, as Insights", () => {
    render(<MemoryRouter><SocialMedia /></MemoryRouter>);
    expect(screen.queryByTestId("smm-dashboard")).toBeNull();
    fireEvent.click(screen.getByTestId("smm-view-insights"));
    expect(screen.getByTestId("smm-dashboard")).toBeTruthy();
    expect(screen.queryByTestId("smm-status-filters")).toBeNull();
  });

  it("opens a client's calendar from Calendar, and remembers the view", async () => {
    fetchClientMonths.mockClear();
    render(<MemoryRouter><SocialMedia /></MemoryRouter>);
    fireEvent.click(screen.getByTestId("smm-view-calendar"));
    // Both months are one client's (same number): one entry, on the month they are in now.
    expect(screen.getAllByTestId("smm-calboard-client")).toHaveLength(1);
    expect(screen.getByTestId("smm-calboard-name").textContent).toBe("Needs Team Co");
    expect(screen.getByTestId("smm-calendar")).toBeTruthy();
    expect(screen.queryByTestId("smm-status-filters")).toBeNull();
    // An overseer's board holds running months only, so the client's history is read — once.
    await waitFor(() => expect(fetchClientMonths).toHaveBeenCalledWith("919876543210"));
    expect(localStorage.getItem("dts_smm_view")).toBe("calendar");
  });

  it("reads nothing more for a salesperson, whose board already holds every month they can see", () => {
    AUTH = { user: { uid: "anil", name: "Anil", role: "sales_member" } };
    fetchClientMonths.mockClear();
    render(<MemoryRouter initialEntries={["/smm?view=calendar"]}><SocialMedia /></MemoryRouter>);
    expect(screen.getByTestId("smm-calendar")).toBeTruthy();
    expect(screen.queryByTestId("smm-calboard-finished")).toBeNull();
    expect(fetchClientMonths).not.toHaveBeenCalled();
  });
});
