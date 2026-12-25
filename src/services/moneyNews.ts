import { auth } from "@/services/firebase";
import { isNative } from "@/utils/platform";
import type { MoneyEvent } from "@/utils/moneyNews";

/**
 * ── Telling the others that money moved (2026-12-22) ──
 *
 * After an entry is saved, this device says so to `api/money`, which writes everybody's bell and rings the phones. The telling must never
 * hold up or undo the saving, and must not be lost either: an entry typed in a lift has no internet to be told over. So every event waits
 * in an outbox on the device until the server has taken it, and goes out when the connection is back or the page is opened again. It
 * carries its own id, so sent twice it is still told once.
 */

/** The Android shell of DTS-OS has no `/api` of its own. */
const API = `${isNative() ? "https://dreamteamos.vercel.app" : ""}/api/money`;
const OUTBOX = "dts.money.outbox";
const MOST = 50;
/** Older than this, nobody needs to hear it (the server says the same). */
const TOO_OLD = 14 * 86_400_000;
const ANSWER_WITHIN = 20_000;

/** With whose login it happened: on a shared computer nobody tells another person's news. */
interface Waiting { uid: string; event: MoneyEvent }

/** Where the browser keeps nothing (private mode), it waits until the page is closed. */
let memory: Waiting[] | null = null;

function waiting(): Waiting[] {
  if (memory) return memory;
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(OUTBOX) ?? "[]");
    return Array.isArray(kept) ? kept.filter((w): w is Waiting => !!w?.uid && !!w.event?.id && Date.now() - w.event.at < TOO_OLD) : [];
  } catch { return []; }
}
function keep(items: Waiting[]): void {
  if (memory) { memory = items; return; }
  try {
    if (items.length > 0) localStorage.setItem(OUTBOX, JSON.stringify(items));
    else localStorage.removeItem(OUTBOX);
  } catch { memory = items; }
}

const newId = (): string => {
  try { return crypto.randomUUID(); } catch { return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`; }
};

/** Its entry has not been answered yet, so this page does not send it. Known to this page only: after a new start it goes out. */
const held = new Set<string>();

/**
 * Say what is being saved this moment, before it is answered: somebody who saves and closes the app at once has still told the others. It waits
 * here until `sendMoneyNews` (it is saved, or kept to go up later) or `forgetMoneyNews` (refused). Gives back its id; empty = nobody is signed in.
 */
export function holdMoneyNews(event: Omit<MoneyEvent, "id" | "at"> & { /** The same on every device that sees it (`moneyLimits.levelEvent`). */ id?: string }): string {
  const uid = auth.currentUser?.uid;
  if (!uid) return "";
  const id = event.id ?? newId();
  held.add(id);
  keep([...waiting(), { uid, event: { ...event, id, at: Date.now() } }].slice(-MOST));
  return id;
}
export function sendMoneyNews(id: string): void {
  if (held.delete(id)) void flushMoneyNews();
}
export function forgetMoneyNews(id: string): void {
  held.delete(id);
  keep(waiting().filter((w) => w.event.id !== id));
}
/** Something that is done already. */
export function tellMoney(event: Parameters<typeof holdMoneyNews>[0]): string {
  const id = holdMoneyNews(event);
  sendMoneyNews(id);
  return id;
}

/** One at a time, in the order things happened. */
let queue: Promise<void> = Promise.resolve();
export const flushMoneyNews = (): Promise<void> => (queue = queue.then(send, send));

async function send(): Promise<void> {
  for (;;) {
    const uid = auth.currentUser?.uid;
    const next = uid ? waiting().find((w) => w.uid === uid && !held.has(w.event.id)) : undefined;
    if (!next) return;
    let status: number;
    try { status = (await ask({ action: "tell", event: next.event })).status; } catch { return; } // no connection: later
    // Not signed in, too many, or the server's own trouble: that can pass. Anything else would be answered the same for ever.
    if (status === 401 || status === 408 || status === 429 || status >= 500) return;
    forgetMoneyNews(next.event.id);
  }
}

async function ask(body: Record<string, unknown>): Promise<Response> {
  const token = await auth.currentUser!.getIdToken();
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), ANSWER_WITHIN);
  try {
    // `keepalive`: people save and put the phone away.
    return await fetch(API, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body), keepalive: true, signal: stop.signal });
  } finally { clearTimeout(timer); }
}

/** While the page is open: send what waits now, when the internet is back, and when somebody comes back to the page. */
export function startMoneyNews(): () => void {
  const go = () => { if (document.visibilityState !== "hidden") void flushMoneyNews(); };
  go();
  window.addEventListener("online", go);
  document.addEventListener("visibilitychange", go);
  return () => {
    window.removeEventListener("online", go);
    document.removeEventListener("visibilitychange", go);
  };
}

/** "Send a test": to this phone, or to every phone of this person. Throws when the server cannot be asked. */
export async function testMoneyNews(token?: string): Promise<{ phones: number; rang: number }> {
  const answer = await ask({ action: "test", ...(token ? { token } : {}) });
  if (!answer.ok) throw new Error(`api/money ${answer.status}`);
  const { phones = 0, rang = 0 } = await answer.json();
  return { phones, rang };
}
