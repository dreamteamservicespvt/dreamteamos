import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Mic, NoMic, Voice, allowMic, wakeSound } from "@/services/nidhi/sound";

/**
 * A phone takes the sound away without a word: a call, Siri, an alarm, another app (2026-12-23). Its clock stands still then, and a voice that is
 * "still speaking" would keep the microphone and the line open for ever.
 */

class Ctx extends EventTarget {
  state = "running"; currentTime = 1; sampleRate = 48_000; destination = {}; resumed = 0; stubborn = false;
  audioWorklet = { addModule: async () => {} };
  async resume() { this.resumed++; if (!this.stubborn) this.set("running"); }
  set(state: string) { this.state = state; this.dispatchEvent(new Event("statechange")); }
  node() { return { connect() {}, disconnect() {}, gain: { value: 1, cancelScheduledValues() {}, setTargetAtTime() {} }, start() {}, stop() {}, onended: null, fftSize: 0, getByteTimeDomainData() {} }; }
  createGain() { return this.node(); } createAnalyser() { return this.node(); } createBufferSource() { return this.node(); } createMediaStreamSource() { return this.node(); }
  createBuffer(_c: number, length: number, rate: number) { return { duration: length / rate, getChannelData: () => new Float32Array(length) }; }
}
class Track extends EventTarget { muted = false; stopped = false; stop() { this.stopped = true; } mute(on: boolean) { this.muted = on; this.dispatchEvent(new Event(on ? "mute" : "unmute")); } }
const as = <T,>(x: unknown): T => x as T;

let track: Track, ask: () => Promise<unknown>;
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-23T11:00:00+05:30"));
  track = new Track(); ask = async () => ({ getAudioTracks: () => [track], getTracks: () => [track] });
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: () => ask() } });
  vi.stubGlobal("AudioWorkletNode", class { port = { postMessage() {}, onmessage: null }; connect() {} disconnect() {} });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const open = async () => { const ctx = new Ctx(), end = vi.fn(), mic = new Mic(() => {}, end); await mic.open(as<AudioContext>(ctx)); return { ctx, end, mic }; };

describe("the microphone is taken away", () => {
  it("by a call: asked back at once, and over when it does not come", async () => {
    const { ctx, end } = await open(); ctx.stubborn = true; ctx.set("interrupted");
    expect(ctx.resumed).toBe(1); await vi.advanceTimersByTimeAsync(2_900); expect(end).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200); expect(end).toHaveBeenCalledTimes(1);
  });
  it("for a moment only: the talk goes on", async () => {
    const { ctx, end } = await open(); ctx.set("suspended"); expect(ctx.state).toBe("running"); await vi.advanceTimersByTimeAsync(10_000); expect(end).not.toHaveBeenCalled();
    track.mute(true); await vi.advanceTimersByTimeAsync(2_000); track.mute(false); await vi.advanceTimersByTimeAsync(10_000); expect(end).not.toHaveBeenCalled();
  });
  it("it runs and gives nothing: another app has it", async () => { const { end } = await open(); track.mute(true); await vi.advanceTimersByTimeAsync(3_100); expect(end).toHaveBeenCalledTimes(1); });
  it("closed by us: nothing is said about it later, and the next talk is not touched by the last", async () => {
    const { ctx, end, mic } = await open(); track.mute(true); mic.close(); ctx.stubborn = true; ctx.set("interrupted"); track.dispatchEvent(new Event("ended"));
    await vi.advanceTimersByTimeAsync(10_000); expect(end).not.toHaveBeenCalled(); expect(ctx.resumed).toBe(0); expect(track.stopped).toBe(true);
  });
});

describe("her voice", () => {
  const make = () => { const ctx = new Ctx(), on: boolean[] = [], voice = new Voice(as<AudioContext>(ctx), (x) => on.push(x)); return { ctx, on, voice }; };
  /** The sound's clock goes with the time. */
  const run = async (ctx: Ctx, seconds: number) => { for (let i = 0; i < seconds * 20; i++) { ctx.currentTime += 0.05; await vi.advanceTimersByTimeAsync(50); } };
  it("is heard as long as it sounds", async () => {
    const { ctx, on, voice } = make(); voice.push(new Int16Array(24_000 * 2)); expect(voice.sounding()).toBe(true);
    await run(ctx, 1.5); expect(voice.sounding()).toBe(true); await run(ctx, 1); expect(voice.sounding()).toBe(false); expect(on).toEqual([true, false]);
  });
  it("stands still: she is not speaking any more, and goes on when the sound does", async () => {
    const { ctx, on, voice } = make(); voice.push(new Int16Array(24_000 * 5)); await run(ctx, 1); expect(voice.sounding()).toBe(true);
    await vi.advanceTimersByTimeAsync(5_000); expect(voice.sounding()).toBe(false); await vi.advanceTimersByTimeAsync(1_000); expect(on).toEqual([true, false]);
    await run(ctx, 1); expect(voice.sounding()).toBe(true); expect(on).toEqual([true, false, true]); await run(ctx, 4); expect(on).toEqual([true, false, true, false]);
  });
});

it("its part of the sound did not come: the next tap begins with a new one", async () => {
  let broken = true;
  vi.stubGlobal("window", { AudioContext: class extends Ctx { audioWorklet = { addModule: async () => { if (broken) throw new Error("no line"); } }; async close() { this.state = "closed"; } } });
  const first = wakeSound()!; await expect(new Mic(() => {}, () => {}).open(first)).rejects.toThrow(); broken = false;
  const next = wakeSound()!; expect(next).not.toBe(first); await new Mic(() => {}, () => {}).open(next); expect(wakeSound()).toBe(next);
});

describe("the phone's own question", () => {
  it("allowed, refused, no microphone", async () => {
    expect(await allowMic()).toBe("yes"); expect(track.stopped).toBe(true);
    ask = async () => { throw Object.assign(new Error("no"), { name: "NotAllowedError" }); }; expect(await allowMic()).toBe("denied");
    await expect(new Mic(() => {}, () => {}).open(as<AudioContext>(new Ctx()))).rejects.toMatchObject({ why: "denied" });
    ask = async () => { throw Object.assign(new Error("no"), { name: "NotFoundError" }); }; expect(await allowMic()).toBe("none");
    await expect(new Mic(() => {}, () => {}).open(as<AudioContext>(new Ctx()))).rejects.toBeInstanceOf(NoMic);
  });
});
