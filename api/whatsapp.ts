/**
 * WhatsApp offers of the sales team (owner, 2026-12-26; rules in `src/utils/waOffers`).
 *
 * ── The number is shared ──────────────────────────────────────────────────────────────────────
 * Other products of the company use the same WhatsApp account. This file never changes a setting of the number or the
 * account; it reads templates and quality, sends OUR templates, and keeps only the events that answer our messages.
 *
 * ── The lock ──────────────────────────────────────────────────────────────────────────────────
 * Nothing is sent, and no event is kept, unless `WHATSAPP_LIVE` is exactly "on". It is a server setting on purpose: no
 * button in the app can open it. The owner says when.
 *
 * The browser never touches a `wa_…` record: it asks here, so a member can only get her own.
 * GET = Meta's webhook check · POST signed by Meta = events · POST with a staff token = the app.
 */
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { waitUntil } from "@vercel/functions";
import admin from "firebase-admin";
import { istDayOf } from "../src/utils/lateWork.js";
import {
  fillWaBody, isOurTemplate, WA_TEMPLATE_IMAGES, waMediaFor, waSameMessage, waWithNewer, waHideReplaced, isWaInterest, isWaStop, laterStatus, ownerOfReply, planWaSend, readWaTemplates, readWaWebhook, waChatInvite, waChatLink, waLeadName, waMessageId,
  waPhone, waMayType, waStopReason, waTemplatePayload, WA_TEXT_MAX, waValues, WA_SAMPLES, type WaRecipient, type WaStatus, type WaTemplate,
} from "../src/utils/waOffers.js";

export const config = { maxDuration: 60, api: { bodyParser: false } };

/** One press of Send goes out in groups of this size, so one call always ends in time. */
const MAX_PER_CALL = 40;
const AT_ONCE = 5;
/** The whole team's day (owner, 2027-01-02: 200 -> 500; Meta itself allows this number 10,000 a day). */
const DAILY_CAP = 500;
/** Her own words, per member and day. Counted apart from the offers, so answering clients never uses up the offers' limit. */
const TEXTS_A_DAY = 200;

/** An offer to many goes out from here, not from the phone: one run works this long, then hands the rest to the next run (`maxDuration` ends each). */
const RUN_MS = 35_000;
/** A run that showed no sign of life this long is gone, and another may take over. Longer than its slowest step. */
const LEASE_MS = 45_000;
/** An offer that stood still this long is closed, never sent by surprise hours later. */
const JOB_LIFE_MS = 30 * 60_000;
const APP_URL = "https://dreamteamos.vercel.app";

type Db = admin.firestore.Firestore;
type Doc = Record<string, any> & { id: string };
interface Person { uid: string; name: string; role: string; email: string }

const env = (name: string): string => (process.env[name] ?? "").trim();
const isLive = (): boolean => env("WHATSAPP_LIVE") === "on";
const dailyCap = (): number => Math.max(0, Number(env("WHATSAPP_DAILY_CAP") || DAILY_CAP) || 0);
/**
 * The owner's own phones, to see a message as a client sees it (owner, 2026-12-26): `WHATSAPP_TEST_PHONES` = "login email:number", comma between two.
 * Only that login gets the number, beside its sold clients; no sale is made up for it.
 */
const TEST_NAME = "Dream Team Test";
const testPhones = (me: Person): string[] => env("WHATSAPP_TEST_PHONES").split(",").map((e) => e.split(":"))
  .filter(([email]) => !!me.email && email.trim().toLowerCase() === me.email).map(([, phone]) => waPhone(phone ?? "")).filter((p): p is string => !!p);
const list = (s: { docs: { id: string; data: () => unknown }[] }): Doc[] => s.docs.map((d) => ({ ...(d.data() as object), id: d.id }));

function database(): Db {
  if (!admin.apps.length) admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY || "{}")) });
  return admin.firestore();
}

class Refusal extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

async function graph(path: string, body?: object): Promise<any> {
  const res = await fetch(`https://graph.facebook.com/${env("WHATSAPP_GRAPH_API_VERSION") || "v23.0"}/${path}`, {
    method: body ? "POST" : "GET", signal: AbortSignal.timeout(15_000),
    headers: { Authorization: `Bearer ${env("WHATSAPP_ACCESS_TOKEN")}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data: any = await res.json().catch(() => ({}));
  if (res.status >= 500) throw new Error(`WhatsApp answered ${res.status}`); // not a refusal: a message may have gone out
  if (!res.ok) throw new Refusal(502, String(data?.error?.error_user_msg || data?.error?.message || `WhatsApp answered ${res.status}`).slice(0, 300));
  return data;
}

interface Account { connected: boolean; quality: string; templates: WaTemplate[] }
let account: { at: number; value: Account } | null = null;

/** Quality and our templates, read at most every 2 minutes. Without keys the page still works, with the samples. */
async function readAccount(): Promise<Account> {
  if (account && Date.now() - account.at < 120_000) return account.value;
  if (!env("WHATSAPP_ACCESS_TOKEN") || !env("WHATSAPP_PHONE_NUMBER_ID") || !env("WHATSAPP_BUSINESS_ACCOUNT_ID")) return { connected: false, quality: "", templates: [] };
  const number = await graph(`${env("WHATSAPP_PHONE_NUMBER_ID")}?fields=quality_rating`);
  const templates: WaTemplate[] = [];
  let after = "";
  for (let page = 0; page < 10; page++) {
    const r = await graph(`${env("WHATSAPP_BUSINESS_ACCOUNT_ID")}/message_templates?fields=name,status,language,components&limit=100${after ? `&after=${encodeURIComponent(after)}` : ""}`);
    templates.push(...readWaTemplates(r.data));
    after = r.paging?.next ? String(r.paging?.cursors?.after ?? "") : "";
    if (!after) break;
  }
  account = { at: Date.now(), value: { connected: true, quality: String(number.quality_rating ?? ""), templates } };
  return account.value;
}

/** For looking at the page: an expired key or Meta being down shows "not connected", never a broken page. Sending uses `readAccount`. */
const seeAccount = (): Promise<Account> => readAccount().catch((e) => {
  console.warn("[whatsapp] account not read:", e instanceof Error ? e.message : e);
  return { connected: false, quality: "", templates: [] };
});

/** The day's count, raised in the same transaction that claims a message: two members pressing Send together cannot pass the limit. */
const dayRef = (db: Db) => db.collection("wa_days").doc(istDayOf(Date.now()));
const sentToday = async (db: Db): Promise<number> => Number((await dayRef(db).get()).data()?.count ?? 0);

const messageOut = (m: Doc) => ({ phone: m.phone, name: m.name, template: m.template, text: String(m.text ?? ""), status: m.status, error: m.error ?? null, atMs: m.atMs });

/**
 * What a member sends with. The sales admin's choice wins, a number saved empty too: that stops her. Where the admin has saved nothing yet she can start at once (owner, 2026-12-26: "my team
 * starts at 5"): the WhatsApp number of her own profile, and every message that needs no video link of its own.
 */
interface Kit { whatsapp: string; mediaUrl: string; names: string[] }
function kitOf(own: admin.firestore.DocumentData | undefined, user: admin.firestore.DocumentData | undefined, all: WaTemplate[]): Kit {
  const names = waWithNewer(Array.isArray(own?.templates) ? own.templates.map(String) : all.filter((t) => (t.header !== "VIDEO" && t.header !== "IMAGE") || !!WA_TEMPLATE_IMAGES[t.name]).map((t) => t.name));
  return { whatsapp: own ? String(own.whatsapp ?? "") : waPhone(String(user?.businessWhatsapp ?? "")) ?? "", mediaUrl: String(own?.mediaUrl ?? ""), names };
}
async function kit(db: Db, uid: string, all: WaTemplate[]): Promise<Kit> {
  const [own, user] = await db.getAll(db.collection("wa_members").doc(uid), db.collection("users").doc(uid));
  return kitOf(own.data(), user.data(), all);
}

/** The approved ones of her messages; none = the samples. */
function templatesFor(all: WaTemplate[], names: string[]): WaTemplate[] {
  const mine = waHideReplaced(all.filter((t) => names.includes(t.name) && t.status === "APPROVED"));
  return mine.length ? mine : WA_SAMPLES;
}

/** What she sent with the messages she has now (at most 20, an `in` takes 30): a message taken away from her leaves the page, not the records. */
async function sentBy(db: Db, uid: string, given: string[]) {
  // With the older messages of each (owner, 2026-12-29: old ones deleted in Meta): what a client already got still shows and still counts.
  const names = ["", ...[...new Set(given.flatMap(waSameMessage))].slice(0, 29)]; // "" = her own typed words
  return list(await db.collection("wa_messages").where("ownerTemplate", "in", names.map((n) => `${uid}__${n}`)).get()).map(messageOut);
}

/** "No more offers": one record per number, for the whole team. The one who made it can take it back. */
const stopRef = (db: Db, phone: string) => db.collection("wa_stops").doc(phone);

async function overview(db: Db, me: Person) {
  const acc = await seeAccount();
  const mine = await kit(db, me.uid, acc.templates);
  const [sent, replies, seen, today, stops, job, copies] = await Promise.all([
    sentBy(db, me.uid, mine.names), db.collection("wa_replies").where("ownerUid", "==", me.uid).get(), db.collection("wa_seen").doc(me.uid).get(), sentToday(db),
    db.collection("wa_stops").where("byUid", "==", me.uid).get(), lookAtJob(db, me.uid), db.collection("wa_copies").doc(me.uid).get(),
  ]);
  return {
    live: isLive(), connected: acc.connected, quality: acc.quality, sentToday: today, dailyCap: dailyCap(), whatsapp: mine.whatsapp,
    tests: testPhones(me).map((phone) => ({ phone, name: TEST_NAME })), mediaUrl: mine.mediaUrl, templates: templatesFor(acc.templates, mine.names), sent, seen: seen.data() ?? {}, job, copies: { log: copies.data()?.log ?? [], phones: copies.data()?.phones ?? {} },
    stopped: list(stops).filter((s) => s.on).map((s) => s.id),
    replies: list(replies).map((r) => ({ id: r.id, phone: r.phone, name: r.name, text: r.text, atMs: r.atMs })).sort((a, b) => b.atMs - a.atMs).slice(0, 200),
  };
}

/** Only the team's count: an open page asks every minute, so a member sees at once that colleagues used up the day. */
const dayCount = async (db: Db) => ({ sentToday: await sentToday(db), dailyCap: dailyCap() });

/** The chat was opened: its replies are no longer new, on every device of hers. */
async function markSeen(db: Db, me: Person, body: any) {
  const phone = waPhone(String(body.phone ?? ""));
  if (!phone) throw new Refusal(400, "Wrong number");
  await db.collection("wa_seen").doc(me.uid).set({ [phone]: Date.now() }, { merge: true });
  return { ok: true };
}

/** She copied a range of serial numbers (owner, 2026-12-31): kept so that she does not take the same ones again, on any device. Nothing is sent. */
async function keepCopy(db: Db, me: Person, body: any) {
  const [from, to] = [Number(body.from), Number(body.to)];
  const phones = (Array.isArray(body.phones) ? body.phones.slice(0, 20_000) : []).map((p: unknown) => waPhone(String(p))).filter(Boolean) as string[];
  if (!["clients", "leads"].includes(body.list) || !Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from || !phones.length) throw new Refusal(400, "Wrong range");
  const ref = db.collection("wa_copies").doc(me.uid);
  const atMs = Date.now();
  await db.runTransaction(async (t) => {
    const old = (await t.get(ref)).data() ?? {};
    t.set(ref, { log: [{ list: body.list, from, to, count: phones.length, atMs }, ...(old.log ?? [])].slice(0, 300), phones: { ...old.phones, ...Object.fromEntries(phones.map((p) => [p, atMs])) } });
  });
  return { ok: true };
}

/**
 * The member's own sold clients: number → the name on the sale. What the browser says is a wish, not a fact: neither a number nor a name is taken from it.
 * The orders themselves are written by the browser (a known gap of the Firestore rules, G2–G4); the daily limit and the claim bound what a forged one could do.
 */
async function ownClients(db: Db, me: Person): Promise<Map<string, string>> {
  const orders = list(await db.collection("orders").where("soldBy", "==", me.uid).select("clientPhone", "clientPhoneId", "clientName", "businessName", "status", "deleted").get());
  const book = new Map<string, string>(testPhones(me).map((phone) => [phone, TEST_NAME]));
  for (const o of orders) {
    if (o.deleted || o.status === "deleted" || o.status === "cancelled") continue;
    const phone = waPhone(o.clientPhoneId || o.clientPhone);
    if (phone && !book.get(phone)) book.set(phone, String(o.businessName || o.clientName || ""));
  }
  return book;
}

/**
 * Her enquiries that did not buy (owner, 2026-12-26), looked up for the picked numbers only: her whole list can be thousands of reads. A lead another member
 * took over is frozen, and a number whose lock names somebody else is theirs: evari clients vallake.
 */
async function ownLeads(db: Db, me: Person, phones: string[]): Promise<Map<string, string>> {
  const book = new Map<string, string>();
  const groups: string[][] = [];
  for (let i = 0; i < phones.length; i += 10) groups.push(phones.slice(i, i + 10));
  const found = (await Promise.all(groups.map((g) => db.collection("leads").where("assignedTo", "==", me.uid)
    .where("phone", "in", g.flatMap((p) => ["+" + p, p, p.slice(-10)])).get()))).flatMap(list).filter((l) => !l.frozen);
  if (!found.length) return book;
  const numbers = [...new Set(found.map((l) => waPhone(l.phone)).filter((p): p is string => !!p))];
  const locks = await db.getAll(...numbers.map((p) => db.collection("numberLocks").doc(p)));
  const theirs = new Set(numbers.filter((_, i) => { const owner = locks[i].data()?.ownerId; return owner && owner !== me.uid; }));
  for (const l of found) {
    const phone = waPhone(l.phone);
    if (phone && !theirs.has(phone) && !book.get(phone)) book.set(phone, waLeadName(l as { realName?: string; displayName?: string }));
  }
  return book;
}

/** Everybody she may write to among these numbers: her clients first, then her leads. */
async function reachable(db: Db, me: Person, phones: string[]): Promise<Map<string, string>> {
  const clients = await ownClients(db, me);
  const rest = [...new Set(phones.filter((p) => !clients.has(p)))];
  if (rest.length) (await ownLeads(db, me, rest)).forEach((name, phone) => clients.set(phone, name));
  return clients;
}

/** The client asked for no more offers, or changed their mind. */
async function markStop(db: Db, me: Person, body: any) {
  const phone = waPhone(String(body.phone ?? ""));
  if (!phone || typeof body.on !== "boolean") throw new Refusal(400, "Wrong number");
  if (!(await reachable(db, me, [phone])).has(phone)) throw new Refusal(403, "Not your client");
  const theirs = await db.runTransaction(async (tx) => {
    const now = (await tx.get(stopRef(db, phone))).data();
    // A number may be with two members over time: only the one who holds the stop takes it back, and a second stop does not change hands.
    if (now?.on && (body.on || now.byUid !== me.uid)) return now.byUid !== me.uid;
    tx.set(stopRef(db, phone), { on: body.on, byUid: me.uid, byName: me.name, atMs: Date.now() });
    return false;
  });
  if (theirs && !body.on) throw new Refusal(403, "Another member set this. Only they can allow offers again.");
  return { ok: true };
}

interface Ready { template: WaTemplate; own: Kit; media: string; today: number }
type Sent = { phone: string; status: WaStatus | "skipped"; error: string | null };

/** Everything that must be right before a message goes out, or the reason why not. */
async function ready(db: Db, me: Person, name: unknown): Promise<Ready> {
  if (!isLive()) throw new Refusal(423, "Sending is locked. Nothing was sent.");
  const [acc, today] = await Promise.all([readAccount(), sentToday(db)]);
  const own = await kit(db, me.uid, acc.templates);
  const template = templatesFor(acc.templates, own.names).find((t) => t.name === name && !t.sample);
  if (!template || !isOurTemplate(template.name)) throw new Refusal(400, "This message is not ready to be sent.");
  if (!waChatLink(own.whatsapp)) throw new Refusal(400, "Your WhatsApp number is not set. Add it in My Profile.");
  const media = waMediaFor(template.name, own.mediaUrl);
  if ((template.header === "VIDEO" || template.header === "IMAGE") && !media) throw new Refusal(400, "The video for this message is not set. Ask your sales admin.");
  const stop = waStopReason({ quality: acc.quality, sentToday: today, dailyCap: dailyCap() });
  if (stop) throw new Refusal(409, stop);
  return { template, own, media, today };
}

/** One ready message to one client. `job` names the offer it belongs to, so a run that takes over knows what the one before it did. */
async function sendOne(db: Db, me: Person, { template, own, media }: Ready, r: WaRecipient, job = ""): Promise<Sent> {
  const ref = db.collection("wa_messages").doc(waMessageId(template.name, r.phone));
  const older = waSameMessage(template.name).slice(1).map((n) => db.collection("wa_messages").doc(waMessageId(n, r.phone)));
  const values = waValues(r.name, me.name, own.whatsapp);
  const now = Date.now();
  const day = dayRef(db);
  // Claimed before it is sent: a second press, or a colleague with the same client, finds it taken. Only a clear refusal
  // by WhatsApp may be tried again; when the answer never came it may have gone out, so it stays taken.
  const taken = await db.runTransaction(async (tx): Promise<Sent | null> => {
    const [before, count, asked] = [await tx.get(ref), Number((await tx.get(day)).data()?.count ?? 0), (await tx.get(stopRef(db, r.phone))).data()];
    const got = [before, ...(await Promise.all(older.map((o) => tx.get(o))))].some((d) => d.exists && d.data()?.status !== "failed");
    const was = before.data();
    if (job && was?.job === job) return { phone: r.phone, status: was.status, error: was.error ?? (was.status === "queued" ? "No answer from WhatsApp yet" : null) };
    const no = (error: string): Sent => ({ phone: r.phone, status: "skipped", error });
    if (asked?.on) return no("Asked for no more offers");
    // The owner's own test phone may get the same message again, to see a changed message as a client will (owner, 2026-12-29).
    if (got && !testPhones(me).includes(r.phone)) return no("Already sent"); // the older message it replaces counts too
    if (count >= dailyCap()) return no("Daily limit reached");
    tx.set(day, { count: count + 1 });
    tx.set(ref, {
      ownerUid: me.uid, ownerName: me.name, ownerTemplate: `${me.uid}__${template.name}`, template: template.name, phone: r.phone, name: r.name,
      text: fillWaBody(template.body, values), status: "queued", wamid: null, error: null, atMs: now, day: istDayOf(now), ...(job ? { job } : {}),
    });
    return null;
  });
  if (taken) return taken;
  try {
    const answer = await graph(`${env("WHATSAPP_PHONE_NUMBER_ID")}/messages`, waTemplatePayload(template, r.phone, values, media, waPhone(own.whatsapp)));
    await ref.update({ status: "sent", wamid: String(answer.messages?.[0]?.id ?? "") || null });
    return { phone: r.phone, status: "sent", error: null };
  } catch (e) {
    if (!(e instanceof Refusal)) return { phone: r.phone, status: "queued", error: "No answer from WhatsApp yet" };
    await ref.update({ status: "failed", error: e.message });
    return { phone: r.phone, status: "failed", error: e.message };
  }
}

/** A few at once, answered in the same call: one chat, and pages opened before offers went out by themselves (`startJob`). */
async function send(db: Db, me: Person, body: any) {
  const picked: WaRecipient[] = (Array.isArray(body.clients) ? body.clients : []).slice(0, MAX_PER_CALL + 1)
    .map((c: any) => ({ phone: String(c?.phone ?? ""), name: "" }));
  if (!picked.length) throw new Refusal(400, "Pick at least one client.");
  if (picked.length > MAX_PER_CALL) throw new Refusal(400, `Send at most ${MAX_PER_CALL} at a time.`);

  const plan = planWaSend(picked, new Set());
  const go = await ready(db, me, body.template);
  const clients = await reachable(db, me, plan.send.map((r) => r.phone));
  const strangers = plan.send.filter((r) => !clients.has(r.phone));
  const hers = plan.send.filter((r) => clients.has(r.phone)).map((r) => ({ ...r, name: clients.get(r.phone) || "" }));
  const queue = hers.slice(0, dailyCap() - go.today);
  const results: Sent[] = [
    ...plan.skipped.map((s) => ({ phone: s.phone, status: "skipped" as const, error: s.reason === "bad_number" ? "Wrong number" : "Picked twice" })),
    ...strangers.map((s) => ({ phone: s.phone, status: "skipped" as const, error: "Not your client" })),
    ...hers.slice(queue.length).map((s) => ({ phone: s.phone, status: "skipped" as const, error: "Daily limit reached" })),
  ];
  for (let i = 0; i < queue.length; i += AT_ONCE) results.push(...await Promise.all(queue.slice(i, i + AT_ONCE).map((r) => sendOne(db, me, go, r))));
  return { results };
}

// ── An offer to many ────────────────────────────────────────────────────────────────────────────────────────────
//
// The page used to send group by group, so it stopped when the phone was locked or the app was closed (owner, 2026-12-29). Now the page hands over
// the list and only looks at the count. One record per member (`wa_jobs/{uid}`): her next offer starts when this one is done. When a run is lost,
// the next look at the count, or the next event from Meta (every message brings some), starts another one where it stopped.

interface Job { id: string; me: Person; template: string; phones: string[]; next: number; sent: number; why: string; going: boolean; worker: string; beatMs: number; atMs: number }
const jobRef = (db: Db, uid: string) => db.collection("wa_jobs").doc(uid);
const jobOut = (j: Job | undefined) => (j ? { id: j.id, template: j.template, all: j.phones.length, done: j.next, sent: j.sent, why: j.why, going: j.going, atMs: j.atMs } : null);
const jobFree = (j: Job, now: number): boolean => j.going && (!j.worker || now - j.beatMs > LEASE_MS);
const workKey = (uid: string, id: string): string => createHmac("sha256", env("WHATSAPP_APP_SECRET")).update(`wa-job:${uid}:${id}`).digest("hex");
const inBackground = (run: Promise<unknown>): void => waitUntil(run.catch((e) => console.error("[whatsapp] offer run:", e instanceof Error ? e.message : e)));

async function startJob(db: Db, me: Person, body: any) {
  const wished = (Array.isArray(body.phones) ? body.phones : []).map((p: unknown) => ({ phone: String(p ?? ""), name: "" }));
  if (wished.length > Math.max(1, dailyCap())) throw new Refusal(400, `Send at most ${dailyCap()} at a time.`);
  const phones = planWaSend(wished, new Set()).send.map((r) => r.phone);
  if (!phones.length) throw new Refusal(400, "Pick at least one client.");
  const { template } = await ready(db, me, body.template);
  const now = Date.now();
  const job: Job = { id: randomUUID(), me, template: template.name, phones, next: 0, sent: 0, why: "", going: true, worker: "", beatMs: now, atMs: now };
  const busy = await db.runTransaction(async (tx) => {
    const old = (await tx.get(jobRef(db, me.uid))).data() as Job | undefined;
    if (old?.going && now - old.beatMs < JOB_LIFE_MS) return old;
    tx.set(jobRef(db, me.uid), job);
    return null;
  });
  if (busy) throw new Refusal(409, `Your last offer is still going out: ${busy.next} of ${busy.phones.length}. Start the next one after it.`);
  inBackground(work(db, me.uid, job.id));
  return { job: jobOut(job) };
}

/** How far her offer is. A run that got lost is started again here. */
async function lookAtJob(db: Db, uid: string) {
  const job = (await jobRef(db, uid).get()).data() as Job | undefined;
  if (job && jobFree(job, Date.now())) inBackground(work(db, uid, job.id));
  return jobOut(job);
}

async function work(db: Db, uid: string, id: string): Promise<void> {
  const ref = jobRef(db, uid);
  const worker = randomUUID();
  const began = Date.now();
  const job = await db.runTransaction(async (tx) => {
    const j = (await tx.get(ref)).data() as Job | undefined;
    if (!j || j.id !== id || !jobFree(j, began)) return null; // another run has it, or it is done
    if (began - j.beatMs > JOB_LIFE_MS) { tx.update(ref, { going: false, why: "Sending stopped on the way. Send again to the others." }); return null; }
    tx.update(ref, { worker, beatMs: began });
    return j;
  });
  if (!job) return;
  let { next, sent, why } = job;
  try {
    const user = (await db.collection("users").doc(uid).get()).data();
    if (!user || user.isActive === false || user.role !== "sales_member") throw new Refusal(403, "Not allowed");
    const go = await ready(db, job.me, job.template);
    const clients = await reachable(db, job.me, job.phones.slice(next));
    while (next < job.phones.length && Date.now() - began < RUN_MS) {
      const results = await Promise.all(job.phones.slice(next, next + AT_ONCE).map((phone) => (clients.has(phone)
        ? sendOne(db, job.me, go, { phone, name: clients.get(phone) || "" }, id)
        : Promise.resolve<Sent>({ phone, status: "skipped", error: "Not your client" }))));
      sent += results.filter((r) => r.status !== "skipped" && r.status !== "failed" && r.status !== "queued").length;
      why ||= results.find((r) => r.error)?.error ?? "";
      if (results.some((r) => r.error === "Daily limit reached")) throw new Refusal(409, "Daily limit reached");
      next += results.length;
      await ref.update({ next, sent, why, beatMs: Date.now() });
    }
  } catch (e) {
    if (!(e instanceof Refusal)) throw e; // kept as it is: the next run goes on from here
    await ref.update({ sent, why: e.message, going: false, worker: "" });
    return;
  }
  const going = next < job.phones.length;
  await ref.update({ going, worker: "" });
  if (going) await fetch(`${APP_URL}/api/whatsapp`, { method: "POST", signal: AbortSignal.timeout(10_000), headers: { "Content-Type": "application/json", "x-wa-job": workKey(uid, id) }, body: JSON.stringify({ uid, id }) });
}

/** Offers whose run was lost while nobody looks at the page. Meta reports on every message, so this comes by often; it reads at most every 20 seconds. */
let lookedAt = 0;
async function pickUpJobs(db: Db): Promise<void> {
  if (Date.now() - lookedAt < 20_000) return;
  lookedAt = Date.now();
  for (const d of (await db.collection("wa_jobs").where("going", "==", true).get()).docs) await lookAtJob(db, d.id);
}

/** Her own words, to a client who wrote to her in the last 24 hours. `key` is made once per message by the page, so a second press is the same message. */
async function typed(db: Db, me: Person, body: any) {
  const phone = waPhone(String(body.phone ?? ""));
  const text = String(body.text ?? "").trim();
  const key = String(body.key ?? "");
  if (!phone || !text || !/^[\w-]{8,40}$/.test(key)) throw new Refusal(400, "Nothing to send.");
  if (text.length > WA_TEXT_MAX) throw new Refusal(400, `Write at most ${WA_TEXT_MAX} letters.`);
  if (!isLive()) throw new Refusal(423, "Sending is locked. Nothing was sent.");
  const [acc, clients, replies] = await Promise.all([readAccount(), reachable(db, me, [phone]), db.collection("wa_replies").where("ownerUid", "==", me.uid).get()]);
  if (!clients.has(phone)) throw new Refusal(403, "Not your client");
  const answers = list(replies).filter((r) => r.phone === phone);
  const last = answers.sort((a, b) => b.atMs - a.atMs)[0];
  const now = Date.now();
  if (!last || !waMayType(Number(last.atMs), now)) throw new Refusal(409, "This client has not written in the last 24 hours. Send a ready message first.");
  const stop = waStopReason({ quality: acc.quality, sentToday: 0, dailyCap: 1 }); // the quality alone; her own limit is counted below
  if (stop) throw new Refusal(409, stop);

  const ref = db.collection("wa_messages").doc(`text__${me.uid}__${key}`);
  const day = db.collection("wa_days").doc(`${istDayOf(now)}__${me.uid}`);
  // Claimed and counted together, as an offer is.
  const refused = await db.runTransaction(async (tx) => {
    const [before, count] = [await tx.get(ref), Number((await tx.get(day)).data()?.count ?? 0)];
    if (before.exists) return "Already sent";
    if (count >= TEXTS_A_DAY) return `Today's limit of ${TEXTS_A_DAY} messages is reached. Continue tomorrow.`;
    tx.set(day, { count: count + 1 });
    tx.set(ref, { ownerUid: me.uid, ownerName: me.name, ownerTemplate: `${me.uid}__`, template: "", phone, name: clients.get(phone) || last.name, text, status: "queued", wamid: null, error: null, atMs: now, day: istDayOf(now) });
    return null;
  });
  if (refused === "Already sent") return { status: "skipped", error: refused };
  if (refused) throw new Refusal(409, refused);
  try {
    const answer = await graph(`${env("WHATSAPP_PHONE_NUMBER_ID")}/messages`, { messaging_product: "whatsapp", to: phone, type: "text", text: { body: text } });
    await ref.update({ status: "sent", wamid: String(answer.messages?.[0]?.id ?? "") || null });
    return { status: "sent", error: null };
  } catch (e) {
    if (!(e instanceof Refusal)) return { status: "queued", error: "No answer from WhatsApp yet" };
    await ref.update({ status: "failed", error: e.message });
    return { status: "failed", error: e.message };
  }
}

async function teamSettings(db: Db, me: Person) {
  const [acc, members] = await Promise.all([seeAccount(), db.collection("users").where("createdBy", "==", me.uid).where("role", "==", "sales_member").get()]);
  const people = list(members).filter((m) => m.isActive !== false);
  const own = people.length ? await db.getAll(...people.map((p) => db.collection("wa_members").doc(p.id))) : [];
  return {
    live: isLive(), connected: acc.connected, quality: acc.quality, sentToday: await sentToday(db), dailyCap: dailyCap(),
    templates: acc.templates, // whole, so the sales admin sees each message as the client will
    members: people.map((p, i) => {
      const { names, ...k } = kitOf(own[i].data(), p, acc.templates);
      return { uid: p.id, name: String(p.name ?? ""), ...k, templates: names };
    }).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

async function saveMember(db: Db, me: Person, body: any) {
  const uid = String(body.memberUid ?? "");
  const member = uid && !uid.includes("/") ? await db.collection("users").doc(uid).get() : null;
  if (!member?.exists || member.data()?.createdBy !== me.uid || member.data()?.role !== "sales_member") throw new Refusal(404, "This member is not in your team.");
  const typed = String(body.whatsapp ?? "").trim();
  const whatsapp = typed ? waPhone(typed) : "";
  if (whatsapp === null) throw new Refusal(400, "This WhatsApp number is not right.");
  const mediaUrl = String(body.mediaUrl ?? "").trim();
  if (mediaUrl && !/^https:\/\/\S+$/.test(mediaUrl)) throw new Refusal(400, "The video link must start with https://");
  const templates = (Array.isArray(body.templates) ? body.templates : []).map(String).filter(isOurTemplate).slice(0, 20);
  await db.collection("wa_members").doc(uid).set({ whatsapp, mediaUrl, templates, byUid: me.uid, atMs: Date.now() });
  return { ok: true };
}

// ── Events from Meta ────────────────────────────────────────────────────────────────────────────────────────────

function signedByMeta(raw: Buffer, header: unknown): boolean {
  const secret = env("WHATSAPP_APP_SECRET");
  if (!secret || typeof header !== "string") return false;
  const want = Buffer.from(`sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`);
  const got = Buffer.from(header);
  return want.length === got.length && timingSafeEqual(want, got);
}

/**
 * The client's own "stop". Kept before anything else is done with the answer, so that a failure further on, or Meta telling us twice, cannot lose it; an old
 * event told again does not undo a later "allow again". It counts however long ago our message was; only an answer that quotes another product's message is not for us.
 */
async function takeStop(db: Db, e: { from: string; replyTo?: string | null; atMs: number }, sent: object[], owner: string | null): Promise<void> {
  const last = [...(sent as { ownerUid?: unknown; atMs?: unknown }[])].sort((a, b) => Number(b.atMs) - Number(a.atMs))[0];
  if (!last || (e.replyTo && !owner)) return;
  await db.runTransaction(async (tx) => {
    const now = (await tx.get(stopRef(db, e.from))).data();
    const at = e.atMs || Date.now();
    // The client's own word replaces a member's stop, so that the member cannot lift it unknowingly.
    if (now && (now.on ? now.byClient === true : Number(now.atMs) >= at)) return;
    tx.set(stopRef(db, e.from), { on: true, byUid: owner ?? String(last.ownerUid), byName: "Client", byClient: true, atMs: at });
  });
}

async function takeEvents(db: Db, body: unknown): Promise<void> {
  for (const e of readWaWebhook(body, env("WHATSAPP_PHONE_NUMBER_ID"))) {
    if (e.kind === "status") {
      const found = (await db.collection("wa_messages").where("wamid", "==", e.wamid).limit(1).get()).docs[0];
      if (!found) continue; // another product's message
      await db.runTransaction(async (tx) => {
        const now = (await tx.get(found.ref)).data()?.status as WaStatus;
        const next = laterStatus(now, e.status);
        if (next !== now) tx.update(found.ref, { status: next, error: next === "failed" ? e.error : null });
      });
      continue;
    }
    const sent = list(await db.collection("wa_messages").where("phone", "==", e.from).get());
    const owner = ownerOfReply(e, sent.filter((s) => s.wamid).map((s) => ({ wamid: s.wamid, phone: s.phone, ownerUid: s.ownerUid, sentMs: s.atMs })));
    if (isWaStop(e.text)) await takeStop(db, e, sent, owner);
    if (!owner) continue; // not an answer to us: never stored
    const name = String(sent.find((s) => s.ownerUid === owner)?.name ?? "") || `+${e.from}`;
    try {
      await db.collection("wa_replies").doc(e.wamid.replace(/[^\w-]/g, "_")).create({ ownerUid: owner, phone: e.from, name, text: e.text.slice(0, 1000), atMs: e.atMs || Date.now() });
    } catch (err) {
      if ((err as { code?: unknown }).code === 6) continue; // Meta told us twice
      throw err;
    }
    await db.collection("notifications").add({
      userId: owner, type: "wa_reply", title: `${name} replied on WhatsApp`, message: e.text.slice(0, 140), link: "/sales/whatsapp", read: false,
      createdAt: admin.firestore.FieldValue.serverTimestamp(), meta: { source: "whatsapp" },
    });
    if (!isWaInterest(e.text)) continue;
    const [own, user] = await Promise.all([db.collection("wa_members").doc(owner).get(), db.collection("users").doc(owner).get()]);
    const link = waChatLink(kitOf(own.data(), user.data(), []).whatsapp);
    if (link) await graph(`${env("WHATSAPP_PHONE_NUMBER_ID")}/messages`, waChatInvite(e.from, String(user.data()?.name ?? ""), link)).catch((err) => console.warn("[whatsapp] chat invite failed:", err instanceof Error ? err.message : err));
  }
}

// ── The door ────────────────────────────────────────────────────────────────────────────────────────────────────

async function rawBody(req: VercelRequest): Promise<Buffer> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req) {
    const b = Buffer.from(part);
    size += b.length;
    if (size > 1_000_000) throw new Refusal(413, "Too large");
    parts.push(b);
  }
  return Buffer.concat(parts);
}

async function staff(db: Db, req: VercelRequest): Promise<Person> {
  const token = /^Bearer\s+(.+)$/i.exec(String(req.headers.authorization ?? ""))?.[1];
  let uid = "", email = "";
  try {
    if (token) ({ uid, email = "" } = await admin.auth().verifyIdToken(token));
  } catch { /* refused below */ }
  if (!uid) throw new Refusal(401, "Sign in required");
  const user = (await db.collection("users").doc(uid).get()).data();
  if (!user || user.isActive === false) throw new Refusal(403, "Not allowed");
  return { uid, name: String(user.name ?? ""), role: String(user.role ?? ""), email: email.toLowerCase() };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const origin = String(req.headers.origin ?? "");
  if (["https://localhost", "https://dreamteamos.vercel.app"].includes(origin)) res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return res.status(204).end();

  if (req.method === "GET") {
    const want = env("WHATSAPP_VERIFY_TOKEN");
    if (want && req.query["hub.mode"] === "subscribe" && req.query["hub.verify_token"] === want) {
      res.setHeader("Content-Type", "text/plain");
      return res.status(200).send(String(req.query["hub.challenge"] ?? "").replace(/[^\w-]/g, ""));
    }
    return res.status(403).end();
  }
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  try {
    const raw = await rawBody(req);
    let body: any = {};
    try { body = JSON.parse(raw.toString("utf8") || "{}"); } catch { throw new Refusal(400, "Not readable"); }

    if (req.headers["x-hub-signature-256"]) {
      if (!signedByMeta(raw, req.headers["x-hub-signature-256"])) return res.status(401).end();
      if (isLive()) {
        await takeEvents(database(), body);
        inBackground(pickUpJobs(database()));
      }
      return res.status(200).end();
    }

    // The next run of an offer, called by the run before it.
    if (req.headers["x-wa-job"]) {
      const [uid, id] = [String(body.uid ?? ""), String(body.id ?? "")];
      const [want, got] = [Buffer.from(workKey(uid, id)), Buffer.from(String(req.headers["x-wa-job"]))];
      if (!env("WHATSAPP_APP_SECRET") || !uid || uid.includes("/") || want.length !== got.length || !timingSafeEqual(want, got)) return res.status(401).end();
      inBackground(work(database(), uid, id));
      return res.status(202).end();
    }

    const db = database();
    const me = await staff(db, req);
    if (me.role === "sales_member") {
      if (body.action === "overview") return res.status(200).json(await overview(db, me));
      if (body.action === "today") return res.status(200).json(await dayCount(db));
      if (body.action === "seen") return res.status(200).json(await markSeen(db, me, body));
      if (body.action === "copied") return res.status(200).json(await keepCopy(db, me, body));
      if (body.action === "stop") return res.status(200).json(await markStop(db, me, body));
      if (body.action === "text") return res.status(200).json(await typed(db, me, body));
      if (body.action === "job") return res.status(200).json({ job: await lookAtJob(db, me.uid) });
      if (body.action === "start") return res.status(200).json(await startJob(db, me, body));
      if (body.action === "send") return res.status(200).json(await send(db, me, body));
    }
    if (me.role === "sales_admin") {
      if (body.action === "team") return res.status(200).json(await teamSettings(db, me));
      if (body.action === "save-member") return res.status(200).json(await saveMember(db, me, body));
    }
    return res.status(403).json({ error: "Not allowed" });
  } catch (e) {
    if (e instanceof Refusal) return res.status(e.status).json({ error: e.message });
    console.error("[whatsapp]", e instanceof Error ? e.message : e);
    return res.status(500).json({ error: "Something went wrong. Please try again." });
  }
}
