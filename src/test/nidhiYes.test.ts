import { describe, expect, it } from "vitest";
import { agrees, matchDrafts, plainNo, sameDraft, saysSave, yesOrNo, type Draft } from "@/utils/nidhiDrafts";
import { askedToSave, saysNew, type SavedLine } from "@/utils/nidhiWords";
import { LONGEST, Recorder, pictureOf, recordingOf, sourceOf, together } from "@/services/nidhi/source";
import { MIC_RATE, PIECE } from "@/utils/pcm";

/** What is a yes, a no, a word for saving; which draft is which; what belongs to a recording (review of 2026-12-23). */

const draft = (more: Partial<Draft> = {}): Draft => ({ kind: "expense", amount: 350, date: "2026-12-23", category: "Food & refreshments", description: "Tea", accountId: "cash", guessed: {}, ...more });

describe("yes, no, and neither", () => {
  it.each(["avunu", "haa", "haa andi", "ok save chey", "save", "haa pettey", "cheseyandi", "petteseyyandi", "sare raasey", "avunu, anni save cheseyandi", "yes please", "అవును", "సేవ్ చేయండి", "సరే చేసేయ్", "ok go ahead", "kaanivvu"])("yes: %s", (s) => expect(yesOrNo(s)).toBe("yes"));
  it.each(["cash nundi pettu", "ninna date pettu", "nalugu vandalu pettu", "petrol kuda add chey", "Ramesh ki pettu", "save ayyinda?", "chesava", "save cheyyana", "entha undi", "", "tea 350", "400 pettandi", "పెట్రోల్ కూడా యాడ్ చేయి", "avunu, inka petrol 200"])("neither: %s", (s) => expect(yesOrNo(s)).toBeNull());
  it.each(["vaddu", "kaadu", "ledu", "no", "aagu", "save cheyyaku vaddu", "వద్దు", "కాదు 400"])("no: %s", (s) => expect(yesOrNo(s)).toBe("no"));
  it("a yes among other words is enough to believe her, a no among them is not", () => {
    for (const s of ["haa sir, pettandi", "ok adi correct ye petteyandi sir", "\u{1F44D}", "\u{1F64F}\u{1F64F}", "avunu tea ki"]) expect(agrees(s)).toBe(true);
    for (const s of ["rent epudu kattali", "haa kaadu", "ok na?", "tea 350", "\u{1F914}"]) expect(agrees(s)).toBe(false);
  });
  it("throwing away needs a plain no", () => {
    for (const s of ["vaddu", "save cheyyaku", "cancel", "vaddu andi", "delete chesey", "theeseyandi", "వద్దు"]) expect(plainNo(s)).toBe(true);
    for (const s of ["petrol vaddu", "vaddu, 400 pettu", "ledu", "kaadu 400", "save chey", "tea cancel cheyyi, petrol unchu"]) expect(plainNo(s)).toBe(false);
  });
  it("the saving asked for in the same breath", () => {
    for (const s of ["tea 350 save chesey", "టీ మూడు వందల యాభై సేవ్ చేసేయ్", "petrol 200, inkemi ledu, save chey", "350 tea save"]) expect(saysSave(s)).toBe(true);
    for (const s of ["tea 350", "save ayyinda?", "save cheyyaku", "tea 350 save cheyyoddu", "nenu save chesthunna dabbu entha"]) expect(saysSave(s)).toBe(false);
  });
});

describe("she asked whether to save", () => {
  it.each(["Inkemaina add cheyyana?", "Petrol kuda add cheyyana?", "Vere account nundi pettana leda DTS nundi pettana?", "ఇంకేమైనా యాడ్ చేయాలా?", "Cash nundi pettana, leka DTS nundi pettana?"])("no, that is another question: %s", (s) => expect(askedToSave(s)).toBe(false));
  it.each(["Tea ki ₹350, Cash nundi. Correct ah?", "Sare na?", "Ok na andi?"])("yes: %s", (s) => expect(askedToSave(s)).toBe(true));
});

describe("is there something new since the last saving", () => {
  const tea: SavedLine[] = [{ kind: "expense", amount: 350, what: "Tea", category: "Food & refreshments", account: "Cash" }];
  it.each(["save ayyinda?", "avunu", "inka emi ledu", "thanks", "tea save chesava", "350 ye na", "సేవ్ అయ్యిందా", "cash lo entha undi", "sare chalu"])("no: %s", (s) => expect(saysNew(s, tea, [11800])).toBe(false));
  it.each(["petrol 500", "ఆటో కి వంద", "Ramesh ki ichanu", "kaadu 400", "electricity bill"])("yes: %s", (s) => expect(saysNew(s, tea, [11800])).toBe(true));
  it("the balance she has just told is nothing new, nor is the sum of several", () => { expect(saysNew("11,800 ah", tea, [11800])).toBe(false); expect(saysNew("850 anni", [...tea, { ...tea[0], what: "Petrol", amount: 500 }])).toBe(false); });
});

describe("which draft is which", () => {
  it("the same", () => { expect(sameDraft(draft(), draft({ id: 4, guessed: { account: true }, held: true }))).toBe(true); expect(sameDraft(draft(), draft({ amount: 351 }))).toBe(false); expect(sameDraft(draft({ party: undefined }), draft({ party: "" }))).toBe(true); });
  it("put right, moved, and added to", () => {
    const tea = draft(), petrol = draft({ description: "Petrol", amount: 500 });
    expect(matchDrafts([tea, petrol], [petrol, draft({ amount: 400 })])).toEqual([{ at: 1, sure: true }, { at: 0, sure: true }]);
    expect(matchDrafts([tea], [draft({ description: "Chai" })])).toEqual([{ at: 0, sure: true }]); // same amount, same day
    expect(matchDrafts([tea], [tea, petrol])).toEqual([{ at: 0, sure: true }, { at: -1, sure: false }]);
    expect(matchDrafts([tea], [draft({ description: "Coffee", amount: 90 })])).toEqual([{ at: 0, sure: false }]); // in its place, perhaps another
    expect(matchDrafts([tea], [draft({ description: "Coffee", amount: 90 }), petrol])).toEqual([{ at: -1, sure: false }, { at: -1, sure: false }]);
    expect(matchDrafts([tea, tea], [tea])).toEqual([{ at: 0, sure: true }]);
  });
});

describe("the recording of one entry", () => {
  const loud = (n = 9000) => new Int16Array(PIECE).fill(n), quiet = () => new Int16Array(PIECE);
  const say = (r: Recorder, n: number, value = 9000) => { for (let i = 0; i < n; i++) r.hear(loud(value)); };
  it("words that come late are still in it; the next sentence has its own", () => {
    const r = new Recorder(); say(r, 20); const first = r.take(); r.said("tea ki 350"); r.next(); say(r, 30, 7000); r.said("petrol 500"); const second = r.take();
    expect(recordingOf([first])!.spoken).toMatchObject({ seconds: 0.8, text: "tea ki 350" }); expect(recordingOf([second])!.spoken).toMatchObject({ seconds: 1.2, text: "petrol 500" });
    expect(recordingOf([first, second])!.spoken).toMatchObject({ seconds: 2, text: "tea ki 350 petrol 500" });
  });
  it("what is said while she answers is the next one's", () => {
    const r = new Recorder(); say(r, 20); r.said("cash entha undi"); r.answers(); say(r, 12); const over = r.over(); r.said("petrol 500"); const next = r.take();
    expect(recordingOf([over])!.spoken.seconds).toBe(0.8); expect(recordingOf([next])!.spoken).toMatchObject({ seconds: 0.5, text: "petrol 500" }); expect(r.spoke).toBe(false);
  });
  it("a click is no word, a silence is not kept, and it is never longer than the server takes", () => {
    const r = new Recorder(); say(r, 1); expect(r.spoke).toBe(false); expect(recordingOf([r.take()])).toBeNull();
    say(r, 10); for (let i = 0; i < 400; i++) r.hear(quiet()); say(r, 10); expect(r.still).toBe(0); expect(r.take().pcm.length).toBeLessThan(45);
    say(r, LONGEST + 50); expect(r.full).toBe(true); expect(r.take().pcm).toHaveLength(LONGEST); expect(LONGEST * PIECE).toBe(75 * MIC_RATE);
    say(r, 10); r.cut(); expect(r.spoke).toBe(false); expect(recordingOf([r.take()])).toBeNull();
  });
  it("a photo and what was said about it are one; the last photo counts", () => {
    const a = { data: new Uint8Array(1), type: "image/jpeg", url: "a" }, b = { ...a, url: "b" };
    expect(together(null, sourceOf())).toBeNull(); expect(together(sourceOf(), sourceOf({ picture: a }))!.picture).toBe(a);
    const both = together(sourceOf({ picture: a }), sourceOf({ pcm: [loud()], words: [{ text: "tea" }] }))!; expect(both).toMatchObject({ picture: a, words: [{ text: "tea" }] }); expect(both.pcm).toHaveLength(1);
    expect(pictureOf([sourceOf({ picture: a }), sourceOf(), sourceOf({ picture: b })])).toBe(b); expect(pictureOf([sourceOf()])).toBeNull();
  });
});
