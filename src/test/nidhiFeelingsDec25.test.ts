import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { FILMED } from "@/components/money/nidhi/films";
import { Director, EVERY_FEELING, FEELINGS, FETCH_ORDER, WITH_HANDS, cuesOf, familyOf, feelingsOfHeard, feelingsOfSaid, isQuietFilm, type Feeling, type Seen, type SeenItem } from "@/utils/nidhiFeelings";

/** Her face answers what was said and what happened; her mouth does not go with her voice (owner, 2026-12-25). */

const first = (text: string) => feelingsOfHeard(text)[0], family = (text: string) => { const f = feelingsOfHeard(text)[0]; return f && familyOf(f); };
const none: Seen = { items: [], drafts: [], busy: false };
const items = (...i: Omit<SeenItem, "id">[]): SeenItem[] => i.map((x, n) => ({ id: n + 1, ...x }));
const top = (was: Seen, now: Seen) => cuesOf(was, now)[0]?.suits[0];
const all = () => true;

describe("what a person said", () => {
  it("money: the size of it is in her face, and whether it came or went", () => {
    expect(first("tea ki 20 cash")).toBe("yummy");
    expect(first("petrol ki 500 cash")).toBe("listen-nod");
    expect(first("laptop ki 45,000 bank nunchi")).toBe("big-eyes");
    expect(first("2 lakhs machine ki")).toBe("shock");
    expect(first("client nunchi 5000 vachindi")).toBe("smile-big");
    expect(first("1.5 lakh vachayi")).toBe("wow");
    expect(first("tea ki 20, auto ki 150")).toBe("count-fingers");
    expect(first("EMI 8,500 kattanu")).toBe("sigh");
  });
  it("a year, a day and a small number are no money", () => {
    expect(feelingsOfHeard("2026 lo start chesam")).toEqual([]);
    expect(feelingsOfHeard("5 na pampanu")).toEqual([]);
  });
  it("people come before money", () => {
    expect(family("hospital ki 12,000 ayyindi, chala tension ga undi")).toBe("caring");
    expect(family("pelli ki 50,000 gift")).toBe("happy");
    expect(first("5000 poyindi")).toBe("ayyo");
  });
  it("questions, thanks, jokes, goodbyes, corrections", () => {
    expect(family("e nela entha kharchu ayyindi")).toBe("think");
    expect(first("thank you Nidhi")).toBe("heart-hand");
    expect(first("haha manchi joke")).toBe("laugh");
    expect(first("sare bye")).toBe("wave");
    expect(first("kaadu, 400")).toBe("sorry");
    expect(first("repu gurthu cheyyi")).toBe("think-temple");
    expect(first("chala alasipoya")).toBe("comfort");
  });
  it("part of another word is not that word", () => {
    expect(feelingsOfHeard("Chaitanya ki pampanu")).toEqual([]); // no "tea", no "hai"
    expect(family("delhi office")).toBeUndefined(); // no "hi"
    expect(first("steam cleaning 600")).toBe("listen-nod");
  });
});

describe("what she says herself", () => {
  it("asks, does not know, is glad, is sorry", () => {
    expect(feelingsOfSaid("Petrol ki 500 cash. Save cheyana?")[0]).toBe("ask-palm");
    expect(feelingsOfSaid("Naaku teliyadu andi.")[0]).toBe("shrug");
    expect(feelingsOfSaid("Super! Manchi roju.")[0]).toBe("smile-big");
    expect(feelingsOfSaid("Ayyo, avuna.")[0]).toBe("ayyo");
    expect(feelingsOfSaid("Cash lo ₹4,500 undi.")[0]).toBe("tell-below");
    expect(feelingsOfSaid("Malli cheppandi, vinapadaledu.")[0]).toBe("cannot-hear");
  });
});

describe("what happened on the screen", () => {
  it("saved: small is done, large is felt, money that came is a joy", () => {
    const saved = (kind: string, amount: number) => top(none, { ...none, items: items({ who: "saved", lines: [{ kind, amount }] }) });
    expect(saved("expense", 200)).toBe("thumbs-up");
    expect(saved("expense", 40_000)).toBe("sigh");
    expect(saved("income", 3_000)).toBe("smile-big");
    expect(saved("income", 25_000)).toBe("fist-pump");
  });
  it("trouble, a photo, a possible twin, an amount that is missing, several at once", () => {
    expect(top(none, { ...none, items: items({ who: "note", text: "x" }) })).toBe("worried");
    expect(top(none, { ...none, items: items({ who: "me", text: "", picture: "p" }) })).toBe("read-close");
    expect(top(none, { ...none, drafts: [{ id: 1, kind: "expense", amount: 20, twin: {} }] })).toBe("suspicious");
    expect(top(none, { ...none, drafts: [{ id: 1, kind: "expense", amount: null }] })).toBe("doubt-lips");
    expect(top(none, { ...none, drafts: [{ id: 1, kind: "expense", amount: 5 }, { id: 2, kind: "expense", amount: 6 }] })).toBe("count-fingers");
  });
  it("undone, and taken off the screen: understood", () => {
    const was = { ...none, items: items({ who: "saved", lines: [] }) };
    expect(top(was, { ...none, items: [{ ...was.items[0], undone: true }] })).toBe("got-it");
    expect(top(none, { ...none, items: items({ who: "dropped" }) })).toBe("promise");
  });
  it("words that come piece by piece: only the new ones are answered, also one that was cut in two", () => {
    const say = (text: string): Seen => ({ ...none, items: [{ id: 1, who: "me", text }] });
    expect(top(say("thank"), say("thank you petrol ki 500"))).toBe("heart-hand");
    expect(top(say("thank you petrol"), say("thank you petrol ki 500"))).toBe("listen-nod");
    expect(top(say("laptop 45"), say("laptop 45,000"))).toBe("big-eyes");
    const same = say("petrol 500");
    expect(cuesOf(same, same)).toEqual([]);
  });
  it("what was done outweighs what was said", () => {
    expect(top(none, { ...none, items: items({ who: "me", text: "thanks" }, { who: "saved", lines: [{ kind: "expense", amount: 100 }] }) })).toBe("thumbs-up");
  });
});

describe("what is seen next", () => {
  it("a cue is answered with one that suits it, and once", () => {
    const d = new Director(all, () => 0);
    d.tell([{ suits: ["shock", "big-eyes"], weight: 2 }], 0);
    expect(d.presses("listen", 10)).toBe(true);
    expect(d.presses("clap", 10)).toBe(false); // her hands are up: it comes to its end first
    expect(d.next("listen", 20)).toBe("shock");
    expect(familyOf(d.next("listen", 30)!)).toBe("listen");
  });
  it("what is long past is not answered", () => {
    const d = new Director(all, () => 0);
    d.tell([{ suits: ["shock"], weight: 2 }], 0);
    expect(d.presses("idle", 9_000)).toBe(false);
    expect(familyOf(d.next("idle", 9_000)!)).toBe("idle");
  });
  it("small talk does not push away what has happened; something weightier does", () => {
    const d = new Director(all, () => 0);
    d.tell([{ suits: ["thumbs-up"], weight: 3 }], 0);
    d.tell([{ suits: ["yes"], weight: 1 }], 100);
    expect(d.next("tell", 200)).toBe("thumbs-up");
  });
  it("never the same one twice in a row, in any state, for a long time", () => {
    let seed = 7;
    const d = new Director(all, () => (seed = (seed * 16807) % 2147483647) / 2147483647);
    for (const doing of ["idle", "listen", "think", "tell", "happy", "caring", "hello"] as const) {
      const seen: Feeling[] = [];
      for (let t = 0; t < 40; t++) seen.push(d.next(doing, t * 4_000)!);
      expect(new Set(seen).size, doing).toBeGreaterThanOrEqual(4);
      seen.forEach((f, i) => { if (i > 0 && f !== "idle") expect(f, `${doing} ${i}`).not.toBe(seen[i - 1]); });
    }
  });
  it("only films that are here; with none at all the photo stays", () => {
    const d = new Director((f) => f === "idle" || f === "listen", () => 0);
    d.tell([{ suits: ["clap"], weight: 2 }], 0);
    expect(["idle", "listen"]).toContain(d.next("tell", 1));
    expect(new Director(() => false).next("tell", 0)).toBeNull();
  });
  it("in the small round picture nothing below her chin", () => {
    const d = new Director(all);
    for (let t = 0; t < 200; t++) {
      d.tell([{ suits: ["clap", "count-fingers", "smile-big"], weight: 2 }], t);
      expect(WITH_HANDS.has(d.next(t % 2 ? "tell" : "idle", t, true)!)).toBe(false);
    }
  });
  it("she greets once with her hands, then she goes on", () => {
    const d = new Director(all, () => 0.5);
    expect(d.next("hello", 0)).toBe("hello");
    for (let t = 1; t < 10; t++) expect(d.next("hello", t)).not.toBe("hello");
  });
});

it("every expression has a family, is fetched once, and the quiet ones have no hands in them", () => {
  expect(new Set(EVERY_FEELING).size).toBe(EVERY_FEELING.length);
  expect([...FETCH_ORDER].sort()).toEqual([...EVERY_FEELING].sort());
  for (const f of EVERY_FEELING) if (isQuietFilm(f)) expect(WITH_HANDS.has(f)).toBe(false);
  expect(Object.keys(FEELINGS)).toHaveLength(11); // ten of her face, and her moves
});

it("what is written down as filmed is there, and nothing else: a phone would keep a missing one as missing for a year", () => {
  const files = readdirSync(path.resolve(__dirname, "../../public/dts-money/feel/1")).map((f) => f.replace(/\.mp4$/, ""));
  expect([...FILMED].sort()).toEqual(files.sort());
  for (const f of ["idle", "listen", "think", "happy", "caring", "hello"] as const) expect(FILMED.has(f)).toBe(true);
});
