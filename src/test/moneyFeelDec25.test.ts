import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** What a thing done sounds and feels like (2026-12-25): only in the app, only when it is wanted, never late and never over a talk. */
let rates: { value: number }[] = [];
const started = vi.fn(), buzzed = vi.fn(() => true);
let state = "suspended", files: string[] = [], suspended = 0;
class Ctx {
  destination = {};
  get state() { return state; }
  resume = async () => { state = "running"; };
  suspend = async () => { suspended++; state = "suspended"; };
  decodeAudioData = async () => ({}) as AudioBuffer;
  createBufferSource = () => { const rate = { value: 1 }; rates.push(rate); return { connect: (n: unknown) => n, start: started, buffer: null, playbackRate: rate }; };
  createGain = () => ({ gain: { value: 1 }, connect: (n: unknown) => n });
}
const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
let m: typeof import("@/components/money/feel");
beforeEach(async () => {
  vi.resetModules(); vi.useFakeTimers(); localStorage.clear(); started.mockClear(); buzzed.mockClear(); state = "suspended"; files = []; suspended = 0; rates = [];
  vi.stubGlobal("AudioContext", Ctx); vi.stubGlobal("fetch", vi.fn(async (f: string) => { files.push(f); return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) }; }));
  Object.defineProperty(navigator, "vibrate", { configurable: true, value: buzzed });
  m = await import("@/components/money/feel");
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); delete document.documentElement.dataset.talk; delete (navigator as { vibrate?: unknown }).vibrate; });

describe("a sound and a tremble", () => {
  it("in the app each thing has its own, and the loudspeaker is let go afterwards", async () => {
    m.soundsHere(); m.readyFeel("paid"); m.feel("paid"); await settle();
    expect(started).toHaveBeenCalledTimes(1); expect(files).toHaveLength(1); expect(buzzed).toHaveBeenCalledWith([16, 79, 28]);
    vi.advanceTimersByTime(3100); expect(suspended).toBe(1);
    m.feel("paid"); await settle(); expect(started).toHaveBeenCalledTimes(2); expect(files).toHaveLength(1); // woken again, not fetched again
    m.feel("came"); await settle(); expect(files).toHaveLength(2);
  });
  it("one after another they climb; after a pause, or something wrong, they begin low again", async () => {
    m.soundsHere();
    for (let i = 0; i < 6; i++) { m.feel("paid"); await settle(); }
    expect(rates.map((r) => Math.round(12 * Math.log2(r.value)))).toEqual([0, 2, 4, 5, 7, 7]);
    m.feel("agrees"); m.feel("wrong"); await settle(); m.feel("paid"); await settle(); expect(rates.at(-1)!.value).toBeLessThan(1.2);
    vi.advanceTimersByTime(60_000); m.feel("came"); await settle(); expect(rates.at(-1)!.value).toBe(1);
  });
  it("the page inside DTS-OS stays silent, and trembles as before", async () => {
    m.readyFeel("paid"); m.feel("paid"); await settle(); expect(started).not.toHaveBeenCalled(); expect(files).toHaveLength(0); expect(buzzed).toHaveBeenCalledTimes(1);
  });
  it("each can be turned off by itself, and stays off", async () => {
    m.soundsHere(); m.setSense("sounds", false); m.feel("came"); await settle(); expect(started).not.toHaveBeenCalled(); expect(buzzed).toHaveBeenCalledTimes(1);
    m.setSense("sounds", true); m.setSense("trembles", false); expect(m.hasSense("trembles")).toBe(false);
    m.feel("came"); await settle(); expect(started).toHaveBeenCalledTimes(1); expect(buzzed).toHaveBeenCalledTimes(1);
  });
  it("not over a talk with Nidhi", async () => {
    m.soundsHere(); document.documentElement.dataset.talk = ""; m.feel("paid"); await settle(); expect(started).not.toHaveBeenCalled();
  });
  it("late is worse than silent: a file that took too long is not played", async () => {
    let give = () => {}; vi.stubGlobal("fetch", () => new Promise((r) => { give = () => r({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }); }));
    m.soundsHere(); m.feel("paid"); await settle(); vi.advanceTimersByTime(900); give(); await settle(); expect(started).not.toHaveBeenCalled();
    m.feel("paid"); await settle(); expect(started).toHaveBeenCalledTimes(1); // it is here now
  });
  it("without a loudspeaker or without the file nothing breaks", async () => {
    vi.stubGlobal("fetch", async () => { throw new Error("offline"); }); m.soundsHere(); m.feel("wrong"); await settle(); vi.stubGlobal("AudioContext", undefined); m.feel("wrong"); await settle(); expect(started).not.toHaveBeenCalled();
  });
});
