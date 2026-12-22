process.env.TZ = "Asia/Kolkata";

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { MoneyEvent } from "@/utils/moneyNews";

/**
 * What a phone without internet does with an entry (2026-12-22): it is saved here and goes up later, and the others hear of it once, in
 * order, when it does. The words themselves are in `moneyNewsDec22.test.ts`, the server in `moneyApiDec22.test.ts`.
 */

const auth = vi.hoisted(() => ({ currentUser: null as null | { uid: string; getIdToken: () => Promise<string> } }));
vi.mock("@/services/firebase", () => ({ db: {}, auth }));
vi.mock("firebase/firestore", () => import("./memoryFirestore"));

const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const answers = (...statuses: (number | "down")[]) => { for (const s of statuses) fetched.mockImplementationOnce(() => (s === "down" ? Promise.reject(new TypeError("Failed to fetch")) : Promise.resolve(new Response("{}", { status: s })))); };
const sent = () => fetched.mock.calls.map(([, init]) => (JSON.parse(String(init.body)) as { event: MoneyEvent }).event);
const spend = (amount: number): Omit<MoneyEvent, "id" | "at"> => ({ act: "added", what: "expense", key: `expense#${amount}`, amount, category: "Rent" });
const as = (uid: string | null) => { auth.currentUser = uid ? { uid, getIdToken: async () => `token-${uid}` } : null; };
/** The module keeps its outbox and its queue: every test opens the app anew. */
const open = async () => { vi.resetModules(); return import("@/services/moneyNews"); };
const settle = () => new Promise((r) => setTimeout(r, 20));

beforeEach(() => { localStorage.clear(); fetched.mockReset(); fetched.mockResolvedValue(new Response("{}", { status: 200 })); vi.stubGlobal("fetch", fetched); as("u1"); });
afterEach(() => { vi.unstubAllGlobals(); });

describe("the news of an entry", () => {
  it("goes to the server with the person's own token, and is told once", async () => {
    const { tellMoney, flushMoneyNews } = await open();
    const id = tellMoney(spend(500));
    await flushMoneyNews();
    expect(fetched).toHaveBeenCalledTimes(1);
    const [url, init] = fetched.mock.calls[0];
    expect(url).toBe("/api/money");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer token-u1");
    expect(sent()[0]).toMatchObject({ id, act: "added", amount: 500 });
    await flushMoneyNews();
    expect(fetched).toHaveBeenCalledTimes(1);
  });
  it("waits while there is no internet or the server is down, and goes out later in the order things happened", async () => {
    const { tellMoney, flushMoneyNews } = await open();
    answers("down");
    tellMoney(spend(1)); await settle();
    answers(503);
    tellMoney(spend(2)); await settle();
    fetched.mockClear();
    await flushMoneyNews();
    expect(sent().map((e) => e.amount)).toEqual([1, 2]);
    await flushMoneyNews();
    expect(fetched).toHaveBeenCalledTimes(2);
  });
  it("is kept when the app is closed before it could be told", async () => {
    const first = await open();
    answers("down");
    first.tellMoney(spend(7)); await settle();
    const again = await open();
    fetched.mockClear();
    await again.flushMoneyNews();
    expect(sent().map((e) => e.amount)).toEqual([7]);
  });
  it("one the server will never take does not hold up the next", async () => {
    const { tellMoney, flushMoneyNews } = await open();
    answers(403);
    tellMoney(spend(1)); tellMoney(spend(2));
    await flushMoneyNews();
    expect(sent().map((e) => e.amount)).toEqual([1, 2]);
    await flushMoneyNews();
    expect(fetched).toHaveBeenCalledTimes(2);
  });
  it("another person on the same computer does not tell it in their own name", async () => {
    const { tellMoney, flushMoneyNews } = await open();
    answers("down");
    tellMoney(spend(1)); await settle();
    fetched.mockClear();
    as("u2");
    await flushMoneyNews();
    expect(fetched).not.toHaveBeenCalled();
    as("u1");
    await flushMoneyNews();
    expect(sent()).toHaveLength(1);
  });
  it("an entry that was refused after all is not told", async () => {
    const { tellMoney, forgetMoneyNews, flushMoneyNews } = await open();
    answers("down");
    const id = tellMoney(spend(1)); await settle();
    fetched.mockClear();
    forgetMoneyNews(id);
    await flushMoneyNews();
    expect(fetched).not.toHaveBeenCalled();
  });
  it("waits on the phone from the moment of saving, and goes out when the entry is answered", async () => {
    const { holdMoneyNews, sendMoneyNews, tellMoney, flushMoneyNews } = await open();
    const id = holdMoneyNews(spend(1));
    tellMoney(spend(2));
    await flushMoneyNews();
    expect(sent().map((e) => e.amount)).toEqual([2]); // the first is still being saved: it might be refused
    sendMoneyNews(id);
    await flushMoneyNews();
    expect(sent().map((e) => e.amount)).toEqual([2, 1]);
    sendMoneyNews(id); // once more changes nothing
    await flushMoneyNews();
    expect(fetched).toHaveBeenCalledTimes(2);
  });
  it("saved, and the app closed before the answer: the next start tells it", async () => {
    const first = await open();
    first.holdMoneyNews(spend(7));
    await first.flushMoneyNews();
    expect(fetched).not.toHaveBeenCalled();
    const again = await open();
    await again.flushMoneyNews();
    expect(sent().map((e) => e.amount)).toEqual([7]);
  });
  it("refused at once: nobody hears of it, not at the next start either", async () => {
    const first = await open();
    first.forgetMoneyNews(first.holdMoneyNews(spend(7)));
    await first.flushMoneyNews();
    const again = await open();
    await again.flushMoneyNews();
    expect(fetched).not.toHaveBeenCalled();
  });
  it("a browser that keeps nothing still tells it while the page is open", async () => {
    const { tellMoney, flushMoneyNews } = await open();
    const shut = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("no", "QuotaExceededError"); });
    answers("down");
    tellMoney(spend(1)); await settle();
    fetched.mockClear();
    await flushMoneyNews();
    expect(sent()).toHaveLength(1);
    shut.mockRestore();
  });
  it("nobody signed in: nothing is told", async () => {
    as(null);
    const { tellMoney } = await open();
    expect(tellMoney(spend(1))).toBe("");
    expect(fetched).not.toHaveBeenCalled();
  });
});

describe("saving without internet", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); Object.defineProperty(navigator, "onLine", { value: true, configurable: true }); });

  it("answers at once when the server does", async () => {
    const { sendOrKeep } = await import("@/services/moneyBook");
    await expect(sendOrKeep(Promise.resolve(), vi.fn())).resolves.toBe("sent");
  });
  it("does not make anybody wait: the phone has it, and sends it later", async () => {
    const { sendOrKeep } = await import("@/services/moneyBook");
    const how = sendOrKeep(new Promise(() => {}), vi.fn());
    await vi.advanceTimersByTimeAsync(4100);
    await expect(how).resolves.toBe("kept");
    Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
    const offline = sendOrKeep(new Promise(() => {}), vi.fn());
    await vi.advanceTimersByTimeAsync(1);
    await expect(offline).resolves.toBe("kept");
  });
  it("a refusal is said: at once when it comes at once, afterwards when it comes later", async () => {
    const { sendOrKeep } = await import("@/services/moneyBook");
    const refused = vi.fn();
    await expect(sendOrKeep(Promise.reject(new Error("no")), refused)).rejects.toThrow("no");
    expect(refused).not.toHaveBeenCalled();
    let fail: (e: Error) => void = () => {};
    const late = sendOrKeep(new Promise((_, no) => { fail = no; }), refused);
    await vi.advanceTimersByTimeAsync(4100);
    await expect(late).resolves.toBe("kept");
    fail(new Error("permission-denied"));
    await vi.advanceTimersByTimeAsync(1);
    expect(refused).toHaveBeenCalledTimes(1);
  });
});
