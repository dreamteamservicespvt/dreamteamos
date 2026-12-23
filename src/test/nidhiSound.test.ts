import { describe, expect, it } from "vitest";
import { EchoGate, MIC_RATE, MicStream, PIECE, fromBase64, join, loudness, toBase64, trimQuiet, wavOf } from "@/utils/pcm";

const tone = (rate: number, hz: number, seconds: number, loud = 0.5) => Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => loud * Math.sin((2 * Math.PI * hz * i) / rate));
const through = (rate: number, sound: Float32Array, block: number) => { const mic = new MicStream(rate), out: Int16Array[] = []; for (let i = 0; i < sound.length; i += block) out.push(...mic.push(sound.subarray(i, i + block))); return join(out); };
/** How often it crosses zero upwards: its pitch. */
const pitch = (pcm: Int16Array) => { let n = 0; for (let i = 1; i < pcm.length; i++) if (pcm[i - 1] < 0 && pcm[i] >= 0) n++; return (n * MIC_RATE) / pcm.length; };
const piece = (loud: number) => Int16Array.from({ length: PIECE }, (_, i) => Math.round(32767 * loud * Math.SQRT2 * Math.sin(i / 5)));

describe("the microphone's numbers", () => {
  it.each([[48_000, 128], [44_100, 128], [44_100, 1000], [16_000, 77], [24_000, 512]])("from %i a second in blocks of %i keep their length, pitch and loudness", (rate, block) => {
    const pcm = through(rate, tone(rate, 440, 2), block);
    expect(Math.abs(pcm.length - 2 * MIC_RATE)).toBeLessThanOrEqual(PIECE);
    expect(Math.abs(pitch(pcm) - 440)).toBeLessThan(3);
    expect(loudness(pcm.subarray(PIECE))).toBeCloseTo(0.5 / Math.SQRT2, 1);
  });
  it("comes out the same however it is cut", () => expect(through(48_000, tone(48_000, 300, 1), 128)).toEqual(through(48_000, tone(48_000, 300, 1), 4096)));
  it("takes away what would come back as a hiss", () => expect(loudness(through(48_000, tone(48_000, 14_000, 1), 128))).toBeLessThan(0.04));
  it("survives the way through the line", () => { const p = piece(0.3); expect(fromBase64(toBase64(p))).toEqual(p); });
});

describe("the recording", () => {
  it("is a WAV file with the right size and rate", () => {
    const wav = wavOf(piece(0.2)), view = new DataView(wav.buffer);
    expect(String.fromCharCode(...wav.subarray(0, 4), ...wav.subarray(8, 12))).toBe("RIFFWAVE");
    expect(view.getUint32(24, true)).toBe(16_000);
    expect(view.getUint32(40, true)).toBe(PIECE * 2);
    expect(wav.length).toBe(44 + PIECE * 2);
  });
  it("loses the quiet around the words, and is none when nobody spoke", () => {
    const quiet = Array.from({ length: 50 }, () => piece(0.002)), words = Array.from({ length: 20 }, () => piece(0.1));
    expect(trimQuiet(join([...quiet, ...words, ...quiet]))!.length).toBe((20 + 12) * PIECE);
    expect(trimQuiet(join(quiet))).toBeNull();
    expect(trimQuiet(new Int16Array(0))).toBeNull();
  });
});

describe("her own voice in the microphone", () => {
  const run = (levels: number[], hers = true) => { const gate = new EchoGate(); return levels.map((l) => gate.push(piece(l), hers)); };
  it("is not sent", () => expect(run(Array(100).fill(0.012)).every((r) => !r.spoke && r.send.length === 1 && loudness(r.send[0]) === 0)).toBe(true));
  it("lets a person interrupt within 120 ms, with the beginning of the word", () => {
    const out = run([...Array(20).fill(0.008), 0.1, 0.1, 0.1, 0.1]);
    expect(out.findIndex((r) => r.spoke)).toBe(22);
    expect(out[22].send.filter((p) => loudness(p) > 0.05)).toHaveLength(3);
  });
  it("is not opened by a click", () => expect(run([...Array(10).fill(0.006), 0.3, 0.006, 0.006, 0.3, 0.006]).some((r) => r.spoke)).toBe(false));
  it("sends everything when she is quiet", () => { const p = piece(0.001); expect(new EchoGate().push(p, false).send).toEqual([p]); });
});
