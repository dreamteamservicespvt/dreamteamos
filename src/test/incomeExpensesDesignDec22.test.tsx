process.env.TZ = "Asia/Kolkata";

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { AppUser } from "@/types";

/**
 * The redesigned Income & Expenses page (2026-12-22): what a person sees and can do on it. What is written to the book and how
 * it adds up is in `incomeExpensesDec19.test.tsx`; the figures behind the screen are in `moneyScreenDec22.test.ts`.
 */

const held = vi.hoisted(() => ({ on: false, waiting: [] as (() => void)[] }));
const toast = vi.hoisted(() => vi.fn());
const attach = vi.hoisted(() => vi.fn());

// The memory Firestore, with a gate: while it is shut no listener has its first answer, as on a slow phone.
vi.mock("firebase/firestore", async () => {
  const mem = await import("./memoryFirestore");
  type Listen = typeof mem.onSnapshot;
  const onSnapshot = (...args: Parameters<Listen>) => {
    if (!held.on) return mem.onSnapshot(...args);
    let off = () => {}, gone = false;
    held.waiting.push(() => { if (!gone) off = mem.onSnapshot(...args); });
    return () => { gone = true; off(); };
  };
  return { ...mem, onSnapshot };
});
vi.mock("@/services/firebase", () => ({ db: {}, auth: {} }));
vi.mock("@/services/moneyReceipt", () => ({ attachReceipt: attach }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));

(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
const mem = await import("./memoryFirestore");
const { default: IncomeExpenses } = await import("@/pages/shared/IncomeExpenses");
const { useAuthStore } = await import("@/store/authStore");

const find = (name: string) => document.querySelector<HTMLElement>(`[data-test="${name}"]`);
const tid = (name: string) => { const el = find(name); if (!el) throw new Error(`no [data-test=${name}]`); return el; };
const button = (name: string | RegExp, within_: HTMLElement = document.body) => within(within_).getByRole("button", { name });
const rows = () => within(tid("money-list")).getAllByRole("listitem");
const hero = () => tid("hero").textContent ?? "";
const gone = (name: string) => waitFor(() => expect(find(name)).toBeNull());

const account = (id: string, over: object = {}) => mem.__seed(`money_accounts/${id}`, { name: id.toUpperCase(), kind: "bank", openingBalance: 50000, openingDate: "2026-12-01", salesLand: false, archived: false, order: 1, ...over });
const expense = (id: string, over: object = {}) => mem.__seed(`expenses/${id}`, { date: "2026-12-12", category: "Rent", description: "Office rent", amount: 10000, accountId: "dts", party: "Landlord", addedBy: "u2", ...over });
const as = (role: string) => useAuthStore.setState({ user: { uid: "acc", name: "Accounts", role, isActive: true } as unknown as AppUser, loading: false });

async function open(ready = "account-DTS") {
  render(<MemoryRouter><IncomeExpenses /></MemoryRouter>);
  // The accounts come first, and tell from which day the rest is read: the page is ready when the figures are.
  if (ready) await waitFor(() => { tid(ready); expect(tid("hero")).not.toHaveAttribute("aria-busy"); });
}
async function addExpense(amount?: string) {
  fireEvent.click(tid("add-expense"));
  await waitFor(() => tid("amount"));
  if (amount) fireEvent.change(tid("amount"), { target: { value: amount } });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-22T06:00:00.000Z")); // 11:30 in India
  held.on = false; held.waiting = [];
  vi.clearAllMocks();
  localStorage.clear();
  mem.__reset();
  mem.__seed("users/u2", { uid: "u2", name: "Asha", role: "tech_admin" });
  as("main_admin");
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("the first visit", () => {
  it("is one card that says what to do; the balances are typed on one sheet, and the page fills itself", async () => {
    await open("");
    await screen.findByText("Start with what you have");
    expect(find("hero")).toBeNull();
    expect(find("money-list")).toBeNull();

    fireEvent.click(tid("start-count"));
    await waitFor(() => tid("start-amount-0"));
    // Nothing typed is no answer; one of three is enough.
    fireEvent.click(tid("save-start"));
    expect(tid("start-error").textContent).toContain("at least one");
    fireEvent.change(tid("start-name-0"), { target: { value: "DTS" } });
    fireEvent.change(tid("start-amount-0"), { target: { value: "50,000" } });
    fireEvent.change(tid("start-amount-1"), { target: { value: "1,250.50" } });
    expect(tid("start-total").textContent).toContain("₹51,250.50");
    fireEvent.click(tid("save-start"));

    await waitFor(() => expect(tid("hero-total").textContent).toContain("₹51,250.50"));
    const saved = mem.__all("money_accounts").sort((a, b) => Number(a.order) - Number(b.order));
    expect(saved).toHaveLength(2); // the personal account was left empty: it is left out
    expect(saved[0]).toMatchObject({ name: "DTS", kind: "bank", openingBalance: 50000, openingDate: "2026-12-22", salesLand: true, archived: false });
    expect(saved[1]).toMatchObject({ name: "Cash", kind: "cash", openingBalance: 1250.5, salesLand: false });
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Counting from now", description: "₹51,250.50 in 2 accounts" }));
    await gone("save-start");
  });
  it("a sale of this morning is in the balance that is typed: it is not added again", async () => {
    mem.__seed("leads/l1", { displayName: "Ravi Stores", assignedTo: "s1", saleDone: true, lastUpdated: mem.Timestamp.fromDate(new Date("2026-12-22T04:00:00.000Z")), saleItems: [
      { saleId: "l1_1", category: "promotional", amount: 3000, verificationStatus: "verified", submittedAt: mem.Timestamp.fromDate(new Date("2026-12-22T04:00:00.000Z")) },
      { saleId: "l1_2", category: "promotional", amount: 2000, paidBy: "cash", verificationStatus: "verified", submittedAt: mem.Timestamp.fromDate(new Date("2026-12-22T04:10:00.000Z")) },
    ] });
    await open("");
    // Money that came in today is on the page already, so it is not the empty first visit: the card stands above it.
    fireEvent.click(await waitFor(() => tid("start-count")));
    await waitFor(() => tid("start-amount-0"));
    fireEvent.change(tid("start-amount-0"), { target: { value: "80000" } });
    fireEvent.change(tid("start-amount-1"), { target: { value: "2500" } });
    fireEvent.click(tid("save-start"));
    await waitFor(() => expect(tid("hero-total").textContent).toContain("₹82,500"));
    expect(tid("account-DTS bank").textContent).toContain("₹80,000");
    expect(tid("account-Cash").textContent).toContain("₹2,500");
    // The sales themselves still show, as today's income.
    expect(hero()).toContain("₹5,000");
  });
  it("later the same sheet types all of them again; what is left empty stays as it is", async () => {
    account("dts", { salesLand: true, openingDate: "2026-12-22", openingBalance: 100 }); account("cash", { kind: "cash", order: 2, openingBalance: 40, openingDate: "2026-12-10" });
    await open();
    fireEvent.click(tid("manage-accounts"));
    fireEvent.click(await waitFor(() => tid("type-all")));
    await waitFor(() => tid("start-amount-0"));
    expect(document.body.textContent).toContain("The app says ₹100");
    fireEvent.change(tid("start-amount-1"), { target: { value: "0" } }); // the cash box is empty
    fireEvent.click(tid("save-start"));
    await waitFor(() => expect(tid("hero-total").textContent).toMatch(/₹100$/));
    expect(mem.__read("money_accounts/cash")).toMatchObject({ openingBalance: 0, openingDate: "2026-12-22" });
    expect(mem.__read("money_accounts/dts")).toMatchObject({ openingBalance: 100, openingDate: "2026-12-22" });
  });
  it("a reader is not asked to do what only an admin can", async () => {
    as("tech_team_leader");
    await open("");
    await screen.findByText("No accounts yet");
    expect(find("start-count")).toBeNull();
    expect(find("add-expense")).toBeNull();
  });
});

describe("while the book loads", () => {
  it("says no figure it does not know; an expense can be started, and gets the usual account when it comes", async () => {
    account("dts", { salesLand: true }); account("cash", { kind: "cash", openingBalance: 900, order: 2 });
    held.on = true;
    await open(""); await waitFor(() => tid("hero"));
    const page = document.body.textContent!;
    expect(page).toContain("Total money");
    for (const untrue of ["₹0", "0 entries", "Money left", "No change", "Nothing here yet", "Start with what you have"]) expect(page).not.toContain(untrue);
    fireEvent.click(screen.getByRole("tab", { name: "Insights" }));
    expect(document.body.textContent).not.toContain("No money went out");

    await addExpense("250");
    expect(tid("save-money")).toBeDisabled();
    expect(document.body.textContent).not.toContain("Add your accounts first");

    held.on = false;
    act(() => held.waiting.forEach((start) => start()));
    await waitFor(() => expect(tid("save-money")).toBeEnabled());
    expect(button("DTS", screen.getByRole("group", { name: "Paid from" }))).toHaveAttribute("aria-pressed", "true");
    expect(tid("amount")).toHaveValue("250");
    fireEvent.click(button("Rent", screen.getByRole("group", { name: "Category" })));
    fireEvent.click(tid("save-money"));
    await waitFor(() => expect(mem.__all("expenses")).toHaveLength(1));
    expect(mem.__all("expenses")[0]).toMatchObject({ amount: 250, accountId: "dts" });
  });
});

describe("one entry", () => {
  beforeEach(() => { account("dts", { salesLand: true }); expense("e1"); });

  it("opens in full, and goes only after a yes", async () => {
    await open();
    fireEvent.click(within(rows()[0]).getByRole("button", { name: /Office rent/ }));
    const sheet = await screen.findByRole("dialog", { name: "Expense" });
    for (const fact of ["\u2212₹10,000", "Paid from", "DTS", "Rent", "Sat, 12 Dec 2026", "Landlord", "Asha"]) expect(sheet.textContent).toContain(fact);

    fireEvent.click(tid("detail-delete"));
    let ask = await screen.findByRole("alertdialog");
    expect(ask.textContent).toContain("“Office rent”, ₹10,000 on 12 Dec");
    fireEvent.click(button("Cancel", ask));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(mem.__all("expenses")).toHaveLength(1);

    fireEvent.click(tid("detail-delete"));
    ask = await screen.findByRole("alertdialog");
    fireEvent.click(button("Delete", ask));
    await waitFor(() => expect(mem.__all("expenses")).toHaveLength(0));
    await gone("detail-delete");
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Deleted" }));
  });
  it("Edit goes on in the same place, with everything filled in", async () => {
    await open();
    fireEvent.click(within(rows()[0]).getByRole("button", { name: /Office rent/ }));
    fireEvent.click(await waitFor(() => tid("detail-edit")));
    await waitFor(() => expect(tid("amount")).toHaveValue("10,000"));
    expect(screen.getByLabelText("Paid to")).toHaveValue("Landlord");
    fireEvent.change(tid("amount"), { target: { value: "12500" } });
    // 40,000 held now, with the 10,000 taken back and 12,500 paid.
    expect(document.body.textContent).toContain("After this, DTS holds ₹37,500");
    fireEvent.click(tid("save-money"));
    await waitFor(() => expect(mem.__read("expenses/e1")).toMatchObject({ amount: 12500, party: "Landlord" }));
  });
  it("a sale that came in by itself says so and cannot be changed here", async () => {
    const at = mem.Timestamp.fromDate(new Date("2026-12-15T12:00:00"));
    mem.__seed("leads/l1", { displayName: "Shree Stores", createdAt: at, lastUpdated: at, saleDone: true, saleItems: [{ saleId: "l1_1", category: "poster", packageKey: "p", amount: 999, verificationStatus: "verified", submittedAt: at }] });
    await open();
    fireEvent.click(await screen.findByRole("button", { name: /Shree Stores/ }));
    const sheet = await screen.findByRole("dialog", { name: "Income" });
    expect(sheet.textContent).toContain("came in by itself from an approved sale");
    expect(find("detail-edit")).toBeNull();
    expect(find("detail-delete")).toBeNull();
  });
  it("a reader sees the entry and nothing to press on it", async () => {
    as("tech_team_leader");
    await open();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    fireEvent.click(within(rows()[0]).getByRole("button", { name: /Office rent/ }));
    await screen.findByRole("dialog", { name: "Expense" });
    expect(find("detail-edit")).toBeNull();
  });
});

describe("finding things", () => {
  beforeEach(() => {
    account("dts", { salesLand: true });
    expense("e1"); expense("e2", { description: "Bus to Rajahmundry", category: "Travel", amount: 1475.5, party: "APSRTC" }); expense("e3", { description: "Second office", amount: 4000 });
  });

  it("by account: what came in and what went out, and no pair of zeros where nothing did", async () => {
    account("cash", { kind: "cash", openingBalance: 900, order: 2 });
    await open();
    fireEvent.click(screen.getByRole("tab", { name: "Insights" }));
    const block = screen.getByRole("heading", { name: "By account" }).closest("section")!;
    const lines = within(block).getAllByRole("listitem").map((li) => li.textContent);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^DTS(\+₹[\d,.]+)?−₹[\d,.]+$/);
    expect(lines[1]).toBe("CASHNo change");
  });
  it("a category in the insights shows its entries; the chip brings everything back", async () => {
    await open();
    expect(rows()).toHaveLength(3);
    fireEvent.click(screen.getByRole("tab", { name: "Insights" }));
    fireEvent.click(button(/^Rent, ₹14,000, 90%/));
    expect(rows()).toHaveLength(2);
    expect(screen.queryByText("Bus to Rajahmundry")).toBeNull();
    fireEvent.click(button(/^Only Rent/));
    expect(rows()).toHaveLength(3);
  });
  it("search finds a word, and an amount as the screen writes it", async () => {
    await open();
    fireEvent.click(button("Search"));
    const field = await screen.findByRole("searchbox");
    for (const [typed, found] of [["apsrtc", 1], ["1,475.50", 1], ["₹10,000", 1], ["10000", 1], ["office", 2]] as const) {
      fireEvent.change(field, { target: { value: typed } });
      expect(rows(), typed).toHaveLength(found);
    }
    fireEvent.change(field, { target: { value: "electricity" } });
    expect(document.body.textContent).toContain("No entry matches “electricity” in the whole book.");
    fireEvent.click(button("Cancel"));
    expect(rows()).toHaveLength(3);
  });
});

describe("the balance card", () => {
  beforeEach(() => { account("dts", { salesLand: true }); expense("e1"); expense("e2", { date: "2026-12-21", amount: 500, description: "Tea" }); });

  it("the line is read with the arrow keys, day by day, and lets go", async () => {
    await open();
    expect(tid("hero-total").textContent).toContain("₹39,500");
    const line = screen.getByRole("slider", { name: "Balance day by day" });
    expect(line).toHaveAttribute("aria-valuetext", "Today: ₹39,500");
    fireEvent.keyDown(line, { key: "ArrowLeft" }); fireEvent.keyDown(line, { key: "ArrowLeft" });
    expect(hero()).toContain("Total money · Sun, 20 Dec");
    expect(tid("hero-total").textContent).toContain("₹40,000");
    fireEvent.keyDown(line, { key: "Home" });
    expect(line).toHaveAttribute("aria-valuetext", "Start of 10 Dec: ₹50,000");
    fireEvent.keyDown(line, { key: "Escape" });
    expect(tid("hero-total").textContent).toContain("₹39,500");
  });
  it("a finished period still shows today's balance, and says so", async () => {
    await open();
    expect(hero()).toContain("\u2212₹10,500this month");
    fireEvent.click(button("Month before"));
    expect(tid("period").textContent).toBe("10 Nov – 9 Dec");
    expect(hero()).toContain("Total money · now");
    expect(tid("hero-total").textContent).toContain("₹39,500");
    expect(tid("total-expense").textContent).toBe("₹0");
    fireEvent.click(button("Month after"));
    expect(button("Month after")).toBeDisabled();
    expect(hero()).not.toContain("· now");
  });
});

describe("adding", () => {
  beforeEach(() => { account("dts", { salesLand: true }); account("cash", { kind: "cash", openingBalance: 900, openingDate: "2026-12-10", order: 2 }); });

  it("says what the account will hold, and warns when that cannot be right", async () => {
    await open();
    await addExpense("15000");
    expect(document.body.textContent).toContain("After this, DTS holds ₹35,000.");
    fireEvent.change(tid("amount"), { target: { value: "1500000" } });
    expect(document.body.textContent).toContain("DTS holds \u2212₹14,50,000. Check the amount and the account.");
    fireEvent.click(button("CASH", screen.getByRole("group", { name: "Paid from" })));
    fireEvent.change(screen.getByLabelText("Pick a date"), { target: { value: "2026-12-05" } });
    expect(document.body.textContent).toContain("The count for CASH starts on 10 Dec");
  });
  it("what was wrong stops being red when it is put right", async () => {
    await open();
    await addExpense();
    fireEvent.click(tid("save-money"));
    await waitFor(() => tid("money-error"));
    fireEvent.change(tid("amount"), { target: { value: "5" } });
    expect(find("money-error")).toBeNull();
    expect(mem.__all("expenses")).toHaveLength(0);
  });
  it("a sheet closed and opened again starts empty", async () => {
    await open();
    await addExpense("555");
    fireEvent.click(button("Close"));
    await addExpense();
    await waitFor(() => expect(document.querySelectorAll("[data-test=amount]")).toHaveLength(1));
    expect(tid("amount")).toHaveValue("");
  });
  it("the categories the team uses most come first and none is chosen for anybody; the button says what a tap will do", async () => {
    for (const n of [1, 2]) expense(`t${n}`, { category: "Travel", description: "Bus" });
    expense("r", {});
    await open();
    await addExpense();
    const chips = () => screen.getByRole("group", { name: "Category" }), does = () => tid("save-money").textContent;
    expect(within(chips()).getAllByRole("button").slice(0, 2).map((b) => b.textContent)).toEqual(["Travel", "Rent"]);
    expect(chips().querySelector("[aria-pressed=true]")).toBeNull();
    expect(does()).toBe("Add expense");
    button("Close").focus();
    fireEvent.click(tid("save-money"));
    expect(tid("amount")).toHaveFocus(); // what is missing is where one types next
    fireEvent.change(tid("amount"), { target: { value: "40" } });
    expect(does()).toBe("Choose a category");
    fireEvent.click(tid("save-money"));
    await waitFor(() => expect(tid("money-error").textContent).toBe("Choose a category."));
    expect(mem.__all("expenses")).toHaveLength(3);
    fireEvent.click(button("Travel", chips()));
    expect(does()).toBe("Add ₹40 · DTS");
    fireEvent.click(tid("mode-transfer"));
    expect(does()).toBe("Transfer ₹40");
    fireEvent.click(tid("mode-expense"));
    expect(does()).toBe("Choose a category"); // of another kind of entry: asked anew
    fireEvent.click(button("Travel", chips()));
    fireEvent.click(tid("save-money"));
    await waitFor(() => expect(mem.__all("expenses").find((e) => e.amount === 40)).toMatchObject({ category: "Travel", accountId: "dts" }));
  });

  const shot = () => new File(["x"], "upi.png", { type: "image/png" });
  const drop = (file: File) => fireEvent.change(document.querySelector(".mn-sheet input[type=file]")!, { target: { files: [file] } });
  it("a payment screenshot fills in what it says, and never what was already typed", async () => {
    attach.mockResolvedValue({ url: "https://res.cloudinary.com/x/upi.png", reading: { amount: 2499, date: "2026-12-20", direction: "received", party: "Lakshmi Stores", note: "Logo" } });
    await open();
    await addExpense();
    drop(shot());
    await screen.findByText(/Filled in the type, amount, day, name and note/);
    expect(tid("amount")).toHaveValue("2,499");
    expect(tid("mode-income")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("Received from")).toHaveValue("Lakshmi Stores");
    // What it was for, only a person knows: the usual category does not stand there to be saved unseen.
    const chips = () => screen.getByRole("group", { name: "Category" });
    expect(chips().querySelector("[aria-pressed=true]")).toBeNull();
    fireEvent.click(tid("save-money"));
    await waitFor(() => expect(tid("money-error").textContent).toBe("Choose a category."));
    fireEvent.click(button("Refund received", chips()));
    fireEvent.click(tid("save-money"));
    await waitFor(() => expect(mem.__all("other_income")).toHaveLength(1));
    expect(mem.__all("other_income")[0]).toMatchObject({ amount: 2499, date: "2026-12-20", category: "Refund received", receiptUrl: "https://res.cloudinary.com/x/upi.png" });
    await gone("amount");

    // The next one from the same shop knows it.
    await addExpense();
    drop(shot());
    await screen.findByText(/Filled in the type, amount, day, name, note and category/);
    expect(button("Refund received", chips())).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(tid("save-money"));
    await waitFor(() => expect(mem.__all("other_income")).toHaveLength(2));
    await gone("amount");

    await addExpense("70");
    drop(shot());
    await screen.findByText("Screenshot attached");
    expect(tid("amount")).toHaveValue("70");
    expect(tid("mode-expense")).toHaveAttribute("aria-pressed", "true");
    expect(chips().querySelector("[aria-pressed=true]")).toBeNull(); // paid to a shop that only ever paid us: what for, nobody has said
  });
  it("what is typed while the picture is being read stays", async () => {
    let done!: (a: unknown) => void;
    attach.mockReturnValue(new Promise((r) => { done = r; }));
    await open();
    await addExpense();
    drop(shot());
    await waitFor(() => expect(attach).toHaveBeenCalled());
    fireEvent.click(tid("mode-income"));
    fireEvent.change(screen.getByLabelText("Received from"), { target: { value: "Ravi" } });
    await act(async () => { done({ url: "https://res.cloudinary.com/x/upi.png", reading: { amount: 2499, date: "2026-12-20", party: "Lakshmi Stores", note: "Logo" } }); });
    await screen.findByText(/Filled in the amount, day and note/);
    expect(tid("mode-income")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("Received from")).toHaveValue("Ravi");
  });
  it("a file that is not a picture is refused before anything is sent", async () => {
    await open();
    await addExpense();
    drop(new File(["x"], "bill.pdf", { type: "application/pdf" }));
    expect((await waitFor(() => tid("money-error"))).textContent).toContain("Attach a picture");
    expect(attach).not.toHaveBeenCalled();
  });
});

describe("the accounts sheet", () => {
  beforeEach(() => { account("dts", { salesLand: true }); expense("e1"); });
  const editDts = async () => {
    fireEvent.click(tid("manage-accounts"));
    fireEvent.click(await screen.findByRole("button", { name: "Edit DTS" }));
    await waitFor(() => tid("opening-balance"));
  };

  it("a new balance counts from today; a new name alone does not touch the count", async () => {
    await open();
    await editDts();
    fireEvent.change(screen.getByLabelText("Account name"), { target: { value: "DTS bank" } });
    fireEvent.click(tid("save-account"));
    await waitFor(() => expect(mem.__read("money_accounts/dts")).toMatchObject({ name: "DTS bank", openingBalance: 50000, openingDate: "2026-12-01" }));

    fireEvent.click(await screen.findByRole("button", { name: "Edit DTS bank" }));
    fireEvent.change(await waitFor(() => tid("opening-balance")), { target: { value: "61000" } });
    fireEvent.click(tid("save-account"));
    await waitFor(() => expect(mem.__read("money_accounts/dts")).toMatchObject({ openingBalance: 61000, openingDate: "2026-12-22" }));
    await waitFor(() => expect(tid("hero-total").textContent).toContain("₹61,000")); // the older rent is before the count now
  });
  it("archives and brings back, without a message over the list", async () => {
    await open();
    await editDts();
    fireEvent.click(button("Archive this account"));
    fireEvent.click(await screen.findByRole("button", { name: "Restore DTS" }));
    expect(await screen.findByRole("button", { name: "Edit DTS" })).toHaveAttribute("data-fresh", "true");
    expect(mem.__read("money_accounts/dts")).toMatchObject({ archived: false });
    expect(toast).not.toHaveBeenCalled();
  });
});

describe("a wide window", () => {
  it("shows the insights beside the activity, with no tabs; an account narrows both", async () => {
    const width = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(1200);
    account("dts", { salesLand: true }); account("cash", { kind: "cash", openingBalance: 900, order: 2 });
    expense("e1"); expense("c1", { accountId: "cash", description: "Tea", category: "Food & refreshments", amount: 40 });
    await open();
    expect(screen.queryByRole("tab")).toBeNull();
    expect(rows()).toHaveLength(2);
    expect(button(/^Rent, ₹10,000, over 99%/)).toBeTruthy();
    fireEvent.click(tid("account-CASH"));
    expect(rows()).toHaveLength(1);
    expect(tid("hero-total").textContent).toContain("₹860");
    expect(screen.queryByRole("button", { name: /^Rent, / })).toBeNull();
    fireEvent.click(tid("account-CASH"));
    expect(rows()).toHaveLength(2);
    width.mockRestore();
  });
});
