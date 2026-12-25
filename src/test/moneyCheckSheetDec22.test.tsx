process.env.TZ = "Asia/Kolkata";

import { Blob as NodeBlob } from "node:buffer";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { AppUser } from "@/types";
import { toMoneyAccount } from "@/utils/moneyAccounts";

/**
 * The monthly check of a balance against the bank (owner, 2026-12-22: "nelaki okasari bank statement tho balance check: miss ayina entry
 * dorukuthundhi"), as a person goes through it. What it finds is in `moneyCheckDec22.test.ts`, how a file is read in `statementFileDec22.test.ts`.
 */

const toast = vi.hoisted(() => vi.fn());
const slow = vi.hoisted(() => ({ wait: Promise.resolve() as Promise<void> }));
vi.mock("firebase/firestore", async () => import("./memoryFirestore"));
vi.mock("@/services/firebase", () => ({ db: {}, auth: {} }));
vi.mock("@/services/moneyReceipt", () => ({ attachReceipt: vi.fn() }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));
// The real reader, but for one file that asks for a password.
vi.mock("@/services/statementFile", async (orig) => {
  const real = await orig<typeof import("@/services/statementFile")>();
  return {
    ...real,
    openStatement: async (file: File, key?: string) => {
      if (file.name === "locked.pdf" && key !== "ravi1234") throw new real.StatementError(key ? "wrong-password" : "password");
      if (file.name === "slow.csv") await slow.wait;
      return real.openStatement(file);
    },
  };
});
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

const mem = await import("./memoryFirestore");
const { default: IncomeExpenses } = await import("@/pages/shared/IncomeExpenses");
const { useAuthStore } = await import("@/store/authStore");

const find = (name: string) => document.querySelector<HTMLElement>(`[data-test="${name}"]`);
const tid = (name: string) => { const el = find(name); if (!el) throw new Error(`no [data-test=${name}]`); return el; };
const see = (name: string) => waitFor(() => tid(name));
const says = (name: string) => (tid(name).textContent ?? "").replace(/\s+/g, " ");
const press = async (name: string) => fireEvent.click(await see(name));
const type = async (name: string, value: string) => fireEvent.change(await see(name), { target: { value } });
const value = (name: string) => (tid(name) as HTMLInputElement).value;
const label = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const lines = (box: string) => within(tid(box)).getAllByRole("button");
const checks = (id: string) => mem.__read(`money_accounts/${id}`)?.checks as { date: string; balance: number; app?: number; byUid?: string; byName?: string }[] | undefined;

const ts = (day: string, time = "12:00:00") => mem.Timestamp.fromDate(new Date(`${day}T${time}`));
const account = (id: string, over: object = {}) => mem.__seed(`money_accounts/${id}`, { name: id.toUpperCase(), kind: "bank", openingBalance: 50000, openingDate: "2026-12-01", salesLand: false, archived: false, order: 1, ...over });
const expense = (id: string, over: object = {}) => mem.__seed(`expenses/${id}`, { date: "2026-12-12", category: "Rent", description: "Office rent", amount: 10000, accountId: "dts", party: "Landlord", addedBy: "u2", ...over });
const lead = (id: string, over: object = {}, name = "Shree Stores") => mem.__seed(`leads/${id}`, {
  displayName: name, assignedTo: "s1", createdAt: ts("2026-12-05"), lastUpdated: ts("2026-12-21"), saleDone: true,
  saleItems: [{ saleId: `${id}_1`, category: "poster", packageKey: "p", amount: 1000, verificationStatus: "verified", submittedAt: ts("2026-12-05"), ...over }],
});
const file = (text: string, name = "statement.csv") => Object.assign(new NodeBlob([text]), { name }) as unknown as File;
const statement = (rows: string[], head = "") => file(`${head}Date,Narration,Withdrawal,Deposit,Balance\n${rows.join("\n")}\n`);
const chip = (name: string) => within(screen.getByRole("group", { name: "Category" })).getByRole("button", { name });
const give = async (f: File) => { await see("statement-file"); fireEvent.change(tid("statement-file"), { target: { files: [f] } }); };

async function open() {
  render(<MemoryRouter><IncomeExpenses /></MemoryRouter>);
  await see("check-balances");
}
/** To the question for one account, by its card. */
async function ask(name: string) {
  await open();
  await press("check-balances");
  await press(`check-${name}`);
  await see("check-amount");
}
async function compare(name: string, balance: string) {
  await ask(name);
  await type("check-amount", balance);
  await press("check-compare");
  await see("check-verdict");
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-22T06:00:00.000Z")); // 11:30 in India
  vi.clearAllMocks(); localStorage.clear(); mem.__reset();
  mem.__seed("users/u2", { uid: "u2", name: "Asha", role: "tech_admin" });
  useAuthStore.setState({ user: { uid: "acc", name: "Asha", role: "main_admin", isActive: true } as unknown as AppUser, loading: false });
  account("dts", { salesLand: true }); account("cash", { kind: "cash", openingBalance: 500, order: 2 });
  expense("rent"); // DTS 40,000
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("a balance typed from the bank", () => {
  it("that matches is kept with who and when, and leads to the next account", async () => {
    await open();
    await press("check-balances");
    expect((await screen.findByRole("dialog")).textContent).toContain("Check the balances");
    expect(says("check-DTS")).toContain("Not checked yet");
    await press("check-DTS");
    await type("check-amount", "40000");
    // The app's own figure is not given away before it is compared.
    expect(screen.getByRole("dialog").textContent).not.toContain("40,000.");
    await press("check-compare");
    await waitFor(() => expect(says("check-verdict")).toBe("It matchesThe bank and the app both say ₹40,000 now."));
    await waitFor(() => expect(checks("dts")).toEqual([expect.objectContaining({ date: "2026-12-22", balance: 40000, app: 40000, byUid: "acc", byName: "Asha" })]));

    await press("check-next");
    expect(screen.getByRole("dialog").textContent).toContain("Count the cash");
    expect(find("check-statement")).toBeNull(); // nobody prints a statement of cash
    await type("check-amount", "500");
    await press("check-compare");
    await waitFor(() => expect(says("check-verdict")).toContain("The cash and the app both say ₹500"));
    // Both are checked now: nothing is left to go on to.
    expect(find("check-next")).toBeNull();
    await press("check-done");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("that is less: the missing payment is added from here, and the check comes back settled", async () => {
    await compare("DTS", "38800");
    expect(says("check-verdict")).toBe("₹1,200 less in the bankSomething that was paid is not in the app yet.");
    expect(says("check-result")).toContain("The bank has₹38,800The app has₹40,000");
    expect(says("check-add")).toContain("Add the missing ₹1,200");
    await press("check-add");
    await see("amount");
    expect([value("amount"), tid("mode-expense").getAttribute("aria-pressed")]).toEqual(["1,200", "true"]);
    fireEvent.change(label("Paid to"), { target: { value: "ACT Fibernet" } });
    // Nobody has said yet what it was for: the usual "Rent" does not stand there to be saved unseen.
    await press("save-money");
    expect(says("money-error")).toBe("Choose a category.");
    fireEvent.click(chip("Internet & phone"));
    await press("save-money");
    await waitFor(() => expect(says("check-verdict")).toContain("It matches"));
    expect(mem.__all("expenses").find((e) => e.amount === 1200)).toMatchObject({ accountId: "dts", date: "2026-12-22", party: "ACT Fibernet", category: "Internet & phone" });
    expect(toast).not.toHaveBeenCalled(); // the check says it
    // Settled today: judged by this moment from now on, not by what is entered later today.
    await waitFor(() => expect(checks("dts")!.at(-1)).toMatchObject({ balance: 38800, app: 38800 }));
    // Both answers of the day are there; whoever reads takes the later one.
    expect(toMoneyAccount("dts", mem.__read("money_accounts/dts")!).checks).toEqual([expect.objectContaining({ balance: 38800, app: 38800 })]);
  });

  it("closed without adding, it comes back as it was; its difference stays on the account's card and in the list", async () => {
    await compare("DTS", "41000");
    await press("check-add");
    await see("amount");
    expect(tid("mode-income").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(says("check-verdict")).toContain("₹1,000 more in the bank"));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(tid("account-DTS"));
    expect(says("account-checked")).toBe("₹1,000 different on 22 DecCheck");
    await press("check-balances"); // straight to the chosen account
    await see("check-amount");
    expect(screen.getByRole("dialog").textContent).toContain("Last checked for 22 Dec by Asha: ₹1,000 different.");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(says("check-DTS")).toContain("₹1,000 different on 22 Dec"));
  });

  it("says where a difference most likely is, and each answer is one tap", async () => {
    // Typed that evening, the starting balance already held the day's rent.
    account("dts", { salesLand: true, openingBalance: 40000, openingDate: "2026-12-12" });
    await compare("DTS", "40000");
    expect(says("why-start")).toContain("Start from ₹50,000 instead");
    await press("why-start");
    await waitFor(() => expect(says("check-verdict")).toContain("It matches"));
    expect(mem.__read("money_accounts/dts")).toMatchObject({ openingBalance: 50000, openingDate: "2026-12-12", salesLand: true });
  });

  it("an entry made two times opens from the check, and once deleted the two agree", async () => {
    expense("again", { date: "2026-12-13" });
    await compare("DTS", "40000");
    expect(says("why-twice")).toContain("Entered two times?Office rent, ₹10,000 on 13 Dec");
    await press("why-twice");
    await press("detail-delete");
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(says("check-verdict")).toContain("It matches"));
    expect(toast).not.toHaveBeenCalled();
  });

  it("a sale that waits for approval is named, and nothing is to be typed for it", async () => {
    lead("l1", { verificationStatus: "pending" });
    await compare("DTS", "41000");
    expect(says("why-awaiting")).toContain("A sale waits for approvalShree Stores, ₹1,000 on 5 Dec. It comes in by itself once it is approved.");
    expect(tid("why-awaiting").tagName).toBe("DIV"); // told, not a button
  });

  it("two accounts apart by the same amount: the transfer opens filled in", async () => {
    await compare("CASH", "2500");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(await screen.findByRole("button", { name: "Back" }));
    await press("check-DTS");
    await type("check-amount", "38000");
    await press("check-compare");
    await waitFor(() => expect(says("why-transfer")).toContain("A transfer to CASH?"));
    await press("why-transfer");
    await see("amount");
    await press("save-money");
    await waitFor(() => expect(mem.__all("money_transfers")).toEqual([expect.objectContaining({ amount: 2000, fromId: "dts", toId: "cash", date: "2026-12-22" })]));
    await waitFor(() => expect(says("check-verdict")).toContain("It matches"));
  });

  it("asks for a number, and for a day the account is counted on", async () => {
    account("dts", { salesLand: true, openingDate: "2026-12-20" });
    await ask("DTS");
    await press("check-compare");
    expect(says("check-error")).toBe("Type the balance the bank shows.");
    await type("check-amount", "50000");
    expect(find("check-error")).toBeNull(); // being put right
    expect(screen.queryByRole("button", { name: "30 Nov" })).toBeNull(); // before its books
    fireEvent.change(label("Pick a date"), { target: { value: "2026-12-10" } });
    await press("check-compare");
    expect(says("check-error")).toBe("The balance of DTS was typed on 20 Dec. Choose that day or a later one.");
  });

  it("cash that is short is written off with one tap", async () => {
    await compare("CASH", "450");
    expect(says("check-verdict")).toContain("₹50 less cash");
    await press("check-add");
    await see("amount");
    expect(label("What was it for").value).toBe("Cash count difference");
    await press("save-money");
    await waitFor(() => expect(mem.__all("expenses").find((e) => e.amount === 50)).toMatchObject({ category: "Miscellaneous", accountId: "cash", description: "Cash count difference" }));
  });
});

describe("the bank's statement", () => {
  const ROWS = ["12/12/2026,UPI/DR/1/OFFICE OWNER/SBI,10000,,40000", "14/12/2026,UPI/DR/2/RAVI TEJA/HDFC,1200,,38800", "15/12/2026,ATM WDL KAKINADA,2000,,36800", "16/12/2026,NEFT CR SRI SAI TRADERS,,5000,41800"];

  it("names each missing payment; adding them one by one ends in a full match", async () => {
    await ask("DTS");
    await give(statement(ROWS));
    await see("check-missing");
    expect(says("check-verdict")).toBe("3 lines to look at1 of 4 lines of the statement are in the app, 12 – 16 Dec.".replace("12 – 16 Dec", "12 Dec – 16 Dec"));
    expect(lines("check-missing").map((b) => b.textContent)).toEqual([
      expect.stringContaining("+₹5,000"), expect.stringContaining("ATM"), expect.stringContaining("Ravi Teja"),
    ]);
    // A payment: who, when and how much are already there.
    fireEvent.click(lines("check-missing")[2]);
    await see("amount");
    expect([value("amount"), label("Paid to").value]).toEqual(["1,200", "Ravi Teja"]);
    fireEvent.click(chip("Ads spend"));
    await press("save-money");
    await waitFor(() => expect(says("check-verdict")).toContain("2 lines to look at2 of 4"));
    expect(mem.__all("expenses").find((e) => e.amount === 1200)).toMatchObject({ date: "2026-12-14", accountId: "dts", party: "Ravi Teja" });

    // Cash taken out of the bank is not spent: it is in the cash box now.
    fireEvent.click(lines("check-missing")[1]);
    await see("amount");
    await waitFor(() => expect(tid("mode-transfer").getAttribute("aria-pressed")).toBe("true"));
    await press("save-money");
    await waitFor(() => expect(mem.__all("money_transfers")).toEqual([expect.objectContaining({ amount: 2000, fromId: "dts", toId: "cash", date: "2026-12-15" })]));

    // Money in: a client's payment is a sale, and the sheet says so before it is added.
    await waitFor(() => expect(lines("check-missing")).toHaveLength(1));
    fireEvent.click(lines("check-missing")[0]);
    await see("amount");
    expect(screen.getByRole("dialog").textContent).toContain("Did a client pay this? Then do not add it here");
    fireEvent.click(chip("Commission received"));
    await press("save-money");
    await waitFor(() => expect(says("check-verdict")).toBe("Everything matchesAll 4 lines of the statement are in the app, 12 Dec – 16 Dec."));
    await waitFor(() => expect(checks("dts")?.[0]).toMatchObject({ date: "2026-12-16", balance: 41800 }));
  });

  it("a name the book knows comes with what it was the last time", async () => {
    expense("old", { date: "2026-12-03", category: "Repairs & maintenance", party: "RAVI TEJA.", amount: 300 });
    await ask("DTS");
    await give(statement(["14/12/2026,UPI/DR/2/RAVI TEJA/HDFC,1200,,38500"]));
    await see("check-missing");
    fireEvent.click(lines("check-missing")[0]);
    await see("amount");
    expect(chip("Repairs & maintenance").getAttribute("aria-pressed")).toBe("true");
  });

  it("knows the client who owes exactly that much", async () => {
    lead("l1", { amount: 9000, partialPayment: true, payments: [{ id: "a", amount: 4000, collectedAt: ts("2026-11-20") }], submittedAt: ts("2026-11-20") }, "Sri Sai Traders");
    await ask("DTS");
    await give(statement(ROWS));
    await see("check-missing");
    fireEvent.click(lines("check-missing")[0]);
    await see("amount");
    expect(screen.getByRole("dialog").textContent).toContain("Sri Sai Traders still owes exactly this.");
  });

  it("shows what the app has and the bank does not, and opens it", async () => {
    expense("typo", { date: "2026-12-14", amount: 777, description: "Courier" });
    await ask("DTS");
    await give(statement(ROWS));
    await see("check-extra");
    expect(says("check-extra")).toContain("Courier14 Dec · Rent\u2212₹777");
    fireEvent.click(lines("check-extra")[0]);
    await see("detail-edit");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await see("check-extra"); // back in the check, nothing lost
  });

  it("money the app has in another account is looked at, not added again", async () => {
    expense("wrong", { date: "2026-12-14", amount: 1200, description: "Internet", accountId: "cash" });
    await ask("DTS");
    await give(statement(ROWS));
    await see("check-missing");
    const row = lines("check-missing").find((b) => b.textContent?.includes("The app has it in CASH"));
    fireEvent.click(row!);
    expect((await see("detail-edit")).closest("[role=dialog]")?.textContent).toContain("Internet");
  });

  it("asks for the password of a locked file, says when it is wrong, and opens it", async () => {
    await ask("DTS");
    await give(Object.assign(statement(ROWS), { name: "locked.pdf" }));
    await type("statement-password", "ravi");
    await press("check-compare");
    await waitFor(() => expect(says("check-error")).toBe("That password did not open it. Try again."));
    await type("statement-password", "ravi1234");
    await press("check-compare");
    await see("check-missing");
  });

  it("asks for the password also when the file is chosen after the comparison", async () => {
    await compare("DTS", "38800");
    await give(Object.assign(statement(ROWS), { name: "locked.pdf" }));
    await type("statement-password", "ravi1234");
    await press("check-compare");
    await see("check-missing");
  });

  it("says plainly what is wrong with a file, and what to do", async () => {
    account("dts", { salesLand: true, openingDate: "2026-12-20" });
    await ask("DTS");
    await give(file("hello"));
    await waitFor(() => expect(says("check-error")).toContain("No list of payments was found in this file."));
    await give(statement(ROWS));
    await waitFor(() => expect(says("check-error")).toBe("This statement ends on 16 Dec, and the balance of DTS was typed on 20 Dec. Choose one that goes past that day."));
  });

  it("a statement without balances still finds the missing lines, and keeps no balance", async () => {
    await ask("DTS");
    await give(file("Date,Narration,Withdrawal,Deposit\n12/12/2026,OFFICE OWNER,10000,\n14/12/2026,RAVI TEJA,1200,\n"));
    await see("check-missing");
    expect(says("check-verdict")).toContain("1 line to look at");
    expect(checks("dts")).toBeUndefined();
  });
});

describe("once a month", () => {
  it("a panel asks for it when a month is over; not now is three days of quiet on this device", async () => {
    vi.setSystemTime(new Date("2027-01-02T06:00:00.000Z"));
    await open();
    expect(says("check-due")).toContain("December is overIs the bank balance the same?");
    await press("check-due-later");
    await waitFor(() => expect(find("check-due")).toBeNull());
    cleanup();
    vi.setSystemTime(new Date("2027-01-04T06:00:00.000Z"));
    await open();
    expect(find("check-due")).toBeNull();
    cleanup();
    vi.setSystemTime(new Date("2027-01-05T06:00:00.000Z"));
    await open();
    await press("check-due-start");
    await see("check-DTS");
  });
  it("goes when each account was checked, for the month's last day or any later one", async () => {
    vi.setSystemTime(new Date("2027-01-02T06:00:00.000Z"));
    account("dts", { salesLand: true, checks: [{ date: "2027-01-01", balance: 40000, at: 1 }] });
    await open();
    expect(says("check-due")).toContain("Count the cash: is it the same?");
    await press("check-due-start"); // one is left: straight to it
    await see("check-amount");
    fireEvent.click(screen.getByRole("button", { name: "31 Dec 2026" }));
    await type("check-amount", "500");
    await press("check-compare");
    await waitFor(() => expect(checks("cash")).toEqual([expect.objectContaining({ date: "2026-12-31", balance: 500 })]));
    expect(says("check-verdict")).toContain("both say ₹500 at the end of 31 Dec 2026.");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(find("check-due")).toBeNull());
  });
  it("while a statement is read there is no way to another account, where it would come up", async () => {
    let done = () => {};
    slow.wait = new Promise<void>((r) => { done = r; });
    await ask("DTS");
    expect(screen.getByRole("button", { name: "Back" })).toBeTruthy();
    await give(file("Date,Narration,Withdrawal,Deposit,Balance\n12/12/2026,LANDLORD RENT,10000.00,,40000.00\n", "slow.csv"));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Back" })).toBeNull());
    done();
    await waitFor(() => expect(says("check-verdict")).toContain("Everything matches"));
    expect(screen.getByRole("button", { name: "Back" })).toBeTruthy();
    expect(checks("cash")).toBeUndefined();
  });
  it("a statement whose last line is before the books began compares nothing, and says so", async () => {
    await ask("DTS");
    await give(file("Statement from 01/11/2026 to 31/12/2026\nDate,Narration,Withdrawal,Deposit,Balance\n20/11/2026,OLD THING,100.00,,900.00\n21/11/2026,OLD THING,100.00,,800.00\n", "old.csv"));
    await waitFor(() => expect(says("check-error")).toContain("This statement ends on 21 Nov"));
    expect(find("check-verdict")).toBeNull();
    expect(checks("dts")).toBeUndefined();
  });
  it("a reader is not asked and cannot check", async () => {
    vi.setSystemTime(new Date("2027-01-02T06:00:00.000Z"));
    useAuthStore.setState({ user: { uid: "t", name: "Lead", role: "tech_team_leader", isActive: true } as unknown as AppUser, loading: false });
    render(<MemoryRouter><IncomeExpenses /></MemoryRouter>);
    await see("account-DTS");
    fireEvent.click(tid("account-DTS"));
    expect([find("check-due"), find("check-balances"), find("account-checked")]).toEqual([null, null, null]);
  });
});
