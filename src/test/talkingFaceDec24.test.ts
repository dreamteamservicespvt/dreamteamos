import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { AWAKE, SHUT, changes, mouthOf, runsOn, way, type Footage } from "@/utils/talkingFace";

// The owner (2026-12-24): "the lip-sync is not natural". While she speaks she is made of real pictures of herself, chosen by her voice.

/** Two films: in each the mouth opens and closes slowly; the head stands a little elsewhere in the second. A blink in the first. */
const N = 40;
const footage = (): Footage => {
  const at = (i: number) => (i % 20 < 10 ? i % 20 : 20 - (i % 20)) / 10;
  return {
    n: N, film: Array.from({ length: N }, (_, i) => (i < 20 ? 0 : 1)), open: Float32Array.from({ length: N }, (_, i) => 0.004 + 0.2 * at(i)), wide: new Float32Array(N).fill(0.625),
    lid: Float32Array.from({ length: N }, (_, i) => (i === 11 || i === 12 ? 0.02 : 0.2)), pose: Float32Array.from({ length: N * 2 }, (_, i) => (i < N ? 100 : 103)), poses: 2,
  };
};
const f = footage(), cost = changes(f);
const asked = (open: number[]) => open.map((o) => mouthOf({ open: o, wide: 0 }));

describe("the pictures she is made of", () => {
  it("going on in a film costs nothing, and a jump costs", () => {
    expect(cost[3 * N + 4]).toBe(0);
    expect(cost[3 * N + 30]).toBeGreaterThan(1);
    expect(runsOn(f, 3, 4)).toBe(true);
    expect(runsOn(f, 19, 20)).toBe(false);
  });
  it("her mouth does what the voice asks for: open where it is open, shut where it is shut", () => {
    const wish = [0, 0, 0.1, 0.3, 0.5, 0.7, 0.9, 1, 1, 0.8, 0.6, 0.4, 0.2, 0, 0, 0];
    const path = way(f, cost, asked(wish), 0);
    expect(path).toHaveLength(wish.length);
    path.forEach((i, k) => expect(Math.abs(f.open[i] - mouthOf({ open: wish[k], wide: 0 }).open)).toBeLessThan(0.05));
  });
  it("who has just blinked does not blink again", () => {
    const wish = [0.9, 1, 0.9, 0.8, 0.7, 0.6];
    const blinks = (tired: boolean) => way(f, cost, asked(wish), 8, tired).filter((i) => f.lid[i] < SHUT).length;
    expect(blinks(true)).toBe(0);
    expect(AWAKE).toBeGreaterThan(48);
  });
});

it("the pack holds as many pictures as it says, and its place is kept apart by the worker", () => {
  const known = JSON.parse(readFileSync("public/dts-money/talk/1/talk.json", "utf8")) as { n: number; length: number[]; film: number[] };
  expect(known.length).toHaveLength(known.n);
  expect(known.film).toHaveLength(known.n);
  expect(known.length.reduce((a, b) => a + b, 0)).toBe(readFileSync("public/dts-money/talk/1/talk.bin").length);
  expect(readFileSync("public/money-sw.js", "utf8")).toMatch(/\\\/dts-money\\\/talk\\\/[^\n]*openSet\(request, TALK\)/);
});
