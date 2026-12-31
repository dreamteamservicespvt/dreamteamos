/** The app's side of `api/whatsapp`. The browser reads no WhatsApp record by itself: the server gives a member only their own. */
import type { WaCopies, WaCopy } from "@/utils/waRange";
import { auth } from "@/services/firebase";
import { isNative } from "@/utils/platform";
import type { WaRecipient, WaStatus, WaTemplate } from "@/utils/waOffers";

export interface WaReply { id: string; phone: string; name: string; text: string; atMs: number }
/** An offer to many: the server sends it by itself, the app may be closed (owner, 2026-12-29). `done` counts everybody dealt with, `sent` those who got it. */
export interface WaJob { id: string; template: string; all: number; done: number; sent: number; why: string; going: boolean; atMs: number }
export interface WaOverview {
  live: boolean; connected: boolean; quality: string; sentToday: number; dailyCap: number; whatsapp: string; mediaUrl: string;
  templates: WaTemplate[]; sent: WaSent[]; replies: WaReply[];
  /** The owner's own phones, for this login only: they stand beside the clients. */
  tests?: { phone: string; name: string }[];
  /** Numbers that asked for no more offers. */
  stopped?: string[];
  /** Her last offer to many; absent from a server older than this page. */
  job?: WaJob | null;
  /** What she copied by serial number; absent from a server older than this page. */
  copies?: WaCopies;
  /** Client's number → when she last opened that chat. */
  seen: Record<string, number>;
}
export interface WaSent { phone: string; name: string; template: string; text: string; status: WaStatus; error: string | null; atMs: number }
export interface WaResult { phone: string; status: WaStatus | "skipped"; error: string | null }
export interface WaMember { uid: string; name: string; whatsapp: string; mediaUrl: string; templates: string[] }
export interface WaTeam {
  live: boolean; connected: boolean; quality: string; sentToday: number; dailyCap: number;
  templates: WaTemplate[]; members: WaMember[];
}

async function call<T>(action: string, body: object = {}): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error("Please sign in again.");
  let res: Response;
  try {
    res = await fetch(`${isNative() ? "https://dreamteamos.vercel.app" : ""}/api/whatsapp`, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ ...body, action }),
    });
  } catch {
    throw new Error("No connection. Please try again.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error(data?.error || "Something went wrong. Please try again.");
  return data as T;
}

export const loadWaOverview = () => call<WaOverview>("overview");
/** The whole team's messages of today, and how many may go. */
export const loadWaToday = () => call<{ sentToday: number; dailyCap: number }>("today");
export const markWaSeen = (phone: string) => call<{ ok: true }>("seen", { phone });
/** Keeps "copied 1 to 200" for every device of hers. */
export const keepWaCopy = (entry: Omit<WaCopy, "atMs">, phones: string[]) => call<{ ok: true }>("copied", { ...entry, phones });
export const markWaStop = (phone: string, on: boolean) => call<{ ok: true }>("stop", { phone, on });
/** Hands the whole list over; the server goes on without the page. */
export const startWaOffer = (template: string, phones: string[]) => call<{ job: WaJob }>("start", { template, phones }).then((r) => r.job);
export const loadWaJob = () => call<{ job: WaJob | null }>("job").then((r) => r.job);
export const sendWaOffer = (template: string, clients: WaRecipient[]) => call<{ results: WaResult[] }>("send", { template, clients }).then((r) => r.results);
/** The salesperson's own words to one client. `key` stays the same when the same message is pressed twice. */
export const sendWaText = (phone: string, text: string, key: string) => call<{ status: WaResult["status"]; error: string | null }>("text", { phone, text, key });
export const loadWaTeam = () => call<WaTeam>("team");
export const saveWaMember = (m: WaMember) => call<{ ok: true }>("save-member", { memberUid: m.uid, whatsapp: m.whatsapp, mediaUrl: m.mediaUrl, templates: m.templates });
