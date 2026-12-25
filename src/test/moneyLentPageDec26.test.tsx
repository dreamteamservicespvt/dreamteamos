process.env.TZ = "Asia/Kolkata";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { AppUser } from "@/types";

/** "Given and owed" on the page, and the card "Nidhi noticed" (2026-12-26). */
vi.mock("firebase/firestore", () => import("./memoryFirestore"));
vi.mock("@/services/firebase", () => ({ db: {}, auth: {} }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }), toast: vi.fn() }));
vi.mock("@/components/money/nidhi/engine", () => ({ makeNidhi: () => { throw new Error("not loaded"); } }));
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
const mem = await import("./memoryFirestore");
const { default: IncomeExpenses } = await import("@/pages/shared/IncomeExpenses");
const { useAuthStore } = await import("@/store/authStore");

type Shell = Parameters<typeof IncomeExpenses>[0]["shell"];
const find = (name: string) => document.querySelector<HTMLElement>(`[data-test="${name}"]`);
const tid = (name: string) => { const el = find(name); if (!el) throw new Error(`no [data-test=${name}]`); return el; };
const all = (name: string) => [...document.querySelectorAll<HTMLElement>(`[data-test="${name}"]`)];
const come = (name: string) => waitFor(() => tid(name));
const tap = (name: string) => fireEvent.click(tid(name));
const title = () => document.querySelector(".mn-sheet h2")?.textContent;
const start = async (shell?: Shell) => {
  render(<MemoryRouter initialEntries={["/money"]}><IncomeExpenses shell={shell} /></MemoryRouter>);
  await waitFor(() => expect(tid("hero")).not.toHaveAttribute("aria-busy"));
};
const seed = (id: string, over: object = {}, where = "expenses") => mem.__seed(`${where}/${id}`, { date: "2026-12-21", category: "Food", description: "Lunch", amount: 500, accountId: "cash", addedBy: "me", ...over });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-22T06:00:00.000Z"));
  localStorage.clear(); mem.__reset();
  mem.__seed("money_accounts/dts", { name: "DTS", kind: "bank", openingBalance: 100000, openingDate: "2026-12-10", salesLand: true, archived: false, order: 1 });
  mem.__seed("money_accounts/cash", { name: "Cash", kind: "cash", openingBalance: 5000, openingDate: "2026-12-10", salesLand: false, archived: false, order: 2 });
  seed("e1"); seed("e2", { description: "Camera rent", category: "Rent", party: "Ravi", amount: 900 }); seed("i1", { description: "Deposit back", category: "Refund", party: "Ravi", amount: 250 }, "other_income");
  useAuthStore.setState({ user: { uid: "me", name: "Anil", role: "tech_admin", isActive: true } as unknown as AppUser, loading: false });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

const type = (name: string, value: string) => fireEvent.change(tid(name), { target: { value } });
const pick = (name: string) => fireEvent.click([...document.querySelectorAll<HTMLElement>(".mn-sheet .mn-pick")].find((b) => b.textContent!.includes(name))!);
const row = (words: string) => [...document.querySelectorAll<HTMLElement>('[data-test="money-list"] .mn-row-main')].find((b) => b.textContent!.includes(words));
const loan = (id: string, over: object = {}) => mem.__seed(`money_transfers/${id}`, { date: "2026-12-20", amount: 2000, fromId: "cash", toId: "with:Ravi", note: "", addedBy: "me", ...over });
const saved = () => mem.__all("money_transfers");
const give = async (name: string, amount: string, from?: string) => {
  tap("lent"); await come("lent-add-gave"); tap("lent-add-gave"); await come("lent-amount");
  type("lent-amount", amount); type("lent-name", name); if (from) pick(from);
  tap("lent-save");
};

describe("given and owed", () => {
  it("money given leaves the account and is no expense; the person owes it", async () => {
    await start();
    const cash = tid("account-Cash").textContent!, out = tid("total-expense").textContent, inn = tid("total-income").textContent;
    expect(cash).toContain("3,850");
    expect(tid("lent").getAttribute("aria-label")).toContain("Lent or borrowed");
    await give("Suresh", "1000", "Cash");
    expect((await come("lent-standing")).textContent).toContain("Suresh owes you\u20B91,000");
    expect(saved()).toEqual([expect.objectContaining({ fromId: "cash", toId: "with:Suresh", amount: 1000, date: "2026-12-22" })]);
    expect(tid("account-Cash").textContent).toContain("2,850");
    expect(tid("total-expense").textContent).toBe(out);
    expect(tid("total-income").textContent).toBe(inn);
    expect(tid("total-lent").textContent).toContain("1,000");
    expect(find("total-moved")).toBeNull();
    expect(tid("lent").getAttribute("aria-label")).toContain("1,000 comes back");
    expect(row("Given to Suresh")).toBeTruthy();
  });
  it("not from an account: only the person's side changes", async () => {
    await start();
    const total = tid("hero-total").textContent;
    tap("lent"); fireEvent.click(await come("lent-add-gave")); await come("lent-amount");
    type("lent-amount", "700"); type("lent-name", "Suresh"); tap("pick-none"); tap("lent-save");
    expect((await come("lent-standing")).textContent).toContain("\u20B9700");
    expect(saved()[0]).toMatchObject({ fromId: "outside", toId: "with:Suresh" });
    expect(tid("hero-total").textContent).toBe(total);
    expect(find("total-lent")).toBeNull();
  });
  it("all of it came back with one tap and a save, and the person is even", async () => {
    loan("t1");
    await start();
    tap("lent"); fireEvent.click(await come("lent-person"));
    expect((await come("lent-standing")).textContent).toContain("Ravi owes you\u20B92,000");
    expect(tid("lent-whatsapp").getAttribute("href")).toContain("https://wa.me/?text=");
    tap("lent-settle");
    expect((await come("lent-after")).textContent).toContain("you and Ravi are even");
    tap("lent-save");
    await waitFor(() => expect(tid("lent-standing").textContent).toContain("Nothing is open"));
    expect(all("lent-line")).toHaveLength(2);
    expect(saved().find((t) => t.id !== "t1")).toMatchObject({ toId: expect.stringMatching(/^(dts|cash)$/), fromId: "with:Ravi", amount: 2000 });
    expect(tid("lent").getAttribute("aria-label")).toContain("All settled");
  });
  it("asks for the sum and the name before it saves", async () => {
    await start();
    tap("lent"); fireEvent.click(await come("lent-add-got")); await come("lent-amount");
    tap("lent-save");
    expect(tid("lent-error").textContent).toMatch(/amount/i);
    type("lent-amount", "50"); expect(find("lent-error")).toBeNull();
    tap("lent-save");
    expect(tid("lent-error").textContent).toMatch(/name/);
    expect(saved()).toEqual([]);
  });
  it("Done on a phone's keyboard puts it away and saves nothing", async () => {
    const usual = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q.includes("coarse"), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as unknown as typeof window.matchMedia;
    try {
      await start();
      tap("lent"); fireEvent.click(await come("lent-add-gave")); await come("lent-amount");
      const name = tid("lent-name"), away = vi.spyOn(name, "blur"); name.focus();
      expect(document.activeElement).toBe(name);
      expect(fireEvent.keyDown(name, { key: "Enter" })).toBe(false); // held back: the browser would have submitted the form
      expect(away).toHaveBeenCalled(); // jsdom's own blur names the document as the next one, so Radix takes the focus back: only the call can be seen here
      expect(saved()).toEqual([]);
    } finally { window.matchMedia = usual; }
  });
  it("from the list to the entry to the person; corrected there, and deleted", async () => {
    loan("t1");
    await start();
    fireEvent.click(await waitFor(() => { const r = row("Given to Ravi"); if (!r) throw new Error("no row"); return r; }));
    fireEvent.click(await come("detail-person"));
    expect((await come("lent-standing")).textContent).toContain("Ravi owes you");
    fireEvent.click(tid("lent-line").querySelector("button")!);
    await come("lent-amount"); type("lent-amount", "1500"); tap("lent-save");
    await waitFor(() => expect(mem.__read("money_transfers/t1")).toMatchObject({ amount: 1500, toId: "with:Ravi" }));
    expect((await come("lent-standing")).textContent).toContain("\u20B91,500");
    fireEvent.click(tid("lent-line").querySelector("button")!);
    fireEvent.click(await come("lent-delete"));
    fireEvent.click(await waitFor(() => { const b = [...document.querySelectorAll<HTMLElement>(".mn-alert button")].find((x) => x.textContent === "Delete"); if (!b) throw new Error("not asked"); return b; }));
    await waitFor(() => expect(saved()).toEqual([]));
    // Nobody is left: the sheet shows everybody again.
    await waitFor(() => expect(document.querySelector(".mn-sheet")?.textContent).toContain("Who has your money?"));
  });
  it("an entry of an account that is archived since stays in it when it is corrected; nothing new is put there", async () => {
    mem.__seed("money_accounts/old", { name: "Old bank", kind: "bank", openingBalance: 9000, openingDate: "2026-12-10", salesLand: false, archived: true, order: 3 });
    loan("t1", { fromId: "old" });
    await start();
    tap("lent"); fireEvent.click(await come("lent-person"));
    await come("lent-standing"); fireEvent.click(tid("lent-line").querySelector("button")!);
    await come("lent-amount");
    expect([...document.querySelectorAll(".mn-sheet .mn-pick")].some((b) => b.textContent!.includes("Old bank"))).toBe(true);
    type("lent-amount", "1500"); tap("lent-save");
    await waitFor(() => expect(mem.__read("money_transfers/t1")).toMatchObject({ amount: 1500, fromId: "old", toId: "with:Ravi" }));
    await come("lent-standing"); fireEvent.click(await come("lent-settle")); await come("lent-amount");
    expect([...document.querySelectorAll(".mn-sheet .mn-pick")].some((b) => b.textContent!.includes("Old bank"))).toBe(false);
  });
  it("the form of a transfer leads there and takes the sum along", async () => {
    await start();
    tap("add-transfer-bar"); await come("save-money");
    type("amount", "300");
    tap("to-lent");
    expect(await come("lent-amount")).toHaveValue("300");
  });
});

describe("Nidhi noticed", () => {
  const twice = () => { seed("d1", { description: "Diesel for the van", category: "Travel", amount: 740 }); seed("d2", { description: "Diesel for the van", category: "Travel", amount: 740 }); };
  it("says what looks written twice, and put away it stays away", async () => {
    twice();
    await start();
    expect((await come("noticed")).textContent).toContain("Written twice?");
    tap("noticed-away");
    expect(find("noticed")).toBeNull();
    cleanup();
    await start();
    expect(find("noticed")).toBeNull();
    // Nor on another day: the same thing was put away for good.
    vi.setSystemTime(new Date("2026-12-23T06:00:00.000Z"));
    cleanup();
    await start();
    expect(find("noticed")?.textContent ?? "").not.toContain("Written twice?");
  });
  it("a tap shows the entries it means", async () => {
    twice();
    await start();
    fireEvent.click(await come("noticed-go"));
    await waitFor(() => expect(row("Diesel for the van")).toBeTruthy());
    expect(row("Lunch")).toBeUndefined();
  });
});
