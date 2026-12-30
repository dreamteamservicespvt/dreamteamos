/**
 * The WhatsApp page as WhatsApp itself shows it (owner, 2026-12-26): one chat per client, the newest at the top.
 *
 * A chat is made of what we sent, what the client answered and when the salesperson last looked. Clients who never got a
 * message are chats too, below the others, so the whole customer book is in one list. No React, no Firestore.
 */
import type { WaReply, WaSent } from "@/services/whatsappOffers";
import { phoneMatchesQuery } from "./phone";
import { waSameMessage } from "./waOffers";
import { waMayType, type WaStatus } from "./waOffers";

export interface WaBubbleData { id: string; out: boolean; text: string; atMs: number; template: string | null; status: WaStatus | null; error: string | null }
export interface WaChat { phone: string; name: string; messages: WaBubbleData[]; last: WaBubbleData | null; unread: number; replied: boolean;
  /** Asked, but did not buy: stands in the second list. */
  lead: boolean;
  /** Asked for no more offers. */
  stopped: boolean;
  /** The owner's own test phone: the same message may go to it again, to check a changed message (owner, 2026-12-29). */
  test: boolean;
  /** Message name -> when her number was copied for it on this device: she writes to them from her own WhatsApp (owner, 2026-12-30). */
  copied?: Record<string, number>;
}
export type WaFilter = "all" | "unread" | "replied";

export function buildWaChats(o: { tests?: string[]; clients: { phone: string; name: string }[]; leads?: { phone: string; name: string }[]; stopped?: string[]; sent: WaSent[]; replies: WaReply[]; seen: Record<string, number> }): WaChat[] {
  const chats = new Map<string, WaChat>();
  const chat = (phone: string, name: string): WaChat => {
    const c = chats.get(phone) ?? { phone, name, messages: [], last: null, unread: 0, replied: false, lead: false, stopped: false, test: !!o.tests?.includes(phone) };
    chats.set(phone, c);
    return c;
  };
  for (const c of o.clients) chat(c.phone, c.name);
  for (const l of o.leads ?? []) if (!chats.has(l.phone)) chat(l.phone, l.name).lead = true;
  for (const s of o.sent) {
    chat(s.phone, s.name).messages.push({ id: `${s.template}__${s.phone}__${s.atMs}`, out: true, text: s.text, atMs: s.atMs, template: s.template, status: s.status, error: s.error });
  }
  for (const r of o.replies) {
    const c = chat(r.phone, r.name);
    c.messages.push({ id: r.id, out: false, text: r.text, atMs: r.atMs, template: null, status: null, error: null });
    c.replied = true;
    if (r.atMs > (o.seen[r.phone] ?? 0)) c.unread++;
  }
  for (const phone of o.stopped ?? []) { const c = chats.get(phone); if (c) c.stopped = true; }
  const all = [...chats.values()];
  for (const c of all) {
    c.messages.sort((a, b) => a.atMs - b.atMs);
    c.last = c.messages[c.messages.length - 1] ?? null;
  }
  // The sort is stable: clients without a message keep the customer book's order.
  return all.sort((a, b) => (b.last?.atMs ?? 0) - (a.last?.atMs ?? 0));
}

export type WaSort = "chats" | "old" | "new";
/** "Old to new" or "New to old" by when they bought or asked; "chats" is WhatsApp's own order, the last message on top (team, 2026-12-30). */
export function sortWaChats(chats: WaChat[], phones: string[], sort: WaSort): WaChat[] {
  if (sort === "chats") return chats;
  const place = new Map(phones.map((p, i) => [p, i]));
  return [...chats].sort((a, b) => (place.get(a.phone) ?? Infinity) - (place.get(b.phone) ?? Infinity) || 0);
}

/** The order of a new offer: as `phones` stand, whatever was written lately; who may still get the message before who may not. */
export function waOfferOrder(chats: WaChat[], phones: string[], template: string): WaChat[] {
  const place = new Map(phones.map((p, i) => [p, i]));
  const mine = chats.filter((c) => place.has(c.phone)).sort((a, b) => place.get(a.phone)! - place.get(b.phone)!);
  return [...mine.filter((c) => !waWhyNot(c, template)), ...mine.filter((c) => waWhyNot(c, template))];
}

export function filterWaChats(chats: WaChat[], filter: WaFilter, search: string): WaChat[] {
  const q = search.trim().toLowerCase();
  return chats.filter((c) => (filter === "all" || (filter === "unread" ? c.unread > 0 : c.replied)) && (!q || c.name.toLowerCase().includes(q) || phoneMatchesQuery(c.phone, q)));
}

/** True when this client has this message already. One that WhatsApp refused may be sent again. */
export const waHasGot = (chat: WaChat, template: string): boolean => {
  const same = waSameMessage(template);
  return chat.messages.some((m) => m.out && same.includes(m.template) && m.status !== "failed");
};

/** Why this message cannot go to this person, or null. */
export const waWhyNot = (chat: WaChat, template: string): string | null => (chat.stopped ? "No more offers" : !chat.test && waHasGot(chat, template) ? waSentWhen(chat, template, Date.now()) : waCopiedWhen(chat, template, Date.now()));

/** "Already copied today", or null. */
export function waCopiedWhen(chat: WaChat, template: string, now: number): string | null {
  const at = Math.max(0, ...waSameMessage(template).map((n) => chat.copied?.[n] ?? 0));
  return !at || chat.test ? null : `Already copied ${whenWord(at, now)}`;
}

/** "Already sent yesterday": with 300 clients and 100 a day she sees which hundred went when (owner, 2026-12-29). */
export function waSentWhen(chat: WaChat, template: string, now: number): string {
  const same = waSameMessage(template);
  const at = Math.max(...chat.messages.filter((m) => m.out && same.includes(m.template ?? "") && m.status !== "failed").map((m) => m.atMs));
  return `Already sent ${whenWord(at, now)}`;
}

function whenWord(at: number, now: number): string {
  const ago = daysAgo(at, now);
  return ago <= 0 ? "today" : ago === 1 ? "yesterday" : `on ${fullDate(at)}`;
}

/** True while WhatsApp takes her own words to this client. */
export const waCanType = (chat: WaChat, now: number): boolean => waMayType(Math.max(0, ...chat.messages.filter((m) => !m.out).map((m) => m.atMs)), now);

const dayStart = (ms: number): number => new Date(ms).setHours(0, 0, 0, 0);
const daysAgo = (ms: number, now: number): number => Math.round((dayStart(now) - dayStart(ms)) / 86_400_000);
const fullDate = (ms: number): string => new Date(ms).toLocaleDateString("en-GB");

export const waTime = (ms: number): string => new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).replace(/\s/g, " ").toLowerCase();

/** "Today", "Yesterday", a weekday within the last week, else the date: the line between two days of a chat. */
export function waDay(ms: number, now: number): string {
  const ago = daysAgo(ms, now);
  if (ago <= 0) return "Today";
  if (ago === 1) return "Yesterday";
  return ago < 7 ? new Date(ms).toLocaleDateString("en-US", { weekday: "long" }) : fullDate(ms);
}

/** The time in the chat list: today's is a clock time. */
export const waListTime = (ms: number, now: number): string => (daysAgo(ms, now) <= 0 ? waTime(ms) : waDay(ms, now));

/** One line for the chat list: no stars, no line breaks. */
export const waPlain = (text: string): string => waBold(text).map((p) => p.text).join("").replace(/\s+/g, " ").trim();

/** WhatsApp's own *bold*: pieces of the text, each bold or not. */
export const waBold = (text: string): { text: string; bold: boolean }[] =>
  text.split(/(\*[^*\s](?:[^*\n]*[^*\s])?\*)/).filter(Boolean).map((p) => (/^\*[^*]+\*$/.test(p) ? { text: p.slice(1, -1), bold: true } : { text: p, bold: false }));
