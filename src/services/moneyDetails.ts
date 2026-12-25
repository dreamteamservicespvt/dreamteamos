import { collection, doc, getDoc, onSnapshot, query, serverTimestamp, where, writeBatch } from "firebase/firestore";
import { auth, db } from "@/services/firebase";
import { sendOrKeep } from "@/services/moneyBook";
import { COMPANY, MAX_PHOTOS, toDetail, type Detail, type DetailDraft } from "@/utils/moneyDetails";
import { seal, sealBytes, toKey, unseal, unsealBytes, type Sealed } from "@/utils/moneySeal";

/**
 * "My details" on the device: the keys (how they come here is told in `utils/moneySeal`), and `money_details` / `money_detail_photos`, which hold
 * nothing anybody can read without them.
 */

// ── The keys ──────────────────────────────────────────────────────────────────────

const API = "/api/money", BASE = "dts-money-keys", STORE = "keys";
const inMemory = new Map<string, Promise<CryptoKey>>();

/** The browser's own store keeps the key itself, not its bytes. Refused (private mode): the key is asked for at each opening. */
const withStore = <T,>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> => new Promise((done) => {
  const timer = setTimeout(() => done(undefined), 4000), end = (v: T | undefined) => { clearTimeout(timer); done(v); };
  try {
    const open = indexedDB.open(BASE, 1);
    open.onupgradeneeded = () => { open.result.createObjectStore(STORE); };
    open.onerror = open.onblocked = () => end(undefined);
    open.onsuccess = () => {
      const base = open.result;
      try {
        const tx = base.transaction(STORE, mode), req = run(tx.objectStore(STORE));
        tx.oncomplete = () => { base.close(); end(req.result); };
        tx.onerror = tx.onabort = () => { base.close(); end(undefined); };
      } catch { base.close(); end(undefined); }
    };
  } catch { end(undefined); }
});

/** Signed in as somebody else since, or no key: "not opened" has its own words on the screen. */
export class NoKey extends Error {}

async function fetchKey(owner: string): Promise<CryptoKey> {
  const user = auth.currentUser;
  if (!user) throw new NoKey();
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 15_000);
  try {
    const res = await fetch(API, { method: "POST", signal: stop.signal, headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` }, body: JSON.stringify({ action: "key", of: owner === COMPANY ? "company" : "me" }) });
    const { key } = (await res.json()) as { key?: string };
    if (!res.ok || !key) throw new NoKey();
    return await toKey(key);
  } catch { throw new NoKey(); } finally { clearTimeout(timer); }
}

/** Kept under the person too: the next one who signs in here does not find it. */
function keyFor(owner: string, uid: string): Promise<CryptoKey> {
  const name = `${uid}/${owner}`;
  let key = inMemory.get(name);
  if (!key) {
    key = (async () => {
      const kept = await withStore("readonly", (s) => s.get(name) as IDBRequest<CryptoKey | undefined>);
      if (kept) return kept;
      const fresh = await fetchKey(owner);
      if (auth.currentUser?.uid === uid) await withStore("readwrite", (s) => s.put(fresh, name)); // signed out meanwhile: it does not stay here
      return fresh;
    })();
    inMemory.set(name, key);
    key.catch(() => inMemory.delete(name)); // the next try asks again
  }
  return key;
}

/** Signing out: this phone can open nothing any more. */
export async function forgetDetailKeys(): Promise<void> { inMemory.clear(); await withStore("readwrite", (s) => s.clear()); }

// ── The details ───────────────────────────────────────────────────────────────────

const DETAILS = "money_details", PHOTOS = "money_detail_photos";

export type DetailsState = { all: Detail[]; /** Both lists have come. */ ready: boolean; /** Why some are not here. */ trouble: "key" | "refused" | null };

/** The company's and the person's own, opened on the device, as they change. */
export function listenDetails(uid: string, onChange: (s: DetailsState) => void): () => void {
  const parts = new Map<string, Detail[]>(), troubles = new Map<string, DetailsState["trouble"]>(), turn = new Map<string, number>();
  let gone = false;
  const tell = () => { if (!gone) onChange({ all: [...parts.values()].flat(), ready: parts.size === 2, trouble: [...troubles.values()].find(Boolean) ?? null }); };
  const stops = [COMPANY, uid].map((owner) => onSnapshot(query(collection(db, DETAILS), where("owner", "==", owner)), (snap) => {
    const mine = (turn.get(owner) ?? 0) + 1;
    turn.set(owner, mine);
    void (async () => {
      let list: Detail[] = [], trouble: DetailsState["trouble"] = null;
      if (!snap.empty) {
        try {
          const key = await keyFor(owner, uid);
          const opened = await Promise.all(snap.docs.map(async (d) => toDetail(d.id, owner, await unseal(key, owner, d.id, d.data() as Sealed))));
          list = opened.filter((d): d is Detail => !!d);
          if (list.length < opened.length) trouble = "key";
        } catch { trouble = "key"; }
      }
      if (turn.get(owner) !== mine) return; // a later one was quicker
      parts.set(owner, list); troubles.set(owner, trouble);
      tell();
    })();
  }, () => { parts.set(owner, parts.get(owner) ?? []); troubles.set(owner, "refused"); tell(); }));
  return () => { gone = true; stops.forEach((stop) => stop()); };
}

/**
 * Keeps one, new or changed, with its photos in one step: all or nothing. `photos`: the ids that stay, and the new pictures. Moved between "Company" and
 * "Only me" it is written anew under its new owner, since its owner can never change (the rules say so), and sealed with that key.
 */
export async function saveDetail(draft: DetailDraft, owner: string, uid: string, photos: { keep: string[]; add: Uint8Array[] }, had: Detail | undefined, onRefused: () => void): Promise<string> {
  const key = await keyFor(owner, uid), moves = !!had && had.owner !== owner;
  const id = had && !moves ? had.id : doc(collection(db, DETAILS)).id;
  const batch = writeBatch(db), ids: string[] = [];
  const stamp = { owner, by: uid, at: serverTimestamp() };
  const putPhoto = async (bytes: Uint8Array) => {
    const ref = doc(collection(db, PHOTOS));
    ids.push(ref.id);
    batch.set(ref, { ...await sealBytes(key, owner, ref.id, bytes), of: id, ...stamp });
  };
  if (moves) for (const p of photos.keep) await putPhoto(await photoBytes(p, had.owner, uid)); else ids.push(...photos.keep);
  for (const bytes of photos.add.slice(0, MAX_PHOTOS - ids.length)) await putPhoto(bytes);
  for (const p of had?.photos ?? []) if (moves || !photos.keep.includes(p)) batch.delete(doc(db, PHOTOS, p));
  if (moves) batch.delete(doc(db, DETAILS, had.id));
  batch.set(doc(db, DETAILS, id), { ...await seal(key, owner, id, { ...draft, photos: ids }), ...stamp });
  await sendOrKeep(batch.commit(), onRefused);
  return id;
}

export async function removeDetail(d: Detail, onRefused: () => void): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, DETAILS, d.id));
  d.photos.forEach((p) => batch.delete(doc(db, PHOTOS, p)));
  await sendOrKeep(batch.commit(), onRefused);
}

const opened = new Map<string, Uint8Array>();
async function photoBytes(id: string, owner: string, uid: string): Promise<Uint8Array> {
  const had = opened.get(id);
  if (had) return had;
  const snap = await getDoc(doc(db, PHOTOS, id));
  const bytes = snap.exists() ? await unsealBytes(await keyFor(owner, uid), owner, id, snap.data() as Sealed) : null;
  if (!bytes) throw new Error("The photo did not open");
  if (opened.size > 12) opened.clear();
  opened.set(id, bytes);
  return bytes;
}
export const openPhoto = async (id: string, owner: string, uid: string): Promise<Blob> => new Blob([await photoBytes(id, owner, uid) as BlobPart], { type: "image/jpeg" });
/** The app locked: no picture stays open in the memory. */
export const closePhotos = (): void => opened.clear();
