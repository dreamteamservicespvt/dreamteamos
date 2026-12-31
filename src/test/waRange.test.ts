import { describe, expect, it } from "vitest";
import { nextRange, pickRange, rangeText } from "@/utils/waRange";

const people = Array.from({ length: 450 }, (_, i) => ({ phone: String(919000000000 + i), name: i % 2 ? "" : `Shop ${i + 1}`, stopped: i === 4 }));
const copied = (n: number) => Object.fromEntries(people.slice(0, n).map((p) => [p.phone, 1]));

describe("copy from – to", () => {
  it("goes on where she stopped: 1 to 200, 201 to 400, 401 to 450", () => {
    expect([0, 200, 400, 450].map((n) => nextRange(people, copied(n)))).toEqual([{ from: 1, to: 200 }, { from: 201, to: 400 }, { from: 401, to: 450 }, { from: 1, to: 200 }]);
    expect(nextRange([], {})).toEqual({ from: 1, to: 0 });
    // Somebody missed in between comes first; one who asked for no more offers never holds it up.
    const { [people[9].phone]: _x, ...rest } = copied(200);
    expect(nextRange(people, rest).from).toBe(10);
    const { [people[4].phone]: _y, ...stopped } = copied(200);
    expect(nextRange(people, stopped).from).toBe(201);
  });
  it("leaves out who asked for no more offers, counts who was copied before, refuses a wrong range", () => {
    expect(pickRange(people, 1, 200, copied(50))).toMatchObject({ ok: true, stopped: 1, before: 49 });
    expect(pickRange(people, 1, 200, {}).list).toHaveLength(199);
    for (const [a, b] of [[0, 5], [6, 5], [1, 451], [NaN, 5]]) expect(pickRange(people, a, b, {})).toMatchObject({ ok: false, list: [] });
    expect(rangeText(people.slice(0, 2), true)).toBe("Shop 1 - +919000000000\n+919000000001");
    expect(rangeText(people.slice(0, 2), false)).toBe("+919000000000\n+919000000001");
  });
});
