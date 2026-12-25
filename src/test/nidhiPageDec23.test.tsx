process.env.TZ = "Asia/Kolkata";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook } from "@testing-library/react";
import type { Habit } from "@/utils/moneyHabits";
import type { Draft } from "@/utils/nidhiDrafts";

/**
 * Around Nidhi's conversation (2026-12-23): one tap that adds something usual, when she comes, waits and goes quiet on the page, and the app that must not
 * load itself anew under somebody's fingers. The conversation itself is in `nidhiTalk` and `nidhiSaving`.
 */
const h = vi.hoisted(() => {
  const nidhi = { state: { items: [], drafts: [], saving: false, busy: false, line: "off", mic: "off", speaking: false, hearing: false, mood: "idle" } as Record<string, unknown>, did: [] as string[] };
  return { nidhi, hushed: 0, woken: 0, arrives: null as null | (() => void), slow: false };
});
vi.mock("@/services/firebase", () => ({ auth: { currentUser: null }, db: {} }));
vi.mock("@/services/nidhi/kept", () => ({ startKept: () => () => undefined }));
vi.mock("@/services/nidhi/sound", () => ({ dropMic: () => {}, wakeSound: () => { h.woken++; return null; } }));
vi.mock("@/components/money/nidhi/say", () => ({ hush: () => { h.hushed++; } }));
/** Her part of the app; `slow`: it comes when the test lets it. */
const engine = async () => {
  if (h.slow) await new Promise<void>((come) => { h.arrives = come; });
  const { nidhi } = h, note = (what: string) => { nidhi.did.push(what); };
  return { Room: () => null, remember: () => () => undefined, makeNidhi: () => ({
    get: () => nidhi.state, watch: () => () => undefined, prepare: () => note("prepare"), stop: () => note("stop"), end: () => note("end"),
    talk: () => { nidhi.state = { ...nidhi.state, mic: "on", line: "on" }; note("talk"); },
    mute: (on: boolean) => { nidhi.state = { ...nidhi.state, mic: on ? "muted" : "on" }; note(on ? "mute" : "unmute"); },
    here: () => undefined, // how long she waits for the camera: nidhiTalk
  }) };
};

const { default: AddAgain } = await import("@/components/money/AddAgain");
const { default: NidhiBar } = await import("@/components/money/nidhi/NidhiBar");
const tid = (name: string, at = 0) => document.querySelectorAll<HTMLElement>(`[data-test="${name}"]`)[at];
const rest = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-23T11:00:00+05:30")); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("something usual, with one tap", () => {
  const habit = (key: string, amount: number): Habit => ({ key, description: key, category: "Travel", amount, today: false } as unknown as Habit);
  const tea = habit("Tea", 350), petrol = habit("Petrol", 500);
  it("two taps on one is one entry; the next one does not wait for it", async () => {
    const jobs: Record<string, (ok: boolean) => void> = {}, add = vi.fn((x: Habit) => new Promise<boolean>((done) => { jobs[x.key] = done; }));
    render(<AddAgain habits={[tea, petrol]} onAdd={add} />);
    fireEvent.click(tid("again", 0)); fireEvent.click(tid("again", 0)); fireEvent.click(tid("again", 1));
    expect(add.mock.calls.map(([x]) => x.key)).toEqual(["Tea", "Petrol"]);
    expect(tid("again", 0).getAttribute("aria-disabled")).toBe("true");
    jobs.Petrol(true); await rest();
    expect(tid("again", 1).dataset.done).toBe("true"); expect(tid("again", 0).dataset.done).toBeUndefined();
    fireEvent.click(tid("again", 1)); expect(add).toHaveBeenCalledTimes(2); // still the check: a second touch, not a second petrol
    jobs.Tea(true); await rest(2_500);
    fireEvent.click(tid("again", 1)); expect(add).toHaveBeenCalledTimes(3);
  });
  it("not saved: no check, and it can be tapped again at once", async () => {
    const add = vi.fn(async () => { throw new Error("no"); });
    render(<AddAgain habits={[tea]} onAdd={add} />);
    fireEvent.click(tid("again")); await rest();
    expect(tid("again").dataset.done).toBeUndefined(); expect(tid("again").getAttribute("aria-disabled")).toBeNull();
    fireEvent.click(tid("again")); await rest(); expect(add).toHaveBeenCalledTimes(2);
  });
});

describe("Nidhi on the page", () => {
  const given = (over: object = {}) => ({ on: false, uid: "boss", book: {} as never, locked: false, over: false, remember: true, onTrouble: vi.fn(), ...over });
  const look = (visible: boolean) => { Object.defineProperty(document, "visibilityState", { configurable: true, value: visible ? "visible" : "hidden" }); };
  let use: typeof import("@/components/money/nidhi/useNidhi")["useNidhi"];
  const page = (over: object = {}) => { const first = given(over); return renderHook((p: ReturnType<typeof given>) => use(p), { initialProps: first }); };
  beforeEach(async () => {
    vi.resetModules(); vi.doMock("@/components/money/nidhi/engine", engine); look(true);
    Object.assign(h, { hushed: 0, woken: 0, arrives: null, slow: false }); h.nidhi.did = []; h.nidhi.state = { ...h.nidhi.state, mic: "off", line: "off" };
    use = (await import("@/components/money/nidhi/useNidhi")).useNidhi;
  });
  const start = async (at: ReturnType<typeof page>, how: "look" | "talk", more?: object): Promise<{ ok: Promise<boolean> }> => {
    let ok!: Promise<boolean>;
    await act(async () => { ok = at.result.current.start(how, more); });
    if (h.slow) await vi.waitFor(() => { if (!h.arrives) throw new Error("not asked for"); }); else await act(async () => { await ok; });
    return { ok };
  };
  const comes = () => act(async () => { h.arrives!(); await vi.advanceTimersByTimeAsync(20); });

  it("a tap on the microphone: what she was saying from a recording stops, the sound is woken in the tap, the talk is on", async () => {
    const at = page(); expect(await (await start(at, "talk")).ok).toBe(true);
    expect(h).toMatchObject({ hushed: 1, woken: 1 }); expect(h.nidhi.did).toEqual(["talk"]); expect(at.result.current.room).toMatchObject({ id: 1 });
  });
  it("she comes after the lock has closed: nothing opens over it and nobody listens; unlocked, her room is there", async () => {
    h.slow = true; const at = page(); await start(at, "talk");
    expect(at.result.current).toMatchObject({ room: null, opening: true });
    at.rerender(given({ locked: true })); await comes();
    expect(at.result.current).toMatchObject({ room: null, opening: false }); expect(h.nidhi.did).not.toContain("talk");
    await act(async () => { at.rerender(given()); await vi.advanceTimersByTimeAsync(5); });
    expect(at.result.current.room).toMatchObject({ id: 1 }); expect(h.nidhi.did).toContain("prepare"); expect(h.nidhi.did).not.toContain("talk");
  });
  it("the page was left before she came: no microphone goes on", async () => {
    h.slow = true; const at = page(); await start(at, "talk");
    at.unmount(); await comes();
    expect(h.nidhi.did).toEqual([]);
  });
  it("the app went into the background meanwhile: she waits there, without listening", async () => {
    h.slow = true; const at = page(); await start(at, "talk");
    look(false); await comes();
    expect(at.result.current.room).toMatchObject({ id: 1 }); expect(h.nidhi.did).toEqual(["prepare"]);
  });
  it("a form over her room: she does not listen, and does again afterwards; muted by hand it stays muted", async () => {
    const at = page(); await start(at, "talk");
    at.rerender(given({ over: true })); at.rerender(given()); expect(h.nidhi.did).toEqual(["talk", "mute", "unmute"]);
    h.nidhi.state = { ...h.nidhi.state, mic: "muted" };
    at.rerender(given({ over: true })); at.rerender(given()); expect(h.nidhi.did).toHaveLength(3);
  });
  it("a photo is chosen in the middle of a talk: the camera puts the app into the background, and the talk goes on", async () => {
    const at = page(); await start(at, "talk");
    act(() => at.result.current.choose(true)); look(false); act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    look(true); act(() => { document.dispatchEvent(new Event("visibilitychange")); }); act(() => at.result.current.choose(false));
    expect(h.nidhi.did).toEqual(["talk", "mute", "unmute"]);
    look(false); act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(h.nidhi.did.at(-1)).toBe("end"); // without a photo it is over, and what was said goes to her
  });
  it("the lock closes: she stops at once", async () => {
    const at = page(); await start(at, "talk"); at.rerender(given({ locked: true })); expect(h.nidhi.did.at(-1)).toBe("stop");
  });
});

describe("her place at the bottom of the page", () => {
  const draft = (over: Partial<Draft> = {}): Draft => ({ id: 1, kind: "expense", amount: 350, date: "2026-12-23", category: "Food & refreshments", description: "Tea", accountId: "cash", guessed: {}, ...over });
  const onTalk = vi.fn();
  const bar = (over: Partial<Parameters<typeof NidhiBar>[0]> = {}) => (
    <div data-test="pane" style={{ overflowY: "auto" }}><NidhiBar docked waiting={[]} away={false} opening={false} disabled={false} onOpen={vi.fn()} onTalk={onTalk} onPhoto={vi.fn()} {...over} /></div>
  );
  const scroll = (to: number) => { tid("pane").scrollTop = to; fireEvent.scroll(tid("pane")); };
  const is = (state: string) => state in tid("nidhi-bar").dataset;
  const words = () => tid("nidhi-open").querySelector("b")!.textContent, small = () => tid("nidhi-open").querySelector("small")!.textContent;

  it("reading down only her microphone stays, and works; the first real move up brings the bar back", () => {
    render(bar());
    scroll(60); expect(is("folded")).toBe(false); // the first lines are still there
    scroll(200); expect(is("folded")).toBe(true);
    expect([tid("nidhi-open").tabIndex, tid("nidhi-photo").tabIndex]).toEqual([-1, -1]);
    fireEvent.click(tid("nidhi-talk")); expect(onTalk).toHaveBeenCalledTimes(1);
    scroll(192); expect(is("folded")).toBe(true); // a thumb is never quite still
    scroll(150); expect(is("folded")).toBe(false); expect(tid("nidhi-open").tabIndex).toBe(0);
  });
  it("does not fold while an entry waits to be saved, nor while she shows her place", () => {
    const { rerender } = render(bar({ waiting: [draft()] }));
    scroll(400); expect(is("folded")).toBe(false);
    rerender(bar({ coach: { words: "Ikkada nokkandi.", onClose: vi.fn() } }));
    scroll(800); expect(is("folded")).toBe(false);
  });
  it("names what waits: one with its amount, several with their sum, and no sum of money in and money out", () => {
    const { rerender } = render(bar({ waiting: [draft()] }));
    expect([words(), small()]).toEqual(["Tea · ₹350", "Not saved yet"]); expect(tid("nidhi-photo")).toBeUndefined();
    rerender(bar({ waiting: [draft({ amount: null })] })); expect(words()).toBe("Tea");
    rerender(bar({ waiting: [draft({ description: "" })] })); expect(words()).toBe("Food & refreshments · ₹350");
    rerender(bar({ waiting: [draft(), draft({ id: 2, amount: 0.1 }), draft({ id: 3, amount: 0.2 })] })); expect(words()).toBe("3 entries · ₹350.30");
    rerender(bar({ waiting: [draft(), draft({ id: 2, kind: "income" })] })); expect(words()).toBe("2 entries");
  });
  it("steps aside while her room is open; what one could say to her changes only while it can be read", async () => {
    const { rerender } = render(bar()), first = small();
    await rest(3_900); expect(small()).not.toBe(first);
    rerender(bar({ away: true })); expect(is("aside")).toBe(true);
    const then = small(); await rest(9_000); expect(small()).toBe(then);
  });
});

describe("a part of the app that does not come", () => {
  let reloads = 0;
  const lost = () => { const e = new Event("vite:preloadError", { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
  /** One listener for the whole file: the page has one, too. */
  const listeners: [string, EventListenerOrEventListenerObject][] = [];
  const listen = async (onAnyFailedFetch: boolean) => {
    const real = window.addEventListener;
    const add = vi.spyOn(window, "addEventListener").mockImplementation((...a: Parameters<typeof window.addEventListener>) => { listeners.push([a[0], a[1]]); real(...a); });
    (await import("@/services/deploymentReload")).reloadWhenDeployed({ onAnyFailedFetch });
    add.mockRestore();
  };
  beforeEach(() => {
    reloads = 0; sessionStorage.clear(); document.body.innerHTML = ""; vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubGlobal("location", { ...window.location, reload: () => { reloads++; } });
  });
  afterEach(() => { for (const [type, run] of listeners.splice(0)) window.removeEventListener(type, run); vi.restoreAllMocks(); });

  it("DTS Money loads itself anew once in a sitting; after that whoever asked for the part is told", async () => {
    await listen(false);
    expect(lost()).toBe(true); expect(reloads).toBe(1);
    vi.setSystemTime(Date.now() + 3_600_000);
    expect(lost()).toBe(false); expect(reloads).toBe(1);
  });
  it.each(["email", "password"])("not while somebody is signing in (%s)", async (type) => {
    await listen(false);
    document.body.innerHTML = `<input type="${type}">`;
    expect(lost()).toBe(true); expect(reloads).toBe(1);
    sessionStorage.clear(); document.querySelector("input")!.value = "x";
    expect(lost()).toBe(false); expect(reloads).toBe(1);
  });
  it("DTS-OS: a reload, then one after mending the kept copies, then whoever asked for the part is told (2026-12-24)", async () => {
    await listen(true);
    expect(lost()).toBe(true); expect(reloads).toBe(1);
    vi.setSystemTime(Date.now() + 16_000); expect(lost()).toBe(true); await vi.waitFor(() => expect(reloads).toBe(2));
    vi.setSystemTime(Date.now() + 16_000); expect(lost()).toBe(false); expect(reloads).toBe(2);
  });
});
