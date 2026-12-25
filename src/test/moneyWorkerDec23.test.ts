import { readFileSync } from "node:fs";
import path from "node:path";
import { compileFunction } from "node:vm";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The worker of DTS Money (`public/money-sw.js`), run here with a stand-in for what a browser gives it: the app opens without internet and never
 * from half a version, a tapped notification finds the app, and the phone rings once.
 */
const source = readFileSync(path.resolve(__dirname, "../../public/money-sw.js"), "utf8");
const HOST = "https://dtsmoney.vercel.app";
const HTML = { "content-type": "text/html; charset=utf-8" }, JS = { "content-type": "text/javascript" };

type Handler = (event: Record<string, unknown>) => unknown;
interface Window { url: string; visibilityState: string; posted: unknown[]; focused: number; answers?: string }

/** Everything the server has, by path; what is missing is answered with the page, as Vercel does. */
let server: Record<string, { body: string; headers?: Record<string, string> }>, online: boolean;
let stores: Map<string, Map<string, Response>>, handlers: Record<string, Handler>, windows: Window[], shown: { title: string; options: Record<string, unknown> }[], opened: string[];

const keyOf = (r: string | Request) => new URL(typeof r === "string" ? r : r.url, HOST).href.replace(HOST, "");
const page = (script: string) => ({ body: `<!doctype html><script type="module" src="/assets/${script}"></script><link rel="icon" href="/dts-money/icon-192.png">`, headers: HTML });
const has = (file: string) => stores.get("dts-money")?.has(file) ?? false;

function start(agent = "Mozilla/5.0 (Linux; Android 14) Chrome/140 Mobile Safari/537.36") {
  handlers = {};
  const cacheOf = (name: string) => {
    const store = stores.get(name) ?? stores.set(name, new Map()).get(name)!;
    return {
      match: async (r: string | Request) => store.get(keyOf(r))?.clone(),
      put: async (r: string | Request, a: Response) => { store.set(keyOf(r), a.clone()); },
      delete: async (r: string | Request) => store.delete(keyOf(r)),
      keys: async () => [...store.keys()].map((k) => ({ url: HOST + k })),
    };
  };
  const client = (w: Window) => ({
    url: HOST + w.url, visibilityState: w.visibilityState, focus: async () => { w.focused += 1; },
    postMessage: (message: unknown, ports?: MessagePort[]) => { w.posted.push(message); if (w.answers) ports?.[0].postMessage(w.answers); },
  });
  const self = {
    navigator: { userAgent: agent, setAppBadge: async () => undefined }, location: { origin: HOST },
    addEventListener: (type: string, run: Handler) => { handlers[type] = run; }, skipWaiting: vi.fn(),
    clients: { claim: async () => undefined, matchAll: async () => windows.map(client), openWindow: async (to: string) => { opened.push(to); } },
    registration: { showNotification: async (title: string, options: Record<string, unknown>) => { shown.push({ title, options }); }, getNotifications: async () => shown },
  };
  const fetched = async (r: string | Request) => {
    if (!online) throw new TypeError("Failed to fetch");
    const file = server[new URL(keyOf(r), HOST).pathname] ?? server["/money"];
    return new Response(file.body, { status: 200, headers: file.headers ?? JS });
  };
  compileFunction(source, ["self", "caches", "fetch"])(self, { open: async (name: string) => cacheOf(name), delete: async (name: string) => stores.delete(name) }, fetched);
}
/** Runs one event to its end, also what it keeps doing after its answer. */
async function run(type: string, event: Record<string, unknown> = {}): Promise<unknown> {
  const later: Promise<unknown>[] = [];
  let answer: unknown;
  handlers[type]({ ...event, waitUntil: (p: Promise<unknown>) => { later.push(p); }, respondWith: (p: unknown) => { answer = p; } });
  const got = await answer;
  await Promise.all(later);
  return got;
}
const visit = async (to: string, mode = "navigate") => (await run("fetch", { request: { url: HOST + to, method: "GET", mode, clone() { return this; } } })) as Response | undefined;
const push = (data: Record<string, string>) => run("push", { data: { json: () => ({ data }) } });
const tapped = (open: string) => run("notificationclick", { notification: { close: () => undefined, data: { open } } });

beforeEach(() => {
  stores = new Map(); windows = []; shown = []; opened = []; online = true;
  server = { "/money": page("money-1.js"), "/assets/money-1.js": { body: "one" }, "/dts-money/icon-192.png": { body: "icon", headers: { "content-type": "image/png" } } };
  start();
});

describe("without internet", () => {
  it("opens from the moment it was installed, with every file the page starts with", async () => {
    await run("install");
    online = false;
    expect(await (await visit("/money?entry=expense%23e1"))!.text()).toContain("money-1.js");
    expect(await (await visit("/assets/money-1.js", "cors"))!.text()).toBe("one");
  });
  it("a new version takes the old one's place only once all of it is here", async () => {
    await run("install");
    server["/money"] = page("money-2.js"); // deployed this moment: its script is not everywhere yet, and is answered with the page
    expect(await (await visit("/money"))!.text()).toContain("money-2.js"); // with internet the server's page always wins
    expect(has("/assets/money-2.js")).toBe(false);
    online = false;
    expect(await (await visit("/money"))!.text()).toContain("money-1.js");
    online = true;
    server["/assets/money-2.js"] = { body: "two" };
    await visit("/money");
    online = false;
    expect(await (await visit("/money"))!.text()).toContain("money-2.js");
    expect(await (await visit("/assets/money-2.js", "cors"))!.text()).toBe("two");
  });
  it("a page is never kept under the name of a file that is gone", async () => {
    await visit("/assets/old-part.js", "cors");
    expect(has("/assets/old-part.js")).toBe(false);
    server["/assets/part.js"] = { body: "part" };
    await visit("/assets/part.js", "cors");
    expect(has("/assets/part.js")).toBe(true);
  });
  it("what reads a face is kept beside Nidhi's films, and a new set takes the old one's place", async () => {
    const kept = (name: string) => [...(stores.get(name)?.keys() ?? [])];
    for (const file of ["/dts-money/nidhi/1/still.webp", "/dts-money/face/1/face-api.esm.js", "/dts-money/face/1/face_recognition_model.bin", "/dts-money/face/2/face-api.esm.js"]) server[file] = { body: file };
    await visit("/dts-money/nidhi/1/still.webp", "no-cors");
    await visit("/dts-money/face/1/face-api.esm.js", "cors");
    await visit("/dts-money/face/1/face_recognition_model.bin", "cors");
    await visit("/dts-money/face/1/gone.bin", "cors"); // answered with the page
    await visit("/money"); // a visit to the page throws neither away
    expect(kept("dts-money-face")).toEqual(["/dts-money/face/1/face-api.esm.js", "/dts-money/face/1/face_recognition_model.bin"]);
    online = false;
    expect(await (await visit("/dts-money/face/1/face-api.esm.js", "cors"))!.text()).toBe("/dts-money/face/1/face-api.esm.js");
    online = true;
    await visit("/dts-money/face/2/face-api.esm.js", "cors");
    expect(kept("dts-money-face")).toEqual(["/dts-money/face/2/face-api.esm.js"]);
    server["/dts-money/hey/1/ear.bin"] = { body: "ear" };
    await visit("/dts-money/hey/1/ear.bin", "cors");
    expect(kept("dts-money-hey")).toEqual(["/dts-money/hey/1/ear.bin"]);
    expect(kept("dts-money-nidhi")).toEqual(["/dts-money/nidhi/1/still.webp"]);
  });
  it("her expressions and what reads a photo have a place each; a film asked for in pieces is left to the browser (2026-12-25)", async () => {
    const kept = (name: string) => [...(stores.get(name)?.keys() ?? [])];
    for (const file of ["/dts-money/feel/1/idle.mp4", "/dts-money/read/2/read.onnx"]) { server[file] = { body: file }; await visit(file, "cors"); }
    expect(kept("dts-money-feel")).toEqual(["/dts-money/feel/1/idle.mp4"]);
    expect(kept("dts-money-read")).toEqual(["/dts-money/read/2/read.onnx"]);
    const pieces = { url: HOST + "/dts-money/feel/1/idle.mp4", method: "GET", mode: "no-cors", headers: new Map([["range", "bytes=0-1"]]) /* jsdom throws the real one away */ };
    expect(await run("fetch", { request: pieces })).toBeUndefined();
  });
  it("what made her mouth move goes from a phone that has it; her photo stays (2026-12-25)", async () => {
    stores.set("dts-money-talk", new Map([["/dts-money/talk/1/talk.bin", new Response("x")]]));
    stores.set("dts-money-nidhi", new Map(["idle.mp4", "lips.json", "still.webp"].map((f) => ["/dts-money/nidhi/1/" + f, new Response("x")])));
    await run("activate");
    expect(stores.has("dts-money-talk")).toBe(false);
    expect([...stores.get("dts-money-nidhi")!.keys()]).toEqual(["/dts-money/nidhi/1/still.webp"]);
  });
  it("the version file, the server and the install screen always come from the internet", async () => {
    for (const to of ["/version.json?t=1", "/api/money"]) expect(await visit(to, "cors")).toBeUndefined();
    expect(await visit("/money/install")).toBeUndefined();
  });
});

describe("a notification that is tapped", () => {
  const at = (url: string, over: Partial<Window> = {}): Window => ({ url, visibilityState: "visible", posted: [], focused: 0, ...over });
  it("goes to the app that is open, which is told where to go", async () => {
    windows = [at("/money?v=1")];
    await tapped("/money?entry=expense%23e1");
    expect(windows[0].posted).toEqual([{ open: "/money?entry=expense%23e1" }]);
    expect(windows[0].focused).toBe(1);
    expect(opened).toEqual([]);
  });
  it("opens the app when only its install screen was left open in the browser", async () => {
    windows = [at("/money/install")];
    await tapped("/money?entry=expense%23e1");
    expect(windows[0].focused).toBe(0);
    expect(opened).toEqual(["/money?entry=expense%23e1"]);
  });
});

describe("news that is pushed", () => {
  const news = { id: "n1", type: "money_added", title: "₹500 spent", body: "Petrol", link: "/money?entry=expense%23e1" };
  it("is shown by the app itself when that is in front of somebody, else by the phone", async () => {
    windows = [{ url: "/money", visibilityState: "visible", posted: [], focused: 0, answers: "shown" }];
    await push(news);
    expect(shown).toHaveLength(0);
    windows[0].answers = "no"; // locked
    await push(news);
    expect(shown.map((n) => n.title)).toEqual(["₹500 spent"]);
    windows = [];
    await push({ ...news, id: "n2" });
    expect(shown.map((n) => n.options.tag)).toEqual(["n1", "n2"]);
    expect(shown[1].options).toMatchObject({ body: "Petrol", silent: false, data: { open: news.link } });
  });
  it("an iPhone draws every one of them, or it would take the permission away", async () => {
    start("Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) Version/18.2 Mobile/15E148 Safari/604.1");
    windows = [{ url: "/money", visibilityState: "visible", posted: [], focused: 0, answers: "shown" }];
    await push(news);
    expect(shown).toHaveLength(1);
  });
  it("one's own is quiet and takes the last one's place", async () => {
    await push({ ...news, own: "1" });
    expect(shown[0].options).toMatchObject({ tag: "mine", silent: true });
  });
});

describe("sent from another app", () => {
  const share = (parts: Record<string, string | File>) => run("fetch", { request: { url: `${HOST}/money/share`, method: "POST", mode: "navigate", formData: async () => { const f = new Map(Object.entries(parts)); return { get: (k: string) => f.get(k) ?? null }; } } }) as Promise<Response>;
  const waiting = async (what: string) => stores.get("dts-money-shared")?.get(`/money/shared-${what}`)?.clone().text();
  beforeEach(() => { vi.spyOn(Response, "redirect").mockImplementation((to) => ({ to }) as unknown as Response); });
  it("words wait on the phone and never stand in the address", async () => {
    const text = "Rs.500.00 debited from A/c XX1234 to RAJU";
    expect(await share({ title: "", text })).toEqual({ to: "/money?add=message" }); expect(await waiting("text")).toBe(text);
  });
  it("a picture goes the way it went before, also with words beside it; nothing at all opens the empty form", async () => {
    expect(await share({ text: "see this", picture: new File(["x"], "a.png", { type: "image/png" }) })).toEqual({ to: "/money?add=expense&shared=1" }); expect(await waiting("text")).toBeUndefined();
    expect(await share({})).toEqual({ to: "/money?add=expense&shared=1" });
  });
});

describe("a usual bill answered on its notice (2026-12-25)", () => {
  const bill = { app: "money", id: "n1", title: "Office rent Dec: paid this month?", body: "…", link: "/money?do=bills", bill: "Rent|office rent", who: "gov", day: "2026-12-24", ticket: "t1" };
  const names = () => (shown.at(-1)!.options.actions as { title: string }[]).map((a) => a.title);
  const tap = (action: string) => run("notificationclick", { action, notification: { title: shown[0].title, close: () => undefined, data: shown[0].options.data } });
  it("two buttons; one without a ticket; none on an iPhone or on any other notice", async () => {
    await push(bill); expect(names()).toEqual(["Paid, add it", "Tomorrow"]);
    await push({ ...bill, ticket: "" }); expect(names()).toEqual(["Paid, add it"]);
    await push({ app: "money", id: "n2", title: "x" }); expect(names()).toEqual([]);
    start("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari"); await push(bill); expect(names()).toEqual([]);
  });
  it("Paid: the page is opened, and which bill it was waits in the phone, not in the address", async () => {
    await push(bill); await tap("paid");
    expect(opened).toEqual(["/money?do=paid"]);
    expect(await stores.get("dts-money-shared")!.get("/money/paid-bill")!.text()).toBe("Rent|office rent");
  });
  it("two bills answered one after the other: both wait, each once", async () => {
    await push(bill); await tap("paid"); await tap("paid");
    await push({ ...bill, id: "n2", bill: "Internet & phone|fibre" }); await run("notificationclick", { action: "paid", notification: { title: "x", close: () => undefined, data: shown.at(-1)!.options.data } });
    expect((await stores.get("dts-money-shared")!.get("/money/paid-bill")!.text()).split("\n")).toEqual(["Rent|office rent", "Internet & phone|fibre"]);
  });
  it("tapped beside the buttons, it leads to the bills as before", async () => { await push(bill); await tap(""); expect(opened).toEqual(["/money?do=bills"]); expect(stores.get("dts-money-shared")).toBeUndefined(); });
  it("Tomorrow: told to the server, nothing opens; without the internet it says so", async () => {
    server["/api/money"] = { body: "{}" };
    await push(bill); await tap("later");
    expect(opened).toEqual([]); expect(shown).toHaveLength(1);
    online = false; await tap("later");
    expect(shown.at(-1)).toMatchObject({ title: "Not put off", options: { data: { open: "/money?do=bills" } } });
  });
  it("in the quiet hours without a sound", async () => { await push({ ...bill, quiet: "1" }); expect(shown[0].options.silent).toBe(true); });
});
