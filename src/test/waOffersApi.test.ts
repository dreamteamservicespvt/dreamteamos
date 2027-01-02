/** `api/whatsapp` (2026-12-26) on the in-memory Firestore, with firebase-admin and Meta replaced. Nothing leaves this test. */
import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as memory from "./memoryFirestore";

const { __all, __read, __reset, __seed } = memory;
// The handler is loaded fresh for every test (it remembers the account for 2 minutes); the database must stay the same one.
const held = vi.hoisted(() => ({ mem: null as any }));
held.mem = memory;
// The browser stand-in the tests run in has no AbortSignal.timeout; the server (Node) has.
if (!AbortSignal.timeout) AbortSignal.timeout = () => new AbortController().signal;

vi.mock("firebase-admin", () => {
  const mem: any = new Proxy({}, { get: (_t, k) => held.mem[k] });
  const ref = (path: string): any => {
    const r = mem.doc(null, path);
    const wrap = (d: any) => ({ id: d.id, exists: d.exists(), data: () => d.data(), ref: ref(path) });
    return {
      get: async () => wrap(await mem.getDoc(r)), set: async (d: any, o?: any) => mem.setDoc(r, d, o), update: async (d: any) => mem.updateDoc(r, d),
      // One at a time, as the real one.
      create: (d: any) => (queue = queue.catch(() => undefined).then(async () => { if ((await mem.getDoc(r)).exists()) throw Object.assign(new Error("exists"), { code: 6 }); await mem.setDoc(r, d); })),
    };
  };
  const col = (path: string, filters: any[] = []): any => {
    const get = async () => ({ docs: (await mem.getDocs(mem.query(mem.collection(null, path), ...filters))).docs.map((d: any) => ({ id: d.id, data: () => d.data(), ref: ref(`${path}/${d.id}`) })) });
    return {
      where: (f: string, op: any, v: unknown) => col(path, [...filters, mem.where(f, op, v)]), doc: (id: string) => ref(`${path}/${id}`), select: () => col(path, filters), limit: () => col(path, filters),
      get, count: () => ({ get: async () => { const count = (await get()).docs.length; return { data: () => ({ count }) }; } }), add: async (d: any) => mem.addDoc(mem.collection(null, path), d),
    };
  };
  let queue: Promise<any> = Promise.resolve();
  const db = {
    collection: (p: string) => col(p),
    getAll: async (...refs: any[]) => Promise.all(refs.map((r) => r.get())),
    runTransaction: (fn: any) => (queue = queue.catch(() => undefined).then(async () => { const later: (() => Promise<void>)[] = []; const out = await fn({ get: (r: any) => r.get(), set: (r: any, d: any) => later.push(() => r.set(d)), update: (r: any, d: any) => later.push(() => r.update(d)) }); for (const w of later) await w(); return out; })),
  };
  return { default: {
    apps: [{}], initializeApp: () => undefined, credential: { cert: () => ({}) }, firestore: Object.assign(() => db, { FieldValue: { serverTimestamp: () => 0 } }),
    auth: () => ({ verifyIdToken: async (t: string) => { if (!t.startsWith("t-")) throw new Error("bad"); return { uid: t.slice(2), email: `${t.slice(2)}@Dts.test` }; } }),
  } };
});

// What the server goes on with after its answer; a test waits for it with `settle`.
const later = vi.hoisted(() => ({ runs: [] as Promise<unknown>[] }));
vi.mock("@vercel/functions", () => ({ waitUntil: (p: Promise<unknown>) => { later.runs.push(p); } }));
const settle = async () => { while (later.runs.length) await later.runs.shift(); };

const calls: { url: string; method: string; body: any }[] = [];
let quality = "GREEN";
let refuse = "";
let down = false;
const META = [
  { name: "dts_fest_k", status: "APPROVED", language: "en", components: [{ type: "BODY", text: "Hi {{1}}, from {{2}} {{3}}" }, { type: "BUTTONS", buttons: [{ text: "I'm interested" }] }] },
  { name: "dts_wait", status: "PENDING", language: "en", components: [] },
  { name: "fee_reminder", status: "APPROVED", language: "en", components: [{ type: "BODY", text: "Fees" }] },
];

let handler: (req: any, res: any) => Promise<any>;
async function hit(o: { method?: string; as?: string; body?: unknown; headers?: Record<string, string>; query?: Record<string, string> }) {
  const raw = Buffer.from(typeof o.body === "string" ? o.body : JSON.stringify(o.body ?? {}));
  const out = { status: 0, json: null as any, text: "" };
  const res: any = { setHeader: () => res, status: (s: number) => { out.status = s; return res; }, json: (j: any) => { out.json = j; }, send: (t: string) => { out.text = t; }, end: () => undefined };
  await handler({
    method: o.method ?? "POST", query: o.query ?? {}, headers: { ...(o.as ? { authorization: `Bearer t-${o.as}` } : {}), ...o.headers },
    async *[Symbol.asyncIterator]() { yield raw; },
  }, res);
  return out;
}
const signed = (body: object) => { const raw = JSON.stringify(body); return { body: raw, headers: { "x-hub-signature-256": `sha256=${createHmac("sha256", "shh").update(raw).digest("hex")}` } }; };
const event = (value: object, id = "111") => signed({ entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: id }, ...value } }] }] });
const posts = () => calls.filter((c) => c.method === "POST");
const send = (as: string, phones: string[]) => hit({ as, body: { action: "send", template: "dts_fest_k", clients: phones.map((phone) => ({ phone, name: "Typed in the browser" })) } });
const A = "919876543210", B = "919000000001";

beforeEach(async () => {
  __reset(); calls.length = 0; quality = "GREEN"; refuse = ""; down = false;
  for (const [k, v] of Object.entries({ WHATSAPP_LIVE: "on", WHATSAPP_ACCESS_TOKEN: "k", WHATSAPP_PHONE_NUMBER_ID: "111", WHATSAPP_BUSINESS_ACCOUNT_ID: "9", WHATSAPP_APP_SECRET: "shh", WHATSAPP_VERIFY_TOKEN: "v", WHATSAPP_DAILY_CAP: "" })) vi.stubEnv(k, v);
  vi.stubGlobal("fetch", async (url: string, init: any) => {
    calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : null });
    const json = (d: unknown, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => d });
    if (init.method === "POST" && down) return { ok: false, status: 503, json: async () => ({}) };
    if (init.method === "POST") return refuse ? json({ error: { message: refuse } }, false) : json({ messages: [{ id: `w${calls.length}` }] });
    return url.includes("message_templates") ? json({ data: META }) : json({ quality_rating: quality });
  });
  vi.resetModules();
  handler = (await import("../../api/whatsapp")).default as never;
  __seed("users/admin", { role: "sales_admin", name: "Admin" });
  __seed("users/k", { role: "sales_member", name: "Kusuma", createdBy: "admin" });
  __seed("users/s", { role: "sales_member", name: "Sai Durga", createdBy: "admin" });
  __seed("users/t", { role: "tech_member", name: "Tech", createdBy: "x" });
  __seed("wa_members/k", { whatsapp: "919111111111", templates: ["dts_fest_k", "dts_wait"], mediaUrl: "" });
  __seed("orders/o1", { soldBy: "k", clientPhone: "+919876543210", clientName: "Shop", status: "verified" });
  __seed("orders/o2", { soldBy: "s", clientPhone: "+919000000001", status: "verified" });
});

describe("the lock", () => {
  it("sends nothing and writes nothing unless the server says live", async () => {
    for (const v of ["", "true", "off"]) {
      vi.stubEnv("WHATSAPP_LIVE", v);
      expect((await send("k", [A])).status).toBe(423);
    }
    expect(calls).toEqual([]);
    expect(Object.keys(__all("wa_messages"))).toEqual([]);
  });
  it("keeps no event either", async () => {
    vi.stubEnv("WHATSAPP_LIVE", "");
    __seed("wa_messages/x", { wamid: "w1", phone: A, ownerUid: "k", atMs: 1, status: "sent" });
    expect((await hit(event({ statuses: [{ id: "w1", status: "read" }] }))).status).toBe(200);
    expect((__read("wa_messages/x") as any).status).toBe("sent");
  });
});

describe("who may do what", () => {
  it("is for the sales team only", async () => {
    expect((await hit({ body: { action: "overview" } })).status).toBe(401);
    for (const action of ["overview", "send", "team"]) expect((await hit({ as: "t", body: { action } })).status).toBe(403);
    expect((await hit({ as: "k", body: { action: "team" } })).status).toBe(403);
  });
  it("shows a member only her own approved messages, never another product's", async () => {
    expect((await hit({ as: "k", body: { action: "overview" } })).json.templates.map((t: any) => t.name)).toEqual(["dts_fest_k"]);
    __seed("wa_members/s", { whatsapp: "", templates: [], mediaUrl: "" });
    expect((await hit({ as: "s", body: { action: "overview" } })).json.templates.every((t: any) => t.sample)).toBe(true);
    expect(posts()).toEqual([]);
  });
  it("lets a member start before the admin chose: her profile's number, our approved messages", async () => {
    __seed("users/s", { role: "sales_member", name: "Sai Durga", createdBy: "admin", businessWhatsapp: "+91 90000 00009" });
    const seen = (await hit({ as: "s", body: { action: "overview" } })).json;
    expect(seen.whatsapp).toBe("919000000009");
    expect(seen.templates.map((t: any) => t.name)).toEqual(["dts_fest_k"]);
    const team = (await hit({ as: "admin", body: { action: "team" } })).json.members.find((m: any) => m.uid === "s");
    expect(team).toMatchObject({ whatsapp: "919000000009", templates: expect.arrayContaining(["dts_fest_k"]) });
    expect((await send("s", [B])).json.results).toEqual([{ phone: B, status: "sent", error: null }]);
    expect(posts()).toHaveLength(1);
  });
  it("a number the admin saved empty stops her: the profile's number does not come back", async () => {
    __seed("users/s", { role: "sales_member", name: "Sai Durga", createdBy: "admin", businessWhatsapp: "+91 90000 00009" });
    __seed("wa_members/s", { whatsapp: "", templates: ["dts_fest_k"], mediaUrl: "" });
    expect((await send("s", [B])).status).toBe(400);
    expect(posts()).toEqual([]);
  });
  it("a test phone belongs to one login only, needs no sale, and is written like any message", async () => {
    const T = "919222222222";
    vi.stubEnv("WHATSAPP_TEST_PHONES", "k@dts.test:92222 22222, x@dts.test:93333 33333");
    __seed("wa_members/s", { whatsapp: "919000000009", templates: ["dts_fest_k"], mediaUrl: "" });
    expect((await hit({ as: "s", body: { action: "overview" } })).json.tests).toEqual([]);
    expect((await send("s", [T])).json.results).toEqual([{ phone: T, status: "skipped", error: "Not your client" }]);
    expect((await hit({ as: "k", body: { action: "overview" } })).json.tests).toEqual([{ phone: T, name: "Dream Team Test" }]);
    expect((await send("k", [T, "919333333333"])).json.results).toEqual(expect.arrayContaining([
      { phone: T, status: "sent", error: null }, { phone: "919333333333", status: "skipped", error: "Not your client" }]));
    expect(__read(`wa_messages/dts_fest_k__${T}`)).toMatchObject({ ownerUid: "k", status: "sent" });
  });
  it("sends nothing for a member with no number at all", async () => {
    expect((await send("s", [B])).status).toBe(400);
    expect(posts()).toEqual([]);
  });
  it("lets an admin set only her own team, with a right number", async () => {
    const save = (as: string, memberUid: string, whatsapp: string) => hit({ as, body: { action: "save-member", memberUid, whatsapp, templates: ["dts_fest_k", "fee_reminder"] } });
    expect((await save("admin", "s", "90000 00009")).status).toBe(200);
    expect(__read("wa_members/s")).toMatchObject({ whatsapp: "919000000009", templates: ["dts_fest_k"] });
    expect((await save("admin", "s", "123")).status).toBe(400);
    expect((await save("admin", "t", "9000000009")).status).toBe(404);
  });
});

describe("sending", () => {
  it("goes to her own client once, and never to a colleague's", async () => {
    expect((await send("k", [A, B])).json.results).toEqual(expect.arrayContaining([
      { phone: A, status: "sent", error: null }, { phone: B, status: "skipped", error: "Not your client" }]));
    expect(posts()).toHaveLength(1);
    expect(posts()[0].url).toContain("/111/messages");
    expect(posts()[0].body).toMatchObject({ to: A, template: { name: "dts_fest_k", components: [{ type: "body", parameters: [{ text: "Shop" }, { text: "Dream Team Services" }, { text: "+91 91111 11111" }] }] } });
    expect((await send("k", [A])).json.results[0]).toMatchObject({ status: "skipped", error: "Already sent" });
    expect(posts()).toHaveLength(1);
  });
  it("may be tried again after a clear refusal", async () => {
    refuse = "Not on WhatsApp";
    expect((await send("k", [A])).json.results[0]).toEqual({ phone: A, status: "failed", error: "Not on WhatsApp" });
    refuse = "";
    expect((await send("k", [A])).json.results[0].status).toBe("sent");
  });
  it("stops when the number's quality drops", async () => {
    quality = "YELLOW";
    expect((await send("k", [A])).status).toBe(409);
    expect(posts()).toEqual([]);
  });
  it("stops at the day's limit and says so", async () => {
    vi.stubEnv("WHATSAPP_DAILY_CAP", "1");
    __seed("orders/o3", { soldBy: "k", clientPhone: "9000000003" });
    expect((await send("k", [A, "919000000003"])).json.results).toEqual(expect.arrayContaining([
      { phone: A, status: "sent", error: null }, { phone: "919000000003", status: "skipped", error: "Daily limit reached" }]));
    expect((await send("k", ["919000000003"])).status).toBe(409);
    expect(posts()).toHaveLength(1);
  });
  it("one limit for the whole team: what A and B sent stops C too, and C can see it", async () => {
    vi.stubEnv("WHATSAPP_DAILY_CAP", "2");
    __seed("users/c", { role: "sales_member", name: "Third", createdBy: "admin", businessWhatsapp: "9222222222" });
    __seed("wa_members/s", { whatsapp: "919333333333", templates: ["dts_fest_k"], mediaUrl: "" });
    __seed("orders/o4", { soldBy: "c", clientPhone: "9000000004" });
    const today = async () => (await hit({ as: "c", body: { action: "today" } })).json;
    expect(await today()).toEqual({ sentToday: 0, dailyCap: 2 });
    await send("k", [A]); await send("s", [B]);
    expect(await today()).toEqual({ sentToday: 2, dailyCap: 2 });
    const third = await send("c", ["919000000004"]);
    expect(third.status).toBe(409);
    expect(third.json.error).toMatch(/limit reached.*12:00 am/);
    expect(posts()).toHaveLength(2);
    expect((await hit({ as: "t", body: { action: "today" } })).status).toBe(403);
  });
  it("holds the day's limit when many are sent at the same moment", async () => {
    vi.stubEnv("WHATSAPP_DAILY_CAP", "2");
    const phones = [1, 2, 3, 4].map((n) => `91900000010${n}`);
    phones.forEach((clientPhone, i) => __seed(`orders/m${i}`, { soldBy: "k", clientPhone }));
    __seed("wa_days/" + new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date()), { count: 1 });
    await Promise.all([send("k", phones.slice(0, 2)), send("k", phones.slice(2))]);
    expect(posts()).toHaveLength(1);
  });
  it("never repeats a message when WhatsApp itself was down: it may have gone out", async () => {
    down = true;
    expect((await send("k", [A])).json.results[0].status).toBe("queued");
    down = false;
    expect((await send("k", [A])).json.results[0].status).toBe("skipped");
  });
});

describe("the chat", () => {
  it("shows her what the client was sent, word for word, and nobody else's", async () => {
    await send("k", [A]);
    expect((await hit({ as: "k", body: { action: "overview" } })).json.sent).toMatchObject([{ phone: A, template: "dts_fest_k", text: "Hi Shop, from Dream Team Services +91 91111 11111", status: "sent" }]);
    expect((await hit({ as: "s", body: { action: "overview" } })).json.sent).toEqual([]);
  });
});

describe("events", () => {
  beforeEach(async () => { await send("k", [A]); });
  const status = () => (__all("wa_messages")[0] as any).status;
  const wamid = () => String((__all("wa_messages")[0] as any).wamid);

  it("refuses what Meta did not sign", async () => {
    const e = event({ statuses: [{ id: wamid(), status: "read" }] });
    expect((await hit({ ...e, body: `${e.body} ` })).status).toBe(401);
    expect(status()).toBe("sent");
    expect((await hit(e)).status).toBe(200);
    expect(status()).toBe("read");
    await hit(event({ statuses: [{ id: wamid(), status: "delivered" }] }));
    expect(status()).toBe("read");
  });
  it("answers the webhook check only with the right word", async () => {
    const q = (t: string) => hit({ method: "GET", query: { "hub.mode": "subscribe", "hub.verify_token": t, "hub.challenge": "42" } });
    expect((await q("v")).text).toBe("42");
    expect((await q("x")).status).toBe(403);
  });
  it("gives a reply to its salesperson, rings her, and sends the client her chat button", async () => {
    const id = wamid();
    const e = event({ messages: [{ id: "in1", from: A, type: "button", timestamp: String(Math.floor(Date.now() / 1000) + 5), context: { id }, button: { text: "I'm interested" } }] });
    await hit(e); await hit(e);
    const mine = (await hit({ as: "k", body: { action: "overview" } })).json.replies;
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ phone: A, text: "I'm interested" });
    expect((await hit({ as: "s", body: { action: "overview" } })).json.replies).toEqual([]);
    expect(Object.keys(__all("notifications"))).toHaveLength(1);
    expect(posts()).toHaveLength(2);
    expect(posts()[1].body.interactive.action.parameters.url).toBe("https://wa.me/919111111111");
  });
  it("takes her own words only while the client's answer is a day old, once, and shows them in the chat", async () => {
    const say = (as: string, text: string, key = "key-000001") => hit({ as, body: { action: "text", phone: A, text, key } });
    expect((await say("k", "Hello")).status).toBe(409);
    __seed("wa_replies/old", { ownerUid: "k", phone: A, name: "Shop", text: "Hi", atMs: Date.now() - 86_400_001 });
    expect((await say("k", "Hello")).status).toBe(409);
    __seed("wa_replies/new", { ownerUid: "k", phone: A, name: "Shop", text: "Hi", atMs: Date.now() - 1000 });
    expect((await say("s", "Hello")).status).toBe(403);
    for (const bad of ["  ", "x".repeat(1001)]) expect((await say("k", bad)).status).toBe(400);
    expect((await say("k", "Hello", "a/b")).status).toBe(400);
    expect(posts()).toHaveLength(1);
    const both = await Promise.all([say("k", " Hello "), say("k", " Hello ")]);
    expect(both.map((r) => r.json.status).sort()).toEqual(["sent", "skipped"]);
    expect(posts()).toHaveLength(2);
    expect(posts()[1].body).toEqual({ messaging_product: "whatsapp", to: A, type: "text", text: { body: "Hello" } });
    expect((await hit({ as: "k", body: { action: "overview" } })).json.sent.map((m: any) => m.text)).toContain("Hello");
    vi.stubEnv("WHATSAPP_LIVE", "");
    expect((await say("k", "Again", "key-000002")).status).toBe(423);
    expect(posts()).toHaveLength(2);
  });
  it("own words stop like offers do: not her client any more, a bad rating, her day's limit", async () => {
    const say = (key: string) => hit({ as: "k", body: { action: "text", phone: A, text: "Hello", key } });
    __seed("wa_replies/new", { ownerUid: "k", phone: A, name: "Shop", text: "Hi", atMs: Date.now() - 1000 });
    const stranger = "919111111111";
    __seed("wa_replies/other", { ownerUid: "k", phone: stranger, name: "Gone", text: "Hi", atMs: Date.now() - 1000 });
    expect((await hit({ as: "k", body: { action: "text", phone: stranger, text: "Hello", key: "key-000009" } })).status).toBe(403);
    const day = `wa_days/${new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })}__k`;
    __seed(day, { count: 199 });
    const two = await Promise.all([say("key-000001"), say("key-000002")]);
    expect(two.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(__read(day)).toEqual({ count: 200 });
    expect(posts()).toHaveLength(2); // the offer, and one of the two
    quality = "YELLOW";
    vi.resetModules();
    handler = (await import("../../api/whatsapp")).default as never;
    __seed(day, { count: 0 });
    expect((await say("key-000003")).status).toBe(409);
    expect(posts()).toHaveLength(2);
  });
  it("keeps what she copied, the newest first, for her alone; nothing is sent", async () => {
    const before = __all("wa_messages").length;
    const copy = (over = {}) => hit({ as: "k", body: { action: "copied", list: "clients", from: 1, to: 2, phones: [A, B], ...over } });
    expect((await copy()).status).toBe(200);
    expect((await copy({ from: 3, to: 3, phones: [A] })).status).toBe(200);
    for (const bad of [{ from: 0 }, { to: 0 }, { list: "all" }, { phones: ["12"] }]) expect((await copy(bad)).status).toBe(400);
    const { copies } = (await hit({ as: "k", body: { action: "overview" } })).json;
    expect(copies.log).toMatchObject([{ from: 3, to: 3, count: 1 }, { list: "clients", from: 1, to: 2, count: 2 }]);
    expect(Object.keys(copies.phones).sort()).toEqual([A, B].sort());
    expect((await hit({ as: "s", body: { action: "overview" } })).json.copies).toEqual({ log: [], phones: {} });
    expect(__all("wa_messages")).toHaveLength(before);
  });
  it("remembers which chat she opened, only for her", async () => {
    expect((await hit({ as: "k", body: { action: "seen", phone: "12" } })).status).toBe(400);
    await hit({ as: "k", body: { action: "seen", phone: A } });
    await hit({ as: "k", body: { action: "seen", phone: B } });
    expect(Object.keys((await hit({ as: "k", body: { action: "overview" } })).json.seen).sort()).toEqual([B, A].sort());
    expect((await hit({ as: "s", body: { action: "overview" } })).json.seen).toEqual({});
  });
  it("stores nothing of the other products", async () => {
    const ts = String(Math.floor(Date.now() / 1000) + 5);
    await hit(event({ messages: [{ id: "g1", from: A, timestamp: ts, text: { body: "gym" } }] }, "222"));
    await hit(event({ messages: [{ id: "g2", from: B, timestamp: ts, text: { body: "gym" } }, { id: "g3", from: A, timestamp: ts, context: { id: "rebuild" }, text: { body: "gym" } }] }));
    expect(Object.keys(__all("wa_replies"))).toEqual([]);
    expect(posts()).toHaveLength(1);
  });
});

describe("leads that did not buy", () => {
  const L = "919000000005", X = "919000000006", F = "919000000007";
  beforeEach(() => {
    __seed("leads/l1", { assignedTo: "k", phone: "+" + L, displayName: "C12" });
    __seed("leads/l2", { assignedTo: "k", phone: X.slice(-10), realName: "Ravi", displayName: "C3" });
    __seed("leads/l3", { assignedTo: "k", phone: "+" + F, realName: "Old", frozen: true });
  });
  it("get the offer too, by their name, and never by the list's C12", async () => {
    expect((await send("k", [L, X])).json.results.map((r: any) => r.status)).toEqual(["sent", "sent"]);
    const texts = posts().map((c) => JSON.stringify(c.body)).join();
    expect(texts).toContain("Ravi");
    expect(texts).toContain("Sir/Madam");
    expect(texts).not.toContain("C12");
  });
  it("go only to the one who has them: not frozen, not locked by a colleague, not a colleague's", async () => {
    __seed("numberLocks/" + X, { ownerId: "s", ownerName: "Sai Durga" });
    expect((await send("k", [F, X])).json.results.every((r: any) => r.error === "Not your client")).toBe(true);
    __seed("wa_members/s", { whatsapp: "919222222222", templates: ["dts_fest_k"], mediaUrl: "" });
    expect((await send("s", [L])).json.results[0].error).toBe("Not your client");
    expect(posts()).toEqual([]);
  });
  it("are found when more than ten are picked", async () => {
    const many = Array.from({ length: 13 }, (_, i) => "9180000000" + String(10 + i));
    many.forEach((p, i) => __seed("leads/m" + i, { assignedTo: "k", phone: "+" + p, realName: "Many" }));
    expect((await send("k", many)).json.results.filter((r: any) => r.status === "sent")).toHaveLength(13);
  });
});

describe("no more offers", () => {
  const stop = (as: string, on: boolean, phone = A) => hit({ as, body: { action: "stop", phone, on } });
  const stopped = async (as = "k") => (await hit({ as, body: { action: "overview" } })).json.stopped;
  it("holds until it is taken back", async () => {
    expect((await stop("k", true)).status).toBe(200);
    expect(await stopped()).toEqual([A]);
    expect((await send("k", [A])).json.results).toEqual([{ phone: A, status: "skipped", error: "Asked for no more offers" }]);
    expect(posts()).toEqual([]);
    await stop("k", false);
    expect(await stopped()).toEqual([]);
    expect((await send("k", [A])).json.results[0].status).toBe("sent");
  });
  it("is only for her own people", async () => {
    expect((await stop("k", true, B)).status).toBe(403);
    expect((await stop("t", true)).status).toBe(403);
    expect((await stop("k", true, "12")).status).toBe(400);
    expect(Object.keys(__all("wa_stops"))).toEqual([]);
  });
  it("is taken back only by the one who holds it", async () => {
    __seed("orders/o3", { soldBy: "s", clientPhone: "+" + A, clientName: "Shop", status: "verified" });
    await stop("k", true);
    expect((await stop("s", false)).status).toBe(403);
    expect((await stop("s", true)).status).toBe(200);
    expect(await stopped()).toEqual([A]);
    expect((await stop("k", false)).status).toBe(200);
    expect((await stop("s", true)).status).toBe(200);
    expect(await stopped("s")).toEqual([A]);
  });
  it("from the client replaces a member's stop", async () => {
    __seed("orders/o3", { soldBy: "s", clientPhone: "+" + A, clientName: "Shop", status: "verified" });
    __seed("wa_messages/m", { wamid: "w9", phone: A, ownerUid: "k", ownerTemplate: "k__dts_fest_k", template: "dts_fest_k", name: "Shop", text: "", atMs: Date.now() - 1000, status: "sent" });
    await stop("s", true);
    await hit(event({ messages: [{ id: "z2", from: A, timestamp: String(Math.floor(Date.now() / 1000)), text: { body: "STOP" } }] }));
    expect((await stop("s", false)).status).toBe(403);
    expect(await stopped()).toEqual([A]);
  });
  it("from the client counts months later and when told twice, but not for another product, and never undoes a later yes", async () => {
    const old = Date.now() - 90 * 86_400_000, said = Math.floor(Date.now() / 1000) - 60;
    __seed("wa_messages/m", { wamid: "w9", phone: A, ownerUid: "k", ownerTemplate: "k__dts_fest_k", template: "dts_fest_k", name: "Shop", text: "", atMs: old, status: "sent" });
    const say = (more: object = {}) => hit(event({ messages: [{ id: "z1", from: A, timestamp: String(said), text: { body: "STOP" }, ...more }] }));
    await say({ context: { id: "rebuild" } });
    expect(await stopped()).toEqual([]);
    __seed("wa_replies/z1", { ownerUid: "k", phone: A, name: "Shop", text: "STOP", atMs: 1 }); // kept the first time, the rest failed
    expect((await say()).status).toBe(200);
    expect(await stopped()).toEqual([A]);
    await stop("k", false);
    await say();
    expect(await stopped()).toEqual([]);
  });
  it("is set by the client's own STOP, not by a sentence with the word in it", async () => {
    await send("k", [A]);
    const ts = String(Math.floor(Date.now() / 1000) + 1);
    await hit(event({ messages: [{ id: "q1", from: A, timestamp: ts, text: { body: "Is it at the bus stop?" } }] }));
    expect(await stopped()).toEqual([]);
    await hit(event({ messages: [{ id: "q2", from: A, timestamp: ts, text: { body: "STOP" } }] }));
    expect(await stopped()).toEqual([A]);
  });
});

describe("an offer to many", () => {
  const people = (n: number, by = "k") => Array.from({ length: n }, (_, i) => { const phone = `9190000${String(10000 + i)}`; __seed(`orders/m${by}${i}`, { soldBy: by, clientPhone: `+${phone}`, clientName: `Shop ${i}`, status: "verified" }); return phone; });
  const start = (phones: string[], as = "k") => hit({ as, body: { action: "start", template: "dts_fest_k", phones } });
  const job = async (as = "k") => (await hit({ as, body: { action: "job" } })).json.job;
  const toMeta = () => posts().filter((c) => c.url.includes("graph.facebook.com"));
  const chain = () => posts().filter((c) => c.url.endsWith("/api/whatsapp"));

  it("answers at once and goes on without the page, everybody once", async () => {
    const phones = people(50);
    const r = await start(phones);
    expect(r.json.job).toMatchObject({ all: 50, done: 0, sent: 0, going: true });
    await settle(); // nobody asked again: the page is closed
    expect(await job()).toMatchObject({ all: 50, done: 50, sent: 50, going: false, why: "" });
    expect(toMeta().map((c) => c.body.to).sort()).toEqual([...phones].sort());
  });

  it("the day's limit is 500 when Vercel names none, and an offer to 500 finishes over several runs (owner, 2027-01-02)", async () => {
    const phones = people(500);
    expect((await hit({ as: "k", body: { action: "today" } })).json).toEqual({ sentToday: 0, dailyCap: 500 });
    // Every message takes time, so one run cannot do it all; each run really calls the next one here.
    const real = Date.now; let ahead = 0; let runs = 1;
    vi.spyOn(Date, "now").mockImplementation(() => real() + ahead);
    const fetched = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init: any) => {
      if (url.endsWith("/api/whatsapp")) { runs++; await hit({ body: JSON.parse(init.body), headers: { "x-wa-job": init.headers["x-wa-job"] } }); return { ok: true, status: 200, json: async () => ({}) }; }
      if (url.includes("/messages") && init.method === "POST") ahead += 400;
      return fetched(url, init);
    });
    await start(phones); await settle();
    vi.mocked(Date.now).mockRestore();
    expect(runs).toBeGreaterThan(3);
    expect(await job()).toMatchObject({ all: 500, done: 500, sent: 500, going: false, why: "" });
    expect(new Set(toMeta().map((c) => c.body.to)).size).toBe(500);
    expect(toMeta()).toHaveLength(500);
    expect((await hit({ as: "s", body: { action: "today" } })).json).toEqual({ sentToday: 500, dailyCap: 500 });
    expect((await send("s", [B])).status).not.toBe(200);
  }, 30_000);

  it("never gives a member somebody else's offer or client", async () => {
    await start([A, B]);
    await settle();
    expect(await job("s")).toBeNull();
    expect(toMeta().map((c) => c.body.to)).toEqual([A]);
    expect(await job()).toMatchObject({ all: 2, done: 2, sent: 1, why: "Not your client" });
  });

  it("starts no second offer while one is going out", async () => {
    __seed("wa_jobs/k", { id: "j", me: { uid: "k" }, template: "dts_fest_k", phones: [A], next: 0, sent: 0, why: "", going: true, worker: "w", beatMs: Date.now(), atMs: Date.now() });
    expect((await start([A])).status).toBe(409);
    await settle();
    expect(toMeta()).toHaveLength(0);
  });

  it("goes on where a lost run stopped, and nobody gets it twice", async () => {
    const phones = people(12);
    await start(phones.slice(0, 7));
    await settle();
    const first = __read("wa_jobs/k") as any;
    // The run was lost after 7 messages, but had written down only 5.
    __seed("wa_jobs/k", { ...first, phones, next: 5, sent: 5, going: true, worker: "lost", beatMs: Date.now() - 60_000 });
    await job();
    await settle();
    expect(await job()).toMatchObject({ all: 12, done: 12, sent: 12, going: false });
    expect(new Set(toMeta().map((c) => c.body.to)).size).toBe(12);
    expect(toMeta()).toHaveLength(12);
  });

  it("leaves a run that is alive alone, and two takers at once make one run", async () => {
    const phones = people(10);
    const j = { id: "j", me: { uid: "k", name: "Kusuma", role: "sales_member", email: "k@dts.test" }, template: "dts_fest_k", phones, next: 0, sent: 0, why: "", going: true, worker: "alive", beatMs: Date.now(), atMs: Date.now() };
    __seed("wa_jobs/k", j);
    await job(); await settle();
    expect(toMeta()).toHaveLength(0);
    __seed("wa_jobs/k", { ...j, worker: "" });
    await Promise.all([job(), job()]); await settle();
    expect(toMeta()).toHaveLength(10);
    expect(await job()).toMatchObject({ sent: 10, going: false });
  });

  it("closes an offer that stood still for long, instead of sending it by surprise", async () => {
    __seed("wa_jobs/k", { id: "j", me: { uid: "k" }, template: "dts_fest_k", phones: [A], next: 0, sent: 0, why: "", going: true, worker: "lost", beatMs: Date.now() - 3 * 3600_000, atMs: 1 });
    await job(); await settle();
    expect(toMeta()).toHaveLength(0);
    expect(await job()).toMatchObject({ going: false, sent: 0 });
  });

  it("stops at the team's limit and says so", async () => {
    vi.stubEnv("WHATSAPP_DAILY_CAP", "8");
    expect((await start(people(9))).status).toBe(400);
    __seed("wa_members/s", { whatsapp: "919222222222", templates: ["dts_fest_k"], mediaUrl: "" });
    await send("s", [B]);
    await start(people(8)); await settle();
    expect(await job()).toMatchObject({ all: 8, sent: 7, going: false, why: "Daily limit reached" });
    expect(toMeta()).toHaveLength(8);
  });

  it("hands over to a next run before its time ends; only the right key starts that run", async () => {
    const phones = people(10);
    const real = Date.now; let ahead = 0;
    vi.spyOn(Date, "now").mockImplementation(() => real() + ahead);
    const fetched = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init: any) => { if (url.includes("/messages") && init.method === "POST") ahead = 36_000; return fetched(url, init); });
    await start(phones); await settle();
    expect(await job()).toMatchObject({ done: 5, going: true }); // this look also starts it again
    await settle();
    expect(chain().length).toBeGreaterThan(0);
    const { uid, id } = chain()[0].body;
    expect((await hit({ body: { uid, id }, headers: { "x-wa-job": "wrong" } })).status).toBe(401);
    expect(await job()).toMatchObject({ done: 10, sent: 10, going: false });
    vi.mocked(Date.now).mockRestore();
  });

  it("is picked up by Meta's next report when nobody looks", async () => {
    const phones = people(3);
    __seed("wa_jobs/k", { id: "j", me: { uid: "k", name: "Kusuma", role: "sales_member", email: "k@dts.test" }, template: "dts_fest_k", phones, next: 0, sent: 0, why: "", going: true, worker: "lost", beatMs: Date.now() - 60_000, atMs: Date.now() - 60_000 });
    await hit(event({ statuses: [{ id: "other", status: "delivered" }] })); await settle();
    expect(toMeta()).toHaveLength(3);
  });
});
