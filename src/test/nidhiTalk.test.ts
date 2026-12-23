import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/services/firebase", () => ({ auth: { currentUser: null }, db: {} }));
import { LiveTalk, type LiveEvents, type TurnDone } from "@/services/nidhi/live";
import type { Picture } from "@/services/nidhi/nidhi";
import { NidhiOut } from "@/services/nidhi/api";
import type { Draft } from "@/utils/nidhiDrafts";
import { Line, calls, flush, keyOf, loud, quiet, says, settle, tea, texts, today, world } from "./nidhiWorld";

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-23T11:00:00+05:30")); Line.all = []; });
afterEach(() => { vi.useRealTimers(); });

describe("the open line", () => {
  const events = () => ({ ready: vi.fn(), waiting: vi.fn(), heard: vi.fn(), spoke: vi.fn(), voice: vi.fn(), said: vi.fn(), cut: vi.fn(), tool: vi.fn(async () => ({ ok: true })), turn: vi.fn<(d: TurnDone) => void>(), closed: vi.fn() }) satisfies LiveEvents;
  let n = 0;
  const start = async (on = events(), key = vi.fn(async (_skip: string[]) => keyOf(++n))) => {
    n = 0;
    const live = new LiveTalk(on, { key, recap: () => "They: tea 350", Socket: Line });
    await live.open(null);
    return { live, on, key };
  };

  it("keeps what is said until she can hear, then sends it in order, the notes first", async () => {
    const { live, on } = await start();
    live.hear(loud()); live.tell("Earlier: tea"); live.hear(quiet());
    const line = Line.last;
    line.open();
    expect(line.sent).toEqual([{ setup: { model: "models/gemini-live-1" } }]);
    line.get({ setupComplete: {} });
    expect(on.ready).toHaveBeenCalledWith(false);
    expect(line.sent[1]).toEqual({ clientContent: { turns: [{ role: "user", parts: [{ text: "[Earlier: tea]" }] }], turnComplete: false } });
    expect(line.sent.slice(2).map((m) => m.realtimeInput.audio.mimeType)).toEqual(["audio/pcm;rate=16000", "audio/pcm;rate=16000"]);
    live.hear(loud());
    expect(line.sent).toHaveLength(5);
  });

  it("carries out what she asks for and answers her under the same number", async () => {
    const { on } = await start(); const line = Line.last; line.ready();
    line.get({ toolCall: { functionCalls: [{ id: "a", name: "look_up", args: { about: "balance" } }] } });
    await flush();
    expect(on.tool).toHaveBeenCalledWith("look_up", { about: "balance" });
    expect(line.sent.at(-1)).toEqual({ toolResponse: { functionResponses: [{ id: "a", name: "look_up", response: { ok: true } }] } });
  });

  it("gives a whole turn at its end: heard, said, done", async () => {
    const { on } = await start(); const line = Line.last; line.ready();
    line.get({ toolCall: { functionCalls: [{ id: "a", name: "draft_entries", args: {} }] } });
    line.says("టీ కి ", "సేవ్ చేయనా?");
    expect(on.heard).toHaveBeenCalledWith("టీ కి");
    expect(on.turn).toHaveBeenCalledWith({ heard: "టీ కి", said: "సేవ్ చేయనా?", tools: ["draft_entries"], cut: false });
    line.get({ serverContent: { interrupted: true } });
    expect(on.cut).toHaveBeenCalled();
  });

  it("a broken line is picked up with the same key and the handle, and nothing said meanwhile is lost", async () => {
    const { live, on, key } = await start(); const first = Line.last; first.ready();
    first.get({ sessionResumptionUpdate: { newHandle: "h1", resumable: true } });
    first.drop();
    expect(on.waiting).toHaveBeenCalled();
    live.hear(loud());
    await vi.advanceTimersByTimeAsync(200);
    const second = Line.last;
    expect(second).not.toBe(first); expect(second.url).toBe(first.url);
    second.ready();
    expect(second.sent[0]).toEqual({ setup: { model: "models/gemini-live-1", sessionResumption: { handle: "h1" } } });
    expect(on.ready).toHaveBeenLastCalledWith(true); expect(second.sent).toHaveLength(2); expect(key).toHaveBeenCalledTimes(1);
  });

  it("without a handle it begins anew with another key, and she is told what was said", async () => {
    const { key } = await start(); Line.last.ready(); Line.last.drop();
    await vi.advanceTimersByTimeAsync(200);
    expect(key).toHaveBeenLastCalledWith(["r1"]);
    Line.last.ready();
    expect(Line.last.sent[1].clientContent.turns[0].parts[0].text).toContain("They: tea 350");
  });

  it("Google is about to close it: picked up at once", async () => {
    await start(); const first = Line.last; first.ready(); first.get({ sessionResumptionUpdate: { newHandle: "h1" } }); first.get({ goAway: { timeLeft: "50s" } });
    await vi.advanceTimersByTimeAsync(200);
    expect(first.closed).toBe(true); expect(Line.all).toHaveLength(2);
  });

  it("a key that opens nothing hands over to the next; when none does, it is over and said once", async () => {
    const { on, key } = await start();
    for (let i = 0; i < 8; i++) { if (!Line.last.closed && Line.last.readyState !== 3) Line.last.drop(); await vi.advanceTimersByTimeAsync(3_100); }
    expect(key.mock.calls.length).toBeGreaterThan(4);
    expect(on.closed).toHaveBeenCalledTimes(1); expect(on.closed).toHaveBeenCalledWith("busy");
  });

  it("a line that never answers is given up", async () => {
    await start(); Line.last.open();
    await vi.advanceTimersByTimeAsync(9_500);
    expect(Line.all.length).toBe(2);
  });
});

describe("typed and shown", () => {
  it("one sentence, one draft, one yes: a single question to the AI", async () => {
    const w = world(); w.answers = [calls("draft_entries", tea)];
    w.nidhi.ask("tea ki 350 cash");
    await settle();
    expect(w.nidhi.get().drafts).toMatchObject([{ amount: 350, accountId: "cash", description: "Tea" }]);
    expect(texts(w.nidhi)[1]).toMatch(/^her:.*₹350.*Cash nunchi.*cheyyana\?$/);
    expect(w.saved).toHaveLength(0);
    w.nidhi.ask("avunu"); await settle();
    expect(w.asked).toHaveLength(1);
    expect(w.saved).toHaveLength(1); expect(w.nidhi.get().drafts).toEqual([]);
    expect(texts(w.nidhi).slice(-2)).toEqual(["saved:Tea", expect.stringMatching(/^her:[^\d₹]*[Ss]ave[^\d₹]*$/)]); // the balance is for the eyes
    expect(w.nidhi.get().items.at(-2)).toMatchObject({ who: "saved", now: { account: "Cash", balance: 11_800 } });
  });
  it("a bare no drops it; a no with something else is a correction for her, who is told what is on the screen", async () => {
    const w = world(); w.answers = [calls("draft_entries", tea), calls("draft_entries", { entries: [{ ...tea.entries[0], amount: 400 }] })];
    w.nidhi.ask("tea 350 cash"); await settle();
    w.nidhi.ask("kaadu 400"); await settle();
    expect(JSON.stringify(w.asked[1])).toContain("On the screen, not saved yet: 1) expense ₹350, Tea");
    expect(w.nidhi.get().drafts[0].amount).toBe(400);
    w.nidhi.ask("vaddu"); await settle();
    expect(w.nidhi.get().drafts).toEqual([]); expect(w.saved).toEqual([]); expect(w.asked).toHaveLength(2);
  });
  it("figures come from the book: a made-up one is asked about once, and marked if it stays", async () => {
    const w = world(); w.answers = [calls("look_up", { about: "balance" }), says("Cash lo ₹45,000 undi"), says("Cash lo ₹12,150 undi")];
    w.nidhi.ask("cash entha undi"); await settle();
    expect(texts(w.nidhi)).toEqual(["me:cash entha undi", "card:figures", "her:Cash lo ₹12,150 undi"]);
    w.answers = [calls("look_up", { about: "spent" }), says("₹7,777 ayyindi"), says("₹7,777 ayyindi")];
    w.nidhi.ask("inka"); await settle();
    expect(w.nidhi.get().items.at(-1)).toMatchObject({ who: "her", guess: true });
  });
  it("looked up twice for one question: the categories stand there once, and the same card never twice", async () => {
    const w = world(), look = (about: string) => calls("look_up", { about, period: "this_month" }); w.answers = [look("spent"), look("overview"), look("spent"), says("₹84,200 ayyindi")];
    w.nidhi.ask("ee nela entha, ekkada ekkuva?"); await settle();
    const cards = w.nidhi.get().items.flatMap((i) => (i.who === "card" && i.card.type === "figures" ? [[i.card.about, i.card.rows.length]] : [])); expect(cards).toEqual([["spent", 1], ["overview", 0]]);
    w.answers = [look("spent"), says("₹84,200")]; w.nidhi.ask("malli cheppu"); await settle(); expect(w.nidhi.get().items.at(-2)).toMatchObject({ who: "card", card: { rows: [{ category: "Ads spend" }] } });
  });
  it("she writes that it is saved, and nothing was: the app's own words instead", async () => {
    const w = world(); w.answers = [calls("draft_entries", tea, "Save chesanu!"), says("Save ayyindi")];
    w.nidhi.ask("tea 350 cash"); await settle();
    expect(texts(w.nidhi)[1]).toMatch(/cheyyana\?$/);
    w.nidhi.ask("ela undi"); await settle();
    expect(texts(w.nidhi).at(-1)).toMatch(/cheyyana\?$/); expect(w.saved).toEqual([]);
  });
  it("what may not be drafted she explains herself", async () => {
    const w = world(); w.answers = [calls("draft_entries", { entries: [{ type: "expense", amount: 9000, what_for: "Salary", category: "Salary" }] }), says("Salaries Pay Salary nundi vasthayi.")];
    w.nidhi.ask("salary 9000"); await settle();
    expect(w.nidhi.get().drafts).toEqual([]); expect(JSON.stringify(w.asked[1])).toContain("not_drafted"); expect(texts(w.nidhi).at(-1)).toBe("her:Salaries Pay Salary nundi vasthayi.");
  });
  it("no answer: said plainly, and tried again with one tap", async () => {
    const w = world(); w.answers = [new NidhiOut("busy"), calls("draft_entries", tea)];
    w.nidhi.ask("tea 200 coffee 150 cash"); await settle();
    expect(w.nidhi.get().items.at(-1)).toMatchObject({ who: "note", again: true }); expect(w.nidhi.get().busy).toBe(false);
    w.nidhi.again(); await settle();
    expect(w.nidhi.get().drafts).toHaveLength(1); expect(w.nidhi.get().items.some((i) => i.who === "note")).toBe(false);
  });
  it("without internet it says what works", async () => {
    const w = world(); w.online = false; w.nidhi.ask("tea 200 coffee 150"); await settle();
    expect(w.nidhi.get().items.at(-1)).toMatchObject({ who: "note", text: expect.stringMatching(/Internet ledu/), form: true });
  });
  it("the picture goes with the entry it was made into, and with no other", async () => {
    const w = world(); w.answers = [calls("draft_entries", tea), calls("draft_entries", tea)];
    const picture: Picture = { data: new Uint8Array([1, 2, 3]), type: "image/jpeg", url: "blob:x" };
    w.nidhi.ask("snacks", picture); await settle();
    expect(w.asked[0].at(-1)!.parts.some((p) => p.inlineData?.mimeType === "image/jpeg")).toBe(true);
    await w.nidhi.saveNow();
    expect(w.attached).toMatchObject([{ picture, refs: [{ kind: "expense" }] }]);
    w.nidhi.ask("tea 350 cash"); await settle(); await w.nidhi.saveNow();
    expect(w.attached).toHaveLength(1);
    expect(JSON.stringify(w.asked[1])).not.toContain("inlineData");
  });
  it("refused by the book: said, and the draft stays", async () => {
    const w = world(); w.answers = [calls("draft_entries", tea)]; w.nidhi.ask("tea 350 cash"); await settle();
    w.refuse = true; await w.nidhi.saveNow();
    expect(w.nidhi.get().drafts).toHaveLength(1); expect(texts(w.nidhi).at(-1)).toMatch(/refused/);
  });
  it("undo takes it back once; a missing amount cannot be saved", async () => {
    const w = world(); w.answers = [calls("draft_entries", tea), calls("draft_entries", { entries: [{ type: "expense", what_for: "Petrol" }] })];
    w.nidhi.ask("tea 350 cash"); await settle(); await w.nidhi.saveNow();
    const item = w.nidhi.get().items.find((i) => i.who === "saved")!;
    expect(await w.nidhi.undo(item.id)).toBe(true); expect(await w.nidhi.undo(item.id)).toBe(false);
    expect(texts(w.nidhi)).toContain("saved:Tea:undone");
    w.nidhi.ask("petrol"); await settle(); expect(texts(w.nidhi).at(-1)).toMatch(/entha/);
    await w.nidhi.saveNow(); expect(w.saved).toHaveLength(1);
  });
  it("something usual with one tap leaves what is waiting where it is", async () => {
    const w = world(); w.answers = [calls("draft_entries", tea)]; w.nidhi.ask("tea 350 cash"); await settle();
    const usual: Draft = { kind: "expense", amount: 40, date: today, category: "Travel", description: "Petrol", accountId: "cash", guessed: {} };
    await w.nidhi.quick(usual);
    expect(w.saved).toEqual([usual]); expect(w.nidhi.get().drafts).toMatchObject([{ description: "Tea" }]);
  });
  it("a reminder is noted for its day, never for today", async () => {
    const w = world(); w.answers = [calls("remind_me", { what: "Pay the rent", date: "2027-01-01" }), calls("remind_me", { what: "x", date: today }), says("Ye roju?")];
    w.nidhi.ask("jan 1 rent gurthu cheyyi"); await settle();
    expect(w.reminded).toEqual(["2027-01-01 Pay the rent"]); expect(texts(w.nidhi).at(-1)).toMatch(/1 January podduna/);
    w.nidhi.ask("ivala"); await settle(); expect(w.reminded).toHaveLength(1);
  });
});

describe("spoken", () => {
  const begin = async (w: ReturnType<typeof world>) => { w.nidhi.talk(); await flush(); Line.last.ready(); await flush(); return Line.last; };
  const speak = (w: ReturnType<typeof world>, n = 20) => { for (let i = 0; i < n; i++) w.pieces!(loud()); };
  const drafts = async (line: Line, args: object = tea) => { line.get({ toolCall: { functionCalls: [{ id: "d", name: "draft_entries", args }] } }); await flush(); };

  it("says yes and she only speaks of saving: the app saves, with the recording and its words", async () => {
    const w = world(); const line = await begin(w);
    expect(w.nidhi.get()).toMatchObject({ line: "on", mic: "on", mood: "listen" });
    speak(w); line.get({ serverContent: { inputTranscription: { text: "టీ కి మూడు వందల యాభై" } } });
    await drafts(line); line.says("", "టీ కి మూడు వందల యాభై. సేవ్ చేయనా?");
    expect(w.nidhi.get().drafts).toHaveLength(1);
    speak(w); line.says("అవును", "సేవ్ అయ్యింది"); await settle();
    expect(w.saved).toHaveLength(1);
    expect(w.attached[0].voice!.spoken).toMatchObject({ text: "Tea ki 350", wave: expect.stringMatching(/^[a-z]{40}$/) });
    expect(w.attached[0].voice!.spoken.seconds).toBeCloseTo(0.8, 1); // only up to the draft: not the "yes"
    expect(texts(w.nidhi)).toEqual(["me:Tea ki 350", expect.stringMatching(/^her:.*₹?350.*\?$/), "me:Avunu", expect.stringMatching(/^her:Save/i), "saved:Tea"]);
    expect(JSON.stringify(line.sent.at(-1))).toContain("has saved it now");
  });
  it("she calls the tool herself: saved once, not twice", async () => {
    const w = world(); const line = await begin(w); await drafts(line); line.says("టీ", "సేవ్ చేయనా?");
    line.get({ serverContent: { inputTranscription: { text: "సరే" } } });
    line.get({ toolCall: { functionCalls: [{ id: "s", name: "save_drafts" }] } }); await settle();
    line.says("", "సేవ్ అయ్యింది"); await settle();
    expect(w.saved).toHaveLength(1);
    const reply = line.sent.find((m) => m.toolResponse?.functionResponses[0].name === "save_drafts")!;
    expect(reply.toolResponse.functionResponses[0].response).toMatchObject({ saved: true, entries: 1 });
    expect(JSON.stringify(reply)).not.toContain("11,800"); // nothing to read out
  });
  it("she claims a saving nobody agreed to: nothing is saved, and she is set right once", async () => {
    const w = world(); const line = await begin(w); await drafts(line); line.says("టీ కి మూడు వందల యాభై ఇచ్చా", "సేవ్ చేశాను"); await settle();
    expect(w.saved).toHaveLength(0); expect(JSON.stringify(line.sent.at(-1))).toContain("Nothing is saved yet");
    const n = line.sent.length; line.says("హలో", "సేవ్ చేశాను"); await settle(); expect(line.sent.length).toBe(n);
  });
  it("no to saving is no", async () => {
    const w = world(); const line = await begin(w); await drafts(line); line.says("టీ", "సేవ్ చేయనా?"); line.says("వద్దు", "సరే"); await settle(); expect(w.saved).toHaveLength(0);
  });
  it("Save tapped during a talk: saved, and she says so", async () => {
    const w = world(); const line = await begin(w); await drafts(line); const p = w.nidhi.saveNow(); await settle(); await p;
    expect(w.saved).toHaveLength(1); expect(line.sent.at(-1)!.realtimeInput.text).toMatch(/^\[They said yes on the screen and it is saved/);
  });
  it("somebody speaks over her: softer at once, silent when Google hears it too, and as before after a cough", async () => {
    const w = world(); const line = await begin(w); w.voiceChange(true);
    for (let i = 0; i < 30; i++) w.pieces!(loud(150));
    expect(w.ducked).toEqual([]); const silent = line.sent.at(-1)!.realtimeInput.audio.data as string; expect(silent).toMatch(/^A+=*$/);
    speak(w, 6); expect(w.ducked).toEqual([true]);
    line.get({ serverContent: { interrupted: true } }); expect(w.stopped).toBe(1);
    w.voiceChange(true); speak(w, 6); for (let i = 0; i < 40; i++) { vi.advanceTimersByTime(40); w.pieces!(quiet()); }
    expect(w.ducked.at(-1)).toBe(false);
  });
  it("no line to be had: what was said goes as one recording, and she writes back", async () => {
    const w = world({ }); w.keyFails = true; w.nidhi.talk(); await settle();
    expect(w.nidhi.get()).toMatchObject({ line: "off", mic: "note" });
    w.answers = [calls("draft_entries", { ...tea, heard: "tea ki 350 cash lo" })];
    speak(w, 30); for (let i = 0; i < 40; i++) w.pieces?.(quiet());
    await settle();
    expect(w.nidhi.get().mic).toBe("off");
    expect(w.asked[0].at(-1)!.parts.some((p) => p.inlineData?.mimeType === "audio/wav")).toBe(true);
    expect(texts(w.nidhi)[0]).toBe("me:tea ki 350 cash lo");
    await w.nidhi.saveNow(); expect(w.attached[0].voice!.spoken.text).toBe("tea ki 350 cash lo");
  });
  it("the microphone is not allowed: said, with the way out, and everything is off", async () => {
    const w = world({ micKnown: () => false }); w.micFails = "denied"; w.nidhi.talk(); await settle();
    expect(w.nidhi.get()).toMatchObject({ line: "off", mic: "off" }); expect(w.nidhi.get().items.at(-1)).toMatchObject({ who: "note", mic: true }); expect(Line.all).toHaveLength(0);
  });
  it("goodbye ends it when her voice is through; silence ends it by itself, sooner when the thing is done", async () => {
    const w = world(); let line = await begin(w); w.voiceChange(true);
    line.get({ toolCall: { functionCalls: [{ id: "e", name: "end_talk" }] } }); await flush();
    await vi.advanceTimersByTimeAsync(5_000); expect(w.nidhi.get().line).toBe("on");
    w.voiceChange(false); await vi.advanceTimersByTimeAsync(3_000); expect(w.nidhi.get()).toMatchObject({ line: "off", mic: "off" }); expect(line.closed).toBe(true);
    line = await begin(w); await vi.advanceTimersByTimeAsync(40_000); expect(w.nidhi.get().line).toBe("on"); await vi.advanceTimersByTimeAsync(8_000); expect(w.nidhi.get().line).toBe("off");
    line = await begin(w); await drafts(line); await Promise.all([w.nidhi.saveNow(), settle()]); await vi.advanceTimersByTimeAsync(18_000); expect(w.nidhi.get().line).toBe("off");
  });
  describe("typed in the middle of it", () => {
    const written = (line: Line) => line.sent.flatMap((m) => (typeof m.realtimeInput?.text === "string" ? [m.realtimeInput.text as string] : []));
    it("she takes it as if it had been said, and answers aloud", async () => {
      const w = world(); const line = await begin(w);
      w.nidhi.ask("tea 350 cash"); await flush();
      expect(written(line)).toEqual(["tea 350 cash"]); expect(w.asked).toEqual([]); expect(w.nidhi.get().mood).toBe("think");
      await drafts(line); line.says("", "టీ కి మూడు వందల యాభై. సేవ్ చేయనా?"); await settle();
      expect(texts(w.nidhi)).toEqual(["me:tea 350 cash", expect.stringMatching(/^her:.*\?$/)]); expect(w.nidhi.get().drafts).toHaveLength(1);
      w.nidhi.ask("cash kaadu, DTS nundi"); await flush(); expect(written(line).at(-1)).toBe("cash kaadu, DTS nundi"); expect(w.saved).toEqual([]);
    });
    it("a typed yes to her question is carried out at once, and she says so; a no takes it off", async () => {
      const w = world(); const line = await begin(w);
      for (const [word, saved] of [["avunu", 1], ["vaddu", 1]] as const) {
        await drafts(line); line.says("టీ", "సేవ్ చేయనా?"); await settle();
        w.nidhi.ask(word); await settle();
        expect(w.saved).toHaveLength(saved); expect(w.nidhi.get().drafts).toEqual([]); expect(written(line)).not.toContain(word);
      }
      expect(written(line)[0]).toMatch(/^\[They said yes on the screen and it is saved/); expect(written(line)[1]).toMatch(/^\[They took the drafts off/);
    });
    it("while she is still answering something else, it belongs to the next answer", async () => {
      const w = world(); const line = await begin(w); await drafts(line); line.says("టీ", "ఇంకేమైనా ఉందా?"); await settle();
      line.get({ serverContent: { outputTranscription: { text: "క్యాష్ లో" } } });
      w.nidhi.ask("save chey petrol 500 kuda"); await flush();
      line.get({ serverContent: { outputTranscription: { text: " పన్నెండు వేలు. సేవ్ అయ్యింది" } } }); line.get({ serverContent: { turnComplete: true } }); await settle();
      expect(w.saved).toEqual([]); // that yes was not in what she had answered
      const reply = async () => { line.get({ toolCall: { functionCalls: [{ id: "s", name: "save_drafts" }] } }); await settle(); return line.sent.flatMap((m) => m.toolResponse?.functionResponses ?? []).find((r: { id: string }) => r.id === "s").response; };
      expect(await reply()).toMatchObject({ saved: true });
    });
    it("while the line is still being opened, she writes back; and knows of it when it is there", async () => {
      const w = world(); w.answers = [calls("draft_entries", tea)];
      w.nidhi.talk(); await flush(); w.nidhi.ask("tea 350 cash"); await settle();
      expect(w.nidhi.get()).toMatchObject({ line: "opening" }); expect(w.nidhi.get().drafts).toHaveLength(1);
      Line.last.ready(); await flush();
      const notes = Line.last.sent.filter((m) => m.clientContent).map((m) => m.clientContent.turns[0].parts[0].text as string);
      expect(notes).toHaveLength(1); expect(notes[0]).toMatch(/they wrote to you: tea 350 cash\. You answered in writing: .*expense ₹350, Tea/);
      Line.last.says("అవును సేవ్ చెయ్", "సేవ్ అయ్యింది"); await settle(); expect(w.saved).toHaveLength(1);
    });
    it("said goodbye, and there is something more: she stays", async () => {
      const w = world(); const line = await begin(w);
      const bye = async () => { line.get({ toolCall: { functionCalls: [{ id: `e${line.sent.length}`, name: "end_talk" }] } }); await flush(); line.says("", "సరే, బై"); };
      await bye(); w.nidhi.ask("petrol 500"); await vi.advanceTimersByTimeAsync(5_000); expect(w.nidhi.get().line).toBe("on");
      line.says("", "సరే"); await bye(); line.get({ serverContent: { inputTranscription: { text: "ఇంకోటి" } } }); await vi.advanceTimersByTimeAsync(5_000); expect(w.nidhi.get().line).toBe("on");
      line.says("", "చెప్పండి"); await bye(); await vi.advanceTimersByTimeAsync(3_000); expect(w.nidhi.get().line).toBe("off");
    });
  });
  it("an amount is written once she has said all of it, and one she ends with is not lost", async () => {
    const w = world(); const line = await begin(w); await drafts(line);
    const piece = (text: string) => line.get({ serverContent: { outputTranscription: { text } } }), her = () => w.nidhi.get().items.filter((i) => i.who === "her").at(-1);
    piece("టీ కి మూడు వందల"); expect(her()).toMatchObject({ text: "Tea ki" });
    piece(" యాభై రూపాయలు"); expect(her()).toMatchObject({ text: "Tea ki ₹350" });
    piece(" రాశాను. మొత్తం మూడు వందల యాభై"); expect(her()).toMatchObject({ text: "Tea ki ₹350 raasanu. Motham" });
    line.get({ serverContent: { turnComplete: true } }); await settle(); expect(her()).toMatchObject({ text: "Tea ki ₹350 raasanu. Motham 350" });
  });
  it("muted: she hears silence, and the recording holds nothing of it", async () => {
    const w = world(); const line = await begin(w); w.nidhi.mute(true); speak(w, 5);
    expect(line.sent.at(-1)!.realtimeInput.audio.data).toMatch(/^A+=*$/); expect(w.nidhi.get().mic).toBe("muted");
    await drafts(line); const p = w.nidhi.saveNow(); await settle(); await p; expect(w.attached).toHaveLength(0);
  });
  it("a second talk knows what was said and what is waiting", async () => {
    const w = world(); w.answers = [calls("draft_entries", tea)]; w.nidhi.ask("tea 350 cash"); await settle();
    const line = await begin(w); const notes = line.sent.filter((m) => m.clientContent).map((m) => m.clientContent.turns[0].parts[0].text);
    expect(notes[0]).toContain("They: tea 350 cash"); expect(notes[1]).toContain("expense ₹350, Tea");
  });
});
