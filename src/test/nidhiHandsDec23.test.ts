import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/services/firebase", () => ({ auth: { currentUser: null }, db: {} }));
import { allDone, type Item, type Picture } from "@/services/nidhi/nidhi";
import { NidhiOut } from "@/services/nidhi/api";
import { Line, begin, calls, flush, hand, says, settle, speak, tea, texts, world } from "./nidhiWorld";

/** What three judges asked for on 2026-12-23: she works without internet, can be read and not heard, gives back what was put away, and leaves when all is done. */

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-23T11:00:00+05:30")); Line.all = []; });
afterEach(() => { vi.useRealTimers(); });

type World = ReturnType<typeof world>;
const last = (w: World): Item => w.nidhi.get().items.at(-1)!;
const type = async (w: World, words: string, picture?: Picture) => { w.nidhi.ask(words, picture); await settle(); };
const drafted = async (w: World) => { w.answers.push(calls("draft_entries", tea)); await type(w, "tea 350 cash"); };

describe("without internet, and without anybody at Google", () => {
  it("a plain sentence is on the card at once, a typed yes saves it, and the phone keeps it", async () => {
    const w = world(); w.online = false;
    await type(w, "petrol 500 cash");
    expect(w.nidhi.get().drafts).toMatchObject([{ kind: "expense", amount: 500, accountId: "cash", category: "Travel", description: "Petrol" }]);
    expect(last(w)).toMatchObject({ who: "her", text: expect.stringMatching(/^Internet ledu, ayina paravaledu\. .*₹500.*save cheyyana\?$/i) });
    await type(w, "avunu");
    expect(w.asked).toEqual([]); expect(w.saved).toHaveLength(1);
    expect(w.nidhi.get().items.find((i) => i.who === "saved")).toMatchObject({ kept: true });
  });
  it("no key has anything left: the same, and no word about the internet", async () => {
    const w = world(); w.answers = [new NidhiOut("busy")];
    await type(w, "petrol 500 cash");
    expect(w.nidhi.get().drafts).toHaveLength(1); expect(texts(w.nidhi).at(-1)).toMatch(/^her:(?!Internet).*cheyyana\?$/);
  });
  it("another thing comes to what waits; the same thing again puts it right", async () => {
    const w = world(); w.online = false;
    await type(w, "petrol 500 cash"); await type(w, "tea 40"); expect(w.nidhi.get().drafts.map((d) => [d.description, d.amount])).toEqual([["Petrol", 500], ["Tea", 40]]);
    await type(w, "petrol 450 cash"); expect(w.nidhi.get().drafts.map((d) => d.amount).sort()).toEqual([40, 450]);
  });
  it("the photo that came with the words goes with the entry", async () => {
    const w = world(), picture: Picture = { data: new Uint8Array([7]), type: "image/jpeg", url: "blob:7" }; w.online = false;
    await type(w, "petrol 500 cash", picture); await w.nidhi.saveNow(); await settle();
    expect(w.attached).toMatchObject([{ picture }]);
  });
  it("a plain question is answered with the book's own card", async () => {
    const w = world(); w.online = false;
    await type(w, "Cash lo entha undi?");
    expect(texts(w.nidhi)).toEqual(["me:Cash lo entha undi?", "card:figures", expect.stringMatching(/^her:Internet ledu.*lekka/)]);
  });
  it("what it is not sure of it does not put down, and the same trouble stands there once", async () => {
    const w = world(); w.online = false;
    await type(w, "tea 20 coffee 30"); await type(w, "petrol 500 kaadu 400");
    expect(w.nidhi.get().drafts).toEqual([]);
    const notes = w.nidhi.get().items.filter((i) => i.who === "note");
    expect(notes).toMatchObject([{ again: true, brief: true }, { again: true, form: true }]); expect(notes[1]).not.toHaveProperty("brief");
    // Done on the form instead: nothing is left to be made a second time.
    w.nidhi.settled(notes[1].id); expect(w.nidhi.get().items.filter((i) => i.who === "note")).toHaveLength(1);
    w.online = true; w.nidhi.again(notes[1].id); await settle(); expect(w.asked).toEqual([]);
  });
  it("the microphone says how to go on without it", async () => {
    const w = world(); w.online = false; w.nidhi.talk(); await settle();
    expect(last(w)).toMatchObject({ who: "note", form: true, text: expect.stringMatching(/type cheyyandi/) }); expect(w.nidhi.get().mood).toBe("caring");
  });
});

describe("taken off the screen", () => {
  it("one tap brings it back, with its photo; she asks again, and a yes is a yes", async () => {
    const w = world(), picture: Picture = { data: new Uint8Array([1]), type: "image/jpeg", url: "blob:1" };
    w.answers.push(calls("draft_entries", tea)); await type(w, "snacks", picture);
    w.nidhi.dropNow(); expect(w.nidhi.get().drafts).toEqual([]);
    const row = w.nidhi.get().items.find((i) => i.who === "dropped")!; expect(row).toMatchObject({ drafts: [{ description: "Tea", amount: 350 }] });
    w.nidhi.bringBack(row.id);
    expect(w.nidhi.get().drafts).toHaveLength(1); expect(w.nidhi.get().items.some((i) => i.who === "dropped")).toBe(false); expect(texts(w.nidhi).at(-1)).toMatch(/cheyyana\?$/);
    await type(w, "avunu"); expect(w.saved).toHaveLength(1); expect(w.attached).toMatchObject([{ picture }]);
    w.nidhi.bringBack(row.id); expect(w.nidhi.get().drafts).toEqual([]); // not a second time
  });
  it("one of two: its own row, the other stays", async () => {
    const w = world(); w.answers.push(calls("draft_entries", { entries: [tea.entries[0], { ...tea.entries[0], what_for: "Petrol", amount: 200 }] })); await type(w, "tea 350 petrol 200");
    const [first] = w.nidhi.get().drafts; w.nidhi.setDraft(first.id!, null);
    expect(w.nidhi.get().drafts.map((d) => d.description)).toEqual(["Petrol"]); expect(texts(w.nidhi).at(-1)).toBe("dropped:Tea");
    w.nidhi.bringBack(last(w).id); expect(w.nidhi.get().drafts.map((d) => d.description)).toEqual(["Petrol", "Tea"]);
  });
  it("dropped by a word to her, it comes back just the same", async () => {
    const w = world(); await drafted(w); await type(w, "vaddu"); expect(texts(w.nidhi)).toContain("dropped:Tea");
  });
});

describe("saved, to the eye", () => {
  it("the draft goes and the saved row comes in one and the same moment, with a smile", async () => {
    const w = world(); await drafted(w);
    const seen: string[] = []; w.nidhi.watch(() => { const s = w.nidhi.get(); seen.push(`${s.drafts.length}${s.items.some((i) => i.who === "saved") ? " saved" : ""}`); });
    await w.nidhi.saveNow(); await settle();
    expect(seen).not.toContain("0"); expect(seen).toContain("0 saved"); expect(w.nidhi.get().mood).toBe("happy");
  });
  it("the smile outlasts her words", async () => {
    const w = world(); const line = await begin(w); await hand(line, "draft_entries", tea);
    await w.nidhi.saveNow(); await settle(); expect(w.nidhi.get().mood).toBe("happy"); // at once, before she has said a word
    line.says("", "సేవ్ అయ్యింది"); w.voiceChange(true); expect(w.nidhi.get().mood).toBe("lively"); await vi.advanceTimersByTimeAsync(3_000); w.voiceChange(false);
    await vi.advanceTimersByTimeAsync(3_000); expect(w.nidhi.get().mood).toBe("happy"); await vi.advanceTimersByTimeAsync(3_000); expect(w.nidhi.get().mood).toBe("listen");
  });
  it("she is told to say no balance", async () => {
    const w = world(); const line = await begin(w); await hand(line, "draft_entries", tea); await w.nidhi.saveNow(); await settle();
    const note = JSON.stringify(line.sent.at(-1)); expect(note).toContain("only that it is saved"); expect(note).not.toContain("11,800");
    expect(w.nidhi.get().items.find((i) => i.who === "saved")).toMatchObject({ now: { account: "Cash", balance: 11_800 } });
  });
});

describe("read, not heard", () => {
  it("nothing reaches the loudspeaker, not even the hello; the words stand there and the talk goes on", async () => {
    const hello = vi.fn(async () => new ArrayBuffer(8)); let quiet = true;
    const w = world({ quiet: () => quiet, hello }); const line = await begin(w);
    speak(w); line.says("హలో", "చెప్పండి"); await settle();
    expect(hello).not.toHaveBeenCalled(); expect(w.played).toBe(0); expect(texts(w.nidhi).at(-1)).toBe("her:Cheppandi"); expect(w.nidhi.get()).toMatchObject({ line: "on", speaking: false, mood: "listen" });
    quiet = false; line.says("సరే", "ఓకే"); await settle(); expect(w.played).toBe(1);
  });
  it("switched off in the middle of a word she stops", async () => {
    let quiet = false; const w = world({ quiet: () => quiet }); await begin(w); w.voiceChange(true);
    w.nidhi.quieted(); expect(w.stopped).toBe(0);
    quiet = true; w.nidhi.quieted(); expect(w.stopped).toBe(1); expect(w.nidhi.get().speaking).toBe(false);
  });
});

describe("done, and gone", () => {
  const talk = async () => { const onOver = vi.fn(), w = world({ onOver }), line = await begin(w); return { onOver, w, line }; };
  it("saved and quiet: the room closes by itself, and not before", async () => {
    const { onOver, w, line } = await talk(); await hand(line, "draft_entries", tea);
    expect(allDone(w.nidhi.get())).toBe(false); await w.nidhi.saveNow(); await settle(); line.says("", "సేవ్ అయ్యింది"); await settle();
    expect(allDone(w.nidhi.get())).toBe(true);
    await vi.advanceTimersByTimeAsync(10_000); expect(onOver).not.toHaveBeenCalled(); await vi.advanceTimersByTimeAsync(8_000); expect(onOver).toHaveBeenCalledTimes(1); expect(w.nidhi.get().line).toBe("off");
  });
  it("something asked after the saving: the answer is still being read, so it stays open", async () => {
    const { onOver, w, line } = await talk(); await hand(line, "draft_entries", tea); await w.nidhi.saveNow(); await settle();
    await hand(line, "look_up", { about: "balance" }); line.says("క్యాష్ లో ఎంత ఉంది", "పదకొండు వేలు"); await settle();
    expect(allDone(w.nidhi.get())).toBe(false); await vi.advanceTimersByTimeAsync(60_000); expect(w.nidhi.get().line).toBe("off"); expect(onOver).not.toHaveBeenCalled();
  });
  it("goodbye: closed at once; with an entry still waiting only the talk ends", async () => {
    const a = await talk(); await hand(a.line, "end_talk"); a.line.says("బై", "బై బై"); await settle(); await vi.advanceTimersByTimeAsync(3_000);
    expect(a.onOver).toHaveBeenCalledTimes(1);
    const b = await talk(); await hand(b.line, "draft_entries", tea); await hand(b.line, "end_talk"); b.line.says("బై", "బై బై"); await settle(); await vi.advanceTimersByTimeAsync(3_000);
    expect(b.w.nidhi.get()).toMatchObject({ line: "off", drafts: [{ amount: 350 }] }); expect(b.onOver).not.toHaveBeenCalled();
  });
  it("taken back with Undo it is not done", async () => {
    const w = world(); await drafted(w); await w.nidhi.saveNow(); await settle(); expect(allDone(w.nidhi.get())).toBe(true);
    await w.nidhi.undoNow(w.nidhi.get().items.find((i) => i.who === "saved")!.id); expect(allDone(w.nidhi.get())).toBe(false);
  });
});

describe("words that sound as if it were done", () => {
  it("written: 'raasanu' with the question after it is said in the app's own words", async () => {
    const w = world(); w.answers = [calls("draft_entries", tea, "Tea ki ₹350 raasanu. Save cheyyana?"), says("Pettanu andi")];
    await type(w, "tea 350 cash"); expect(texts(w.nidhi).at(-1)).toMatch(/^her:(?!.*raasanu).*₹350.*cheyyana\?$/);
    await type(w, "inka?"); expect(texts(w.nidhi).at(-1)).toMatch(/cheyyana\?$/);
  });
  it("spoken: 'రాశాను' and no question, she is set right; a reminder that was noted is no such thing", async () => {
    const w = world(); const line = await begin(w); await hand(line, "draft_entries", tea);
    line.says("టీ కి మూడు వందల యాభై", "టీ కి మూడు వందల యాభై రాశాను."); await settle(); expect(JSON.stringify(line.sent.at(-1))).toContain("Nothing is saved yet"); expect(w.saved).toEqual([]);
    const b = world(), other = await begin(b); await hand(other, "remind_me", { what: "Rent", date: "2027-01-01" }); const n = other.sent.length;
    other.says("ఒకటో తారీఖు రెంట్ గుర్తు చెయ్యి", "పెట్టాను అండి."); await settle(); await flush(); expect(other.sent.length).toBe(n);
  });
});
