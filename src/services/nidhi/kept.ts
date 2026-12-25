import { auth } from "@/services/firebase";
import { attachToEntry, keyOf, type EntryRef } from "@/services/moneyBook";
import { uploadToCloudinary } from "@/services/cloudinary";
import type { VoiceNote } from "@/utils/moneyBook";

/**
 * ── The recording and the picture of an entry, kept with it (2026-12-23) ──
 *
 * An entry is saved at once; what it was made from is big and may have to wait for the internet. So it is put away on the phone first, uploaded
 * when that is possible, and then written on its entry (`voice` / `receiptUrl`). Closing the app in between loses nothing: it goes on the next
 * time the book is opened. Undone within that time, it is thrown away and never uploaded.
 */

export interface Spoken { seconds: number; text?: string; wave?: string }
interface Waiting { id: string; uid: string; what: "voice" | "picture"; data: ArrayBuffer; type: string; refs: EntryRef[]; spoken?: Spoken; at: number }

const TOO_OLD = 30 * 86_400_000;
const STORE = "waiting";

// ── A small box on the phone ──────────────────────────────────────────────────────────────────────────────────────

/** Only what the browser refused to keep (private mode, no room left): that waits until the page is closed. The rest is in the box, for every window. */
const memory = new Map<string, Waiting>();
/** An iPhone may leave a question to its store without any answer. */
const NO_ANSWER_MS = 5_000;
let base: Promise<IDBDatabase | null> | null = null;
const openBox = (): Promise<IDBDatabase | null> => new Promise((done) => {
  let late = false;
  const timer = setTimeout(() => { late = true; done(null); }, NO_ANSWER_MS), no = () => { clearTimeout(timer); done(null); };
  try {
    const open = indexedDB.open("dts-money-nidhi", 1);
    open.onupgradeneeded = () => { open.result.createObjectStore(STORE, { keyPath: "id" }); };
    open.onsuccess = () => {
      const db = open.result;
      if (late) { db.close(); return; }
      clearTimeout(timer);
      db.onclose = () => { base = null; };
      done(db);
    };
    open.onerror = open.onblocked = no;
  } catch { no(); }
});
/** Not opened: tried again the next time. */
async function box(): Promise<IDBDatabase | null> {
  const mine = (base ??= openBox()), db = await mine;
  if (!db && base === mine) base = null;
  return db;
}
/** Undefined: it could not be done. An iPhone cuts the line to its store while the app lies in the background, so a refusal is asked once more, of a new one. */
async function inBox<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>, again = true): Promise<T | undefined> {
  const db = await box();
  if (!db) return undefined;
  const got = await new Promise<{ is: T } | null>((done) => {
    const timer = setTimeout(() => done(null), NO_ANSWER_MS), end = (what: { is: T } | null) => { clearTimeout(timer); done(what); };
    try {
      const tx = db.transaction(STORE, mode), req = run(tx.objectStore(STORE));
      tx.oncomplete = () => end({ is: req.result });
      tx.onerror = tx.onabort = () => end(null);
    } catch { end(null); }
  });
  if (got || !again) return got?.is;
  base = null;
  try { db.close(); } catch { /* it is closed */ }
  return inBox(mode, run, false);
}
async function put(w: Waiting): Promise<void> { if (await inBox("readwrite", (s) => s.put(w)) === undefined) memory.set(w.id, w); else memory.delete(w.id); }
async function drop(id: string): Promise<void> { memory.delete(id); await inBox("readwrite", (s) => s.delete(id)); }
/** As it is now: another window of the app may have sent it, or something of it may have been undone. */
const one = async (id: string): Promise<Waiting | undefined> => memory.get(id) ?? (await inBox("readonly", (s) => s.get(id)) as Waiting | undefined);
async function all(): Promise<Waiting[]> {
  const stored = ((await inBox("readonly", (s) => s.getAll())) ?? []) as Waiting[];
  const seen = new Map(stored.map((w) => [w.id, w]));
  for (const w of memory.values()) if (!seen.has(w.id)) seen.set(w.id, w);
  return [...seen.values()].sort((a, b) => a.at - b.at);
}

// ── What this page can show before it is uploaded ─────────────────────────────────────────────────────────────────

const here = new Map<string, { voice?: VoiceNote; picture?: string }>();
/** The recording or picture of a line that is still on its way up. */
export const onItsWay = (key: string): { voice?: VoiceNote; picture?: string } | undefined => here.get(key);

const gone = new Set<string>();
let count = 0;
const newId = (): string => `${Date.now().toString(36)}-${(count++).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** Put it away for these entries, and send it up as soon as that works. */
export async function keepFor(refs: EntryRef[], file: { what: "voice"; data: Uint8Array; type: string; spoken: Spoken } | { what: "picture"; data: Uint8Array; type: string }): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid || refs.length === 0) return;
  const data = file.data.slice().buffer as ArrayBuffer;
  const spoken = file.what === "voice" ? file.spoken : undefined;
  try {
    const url = URL.createObjectURL(new Blob([data], { type: file.type }));
    for (const r of refs) here.set(keyOf(r), { ...here.get(keyOf(r)), ...(spoken ? { voice: { url, ...spoken } } : { picture: url }) });
  } catch { /* shown when it is up */ }
  const id = newId();
  await put({ id, uid, what: file.what, data, type: file.type, refs, ...(spoken ? { spoken } : {}), at: Date.now() });
  if (refs.every((r) => gone.has(keyOf(r)))) await drop(id); // undone in the same moment
  else void sendKept();
}

/** These entries are undone: nothing of them goes up any more. */
export async function letGo(refs: EntryRef[]): Promise<void> {
  const keys = new Set(refs.map(keyOf));
  for (const k of keys) { gone.add(k); here.delete(k); }
  for (const w of await all()) {
    const left = w.refs.filter((r) => !keys.has(keyOf(r)));
    if (left.length === w.refs.length) continue;
    if (left.length === 0) await drop(w.id); else await put({ ...w, refs: left });
  }
}

let queue: Promise<void> = Promise.resolve();
export const sendKept = (): Promise<void> => (queue = queue.then(send, send));

/** Its address, once it is up: a second entry it belongs to must not upload it again. */
const uploaded = new Map<string, string>();
const within = <T,>(job: Promise<T>, ms: number): Promise<T | "later"> => Promise.race([job, new Promise<"later">((done) => setTimeout(() => done("later"), ms))]);

/** Nothing has moved for so long: the way broke (a lift, wifi to mobile data) and no error will come. A line that is only slow has all the time it needs. */
const STUCK_MS = 45_000;
function goUp(file: File): Promise<string> {
  const stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const moves = () => { clearTimeout(timer); timer = setTimeout(() => stop.abort(), STUCK_MS); };
  moves();
  return uploadToCloudinary(file, moves, stop.signal).finally(() => clearTimeout(timer));
}

/** It did not work: again by itself, after a minute, then after longer and longer. (Also when the internet is back, and when somebody comes back to the page.) */
let wait = 60_000, next: ReturnType<typeof setTimeout> | undefined;
function later(): void {
  clearTimeout(next);
  next = setTimeout(() => void sendKept(), wait);
  wait = Math.min(wait * 2, 16 * 60_000);
}

async function send(): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid || (typeof navigator !== "undefined" && navigator.onLine === false)) return;
  let refused = false;
  for (const { id } of await all()) {
    const w = await one(id);
    if (!w) continue;
    if (Date.now() - w.at > TOO_OLD) { await drop(id); continue; }
    if (w.uid !== uid) continue;
    let url = uploaded.get(id);
    try {
      if (!url) {
        if (w.refs.every((r) => gone.has(keyOf(r)))) { await drop(id); continue; }
        const ending = w.what === "voice" ? "wav" : w.type === "image/png" ? "png" : w.type === "image/webp" ? "webp" : "jpg";
        url = await goUp(new File([w.data], `${w.what}-${id}.${ending}`, { type: w.type }));
        uploaded.set(id, url);
      }
    } catch (e) {
      // This one file is refused, and the others need not wait behind it. Anything else: no way up now, so later, all of it.
      if (/failed: 4(?!08|20|29)\d\d/.test(e instanceof Error ? e.message : "")) { refused = true; continue; }
      return later();
    }
    // Sent by another window while it went up from here: the entry has it, and may have been put right since.
    for (const ref of (await one(id))?.refs ?? []) {
      if (gone.has(keyOf(ref))) continue;
      // Without an answer Firestore keeps the change itself and sends it later. Refused, or the entry is not there any more: nobody waits for it.
      try { await within(attachToEntry(ref, w.what === "voice" ? { voice: { url, ...w.spoken!, seconds: w.spoken?.seconds ?? 0 } } : { receiptUrl: url }), 8_000); }
      catch (e) { if (/unavailable|deadline/.test((e as { code?: string })?.code ?? "")) return later(); }
    }
    await drop(id);
    wait = 60_000;
  }
  if (refused) later();
}

/** While the book is open: what waits goes up now, when the internet is back, and when somebody comes back to the page. */
export function startKept(): () => void {
  const go = () => { if (document.visibilityState !== "hidden") void sendKept(); };
  const timer = setTimeout(go, 4_000);
  window.addEventListener("online", go);
  document.addEventListener("visibilitychange", go);
  return () => { clearTimeout(timer); window.removeEventListener("online", go); document.removeEventListener("visibilitychange", go); };
}

/** Is something of this person still only on this phone? Asked before signing out. */
export const anyWaiting = async (uid: string): Promise<boolean> => (await all()).some((w) => w.uid === uid);

// ── Today's conversation, on this phone only: opened again, she goes on where it stopped ──
const talkAt = (uid: string): string => `dts.money.nidhi.talk.${uid}`;
/** Somebody who is signing out: what is still under way at that moment writes nothing down any more. (The app then loads itself anew.) */
const leaving = new Set<string>();
export const talkOf = (uid: string): string | null => { try { return localStorage.getItem(talkAt(uid)); } catch { return null; } };
export function keepTalk(uid: string, talk: string | null): void {
  if (leaving.has(uid)) return;
  try { if (talk) localStorage.setItem(talkAt(uid), talk); else localStorage.removeItem(talkAt(uid)); } catch { /* private mode: until the page is closed */ }
}

/** Signing out: the phone forgets what was said here, and what was recorded and never went up. */
export async function forgetNidhi(uid: string): Promise<void> {
  clearTimeout(next);
  keepTalk(uid, null);
  // The name this person gave her, and the numbers of their voice saying it (`components/money/nidhi/herName`).
  for (const key of ["dts.money.nidhi.name", "dts.money.nidhi.wake"]) try { localStorage.removeItem(key); } catch { /* nothing was kept */ }
  leaving.add(uid);
  for (const w of await all()) await drop(w.id);
  here.clear();
}
