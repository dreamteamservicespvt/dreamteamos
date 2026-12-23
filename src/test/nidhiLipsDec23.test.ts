import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/services/firebase", () => ({ auth: { currentUser: null }, db: {} }));
import { LiveTalk, type LiveEvents } from "@/services/nidhi/live";
import { MOUTH_RATE, MouthReader, shapeAt } from "@/utils/mouthShape";
import { Line, flush, keyOf } from "./nidhiWorld";

// The owner tried her on the phone (2026-12-23): "she is talking but no lip-sync", and the talk fell back to voice notes.

const RATE = 24_000;
/** A made-up voice: the harmonics of 210 Hz (a woman's), louder where this sound has its formants. */
const vowel = (seconds: number, formants: [number, number][], loudness = 0.25): Float32Array => {
  const out = new Float32Array(Math.round(seconds * RATE));
  for (let f = 210; f < 5_000; f += 210) {
    const gain = formants.reduce((g, [at, level]) => g + level * Math.exp(-(((f - at) / 170) ** 2)), 0);
    if (gain > 0.002) for (let i = 0; i < out.length; i++) out[i] += loudness * gain * Math.sin((2 * Math.PI * f * i) / RATE + f);
  }
  return out;
};
const aa = (s = 0.4) => vowel(s, [[780, 1], [1_250, 0.6], [2_600, 0.12]]);
const ee = (s = 0.4) => vowel(s, [[300, 1], [2_500, 0.45], [3_000, 0.35]]);
const oo = (s = 0.4) => vowel(s, [[330, 1], [800, 0.12]]);
const hum = (s = 0.4) => vowel(s, [[230, 0.5]], 0.12);
const still = (s = 0.4) => new Float32Array(Math.round(s * RATE));
const join = (...parts: Float32Array[]) => { const all = new Float32Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; } return all; };
const middle = (track: ReturnType<MouthReader["read"]>, seconds: number) => shapeAt(track, seconds, 0.06);

describe("her lips are read out of the sound of her voice", () => {
  it("one shape for every 10 ms, shut while nothing is said", () => {
    const track = new MouthReader().read(still(1), RATE);
    expect(track).toHaveLength(MOUTH_RATE);
    expect(Math.max(...track.map((s) => s.open))).toBe(0);
  });

  it("opens wide for aa, spreads for ee, rounds for oo, and all but closes for m", () => {
    const track = new MouthReader().read(join(aa(), ee(), oo(), hum()), RATE);
    const [a, e, o, m] = [0.2, 0.6, 1.0, 1.4].map((t) => middle(track, t));
    expect(a.open).toBeGreaterThan(0.6);
    expect(e.open).toBeLessThan(a.open / 2);
    expect(e.wide).toBeGreaterThan(0.3);
    expect(o.wide).toBeLessThan(-0.3);
    expect(m.open).toBeLessThan(0.2);
  });

  it("opens and closes with every syllable, and is shut in the pause", () => {
    const track = new MouthReader().read(join(aa(0.16), hum(0.1), aa(0.16), hum(0.1), aa(0.16), still(0.5)), RATE);
    const open = [0.08, 0.34, 0.6].map((t) => shapeAt(track, t).open), shut = [0.21, 0.47].map((t) => shapeAt(track, t).open);
    expect(Math.min(...open)).toBeGreaterThan(Math.max(...shut) * 2);
    expect(shapeAt(track, 1).open).toBe(0);
  });

  it("a talk comes in pieces of any length: the same lips as for the whole", () => {
    const all = join(aa(), ee(), oo(), hum()), whole = new MouthReader().read(all, RATE), pieces = new MouthReader();
    const got = [], size = Math.round(RATE * 0.04) * 3;
    for (let at = 0; at < all.length; at += size) got.push(...pieces.read(all.slice(at, at + size), RATE));
    expect(got).toHaveLength(whole.length);
    expect(Math.max(...got.map((s, i) => Math.abs(s.open - whole[i].open)))).toBeLessThan(0.001);
  });

  it("a soft voice moves her lips as far as a loud one", () => {
    const soft = aa().map((v) => v * 0.2);
    expect(middle(new MouthReader().read(soft, RATE), 0.2).open).toBeCloseTo(middle(new MouthReader().read(aa(), RATE), 0.2).open, 1);
  });
});

describe("a key whose free talks are used up does not cost her the talk", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-23T22:20:00+05:30")); Line.all = []; });
  afterEach(() => { vi.useRealTimers(); });
  const events = () => ({ ready: vi.fn(), waiting: vi.fn(), heard: vi.fn(), spoke: vi.fn(), voice: vi.fn(), said: vi.fn(), cut: vi.fn(), tool: vi.fn(async () => ({ ok: true })), turn: vi.fn(), closed: vi.fn() }) satisfies LiveEvents;
  /** Google's own word: opened, then closed at once ("You exceeded your current quota"). */
  const refuse = () => { const line = Line.last; line.open(); line.readyState = 3; line.onclose({ code: 1011 }); };
  const begin = async (known: string[] = []) => {
    const on = events(), kept = [...known], asked: string[][] = [];
    const refused = { list: () => [...kept], add: vi.fn((ref: string) => { kept.push(ref); }), forget: vi.fn(() => { kept.length = 0; }) };
    const key = vi.fn(async (skip: string[]) => {
      asked.push([...skip]);
      for (let n = 1; n <= 18; n++) if (!skip.includes(`r${n}`)) return keyOf(n);
      throw new Error("busy");
    });
    const live = new LiveTalk(on, { key, refused, recap: () => "", Socket: Line });
    await live.open(null);
    return { live, on, key, refused, kept, asked };
  };

  it("nine used-up keys in a row are passed in a second, and the tenth is her line", async () => {
    const { on, kept } = await begin();
    const from = Date.now();
    for (let i = 0; i < 9; i++) { refuse(); await flush(); await vi.advanceTimersByTimeAsync(70); await flush(); }
    expect(Date.now() - from).toBeLessThan(1_000);
    expect(on.closed).not.toHaveBeenCalled();
    Line.last.ready();
    expect(on.ready).toHaveBeenCalledTimes(1);
    expect(Line.last.url).toContain("t10");
    expect(kept).toEqual(["r1", "r2", "r3", "r4", "r5", "r6", "r7", "r8", "r9"]);
  });

  it("the next talk does not begin with a key that was refused a moment ago", async () => {
    const { asked } = await begin(["r1", "r2"]);
    expect(asked[0]).toEqual(["r1", "r2"]);
    expect(Line.last.url).toContain("t3");
  });

  it("all of them refused lately: they are tried again rather than giving up at once", async () => {
    const { on, refused } = await begin(Array.from({ length: 18 }, (_, i) => `r${i + 1}`));
    expect(refused.forget).toHaveBeenCalled();
    expect(on.closed).not.toHaveBeenCalled();
    expect(Line.all).toHaveLength(1);
  });

  it("a bad connection is not taken for a used-up key", async () => {
    const { refused } = await begin();
    Line.last.drop(); await vi.advanceTimersByTimeAsync(400);
    expect(refused.add).not.toHaveBeenCalled();
  });
});
