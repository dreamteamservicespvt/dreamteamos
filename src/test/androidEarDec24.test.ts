import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Listener, Matcher, Wake, WIDE, packed, readEar, unpacked, type Sound } from "@/utils/wakeWord";
import { PIECE } from "@/utils/pcm";

/**
 * The Android app hears "Hey Nidhi" with the same network, written once more in C++ (`android-money/app/src/main/cpp`). This makes what the C++ is compared with
 * (`android-money/test/golden.bin`, `check.cpp`, run by the workflow that builds the app) and its copy of the network, and says when either is out of date:
 * then run it once with `MAKE_EAR=1`.
 */
const file = readFileSync("public/dts-money/hey/1/ear.bin");
const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
const RAW = "android-money/app/src/main/assets/ear.raw", GOLDEN = "android-money/test/golden.bin";

function raw(): Buffer {
  const long = new DataView(bytes).getUint32(0, true), base = 4 + long;
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, long)));
  const part = (at: number, n: number) => Buffer.from(bytes, base + at, n), ints = (...n: number[]) => Buffer.from(Int32Array.from(n).buffer), float = (n: number) => Buffer.from(Float32Array.of(n).buffer);
  const out = [Buffer.from("EAR1"), ints(head.layers.length), float(head.floor), part(head.window, 512 * 4), part(head.mel, 257 * 32 * 4), part(head.mean, WIDE * 4)];
  for (const l of head.layers) {
    if (l.k === "pool") { out.push(ints(1, 0, 0, l.t, l.f)); continue; }
    out.push(ints(0, l.out, l.inn, l.kt, l.kf), float(l.scale), part(l.w, l.out * l.inn * l.kt * l.kf * 2), l.b === undefined ? Buffer.alloc(l.out * 4) : part(l.b, l.out * 4));
  }
  return Buffer.concat(out);
}

/** Something like a voice: a few tones that slide and swell, over a hiss, with silence between. Nobody's. */
function sound(pieces: number): Int16Array {
  let seed = 7;
  const roll = () => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return seed / 1_073_741_824 - 1; };
  const pcm = new Int16Array(pieces * PIECE);
  const turn = [0, 0, 0, 0];
  for (let i = 0; i < pcm.length; i++) {
    const t = i / 16_000, word = t % 2.5, on = word > 0.8 && word < 1.7 ? Math.sin(((word - 0.8) / 0.9) * Math.PI) : 0;
    let v = roll() * 14;
    [140, 620, 1700, 2900].forEach((f, k) => { turn[k] += (2 * Math.PI * f * (1 + 0.25 * Math.sin(word * (5 + k)))) / 16_000; v += on * Math.sin(turn[k]) * (4200 / (k + 1)); });
    pcm[i] = Math.round(v);
  }
  return pcm;
}

function golden(): { bin: Buffer; heard: number; taught: string } {
  const ear = readEar(bytes), pieces = 250, pcm = sound(pieces), listener = new Listener(ear), rows: Float32Array[] = [];
  for (let p = 0; p < pieces; p++) rows.push(...listener.push(pcm.subarray(p * PIECE, (p + 1) * PIECE)));
  // Three "takes" out of the sound itself, each twice, through the same packing as on the phone.
  const cut = (from: number, n: number): Sound => { const data = new Float32Array(n * WIDE); for (let i = 0; i < n; i++) data.set(rows[from + i], i * WIDE); return { rows: n, data }; };
  const taught = packed({ limit: 0.2, takes: [[cut(10, 9), cut(11, 9)], [cut(41, 9), cut(42, 8)], [cut(73, 8), cut(72, 9)]] }), model = unpacked(taught)!;
  const matcher = new Matcher(model.takes), near = Float32Array.from(rows, (r) => matcher.push(r)), wake = new Wake(ear, model);
  const heard = Uint8Array.from({ length: pieces }, (_, p) => (wake.push(pcm.subarray(p * PIECE, (p + 1) * PIECE)) ? 1 : 0));
  const buf = (a: ArrayBufferView) => Buffer.from(a.buffer, a.byteOffset, a.byteLength), all = model.takes.flat();
  return { taught, heard: heard.reduce((a, b) => a + b, 0), bin: Buffer.concat([buf(Int32Array.of(pieces, rows.length, all.length, 2)), buf(Float32Array.of(model.limit)), buf(pcm), ...rows.map(buf), buf(near),
    ...all.flatMap((s) => [buf(Int32Array.of(s.rows)), buf(s.data)]), buf(heard)]) };
}

describe("the Android app's ear", () => {
  it("has the same network, and what it is compared with is up to date", () => {
    const { bin, heard, taught } = golden(), net = raw(), sum = (b: Buffer) => createHash("sha256").update(b).digest("hex");
    expect(heard).toBeGreaterThan(0);
    if (process.env.MAKE_EAR) { writeFileSync(RAW, net); writeFileSync(GOLDEN, bin); writeFileSync("android-money/test/taught.json", taught); }
    expect(existsSync(RAW) && sum(readFileSync(RAW))).toBe(sum(net));
    // The numbers of another processor may differ in the last place: the size and the sound itself are compared, the rest is `check.cpp`'s work.
    const kept = readFileSync(GOLDEN);
    expect(kept.length).toBe(bin.length);
    expect(kept.subarray(0, 20 + 250 * PIECE * 2).equals(bin.subarray(0, 20 + 250 * PIECE * 2))).toBe(true);
  });
});
