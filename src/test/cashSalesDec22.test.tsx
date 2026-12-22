process.env.TZ = "Asia/Kolkata";

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { AppUser, CommissionSettlement, Lead, SaleDetail } from "@/types";

/**
 * Cash sales go to the Cash account (owner, 2026-12-22: "Cash lo vachina sale Cash account ki vellali"), incentives leave by
 * themselves, and an admin can put one automatic line into the account its money really went through.
 */

const toast = vi.hoisted(() => vi.fn());
vi.mock("firebase/firestore", async () => import("./memoryFirestore"));
vi.mock("@/services/firebase", () => ({ db: {}, auth: {} }));
vi.mock("@/services/moneyReceipt", () => ({ attachReceipt: vi.fn() }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

const mem = await import("./memoryFirestore");
const { accountFigures, buildLedger, incentiveLines, saleLines, toMoneyAccount } = await import("@/utils/moneyAccounts");
const { cashNote, newPayment, openingPaidBy, paymentEvents, withPayment } = await import("@/utils/salePayments");
const { describeSaleChanges, mergeSaleEdit } = await import("@/utils/saleEdit");
const { lineTitle, lineWhat } = await import("@/components/money/lineWords");
const { default: IncomeExpenses } = await import("@/pages/shared/IncomeExpenses");
const { useAuthStore } = await import("@/store/authStore");

const ts = (day: string) => mem.Timestamp.fromDate(new Date(`${day}T12:00:00`));
const acc = (id: string, over: object = {}) => toMoneyAccount(id, { name: id, kind: "bank", openingBalance: 1000, openingDate: "2026-12-01", order: 1, ...over });
const sale = (over: object = {}) => ({ saleId: "l1_1", category: "poster", packageKey: "p", amount: 1000, verificationStatus: "verified", submittedAt: ts("2026-12-05"), ...over }) as unknown as SaleDetail;
const lead = (item: SaleDetail, id = "l1") => ({ id, displayName: "Shree Stores", assignedTo: "s1", createdAt: ts("2026-12-05"), lastUpdated: ts("2026-12-12"), saleDone: true, saleItems: [item] }) as unknown as Lead;

const dts = acc("dts", { salesLand: true }), cash = acc("cash", { kind: "cash", order: 2 }), me = acc("me", { kind: "personal", order: 3 });
const where = (lines: { key: string; accountId: string | null; amount: number }[]) => lines.map((l) => [l.accountId, l.amount]);

describe("which account a sale's money lands in", () => {
  it("cash in the Cash account, everything else in the sales account, each payment on its own", () => {
    expect(where(saleLines([lead(sale())], [dts, cash]))).toEqual([["dts", 1000]]);
    expect(where(saleLines([lead(sale({ paidBy: "cash" }))], [dts, cash]))).toEqual([["cash", 1000]]);
    const part = sale({ paidBy: "cash", partialPayment: true, payments: [
      { id: "a", amount: 400, collectedAt: ts("2026-12-05") }, { id: "b", amount: 350, collectedAt: ts("2026-12-08"), paidBy: "bank" }, { id: "c", amount: 250, collectedAt: ts("2026-12-09"), paidBy: "cash" },
    ] });
    // The first payment says nothing of its own: it is the money taken at the sale, so the sale's answer covers it.
    expect(where(saleLines([lead(part)], [dts, cash]))).toEqual([["cash", 400], ["dts", 350], ["cash", 250]]);
  });
  it("without a live Cash account the money is still counted, in the sales account; without a sales account none is", () => {
    const paid = [lead(sale({ paidBy: "cash" }))];
    expect(where(saleLines(paid, [dts]))).toEqual([["dts", 1000]]);
    expect(where(saleLines(paid, [dts, { ...cash, archived: true }]))).toEqual([["dts", 1000]]);
    expect(saleLines(paid, [cash])).toEqual([]);
  });
  it("two payments written with one id (a double tap) stay two lines", () => {
    const twice = sale({ partialPayment: true, payments: [{ id: "x", amount: 300, collectedAt: ts("2026-12-05") }, { id: "x", amount: 200, collectedAt: ts("2026-12-05") }] });
    const lines = saleLines([lead(twice)], [dts]);
    expect(lines.map((l) => l.amount)).toEqual([300, 200]);
    expect(new Set(lines.map((l) => l.key)).size).toBe(2);
  });
  it("a line put into another account by hand stays there, and goes back when the key is taken away", () => {
    const line = saleLines([lead(sale())], [dts, cash])[0];
    const book = (over: object) => buildLedger({ entries: [], transfers: [], leads: [lead(sale())], payroll: [], accounts: [dts, cash, { ...me, ...over }] });
    expect(book({})[0]).toMatchObject({ accountId: "dts" });
    expect(book({})[0].homeAccountId).toBeUndefined();
    expect(book({ holds: [line.key] })[0]).toMatchObject({ accountId: "me", homeAccountId: "dts", amount: 1000 });
    const figures = accountFigures([dts, me], book({ holds: [line.key] }));
    expect([figures.get("dts")!.balance, figures.get("me")!.balance]).toEqual([1000, 2000]);
  });
});

describe("incentives Settlements paid", () => {
  const paid = (over: object) => ({ id: "s1", memberId: "u9", memberName: "Asha", adminId: "u2", amount: 2500, paidAt: ts("2026-12-12"), periods: ["2026-11"], ...over }) as unknown as CommissionSettlement;
  const name = () => "";
  it("leave the sales account on the day they were paid, saying whose and for when", () => {
    const [l] = incentiveLines([paid({})], [dts, cash]);
    expect(l).toMatchObject({ kind: "expense", accountId: "dts", date: "2026-12-12", amount: 2500, category: "Incentives", auto: true, byUid: "u2" });
    expect([lineTitle(l, name), lineWhat(l, name)]).toEqual(["Asha", "Incentive, Nov 2026"]);
    expect(lineWhat(incentiveLines([paid({ periods: ["2026-11", "2026-10"] })], [dts])[0], name)).toBe("Incentive, Oct – Nov 2026");
    expect(lineWhat(incentiveLines([paid({ periods: ["2027-01", "2026-12"] })], [dts])[0], name)).toBe("Incentive, Dec 2026 – Jan 2027");
    // An old settlement names no periods.
    expect([lineTitle, lineWhat].map((say) => say(incentiveLines([paid({ periods: undefined })], [dts])[0], name))).toEqual(["Asha", "Incentive"]);
    expect(incentiveLines([paid({ amount: 0 }), paid({ paidAt: null })], [dts])).toEqual([]);
  });
});

describe("cash on the sale itself", () => {
  it("is said beside the sale only when there is some", () => {
    expect(cashNote(sale())).toBe("");
    expect(cashNote(sale({ paidBy: "cash" }))).toBe("Paid in cash");
    const part = sale({ partialPayment: true, payments: [{ id: "a", amount: 600, collectedAt: ts("2026-12-05") }, { id: "b", amount: 400, collectedAt: ts("2026-12-08"), paidBy: "cash" }] });
    expect(cashNote(part)).toBe("₹400 paid in cash");
    // An advance of nothing yet is not a payment by anybody.
    expect(cashNote(sale({ paidBy: "cash", partialPayment: true, payments: [{ id: "a", amount: 0, collectedAt: ts("2026-12-05"), paidBy: "cash" }] }))).toBe("");
  });
  it("survives a balance collected later: the money taken at the sale keeps its own answer", () => {
    const item = sale({ paidBy: "cash" });
    const payments = withPayment(item, newPayment({ amount: 200, collectedAt: ts("2026-12-09"), paidBy: "bank" }), lead(item));
    expect(paymentEvents({ ...item, partialPayment: true, payments } as SaleDetail).map((p) => p.paidBy)).toEqual(["cash", "bank"]);
  });
  it("corrected on an edit is a change that is saved and told; untouched it is not", () => {
    const before = sale({ paymentScreenshotUrl: "x" }), after = { ...before, paidBy: "cash" } as SaleDetail;
    expect(describeSaleChanges(before, { ...before, paidBy: "bank" } as SaleDetail)).toEqual([]);
    expect(describeSaleChanges(before, after)).toEqual(["Paid by: UPI / bank → Cash"]);
    expect(openingPaidBy(mergeSaleEdit(before, before, after))).toBe("cash");
  });
});

// ── The page ─────────────────────────────────────────────────────────────────────────────────────────────────────────

const asData = (doc: object) => ({ ...doc }) as Record<string, unknown>;
const find = (name: string) => document.querySelector<HTMLElement>(`[data-test="${name}"]`);
const tid = (name: string) => { const el = find(name); if (!el) throw new Error(`no [data-test=${name}]`); return el; };
const card = (name: string) => tid(`account-${name}`).textContent ?? "";

describe("putting one automatic line where its money really went", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-22T06:00:00.000Z"));
    vi.clearAllMocks(); localStorage.clear(); mem.__reset();
    const put = (id: string, over: object) => mem.__seed(`money_accounts/${id}`, { name: id.toUpperCase(), kind: "bank", openingBalance: 10000, openingDate: "2026-12-01", salesLand: false, archived: false, order: 1, ...over });
    put("dts", { salesLand: true }); put("cash", { kind: "cash", openingBalance: 500, order: 2 }); put("srinu", { kind: "personal", openingBalance: 0, openingDate: "2026-12-15", order: 3 });
    mem.__seed("users/s1", { uid: "s1", name: "Jyothika", role: "sales_member" });
    mem.__seed("leads/l1", asData(lead(sale({ submittedAt: ts("2026-12-11"), paymentScreenshotUrl: "https://example.test/paid.png" }))));
    mem.__seed("leads/l2", { ...lead(sale({ saleId: "l2_1", amount: 700, paidBy: "cash", submittedAt: ts("2026-12-11") }), "l2"), displayName: "Cash Client" });
    mem.__seed("payroll_lines/p1", { month: "2026-11", memberName: "Ravi", netSalary: 3000, paymentStatus: "completed", paidAt: ts("2026-12-11"), receiptUrl: "https://example.test/slip.pdf" });
    mem.__seed("commission_settlements/c1", { memberId: "s1", memberName: "Jyothika", adminId: "a1", amount: 250, paidAt: ts("2026-12-12"), periods: ["2026-11"] });
    useAuthStore.setState({ user: { uid: "a1", name: "Admin", role: "main_admin", isActive: true } as unknown as AppUser, loading: false });
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  async function open() {
    render(<MemoryRouter><IncomeExpenses /></MemoryRouter>);
    await waitFor(() => expect(card("DTS")).toContain("₹7,750")); // 10,000 + 1,000 sale − 3,000 salary − 250 incentive
  }
  const openLine = async (name: RegExp) => {
    fireEvent.click(within(tid("money-list")).getByRole("button", { name }));
    return screen.findByRole("dialog");
  };

  it("the cash sale is already in Cash; its details say how it was paid and by whom it was sold", async () => {
    await open();
    expect(card("CASH")).toContain("₹1,200");
    const sheet = await openLine(/Cash Client/);
    for (const fact of ["Client paid by", "Cash", "Sold by", "Jyothika"]) expect(sheet.textContent).toContain(fact);
  });

  it("a salary handed over in cash is moved in three taps, and Undo takes it back", async () => {
    await open();
    const sheet = await openLine(/Ravi/);
    expect(sheet.textContent).toContain("Salary, Nov 2026");
    expect(within(sheet).getByText("Open the file").closest("a")).toHaveAttribute("href", "https://example.test/slip.pdf");
    fireEvent.click(tid("move-line"));
    fireEvent.click(await waitFor(() => tid("move-to-cash")));
    await waitFor(() => expect(mem.__read("money_accounts/cash")!.holds).toEqual(["salary#p1"]));
    expect(card("DTS")).toContain("₹10,750");
    expect(card("CASH")).toContain("\u2212₹1,800");
    await waitFor(() => expect(tid("move-line").textContent).toContain("CASH"));
    expect(sheet.textContent).toContain("It is kept in CASH. By itself it would come from DTS.");

    const said = toast.mock.calls[toast.mock.calls.length - 1][0];
    expect(said.title).toBe("Now in CASH");
    said.action.props.onClick();
    await waitFor(() => expect(mem.__read("money_accounts/cash")!.holds).toEqual([]));
    expect(mem.__read("money_accounts/dts")!.holds).toBeUndefined();
    await waitFor(() => expect(card("DTS")).toContain("₹7,750"));
  });

  it("an account opened later already holds that money: it asks, and then the line leaves the list", async () => {
    await open();
    await openLine(/Shree Stores/);
    fireEvent.click(tid("move-line"));
    fireEvent.click(await waitFor(() => tid("move-to-srinu")));
    let ask = await screen.findByRole("alertdialog");
    expect(ask.textContent).toContain("The balance of SRINU was typed on 15 Dec and held this money already, so it stays as it is. The line leaves the list.");
    fireEvent.click(within(ask).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(mem.__read("money_accounts/srinu")!.holds).toBeUndefined();

    fireEvent.click(tid("move-to-srinu"));
    ask = await screen.findByRole("alertdialog");
    fireEvent.click(within(ask).getByRole("button", { name: "Put it there" }));
    await waitFor(() => expect(within(tid("money-list")).queryByRole("button", { name: /Shree Stores/ })).toBeNull());
    expect(card("DTS")).toContain("₹6,750");
    expect(card("SRINU")).toContain("₹0");
  });

  it("somebody who may only look cannot change it", async () => {
    useAuthStore.setState({ user: { uid: "t1", name: "Lead", role: "tech_team_leader", isActive: true } as unknown as AppUser, loading: false });
    await open();
    const sheet = await openLine(/Ravi/);
    expect(find("move-line")).toBeNull();
    expect(sheet.textContent).toContain("Paid from");
  });
});
