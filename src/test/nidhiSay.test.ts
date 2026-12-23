import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Her recorded lines outside a talk (`components/money/nidhi/say`): one at a time, silent where nothing may be heard. */
class FakeVoice {
  static all: FakeVoice[] = [];
  heard: string[] = [];
  constructor(readonly ctx: unknown, readonly onChange: (on: boolean) => void) { FakeVoice.all.push(this); }
  async file(data: ArrayBuffer, wanted: () => boolean) { await Promise.resolve(); if (wanted()) { this.heard.push(new TextDecoder().decode(data)); this.onChange(true); } }
  stop() { this.onChange(false); }
  close() { /* nothing to let go */ }
  level() { return 0.4; }
}
const phone = { state: "running" };
vi.mock("@/services/nidhi/sound", () => ({ Voice: FakeVoice, wakeSound: () => phone }));

/** The recordings come when the test lets them. */
let slow: Record<string, () => void> = {};
const lets = (line: string) => vi.waitFor(() => { if (!slow[line]) throw new Error(`${line} was not asked for`); slow[line](); });
const page = Object.assign(new EventTarget(), { visibilityState: "visible" });

let mod: typeof import("@/components/money/nidhi/say");
const heard = () => FakeVoice.all.flatMap((v) => v.heard);
beforeEach(async () => {
  vi.resetModules(); FakeVoice.all = []; slow = {}; phone.state = "running"; page.visibilityState = "visible";
  vi.stubGlobal("document", page);
  vi.stubGlobal("fetch", vi.fn((url: string) => new Promise((come) => {
    const line = /te-in-csagent-5-(\w+)\.mp3$/.exec(url)![1];
    slow[line] = () => come(new Response(line, { headers: { "content-type": "audio/mpeg" } }));
  })));
  mod = await import("@/components/money/nidhi/say");
});
afterEach(() => vi.unstubAllGlobals());

describe("her recorded lines", () => {
  it("are heard one at a time: the next one asked for wins, also when the first arrives late", async () => {
    const a = mod.say("lock"), b = mod.say("news");
    await lets("news"); await b;
    expect(mod.lineNow()).toBe("news");
    await lets("lock"); await a;
    expect(heard()).toEqual(["news"]);
    expect(mod.lineNow()).toBe("news");
    expect(mod.sayLevels()).toEqual({ me: 0, her: 0.4 });
  });
  it("stay unsaid where the phone gives no sound yet, and nobody waits for them", async () => {
    phone.state = "suspended";
    const a = mod.say("lock");
    await lets("lock"); await a;
    expect(heard()).toEqual([]);
    expect(mod.lineNow()).toBeNull();
  });
  it("a file that is not a recording is not played (Vercel answers a missing file with the page)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { headers: { "content-type": "text/html" } })));
    await mod.say("done");
    expect(heard()).toEqual([]);
  });
  it("asked to be quiet she stops, and says nothing until she may", async () => {
    const a = mod.say("lock"); await lets("lock"); await a;
    mod.setQuiet(true);
    expect(mod.lineNow()).toBeNull();
    await mod.say("news");
    expect(heard()).toEqual(["lock"]);
    mod.setQuiet(false);
    const b = mod.say("news"); await lets("news"); await b;
    expect(heard()).toEqual(["lock", "news"]);
  });
  it("the app put away, she stops; a line still on its way is not heard in somebody's pocket", async () => {
    const a = mod.say("lock"); await lets("lock"); await a;
    const b = mod.say("talk");
    page.visibilityState = "hidden"; page.dispatchEvent(new Event("visibilitychange"));
    expect(mod.lineNow()).toBeNull();
    await lets("talk"); await b;
    expect(heard()).toEqual(["lock"]);
  });
  it("her greeting is not cut short: the next line waits for its end, unless nobody wants it any more", async () => {
    const a = mod.say("first"); await lets("first"); await a;
    const next = vi.fn(), never = vi.fn();
    mod.after("first", next);
    mod.after("first", never)();
    expect(next).not.toHaveBeenCalled();
    FakeVoice.all[0].onChange(false);
    expect(next).toHaveBeenCalledTimes(1);
    expect(never).not.toHaveBeenCalled();
    mod.after("first", next);
    expect(next).toHaveBeenCalledTimes(2); // not being said: at once
  });
});
