import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { FACE_NUMBERS, FACE_TRIES, faceDistance, hasBlinked, hasTurned, isAlive, isFaceOpen, isStillThere, Look, readKnownFace, sameFace, viewOf, type Face, type Point, type View } from "@/utils/faceLock";

/**
 * The app's own face check of DTS Money (2026-12-23): the rules (`utils/faceLock`), and the lock screen with it. The camera and the library are
 * made up here; what they do in a real browser was tried by hand.
 */
const cam = vi.hoisted(() => ({ allowed: true, runs: [] as { signal: AbortSignal; tell: (hint: string, part: number) => void; end: (e: string) => void }[], asked: 0, opens: false, stopped: 0, answer: null as ((yes: boolean) => void) | null, password: "right" }));
vi.mock("@/money/face", async (load) => ({
  ...(await load<typeof import("@/money/face")>()),
  hasCamera: () => true, cameraAllowed: async () => cam.allowed,
  checkFace: (ask: { signal: AbortSignal; tell: (hint: string, part: number) => void }) => new Promise((end) => { cam.runs.push({ ...ask, end }); }),
}));
vi.mock("@/money/lock", async () => {
  const { forgetFace } = await import("@/money/face");
  return {
    openWithPhone: () => { cam.asked += 1; return new Promise<boolean>((yes) => { cam.answer = yes; }); }, stopAsking: () => { cam.stopped += 1; },
    openWithPassword: async (typed: string) => (typed === cam.password ? null : "That is not the password."), phoneCanCheck: async () => true, setPhoneLock: async () => true,
    keepLock: (uid: string, lock: { way: string } | null) => { if (!lock || lock.way === "off") forgetFace(uid); },
  };
});
const { Lock } = await import("@/money/LockScreen");
const { faceOpens, faceMissed, faceTrusted, forgetFace, knowsFace } = await import("@/money/face");

const face = (shift = 0): Face => Array.from({ length: FACE_NUMBERS }, (_, i) => Math.sin(i) / 8 + (i === 0 ? shift : 0));
const view = (over: Partial<View> = {}): View => ({ eye: 0.3, lid: 0.25, turn: 0.5, x: 0.5, y: 0.5, size: 0.4, ...over });
const shut = { eye: 0.12, lid: 0.1 };

/** 68 points of a face: only the ones the rules read stand where they belong. `depth`: how far the nose stands out; `yaw`: the head turned; `tilt`: a sheet of paper bent back. */
function points({ gap = 0.06, yaw = 0, depth = 0, tilt = 1, squeeze = 1 } = {}): Point[] {
  const at = (x: number, y: number, z = 0): Point => ({ x: 200 + 100 * squeeze * (x * Math.cos(yaw) + z * Math.sin(yaw)), y: 200 + 100 * tilt * y });
  const p = Array.from({ length: 68 }, () => at(0, 0));
  p[0] = at(-1, 0); p[16] = at(1, 0); p[27] = at(0, -0.1); p[30] = at(0, 0.3, depth);
  for (const [first, x] of [[36, -0.6], [42, 0.3]] as const) {
    p[first] = at(x, 0); p[first + 3] = at(x + 0.3, 0);
    p[first + 1] = at(x + 0.1, -gap / 2); p[first + 5] = at(x + 0.1, gap / 2); p[first + 2] = at(x + 0.2, -gap / 2); p[first + 4] = at(x + 0.2, gap / 2);
  }
  return p;
}
const seen = (how: Parameters<typeof points>[0]) => viewOf(points(how), { x: 100, y: 100, width: 200, height: 200 }, { width: 640, height: 480 })!;

describe("the same face", () => {
  it("is measured over all 128 numbers, and the line is strict", () => {
    expect(faceDistance([0, 3], [4, 0])).toBe(5);
    expect(faceDistance([1], [1, 2])).toBe(Infinity);
    expect(faceDistance([], [])).toBe(Infinity);
    expect(faceDistance([NaN], [1])).toBe(Infinity);
    expect(sameFace([face(9), face()], face(0.44))).toBe(true); // the best of the looks counts
    expect(sameFace([face()], face(0.46))).toBe(false);
    expect(sameFace([], face())).toBe(false);
  });
});

describe("a sign of life", () => {
  it("a blink: the eyes fall and rise again", () => {
    expect(hasBlinked([view(), view(), view(), view(shut), view()])).toBe(true);
    expect(hasBlinked([view(), view(), view(), view(shut)])).toBe(false); // not opened yet
    expect(hasBlinked([view(shut), view(shut), view(), view()])).toBe(false); // they were never seen open before
    expect(hasBlinked([view(), view({ eye: 0.28, lid: 0.24 }), view({ eye: 0.33 }), view({ eye: 0.27, lid: 0.22 }), view()])).toBe(false); // the camera's own unrest
  });
  it("a clear turn of the head, seen more than once", () => {
    expect(hasTurned([view(), view(), view({ turn: 0.62 }), view({ turn: 0.68 }), view({ turn: 0.69 })])).toBe(true);
    expect(hasTurned([view(), view(), view({ turn: 0.55 }), view({ turn: 0.57 })])).toBe(false);
    expect(hasTurned([view(), view(), view(), view({ turn: 0.8 })])).toBe(false); // one badly read frame
  });
  it("a real head shows it; a photo does not, however it is tilted, turned or moved nearer", () => {
    const real = [seen({}), seen({}), seen({ depth: 1.1, yaw: 0.1 }), seen({ depth: 1.1, yaw: 0.3 }), seen({ depth: 1.1, yaw: 0.35 })];
    expect(isAlive(real)).toBe(true);
    expect(isAlive([seen({}), seen({}), seen({}), seen({ gap: 0.02 }), seen({})])).toBe(true);
    const photo = [1, 0.9, 0.7, 0.5, 0.7, 1, 1].flatMap((by) => [seen({ tilt: by }), seen({ yaw: Math.acos(by) }), seen({ squeeze: by, tilt: by })]);
    expect(isAlive(photo)).toBe(false);
  });
  it("points that make no face are no view", () => {
    expect(viewOf([], { x: 0, y: 0, width: 1, height: 1 }, { width: 1, height: 1 })).toBeNull();
    expect(viewOf(Array.from({ length: 68 }, () => ({ x: 1, y: 1 })), { x: 0, y: 0, width: 1, height: 1 }, { width: 1, height: 1 })).toBeNull();
  });
});

describe("a whole look at the camera", () => {
  const blink = [view(), view(), view(shut), view()];
  /** Every frame with its numbers. */
  const go = (look: Look, frames: [View | null, Face | null][]) => frames.map(([v, f]) => look.add(v, f)).some(Boolean);
  it("opens for the known face that blinks, and needs its numbers only at the two ends", () => {
    const look = new Look([face()]);
    expect(look.wantsNumbers).toBe(true);
    expect(look.add(view(), face(0.2))).toBe(false);
    expect(look.wantsNumbers).toBe(false);
    expect(look.hint(view())).toBe("blink");
    for (const v of blink) expect(look.add(v, null)).toBe(false);
    expect(look.wantsNumbers).toBe(true);
    expect(look.add(view(), face(0.1))).toBe(true);
  });
  it("a photo of the known face stays shut, a stranger too, and nobody at all is no miss", () => {
    const photo = new Look([face()]), stranger = new Look([face()]), nobody = new Look([face()]);
    expect(go(photo, Array.from({ length: 50 }, () => [view(), face()]))).toBe(false);
    expect(photo.end()).toBe("still");
    expect(go(stranger, [...blink, ...blink, view()].map((v) => [v, face(3)]))).toBe(false);
    expect(stranger.end()).toBe("other");
    expect(go(nobody, [[null, null], [view({ size: 0.1 }), face()], [null, null]])).toBe(false);
    expect(nobody.hint(view({ size: 0.1 }))).toBe("closer");
    expect(nobody.end()).toBe("nobody");
  });
  it("a photo first and somebody's own eyes after it do not add up", () => {
    const swapped = new Look([face()]);
    expect(go(swapped, [[view(), face()], [null, null], ...blink.map((v): [View, Face] => [v, face(3)]), [view(), face()], [view(), face()]])).toBe(false);
    const jumped = new Look([face()]);
    expect(go(jumped, [[view(), face()], ...blink.map((v): [View, null] => [{ ...v, x: 0.9 }, null]), [view(), face()], [view(), face()]])).toBe(false);
    const same = new Look([face()]);
    expect(go(same, [[view(), face()], ...blink.map((v): [View, null] => [v, null]), [view(), face(3)], [view(), face(3)]])).toBe(false); // the last word is the known face's
    expect(isStillThere(view(), view({ x: 0.6 }))).toBe(true);
    expect(isStillThere(view(), view({ size: 0.9 }))).toBe(false);
  });
});

describe("what this device keeps", () => {
  const uid = "boss", KEY = "dts.money.face.boss";
  const know = (misses = 0) => localStorage.setItem(KEY, JSON.stringify({ faces: [face()], misses }));
  beforeEach(() => localStorage.clear());
  it("five misses in a row close the face way until the app was opened another way", () => {
    know();
    for (let i = 1; i < FACE_TRIES; i++) faceMissed(uid);
    expect(faceOpens(uid)).toBe(true);
    faceMissed(uid);
    expect(faceOpens(uid)).toBe(false);
    expect(knowsFace(uid)).toBe(true);
    faceTrusted(uid);
    expect(faceOpens(uid)).toBe(true);
    expect(faceOpens("ravi")).toBe(false); // each person their own
    faceMissed("ravi"); faceTrusted("ravi");
    expect(knowsFace("ravi")).toBe(false);
    forgetFace(uid);
    expect(localStorage.getItem(KEY)).toBeNull();
  });
  it("what cannot be read opens nothing", () => {
    for (const raw of [null, "", "{", "[]", '{"faces":[[1,2]]}', JSON.stringify({ faces: [face().map(() => null)] })]) expect(readKnownFace(raw)).toBeNull();
    expect(isFaceOpen(readKnownFace(JSON.stringify({ faces: [face()] })))).toBe(false); // its count is gone
    expect(isFaceOpen(null)).toBe(false);
  });
  it("goes with the lock: signed out, or no lock chosen; not with another way", async () => {
    vi.doUnmock("@/money/lock");
    vi.doMock("firebase/auth", () => ({ EmailAuthProvider: {}, reauthenticateWithCredential: vi.fn() }));
    vi.doMock("@/services/firebase", () => ({ auth: {}, db: {} }));
    const { keepLock } = await vi.importActual<typeof import("@/money/lock")>("@/money/lock");
    know(); keepLock(uid, { way: "password" });
    expect(localStorage.getItem(KEY)).not.toBeNull();
    keepLock(uid, { way: "off" });
    expect(localStorage.getItem(KEY)).toBeNull();
    know(); keepLock(uid, null);
    expect(localStorage.getItem(KEY)).toBeNull();
  });
});

describe("the lock screen", () => {
  const KEY = "dts.money.face.boss", who = { uid: "boss", name: "Anil Kumar", email: "boss@dts.in" };
  const find = (name: string) => document.querySelector<HTMLElement>(`[data-test="${name}"]`);
  const tap = (name: string) => fireEvent.click(find(name)!);
  const calls = { open: vi.fn(), again: vi.fn(), out: vi.fn() };
  const start = (way: "phone" | "password" = "phone", calm = false) => render(<Lock open calm={calm} lock={{ way, key: "k" }} who={who} onOpen={calls.open} onAgain={calls.again} onSignOut={calls.out} />);
  const running = (n: number) => waitFor(() => { expect(cam.runs).toHaveLength(n); expect(find("face-run")).not.toBeNull(); });
  const last = () => cam.runs[cam.runs.length - 1];
  const end = (how: string) => act(async () => { last().end(how); });
  const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 15)); });
  const sight = (state: "hidden" | "visible") => { Object.defineProperty(document, "visibilityState", { configurable: true, value: state }); act(() => { document.dispatchEvent(new Event("visibilitychange")); }); };
  beforeEach(() => {
    localStorage.clear(); vi.clearAllMocks();
    localStorage.setItem(KEY, JSON.stringify({ faces: [face()], misses: 0 }));
    Object.assign(cam, { allowed: true, runs: [], asked: 0, stopped: 0, answer: null });
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
  });
  afterEach(() => { cleanup(); delete (document as { visibilityState?: string }).visibilityState; });

  it("the face is looked at by itself and opens; the phone is not asked meanwhile", async () => {
    start();
    await running(1);
    expect(cam.asked).toBe(0);
    expect(find("unlock")!.textContent).toBe("Unlock"); // the other ways are there all the time
    expect(find("unlock-other")).not.toBeNull();
    act(() => last().tell("blink", 0.5));
    expect(find("face-line")!.textContent).toBe("Blink once");
    await end("yes");
    expect(calls.open).toHaveBeenCalledTimes(1);
  });
  it("without the camera's permission nothing of it starts: the phone is asked as always, and the face is a tap away", async () => {
    cam.allowed = false;
    start();
    await waitFor(() => expect(cam.asked).toBe(1));
    expect(cam.runs).toHaveLength(0);
    tap("unlock-face");
    await running(1);
    expect(cam.stopped).toBe(1); // never two questions at once
    cam.answer!(true);
    await settle();
    expect(calls.open).not.toHaveBeenCalled(); // what the phone says after that counts for nothing
  });
  it("a miss: “Try again” and the ways there were; asking the phone turns the camera off", async () => {
    start();
    await running(1);
    await end("nobody");
    expect(find("gate-error")!.textContent).toContain("No face was seen");
    expect(cam.asked).toBe(0);
    expect(find("unlock-face")!.textContent).toBe("Try again");
    tap("unlock-face");
    await running(2);
    expect(last().signal.aborted).toBe(false);
    tap("unlock");
    expect(last().signal.aborted).toBe(true);
    expect(find("face-run")).toBeNull();
    expect(cam.asked).toBe(1);
    await act(async () => { cam.answer!(true); });
    expect(calls.open).toHaveBeenCalledTimes(1);
  });
  it("five misses close it; the password opens the app and the face way with it", async () => {
    start("password");
    for (let i = 1; i <= FACE_TRIES; i++) { await running(i); await end(i % 2 ? "other" : "still"); if (i < FACE_TRIES) tap("unlock-face"); }
    expect(find("unlock-face")).toBeNull();
    expect(find("face-closed")!.textContent).toContain("with the password");
    fireEvent.change(find("unlock-password")!, { target: { value: "right" } });
    tap("unlock-go");
    await waitFor(() => expect(calls.open).toHaveBeenCalled());
    expect(faceOpens("boss")).toBe(true);
  });
  it("typing the password turns the camera off", async () => {
    start("password");
    await running(1);
    fireEvent.change(find("unlock-password")!, { target: { value: "r" } });
    expect(last().signal.aborted).toBe(true);
    expect(find("face-run")).toBeNull();
    await settle();
    expect(cam.runs).toHaveLength(1);
  });
  it("locked by hand it waits for a tap, or it would open again at once", async () => {
    start("phone", true);
    await waitFor(() => expect(cam.asked).toBe(1));
    await settle();
    expect(cam.runs).toHaveLength(0);
    expect(find("unlock-face")).not.toBeNull();
  });
  it("out of sight it ends, back in sight it begins again; gone from the screen it is off", async () => {
    const { unmount } = start();
    await running(1);
    sight("hidden");
    await end("stopped"); // `face.ts` ends it by itself then
    expect(find("gate-error")).toBeNull();
    expect(cam.runs).toHaveLength(1);
    sight("visible");
    await running(2);
    expect(cam.asked).toBe(0);
    unmount();
    expect(last().signal.aborted).toBe(true);
  });
  it("nobody's face is known: all as before", async () => {
    localStorage.clear();
    start();
    await waitFor(() => expect(cam.asked).toBe(1));
    expect(find("unlock-face")).toBeNull();
    expect(find("face-closed")).toBeNull();
  });
});
