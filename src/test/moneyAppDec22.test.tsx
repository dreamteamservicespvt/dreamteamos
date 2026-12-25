process.env.TZ = "Asia/Kolkata";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { toText } from "@/utils/appLock";
import type { KeptNews, MoneyBell } from "@/utils/moneyNews";

/**
 * DTS Money (2026-12-22): the frame around Income & Expenses on the phone. Install, sign in once, the phone's lock, the alerts, the bell
 * and the settings. The page inside has its own tests; when the lock asks is in `appLockDec22`; the server's side is in `moneyApiDec22`.
 */
const login = vi.hoisted(() => ({
  user: null as { uid: string; email: string; getIdToken: () => Promise<string> } | null, watchers: new Set<(u: unknown) => void>(),
  passwords: {} as Record<string, string>, uids: {} as Record<string, string>, trouble: null as string | null,
}));
/** `silent`: it was asked and never answers (seen on iPhones). `first`: what happens on the phone before its answer. `hold`: it answers only then, called off or not. */
const phone = vi.hoisted(() => ({ can: false, knows: true, made: [] as string[], asked: 0, silent: false, first: null as (() => void) | null, hold: null as Promise<void> | null, stopped: 0 }));
const leaving = vi.hoisted(() => vi.fn());
const renew = vi.hoisted(() => vi.fn());

vi.mock("firebase/firestore", () => import("./memoryFirestore"));
vi.mock("firebase/auth", () => {
  const refuse = (code: string) => Promise.reject(Object.assign(new Error(code), { code }));
  const tell = () => login.watchers.forEach((w) => w(login.user));
  const check = (email: string, password: string) => login.trouble ? refuse(login.trouble) : login.passwords[email] === password ? null : refuse("auth/invalid-credential");
  return {
    onAuthStateChanged: (_: unknown, run: (u: unknown) => void) => { login.watchers.add(run); run(login.user); return () => login.watchers.delete(run); },
    signInWithEmailAndPassword: async (_: unknown, email: string, password: string) => {
      await check(email, password);
      login.user = { uid: login.uids[email], email, getIdToken: async () => "t" };
      tell();
      return { user: login.user };
    },
    signOut: async () => { leaving(); login.user = null; tell(); },
    EmailAuthProvider: { credential: (email: string, password: string) => ({ email, password }) },
    reauthenticateWithCredential: async (_: unknown, c: { email: string; password: string }) => { await check(c.email, c.password); },
  };
});
vi.mock("firebase/messaging", () => ({ getMessaging: () => ({}), getToken: async () => "phone-token", onMessage: () => () => {}, isSupported: async () => false, deleteToken: async () => true }));
vi.mock("@/services/firebase", () => ({ default: {}, db: {}, auth: { get currentUser() { return login.user; } } }));
vi.mock("@/services/moneyReceipt", () => ({ attachReceipt: vi.fn() }));
vi.mock("@/services/appUpdate", async (load) => ({ ...(await load<typeof import("@/services/appUpdate")>()), openNewVersion: renew }));
vi.stubEnv("VITE_FIREBASE_VAPID_KEY", "a-key");

// What a browser has and jsdom does not.
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
const heard = new Set<(e: MessageEvent) => void>();
/** The phone's own ear for news: once it is closed, nothing that is sent arrives. */
const deaf = vi.fn(async () => true);
const registration = { getNotifications: async () => [], pushManager: { getSubscription: async () => ({ unsubscribe: deaf }) } };
Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: {
  register: vi.fn(async () => registration), ready: Promise.resolve(registration), getRegistration: async () => registration,
  addEventListener: (_: string, run: (e: MessageEvent) => void) => heard.add(run), removeEventListener: (_: string, run: (e: MessageEvent) => void) => heard.delete(run),
} });
(window as unknown as Record<string, unknown>).PushManager = class {};
const alerts = { permission: "default", requestPermission: vi.fn(async () => { alerts.permission = "granted"; return "granted"; }) };
Object.defineProperty(window, "Notification", { configurable: true, value: alerts });
(window as unknown as Record<string, unknown>).PublicKeyCredential = { isUserVerifyingPlatformAuthenticatorAvailable: async () => phone.can };

/** The phone's answer to a question, as WebAuthn gives it. */
async function says(type: string, challenge: Uint8Array) {
  phone.asked += 1;
  phone.first?.();
  if (phone.hold) await phone.hold;
  if (!phone.knows) throw new DOMException("no", "NotAllowedError");
  const data = new Uint8Array(37);
  data.set(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(location.hostname))));
  data[32] = 5;
  const said = new TextEncoder().encode(JSON.stringify({ type, challenge: toText(challenge), origin: location.origin }));
  return { clientDataJSON: said.buffer.slice(said.byteOffset, said.byteOffset + said.byteLength), authenticatorData: data.buffer, getAuthenticatorData: () => data.buffer };
}
Object.defineProperty(navigator, "credentials", { configurable: true, value: {
  create: async ({ publicKey }: { publicKey: { challenge: Uint8Array } }) => { const response = await says("webauthn.create", publicKey.challenge); const rawId = new Uint8Array([1, 2, 3, phone.made.length]); phone.made.push(toText(rawId)); return { id: toText(rawId), rawId: rawId.buffer, response }; },
  get: async ({ publicKey, signal }: { publicKey: { challenge: Uint8Array; allowCredentials: { id: Uint8Array }[] }; signal: AbortSignal }) => {
    signal.addEventListener("abort", () => { phone.stopped += 1; });
    if (phone.silent) { phone.asked += 1; await new Promise((_, no) => signal.addEventListener("abort", () => no(new DOMException("called off", "AbortError")))); }
    return { id: toText(publicKey.allowCredentials[0].id), response: await says("webauthn.get", publicKey.challenge) };
  },
} });

const mem = await import("./memoryFirestore");
const { default: MoneyApp } = await import("@/money/MoneyApp");
const { useAuthStore } = await import("@/store/authStore");
const { __resetUpdateStateForTests } = await import("@/services/appUpdate");

const find = (name: string) => document.querySelector<HTMLElement>(`[data-test="${name}"]`);
const tid = (name: string) => { const el = find(name); if (!el) throw new Error(`no [data-test=${name}]`); return el; };
const come = (name: string) => waitFor(() => tid(name));
const gone = (name: string) => waitFor(() => expect(find(name)).toBeNull());
const tap = (name: string) => fireEvent.click(tid(name));
const type = (name: string, value: string) => fireEvent.change(tid(name), { target: { value } });
/** The first screen of the lock, and a PIN typed two times. */
const pinTwice = async () => { tap("lock-start"); await come("step-pin"); for (const d of "27182718") { tap(`pin-${d}`); await act(async () => {}); } };
const problem = () => tid("gate-error").textContent;
const choose = (words: string) => { const b = [...document.querySelectorAll<HTMLElement>(".mn-alert button")].find((x) => x.textContent === words); if (!b) throw new Error(`no button ${words}`); fireEvent.click(b); };

const LOCK = "dts.money.lock.boss", ASKED = "dts.money.askedPush";
const NOW = Date.parse("2026-12-22T06:00:00.000Z");
let address = "";
const Where = () => { const at = useLocation(); address = at.pathname + at.search; return null; };
const start = (to = "/money") => render(<MemoryRouter initialEntries={[to]}><Where /><MoneyApp /></MemoryRouter>);
/** Out of sight and back again, as the phone tells it. */
const sight = (state: "hidden" | "visible") => { Object.defineProperty(document, "visibilityState", { configurable: true, value: state }); act(() => { document.dispatchEvent(new Event("visibilitychange")); }); };
/** What the server says is the newest version. */
const deployed = (buildId: string) => vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(String(url).startsWith("/version.json") ? JSON.stringify({ buildId }) : "{}", { status: 200 })));
const signedIn = (uid = "boss", email = "boss@dts.in") => { login.user = { uid, email, getIdToken: async () => "t" }; };
/** Past the questions of the first day. */
const settled = (lock: object = { way: "off" }) => { signedIn(); localStorage.setItem(LOCK, JSON.stringify(lock)); localStorage.setItem(ASKED, "1"); };
/** The person's own document, as the server and this phone write into it. */
const mine = () => mem.__read("notification_state/boss") as MoneyBell & { clearedUpTo?: number } | undefined;
const row = (over: Partial<KeptNews> = {}, agoMs = 60_000) => {
  const id = `n_${agoMs}`;
  mem.__seed("notification_state/boss", { ...mine(), moneyNews: { ...mine()?.moneyNews, [id]: { type: "money_added", title: "₹500 spent · Travel", body: "Petrol · added by Govardhan", at: Date.now() - agoMs, what: "expense", category: "Travel", key: "expense#e1", ...over } } });
  return id;
};
/** The book is drawn and its figures are there. */
const book = () => waitFor(() => { expect(tid("hero")).not.toHaveAttribute("aria-busy"); });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  localStorage.clear(); sessionStorage.clear(); mem.__reset(); localStorage.setItem("dts.money.askedMore", "1"); // the easy ways: `appPinDec24`
  heard.clear(); vi.clearAllMocks(); __resetUpdateStateForTests();
  localStorage.setItem("dts.money.welcomed", "1"); // Nidhi's welcome is over: `moneyTourDec23`
  Object.assign(login, { user: null, trouble: null, passwords: { "boss@dts.in": "right", "ravi@dts.in": "right", "off@dts.in": "right", "ghost@dts.in": "right" }, uids: { "boss@dts.in": "boss", "ravi@dts.in": "ravi", "off@dts.in": "off", "ghost@dts.in": "ghost" } });
  login.watchers.clear();
  Object.assign(phone, { can: false, knows: true, made: [], asked: 0, silent: false, first: null, hold: null, stopped: 0 });
  alerts.permission = "default";
  useAuthStore.setState({ user: null, loading: true });
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
  mem.__seed("users/boss", { name: "Anil Kumar", email: "boss@dts.in", role: "tech_admin", isActive: true });
  mem.__seed("users/ravi", { name: "Ravi", email: "ravi@dts.in", role: "sales_member", isActive: true });
  mem.__seed("users/off", { name: "Old", email: "off@dts.in", role: "sales_admin", isActive: false });
  mem.__seed("money_accounts/dts", { name: "DTS", kind: "bank", openingBalance: 50000, openingDate: "2026-12-20", salesLand: true, archived: false, order: 1 });
  mem.__seed("expenses/e1", { date: "2026-12-22", category: "Travel", description: "Petrol", amount: 500, accountId: "dts", addedBy: "gov" });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); delete (document as { visibilityState?: string }).visibilityState; });

describe("signing in", () => {
  const go = (email: string, password: string) => { type("email", email); type("password", password); tap("sign-in-go"); };
  it("says in plain words what is wrong, and lets the person try again", async () => {
    start();
    await come("sign-in");
    tap("sign-in-go");
    expect(problem()).toBe("Type the email and the password.");
    go("boss@dts.in", "wrong");
    await waitFor(() => expect(problem()).toBe("The email or the password is wrong."));
    login.trouble = "auth/network-request-failed";
    go("boss@dts.in", "right");
    await waitFor(() => expect(problem()).toContain("No internet"));
    login.trouble = "auth/too-many-requests";
    go("boss@dts.in", "right ");
    await waitFor(() => expect(problem()).toContain("Too many tries"));
    login.trouble = null;
    go(" boss@dts.in ", "right");
    await come("lock-setup");
  });
  it("tells a login without a profile, and one that is switched off", async () => {
    start();
    await come("sign-in");
    go("ghost@dts.in", "right");
    await waitFor(() => expect(problem()).toContain("no DTS profile"));
    go("off@dts.in", "right");
    await waitFor(() => expect(problem()).toContain("switched off"));
    expect(find("hero")).toBeNull();
  });
  it("shows nothing to a login that does not keep the book, and lets it out", async () => {
    signedIn("ravi", "ravi@dts.in");
    start();
    await come("not-for-you");
    expect(tid("not-for-you").textContent).toContain("ravi@dts.in");
    expect(find("hero")).toBeNull();
    fireEvent.click([...document.querySelectorAll("button")].find((b) => b.textContent === "Sign out")!);
    await waitFor(() => choose("Sign out"));
    await waitFor(() => expect(leaving).toHaveBeenCalled());
  });
});

describe("the first time", () => {
  it("asks for the lock, then for the alerts, each once, and then shows the book", async () => {
    signedIn(); phone.can = true;
    const first = start();
    await come("lock-start");
    await pinTwice();
    await come("lock-phone");
    tap("lock-phone");
    await come("ask-push");
    expect(JSON.parse(localStorage.getItem(LOCK)!)).toEqual({ way: "phone", key: phone.made[0] });
    tap("ask-push-yes");
    await book();
    expect(alerts.requestPermission).toHaveBeenCalledTimes(1);
    expect(Object.values(mine()!.moneyPhones!)).toEqual([{ token: "phone-token", platform: "computer", seenAt: NOW }]);
    expect(document.body.textContent).toContain("Petrol");
    // Opened again: only the lock is asked for.
    first.unmount(); sessionStorage.clear();
    start();
    await book();
    expect(find("ask-push")).toBeNull();
    expect(find("lock-setup")).toBeNull();
  });
  it("keeps nothing when the phone did not recognise anybody", async () => {
    signedIn(); phone.can = true; phone.knows = false;
    start();
    await come("lock-start");
    await pinTwice();
    await come("lock-phone");
    tap("lock-phone");
    await waitFor(() => expect(problem()).toContain("That did not work"));
    expect(localStorage.getItem(LOCK)).toBeNull();
    tap("step-later");
    await come("ask-push");
    expect(JSON.parse(localStorage.getItem(LOCK)!)).toEqual({ way: "password" });
    tap("ask-push-no");
    await book();
    expect(alerts.requestPermission).not.toHaveBeenCalled();
  });
  it("one phone is one place on the person's list, also when it was given a new token", async () => {
    settled(); alerts.permission = "granted";
    localStorage.setItem("dts_device_id", "this-phone");
    const other = { token: "other", platform: "iphone", seenAt: 5 };
    mem.__seed("notification_state/boss", { clearedUpTo: 7, moneyPhones: { "this-phone": { token: "old-token", platform: "android", seenAt: 4 }, "another-phone": other } });
    start();
    await book();
    await waitFor(() => expect(mine()!.moneyPhones).toEqual({ "this-phone": { token: "phone-token", platform: "computer", seenAt: NOW }, "another-phone": other }));
    expect(mine()!.clearedUpTo).toBe(7); // DTS-OS's own part of that document
  });
});

describe("the lock", () => {
  it("opens with the DTS password only", async () => {
    settled({ way: "password" });
    start();
    await come("lock");
    tap("unlock-go");
    expect(problem()).toBe("Type the password.");
    type("unlock-password", "wrong"); tap("unlock-go");
    await waitFor(() => expect(problem()).toBe("That is not the password."));
    expect(find("lock")).not.toBeNull();
    type("unlock-password", "right"); tap("unlock-go");
    await gone("lock");
  });
  it("asks the phone at once; refused twice it says so, and the password makes a new key", async () => {
    settled({ way: "phone", key: "AQIDCQ" }); phone.knows = false; phone.can = true;
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    start();
    await come("lock");
    await waitFor(() => { expect(phone.asked).toBe(1); expect(tid("unlock").textContent).toBe("Unlock"); });
    expect(find("gate-error")).toBeNull(); // the first no is most often somebody who touched beside it
    tap("unlock");
    await waitFor(() => expect(problem()).toContain("Not opened"));
    phone.knows = true;
    tap("unlock-other");
    type("unlock-password", "right"); tap("unlock-go");
    await gone("lock");
    expect(JSON.parse(localStorage.getItem(LOCK)!).key).toBe(phone.made[0]);
  });
  it("shows no news over it, asks again after it was away, and not before", async () => {
    settled({ way: "password" });
    start();
    await come("lock");
    row({ title: "Seen by nobody" }, 1000);
    await act(async () => {});
    expect(find("banner")).toBeNull();
    type("unlock-password", "right"); tap("unlock-go");
    await gone("lock");
    sight("hidden"); vi.setSystemTime(Date.now() + 30_000); sight("visible");
    expect(find("lock")).toBeNull();
    sight("hidden"); vi.setSystemTime(Date.now() + 61_000); sight("visible");
    await come("lock");
  });
  it("a phone that never answers holds nothing up: it can be asked again, and the password opens", async () => {
    settled({ way: "phone", key: "AQIDCQ" }); phone.can = true; phone.silent = true;
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    start();
    await come("lock");
    await waitFor(() => expect(phone.asked).toBe(1));
    expect(tid("unlock").textContent).toContain("Waiting");
    tap("unlock"); // the same tap twice is one question
    expect(phone.asked).toBe(1);
    vi.setSystemTime(Date.now() + 5000);
    tap("unlock");
    await waitFor(() => expect(phone.asked).toBe(2));
    expect(phone.stopped).toBe(1);
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(tid("unlock").textContent).toContain("Waiting"); // the first question's "called off" is no answer to the second
    tap("unlock-other");
    expect(phone.stopped).toBe(2);
    expect(tid("unlock-go")).not.toBeDisabled();
    type("unlock-password", "right"); tap("unlock-go");
    await gone("lock");
  });
  it("what the phone says after another way was chosen counts for nothing", async () => {
    let answer = () => {};
    phone.can = true; phone.hold = new Promise<void>((done) => { answer = done; });
    signedIn(); localStorage.setItem(ASKED, "1");
    start();
    await come("lock-start");
    await pinTwice();
    await come("lock-phone");
    tap("lock-phone");
    tap("step-later");
    await book();
    answer();
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(phone.asked).toBe(1);
    expect(JSON.parse(localStorage.getItem(LOCK)!)).toEqual({ way: "password" });

    const { openWithPhone, stopAsking } = await import("@/money/lock");
    phone.hold = new Promise<void>((done) => { answer = done; });
    const said = openWithPhone("AQIDCQ");
    stopAsking(); answer();
    expect(await said).toBe(false);
    phone.hold = null;
    expect(await openWithPhone("AQIDCQ")).toBe(true);
  });
  it("from the password back to the phone: asked in the same tap", async () => {
    settled({ way: "phone", key: "AQIDCQ" }); phone.can = true; phone.silent = true;
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    start();
    await come("lock");
    await waitFor(() => expect(phone.asked).toBe(1));
    tap("unlock-other");
    phone.silent = false;
    tap("unlock-other");
    await gone("lock");
    expect(phone.asked).toBe(2);
  });
  it("the phone's PIN screen takes the app out of sight for a moment: that is not leaving it", async () => {
    settled({ way: "phone", key: "AQIDCQ" }); localStorage.setItem("dts.money.lockAfter", "0"); // "At once"
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    phone.first = () => sight("hidden");
    start();
    await gone("lock");
    vi.setSystemTime(Date.now() + 400); sight("visible");
    expect(find("lock")).toBeNull();
    phone.first = null; phone.silent = true;
    vi.setSystemTime(Date.now() + 60_000); sight("hidden"); sight("visible");
    await come("lock");
  });
  it("opened over the PIN screen, the time away counts from then: ten seconds are nothing, hours lock it", async () => {
    settled({ way: "phone", key: "AQIDCQ" });
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    phone.first = () => sight("hidden");
    const { unmount } = start();
    await gone("lock");
    phone.first = null; phone.silent = true;
    vi.setSystemTime(Date.now() + 10_000); sight("visible"); // a call came in between
    expect(find("lock")).toBeNull();
    unmount(); sessionStorage.clear(); phone.silent = false; phone.first = () => sight("hidden");
    start();
    await gone("lock");
    phone.first = null; phone.silent = true;
    vi.setSystemTime(Date.now() + 3 * 3_600_000); sight("visible"); // never looked at
    await come("lock");
  });
  it("what the app was asking is answered no when it locks; what the page was asking waits under the lock", async () => {
    settled({ way: "password" });
    const unlock = async () => { type("unlock-password", "right"); tap("unlock-go"); await gone("lock"); };
    const awayLong = async () => { sight("hidden"); vi.setSystemTime(Date.now() + 120_000); sight("visible"); await come("lock"); };
    start("/money?entry=expense%23e1");
    await come("lock");
    await unlock();
    await book();
    fireEvent.click(await come("detail-delete"));
    await waitFor(() => expect(document.querySelector(".mn-alert")?.textContent).toContain("Delete this expense?"));
    await awayLong();
    expect(Number(document.querySelector<HTMLElement>(".mn-alert-wrap")!.style.zIndex)).toBeLessThan(200); // the lock's own (money/app.css)
    await unlock();
    choose("Cancel");
    await waitFor(() => expect(document.querySelector(".mn-alert")).toBeNull());
    expect(mem.__read("expenses/e1")).toBeTruthy();
    fireEvent.click([...document.querySelectorAll<HTMLElement>(".mn-sheet button")].find((x) => x.getAttribute("aria-label") === "Close")!);

    tap("me");
    fireEvent.click(await come("sign-out"));
    await waitFor(() => expect(document.querySelector(".mn-alert")?.textContent).toContain("Sign out?"));
    await awayLong();
    await waitFor(() => expect(document.querySelector(".mn-alert")).toBeNull());
    expect(leaving).not.toHaveBeenCalled();
    // From the lock itself it can be asked, and lies over it.
    tap("lock-sign-out");
    await waitFor(() => expect(Number(document.querySelector<HTMLElement>(".mn-alert-wrap")!.style.zIndex)).toBeGreaterThan(200));
  });
});

describe("whom the phone rings for", () => {
  it("goes on the list when its owner opens the app, not when somebody who found it starts it", async () => {
    settled({ way: "password" }); alerts.permission = "granted";
    start();
    await come("lock");
    await act(async () => {});
    expect(mine()?.moneyPhones).toBeUndefined();
    type("unlock-password", "right"); tap("unlock-go");
    await gone("lock");
    await waitFor(() => expect(Object.keys(mine()?.moneyPhones ?? {})).toHaveLength(1));
  });
  it("is offered to somebody who has opened the lock, and to nobody before that", async () => {
    signedIn(); localStorage.setItem(LOCK, JSON.stringify({ way: "password" }));
    start();
    await come("lock");
    expect(find("ask-push")).toBeNull();
    type("unlock-password", "right"); tap("unlock-go");
    await come("ask-push");
    tap("ask-push-no");
    await book();
  });
  it("signed out elsewhere (a new password), it stops listening by itself", async () => {
    settled(); alerts.permission = "granted";
    start();
    await book();
    expect(deaf).not.toHaveBeenCalled();
    act(() => { login.user = null; login.watchers.forEach((w) => w(null)); });
    await come("sign-in");
    await waitFor(() => expect(deaf).toHaveBeenCalled());
  });
  it("“Not now” works while the phone's own question is still open", async () => {
    signedIn(); localStorage.setItem(LOCK, JSON.stringify({ way: "off" }));
    alerts.requestPermission.mockImplementationOnce(() => new Promise(() => {}));
    start();
    await come("ask-push");
    tap("ask-push-yes");
    await waitFor(() => expect(tid("ask-push-yes")).toBeDisabled());
    tap("ask-push-no");
    await book();
  });
});

describe("a new version", () => {
  it("is taken behind the lock or in the background, once, and never under somebody's fingers", async () => {
    settled({ way: "password" });
    start();
    await come("lock");
    type("unlock-password", "rig"); // half a password
    deployed("next");
    sight("visible"); // looks for a new version
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(renew).not.toHaveBeenCalled();
    type("unlock-password", "right"); tap("unlock-go");
    await gone("lock");
    await act(async () => {});
    expect(renew).not.toHaveBeenCalled(); // somebody is at it
    tap("add-expense");
    await come("amount");
    sight("hidden");
    expect(renew).not.toHaveBeenCalled(); // a form is open
    sight("visible");
    fireEvent.click([...document.querySelectorAll<HTMLElement>(".mn-sheet button")].find((x) => x.getAttribute("aria-label") === "Close")!);
    await waitFor(() => expect(document.querySelector(".mn-sheet")).toBeNull());
    sight("hidden");
    expect(renew).toHaveBeenCalledTimes(1);
    sight("visible"); sight("hidden"); // the old page came back, because the internet was slow: not round and round
    expect(renew).toHaveBeenCalledTimes(1);
  });
});

it("a new version waits while the phone is asking who holds it", async () => {
  settled({ way: "phone", key: "AQIDCQ" }); phone.can = true; phone.silent = true;
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  start();
  await come("lock");
  await waitFor(() => expect(phone.asked).toBe(1));
  deployed("later");
  sight("visible");
  await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
  expect(renew).not.toHaveBeenCalled();
  tap("unlock-other"); // the question is called off, and nothing is typed yet
  sight("visible");
  await waitFor(() => expect(renew).toHaveBeenCalledTimes(1));
});

it("stands at its own address, whatever way it was opened, and keeps what a link asked for", async () => {
  settled();
  start("/money/install?keep=1");
  await book();
  expect(address).toBe("/money?keep=1");
});

describe("the bell", () => {
  it("counts what is new, shows it, and marks it read on every phone of this person", async () => {
    settled();
    row(); row({ title: "The day", type: "money_evening", body: "In ₹0 · out ₹500", what: undefined, category: undefined, key: undefined }, 3_600_000);
    row({ title: "Read before", read: true }, 7_200_000);
    mem.__seed("notifications/os_1", { userId: "boss", type: "order", title: "Not about money", read: false });
    start();
    await book();
    await waitFor(() => expect(tid("bell")).toHaveAttribute("aria-label", "Notifications, 2 new"));
    tap("bell");
    await come("news");
    const shown = [...document.querySelectorAll('[data-test="news"]')].map((n) => n.textContent);
    expect(shown).toHaveLength(3);
    expect(shown[0]).toContain("₹500 spent · Travel");
    expect(shown[0]).toContain("New");
    expect(shown[2]).not.toContain("New");
    expect(shown.join()).not.toContain("Not about money");
    await waitFor(() => expect(tid("bell")).toHaveAttribute("aria-label", "Notifications"));
    expect(Object.values(mine()!.moneyNews!).map((n) => [n.title, n.read])).toEqual([["₹500 spent · Travel", true], ["The day", true], ["Read before", true]]);
    expect(mem.__read("notifications/os_1")?.read).toBe(false);
  });
  it("a tap on it opens the entry it is about", async () => {
    settled();
    row();
    start();
    await book();
    tap("bell");
    fireEvent.click(await come("news"));
    // The entry's own sheet, not the list of news, which names it too.
    await waitFor(() => expect([...document.querySelectorAll(".mn-sheet")].some((x) => x.textContent!.includes("Petrol") && !x.textContent!.includes("added by Govardhan"))).toBe(true));
  });
  it("news of this moment drops in from above, one's own does not", async () => {
    settled();
    start();
    await book();
    await waitFor(() => expect(tid("bell")).toBeTruthy());
    act(() => { row({ title: "My own", own: true }, 500); });
    expect(find("banner")).toBeNull();
    act(() => { row({ title: "From long ago" }, 600_000); });
    expect(find("banner")).toBeNull();
    act(() => { row({}, 1000); });
    await come("banner");
    expect(tid("banner").textContent).toContain("added by Govardhan");
  });
  it("a tap on it does not close a form that is being filled in: the entry opens after it", async () => {
    settled();
    start();
    await book();
    tap("add-expense");
    fireEvent.change(await come("amount"), { target: { value: "75" } });
    act(() => { row({}, 1000); });
    const banner = await come("banner");
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); }); // the sheet listens for taps beside it a moment after it opened
    fireEvent.pointerDown(banner); fireEvent.click(banner);
    await waitFor(() => expect(find("banner")).toBeNull());
    expect((tid("amount") as HTMLInputElement).value).toBe("75");
    fireEvent.click([...document.querySelectorAll<HTMLElement>(".mn-sheet button")].find((x) => x.getAttribute("aria-label") === "Close")!);
    await waitFor(() => expect(document.querySelector(".mn-sheet")?.textContent).toContain("Petrol"));
  });
  it("answers the worker, so the phone does not ring for what is on the screen", async () => {
    settled();
    start();
    await book();
    const answer = vi.fn();
    act(() => { heard.forEach((run) => run({ data: { news: { id: "x1", type: "money_added", title: "Told by the phone", body: "₹90", own: "0", link: "/money?entry=expense%23e1" } }, ports: [{ postMessage: answer }] } as unknown as MessageEvent)); });
    expect(answer).toHaveBeenCalledWith("shown");
    expect((await come("banner")).textContent).toContain("Told by the phone");
  });
});

describe("the settings", () => {
  it("each kind of news can be switched off for this person", async () => {
    settled();
    start();
    await book();
    tap("me");
    expect((await come("rings")).textContent).toContain("Everything");
    expect(find("ring-entries")).toBeNull(); // chosen once, so behind one row
    tap("rings");
    const others = await come("ring-entries") as HTMLInputElement;
    expect(others.checked).toBe(true);
    fireEvent.click(others);
    await waitFor(() => expect(mem.__read("users/boss")?.moneyNotify).toMatchObject({ entries: false }));
    await waitFor(() => expect((tid("ring-entries") as HTMLInputElement).checked).toBe(false));
    fireEvent.click(tid("ring-evening")); fireEvent.click(tid("ring-reminders"));
    await waitFor(() => expect(mem.__read("users/boss")?.moneyNotify).toMatchObject({ entries: false, evening: false, reminders: false }));
    await waitFor(() => expect(tid("rings").textContent).toContain("3 of 6"));
  });
  // The test's own device is a computer, so it is the browser's settings that are named; on a phone it says "the phone's".
  it("a device that does not let the app ring says so above the switches; they stay usable for this person's other phone", async () => {
    settled(); alerts.permission = "denied";
    start();
    await book();
    tap("me");
    expect((await come("push-blocked")).textContent).toContain("switched off for this app in the browser's own settings");
    tap("rings");
    expect(tid("ring-entries").closest("[data-mute]")).not.toBeNull();
    expect(find("push-on") ?? find("push-test")).toBeNull();
    fireEvent.click(tid("ring-entries"));
    await waitFor(() => expect(mem.__read("users/boss")?.moneyNotify).toMatchObject({ entries: false }));
  });
  it("the lock is chosen and used from there", async () => {
    settled();
    start();
    await book();
    tap("me");
    await come("lock-way-password");
    expect(find("lock-now")).toBeNull();
    expect(find("lock-way-phone")).toBeNull(); // this computer has no check of its own
    tap("lock-way-password");
    await come("lock-now");
    fireEvent.change(tid("lock-after"), { target: { value: "15" } });
    expect(localStorage.getItem("dts.money.lockAfter")).toBe("15");
    tap("lock-now");
    await come("lock");
    await gone("lock-now");
  });
  it("the look is chosen there too, for this app alone", async () => {
    settled();
    start();
    await book();
    tap("me");
    await come("look-dark");
    tap("look-dark");
    expect(document.documentElement.dataset.mn).toBe("dark");
    expect(localStorage.getItem("dts.money.theme")).toBe("dark");
    tap("look-auto");
    expect(localStorage.getItem("dts.money.theme")).toBe("auto");
  });
  it("signing out asks first, stops the ringing and forgets the lock", async () => {
    settled({ way: "off" }); alerts.permission = "granted";
    start();
    await book();
    await waitFor(() => expect(Object.keys(mine()?.moneyPhones ?? {})).toHaveLength(1));
    tap("me");
    await come("sign-out");
    tap("sign-out");
    await waitFor(() => choose("Cancel"));
    await waitFor(() => expect(document.querySelector(".mn-alert")).toBeNull());
    expect(leaving).not.toHaveBeenCalled();
    expect(deaf).not.toHaveBeenCalled();
    tap("sign-out");
    await waitFor(() => choose("Sign out"));
    await waitFor(() => expect(leaving).toHaveBeenCalled());
    expect(mine()!.moneyPhones).toEqual({});
    expect(deaf).toHaveBeenCalled(); // the phone itself, which needs no internet
    expect(localStorage.getItem(LOCK)).toBeNull();
  });
});

describe("My details", () => {
  it("signed out from elsewhere (a lost phone): the keys leave this phone too", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(String(url) === "/api/money" ? JSON.stringify({ ok: true, key: Buffer.alloc(32, 7).toString("base64") }) : "{}", { status: 200 })));
    const asks = () => vi.mocked(fetch).mock.calls.filter(([u]) => String(u) === "/api/money").length;
    const look = async () => { start(); await book(); tap("my-details"); await waitFor(() => expect(document.querySelector(".md-tile-open")).toBeTruthy()); };
    settled(); start(); await book(); tap("my-details"); await come("way-type"); tap("way-type"); await come("field-number");
    type("field-name", "ANIL KUMAR"); type("field-number", "195145475277"); type("field-ifsc", "UBIN0204056"); tap("detail-save"); await come("detail-add");
    expect(asks()).toBe(1); cleanup(); await look(); expect(asks()).toBe(1);
    act(() => { login.user = null; login.watchers.forEach((w) => w(null)); }); await waitFor(() => expect(find("hero")).toBeNull()); cleanup();
    signedIn(); await look(); expect(asks()).toBe(2);
  });
  it("opens from the home page and from its own address", async () => {
    settled(); start(); await book(); tap("my-details"); await come("way-type");
    cleanup(); start("/money?do=details"); await book(); await come("way-type");
    expect(address).not.toContain("do=details");
  });
  it("a full number asks who it is when the last proof is older than a minute; Not now shows nothing", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(String(url) === "/api/money" ? JSON.stringify({ ok: true, key: Buffer.alloc(32, 7).toString("base64") }) : "{}", { status: 200 })));
    signedIn(); localStorage.setItem(ASKED, "1"); start(); await come("lock-start"); await pinTwice();
    await waitFor(() => { const skip = [...document.querySelectorAll<HTMLElement>("button")].find((b) => /^(Not now|Later|Skip)/.test(b.textContent ?? "")); if (skip) fireEvent.click(skip); tid("my-details"); });
    tap("my-details"); await come("way-type"); tap("way-type"); await come("field-number");
    type("field-name", "ANIL KUMAR"); type("field-number", "195145475277"); type("field-ifsc", "UBIN0204056"); tap("detail-save"); await come("detail-add");
    const tile = await waitFor(() => { const t = document.querySelector<HTMLElement>(".md-tile-open"); if (!t) throw new Error("no tile"); return t; });
    fireEvent.click(tile); await come("detail-eye");
    vi.setSystemTime(NOW + 120_000);
    tap("detail-eye"); await waitFor(() => expect(document.querySelector("[data-lock]")).toBeTruthy());
    tap("lock-sign-out"); await waitFor(() => expect(document.querySelector("[data-lock]")).toBeNull());
    expect(leaving).not.toHaveBeenCalled(); expect(tid("detail-main").textContent).not.toMatch(/1951/);
    tap("detail-eye"); await come("pin-2"); for (const d of "2718") { tap(`pin-${d}`); await act(async () => {}); }
    await waitFor(() => expect(tid("detail-main").textContent!.replace(/\s/g, "")).toContain("195145475277"));
  });
});
