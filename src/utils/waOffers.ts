/**
 * WhatsApp offers: who gets one, and which events from Meta are ours (owner, 2026-12-26).
 *
 * A salesperson sends an approved template to the clients SHE sold to. The rules live here, without React or Firestore,
 * because the page (what will be sent) and the server (what is sent) must give the same answer.
 *
 * ── Why the webhook reader is so strict ───────────────────────────────────────────────────────
 * The WhatsApp account is shared with other products of the company. Meta reports every event of the account, so
 * anything that is not an answer to a message we sent belongs to somebody else: it is dropped here, before it can be stored.
 *
 * Imported by `api/`, so runtime relative imports end in `.js` (CLAUDE.md §28).
 */
import { formatPhoneDisplay, phoneLockId } from "./phone.js";

/** Templates of DTS-OS start with this. The account also holds other products' templates, which are never offered. */
export const WA_TEMPLATE_PREFIX = "dts_";

export const isOurTemplate = (name: string): boolean => name.startsWith(WA_TEMPLATE_PREFIX);

/**
 * A message whose picture is the same for the whole team (owner, 2026-12-29: each member sends it from her own login to her own clients).
 * Its picture comes from here, so the sales admin need not set a link for every member. The file lives in `public/wa/`.
 */
export const WA_TEMPLATE_IMAGES: Readonly<Record<string, string>> = {
  dts_new_year_2027: "https://dreamteamos.vercel.app/wa/new-year-2027.jpg",
  dts_new_year_offer_2027: "https://dreamteamos.vercel.app/wa/new-year-2027.jpg",
  dts_new_year_video_offer_2027: "https://dreamteamos.vercel.app/wa/new-year-2027.jpg",
  dts_new_year_2027_video_offer: "https://dreamteamos.vercel.app/wa/new-year-2027.jpg",
  dts_sankranti_2027_video_offer: "https://dreamteamos.vercel.app/wa/sankranti-2027.jpg",
};

/**
 * A message that takes the place of an older one (owner, 2026-12-29: the New Year text shorter and bold the same day; Meta lets an
 * approved message change only once a day). New name -> the older one. Once the new one is approved the older one leaves the
 * picker, and a client who got either one has the message, so nobody gets the offer twice.
 */
export const WA_TEMPLATE_REPLACES: Readonly<Record<string, readonly string[]>> = {
  dts_new_year_offer_2027: ["dts_new_year_2027"],
  dts_new_year_video_offer_2027: ["dts_new_year_offer_2027", "dts_new_year_2027"], // owner, 2026-12-29 17:10: only the question, English + Telugu
  dts_new_year_2027_video_offer: ["dts_new_year_video_offer_2027", "dts_new_year_offer_2027", "dts_new_year_2027"], // owner's final words, 17:50
};

/** The message and the older one it replaces. */
export const waSameMessage = (template: string): string[] => [template, ...(WA_TEMPLATE_REPLACES[template] ?? [])];

/** Her list with the newer messages of the ones on it: a sales admin's saved list may name only the older one. */
export const waWithNewer = (names: string[]): string[] =>
  [...new Set(names.flatMap((n) => [n, ...Object.keys(WA_TEMPLATE_REPLACES).filter((k) => WA_TEMPLATE_REPLACES[k].includes(n))]))];

/** Without an older message whose newer one is in the same list. */
export function waHideReplaced<T extends { name: string }>(ts: T[]): T[] {
  const have = new Set(ts.map((t) => t.name));
  return ts.filter((t) => !Object.entries(WA_TEMPLATE_REPLACES).some(([newer, older]) => older.includes(t.name) && have.has(newer)));
}

/** The picture or video link one message goes out with: the message's own picture first, else the member's link. */
export const waMediaFor = (template: string, memberUrl: string): string | null =>
  WA_TEMPLATE_IMAGES[template] ?? (/^https:\/\//.test(memberUrl) ? memberUrl : null);

/** Digits with the country code, or null when no WhatsApp message can reach it. A wrong number still costs quality. */
export function waPhone(raw: string | null | undefined): string | null {
  const digits = phoneLockId(raw || "");
  if (digits.startsWith("91")) return /^91[6-9]\d{9}$/.test(digits) ? digits : null;
  return /^[1-9]\d{10,14}$/.test(digits) ? digits : null;
}

/** One template reaches one client once: the id is the same on a second press, so the second write is refused. */
export const waMessageId = (template: string, phone: string): string => `${template}__${phone}`;

/** Opens the salesperson's own WhatsApp chat, where the client can write or call. Null when her number is not set. */
export function waChatLink(raw: string | null | undefined): string | null {
  const phone = waPhone(raw);
  return phone ? `https://wa.me/${phone}` : null;
}

export interface WaRecipient { phone: string; name: string }
export type WaSkipReason = "bad_number" | "repeated" | "already_sent";
export interface WaPlan {
  send: WaRecipient[];
  skipped: { phone: string; name: string; reason: WaSkipReason }[];
}

/** Splits the picked clients into those who get the message and those who do not, each with its reason. */
export function planWaSend(picked: WaRecipient[], alreadySent: ReadonlySet<string>): WaPlan {
  const plan: WaPlan = { send: [], skipped: [] };
  const seen = new Set<string>();
  for (const { phone: raw, name } of picked) {
    const phone = waPhone(raw);
    const reason: WaSkipReason | null = !phone ? "bad_number" : seen.has(phone) ? "repeated" : alreadySent.has(phone) ? "already_sent" : null;
    if (phone) seen.add(phone);
    if (reason || !phone) plan.skipped.push({ phone: phone || raw, name, reason: reason || "bad_number" });
    else plan.send.push({ phone, name });
  }
  return plan;
}

export type WaStatus = "queued" | "sent" | "delivered" | "read" | "failed";
const RANK: Record<WaStatus, number> = { queued: 0, sent: 1, failed: 2, delivered: 3, read: 4 };

/** Meta's reports arrive late, twice and out of order. A status only moves forward. */
export function laterStatus(now: WaStatus, incoming: WaStatus): WaStatus {
  return RANK[incoming] > RANK[now] ? incoming : now;
}

/** Why nothing may be sent now, or null. The number is shared, so sending stops at the first sign of blocks and reports. */
export function waStopReason(o: { quality: string; sentToday: number; dailyCap: number }): string | null {
  if (o.quality !== "GREEN") return "Sending is paused: WhatsApp no longer rates the number as good.";
  if (o.sentToday >= o.dailyCap) return waLimitText(o.dailyCap, Date.now());
  return null;
}

/** Hours and minutes until the team's count starts again: midnight in India, where `wa_days` changes its day. */
export function waRenewsIn(now: number): string {
  const DAY = 1440;
  const left = DAY - (Math.floor(now / 60_000) + 330) % DAY;
  const h = Math.floor(left / 60), m = left % 60;
  return [h && `${h} h`, m && `${m} min`].filter(Boolean).join(" ");
}

/** The limit is one for the whole team (owner, 2026-12-29): when A and B used it up, C reads the same words. */
export const waLimitText = (cap: number, now: number): string =>
  `Today's limit reached. The team sent all ${cap} messages for today. Sending starts again at 12:00 am, in ${waRenewsIn(now)}.`;

export interface WaStatusEvent { kind: "status"; wamid: string; status: WaStatus; atMs: number; error: string | null }
export interface WaReplyEvent { kind: "reply"; wamid: string; replyTo: string | null; from: string; text: string; atMs: number }
export type WaEvent = WaStatusEvent | WaReplyEvent;

type Json = Record<string, any>;
const arr = (v: unknown): Json[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []);

/** Events of OUR number in one webhook call. Those of any other number in the account are not even read. */
export function readWaWebhook(body: unknown, ourPhoneNumberId: string): WaEvent[] {
  const out: WaEvent[] = [];
  if (!ourPhoneNumberId) return out;
  for (const entry of arr((body as Json | null)?.entry)) {
    for (const change of arr(entry.changes)) {
      const v: Json = change.value || {};
      if (change.field !== "messages" || String(v.metadata?.phone_number_id ?? "") !== ourPhoneNumberId) continue;
      for (const s of arr(v.statuses)) {
        if (!s.id || !["sent", "delivered", "read", "failed"].includes(s.status)) continue;
        const e = arr(s.errors)[0];
        out.push({ kind: "status", wamid: String(s.id), status: s.status, atMs: Number(s.timestamp) * 1000 || 0, error: e ? String(e.title || e.message || e.code) : null });
      }
      for (const m of arr(v.messages)) {
        if (!m.id || !m.from) continue;
        out.push({
          kind: "reply", wamid: String(m.id), replyTo: m.context?.id ? String(m.context.id) : null, from: String(m.from),
          text: String(m.text?.body ?? m.button?.text ?? m.interactive?.button_reply?.title ?? `[${m.type || "message"}]`), atMs: Number(m.timestamp) * 1000 || 0,
        });
      }
    }
  }
  return out;
}

export interface WaSentRow { wamid: string; phone: string; ownerUid: string; sentMs: number }

/** A client who writes without pressing Reply is still answering us for this long after our last message. */
export const WA_REPLY_WINDOW_MS = 7 * 86_400_000;

/**
 * The salesperson a reply belongs to, or null when it is not an answer to us (then it must not be stored).
 * A reply that quotes a message is decided by that message alone: quoting one we did not send makes it another product's.
 */
export function ownerOfReply(reply: WaReplyEvent, sentToThisPhone: WaSentRow[]): string | null {
  const mine = sentToThisPhone.filter((r) => r.phone === reply.from);
  if (reply.replyTo) return mine.find((r) => r.wamid === reply.replyTo)?.ownerUid ?? null;
  const last = mine
    .filter((r) => r.sentMs <= reply.atMs && reply.atMs - r.sentMs <= WA_REPLY_WINDOW_MS)
    .sort((a, b) => b.sentMs - a.sentMs)[0];
  return last?.ownerUid ?? null;
}

/** WhatsApp takes the salesperson's own words only this long after the client last wrote. Before that, and after it, only an approved message. */
export const WA_TYPE_WINDOW_MS = 86_400_000;
export const WA_TEXT_MAX = 1000;
export const waMayType = (lastReplyMs: number, now: number): boolean => lastReplyMs > 0 && now - lastReplyMs < WA_TYPE_WINDOW_MS;

// ── Templates ───────────────────────────────────────────────────────────────────────────────────────────────────

export interface WaTemplate {
  name: string;
  language: string;
  /** Meta's word: only an APPROVED one can be sent. */
  status: string;
  body: string;
  header: "VIDEO" | "IMAGE" | "TEXT" | null;
  headerText: string;
  footer: string;
  buttons: string[];
  /** The button that opens the sender's own WhatsApp (`https://dreamteamos.vercel.app/chat/{{1}}`, which opens `https://wa.me/<her number>`; Meta allows no wa.me link in a button), filled with her number when it goes out; null when there is none. */
  linkButton: number | null;
  /** Our own placeholder, to try the page before the real words are approved. It can never be sent. */
  sample: boolean;
}

/**
 * The ready messages until Meta has approved ours (owner, 2026-12-26: New Year videos, promotional videos). From the company's number they
 * cannot go; from the salesperson's own WhatsApp they can. So each reads right from both, and says nothing that is not on offer.
 */
const SAMPLE_BODIES: [string, string][] = [
  ["dts_new_year_video", "Hi {{1}}, New Year is near! Wish your customers with a New Year video made for your business, with your name and logo.\n\nReply here to order yours."],
  ["dts_sankranti_video", "Hi {{1}}, Sankranti is coming! Wish your customers with a Sankranti video made for your business, with your name and logo.\n\nReply here to order yours."],
  ["dts_promotional_video", "Hi {{1}}, it is a good time for a new promotional video. We make AI video ads for your shop, your products and your offers.\n\nReply here and we will send you samples."],
];
export const WA_SAMPLES: WaTemplate[] = SAMPLE_BODIES.map(([name, body]) => ({
  name, language: "en", status: "SAMPLE", body, header: "VIDEO", headerText: "", footer: "Dream Team Services", buttons: ["I'm interested"], linkButton: null, sample: true,
}));

/** Our templates out of Meta's list; those of the other products are left out. */
export function readWaTemplates(data: unknown): WaTemplate[] {
  return arr(data).filter((t) => isOurTemplate(String(t.name ?? ""))).map((t) => {
    const parts = arr(t.components);
    const part = (type: string): Json => parts.find((p) => p.type === type) || {};
    const format = String(part("HEADER").format ?? "");
    const buttons = arr(part("BUTTONS").buttons);
    const link = buttons.findIndex((b) => String(b.type ?? "") === "URL" && /\{\{\s*1\s*\}\}/.test(String(b.url ?? "")));
    return {
      name: String(t.name), language: String(t.language ?? "en"), status: String(t.status ?? ""), body: String(part("BODY").text ?? ""),
      header: format === "VIDEO" || format === "IMAGE" || format === "TEXT" ? format : null,
      headerText: format === "TEXT" ? String(part("HEADER").text ?? "") : "", footer: String(part("FOOTER").text ?? ""),
      buttons: buttons.map((b) => String(b.text ?? "")), linkButton: link < 0 ? null : link, sample: false,
    };
  });
}

/** "fest_offer" for people: the name without our prefix. */
export const waTemplateLabel = (name: string): string => {
  const words = name.slice(name.startsWith(WA_TEMPLATE_PREFIX) ? WA_TEMPLATE_PREFIX.length : 0).replace(/_/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** Meta refuses a value with a line break or a run of spaces, and an empty one. A name that carries a link, an address or a phone number is not a name: the company's message never says it. */
const value = (s: string, or: string): string => {
  // Look-alike letters are made plain, and a dot before a word gets its space ("Dr.Rao" → "Dr. Rao"), so nothing left can become a link, whatever its ending.
  const name = s.normalize("NFKC").replace(/[\u{200B}\u{2060}\u{FEFF}\u{AD}\u{200E}\u{200F}\u{202A}-\u{202E}\u{2066}-\u{2069}]/gu, "").replace(/\u{3002}/gu, ".")
    .replace(/\.(?=[\p{L}\p{N}\p{M}\p{Cf}]{2})/gu, ". ").replace(/\s+/g, " ").trim().slice(0, 60).trim();
  return !name || /https?:|www\.|\/\/|@|\w\. ?(?:com|net|org|io|ly|me)\b/i.test(name) || /\p{Nd}(?:[^\p{L}\p{Nd}]*\p{Nd}){5}/u.test(name) ? or : name;
};

/** What clients are told the sender is: the company, never a salesperson's own name (owner, 2026-12-29). */
export const WA_SENDER = "Dream Team Services";

/** {{1}} is the client, {{2}} who writes (the company, not her name), {{3}} her own WhatsApp number: the client writes to her, not to the company's number. */
export function waValues(clientName: string, _salesName: string, whatsapp: string): string[] {
  const own = waPhone(whatsapp);
  return [value(clientName, "Sir/Madam"), WA_SENDER, own ? formatPhoneDisplay(own) : "her number"];
}

/**
 * The words when a member forwards the offer from her own WhatsApp (owner, 2026-12-30): one text for many clients, so no name, and no
 * "tap the button": only the company's number can send a button. The client answers her right there.
 */
/** With `name` it is for that one client. */
export function waForwardText(t: WaTemplate, whatsapp: string, name = ""): string {
  const body = name ? t.body : t.body.replace(/^(\s*\S+)\s*\{\{\s*1\s*\}\}/, "$1");
  const lines = t.linkButton === null ? body : body.split("\n").map((l) => (!l.trim().startsWith("👇") ? l
    : /[\u0C00-\u0C7F]/.test(l) ? "👇 వీడియో కావాలంటే ఇక్కడే *YES* అని రిప్లై ఇవ్వండి" : "👇 Reply *YES* here to get your video")).join("\n");
  return fillWaBody(lines, waValues(name, "", whatsapp));
}

export const fillWaBody = (body: string, values: string[]): string => body.replace(/\{\{\s*(\d+)\s*\}\}/g, (all, n) => values[Number(n) - 1] ?? all);

/** What Meta is sent for one client. The body gets exactly as many values as it asks for: one more and Meta refuses it. */
export function waTemplatePayload(t: WaTemplate, to: string, values: string[], mediaUrl: string | null, chatPhone: string | null = null) {
  const asked = Math.max(0, ...[...t.body.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => Number(m[1])));
  const components: object[] = [];
  if ((t.header === "VIDEO" || t.header === "IMAGE") && mediaUrl) {
    const type = t.header.toLowerCase();
    components.push({ type: "header", parameters: [{ type, [type]: { link: mediaUrl } }] });
  }
  if (asked) components.push({ type: "body", parameters: values.slice(0, asked).map((text) => ({ type: "text", text })) });
  if (t.linkButton !== null && chatPhone) components.push({ type: "button", sub_type: "url", index: String(t.linkButton), parameters: [{ type: "text", text: chatPhone }] });
  return { messaging_product: "whatsapp", to, type: "template", template: { name: t.name, language: { code: t.language }, components } };
}

/** The answer to "I'm interested": a button that opens the salesperson's own WhatsApp, to write or to call. It names the company, not her. */
export function waChatInvite(to: string, _salesName: string, link: string) {
  return {
    messaging_product: "whatsapp", to, type: "interactive",
    interactive: {
      type: "cta_url", body: { text: `Thank you! ${WA_SENDER} will help you. Tap below to message or call us on WhatsApp.` },
      action: { name: "cta_url", parameters: { display_text: "Chat with us", url: link } },
    },
  };
}
/** The client's whole answer is "stop": no more offers. A sentence that only contains the word is for the salesperson to read. */
export const isWaStop = (text: string): boolean => /^\W*(?:please )?(?:stop|unsubscribe|stop (?:offers|messages|this)|no more (?:offers|messages))\W*$/i.test(text);

/** The name to greet a lead with. The numbers a sales admin hands out are called "C1", "C2" … and many leads are called by their number: that is no name. */
export function waLeadName(lead: { realName?: string | null; displayName?: string | null }): string {
  const name = String(lead.realName || lead.displayName || "").trim();
  return /^c\s*-?\d+$/i.test(name) || !/\p{L}/u.test(name) ? "" : name;
}
export const isWaInterest = (text: string): boolean => /\binterested\b/i.test(text) && !/\bnot\b/i.test(text);
