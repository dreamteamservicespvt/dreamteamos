import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { Lead } from "@/types";

/** My Leads > Sales "Festival" + "Copy list", and My Leads > Not converted (owner, 2027-01-02), on the real page. */

vi.mock("@/services/firebase", () => ({ db: {} }));
vi.mock("firebase/firestore", async () => await import("./memoryFirestore"));
const AUTH = { user: { uid: "u1", name: "Jyothika", role: "sales_member" } };
vi.mock("@/store/authStore", () => ({ useAuthStore: (sel: (s: unknown) => unknown) => sel(AUTH) }));
vi.mock("@/services/duplicateLeads", () => ({ findMemberDuplicates: async () => ({}), resolveNonSaleDuplicates: async () => ({ resolvedMyLeadIds: new Set(), frozeMineCount: 0, wonCount: 0 }) }));
vi.mock("@/services/activityLog", () => ({ logActivity: vi.fn() }));
vi.mock("@/services/notifications", () => ({ sendNotification: vi.fn() }));
vi.mock("@/services/cloudinary", () => ({ uploadToCloudinary: vi.fn() }));
const toast = vi.fn();
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));
const copied: string[] = [];
vi.mock("@/lib/clipboard", () => ({ copyText: async (t: string) => { copied.push(t); return true; }, downloadText: vi.fn() }));

const { __reset, __seed, __all, __read } = await import("./memoryFirestore");
const MyLeads = (await import("@/pages/sales-member/MyLeads")).default;
const { useSalesLeadsStore } = await import("@/store/salesLeadsStore");
configure({ testIdAttribute: "data-test" });

const at = (iso: string) => ({ seconds: Math.floor(Date.parse(iso) / 1000) });
const sale = (festival: string, pkg = "15 Seconds + Poster", o = {}) => ({ category: "wishes", packageKey: pkg, amount: 450, verificationStatus: "verified", submittedAt: at("2026-12-28T10:00:00"), requirement: { festival }, ...o });
const lead = (n: number, o: object) => ({ id: `l${n}`, assignedTo: "u1", phone: `+91900000000${n}`, displayName: `Shop ${n}`, status: "answered", notes: "", saleDone: false, saleItems: [], createdAt: at("2026-12-20T10:00:00"), lastUpdated: at("2026-12-21T10:00:00"), ...o });
const LEADS = [
  lead(1, { saleDone: true, saleItems: [sale("Happy New Year")] }),
  lead(2, { saleDone: true, saleItems: [sale("New Year", "30 Seconds + Poster"), sale("Sankranthi")] }),
  lead(3, { saleDone: true, saleItems: [sale("")] }),
  lead(4, { status: "call_later", notes: "asked price", campaigns: ["Sankranti 2027"] }),
  lead(5, { status: "not_answered" }),
];
const sync = () => useSalesLeadsStore.getState().setLeads("u1", __all("leads") as unknown as Lead[]);
const open = () => { sync(); return render(<MemoryRouter><MyLeads /></MemoryRouter>); };
const press = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => { vi.setSystemTime(new Date("2027-01-02T12:00:00")); __reset(); copied.length = 0; toast.mockClear(); for (const l of LEADS) __seed(`leads/${l.id}`, l as never); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("the festival list", () => {
  it("New Year clients, without those who already bought Sankranti, copied by package", async () => {
    open();
    press(/^Sales \(4\)/);
    const festival = screen.getByTestId("sales-festival");
    expect(within(festival).getAllByRole("option").map((o) => o.textContent)).toEqual(["All festivals", "New Year (2)", "Sankranti (1)", "No festival (1)"]);
    fireEvent.change(festival, { target: { value: "new-year" } });
    fireEvent.click(screen.getByTestId("sales-copy-list"));
    await waitFor(() => expect(copied).toEqual(["499 (1)\n1. Shop 1 - +919000000001\n999 (1)\n1. Shop 2 - +919000000002"]));
    fireEvent.click(screen.getByTestId("sales-leave-out"));
    expect((screen.getByTestId("sales-bought") as HTMLSelectElement).value).toBe("sankranti");
    fireEvent.click(screen.getByTestId("sales-copy-list"));
    await waitFor(() => expect(copied[1]).toBe("499 (1)\n1. Shop 1 - +919000000001"));
    expect(screen.getByRole("button", { name: "Sales (1)" })).toBeTruthy();
  });
});

describe("not converted", () => {
  it("shows who did not buy, by campaign, and copies them", async () => {
    open();
    fireEvent.click(screen.getByTestId("tab-not-converted"));
    expect(screen.getAllByTestId("nc-row")).toHaveLength(2);
    fireEvent.change(screen.getByTestId("nc-campaign"), { target: { value: "Sankranti 2027" } });
    expect(screen.getByTestId("nc-row").textContent).toMatch(/Shop 4.*asked price.*Call later · Came 20 Dec 2026 · Last contact 21 Dec 2026/);
    fireEvent.click(screen.getByTestId("nc-copy"));
    await waitFor(() => expect(copied).toEqual(["Sankranti 2027 (1)\n1. Shop 4 - +919000000004 - asked price"]));
  });

  it("adds a pasted list, shows the sold number it skipped, and a buyer leaves by itself with its history", async () => {
    open();
    fireEvent.click(screen.getByTestId("tab-not-converted"));
    fireEvent.click(screen.getByTestId("nc-add"));
    fireEvent.change(screen.getByTestId("nc-paste"), { target: { value: "9000000001, Shop 1, asked\n9000000007, New Shop, did not lift\n9000000005,,will call later\n12345" } });
    expect(screen.getByTestId("nc-read").textContent).toMatch(/3 numbers ready.*1 line without a correct mobile number.*12345/);
    expect((screen.getByTestId("nc-save") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByTestId("nc-add-campaign"), { target: { value: "Sankranti 2027" } });
    fireEvent.click(screen.getByTestId("nc-save"));
    const result = await screen.findByTestId("nc-result");
    expect(screen.getByTestId("nc-add-box").textContent).toContain("Sankranti 2027: 1 added, 1 already in your leads and updated.");
    expect(within(result).getByTestId("nc-result-sold").textContent).toMatch(/Already bought, skipped \(1\).*90000 00001/);
    fireEvent.click(screen.getByTestId("nc-close"));
    sync();
    await waitFor(() => expect(screen.getAllByTestId("nc-row")).toHaveLength(3));
    expect(__read("leads/l1")).not.toHaveProperty("campaigns");

    const added = __all("leads").find((l) => l.phone === "+919000000007")!;
    __seed(`leads/${added.id}`, { ...added, saleDone: true, saleItems: [sale("Sankranthi")] } as never);
    sync();
    await waitFor(() => expect(screen.getAllByTestId("nc-row")).toHaveLength(2));
    expect(__read(`leads/${added.id}`)).toMatchObject({ campaigns: ["Sankranti 2027"], notes: "did not lift" });
  });

  it("the campaign of one lead can be corrected", async () => {
    open();
    fireEvent.click(screen.getByTestId("tab-not-converted"));
    fireEvent.change(screen.getByLabelText("Campaign of Shop 5"), { target: { value: "New Year 2027" } });
    await waitFor(() => expect(__read("leads/l5")).toMatchObject({ campaigns: ["New Year 2027"], lastUpdated: at("2026-12-21T10:00:00") }));
  });
});
