// jsdom's own `Blob` cannot give its bytes and its `Headers` drops `range`: where the code needs those, Node's Blob and a Map stand in.
import { Blob as WholeBlob } from "node:buffer";
import { readFileSync } from "node:fs";
import path from "node:path";
import { compileFunction } from "node:vm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as book from "./memoryFirestore";
import { toMoneyEntry } from "@/utils/moneyBook";
import { LONGEST, Recorder, pictureOf, recordingOf, sourceOf, together } from "@/services/nidhi/source";
import { makePicture } from "@/services/nidhi/picture";
import { MIC_RATE, PIECE, wavOf, waveOf } from "@/utils/pcm";

/**
 * What is kept with an entry of the money book: its recording and its photo wait on the phone for the internet, go to the right entry once, and
 * leave nothing behind. The browser's store and Cloudinary are small stand-ins here; the code of both sides of them is the real one.
 */

const h = vi.hoisted(() => ({ auth: { currentUser: { uid: "owner" } as { uid: string } | null }, book: {} as object }));
vi.mock("@/services/firebase", () => ({ auth: h.auth, db: {} }));
// One and the same book for every "opening" of the app below, as on the server.
vi.mock("firebase/firestore", () => h.book);
h.book = { ...book };
const { __read, __refuseWrites, __reset, __seed } = book;

// ── The phone's own store: async requests, a transaction that is over only after them, copies instead of the objects themselves ──
const phone = { rows: new Map<string, unknown>(), made: false, refuses: false, full: false, lost: new Set<object>(), open: [] as object[] };
type Req = { result?: unknown; error?: Error; onsuccess?: () => void; onerror?: () => void; onupgradeneeded?: () => void };
const soon = (run: () => void) => void setImmediate(run);
const named = (name: string) => Object.assign(new Error(name), { name });
function openStore(): Req {
  const req: Req = {}, db: object = {
    createObjectStore: () => { phone.made = true; },
    transaction: (_: string, mode: string) => {
      if (phone.lost.has(db)) throw named("InvalidStateError");
      const tx: { oncomplete?: () => void; onerror?: () => void; onabort?: () => void; objectStore?: () => object } = {}, jobs: Req[] = [];
      const changes: (() => void)[] = []; // two that write at once do not lose each other's rows, as in a browser
      const ask = (run: () => unknown): Req => {
        const r: Req = {}; jobs.push(r);
        soon(() => {
          try { r.result = run(); r.onsuccess?.(); soon(() => { if (mode === "readwrite") changes.forEach((c) => c()); tx.oncomplete?.(); }); }
          catch (e) { r.error = e as Error; r.onerror?.(); tx.onerror?.(); soon(() => tx.onabort?.()); }
        });
        return r;
      };
      tx.objectStore = () => ({
        put: (v: { id: string }) => { const copy = structuredClone(v); return ask(() => { if (phone.full) throw named("QuotaExceededError"); changes.push(() => phone.rows.set(copy.id, copy)); return copy.id; }); },
        delete: (id: string) => ask(() => { changes.push(() => phone.rows.delete(id)); }),
        get: (id: string) => ask(() => structuredClone(phone.rows.get(id))),
        getAll: () => ask(() => [...phone.rows.values()].map((v) => structuredClone(v))),
      });
      return tx;
    },
  };
  Object.assign(db, { close: () => undefined });
  phone.open.push(db);
  soon(() => {
    if (phone.refuses) { req.onerror?.(); return; }
    req.result = db; if (!phone.made) req.onupgradeneeded?.();
    req.onsuccess?.();
  });
  return req;
}

// ── Cloudinary: `net` says what the way up is like ──
let net: "up" | "down" | "silent" | "slow" | "picky", tries: number, sent: { name: string; type: string; size: number; url: string }[], during: (() => Promise<void>) | null;
class Xhr {
  status = 0; responseText = ""; timeout = 0; upload = { addEventListener: (_: string, run: (e: object) => void) => { this.moved = run; } };
  private moved: (e: object) => void = () => undefined;
  private on: Record<string, () => void> = {};
  open() { /* one address */ }
  abort() { /* the way up is closed */ }
  addEventListener(what: string, run: () => void) { this.on[what] = run; }
  send(form: FormData) {
    tries++;
    const file = form.get("file") as File;
    if (net === "silent") { if (this.timeout) setTimeout(() => this.on.timeout?.(), this.timeout); return; }
    const arrive = async () => {
      if (net === "down") { this.on.error?.(); return; }
      if (net === "picky" && file.type === "image/jpeg") { this.status = 400; this.on.load(); return; }
      await during?.();
      const url = `https://res.example/${sent.length + 1}/${file.name}`;
      sent.push({ name: file.name, type: file.type, size: file.size, url });
      this.status = 200; this.responseText = JSON.stringify({ secure_url: url });
      this.on.load();
    };
    if (net !== "slow") { soon(() => void arrive()); return; }
    // Four minutes on the way, a little more of it every half a minute.
    for (let i = 1; i <= 8; i++) setTimeout(() => (i < 8 ? this.moved({ lengthComputable: true, loaded: i, total: 8 }) : void arrive()), i * 30_000);
  }
}

type Kept = typeof import("@/services/nidhi/kept");
/** The app is opened: nothing of the last time is left but what the phone itself keeps. */
const openApp = async (): Promise<Kept> => { vi.resetModules(); return import("@/services/nidhi/kept"); };
const online = (yes: boolean) => { net = yes ? "up" : "down"; vi.stubGlobal("navigator", { onLine: yes }); };
const tea = { kind: "expense" as const, id: "tea" }, petrol = { kind: "expense" as const, id: "petrol" }, auto = { kind: "expense" as const, id: "auto" };
const entry = (id: string, more: object = {}) => __seed(`expenses/${id}`, { date: "2026-12-23", amount: 40, category: "Food & refreshments", description: id, ...more });
const read = (id: string) => __read(`expenses/${id}`) as { voice?: { url: string; seconds: number; text?: string; wave?: string }; receiptUrl?: string } | undefined;
const say = (text: string) => ({ what: "voice" as const, data: wavOf(new Int16Array(PIECE * 20).fill(3000)), type: "audio/wav", spoken: { seconds: 0.8, text, wave: "az" } });
const photo = (n = 1) => ({ what: "picture" as const, data: new Uint8Array([n, 2, 3]), type: "image/jpeg" });

beforeEach(() => {
  Object.assign(phone, { rows: new Map(), made: false, refuses: false, full: false, open: [] }); phone.lost.clear();
  __reset(); tries = 0; sent = []; during = null; h.auth.currentUser = { uid: "owner" };
  vi.stubGlobal("indexedDB", { open: openStore }); vi.stubGlobal("XMLHttpRequest", Xhr); online(true);
  for (const id of ["tea", "petrol", "auto"]) entry(id);
});

describe("a recording made without internet", () => {
  it("survives the app being closed, and goes to its own entry once the internet is back", async () => {
    let kept = await openApp(); online(false);
    await kept.keepFor([tea], say("tea ki nalabhai")); await kept.keepFor([petrol], say("petrol"));
    expect(kept.onItsWay("expense#tea")?.voice?.text).toBe("tea ki nalabhai"); expect(tries).toBe(0);
    kept = await openApp();
    expect(await kept.anyWaiting("owner")).toBe(true);
    online(true); await Promise.all([kept.sendKept(), kept.sendKept(), kept.sendKept()]);
    expect(sent).toHaveLength(2); expect(phone.rows.size).toBe(0); expect(await kept.anyWaiting("owner")).toBe(false);
    expect(read("tea")!.voice).toEqual({ url: sent[0].url, seconds: 0.8, text: "tea ki nalabhai", wave: "az" }); expect(read("petrol")!.voice!.text).toBe("petrol");
    expect(sent[0]).toMatchObject({ type: "audio/wav", size: 44 + PIECE * 40 }); expect(sent[0].name).toMatch(/\.wav$/); expect(read("auto")!.voice).toBeUndefined();
  });
  it("is tried again after three failures, and is up once", async () => {
    const kept = await openApp(); net = "down";
    await kept.keepFor([tea], say("tea")); await kept.sendKept(); await kept.sendKept();
    expect(tries).toBe(3); expect(await kept.anyWaiting("owner")).toBe(true); expect(read("tea")!.voice).toBeUndefined();
    net = "up"; await kept.sendKept(); await kept.sendKept();
    expect(sent).toHaveLength(1); expect(read("tea")!.voice!.url).toBe(sent[0].url);
  });
  it("one recording for three entries goes up once and is on all of them, also when one was deleted meanwhile", async () => {
    let kept = await openApp(); online(false); await kept.keepFor([tea, petrol, auto], say("tea, petrol, auto"));
    const { deleteTogether } = await import("@/services/moneyBook"); await deleteTogether([petrol]);
    kept = await openApp(); online(true); await kept.sendKept();
    expect(sent).toHaveLength(1); expect([read("tea")!.voice!.url, read("auto")!.voice!.url]).toEqual([sent[0].url, sent[0].url]);
    expect(read("petrol")).toBeUndefined(); expect(phone.rows.size).toBe(0);
  });
  it("an entry the server will not change holds nothing else up", async () => {
    __refuseWrites("money_transfers"); const kept = await openApp();
    await kept.keepFor([{ kind: "transfer", id: "t1" }], say("cash ki")); await kept.keepFor([tea], say("tea")); await kept.sendKept();
    expect(read("tea")!.voice!.text).toBe("tea"); expect(phone.rows.size).toBe(0);
  });
  it("one file that is refused does not hold back the ones after it, and is not thrown away", async () => {
    const kept = await openApp(); online(false);
    await kept.keepFor([petrol], photo()); await kept.keepFor([tea], say("tea"));
    online(true); net = "picky"; await kept.sendKept();
    expect(read("tea")!.voice!.text).toBe("tea"); expect(read("petrol")!.receiptUrl).toBeUndefined(); expect(phone.rows.size).toBe(1);
    net = "up"; await kept.sendKept();
    expect(read("petrol")!.receiptUrl).toBe(sent[1].url); expect(phone.rows.size).toBe(0);
  });
  it("a voice and a photo of one entry are both on it, and the book reads them back", async () => {
    const kept = await openApp();
    await Promise.all([kept.keepFor([tea], say("bill")), kept.keepFor([tea], photo())]);
    expect(kept.onItsWay("expense#tea")).toMatchObject({ voice: { text: "bill" }, picture: expect.stringMatching(/^blob:/) });
    await kept.sendKept();
    const back = toMoneyEntry("expense", "tea", __read("expenses/tea")!);
    expect(back.receiptUrl).toMatch(/\.jpg$/); expect(back.voice).toMatchObject({ seconds: 0.8, text: "bill", wave: "az" }); expect(sent).toHaveLength(2);
  });
  it("a way up that is only slow is not given up: a big recording on a bad line takes minutes", async () => {
    const kept = await openApp(); net = "slow";
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      void kept.keepFor([tea], say("tea"));
      for (let i = 0; i < 30; i++) { await vi.advanceTimersByTimeAsync(10_000); await new Promise((r) => setImmediate(r)); } // five minutes
      expect(tries).toBe(1); expect(sent).toHaveLength(1); expect(read("tea")!.voice!.url).toBe(sent[0].url);
    } finally { vi.useRealTimers(); }
  });
  it("after a failure it tries again by itself, with nobody touching anything", async () => {
    const kept = await openApp(); net = "down";
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      void kept.keepFor([tea], say("tea")); for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
      expect(tries).toBe(1); net = "up";
      for (let i = 0; i < 8; i++) { await vi.advanceTimersByTimeAsync(10_000); for (let n = 0; n < 6; n++) await new Promise((r) => setImmediate(r)); }
      expect(tries).toBe(2); expect(read("tea")!.voice!.url).toBe(sent[0].url);
    } finally { vi.useRealTimers(); }
  });
  it("an upload that never gets an answer is given up after a while, and does not hold back all the others until the app is closed", async () => {
    const kept = await openApp(); net = "silent"; // the way broke in the middle: no error, no answer
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      void kept.keepFor([tea], say("tea")); for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
      expect(tries).toBe(1);
      net = "up"; void kept.keepFor([petrol], say("petrol"));
      for (let i = 0; i < 60; i++) { await vi.advanceTimersByTimeAsync(10_000); void kept.sendKept(); await new Promise((r) => setImmediate(r)); } // ten minutes
      expect(sent.length).toBeGreaterThan(0);
    } finally { vi.useRealTimers(); }
  });
});

describe("undone", () => {
  it("before it went up: it never does, not even the next day", async () => {
    let kept = await openApp(); online(false); await kept.keepFor([tea], say("tea")); await kept.keepFor([tea], photo()); await kept.letGo([tea]);
    expect(kept.onItsWay("expense#tea")).toBeUndefined(); expect(phone.rows.size).toBe(0);
    kept = await openApp(); online(true); await kept.sendKept(); expect(tries).toBe(0);
  });
  it("one of three: the other two keep the recording", async () => {
    const kept = await openApp(); online(false); await kept.keepFor([tea, petrol, auto], say("all")); await kept.letGo([petrol]);
    online(true); await kept.sendKept();
    expect(read("petrol")!.voice).toBeUndefined(); expect(read("tea")!.voice).toBeDefined(); expect(read("auto")!.voice).toBeDefined(); expect(phone.rows.size).toBe(0);
  });
  it("while it goes up: it is on no entry, and nothing waits any more", async () => {
    const kept = await openApp(); during = async () => { during = null; await kept.letGo([tea]); };
    await kept.keepFor([tea], say("tea")); await kept.sendKept(); await kept.sendKept();
    expect(read("tea")!.voice).toBeUndefined(); expect(phone.rows.size).toBe(0); expect(tries).toBe(1);
  });
});

describe("whose it is", () => {
  it("somebody else on the same phone neither sends it nor is asked about it; the owner's next sign-in sends it", async () => {
    let kept = await openApp(); online(false); await kept.keepFor([tea], say("tea"));
    h.auth.currentUser = { uid: "govardhan" }; kept = await openApp(); online(true); await kept.sendKept();
    expect(tries).toBe(0); expect(await kept.anyWaiting("govardhan")).toBe(false);
    h.auth.currentUser = { uid: "owner" }; kept = await openApp(); await kept.sendKept(); expect(read("tea")!.voice).toBeDefined();
  });
  it("signing out leaves nothing behind, also in the middle of an upload", async () => {
    const talk = new Map([["dts.money.nidhi.talk.owner", "x"], ["dts.money.nidhi.talk.other", "y"]]);
    vi.stubGlobal("localStorage", { removeItem: (k: string) => talk.delete(k) });
    const kept = await openApp(); online(false); await kept.keepFor([petrol], photo()); online(true);
    during = async () => { during = null; await kept.forgetNidhi("owner"); };
    await kept.sendKept();
    expect(phone.rows.size).toBe(0); expect([...talk.keys()]).toEqual(["dts.money.nidhi.talk.other"]); expect(kept.onItsWay("expense#petrol")).toBeUndefined(); expect(await kept.anyWaiting("owner")).toBe(false);
  });
});

describe("a phone that keeps nothing", () => {
  it.each(["refuses", "full"] as const)("the store %s: it still goes up while the app is open, once, and the entry is as it was", async (how) => {
    phone[how] = true; const kept = await openApp(); online(false);
    await kept.keepFor([tea], say("tea")); expect(await kept.anyWaiting("owner")).toBe(true); expect(read("tea")).toMatchObject({ amount: 40 });
    online(true); await kept.sendKept(); await kept.sendKept(); expect(sent).toHaveLength(1); expect(read("tea")).toMatchObject({ amount: 40, voice: { text: "tea" } });
  });
  it("no store at all (private mode) is no error", async () => {
    vi.stubGlobal("indexedDB", undefined); const kept = await openApp();
    await kept.keepFor([tea], say("tea")); await kept.sendKept(); expect(read("tea")!.voice).toBeDefined(); await kept.forgetNidhi("owner");
  });
  it("the store is lost while the app lies in the background (an iPhone does that): the next recording is still kept when the app is closed", async () => {
    let kept = await openApp(); await kept.keepFor([tea], say("tea")); await kept.sendKept();
    phone.open.forEach((db) => phone.lost.add(db)); // "Connection to Indexed Database server lost": a new one can be opened
    online(false); await kept.keepFor([petrol], say("petrol"));
    kept = await openApp(); online(true); await kept.sendKept();
    expect(read("petrol")!.voice).toBeDefined();
  });
});

it("two windows: what the second one sent is not sent again by the first, over the photo that was changed since", async () => {
  const first = await openApp(); online(false); await first.keepFor([tea], photo());
  const second = await openApp(); online(true); await second.sendKept(); expect(sent).toHaveLength(1);
  entry("tea", { receiptUrl: "https://res.example/the-right-bill.jpg" }); // put right in the second window
  await first.sendKept(); // back in the first one
  expect(read("tea")!.receiptUrl).toBe("https://res.example/the-right-bill.jpg"); expect(sent).toHaveLength(1);
});

describe("the recording as a file", () => {
  const level = (l: number) => new Int16Array(PIECE).fill(Math.round(l * 32768)), many = (n: number, l: number) => Array.from({ length: n }, () => level(l));
  it("75 seconds: all of them are in it, the header fits, and it is small enough for our server (4.5 MB as text)", () => {
    const r = new Recorder(); for (const p of many(LONGEST, 0.1)) r.hear(p);
    const { data, spoken } = recordingOf([r.take()])!, v = new DataView(data.buffer);
    expect(spoken.seconds).toBe(75); expect(data.length).toBe(44 + 75 * MIC_RATE * 2);
    expect([v.getUint32(4, true), v.getUint32(40, true), v.getUint32(28, true), v.getUint16(32, true)]).toEqual([data.length - 8, data.length - 44, 32_000, 2]);
    expect((data.length * 4) / 3).toBeLessThan(4_000_000);
  });
  it("a correction said much later: the newest 75 seconds, never more", () => {
    const made = recordingOf([sourceOf({ pcm: many(LONGEST, 0.1) }), sourceOf({ pcm: many(50, 0.2) })])!;
    expect(made.spoken.seconds).toBe(75); expect(new DataView(made.data.buffer).getInt16(made.data.length - 2, true)).toBe(level(0.2)[0]);
  });
  it("the line for the eye is 40 letters, flat for silence and for one loud tone, higher where it is louder", () => {
    expect(waveOf(new Int16Array(PIECE * 30))).toBe("a".repeat(40)); expect(waveOf(new Int16Array(PIECE * 30).fill(-32768))).toBe("z".repeat(40));
    for (const n of [1, 39, 41, 5601, 75 * MIC_RATE]) expect(waveOf(new Int16Array(n).fill(500))).toMatch(/^[a-z]{40}$/);
    const w = recordingOf([sourceOf({ pcm: [...many(40, 0.03), ...many(40, 0.2)] })])!.spoken.wave!; expect(w[2] < w[37]).toBe(true);
  });
  it("a photo without a word gives no recording, and stays with what is said about it later", () => {
    const bill = { data: new Uint8Array(1), type: "image/jpeg", url: "a" }, only = sourceOf({ picture: bill }), both = together(only, sourceOf({ pcm: many(20, 0.1) }))!;
    expect(recordingOf([only])).toBeNull(); expect(pictureOf([both])).toBe(bill); expect(recordingOf([both])!.spoken.seconds).toBe(0.8);
  });
  it("a thump after quiet speech (the phone put down, a horn) does not cut the words away", () => {
    const r = new Recorder(); for (const p of [...many(50, 0.05), ...many(2, 0.5)]) r.hear(p); // two seconds of words, then the thump
    expect(recordingOf([r.take()])!.spoken.seconds).toBeGreaterThanOrEqual(2);
  });
});

describe("a photo", () => {
  const shoot = async (width: number, height: number, works = true) => {
    const close = vi.fn(), canvas = { width: 0, height: 0, getContext: () => ({ fillRect: () => undefined, drawImage: () => undefined }), toBlob: (done: (b: Blob | null) => void) => done(works ? new WholeBlob(["jpg"], { type: "image/jpeg" }) as unknown as Blob : null) };
    vi.stubGlobal("createImageBitmap", async () => ({ width, height, close })); vi.stubGlobal("document", { createElement: () => canvas });
    return { made: await makePicture(new File(["x"], "bill")).catch((e: Error) => e), canvas, close };
  };
  it("is made smaller but never bigger, and the memory of it is given back also when it fails", async () => {
    expect((await shoot(4000, 3000)).canvas).toMatchObject({ width: 1600, height: 1200 }); expect((await shoot(1080, 2400)).canvas).toMatchObject({ width: 720, height: 1600 });
    const small = await shoot(300, 200); expect(small.canvas).toMatchObject({ width: 300, height: 200 }); expect(small.made).toMatchObject({ type: "image/jpeg", data: new Uint8Array(Buffer.from("jpg")) });
    const bad = await shoot(300, 200, false); expect(bad.made).toBeInstanceOf(Error); expect(bad.close).toHaveBeenCalledOnce();
  });
  it("a long screenshot (scrolled, 1080 × 8000) can still be read: its lines are not squeezed to a fifth", async () => {
    expect((await shoot(1080, 8000)).canvas.width).toBeGreaterThanOrEqual(540);
  });
});

describe("the worker and her films", () => {
  const HOST = "https://dtsmoney.vercel.app", source = readFileSync(path.resolve(__dirname, "../../public/money-sw.js"), "utf8");
  const start = () => {
    const stores = new Map<string, Map<string, Response>>(), asked: string[] = [], state = { online: true, full: false, server: new Set<string>() };
    let run: (e: object) => void = () => undefined;
    const cacheOf = (name: string) => {
      const s = stores.get(name) ?? stores.set(name, new Map()).get(name)!, at = (r: { url: string }) => r.url.replace(HOST, "");
      // As in a browser: a part of a file (206) is refused, and a full store throws.
      return { match: async (r: { url: string }) => s.get(at(r))?.clone(), delete: async (r: { url: string }) => s.delete(at(r)), keys: async () => [...s.keys()].map((k) => ({ url: HOST + k })), put: async (r: { url: string }, a: Response) => { if (state.full) throw named("QuotaExceededError"); if (a.status === 206) throw new TypeError("Partial response"); s.set(at(r), a); } };
    };
    const get = async (r: { url: string; headers?: Map<string, string> }) => {
      const to = r.url.replace(HOST, ""); asked.push(to);
      if (!state.online) throw new TypeError("Failed to fetch");
      if (!state.server.has(to)) return new Response("<!doctype html>", { headers: { "content-type": "text/html; charset=utf-8" } });
      return new Response(to, { status: r.headers?.get("range") ? 206 : 200, headers: { "content-type": "video/mp4" } });
    };
    const self = { navigator: { userAgent: "Android Chrome" }, location: { origin: HOST }, addEventListener: (t: string, f: typeof run) => { if (t === "fetch") run = f; }, skipWaiting: () => undefined };
    compileFunction(source, ["self", "caches", "fetch"])(self, { open: async (n: string) => cacheOf(n) }, get);
    const ask = async (to: string, headers = new Map<string, string>()) => { let a: Promise<Response> | undefined; run({ request: { url: HOST + to, method: "GET", mode: "cors", headers }, respondWith: (p: Promise<Response>) => { a = p; } }); return a!; };
    return { ask, asked, state, held: () => [...(stores.get("dts-money-nidhi")?.keys() ?? [])] };
  };
  const old = "/dts-money/nidhi/1/idle.mp4", hello = "/dts-money/nidhi/1/hello.mp4", next = "/dts-money/nidhi/10/idle.mp4";
  it("are fetched once, play without internet, and a new set takes the old one's place", async () => {
    const w = start(); w.state.server = new Set([old, hello, next]);
    await w.ask(old); await w.ask(hello); w.state.online = false;
    expect(await (await w.ask(old)).text()).toBe(old); expect(w.asked).toEqual([old, hello]);
    await expect(w.ask(next)).rejects.toThrow(); expect(w.held()).toEqual([old, hello]); // not here yet: the old ones stay
    w.state.online = true; expect(await (await w.ask(next)).text()).toBe(next); expect(w.held()).toEqual([next]);
  });
  it("the page in place of a missing film is not kept, a part of a film neither, and a full phone still shows it", async () => {
    const w = start(); await w.ask(old); expect(w.held()).toEqual([]);
    w.state.server.add(old); expect((await w.ask(old, new Map([["range", "bytes=0-1"]]))).status).toBe(206); expect(w.held()).toEqual([]);
    w.state.full = true; expect(await (await w.ask(old)).text()).toBe(old); expect(w.held()).toEqual([]);
    w.state.full = false; await w.ask(old); expect(w.held()).toEqual([old]);
  });
});
