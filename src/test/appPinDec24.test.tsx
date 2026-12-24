import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The PIN of DTS Money, and the lock on which the face, the finger and the PIN stand together (owner, 2026-12-24: "whichever works opens it").
 * The camera and the phone's question are played here; the face alone is `faceLockDec23`, the whole app `moneyAppDec22`.
 */
const h = vi.hoisted(() => ({ can: true, allowed: false, answer: null as null | ((yes: boolean) => void), asked: 0, stopped: 0, runs: [] as { end: (e: string) => void; signal: AbortSignal }[] }));
vi.mock("@/money/face", () => {
  const key = (uid: string) => `face.${uid}`;
  return {
    hasCamera: () => true, cameraAllowed: async () => h.allowed, knowsFace: (uid: string) => !!localStorage.getItem(key(uid)), faceOpens: (uid: string) => localStorage.getItem(key(uid)) === "1",
    faceTrusted: vi.fn(), forgetFace: (uid: string) => localStorage.removeItem(key(uid)), warmFace: vi.fn(), isLooking: () => false,
    checkFace: (ask: { signal: AbortSignal }) => new Promise((end) => h.runs.push({ end: end as never, signal: ask.signal })),
    learnFace: (ask: { uid: string; signal: AbortSignal }) => new Promise((end) => h.runs.push({ end: (e) => { if (e === "yes") localStorage.setItem(key(ask.uid), "1"); end(e); }, signal: ask.signal })),
  };
});
vi.mock("@/money/device", async (load) => ({ ...(await load<object>()), isPhone: true, isApple: false, ownCheck: "your phone's lock" }));
vi.mock("@/money/lock", async () => {
  const { forgetPin } = await vi.importActual<typeof import("@/money/pin")>("@/money/pin");
  const read = (uid: string) => JSON.parse(localStorage.getItem(`lock.${uid}`) ?? "null");
  return {
    readLock: read, keepLock: (uid: string, l: unknown) => { localStorage.setItem(`lock.${uid}`, JSON.stringify(l)); if (!l) forgetPin(uid); },
    phoneCanCheck: async () => h.can, stopAsking: () => { h.stopped += 1; },
    openWithPhone: () => { h.asked += 1; return new Promise((yes) => { h.answer = yes; }); },
    setPhoneLock: async (who: { uid: string }) => { localStorage.setItem(`lock.${who.uid}`, JSON.stringify({ way: "phone", key: "new" })); return true; },
    openWithPassword: async (p: string) => (p === "right" ? null : "That is not the password."),
  };
});

const { isEasyPin, isPin, makePin, fitsPin, readPin, pinTriesLeft, PIN_TRIES } = await import("@/utils/appPin");
const { knowsPin, pinTries, setPin, tryPin } = await import("@/money/pin");
const { Lock, LockSetup } = await import("@/money/LockScreen");
const { LockMore, missingWays } = await import("@/money/LockSteps");
const { PinRow } = await import("@/money/Settings");

const who = { uid: "boss", name: "Anil Kumar", email: "boss@dts.in" };
const find = (name: string) => document.querySelector<HTMLElement>(`[data-test="${name}"]`);
const come = (name: string) => waitFor(() => { const el = find(name); if (!el) throw new Error(`no ${name}`); return el; });
const tap = (name: string) => fireEvent.click(find(name)!);
const digits = async (pin: string) => { for (const d of pin) { tap(`pin-${d}`); await act(async () => {}); } };
const calls = { open: vi.fn(), again: vi.fn(), out: vi.fn(), choose: vi.fn(), phone: vi.fn() };

beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); Object.assign(h, { can: true, allowed: false, answer: null, asked: 0, stopped: 0, runs: [] }); vi.spyOn(document, "hasFocus").mockReturnValue(true); });
afterEach(cleanup);

describe("the PIN itself", () => {
  it("is four digits, and not one anybody would try first", () => {
    expect([isPin("2718"), isPin("271"), isPin("27180"), isPin("27a8")]).toEqual([true, false, false, false]);
    expect(["0000", "7777", "1234", "4321", "6789", "1212", "4545"].every(isEasyPin)).toBe(true);
    expect(["2718", "1357", "1243", "2580", "9081"].some(isEasyPin)).toBe(false);
  });
  it("is kept as a salted hash: two people with the same PIN have nothing in common", async () => {
    const a = await makePin("2718", 10), b = await makePin("2718", 10);
    expect(a.hash).not.toBe(b.hash);
    expect(JSON.stringify(a)).not.toContain("2718");
    expect([await fitsPin(a, "2718"), await fitsPin(a, "2719"), await fitsPin(a, "")]).toEqual([true, false, false]);
  });
  it("what cannot be read opens nothing, and a lost count is a closed way", async () => {
    for (const raw of [null, "", "{", "[]", '{"salt":"x","hash":"y"}']) expect(readPin(raw)).toBeNull();
    const { misses: _, ...rest } = await makePin("2718", 10);
    expect(pinTriesLeft(readPin(JSON.stringify(rest)))).toBe(0);
  });
  it("five misses close it, the right one too then; each try is counted before it is looked at", async () => {
    await setPin("boss", "2718");
    const running = tryPin("boss", "1111");
    expect(pinTries("boss")).toBe(PIN_TRIES - 1);
    await running;
    for (let i = 1; i < PIN_TRIES; i++) expect(await tryPin("boss", "1111")).toBe(false);
    expect(await tryPin("boss", "2718")).toBe(false);
    expect(knowsPin("boss")).toBe(true);
    expect(pinTries("ravi")).toBe(0);
  });
});

describe("the lock with a PIN", () => {
  const start = async (way: "phone" | "password" = "phone", calm = false) => { await setPin("boss", "2718"); return render(<Lock open calm={calm} lock={{ way, key: "k" }} who={who} onOpen={calls.open} onAgain={calls.again} onSignOut={calls.out} />); };
  it("the PIN opens at its fourth digit, while the phone's question is still open", async () => {
    await start();
    await waitFor(() => expect(h.asked).toBe(1));
    await digits("271");
    expect(find("pin-pad")!.dataset.typed).toBe("3");
    expect(calls.open).not.toHaveBeenCalled();
    await digits("8");
    await waitFor(() => expect(calls.open).toHaveBeenCalledTimes(1));
    expect(h.stopped).toBeGreaterThan(0); // the phone's window goes
  });
  it("the face looks and the PIN can be typed meanwhile: whichever is first", async () => {
    localStorage.setItem("face.boss", "1"); h.allowed = true;
    await start("password");
    await waitFor(() => expect(h.runs).toHaveLength(1));
    await digits("27");
    expect(h.runs[0].signal.aborted).toBe(false);
    await act(async () => h.runs[0].end("yes"));
    expect(calls.open).toHaveBeenCalledTimes(1);
  });
  it("typing: the phone does not ask by itself any more; the thumb's place asks as the thumb comes down, once", async () => {
    localStorage.setItem("face.boss", "1"); h.allowed = true;
    await start();
    await waitFor(() => expect(h.runs).toHaveLength(1));
    await digits("2");
    await act(async () => h.runs[0].end("nobody"));
    expect(find("gate-error")!.textContent).toContain("No face was seen");
    expect(h.asked).toBe(0);
    expect(find("unlock")!.textContent).toBe("Put your thumb here");
    fireEvent.pointerDown(find("unlock")!);
    expect(h.asked).toBe(1);
    expect(find("unlock")!.textContent).toBe("Touch the finger sensor");
    fireEvent.click(find("unlock")!);
    expect(h.asked).toBe(1);
    await act(async () => h.answer!(true));
    expect(calls.open).toHaveBeenCalledTimes(1);
  });
  it("the face did not work: the finger is asked for by itself, and the PIN stands there", async () => {
    localStorage.setItem("face.boss", "1"); h.allowed = true;
    await start();
    await waitFor(() => expect(h.runs).toHaveLength(1));
    await act(async () => h.runs[0].end("nobody"));
    expect(h.asked).toBe(1);
    await act(async () => h.answer!(false));
    await waitFor(() => expect(h.runs).toHaveLength(2)); // sent away: the face looks on
    await digits("2718");
    await waitFor(() => expect(calls.open).toHaveBeenCalled());
  });
  it("a wrong one says how many are left; after five the password is asked for, and it brings the PIN back", async () => {
    await start("password");
    expect(find("unlock-password")).toBeNull();
    for (let i = 1; i < PIN_TRIES; i++) {
      await digits("9081");
      await waitFor(() => expect(find("gate-error")?.textContent).toBe(`That is not the PIN. ${i === 4 ? "One more try." : `${PIN_TRIES - i} tries left.`}`));
      await waitFor(() => expect(find("pin-pad")!.dataset.wrong).toBe("true"));
    }
    await digits("9081");
    await come("pin-closed");
    expect(find("pin-pad")).toBeNull();
    fireEvent.change(find("unlock-password")!, { target: { value: "right" } });
    tap("unlock-go");
    await waitFor(() => expect(calls.open).toHaveBeenCalled());
    expect(pinTries("boss")).toBe(PIN_TRIES);
  });
  it("a finger's press counts at once and only once; the keyboard types too", async () => {
    await start("password");
    fireEvent.pointerDown(find("pin-2")!); fireEvent.click(find("pin-2")!);
    expect(find("pin-pad")!.dataset.typed).toBe("1");
    fireEvent.keyDown(window, { key: "7" }); fireEvent.keyDown(window, { key: "9" }); fireEvent.keyDown(window, { key: "Backspace" });
    expect(find("pin-pad")!.dataset.typed).toBe("2");
    fireEvent.keyDown(window, { key: "1" }); fireEvent.keyDown(window, { key: "8" });
    await waitFor(() => expect(calls.open).toHaveBeenCalled());
  });
  it("forgotten: the DTS password, and back again", async () => {
    await start("password");
    tap("unlock-other");
    expect(find("unlock-password")).not.toBeNull();
    tap("unlock-other");
    expect(find("pin-pad")).not.toBeNull();
    expect(h.asked).toBe(0);
  });
});

describe("setting it up", () => {
  it("PIN, finger, face, one after the other", async () => {
    render(<LockSetup who={who} onPhone={calls.phone} onChoose={calls.choose} />);
    tap("lock-start");
    await come("step-pin");
    await digits("1234");
    expect(find("gate-error")!.textContent).toContain("too easy");
    await digits("2718"); await digits("2719");
    expect(find("gate-error")!.textContent).toContain("not the same");
    expect(knowsPin("boss")).toBe(false);
    await digits("2718"); await digits("2718");
    await come("step-phone"); tap("lock-phone");
    await come("step-face"); tap("lock-face");
    await waitFor(() => expect(h.runs).toHaveLength(1));
    await act(async () => h.runs[0].end("nobody"));
    expect(find("lock-face")!.textContent).toBe("Try again");
    tap("lock-face");
    await waitFor(() => expect(h.runs).toHaveLength(2));
    await act(async () => h.runs[1].end("yes"));
    tap("face-known");
    await waitFor(() => expect(calls.phone).toHaveBeenCalledTimes(1));
    expect(calls.choose).not.toHaveBeenCalled();
    expect(await missingWays("boss")).toEqual([]);
  });
  it("everything but the PIN left out: it is locked with the PIN, and the password behind it", async () => {
    render(<LockSetup who={who} onPhone={calls.phone} onChoose={calls.choose} />);
    tap("lock-start"); await come("step-pin");
    await digits("2718"); await digits("2718");
    await come("step-phone"); tap("step-later");
    await come("step-face"); tap("step-later");
    await waitFor(() => expect(calls.choose).toHaveBeenCalledWith({ way: "password" }));
  });
  it("offered to who had a lock before: only what is missing, or not now", async () => {
    localStorage.setItem("lock.boss", JSON.stringify({ way: "phone", key: "k" }));
    const steps = await missingWays("boss"), done = vi.fn();
    expect(steps).toEqual(["pin", "face"]);
    render(<LockMore who={who} steps={steps} onDone={done} />);
    tap("more-start"); await come("step-pin"); tap("pin-leave");
    await come("lock-more"); tap("more-later");
    expect(done).toHaveBeenCalledTimes(1);
  });
  it("in the settings the lock is asked first who is there", async () => {
    render(<PinRow uid="boss" lock={{ way: "password" }} />);
    tap("pin-row");
    fireEvent.change(find("pin-password")!, { target: { value: "wrong" } }); await act(async () => tap("pin-go"));
    expect(find("pin-choose")).toBeNull();
    fireEvent.change(find("pin-password")!, { target: { value: "right" } }); await act(async () => tap("pin-go"));
    await come("pin-choose");
    await digits("2718"); await digits("2718");
    await waitFor(() => expect(find("pin-row")!.textContent).toBe("Change the PIN"));
    expect(await tryPin("boss", "2718")).toBe(true);
  });
});
