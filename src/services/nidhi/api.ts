import { auth } from "@/services/firebase";
import { isNative } from "@/utils/platform";
import type { NidhiBrief } from "@/utils/nidhi";
import type { Said, TalkKey, Turn } from "@/utils/nidhiBrain";

/** The way to Nidhi's server (`api/money-ai`): a one-time key for a spoken talk, and the answer to what is typed, photographed or recorded. */

/** The Android shell of DTS-OS has no `/api` of its own. */
const API = `${isNative() ? "https://dreamteamos.vercel.app" : ""}/api/money-ai`;

/** `busy`: all the free keys are used up or Google is overloaded, a minute later it may work. `refused`: this login may not. */
export type NidhiTrouble = "offline" | "busy" | "refused" | "error";
export class NidhiOut extends Error {
  constructor(readonly why: NidhiTrouble) { super(why); this.name = "NidhiOut"; }
}

async function call<T>(body: Record<string, unknown>, within: number, stop?: AbortSignal): Promise<T> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) throw new NidhiOut("offline");
  const user = auth.currentUser;
  if (!user) throw new NidhiOut("refused");
  const ctl = new AbortController(), off = () => ctl.abort();
  const timer = setTimeout(off, within);
  stop?.addEventListener("abort", off);
  try {
    const token = await user.getIdToken();
    const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body), signal: ctl.signal });
    if (res.ok) return (await res.json()) as T;
    throw new NidhiOut(res.status === 503 || res.status === 429 || res.status === 504 ? "busy" : res.status === 401 || res.status === 403 ? "refused" : "error");
  } catch (e) {
    if (e instanceof NidhiOut) throw e;
    // Out of time is Google's slowness; a line that broke is ours.
    throw new NidhiOut(ctl.signal.aborted ? "busy" : "offline");
  } finally {
    clearTimeout(timer);
    stop?.removeEventListener("abort", off);
  }
}

export const askTalkKey = (brief: NidhiBrief, voice: string, skip: readonly string[] = []): Promise<TalkKey> => call<TalkKey>({ action: "talk", brief, voice, skip }, 25_000);
export const askAnswer = (brief: NidhiBrief, turns: Turn[], from?: string, stop?: AbortSignal): Promise<Said> => call<Said>({ action: "answer", brief, turns, from }, 55_000, stop);
