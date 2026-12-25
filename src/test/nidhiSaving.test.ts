import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/services/firebase", () => ({ auth: { currentUser: null }, db: {} }));
import type { Item, Picture } from "@/services/nidhi/nidhi";
import { NidhiOut } from "@/services/nidhi/api";
import type { Draft } from "@/utils/nidhiDrafts";
import type { Part, Said } from "@/utils/nidhiBrain";
import { Line, begin, calls, flush, hand, hush, later, loud, says, settle, speak, tea, texts, today, world } from "./nidhiWorld";

/**
 * What five reviewers found on 2026-12-23, before Nidhi went out: ways in which something was saved that nobody had agreed to, or said to be saved and was not,
 * or a recording and a photo went to somebody else's entry. One test for each.
 */

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-23T11:00:00+05:30")); Line.all = []; });
afterEach(() => { vi.useRealTimers(); });

const one = (over: object = {}) => ({ entries: [{ type: "expense", amount: 350, what_for: "Tea", category: "Food & refreshments", ...over }] });
const two = (a: object, b: object) => ({ entries: [one(a).entries[0], one(b).entries[0]] });
/** Several tools in one answer. */
const many = (...names: [string, object][]): Said => ({ model: "gemini-3.5-flash-lite", parts: names.map(([name, args]) => ({ functionCall: { name, args: args as Record<string, unknown> } })) });
const photo = (n: number): Picture => ({ data: new Uint8Array([n]), type: "image/jpeg", url: `blob:${n}` });
const lastTo = (line: Line): string => JSON.stringify(line.sent.at(-1));
const told = (w: ReturnType<typeof world>, i = w.asked.length - 1): string => JSON.stringify(w.asked[i]);
const drafted = async (w: ReturnType<typeof world>, args: object = tea, text = "tea 350 cash") => { w.answers.push(calls("draft_entries", args)); w.nidhi.ask(text); await settle(); };

describe("a yes is only a yes", () => {
  it("a correction with a yes word in it goes to her, and nothing is saved", async () => {
    const w = world(); await drafted(w, one());
    expect(w.nidhi.get().drafts[0].accountId).toBe("dts");
    w.answers.push(calls("draft_entries", one({ paid_by: "cash" })));
    w.nidhi.ask("cash nundi pettu"); await settle();
    expect(w.saved).toEqual([]); expect(w.asked).toHaveLength(2);
    expect(w.nidhi.get().drafts).toMatchObject([{ accountId: "cash", amount: 350 }]);
    w.nidhi.ask("haa pettey"); await settle();
    expect(w.saved).toMatchObject([{ accountId: "cash" }]);
  });
  it("an ok to another question of hers is hers to understand; the word for saving itself always works", async () => {
    const w = world(); await drafted(w);
    w.answers.push(says("Inkemaina kharchu undha?")); w.nidhi.ask("hmm chuddam"); await settle();
    w.answers.push(says("Sare, cheppandi.")); w.nidhi.ask("ok"); await settle();
    expect(w.saved).toEqual([]); expect(w.asked).toHaveLength(3);
    w.nidhi.ask("save chey"); await settle();
    expect(w.saved).toHaveLength(1); expect(w.asked).toHaveLength(3);
  });
  it("a no to another question throws nothing away", async () => {
    const w = world(); await drafted(w);
    w.answers.push(says("Inkemaina kharchu undha?")); w.nidhi.ask("hmm chuddam"); await settle();
    w.answers.push(says("Sare. Tea save cheyyana?")); w.nidhi.ask("vaddu"); await settle();
    expect(w.nidhi.get().drafts).toHaveLength(1);
    w.nidhi.ask("vaddu"); await settle();
    expect(w.nidhi.get().drafts).toEqual([]);
  });
  it("yes to her own way of asking, when it is a question about the saving", async () => {
    const w = world(); w.answers.push(calls("draft_entries", tea, "Tea ki ₹350, Cash nundi. Correct ah?")); w.nidhi.ask("tea 350 cash"); await settle();
    w.answers.push(calls("save_drafts", {})); w.nidhi.ask("haa andi sir, anthe"); await settle();
    expect(w.saved).toHaveLength(1);
  });
});

describe("one message after the other", () => {
  it("a typed 'save chey' waits for the correction before it, and saves that", async () => {
    const w = world(); await drafted(w);
    const slow = later<Said>(); w.answers.push(slow.job);
    w.nidhi.ask("kaadu 400"); await settle();
    expect(w.nidhi.get().busy).toBe(true);
    await w.nidhi.saveNow(); expect(w.saved).toEqual([]); // the button, meanwhile
    w.nidhi.ask("save chey"); await settle(); expect(w.saved).toEqual([]);
    slow.done(calls("draft_entries", one({ amount: 400, paid_by: "cash" }))); await settle(); await settle();
    expect(w.saved).toMatchObject([{ amount: 400 }]); expect(w.nidhi.get()).toMatchObject({ drafts: [], busy: false });
  });
  it("the correction never reached her: a typed yes does not save the old amount, and says why; the button does", async () => {
    const w = world(); await drafted(w);
    w.answers.push(new NidhiOut("busy")); w.nidhi.ask("kaadu 400"); await settle();
    w.nidhi.ask("save chey"); await settle();
    expect(w.saved).toEqual([]); expect(texts(w.nidhi).at(-1)).toMatch(/^her:Your last message did not reach me/);
    await w.nidhi.saveNow(); await settle(); expect(w.saved).toMatchObject([{ amount: 350 }]);
  });
  it("put right by hand after that, a typed yes is a yes again", async () => {
    const w = world(); await drafted(w);
    w.answers.push(new NidhiOut("busy")); w.nidhi.ask("kaadu 400"); await settle();
    const d = w.nidhi.get().drafts[0]; w.nidhi.setDraft(d.id!, { ...d, amount: 400 });
    w.nidhi.ask("save chey"); await settle(); expect(w.saved).toMatchObject([{ amount: 400 }]);
  });
  it("two messages that could not be answered: each is tried again by its own note", async () => {
    const w = world(); w.answers.push(new NidhiOut("busy"), new NidhiOut("busy"));
    w.nidhi.ask("tea 200 coffee 150"); w.nidhi.ask("petrol 200 diesel 90"); await settle();
    const notes = w.nidhi.get().items.filter((i): i is Item & { who: "note" } => i.who === "note"); expect(notes).toHaveLength(2);
    w.answers.push(calls("draft_entries", tea)); w.nidhi.again(notes[0].id); await settle();
    expect(told(w)).toContain("tea 200 coffee 150"); expect(w.nidhi.get().items.filter((i) => i.who === "note").map((i) => i.id)).toEqual([notes[1].id]);
    w.answers.push(calls("draft_entries", two({ paid_by: "cash" }, { what_for: "Petrol", amount: 200 }))); w.nidhi.again(notes[1].id); await settle();
    expect(told(w)).toContain("petrol 200 diesel 90"); expect(w.nidhi.get().drafts).toHaveLength(2);
  });
  it("what was saved before the line failed is said, and not offered once more", async () => {
    const w = world(); await drafted(w);
    w.answers.push(many(["save_drafts", {}], ["look_up", { about: "spent" }]), new NidhiOut("busy"));
    w.nidhi.ask("save chesey, ee nela entha ayyindi"); await settle(); await settle();
    expect(w.saved).toHaveLength(1);
    const note = w.nidhi.get().items.at(-1); expect(note).toMatchObject({ who: "note", again: false }); expect(texts(w.nidhi).at(-2)).toMatch(/^her:.*ave/);
    w.nidhi.again(); await settle(); expect(w.saved).toHaveLength(1);
  });
  it("only looked up before it failed: tried again, she goes on from there", async () => {
    const w = world(); w.answers.push(calls("look_up", { about: "balance" }), new NidhiOut("busy")); w.nidhi.ask("cash gurinchi cheppu"); await settle();
    w.answers.push(says("Cash lo ₹12,150 undi.")); w.nidhi.again(); await settle();
    expect(w.asked.at(-1)!.at(-1)!.parts[0].functionResponse?.name).toBe("look_up");
    expect(texts(w.nidhi)).toEqual(["me:cash gurinchi cheppu", "card:figures", "her:Cash lo ₹12,150 undi."]);
  });
  it("a new conversation: an answer to the old one is nobody's", async () => {
    const w = world(), slow = later<Said>(); w.answers.push(slow.job); w.nidhi.ask("tea 350 cash"); await settle();
    w.nidhi.forget(); expect(w.nidhi.get()).toMatchObject({ busy: false, items: [] });
    slow.done(calls("draft_entries", tea)); await settle();
    expect(w.nidhi.get()).toMatchObject({ items: [], drafts: [], busy: false });
    await drafted(w); expect(w.nidhi.get().drafts).toHaveLength(1);
  });
});

describe("she asks first", () => {
  it("drafted and saved in one answer: the drafts stay, and she asks", async () => {
    const w = world(); w.answers.push(many(["draft_entries", tea], ["save_drafts", {}])); w.nidhi.ask("tea 350 cash"); await settle();
    expect(w.saved).toEqual([]); expect(w.nidhi.get().drafts).toHaveLength(1); expect(texts(w.nidhi).at(-1)).toMatch(/cheyyana\?$/);
  });
  it("'save chesey' in the same breath is a yes, unless it is in the book already", async () => {
    const w = world(); w.answers.push(many(["draft_entries", tea], ["save_drafts", {}])); w.nidhi.ask("tea 350 cash save chesey"); await settle();
    expect(w.saved).toHaveLength(1);
    w.answers.push(many(["draft_entries", tea], ["save_drafts", {}])); w.nidhi.ask("tea 350 cash save chesey"); await settle();
    expect(w.saved).toHaveLength(1); expect(texts(w.nidhi).at(-1)).toMatch(/already undi/);
  });
  it("a picture gives no orders: not to save, not to undo, not to remind", async () => {
    const w = world(); await drafted(w); await w.nidhi.saveNow();
    w.answers.push(many(["draft_entries", one({ amount: 900, what_for: "Auto" })], ["save_drafts", {}])); w.nidhi.ask("", photo(1)); await settle();
    expect(w.saved).toHaveLength(1); expect(w.nidhi.get().drafts).toHaveLength(1);
    w.answers.push(many(["undo_last", {}], ["remind_me", { what: "Pay", date: "2027-01-01" }], ["drop_drafts", {}]), says("Idi enti andi?")); w.nidhi.ask("", photo(2)); await settle();
    expect(w.undone).toEqual([]); expect(w.reminded).toEqual([]); expect(w.nidhi.get().drafts).toHaveLength(1);
  });
  it("typed words that are no yes are none for her either", async () => {
    const w = world(); await drafted(w);
    w.answers.push(calls("save_drafts", {})); w.nidhi.ask("rent epudu kattali"); await settle();
    expect(w.saved).toEqual([]); expect(texts(w.nidhi).at(-1)).toMatch(/cheyyana\?$/);
    w.answers.push(calls("save_drafts", {})); w.nidhi.ask("\u{1F44D}"); await settle(); expect(w.saved).toHaveLength(1);
  });
  it("in a talk the same: put down and saved in one go is refused, a spoken yes to what is on the screen is not", async () => {
    const w = world(); const line = await begin(w); await hand(line, "draft_entries", tea);
    line.get({ serverContent: { inputTranscription: { text: "టీ కి మూడు వందల యాభై" } } });
    expect(await hand(line, "save_drafts")).toMatchObject({ saved: false, error: expect.stringContaining("Ask them first") }); expect(w.saved).toEqual([]);
    line.says("", "టీ కి మూడు వందల యాభై. సేవ్ చేయనా?"); await settle();
    expect(await hand(line, "save_drafts")).toMatchObject({ saved: true }); expect(w.saved).toHaveLength(1); // its words come later
  });
  it("in a talk: 'save chesey' heard a moment after she calls for it", async () => {
    const w = world(); const line = await begin(w); await hand(line, "draft_entries", tea);
    const p = hand(line, "save_drafts"); await flush();
    line.get({ serverContent: { inputTranscription: { text: "టీ కి మూడు వందల యాభై, సేవ్ చేసేయ్" } } });
    expect(await p).toMatchObject({ saved: true }); expect(w.saved).toHaveLength(1);
  });
  it("in a talk: seen on the card and agreed before she could ask", async () => {
    const w = world(); const line = await begin(w); line.get({ serverContent: { inputTranscription: { text: "టీ కి మూడు వందల యాభై" } } });
    await hand(line, "draft_entries", tea); line.get({ serverContent: { interrupted: true, turnComplete: true } });
    line.get({ serverContent: { inputTranscription: { text: "అవును" } } });
    expect(await hand(line, "save_drafts")).toMatchObject({ saved: true });
  });
});

describe("saved is what is in the book", () => {
  it("a second entry she only speaks of, seconds after the first saving: she is set right", async () => {
    const w = world(); const line = await begin(w); await hand(line, "draft_entries", tea); line.says("టీ కి మూడు వందల యాభై", "సేవ్ చేయనా?"); await settle();
    line.says("అవును", "సేవ్ అయ్యింది"); await settle(); expect(w.saved).toHaveLength(1);
    const n = line.sent.length;
    line.says("సేవ్ అయ్యిందా?", "అవును, సేవ్ అయ్యింది"); await settle(); expect(line.sent).toHaveLength(n); // true, and left alone
    line.says("పెట్రోల్ కి ఐదు వందలు", "సేవ్ చేశాను"); await settle();
    expect(lastTo(line)).toContain("Nothing was put on the screen"); expect(lastTo(line)).toContain("Tea ₹350"); expect(w.saved).toHaveLength(1);
  });
  it("in writing: the same, asked once more, then the app's own words", async () => {
    const w = world(); await drafted(w); await w.nidhi.saveNow();
    w.answers.push(says("Avunu, save ayyindi.")); w.nidhi.ask("save ayyinda?"); await settle();
    expect(texts(w.nidhi).at(-1)).toBe("her:Avunu, save ayyindi.");
    w.answers.push(says("Petrol ₹500 save chesanu."), says("Save chesanu.")); w.nidhi.ask("petrol 500"); await settle();
    expect(told(w)).toContain("nothing was saved now"); expect(texts(w.nidhi).at(-1)).toBe("her:I did not get that. Please say it once more."); expect(w.saved).toHaveLength(1);
  });
  it("taken back with Undo: it is not saved any more, whatever she says", async () => {
    const w = world(); await drafted(w); await w.nidhi.saveNow();
    await w.nidhi.undoNow(w.nidhi.get().items.find((i) => i.who === "saved")!.id);
    w.answers.push(calls("save_drafts", {}), says("Emi save cheyyali?")); w.nidhi.ask("save chey"); await settle();
    expect(told(w)).toContain("Nothing is on the screen"); expect(w.saved).toHaveLength(1);
  });
  it("a late call for a saving that is done says so, and saves nothing twice", async () => {
    const w = world(); const line = await begin(w); await hand(line, "draft_entries", tea); line.says("టీ", "సేవ్ చేయనా?"); line.says("అవును", "సేవ్ అయ్యింది"); await settle();
    expect(await hand(line, "save_drafts")).toMatchObject({ saved: true, note: expect.stringContaining("Tea ₹350") }); expect(w.saved).toHaveLength(1);
  });
  it("she puts it right while the saving is on its way: told what was saved, and the right one waits by itself", async () => {
    const w = world(), slow = later(); const line = await begin(w); await hand(line, "draft_entries", tea); line.says("టీ", "సేవ్ చేయనా?"); await settle();
    w.slow = slow.job; const save = w.nidhi.saveNow(); await flush(); expect(w.nidhi.get().saving).toBe(true);
    const again = hand(line, "draft_entries", one({ amount: 400, paid_by: "cash" })); await flush(); expect(w.nidhi.get().drafts).toMatchObject([{ amount: 350 }]);
    slow.done(); w.slow = null;
    expect(await again).toMatchObject({ careful: expect.stringContaining("Tea ₹350) was saved just before") });
    await settle(); await save;
    expect(w.saved).toMatchObject([{ amount: 350 }]); expect(w.nidhi.get()).toMatchObject({ saving: false, drafts: [{ amount: 400 }] });
    expect(await hand(line, "undo_last")).toMatchObject({ undone: true, what: "Tea ₹350" }); expect(w.nidhi.get().drafts).toHaveLength(1);
  });
  it("her whole list once more while it is being saved: nothing comes back onto the screen", async () => {
    const w = world(), slow = later(); const line = await begin(w); await hand(line, "draft_entries", tea); line.says("టీ", "సేవ్ చేయనా?"); await settle();
    w.slow = slow.job; void w.nidhi.saveNow(); await flush();
    const again = hand(line, "draft_entries", tea); await flush(); slow.done(); await again; await settle();
    expect(w.nidhi.get().drafts).toEqual([]); expect(w.saved).toHaveLength(1);
  });
  it("two savings at once are one", async () => {
    const w = world(), slow = later(); const line = await begin(w); await hand(line, "draft_entries", tea); line.says("టీ", "సేవ్ చేయనా?"); await settle();
    w.slow = slow.job; void w.nidhi.saveNow(); await flush(); const hers = hand(line, "save_drafts"); await flush(); w.nidhi.setDraft(w.nidhi.get().drafts[0].id!, null); w.nidhi.dropNow();
    slow.done(); expect(await hers).toMatchObject({ saved: true }); await settle(); expect(w.saved).toHaveLength(1);
  });
});

describe("while a draft is open in the form", () => {
  it("nobody else saves, changes or drops it", async () => {
    const w = world(); const line = await begin(w); await hand(line, "draft_entries", tea); line.says("టీ", "సేవ్ చేయనా?"); await settle();
    const id = w.nidhi.get().drafts[0].id!; w.nidhi.onForm(id);
    expect(await hand(line, "save_drafts")).toMatchObject({ saved: false }); expect(await hand(line, "draft_entries", one({ amount: 1 }))).toMatchObject({ error: expect.stringContaining("form") }); expect(await hand(line, "drop_drafts")).toMatchObject({ dropped: false });
    const n = line.sent.length; line.says("అవును", "సేవ్ అయ్యింది"); await settle(); expect(line.sent).toHaveLength(n);
    await w.nidhi.saveNow(); expect(w.saved).toEqual([]); expect(w.nidhi.get().drafts).toMatchObject([{ amount: 350 }]);
    w.nidhi.savedOnForm(id, { kind: "expense", amount: 360, what: "Tea", category: "Food & refreshments", account: "Cash" }, { kind: "expense", id: "form1" }, false, false); w.nidhi.onForm(null);
    expect(w.nidhi.get().drafts).toEqual([]); expect(lastTo(line)).toContain("saved it there: Tea, ₹360");
    await w.nidhi.saveNow(); expect(w.saved).toEqual([]);
  });
});

describe("its own recording, its own photo", () => {
  it("a photo that led to no entry goes with none", async () => {
    const w = world(); w.answers.push(says("Ee payment fail ayyindi, entry avasaram ledu.")); w.nidhi.ask("", photo(1)); await settle();
    await drafted(w); await w.nidhi.saveNow(); expect(w.attached).toEqual([]);
  });
  it("she asks what it is: it goes with the answer", async () => {
    const w = world(); w.answers.push(says("Idi enti andi?")); w.nidhi.ask("", photo(1)); await settle();
    await drafted(w, tea, "tea 350 cash"); expect(w.nidhi.keeps()).toEqual({ voice: false, picture: true }); await w.nidhi.saveNow();
    expect(w.attached).toMatchObject([{ picture: { url: "blob:1" } }]);
  });
  it("two photos, two entries: each has its own; a photo of what is there already goes to it", async () => {
    const w = world(); w.answers.push(calls("draft_entries", tea)); w.nidhi.ask("", photo(1)); await settle();
    w.answers.push(calls("draft_entries", two({ paid_by: "cash" }, { what_for: "Petrol", amount: 500 }))); w.nidhi.ask("petrol", photo(2)); await settle();
    await w.nidhi.saveNow(); await settle();
    expect(w.attached.map((a) => [a.picture?.url, a.refs.length])).toEqual([["blob:1", 1], ["blob:2", 1]]); expect(w.attached[0].refs[0].id).not.toBe(w.attached[1].refs[0].id);
    await drafted(w, one({ what_for: "Auto", amount: 90 }), "auto 90"); w.answers.push(calls("draft_entries", one({ what_for: "Auto", amount: 90 }))); w.nidhi.ask("", photo(3)); await settle();
    expect(told(w)).toContain("belongs to what is on the screen"); await w.nidhi.saveNow(); await settle(); expect(w.attached.at(-1)).toMatchObject({ picture: { url: "blob:3" }, refs: [{}] });
  });
  it("a photo waits with its message when the line is busy", async () => {
    const w = world(); w.answers.push(new NidhiOut("busy")); w.nidhi.ask("tea", photo(1)); await settle();
    w.answers.push(calls("draft_entries", tea)); w.nidhi.again(); await settle(); await w.nidhi.saveNow(); expect(w.attached).toMatchObject([{ picture: { url: "blob:1" } }]);
  });
  it("typed after a talk: without the recording of the talk", async () => {
    const w = world(); const line = await begin(w); speak(w); line.says("క్యాష్ ఎంత ఉంది", "క్యాష్ లో పన్నెండు వేలు ఉంది"); await settle(); w.nidhi.stop();
    await drafted(w); expect(w.nidhi.keeps().voice).toBe(false); await w.nidhi.saveNow(); expect(w.attached).toEqual([]);
  });
  it("spoken and then put right: both recordings; a second entry has only its own", async () => {
    const w = world(); const line = await begin(w); speak(w, 20); line.get({ serverContent: { inputTranscription: { text: "టీ కి మూడు వందల యాభై" } } }); await hand(line, "draft_entries", tea); line.says("", "సేవ్ చేయనా?"); await settle();
    speak(w, 10); line.get({ serverContent: { inputTranscription: { text: "కాదు నాలుగు వందలు" } } }); await hand(line, "draft_entries", one({ amount: 400, paid_by: "cash" })); line.says("", "నాలుగు వందలు. సేవ్ చేయనా?"); await settle();
    speak(w, 15); line.get({ serverContent: { inputTranscription: { text: "పెట్రోల్ ఐదు వందలు" } } }); await hand(line, "draft_entries", two({ amount: 400, paid_by: "cash" }, { what_for: "Petrol", amount: 500 })); line.says("", "సేవ్ చేయనా?"); await settle();
    const p = w.nidhi.saveNow(); await settle(); await p;
    expect(w.saved).toMatchObject([{ amount: 400 }, { amount: 500 }]);
    expect(w.attached.map((a) => a.voice!.spoken.seconds)).toEqual([1.2, 0.6]); expect(w.attached[0].voice!.spoken.text).toBe("Tea ki 350 Kaadu 400"); expect(w.attached[1].voice!.spoken.text).toBe("Petrol 500");
  });
  it("one sentence, two entries: one recording for both", async () => {
    const w = world(); const line = await begin(w); speak(w); await hand(line, "draft_entries", two({}, { what_for: "Petrol", amount: 500 })); line.says("టీ, పెట్రోల్", "సేవ్ చేయనా?"); await settle();
    const p = w.nidhi.saveNow(); await settle(); await p; expect(w.attached).toHaveLength(1); expect(w.attached[0].refs).toHaveLength(2);
  });
  it("something usual, by one tap: nobody's recording, and what waits is still there", async () => {
    const w = world(); const line = await begin(w); speak(w); await hand(line, "draft_entries", tea); line.says("టీ", "సేవ్ చేయనా?"); await settle();
    const usual: Draft = { kind: "expense", amount: 40, date: today, category: "Travel", description: "Petrol", accountId: "cash", guessed: {} };
    const p = w.nidhi.quick(usual); await settle(); expect(await p).toBe(true); expect(w.attached).toEqual([]); expect(w.nidhi.get().drafts).toHaveLength(1);
    w.refuse = true; expect(await w.nidhi.quick(usual)).toBe(false); expect(w.saved).toHaveLength(1);
  });
});

describe("her list, and what was on the screen", () => {
  it("'the typed balance held it' stays with the entry that is put right, and is not given to a new one", async () => {
    const w = world(); await drafted(w); const d = w.nidhi.get().drafts[0]; w.nidhi.setDraft(d.id!, { ...d, held: true });
    w.answers.push(calls("draft_entries", { entries: [{ ...tea.entries[0], amount: 400 }, { ...tea.entries[0], what_for: "Auto", amount: 120 }] })); w.nidhi.ask("kaadu 400, auto 120 kuda"); await settle();
    expect(told(w)).toContain("the typed balance held it already"); expect(w.nidhi.get().drafts.map((x) => [x.description, x.amount, !!x.held])).toEqual([["Tea", 400, true], ["Auto", 120, false]]);
  });
  it("'petrol kuda', and she forgets the tea: it stays", async () => {
    const w = world(); await drafted(w); w.answers.push(calls("draft_entries", one({ what_for: "Petrol", amount: 500 }))); w.nidhi.ask("petrol 500 kuda"); await settle();
    expect(w.nidhi.get().drafts.map((x) => x.description)).toEqual(["Tea", "Petrol"]);
  });
  it("an account nobody has is not passed over: she says which one it is on", async () => {
    const w = world(); w.answers.push(calls("draft_entries", one({ account: "Kotak" })), says("Kotak ane account ledu. DTS nundi pettana?")); w.nidhi.ask("kotak nundi tea 350"); await settle();
    expect(told(w)).toContain("No account in use is called Kotak"); expect(texts(w.nidhi).at(-1)).toContain("Kotak ane account ledu");
    w.answers.push(calls("look_up", { about: "spent", account: "Kotak" }), says("Kotak ledu andi.")); w.nidhi.ask("kotak lo entha kharchu"); await settle();
    expect(w.nidhi.get().items.some((i) => i.who === "card")).toBe(false); expect(told(w)).toContain("There are: DTS, Cash");
  });
  it("only refused: what was on the screen is still there", async () => {
    const w = world(); await drafted(w); w.answers.push(calls("draft_entries", { entries: [{ type: "expense", amount: 9000, what_for: "Salary", category: "Salary" }] }), says("Salaries Pay Salary nundi vasthayi.")); w.nidhi.ask("salary 9000 kuda"); await settle();
    expect(w.nidhi.get().drafts).toMatchObject([{ description: "Tea" }]);
  });
  it("a photo and a talk at the same time: neither throws the other's drafts away", async () => {
    const w = world(); const line = await begin(w), slow = later<Said>(); w.answers.push(slow.job); w.nidhi.ask("", photo(1)); await settle();
    await hand(line, "draft_entries", tea); line.says("టీ", "సేవ్ చేయనా?"); await settle();
    slow.done(calls("draft_entries", one({ what_for: "Petrol", amount: 500 }))); await settle();
    expect(w.nidhi.get().drafts.map((x) => x.description)).toEqual(["Tea", "Petrol"]); expect(lastTo(line)).toContain("2) expense ₹500, Petrol");
    // She has only just been told of it: nobody has agreed yet.
    expect(await hand(line, "save_drafts")).toMatchObject({ saved: false });
  });
});

describe("a talk that does not go as it should", () => {
  it("a photo without an entry: what she found out is what she says", async () => {
    const w = world(); const line = await begin(w); w.answers.push(says("Ee payment fail ayyindi, entry avasaram ledu.")); w.nidhi.ask("", photo(1)); await settle();
    expect(lastTo(line)).toContain("Ee payment fail ayyindi");
  });
  it("a note with a draft waiting: the microphone waits for a new word, and sends only that", async () => {
    const w = world(); await drafted(w); w.keyFails = true; w.nidhi.talk(); await settle(); expect(w.nidhi.get().mic).toBe("note");
    hush(w, 60); await settle(); expect(w.nidhi.get().mic).toBe("note"); expect(w.asked).toHaveLength(1);
    w.answers.push(calls("save_drafts", {})); speak(w, 12); hush(w); await settle(); await settle(); expect(w.nidhi.get().mic).toBe("off"); expect(w.saved).toHaveLength(1);
    const wav = w.asked.at(-1)!.at(-1)!.parts.find((p: Part) => p.inlineData)!.inlineData!.data; expect(wav.length).toBeLessThan(40 * 1280 * 1.4);
  });
  it("her room closed, or another app opened, in the middle of a note: it goes to her; without a word nothing goes", async () => {
    const w = world(); w.keyFails = true; w.nidhi.talk(); await settle(); w.answers.push(calls("draft_entries", { ...tea, heard: "tea 350" }));
    speak(w, 20); w.nidhi.end(); await settle(); expect(w.nidhi.get()).toMatchObject({ mic: "off" }); expect(w.asked).toHaveLength(1); expect(w.nidhi.get().drafts).toHaveLength(1);
    const q = world(); q.keyFails = true; q.nidhi.talk(); await settle(); hush(q, 10); q.nidhi.end(); await settle(); expect(q.nidhi.get().mic).toBe("off"); expect(q.asked).toHaveLength(0);
  });
  it("the line hangs: what was said goes as a recording after a while, and silence does not end it before", async () => {
    const w = world(); w.nidhi.talk(); await flush(); speak(w); await vi.advanceTimersByTimeAsync(6_000); expect(w.nidhi.get().line).toBe("opening");
    await vi.advanceTimersByTimeAsync(5_000); expect(w.nidhi.get()).toMatchObject({ line: "off", mic: "note" });
    w.answers.push(calls("draft_entries", { ...tea, heard: "tea 350" })); hush(w); await settle(); expect(w.nidhi.get().drafts).toHaveLength(1); expect(w.nidhi.keeps().voice).toBe(true);
  });
  it("the line is lost in the middle of a sentence: a recording again; muted, the microphone stays off", async () => {
    const lose = async (w: ReturnType<typeof world>) => { w.keyFails = true; Line.last.drop(); await vi.advanceTimersByTimeAsync(1_000); await flush(); };
    const w = world(); await begin(w); speak(w); await lose(w); expect(w.nidhi.get()).toMatchObject({ line: "off", mic: "note" });
    const m = world(); await begin(m); speak(m); m.nidhi.mute(true); await lose(m); expect(m.nidhi.get()).toMatchObject({ line: "off", mic: "off" }); expect(m.pieces).toBeNull();
  });
  it("a long note is sent when it is as long as one may be, with its beginning", async () => {
    const w = world(); w.keyFails = true; w.nidhi.talk(); await settle(); w.answers.push(calls("draft_entries", { ...tea, heard: "tea" }));
    for (let i = 0; i < 1900 && w.pieces; i++) w.pieces(loud(i < 25 ? 20000 : 9000)); await settle();
    expect(w.nidhi.get().mic).toBe("off"); const wav = atob(w.asked[0].at(-1)!.parts.find((p: Part) => p.inlineData)!.inlineData!.data); expect(wav.length).toBe(44 + 1875 * 1280);
    expect(new Int16Array(Uint8Array.from(wav.slice(44, 48), (c) => c.charCodeAt(0)).buffer)[1]).toBe(20000);
  });
  it("a loud room and nobody who talks with her: it ends, and says so", async () => {
    const w = world(); const line = await begin(w); line.says("హలో", "చెప్పండి"); await settle();
    for (let i = 0; i < 160 && w.pieces; i++) { speak(w, 1); line.get({ serverContent: { inputTranscription: { text: "అరే " } } }); await vi.advanceTimersByTimeAsync(1_000); }
    expect(w.nidhi.get()).toMatchObject({ line: "off", mic: "off" }); expect(texts(w.nidhi).at(-1)).toMatch(/^note:Nobody was talking/);
  });
});

describe("closed, and opened again", () => {
  /** The phone closed the app: what it had kept is all that a new one gets. */
  const again = (w: ReturnType<typeof world>, day = today) => { const kept = w.nidhi.memory(), next = world(); next.day = day; return { next, came: next.nidhi.recall(kept) }; };
  it("the same day: the talk, her question and the entry are there, and a yes saves it without asking her again", async () => {
    const w = world(); await drafted(w); const { next, came } = again(w);
    expect(came).toBe(true); expect(texts(next.nidhi)).toEqual(texts(w.nidhi)); expect(next.nidhi.get().drafts).toMatchObject([{ amount: 350, accountId: "cash", date: today }]);
    next.nidhi.ask("haa"); await settle(); expect(next.asked).toEqual([]); expect(next.saved).toMatchObject([{ amount: 350, accountId: "cash" }]); expect(next.nidhi.get().drafts).toEqual([]);
  });
  it("the next day: only what still waits, on its own day, and she asks again", async () => {
    const w = world(); await drafted(w); const { next, came } = again(w, "2026-12-24");
    expect(came).toBe(true); expect(next.nidhi.get().drafts).toMatchObject([{ amount: 350, date: today }]);
    expect(texts(next.nidhi)).toHaveLength(1); expect(texts(next.nidhi)[0]).toMatch(/^her:.*350.*\?$/);
    next.nidhi.ask("haa"); await settle(); expect(next.asked).toEqual([]); expect(next.saved).toMatchObject([{ amount: 350, date: today }]);
  });
  it("the next day with nothing that waits: a new page", async () => {
    const w = world(); await drafted(w); await w.nidhi.saveNow(); await settle(); expect(w.saved).toHaveLength(1);
    const { next, came } = again(w, "2026-12-24"); expect(came).toBe(false); expect(next.nidhi.get()).toMatchObject({ items: [], drafts: [] });
  });
  it("closed in the middle of the saving: what is on its way into the book is not offered a second time", async () => {
    const w = world(), wait = later(); await drafted(w); w.slow = wait.job; void w.nidhi.saveNow(); await flush();
    const { next } = again(w); expect(next.nidhi.get().drafts).toEqual([]); wait.done(undefined); await settle(); expect(w.saved).toHaveLength(1);
  });
  it("an amount was still missing: she asks for it again, and a yes alone saves nothing", async () => {
    const w = world(); await drafted(w, { entries: [{ type: "expense", what_for: "Tea" }] }, "tea"); const { next } = again(w);
    expect(next.nidhi.get().drafts).toMatchObject([{ amount: null }]); next.answers.push(says("Entha?")); next.nidhi.ask("haa"); await settle(); expect(next.saved).toEqual([]);
  });
});
