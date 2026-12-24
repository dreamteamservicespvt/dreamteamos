import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loudness } from "@/utils/pcm";
import { begin, flush, hush, loud, quiet, settle, speak, world } from "@/test/nidhiWorld";

/** "Hey Nidhi, petrol ki 500": what comes after her name reaches her, and she says hello only when nothing does (2026-12-24). */
const mics = vi.hoisted(() => ({ all: [] as { give: (p: Int16Array) => void; closed: boolean; held: boolean }[] }));
vi.mock("@/services/nidhi/sound", async (load) => {
  const real = await load<typeof import("@/services/nidhi/sound")>();
  class Fake {
    row = { give: (p: Int16Array) => this.on(p), closed: false, held: false };
    constructor(private on: (p: Int16Array) => void) { mics.all.push(this.row); }
    async open() { /* at once */ }
    close() { this.row.closed = true; }
  }
  return { ...real, canListen: () => true, wakeSound: () => ({ state: "running" }), Mic: Fake, passMic: (m: Fake) => { m.row.held = true; } };
});
vi.mock("@/utils/wakeWord", () => ({ readEar: () => ({}), unpacked: (t: string) => (t ? {} : null), Wake: class { push(p: Int16Array) { return p[0] === 7; } } }));
import type { EarState } from "@/services/nidhi/wake";
const { listenFor } = await import("@/services/nidhi/wake");
const named = (): Int16Array => { const p = loud(); p[0] = 7; return p; };

beforeEach(() => { mics.all.length = 0; vi.stubGlobal("fetch", async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(700_000) })); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const open = async (onHeard: () => void) => { const states: EarState[] = [], stop = listenFor("taught", onHeard, (on) => states.push(on)); for (let i = 0; i < 12; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 5)); return { states, stop }; };

describe("called by her name", () => {
  it("the microphone is handed on, open, once the name has ended", async () => {
    const heard = vi.fn(), { states } = await open(heard);
    expect(states).toContain("on");
    mics.all[0].give(loud()); mics.all[0].give(named());
    expect(heard).not.toHaveBeenCalled(); // its last sound is still there
    mics.all[0].give(quiet());
    expect(heard).toHaveBeenCalledTimes(1);
    expect(mics.all[0]).toMatchObject({ held: true, closed: false });
  });
  it("words right behind it do not hold it up", async () => {
    const heard = vi.fn(); await open(heard);
    mics.all[0].give(named());
    for (let i = 0; i < 5; i++) mics.all[0].give(loud());
    expect(heard).toHaveBeenCalledTimes(1);
  });
  it("stopped before: the microphone is closed, nothing is handed on", async () => {
    const heard = vi.fn(), { stop } = await open(heard);
    stop();
    mics.all[0].give(named()); mics.all[0].give(quiet());
    expect(heard).not.toHaveBeenCalled();
    expect(mics.all[0]).toMatchObject({ held: false, closed: true });
  });

  it("she says hello when nothing follows, and keeps still when something does", async () => {
    vi.useFakeTimers();
    const hello = vi.fn(async () => null);
    const a = world({ hello }); a.nidhi.talk(true); await settle();
    expect(hello).not.toHaveBeenCalled();
    hush(a, 10); await vi.advanceTimersByTimeAsync(800);
    expect(hello).toHaveBeenCalledTimes(1);
    a.nidhi.stop();
    const b = world({ hello }); b.nidhi.talk(true); await flush(); speak(b, 12); await vi.advanceTimersByTimeAsync(800);
    expect(hello).toHaveBeenCalledTimes(1);
    b.nidhi.stop();
    const c = world({ hello }); await begin(c); await settle();
    expect(hello).toHaveBeenCalledTimes(2); // a tap: at once, as before
    c.nidhi.stop();
    expect(loudness(quiet())).toBeLessThan(loudness(loud()));
  });
});
