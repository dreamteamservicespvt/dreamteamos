import { afterEach, describe, expect, it, vi } from "vitest";
import { FILMED, FIRST, MOVES_A_VISIT, fetchFilms, filmReady, visitOrder, wish } from "@/components/money/nidhi/films";
import { Director, EVERY_FEELING, FETCH_ORDER, LATER, WITH_HANDS, cuesOf, familyOf, feelingsOfHeard, type Feeling, type Seen } from "@/utils/nidhiFeelings";
import { ASKED, BETWEEN, FACE_ONLY, MORE, MOVES } from "@/utils/nidhiMoves";

/** She walks, dances and plays (owner, 2026-12-28: "hand gestures, body language, walking, dance, fun: interactive"). */

const first = (text: string) => feelingsOfHeard(text)[0], said = (text: string): Seen => ({ items: [{ id: 1, who: "me", text }], drafts: [], busy: false }), none: Seen = { items: [], drafts: [], busy: false };

describe("what she is asked to do", () => {
  it("dance, walk, magic, a selfie: she does that one", () => {
    for (const [text, starts] of [["Nidhi okasari dance cheyyi", "dance"], ["bore ga undi", "dance"], ["konchem nadavandi", "walk"], ["oka magic chupinchu", "magic"], ["selfie teesukundam", "selfie"], ["hi-fi ivvu", "high-five"], ["ikkada chaliga undi", "cold"], ["time entha", "clock"]] as const)
      expect(first(text), text).toMatch(new RegExp(`^${starts}`));
  });
  it("money, and somebody ill or in trouble, is answered as before", () => {
    expect(first("train ticket 500 cash")).toBe("listen-nod");
    expect(first("dance class fees 12,000")).toBe("big-eyes");
    expect(familyOf(first("fever ga undi, dance cheyaleka poya"))).toBe("caring");
    expect(first("business baaga nadustundi")).toBeUndefined();
    expect(familyOf(first("pelli ki 50,000 gift"))).toBe("happy");
  });
  it("a birthday: a cake first, and the clapping there was before is still among them", () => {
    expect(feelingsOfHeard("ivaala naa birthday")).toEqual(expect.arrayContaining(["cake-blow", "clap"]));
  });
});

describe("waiting for a move that is still on its way", () => {
  const cues = cuesOf(none, said("dance cheyyi"));
  it("it is shown when it has come, also after \"sare\"; nothing is broken off for it before", () => {
    const here = new Set<Feeling>(["idle", "listen", "tell-soft", "yes"]), d = new Director((f) => here.has(f), () => 0);
    d.tell(cues, 0);
    expect(d.waits(100)).toBe(false);
    expect(d.next("listen", 100)).toBe("listen");
    d.tell([{ suits: ["yes"], weight: 1 }], 1_000);
    expect(d.next("tell", 1_100)).toBe("tell-soft");
    here.add("dance-side");
    expect(d.presses("tell-soft", 5_000)).toBe(true);
    expect(d.next("tell", 5_000)).toBe("dance-side");
    expect(d.waits(5_100)).toBe(false); // once
  });
  it("a saving goes before it, and after a while it is forgotten", () => {
    const d = new Director(() => true, () => 0);
    d.tell(cues, 0);
    d.tell([{ suits: ["thumbs-up"], weight: 3 }], 100);
    expect(d.next("listen", 200)).toBe("thumbs-up");
    d.tell(cues, 1_000);
    expect(d.waits(20_000)).toBe(false);
  });
  it("in the small round picture she does not wave her arms", () => {
    const d = new Director(() => true, () => 0);
    d.tell(cues, 0);
    expect(WITH_HANDS.has(d.next("idle", 1, true)!)).toBe(false);
  });
});

it("moves stand in for an expression now and then, and never while she listens", () => {
  let seed = 11;
  const d = new Director(() => true, () => (seed = (seed * 16807) % 2147483647) / 2147483647), seen = new Set<Feeling>(), listening = new Set<string>();
  for (let t = 0; t < 300; t++) { d.tell([{ suits: ["clap", "smile-big"], weight: 2 }], t * 9_000); seen.add(d.next("happy", t * 9_000)!); listening.add(familyOf(d.next("listen", t * 9_000 + 4_000)!)); }
  expect([...seen].some((f) => familyOf(f) === "move")).toBe(true);
  expect(seen.has("clap")).toBe(true);
  expect(listening.has("move")).toBe(false);
});

it("every name that is written down is one of hers", () => {
  const every = new Set<string>(EVERY_FEELING), moves = new Set<string>(MOVES);
  for (const f of Object.keys(MORE)) expect(every.has(f), f).toBe(true);
  for (const m of [...Object.values(MORE).flat(), ...Object.values(BETWEEN).flat(), ...ASKED.flatMap(([, s]) => s), ...FACE_ONLY]) expect(moves.has(m), m).toBe(true);
});

describe("fetching", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("a visit brings the expressions and some of the moves; over the phone's own internet only the first ones", () => {
    const order = visitOrder(false), later = new Set<Feeling>(LATER);
    expect(new Set(order).size).toBe(order.length);
    expect(order.filter((f) => later.has(f)).length).toBeLessThanOrEqual(MOVES_A_VISIT);
    expect(order.slice(0, 5)).toEqual(FETCH_ORDER.filter((f) => FILMED.has(f)).slice(0, 5));
    expect(visitOrder(true)).toHaveLength(FIRST);
  });
  it("when all of a visit is here, one that is asked for still comes; closed, nothing more", async () => {
    const asked: string[] = [];
    vi.stubGlobal("navigator", { connection: { type: "cellular" } });
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => undefined }));
    vi.stubGlobal("fetch", async (u: string) => { asked.push(u); return { ok: true, headers: { get: () => "video/mp4" }, blob: async () => new Blob() }; });
    const stop = fetchFilms([]);
    await vi.waitFor(() => expect(asked).toHaveLength(FIRST));
    const more = LATER.find((f) => FILMED.has(f))!;
    wish(more);
    await vi.waitFor(() => expect(filmReady(more)).toBeTruthy());
    stop();
    wish(LATER.filter((f) => FILMED.has(f))[1]);
    await new Promise((r) => setTimeout(r, 30));
    expect(asked).toHaveLength(FIRST + 1);
  });
});
