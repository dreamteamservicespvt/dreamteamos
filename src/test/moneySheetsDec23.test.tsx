process.env.TZ = "Asia/Kolkata";

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { AppUser } from "@/types";

/**
 * The balance somebody typed, on the sheets (2026-12-23): what the add sheet and the details say about the day it was typed, typing it again,
 * two admins at once, an account that is archived, and no internet. The rules behind it are in `moneyTypedBalanceDec23.test.ts`.
 */
const stuck = vi.hoisted(() => ({ on: false }));
const toast = vi.hoisted(() => vi.fn());

vi.mock("firebase/firestore", async () => import("./memoryFirestore"));
vi.mock("@/services/firebase", () => ({ db: {}, auth: {} }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));
// Without internet a write is on this device at once, and the server's answer comes much later.
vi.mock("@/services/moneyAccounts", async (original) => {
  const real = await original<typeof import("@/services/moneyAccounts")>();
  const late = <A extends unknown[]>(write: (...args: A) => Promise<void>) => async (...args: A): Promise<void> => { await write(...args); if (stuck.on) await new Promise(() => {}); };
  return { ...real, moveAutoLine: late(real.moveAutoLine), setAccountArchived: late(real.setAccountArchived) };
});

(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
const mem = await import("./memoryFirestore");
const { default: IncomeExpenses } = await import("@/pages/shared/IncomeExpenses");
const { useAuthStore } = await import("@/store/authStore");

const TODAY = "2026-12-23";
const find = (name: string) => document.querySelector<HTMLElement>(`[data-test="${name}"]`);
const tid = (name: string) => { const el = find(name); if (!el) throw new Error(`no [data-test=${name}]`); return el; };
const button = (name: string | RegExp, within_: HTMLElement = document.body) => within(within_).getByRole("button", { name });
const card = (name: string) => tid(`account-${name}`).textContent ?? "";
const gone = (name: string) => waitFor(() => expect(find(name)).toBeNull());
const paidFrom = () => screen.getByRole("group", { name: "Paid from" });
/** The page cannot be reached by a reader's software until the sheet over it has left. */
const closed = (role: "dialog" | "alertdialog" = "dialog") => waitFor(() => expect(screen.queryByRole(role)).toBeNull());

const account = (id: string, over: object = {}) => mem.__seed(`money_accounts/${id}`, { name: id.toUpperCase(), kind: "bank", openingBalance: 50000, openingDate: TODAY, since: TODAY, inside: [], salesLand: false, archived: false, order: 1, ...over });
const expense = (id: string, over: object = {}) => mem.__seed(`expenses/${id}`, { date: TODAY, category: "Rent", description: "Office rent", amount: 10000, accountId: "dts", addedBy: "u2", ...over });
const sale = (id: string, day = TODAY) => {
  const at = mem.Timestamp.fromDate(new Date(`${day}T09:00:00`));
  mem.__seed(`leads/${id}`, { displayName: "Shree Stores", createdAt: at, lastUpdated: at, saleDone: true, saleItems: [{ saleId: `${id}_1`, category: "poster", packageKey: "p", amount: 999, verificationStatus: "verified", submittedAt: at }] });
};

async function open(ready = "account-DTS") {
  render(<MemoryRouter><IncomeExpenses /></MemoryRouter>);
  if (ready) await waitFor(() => { tid(ready); expect(tid("hero")).not.toHaveAttribute("aria-busy"); });
}
const details = async (name: RegExp) => { fireEvent.click(within(tid("money-list")).getByRole("button", { name })); return screen.findByRole("dialog"); };
async function addExpense(amount: string) {
  fireEvent.click(tid("add-expense"));
  fireEvent.change(await waitFor(() => tid("amount")), { target: { value: amount } });
  fireEvent.click(button("Rent", screen.getByRole("group", { name: "Category" })));
}
const editAccount = async (name: string) => {
  fireEvent.click(tid("manage-accounts"));
  fireEvent.click(await screen.findByRole("button", { name: `Edit ${name}` }));
  await waitFor(() => tid("opening-balance"));
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-23T06:00:00.000Z")); // 11:30 in India
  stuck.on = false;
  vi.clearAllMocks(); localStorage.clear(); mem.__reset();
  useAuthStore.setState({ user: { uid: "acc", name: "Accounts", role: "main_admin", isActive: true } as unknown as AppUser, loading: false });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe("on the day the balance was typed", () => {
  beforeEach(() => account("dts", { salesLand: true }));

  it("an expense of that morning is added without taking it off the balance twice", async () => {
    await open();
    await addExpense("1500");
    expect(tid("held").textContent).toContain("Paid before today's balance was typed?");
    expect(document.body.textContent).toContain("After this, DTS holds ₹48,500");
    fireEvent.click(button("Leave the balance"));
    expect(document.body.textContent).not.toContain("After this");
    expect(tid("held").textContent).toContain("DTS had this already when the balance was typed.");
    fireEvent.click(tid("save-money"));
    await gone("save-money");
    const id = mem.__all("expenses")[0].id as string;
    expect(mem.__read("money_accounts/dts")!.inside).toEqual([`expense#${id}`]);
    expect(tid("hero-total").textContent).toMatch(/₹50,000$/);
    expect(tid("total-expense").textContent).toContain("₹1,500");
  });

  it("nothing said, it counts; another day is not asked about", async () => {
    await open();
    await addExpense("1500");
    fireEvent.click(tid("save-money"));
    await gone("save-money");
    expect(mem.__read("money_accounts/dts")!.inside).toEqual([]);
    await waitFor(() => expect(tid("hero-total").textContent).toMatch(/₹48,500$/));
    vi.setSystemTime(new Date("2026-12-24T06:00:00.000Z"));
    cleanup(); await open();
    await addExpense("10");
    expect(find("held")).toBeNull();
  });

  it("an entry the balance held is corrected and the balance stays; it can be counted after all", async () => {
    expense("e1"); account("dts", { salesLand: true, inside: ["expense#e1"] });
    await open();
    expect(tid("hero-total").textContent).toMatch(/₹50,000$/);
    fireEvent.click(within(await details(/Office rent/)).getByRole("button", { name: "Edit" }));
    fireEvent.change(await waitFor(() => tid("amount")), { target: { value: "12000" } });
    expect(document.body.textContent).not.toContain("After this");
    fireEvent.click(button("Count it"));
    expect(document.body.textContent).toContain("After this, DTS holds ₹38,000");
    fireEvent.click(tid("save-money"));
    await gone("save-money");
    expect(mem.__read("money_accounts/dts")!.inside).toEqual([]);
    await waitFor(() => expect(tid("hero-total").textContent).toMatch(/₹38,000$/));
  });

  it("a sale that came in by itself has the same switch in its details; a reader sees none", async () => {
    sale("l1");
    await open();
    await waitFor(() => expect(tid("hero-total").textContent).toMatch(/₹50,999$/));
    await details(/Shree Stores/);
    expect(tid("inside")).not.toBeChecked();
    fireEvent.click(tid("inside"));
    await waitFor(() => expect(mem.__read("money_accounts/dts")!.inside).toEqual(["l1_1#opening"]));
    await waitFor(() => expect(tid("inside")).toBeChecked());
    expect(tid("hero-total").textContent).toMatch(/₹50,000$/);
    fireEvent.click(tid("inside"));
    await waitFor(() => expect(tid("hero-total").textContent).toMatch(/₹50,999$/));

    cleanup();
    useAuthStore.setState({ user: { uid: "t1", name: "Lead", role: "tech_team_leader", isActive: true } as unknown as AppUser, loading: false });
    await open(); await waitFor(() => expect(tid("hero-total").textContent).toMatch(/₹50,999$/));
    await details(/Shree Stores/);
    expect(find("inside")).toBeNull();
  });

  it("deleting says whether a balance changes", async () => {
    expense("e1"); expense("e2", { description: "Petrol", amount: 40 }); account("dts", { salesLand: true, inside: ["expense#e1"] });
    await open();
    fireEvent.click(within(await details(/Office rent/)).getByRole("button", { name: "Delete" }));
    expect((await screen.findByRole("alertdialog")).textContent).toContain("No balance changes: the typed one held it already.");
    fireEvent.click(button("Cancel", screen.getByRole("alertdialog")));
    await closed("alertdialog");
    fireEvent.click(button("Close"));
    await closed();
    fireEvent.click(within(await details(/Petrol/)).getByRole("button", { name: "Delete" }));
    expect((await screen.findByRole("alertdialog")).textContent).toContain("The balances change with it");
  });
});

describe("typed again", () => {
  beforeEach(() => { account("dts", { salesLand: true, openingDate: "2026-12-12", since: "2026-12-12" }); expense("e1", { date: "2026-12-15" }); });

  it("the entries stay on the page, and an older one that is added says it moves no balance", async () => {
    await open();
    await editAccount("DTS");
    expect(document.body.textContent).toContain("Held on 12 Dec");
    fireEvent.change(tid("opening-balance"), { target: { value: "42000" } });
    expect(document.body.textContent).toContain("It holds now");
    fireEvent.click(tid("save-account"));
    await waitFor(() => expect(mem.__read("money_accounts/dts")).toMatchObject({ openingBalance: 42000, openingDate: TODAY, since: "2026-12-12" }));
    fireEvent.click(button("Close"));
    await closed();
    await waitFor(() => expect(tid("hero-total").textContent).toMatch(/₹42,000$/));
    expect(within(tid("money-list")).getByRole("button", { name: /Office rent/ })).toBeTruthy();

    await addExpense("700");
    fireEvent.change(screen.getByLabelText("Pick a date"), { target: { value: "2026-12-16" } });
    expect(tid("older").textContent).toBe("The balance of DTS was typed after that day, on 23 Dec. This goes into the list, and that balance stays as it is.");
    fireEvent.change(screen.getByLabelText("Pick a date"), { target: { value: "2026-12-11" } });
    expect(document.body.textContent).toContain("The count for DTS starts on 12 Dec");
  });

  it("the same number again is an answer too; an emptied field is none", async () => {
    await open();
    expect(tid("hero-total").textContent).toMatch(/₹40,000$/);
    await editAccount("DTS");
    fireEvent.change(tid("opening-balance"), { target: { value: "" } });
    fireEvent.click(tid("save-account"));
    await screen.findByRole("button", { name: "Edit DTS" });
    expect(mem.__read("money_accounts/dts")).toMatchObject({ openingBalance: 50000, openingDate: "2026-12-12" });

    fireEvent.click(button("Edit DTS"));
    fireEvent.change(await waitFor(() => tid("opening-balance")), { target: { value: "5000" } });
    fireEvent.change(tid("opening-balance"), { target: { value: "50000" } });
    fireEvent.click(tid("save-account"));
    await waitFor(() => expect(mem.__read("money_accounts/dts")).toMatchObject({ openingBalance: 50000, openingDate: TODAY }));
    await waitFor(() => expect(tid("hero-total").textContent).toMatch(/₹50,000$/));
  });

  it("another day with no number asks for it", async () => {
    await open();
    await editAccount("DTS");
    fireEvent.change(tid("opening-balance"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Balance date"), { target: { value: "2026-12-10" } });
    fireEvent.click(tid("save-account"));
    expect((await waitFor(() => tid("account-error"))).textContent).toBe("Type what it held as 10 Dec began.");
  });
});

describe("two admins at once", () => {
  it("a form that was open does not put back what the other one has changed", async () => {
    account("dts", { salesLand: true, openingDate: "2026-12-12", since: "2026-12-12" });
    await open();
    await editAccount("DTS");
    act(() => account("dts", { salesLand: true, openingBalance: 77000, since: "2026-12-12" })); // typed again on another phone
    fireEvent.change(screen.getByLabelText("Account name"), { target: { value: "DTS Axis" } });
    fireEvent.click(tid("save-account"));
    await waitFor(() => expect(mem.__read("money_accounts/dts")).toMatchObject({ name: "DTS Axis", openingBalance: 77000, openingDate: TODAY }));
  });

  it("both start the count: the second one sees the accounts there are, and no second set is made", async () => {
    await open("");
    fireEvent.click(await waitFor(() => tid("start-count")));
    fireEvent.change(await waitFor(() => tid("start-amount-0")), { target: { value: "50000" } });
    act(() => { account("nova", { name: "Nova", openingBalance: 80000, salesLand: true }); });
    await waitFor(() => tid("overtaken"));
    expect(tid("overtaken").textContent).toContain("Somebody else has typed the balances just now");
    expect(document.body.textContent).toContain("The app says ₹80,000");
    expect(tid("start-amount-0")).toHaveValue("");
    expect(find("start-amount-1")).toBeNull();
    fireEvent.click(tid("save-start"));
    await waitFor(() => tid("start-error"));
    expect(mem.__all("money_accounts")).toHaveLength(1);
  });

  it("in the very same moment they write the same three accounts", async () => {
    await open("");
    fireEvent.click(await waitFor(() => tid("start-count")));
    fireEvent.change(await waitFor(() => tid("start-amount-0")), { target: { value: "50000" } });
    fireEvent.change(tid("start-amount-1"), { target: { value: "900" } });
    fireEvent.click(tid("save-start"));
    await waitFor(() => expect(mem.__all("money_accounts").map((a) => a.id).sort()).toEqual(["bank", "cash"]));
    await gone("save-start");
  });
});

describe("an account that is archived", () => {
  beforeEach(() => {
    account("dts", { salesLand: true, openingDate: "2026-12-12", since: "2026-12-12" }); account("old", { openingBalance: 3000, openingDate: "2026-12-12", since: "2026-12-12", archived: true, order: 2 });
    expense("e1", { accountId: "old", date: "2026-12-15", description: "Old rent", amount: 1000 }); expense("e2", { date: "2026-12-16", amount: 200, description: "Tea" });
  });

  it("its entries stay in the list and are explained in the balance card", async () => {
    await open();
    expect(within(tid("money-list")).getByRole("button", { name: /Old rent/ })).toBeTruthy();
    expect(tid("total-expense").textContent).toContain("₹1,200");
    expect(tid("hero-total").textContent).toMatch(/₹49,800$/);
    expect(tid("total-moved").closest(".mn-flow")!.textContent).toBe("Archived+₹1,000not in the total");
  });

  it("one of them is corrected without giving it another account", async () => {
    await open();
    fireEvent.click(within(await details(/Old rent/)).getByRole("button", { name: "Edit" }));
    await waitFor(() => tid("amount"));
    expect(button("OLD", paidFrom())).toHaveAttribute("aria-pressed", "true");
    fireEvent.change(tid("amount"), { target: { value: "1100" } });
    fireEvent.click(tid("save-money"));
    await waitFor(() => expect(mem.__read("expenses/e1")).toMatchObject({ amount: 1100, accountId: "old" }));
    await gone("save-money");
    await addExpense("5");
    expect(within(paidFrom()).queryByRole("button", { name: "OLD" })).toBeNull();
  });
});

describe("the edit form of an account (2026-12-26)", () => {
  beforeEach(() => { account("dts", { salesLand: true, openingDate: "2026-12-12", since: "2026-12-12" }); expense("e1", { date: "2026-12-16", amount: 200, description: "Tea" }); });

  it("the one the sales come into is not archived while another could take them, and the form says what to do", async () => {
    account("cash", { kind: "cash", openingBalance: 500, order: 2 });
    await open(); await editAccount("DTS");
    fireEvent.click(button("Archive this account"));
    expect((await waitFor(() => tid("account-error"))).textContent).toContain("Sales come into this account. Open the account they should go to");
    expect(mem.__read("money_accounts/dts")).toMatchObject({ archived: false, salesLand: true });
  });

  it("the day alone moved to today: the amount is what it holds now, not the one of that older day", async () => {
    await open(); await editAccount("DTS");
    expect(tid("opening-balance")).toHaveValue("50,000");
    const day = (value: string) => fireEvent.change(document.querySelector('input[type="date"][aria-label="Balance date"]')!, { target: { value } });
    day(TODAY);
    expect(tid("opening-balance")).toHaveValue("49,800");
    day("2026-12-10");
    expect(tid("opening-balance")).toHaveValue("50,000");
    day(TODAY);
    fireEvent.click(tid("save-account"));
    await gone("save-account");
    expect(mem.__read("money_accounts/dts")).toMatchObject({ openingBalance: 49800, openingDate: TODAY, since: "2026-12-12" });
  });

  it("a cash sale of last month that still waits is known when the box is counted for the first time", async () => {
    sale("w1", "2026-11-28");
    const lead = mem.__read("leads/w1")! as { saleItems: object[] };
    mem.__seed("leads/w1", { ...lead, saleItems: [{ ...lead.saleItems[0], verificationStatus: "pending", paidBy: "cash" }] });
    account("cash", { kind: "cash", openingBalance: 0, order: 2 });
    await open(); await editAccount("CASH");
    fireEvent.change(tid("opening-balance"), { target: { value: "700" } });
    fireEvent.click(tid("save-account"));
    await gone("save-account");
    expect(mem.__read("money_accounts/cash")).toMatchObject({ openingBalance: 700, outside: ["w1_1#opening"] });
  });
});

describe("without internet", () => {
  beforeEach(() => { account("dts", { salesLand: true, openingDate: "2026-12-12", since: "2026-12-12" }); account("cash", { kind: "cash", openingBalance: 500, openingDate: "2026-12-12", since: "2026-12-12", order: 2 }); sale("l1", "2026-12-20"); });

  it("a line put into another account, and an account archived, do not hold the sheet", async () => {
    await open(); await waitFor(() => expect(card("DTS")).toContain("₹50,999"));
    stuck.on = true;
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    await details(/Shree Stores/);
    fireEvent.click(tid("move-line"));
    fireEvent.click(await waitFor(() => tid("move-to-cash")));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Now in CASH" })));
    await waitFor(() => expect(tid("move-line").textContent).toContain("CASH"));
    fireEvent.click(button("Close"));
    await closed();

    await editAccount("CASH");
    fireEvent.click(button("Archive this account"));
    await screen.findByRole("button", { name: "Restore CASH" });
  });
});

describe("the account that stands ready", () => {
  it("is the card that is open, for income as well", async () => {
    account("dts", { salesLand: true }); account("cash", { kind: "cash", openingBalance: 500, order: 2 });
    await open();
    fireEvent.click(tid("account-CASH"));
    fireEvent.click(tid("add-income"));
    await waitFor(() => tid("amount"));
    expect(button("CASH", screen.getByRole("group", { name: "Received in" }))).toHaveAttribute("aria-pressed", "true");
  });
});
