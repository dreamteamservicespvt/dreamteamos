process.env.TZ = "Asia/Kolkata";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LINES } from "@/components/money/nidhi/lines";

/**
 * The first time in DTS Money (owner, 2026-12-23: "app lo first time onboarding pettu"): Nidhi greets, stands beside each question the phone has not answered
 * yet, and on the page points at the next thing. The app itself is in `moneyAppDec22`; how her recordings are played in `nidhiSay`.
 */
const login = vi.hoisted(() => ({ user: null as { uid: string; email: string } | null, watchers: new Set<(u: unknown) => void>() }));
const push = vi.hoisted(() => ({ state: "off", turnOn: vi.fn() }));
const her = vi.hoisted(() => ({ say: vi.fn(), hush: vi.fn(), start: vi.fn(async () => true) }));
const mic = vi.hoisted(() => ({ answer: "yes", asked: vi.fn() }));

vi.mock("firebase/firestore", () => import("./memoryFirestore"));
vi.mock("firebase/auth", () => ({
  onAuthStateChanged: (_: unknown, run: (u: unknown) => void) => { login.watchers.add(run); run(login.user); return () => login.watchers.delete(run); },
  signInWithEmailAndPassword: async (_: unknown, email: string) => { login.user = { uid: "boss", email }; login.watchers.forEach((w) => w(login.user)); return { user: login.user }; },
  signOut: async () => undefined, EmailAuthProvider: { credential: () => ({}) }, reauthenticateWithCredential: async () => ({}),
}));
vi.mock("firebase/messaging", () => ({ getMessaging: () => ({}), getToken: async () => "t", onMessage: () => () => {}, isSupported: async () => false, deleteToken: async () => true }));
vi.mock("@/services/firebase", () => ({ default: {}, db: {}, auth: { get currentUser() { return login.user; } } }));
vi.mock("@/services/moneyReceipt", () => ({ attachReceipt: vi.fn() }));
vi.mock("@/money/push", () => ({ startWorker: async () => null, stopRinging: async () => undefined, refreshPhone: async () => null, unlistPhone: async () => undefined, turnOnPush: push.turnOn, pushState: () => push.state, thisToken: () => null, hasWorker: false }));
vi.mock("@/components/money/nidhi/say", () => ({ say: her.say, hush: her.hush, setQuiet: vi.fn(), isQuiet: () => false, lineNow: () => null, watchSay: () => () => undefined, sayLevels: () => ({ me: 0, her: 0 }), after: (_: string, then: () => void) => { then(); return () => undefined; } }));
vi.mock("@/components/money/nidhi/Face", () => ({ default: ({ mood }: { mood: string }) => <div data-test="her-face" data-mood={mood} />, useWallAbove: () => undefined }));
vi.mock("@/components/money/nidhi/useNidhi", () => ({ useNidhi: () => ({ parts: null, room: null, opening: false, state: { items: [], drafts: [], saving: false, busy: false, line: "off", mic: "off", speaking: false, hearing: false, mood: "idle" }, start: her.start, close: vi.fn(), choose: vi.fn() }) }));
vi.mock("@/services/nidhi/sound", async (load) => ({ ...(await load<typeof import("@/services/nidhi/sound")>()), wakeSound: () => null, canListen: () => true, allowMic: async () => { mic.asked(); return mic.answer; } }));
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
(window as unknown as Record<string, unknown>).PublicKeyCredential = { isUserVerifyingPlatformAuthenticatorAvailable: async () => true };

const mem = await import("./memoryFirestore");
const { default: MoneyApp } = await import("@/money/MoneyApp");
const { useAuthStore } = await import("@/store/authStore");

const find = (name: string) => document.querySelector<HTMLElement>(`[data-test="${name}"]`);
const tid = (name: string) => { const el = find(name); if (!el) throw new Error(`no [data-test=${name}]`); return el; };
const come = (name: string) => waitFor(() => tid(name));
const tap = (name: string) => fireEvent.click(tid(name));
const type = (name: string, value: string) => fireEvent.change(tid(name), { target: { value } });
const said = () => her.say.mock.calls.map(([line]) => line);
const start = (to = "/money") => { window.history.replaceState(null, "", to); return render(<MemoryRouter initialEntries={[to]}><MoneyApp /></MemoryRouter>); };
const LOCK = "dts.money.lock.boss", ASKED = "dts.money.askedPush", WELCOMED = "dts.money.welcomed";
const signedIn = () => { login.user = { uid: "boss", email: "boss@dts.in" }; };
/** Somebody who has used the app before she came. */
const usedBefore = (lock: object = { way: "off" }) => { signedIn(); localStorage.setItem(LOCK, JSON.stringify(lock)); localStorage.setItem(ASKED, "1"); };
const balances = () => mem.__seed("money_accounts/dts", { name: "DTS", kind: "bank", openingBalance: 50000, openingDate: "2026-12-20", salesLand: true, archived: false, order: 1 });
/** A book that has been kept for a while. */
const accounts = () => {
  balances();
  mem.__seed("expenses/e1", { date: "2026-12-22", category: "Travel", description: "Petrol", amount: 500, accountId: "dts", addedBy: "gov" });
};
const NOW = Date.parse("2026-12-23T06:00:00.000Z");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  localStorage.clear(); sessionStorage.clear(); mem.__reset(); localStorage.setItem("dts.money.askedMore", "1"); // the easy ways: `appPinDec24`
  vi.clearAllMocks();
  Object.assign(login, { user: null }); login.watchers.clear();
  push.state = "off"; push.turnOn.mockImplementation(async () => { push.state = "on"; return { state: "on", listed: true }; });
  mic.answer = "yes";
  useAuthStore.setState({ user: null, loading: true });
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
  mem.__seed("users/boss", { name: "Anil Kumar", email: "boss@dts.in", role: "tech_admin", isActive: true });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); window.history.replaceState(null, "", "/"); });

describe("a new phone", () => {
  it("is set up with her from the greeting to the first entry, and never asked again", async () => {
    const first = start();
    await come("tour-hello");
    expect(said()).toEqual([]); // an app does not speak before somebody has touched it
    expect(find("tour-later")).toBeNull();
    expect(tid("tour-hello").querySelector(".mn-gate-row")!.childElementCount).toBe(0); // its place is kept: the button stands where it will stand on the next screen
    tap("tour-start");
    expect(tid("tour-hi").textContent).toContain(LINES.first);
    expect(tid("tour-hi").textContent).toContain("Say it");
    expect(tid("her-face").dataset.mood).toBe("hello");
    tap("tour-next");

    expect(tid("sign-in").dataset.guide).toBe("sign");
    expect(find("tour-host")).not.toBeNull();
    type("email", "boss@dts.in"); type("password", "right"); tap("sign-in-go");

    expect((await come("lock-password")).closest<HTMLElement>("[data-guide]")!.dataset.guide).toBe("lock");
    expect(tid("lock-setup").textContent).toContain(LINES.lock);
    expect(find("hero")).toBeNull();
    tap("lock-password");

    expect((await come("ask-push")).textContent).toContain(LINES.news);
    expect(document.querySelector("[role=progressbar]")!.getAttribute("aria-valuenow")).toBe("3");
    tap("ask-push-yes");

    await come("tour-voice");
    expect(push.turnOn).toHaveBeenCalledWith("boss");
    tap("tour-voice-te-in-concierge-7");
    expect(localStorage.getItem("dts.money.nidhi.voice")).toBe("te-in-concierge-7");
    expect(said()).toEqual(["first", "lock", "news", "talk", "sample"]);
    tap("tour-mic");

    // Her last question: what the bank and the cash box hold.
    expect((await come("tour-count")).dataset.guide).toBe("start");
    expect(mic.asked).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem("dts.money.nidhi.mic")).toBe("1");
    expect(tid("tour-count").textContent).toContain(LINES.start);
    expect(find("tour-host")).not.toBeNull();
    expect(document.querySelector("[role=progressbar]")).toBeNull(); // the phone is set up, this is about the book
    await waitFor(() => expect(said().at(-1)).toBe("start"));
    expect(find("nidhi-coach")).toBeNull();
    tap("save-start");
    expect(tid("start-error").textContent).toContain("at least one");
    type("start-amount-0", "50000"); type("start-amount-1", "1250");
    expect(tid("start-total").textContent).toBe("Total₹51,250");
    tap("save-start");

    // The page, counting from there.
    expect((await come("nidhi-coach")).textContent).toContain(LINES.done);
    expect(find("tour-count")).toBeNull();
    expect(find("tour-host")).toBeNull();
    expect(tid("hero-total").textContent).toContain("₹51,250");
    expect(mem.__all("money_accounts").map((a) => [a.id, a.openingBalance])).toEqual(expect.arrayContaining([["bank", 50000], ["cash", 1250]]));
    expect(document.body.textContent).not.toContain("Counting from now"); // she says it: one message, not two on top of each other
    expect(document.body.textContent).not.toContain("Somebody else");
    expect(said().at(-1)).toBe("done");
    expect(said().filter((l) => l === "done")).toHaveLength(1);
    tap("nidhi-talk");
    expect(her.start).toHaveBeenCalledWith("talk");
    await waitFor(() => expect(find("nidhi-coach")).toBeNull());
    expect(localStorage.getItem(WELCOMED)).toBe("1");

    first.unmount(); sessionStorage.clear(); her.say.mockClear();
    start();
    await come("lock");
    expect(find("tour-hello")).toBeNull();
    expect(said()).toEqual([]);
  });

  it("shows nothing of the money before the lock is chosen", async () => {
    accounts(); signedIn();
    start();
    await come("tour-hello");
    expect(find("tour-later")).toBeNull(); // there is a lock to choose
    expect(document.body.textContent).not.toMatch(/50,000|Petrol|₹/);
    tap("tour-start"); tap("tour-next");
    await come("lock-setup");
    expect(document.body.textContent).not.toMatch(/50,000|Petrol|₹/);
  });

  it("loaded again in the middle it goes on where it was; closed and opened, she greets once more", async () => {
    const first = start();
    await come("tour-hello");
    tap("tour-start"); tap("tour-next");
    first.unmount();
    const second = start();
    await waitFor(() => expect(tid("sign-in").dataset.guide).toBe("sign"));
    second.unmount(); sessionStorage.clear();
    start();
    await come("tour-hello");
  });

  it("a phone that refuses the microphone is told what still works, and goes on", async () => {
    accounts(); usedBefore(); sessionStorage.setItem("dts.money.tour", "1"); mic.answer = "denied";
    start();
    await come("tour-voice");
    tap("tour-mic");
    expect((await come("gate-error")).textContent).toContain("You can type to her");
    expect(localStorage.getItem("dts.money.nidhi.mic")).toBeNull();
    expect(tid("tour-mic").textContent).toBe("Continue");
    tap("tour-mic");
    await come("nidhi-coach");
  });
});

describe("the balances the count begins with", () => {
  const behind = () => document.querySelector(".mn-page")!.hasAttribute("data-behind");
  beforeEach(() => { usedBefore(); localStorage.setItem(WELCOMED, "page"); });

  it("“Not now” is the page, whose card opens the same rows on a sheet; the next opening asks again", async () => {
    const first = start();
    await come("tour-count");
    expect(behind()).toBe(true);
    tap("start-later");
    await waitFor(() => expect(find("tour-count")).toBeNull());
    expect(behind()).toBe(false);
    expect(document.querySelector(".mn-setup")!.textContent).toContain(LINES.start);
    tap("start-count");
    expect((await come("start-amount-0")).closest(".mn-sheet")).not.toBeNull();
    expect(find("tour-count")).toBeNull();
    first.unmount();
    start();
    await come("tour-count");
  });
  it("somebody else types them meanwhile: the page is there with them, and says so", async () => {
    start();
    await come("tour-count");
    act(() => balances());
    await waitFor(() => expect(find("tour-count")).toBeNull());
    expect(tid("hero-total").textContent).toContain("₹50,000");
    await waitFor(() => expect(document.body.textContent).toContain("Somebody else has typed them just now."));
  });
  it("looked up in the bank's app: the lock comes in between, and what was typed is still there", async () => {
    localStorage.setItem(LOCK, JSON.stringify({ way: "password" })); sessionStorage.setItem("dts.money.seen", String(NOW));
    const { safeToAutoApply } = await import("@/services/appUpdate");
    start();
    await come("tour-count");
    expect(safeToAutoApply()).toBe(true);
    type("start-amount-1", "1250");
    const sight = (state: "hidden" | "visible") => { Object.defineProperty(document, "visibilityState", { configurable: true, value: state }); act(() => { document.dispatchEvent(new Event("visibilitychange")); }); };
    sight("hidden"); vi.setSystemTime(NOW + 120_000); sight("visible");
    await come("lock");
    expect(find("tour-count")).toBeNull();
    expect(find("tour-host")).toBeNull();
    expect(safeToAutoApply()).toBe(false); // a new version waits as well
    type("unlock-password", "right"); tap("unlock-go");
    await come("tour-count");
    expect((tid("start-amount-1") as HTMLInputElement).value).toBe("1,250");
    expect((tid("start-amount-0") as HTMLInputElement).value).toBe("");
  });
  it("the server refuses them: her screen stays, says so, and keeps what was typed", async () => {
    start();
    await come("tour-count");
    type("start-amount-0", "50000");
    mem.__refuseWrites("money_accounts");
    tap("save-start");
    await waitFor(() => expect(find("start-error")).not.toBeNull());
    expect(find("tour-count")).not.toBeNull();
    expect((tid("start-amount-0") as HTMLInputElement).value).toBe("50,000");
    expect(find("nidhi-coach")).toBeNull();
  });
});

describe("somebody who has the app already", () => {
  it("meets her by name after the lock is open; what the phone has is not asked again", async () => {
    accounts(); usedBefore({ way: "password" });
    start();
    await come("lock");
    expect(find("tour-hello")).toBeNull();
    type("unlock-password", "right"); tap("unlock-go");
    await come("tour-hello");
    tap("tour-start");
    expect(tid("tour-hi").textContent).toContain("Nice to meet you, Anil");
    tap("tour-next");
    await come("tour-voice"); // the login, the lock and the alerts are there already
    tap("tour-no-mic");
    await come("nidhi-coach");
    expect(mic.asked).not.toHaveBeenCalled();
    tap("nidhi-coach-x");
    await waitFor(() => expect(find("nidhi-coach")).toBeNull());
    expect(localStorage.getItem(WELCOMED)).toBe("1");
  });
  it("in a hurry: “Not now” is the page, where she still shows her place", async () => {
    accounts(); usedBefore();
    start();
    await come("tour-hello");
    tap("tour-later");
    // The book has entries: she shows her place, and does not ask for the "first" one. Not a word aloud, now or later.
    expect((await come("nidhi-coach")).textContent).toBe("When you spend something, just tap this mic and say it.");
    expect(localStorage.getItem(WELCOMED)).toBe("page");
    expect(said()).toEqual([]);
  });
  it("what she says on the page is heard once on this phone, however often the app is opened; an entry ends it", async () => {
    usedBefore(); localStorage.setItem(WELCOMED, "page"); balances();
    const first = start();
    expect((await come("nidhi-coach")).textContent).toContain(LINES.done);
    await waitFor(() => expect(said()).toEqual(["done"]));
    first.unmount(); her.say.mockClear();
    start();
    await come("nidhi-coach");
    expect(said()).toEqual([]);
    her.hush.mockClear();
    tap("nidhi-coach-x");
    await waitFor(() => expect(find("nidhi-coach")).toBeNull());
    expect(her.hush).toHaveBeenCalled();
    expect(localStorage.getItem(WELCOMED)).toBe("1");
  });
  it("a tapped notification comes first; she receives them the next time", async () => {
    accounts(); usedBefore();
    const first = start("/money?entry=expense%23e1");
    await waitFor(() => expect(document.querySelector(".mn-sheet")?.textContent).toContain("Petrol"));
    expect(find("tour-hello")).toBeNull();
    expect(find("nidhi-coach")).toBeNull();
    first.unmount(); sessionStorage.clear();
    start();
    await come("tour-hello");
  });
  it("can see it again from the settings", async () => {
    accounts(); usedBefore(); localStorage.setItem(WELCOMED, "1");
    start("/money?entry=expense%23e1"); // also when a link had opened the app
    await waitFor(() => expect(document.querySelector(".mn-sheet")?.textContent).toContain("Petrol"));
    fireEvent.click([...document.querySelectorAll<HTMLElement>(".mn-sheet button")].find((x) => x.getAttribute("aria-label") === "Close")!);
    tap("me");
    fireEvent.click(await come("settings-welcome"));
    await come("tour-hello");
  });
  it("she is quiet the moment the app locks", async () => {
    accounts(); usedBefore({ way: "password" }); sessionStorage.setItem("dts.money.seen", String(NOW)); sessionStorage.setItem("dts.money.tour", "1");
    start();
    await come("tour-voice");
    her.hush.mockClear();
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" }); act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    vi.setSystemTime(NOW + 120_000);
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" }); act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    await come("lock");
    expect(her.hush).toHaveBeenCalled();
    expect(find("tour-voice")).toBeNull();
    expect(find("tour-host")).toBeNull();
  });
});

describe("without her part of the app", () => {
  it("everything opens as it always did", async () => {
    vi.resetModules();
    vi.doMock("@/money/Welcome", () => { throw new Error("Failed to fetch dynamically imported module"); });
    const { default: Again } = await import("@/money/MoneyApp");
    render(<MemoryRouter initialEntries={["/money"]}><Again /></MemoryRouter>);
    await come("sign-in");
    expect(tid("sign-in").dataset.guide).toBeUndefined();
    expect(localStorage.getItem(WELCOMED)).toBeNull(); // the next time perhaps
    vi.doUnmock("@/money/Welcome");
  });
});
