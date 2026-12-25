process.env.TZ = "Asia/Kolkata";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { AppUser } from "@/types";
import type { Said } from "@/utils/nidhiBrain";
import { calls, later, says, tea } from "./nidhiWorld";

/**
 * Nidhi inside the real page (2026-12-23): her room, her card and the page's own form work on one book, so the same money must never be in it twice, or
 * vanish between two of them. Her engine is the real one; only Google, the films, the sound and the uploads are made up. What she does by herself is in
 * `nidhiTalk` and `nidhiSaving`.
 */
const h = vi.hoisted(() => ({ answers: [] as unknown[], asked: [] as unknown[][], toast: vi.fn(), tell: vi.fn(), send: vi.fn(), attach: vi.fn() }));
vi.mock("firebase/firestore", () => import("./memoryFirestore"));
vi.mock("@/services/firebase", () => ({ db: {}, auth: { currentUser: null } }));
vi.mock("@/services/nidhi/api", async (load) => {
  const real = await load<typeof import("@/services/nidhi/api")>();
  return {
    ...real, askTalkKey: async () => { throw new real.NidhiOut("busy"); },
    askAnswer: async (_: unknown, turns: unknown[]) => { h.asked.push(structuredClone(turns)); const a = h.answers.shift(); if (!a) throw new Error("no answer was made up"); if (a instanceof Error) throw a; return a; },
  };
});
vi.mock("@/services/nidhi/sound", () => ({ dropMic: () => {}, wakeSound: () => null, Mic: class {}, Voice: class {}, canListen: () => false }));
vi.mock("@/components/money/nidhi/Face", () => ({ default: () => null, useWallAbove: () => undefined }));
vi.mock("@/services/nidhi/picture", () => ({ makePicture: async () => ({ data: new Uint8Array([1, 2, 3]), type: "image/jpeg", url: "blob:bill" }) }));
vi.mock("@/services/moneyReceipt", () => ({ attachReceipt: h.attach }));
vi.mock("@/services/cloudinary", () => ({ uploadToCloudinary: async () => { throw new Error("no upload in a test"); } }));
vi.mock("@/services/moneyNews", () => { let n = 0; return { tellMoney: h.tell, holdMoneyNews: () => `n${++n}`, sendMoneyNews: h.send, forgetMoneyNews: vi.fn(), startMoneyNews: () => () => undefined }; });
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: h.toast }), toast: h.toast }));

(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
Element.prototype.scrollTo ??= () => undefined; Element.prototype.scrollIntoView ??= () => undefined;
const mem = await import("./memoryFirestore");
const { default: IncomeExpenses } = await import("@/pages/shared/IncomeExpenses");
const { safeToAutoApply } = await import("@/services/appUpdate");
const { useAuthStore } = await import("@/store/authStore");
type Shell = NonNullable<Parameters<typeof IncomeExpenses>[0]["shell"]>;

const find = (name: string, at = 0) => document.querySelectorAll<HTMLElement>(`[data-test="${name}"]`)[at];
const tid = (name: string, at = 0) => { const el = find(name, at); if (!el) throw new Error(`no [data-test=${name}]`); return el; };
const come = (name: string) => waitFor(() => tid(name), { timeout: 4000 });
const gone = (name: string) => waitFor(() => expect(find(name)).toBeUndefined(), { timeout: 4000 });
const tap = (name: string, at = 0) => fireEvent.click(tid(name, at));
const type = (name: string, value: string) => fireEvent.change(tid(name), { target: { value } });
const word = (words: string, inside: ParentNode = document) => { const b = [...inside.querySelectorAll<HTMLElement>("button")].find((x) => x.textContent === words || x.getAttribute("aria-label") === words); if (!b) throw new Error(`no button ${words}`); fireEvent.click(b); };
const rest = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const amount = () => (tid("amount") as HTMLInputElement).value;
const picks = () => [...document.querySelectorAll('.mn-sheet [aria-pressed="true"]')].map((b) => b.getAttribute("aria-label") ?? b.textContent);
const fields = () => [...document.querySelectorAll<HTMLInputElement>(".mn-sheet .mn-field input")].map((i) => i.value);
const holds = (account: "DTS" | "Cash", sum: string) => waitFor(() => expect(tid(`account-${account}`).textContent).toContain(sum), { timeout: 4000 });
/** What the book itself has now, without what was there at the start. */
const book = () => mem.__all("expenses").filter((e) => !String(e.id).startsWith("old"));
const log = () => document.querySelector(".nd-flow")?.textContent ?? "";

const start = async (to = "/money", shell?: Shell) => {
  render(<MemoryRouter initialEntries={[to]}><IncomeExpenses shell={shell} /></MemoryRouter>);
  await waitFor(() => expect(tid("hero")).not.toHaveAttribute("aria-busy"));
};
const app = (over: Partial<Shell> = {}): Shell => ({ title: "Money", tools: null, ...over });
const write = async (words: string, ...answers: (Said | Promise<Said>)[]) => { h.answers.push(...answers); if (!find("nidhi-field")) { tap("nidhi-open"); await come("nidhi-field"); } type("nidhi-field", words); tap("nidhi-send"); };
/** Three days of the same small thing make it a usual one. */
const usual = () => ["2026-12-20", "2026-12-21", "2026-12-22"].forEach((date, i) => mem.__seed(`expenses/old${i}`, { date, category: "Food & refreshments", description: "Tea", amount: 100, accountId: "cash", addedBy: "me" }));
const entry = (type: string, amount: number, what: string, more: object = {}) => ({ type, amount, what_for: what, ...more });
const draft = (...entries: object[]) => calls("draft_entries", { entries });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-23T11:00:00+05:30"));
  vi.clearAllMocks(); localStorage.clear(); mem.__reset(); h.answers = []; h.asked = [];
  h.attach.mockResolvedValue({ url: "https://pictures/1.jpg", reading: {} });
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("nothing leaves this computer"); }));
  mem.__seed("money_accounts/dts", { name: "DTS", kind: "bank", openingBalance: 100000, openingDate: "2026-12-10", salesLand: true, archived: false, order: 1 });
  mem.__seed("money_accounts/cash", { name: "Cash", kind: "cash", openingBalance: 5000, openingDate: "2026-12-10", salesLand: false, archived: false, order: 2 });
  useAuthStore.setState({ user: { uid: "me", name: "Anil Kumar", role: "tech_admin", isActive: true } as unknown as AppUser, loading: false });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); Object.defineProperty(navigator, "onLine", { configurable: true, value: true }); });

describe("from her card into the book", () => {
  it("tea 350 cash: Save puts it once into the cash account, Undo takes it out again", async () => {
    await start(); await write("tea 350 cash", calls("draft_entries", tea));
    await come("nidhi-save"); expect(book()).toEqual([]);
    tap("nidhi-save"); tap("nidhi-save");
    await come("nidhi-saved"); await holds("Cash", "₹4,650");
    expect(book()).toMatchObject([{ amount: 350, accountId: "cash", description: "Tea", category: "Food & refreshments", date: "2026-12-23", addedBy: "me" }]);
    expect(tid("money-list").textContent).toContain("Tea"); expect(find("nidhi-drafts")).toBeUndefined();
    tap("nidhi-undo"); await holds("Cash", "₹5,000"); expect(book()).toEqual([]); expect(tid("nidhi-saved").textContent).toContain("Taken back");
  });
  it("one of three is left out: the other two are saved", async () => {
    await start(); await write("tea 40, petrol 500, auto 120", draft(entry("expense", 40, "Tea"), entry("expense", 500, "Petrol"), entry("expense", 120, "Auto")));
    await come("nidhi-draft-2"); word("Leave out Petrol", tid("nidhi-drafts")); expect(tid("nidhi-save").textContent).toBe("Save 2");
    tap("nidhi-save"); await come("nidhi-saved"); expect(book().map((e) => e.amount).sort()).toEqual([120, 40]);
  });
  it("the balance was typed today: left alone it stays, counted it moves", async () => {
    mem.__seed("money_accounts/cash", { ...mem.__read("money_accounts/cash"), openingDate: "2026-12-23" });
    await start(); await write("tea 350 cash", calls("draft_entries", tea)); await come("nidhi-held");
    word("Leave the balance", tid("nidhi-held")); tap("nidhi-save"); await come("nidhi-saved");
    expect(book()).toHaveLength(1); await holds("Cash", "₹5,000"); expect(tid("money-list").textContent).toContain("Tea");
    await write("petrol 200 cash", draft(entry("expense", 200, "Petrol", { paid_by: "cash" }))); await come("nidhi-held");
    word("Leave the balance", tid("nidhi-held")); word("Count it", tid("nidhi-held")); tap("nidhi-save");
    await waitFor(() => expect(book()).toHaveLength(2)); await holds("Cash", "₹4,800");
  });
  it("the book refuses: it is said, and the entry is still on her card", async () => {
    await start(); await write("tea 350 cash", calls("draft_entries", tea)); await come("nidhi-save");
    mem.__refuseWrites("expenses"); tap("nidhi-save");
    await waitFor(() => expect(tid("nidhi-save")).not.toBeDisabled()); await waitFor(() => expect(document.querySelectorAll(".nd-her").length).toBeGreaterThan(1));
    expect(find("nidhi-saved")).toBeUndefined(); expect(tid("nidhi-draft-0").textContent).toContain("350"); expect(h.send).not.toHaveBeenCalled(); expect(log()).not.toMatch(/save ayyindi/i);
  });
  it("closed with an entry that waits: the bar says so, and it is there again", async () => {
    await start(); await write("tea 350 cash", calls("draft_entries", tea)); await come("nidhi-save");
    tap("nidhi-close"); await gone("nidhi-room"); expect(tid("nidhi-open").textContent).toContain("Tea · ₹350Not saved yet"); expect(book()).toEqual([]);
    expect(h.toast).not.toHaveBeenCalled(); // nothing was saved, so nothing is said about it
    tap("nidhi-open"); await come("nidhi-save"); tap("nidhi-save"); await come("nidhi-saved"); expect(book()).toHaveLength(1);
  });
  it("back on the page it says what was saved in her room, the line lights up, and Undo there takes all of it out again", async () => {
    await start(); await write("tea 40, petrol 500 cash", draft(entry("expense", 40, "Tea", { paid_by: "cash" }), entry("expense", 500, "Petrol", { paid_by: "cash" })));
    await come("nidhi-save"); tap("nidhi-save"); await come("nidhi-saved"); expect(h.toast).not.toHaveBeenCalled(); expect(document.querySelector("[data-fresh]")).toBeNull();
    tap("nidhi-close"); await waitFor(() => expect(h.toast).toHaveBeenCalledTimes(1)); expect(document.querySelectorAll(".mn-days [data-fresh]")).toHaveLength(1);
    const { title, description, action } = h.toast.mock.calls[0][0]; expect([title, description]).toEqual(["2 entries added", "Out ₹540"]);
    act(() => { action.props.onClick(); }); await holds("Cash", "₹5,000"); expect(book()).toEqual([]);
    await waitFor(() => expect(h.toast.mock.calls.at(-1)![0]).toMatchObject({ title: "Taken back" }));
    // Opened and closed once more: it was told already.
    tap("nidhi-open"); await come("nidhi-room"); tap("nidhi-close"); await gone("nidhi-room"); expect(h.toast).toHaveBeenCalledTimes(2);
  });
  it("one entry is named with its account; what was taken back in her room is not told", async () => {
    await start(); await write("tea 350 cash", calls("draft_entries", tea)); await come("nidhi-save"); tap("nidhi-save"); await come("nidhi-saved");
    await write("petrol 500 cash", draft(entry("expense", 500, "Petrol", { paid_by: "cash" }))); await come("nidhi-save"); tap("nidhi-save"); await waitFor(() => expect(tid("nidhi-saved", document.querySelectorAll('[data-test="nidhi-saved"]').length - 1).textContent).toContain("Petrol")); expect(book()).toHaveLength(2);
    tap("nidhi-undo", document.querySelectorAll('[data-test="nidhi-undo"]').length - 1); await waitFor(() => expect(book()).toHaveLength(1));
    tap("nidhi-close"); await waitFor(() => expect(h.toast).toHaveBeenCalledTimes(1)); expect(h.toast.mock.calls[0][0]).toMatchObject({ title: "Tea added", description: "₹350 · Cash" });
  });
});

describe("a new version of the app", () => {
  // `useUpdates` loads it in the background when nothing is open, and what her entries were made from (the recording, the photo) is only in memory.
  it("is not taken while an entry waits to be saved, also with her room closed", async () => {
    await start("/money", app()); expect(safeToAutoApply(), "an idle page").toBe(true);
    await write("tea 350 cash", calls("draft_entries", tea)); await come("nidhi-save"); if (safeToAutoApply()) return; // the open room does hold it: not what is shown here
    tap("nidhi-close"); await gone("nidhi-room"); await come("nidhi-open");
    expect(safeToAutoApply()).toBe(false);
  });
});

describe("money lent, told to her", () => {
  const lent = () => mem.__all("money_transfers");
  const told = async (more: object = {}) => { await start(); await write("Ravi ki 2000 appu", draft(entry("gave", 2000, "", { person: "Ravi", paid_by: "cash", ...more }))); await come("nidhi-draft-0"); };
  it("saved on her card: the account goes down, nothing is an expense", async () => {
    await told(); tap("nidhi-save"); await come("nidhi-saved"); await holds("Cash", "₹3,000"); expect(tid("nidhi-saved").textContent).toContain("Given to Ravi");
    expect(lent()).toMatchObject([{ amount: 2000, fromId: "cash", toId: "with:Ravi", date: "2026-12-23" }]); expect(book()).toEqual([]);
    tap("nidhi-undo"); await holds("Cash", "₹5,000"); expect(lent()).toEqual([]);
  });
  it("opened, it is the loan's own form; put right there it is in the book once and off her card", async () => {
    await told(); tap("nidhi-draft-0"); await come("lent-save");
    expect((tid("lent-amount") as HTMLInputElement).value).toBe("2,000"); expect((tid("lent-name") as HTMLInputElement).value).toBe("Ravi");
    type("lent-amount", "2500"); tap("lent-save"); tap("lent-save"); await gone("lent-save");
    await holds("Cash", "₹2,500"); expect(lent()).toMatchObject([{ amount: 2500, fromId: "cash", toId: "with:Ravi" }]); expect(book()).toEqual([]);
    expect(find("nidhi-drafts")).toBeUndefined();
  });
  it("the form closed again: nothing saved, and it still waits on her card", async () => {
    await told(); tap("nidhi-draft-0"); await come("lent-save"); word("Close", document.querySelector(".mn-sheet")!); await gone("lent-save");
    expect(lent()).toEqual([]); expect(tid("nidhi-draft-0").textContent).toContain("2,000");
  });
});

describe("a draft in the page's own form", () => {
  const opened = async (...entries: object[]) => { await start(); await write("raayi", draft(...entries)); await come("nidhi-draft-0"); tap("nidhi-draft-0"); await come("amount"); };

  it("opens with everything she understood; put right and saved there, it is in the book once and off her card", async () => {
    await opened(entry("expense", 1350, "Lunch for shoot", { paid_by: "cash", person: "Ramesh", date: "2026-12-21", category: "Food & refreshments" }));
    expect(amount()).toBe("1,350"); expect(fields()).toEqual(expect.arrayContaining(["Lunch for shoot", "Ramesh"])); expect(picks()).toEqual(expect.arrayContaining(["Cash"])); expect(document.querySelector(".mn-sheet")!.textContent).toContain("21 Dec");
    type("amount", "1400"); tap("nidhi-save"); // from her side, under the form: not while it is open
    tap("save-money"); tap("save-money"); await gone("amount");
    expect(book()).toMatchObject([{ amount: 1400, accountId: "cash", date: "2026-12-21", party: "Ramesh", category: "Food & refreshments", description: "Lunch for shoot" }]);
    expect(find("nidhi-drafts")).toBeUndefined(); expect(tid("nidhi-saved").textContent).toContain("1,400"); await holds("Cash", "₹3,600");
    tap("nidhi-undo"); await holds("Cash", "₹5,000"); expect(book()).toEqual([]);
  });
  it("one of two: the other waits on, and is not saved with it", async () => {
    await opened(entry("expense", 40, "Tea", { paid_by: "cash" }), entry("expense", 500, "Petrol", { paid_by: "cash" }));
    type("amount", "45"); tap("save-money"); await gone("amount");
    expect(book().map((e) => e.amount)).toEqual([45]); expect(tid("nidhi-draft-0").textContent).toContain("Petrol");
    tap("nidhi-save"); await waitFor(() => expect(book().map((e) => e.amount).sort()).toEqual([45, 500]));
  });
  it("what nobody said is typed there: the amount; a transfer keeps both its ends", async () => {
    await opened({ type: "transfer", what_for: "Cash for the box", account: "DTS", to_account: "Cash" });
    expect(amount()).toBe(""); type("amount", "2000"); tap("save-money"); await gone("amount");
    expect(mem.__all("money_transfers")).toMatchObject([{ amount: 2000, fromId: "dts", toId: "cash" }]); await holds("DTS", "₹98,000"); await holds("Cash", "₹7,000");
  });
  it("closed without saving: nothing is in the book and it waits as it was", async () => {
    await opened(tea.entries[0]); type("amount", "9"); word("Close", document.querySelector(".mn-sheet")!); await gone("amount");
    expect(book()).toEqual([]); expect(tid("nidhi-draft-0").textContent).toContain("350"); tap("nidhi-save"); await come("nidhi-saved"); expect(book()).toMatchObject([{ amount: 350 }]);
  });
  it("taken away under the form: the form says so and writes nothing", async () => {
    await opened(tea.entries[0]); tap("nidhi-drop"); await gone("nidhi-drafts");
    tap("save-money"); await waitFor(() => expect(tid("money-error").textContent).toContain("not waiting any more")); expect(book()).toEqual([]);
  });
  it("refused by the server on the form: it says why, and the draft is still hers", async () => {
    await opened(tea.entries[0]); mem.__refuseWrites("expenses"); tap("save-money"); await come("money-error");
    expect(find("nidhi-saved")).toBeUndefined(); expect(tid("nidhi-draft-0").textContent).toContain("350");
  });
  it("'Leave the balance' said on her card is still said in the form", async () => {
    mem.__seed("money_accounts/cash", { ...mem.__read("money_accounts/cash"), openingDate: "2026-12-23" });
    await start(); await write("tea 350 cash", calls("draft_entries", tea)); await come("nidhi-held"); word("Leave the balance", tid("nidhi-held"));
    tap("nidhi-draft-0"); await come("held"); expect(tid("held").textContent).toContain("had this already"); tap("save-money"); await gone("amount");
    expect(book()).toHaveLength(1); await holds("Cash", "₹5,000");
  });
  it("how it was paid stays with it, until another account is chosen", async () => {
    await opened(entry("expense", 350, "Tea", { paid_by: "upi" })); tap("save-money"); await gone("amount");
    expect(book()).toMatchObject([{ accountId: "dts", paymentMode: "upi" }]);
    await write("coffee 90 upi", draft(entry("expense", 90, "Coffee", { paid_by: "upi" }))); await come("nidhi-draft-0"); tap("nidhi-draft-0"); await come("amount");
    fireEvent.click([...document.querySelectorAll<HTMLElement>(".mn-sheet .mn-pick")].find((b) => /Cash/.test(b.textContent ?? ""))!); tap("save-money"); await gone("amount");
    const coffee = book().find((e) => e.amount === 90)!; expect(coffee.accountId).toBe("cash"); expect(coffee.paymentMode ?? null).toBeNull();
  });
  // What is in the form is changed there and nowhere else; the rest of her list is put down all the same.
  it("told one more thing, and opened the first while she was still reading: the second is not lost", async () => {
    await start(); await write("tea 350 cash", calls("draft_entries", tea)); await come("nidhi-save");
    const slow = later<Said>(); await write("petrol 500 kuda", slow.job, says("Adi form lo open undi, akkade marchandi."));
    tap("nidhi-draft-0"); await come("amount");
    await act(async () => { slow.done(draft(tea.entries[0], entry("expense", 500, "Petrol", { paid_by: "cash" }))); }); await rest(50);
    expect(JSON.stringify(h.asked[2])).toContain("open in the form"); expect(amount()).toBe("350");
    tap("save-money"); await gone("amount"); await rest(100);
    expect(tid("nidhi-draft-0").textContent).toContain("Petrol"); expect(find("nidhi-draft-1")).toBeUndefined(); expect(book().map((e) => e.amount)).toEqual([350]);
  });
  it("put right in words while it is open in the form: the form is the one that counts", async () => {
    await start(); await write("tea 350 cash", calls("draft_entries", tea)); await come("nidhi-save");
    const slow = later<Said>(); await write("kaadu, 400", slow.job, says("Form lo open undi, akkade marchandi."));
    tap("nidhi-draft-0"); await come("amount");
    await act(async () => { slow.done(draft({ ...tea.entries[0], amount: 400 })); }); await rest(50);
    expect(find("nidhi-draft-1")).toBeUndefined(); type("amount", "400"); tap("save-money"); await gone("amount");
    expect(book().map((e) => e.amount)).toEqual([400]); expect(find("nidhi-drafts")).toBeUndefined();
  });
});

describe("the usual things, with one tap", () => {
  it("in her room a double tap is one entry", async () => {
    usual(); await start(); tap("nidhi-open"); await come("nidhi-habit"); tap("nidhi-habit"); tap("nidhi-habit");
    await come("nidhi-saved"); await holds("Cash", "₹4,600"); tap("nidhi-habit"); await rest(50);
    expect(book()).toMatchObject([{ amount: 100, accountId: "cash", date: "2026-12-23", description: "Tea" }]);
  });
  it("on the page: added, and Undo in the message takes that one back", async () => {
    usual(); await start(); tap("again"); tap("again"); await waitFor(() => expect(h.toast).toHaveBeenCalledTimes(1)); await holds("Cash", "₹4,600"); expect(book()).toHaveLength(1);
    const { action, title } = h.toast.mock.calls[0][0]; expect(title).toBe("Tea added");
    act(() => action.props.onClick()); await holds("Cash", "₹4,700"); expect(book()).toEqual([]); expect(h.tell).not.toHaveBeenCalled();
  });
  it("typed in the form it has its Undo too; a correction has none", async () => {
    await start(); tap("add-expense"); await come("amount"); type("amount", "300"); fireEvent.click([...document.querySelectorAll<HTMLElement>(".mn-chip")].find((b) => b.textContent === "Rent")!); tap("save-money"); await gone("amount");
    expect(book()).toMatchObject([{ amount: 300, category: "Rent" }]); const added = h.toast.mock.calls.at(-1)![0]; expect(added.title).toBe("Expense added");
    act(() => added.action.props.onClick()); await waitFor(() => expect(book()).toEqual([])); await waitFor(() => expect(h.toast.mock.calls.at(-1)![0].title).toBe("Taken back"));
    mem.__seed("expenses/old1", { date: "2026-12-20", category: "Rent", description: "Office", amount: 900, accountId: "dts", addedBy: "me" });
    await waitFor(() => expect(tid("money-list").textContent).toContain("Office")); fireEvent.click(tid("money-list").querySelector("li button")!); await come("detail-edit"); tap("detail-edit"); await come("amount"); type("amount", "950"); tap("save-money"); await gone("amount");
    expect(h.toast.mock.calls.at(-1)![0]).toMatchObject({ title: "Saved" }); expect(h.toast.mock.calls.at(-1)![0].action).toBeFalsy();
  });
});

describe("what she found, on the page", () => {
  it("'See all' shows exactly those lines, of whatever time; Clear gives the page back", async () => {
    for (let i = 0; i < 9; i++) mem.__seed(`expenses/old${i}`, { date: `2026-12-${11 + i}`, category: "Travel", description: `Petrol ${i}`, amount: 100 + i, accountId: i % 2 ? "cash" : "dts", addedBy: "me" });
    mem.__seed("expenses/oldtea", { date: "2026-12-20", category: "Rent", description: "Office", amount: 900, accountId: "dts", addedBy: "me" });
    await start(); tap("account-Cash");
    await write("petrol kharchulu chupinchu", calls("find_entries", { words: "petrol" }), says("Ivi petrol kharchulu.")); await come("nidhi-all");
    expect(tid("nidhi-all").textContent).toContain("See all 9"); tap("nidhi-all"); await gone("nidhi-room");
    const list = () => tid("money-list").textContent ?? "";
    for (let i = 0; i < 9; i++) expect(list()).toContain(`Petrol ${i}`);
    expect(list()).not.toContain("Office"); tap("only-found"); expect(list()).toContain("Office"); expect(find("only-found")).toBeUndefined();
  });
  it("a tap on a line in her answer opens it, corrected there the book has it once", async () => {
    mem.__seed("expenses/old1", { date: "2026-12-20", category: "Rent", description: "Office", amount: 900, accountId: "dts", addedBy: "me", voice: { url: "https://voice/1.wav", seconds: 3, text: "office ki 900" } });
    await start(); await write("office?", calls("find_entries", { words: "office" }), says("Idi.")); await come("nidhi-lines"); fireEvent.click(tid("nidhi-lines").querySelector("li button")!);
    await come("voice-play"); expect(tid("voice").textContent).toContain("office ki 900");
    tap("detail-edit"); await come("amount"); type("amount", "950"); tap("save-money"); await gone("amount");
    expect(mem.__all("expenses")).toMatchObject([{ amount: 950, voice: { url: "https://voice/1.wav" } }]); expect(tid("nidhi-room")).toBeTruthy();
  });
});

describe("the ways in and out", () => {
  const photo = new File(["x"], "shared", { type: "image/png" });
  /** As `money/shared` gives it: out of the phone's box, so a moment later, and only once. */
  const box = () => { let left: File | null = photo; return vi.fn(async () => { const had = left; left = null; await new Promise((r) => setTimeout(r, 5)); return had; }); };
  it("a picture from another app: she reads it at once, and once", async () => {
    h.answers.push(draft(entry("expense", 700, "Courier", { paid_by: "upi" })));
    const takePicture = box(); await start("/money?add=expense&shared=1", app({ takePicture })); await come("nidhi-save"); expect(takePicture).toHaveBeenCalledTimes(1);
    expect(h.asked).toHaveLength(1); expect(JSON.stringify(h.asked[0])).toContain("inlineData"); expect(find("amount")).toBeUndefined();
    tap("nidhi-save"); await come("nidhi-saved"); expect(book()).toMatchObject([{ amount: 700, accountId: "dts" }]);
  });
  it("without internet the same picture opens the form", async () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    await start("/money?add=expense&shared=1", app({ takePicture: box() })); await come("amount");
    expect(find("nidhi-room")).toBeUndefined(); expect(h.asked).toEqual([]); await waitFor(() => expect(h.attach).toHaveBeenCalledTimes(1)); expect(h.attach.mock.calls[0][0]).toBe(photo);
  });
  it.each([["talk", "nidhi-mic"], ["picture", "nidhi-room"], ["call", "nidhi-mic"]])("?ask=%s opens her room, and turns nothing on by itself", async (ask, shows) => {
    await start(`/money?ask=${ask}`, app()); await come(shows); expect(h.asked).toEqual([]); expect(find("nidhi-end")).toBeUndefined(); expect(document.querySelector(".nd-room [data-nudge]")).not.toBeNull();
  });
  it("locked: what the link asks for waits, and is there after the lock", async () => {
    const at = (locked: boolean) => <MemoryRouter initialEntries={["/money?ask=talk"]}><IncomeExpenses shell={app({ locked })} /></MemoryRouter>;
    const page = render(at(true)); await waitFor(() => expect(tid("hero")).not.toHaveAttribute("aria-busy")); await rest(100); expect(find("nidhi-room")).toBeUndefined();
    page.rerender(at(false)); await come("nidhi-room");
  });
  it("somebody the book refuses, and a reader, get no bar and no room", async () => {
    mem.__failReads("money_accounts"); render(<MemoryRouter initialEntries={["/money?ask=talk"]}><IncomeExpenses /></MemoryRouter>);
    await come("book-trouble"); await rest(100); expect(find("nidhi-bar")).toBeUndefined(); expect(find("nidhi-room")).toBeUndefined(); cleanup();
    mem.__reset(); mem.__seed("money_accounts/dts", { name: "DTS", kind: "bank", openingBalance: 1, openingDate: "2026-12-10", salesLand: true, archived: false, order: 1 });
    useAuthStore.setState({ user: { uid: "x", name: "R", role: "tech_team_leader", isActive: true } as unknown as AppUser });
    await start("/money?ask=talk"); await rest(100); expect(find("nidhi-bar")).toBeUndefined(); expect(find("nidhi-room")).toBeUndefined();
  });
  it("the phone's Back closes the form first, then her room, one press each", async () => {
    const open: { onclose: (() => void) | null; destroy: () => void }[] = [];
    vi.stubGlobal("CloseWatcher", class { onclose: (() => void) | null = null; constructor() { open.push(this); } destroy() { const i = open.indexOf(this); if (i >= 0) open.splice(i, 1); } });
    const media = window.matchMedia; vi.stubGlobal("matchMedia", (q: string) => ({ ...media(q), matches: /coarse/.test(q) }));
    const back = () => act(() => { open.pop()?.onclose?.(); });
    await start(); await write("tea 350 cash", calls("draft_entries", tea)); await come("nidhi-draft-0"); tap("nidhi-draft-0"); await come("amount");
    back(); await gone("amount"); expect(find("nidhi-room")).toBeDefined(); expect(tid("nidhi-draft-0")).toBeTruthy();
    back(); await gone("nidhi-room"); await waitFor(() => expect(open).toEqual([])); expect(tid("nidhi-open").textContent).toContain("Tea · ₹350");
  });
  it("the phone closes the app with an entry that waits: it is there again with her question, a yes saves it, once", async () => {
    await start("/money", app()); await write("tea 350 cash", calls("draft_entries", tea)); await come("nidhi-save"); await rest(20); cleanup();
    await start("/money", app()); await waitFor(() => expect(tid("nidhi-open").textContent).toContain("Tea · ₹350"), { timeout: 9000 });
    tap("nidhi-open"); await come("nidhi-draft-0"); expect(log()).toContain("tea 350 cash"); expect(document.querySelectorAll(".nd-her")).toHaveLength(1);
    await write("haa"); await come("nidhi-saved"); expect(h.asked).toHaveLength(1); await holds("Cash", "₹4,650"); cleanup();
    await start("/money", app()); tap("nidhi-open"); await come("nidhi-room"); await rest(100); expect(find("nidhi-drafts")).toBeUndefined(); expect(book()).toHaveLength(1);
  });
  it("on the next day only what still waits is there, on its own day, and she asks again", async () => {
    await start("/money", app()); await write("tea 350 cash", calls("draft_entries", tea)); await come("nidhi-save"); await rest(20); cleanup();
    vi.setSystemTime(new Date("2026-12-24T08:00:00+05:30"));
    await start("/money", app()); tap("nidhi-open"); await come("nidhi-draft-0"); expect(log()).not.toContain("tea 350 cash"); expect(log()).toMatch(/₹350.*save cheyyana\?/i);
    tap("nidhi-save"); await come("nidhi-saved"); expect(book()).toMatchObject([{ amount: 350, date: "2026-12-23" }]);
  });
  it("opened again the same day the talk is there, and its Undo still works; the next person on this phone sees nothing of it", async () => {
    await start("/money", app()); await write("tea 350 cash", calls("draft_entries", tea)); await come("nidhi-save"); tap("nidhi-save"); await come("nidhi-saved"); await holds("Cash", "₹4,650"); await rest(900); cleanup();
    useAuthStore.setState({ user: { uid: "other", name: "Ravi", role: "sales_admin", isActive: true } as unknown as AppUser });
    await start("/money", app()); tap("nidhi-open"); await come("nidhi-room"); expect(log()).not.toContain("tea 350"); expect(find("nidhi-saved")).toBeUndefined(); cleanup();
    useAuthStore.setState({ user: { uid: "me", name: "Anil", role: "tech_admin", isActive: true } as unknown as AppUser });
    await start("/money", app()); tap("nidhi-open"); await come("nidhi-saved"); tap("nidhi-undo"); await holds("Cash", "₹5,000"); expect(book()).toEqual([]);
  });
  it("the page is left, or the phone put away, a moment after the last word: the word is kept", async () => {
    const kept = () => localStorage.getItem("dts.money.nidhi.talk.me") ?? "";
    await start("/money", app()); await write("namaste", says("Namaste, cheppandi.")); await waitFor(() => expect(log()).toContain("Namaste, cheppandi")); cleanup();
    expect(kept()).toContain("Namaste, cheppandi"); localStorage.clear(); await rest(900); expect(kept()).toBe(""); // and the page that was left writes nothing any more
    await start("/money", app()); await write("inka", says("Inka emi ledu.")); await waitFor(() => expect(log()).toContain("Inka emi ledu"));
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden"); fireEvent(document, new Event("visibilitychange")); expect(kept()).toContain("Inka emi ledu");
  });
  it("signed out: nothing of the talk is left on the phone, also not what was still on its way", async () => {
    const { forgetNidhi } = await import("@/services/nidhi/kept"), talks = () => Object.keys(localStorage).filter((k) => k.includes("talk"));
    useAuthStore.setState({ user: { uid: "leaves", name: "Ravi", role: "sales_admin", isActive: true } as unknown as AppUser });
    await start("/money", app()); await write("tea 350 cash", calls("draft_entries", tea)); await come("nidhi-save"); expect(talks()).toHaveLength(1);
    await write("inka", says("Inka emi ledu.")); await waitFor(() => expect(log()).toContain("Inka emi ledu"));
    await act(async () => { await forgetNidhi("leaves"); }); cleanup(); await rest(900); expect(talks()).toEqual([]);
  });
});
