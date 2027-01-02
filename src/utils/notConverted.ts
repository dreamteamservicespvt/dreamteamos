/**
 * Leads that did not buy (owner, 2027-01-02): who they are, for which campaign they came and what happened, to write to them for the next festival.
 *
 * No second lead system: these are her own `leads`, with the status and the notes she already keeps. The only new thing on a lead is `campaigns`.
 * No React, no Firestore; tested in src/test/notConverted.test.ts.
 */
import type { Lead, LeadStatus } from "@/types";
import { leadHasSale } from "./numberRequest";
import { normalizePhone, phoneLockId, phoneMatchesQuery } from "./phone";
import { festivalCampaigns, festivalsIn } from "./saleFestivals";
import { bookPhone } from "./waLeads";
import { waLeadName } from "./waOffers";

/** The answers that mean "did not buy". A lead with a campaign was put on the list by hand, so it is there with any status. */
const DID_NOT_BUY: LeadStatus[] = ["not_answered", "call_later", "not_interested"];
export const NO_CAMPAIGN = "No campaign";
export const NOTE_MAX = 1000;
export const PASTE_MAX = 500;

const STATUS_TEXT: Record<LeadStatus, string> = {
  not_called: "Not called", answered: "Answered", not_answered: "Not answered", call_later: "Call later", not_interested: "Not interested",
};
const ms = (v: unknown): number => {
  const t = v as { toMillis?: () => number; seconds?: number } | null | undefined;
  return typeof t?.toMillis === "function" ? t.toMillis() : (t?.seconds ?? 0) * 1000;
};

/** One spelling per campaign: "sankranthi 2027" is "Sankranti 2027". Anything else keeps the words typed. */
export function campaignName(text: string): string {
  const words = text.replace(/\s+/g, " ").trim().slice(0, 60);
  const year = words.match(/\b20\d\d\b/)?.[0];
  const found = festivalsIn(words);
  return year && found.length === 1 && found[0].label !== words ? `${found[0].label.replace(/\s*\b20\d\d\b/, "")} ${year}` : words;
}

export const campaignsOf = (lead: Lead): string[] => (lead.campaigns || []).filter(Boolean);

/** The campaigns to pick from: the ones her leads have, then the festivals around today. */
export function campaignChoices(leads: Lead[], now: number): string[] {
  return [...new Set([...leads.flatMap(campaignsOf), ...festivalCampaigns(now).map((f) => f.campaign)])];
}

export interface NotConvertedRow { lead: Lead; phone: string; name: string; campaigns: string[]; what: string; status: string; cameMs: number; contactMs: number }

/**
 * Her leads that did not buy, the newest first, one row per number. A number with a sale on any of her leads is a client and leaves by itself;
 * its campaign and notes stay on the lead. A number another member holds (`frozen`) is not hers.
 */
export function notConvertedRows(leads: Lead[]): NotConvertedRow[] {
  const sold = new Set(leads.filter(leadHasSale).map((l) => phoneLockId(l.phone || "")));
  const seen = new Set<string>();
  return leads
    .filter((l) => !l.frozen && (DID_NOT_BUY.includes(l.status) || campaignsOf(l).length > 0))
    .sort((a, b) => ms(b.createdAt) - ms(a.createdAt))
    .flatMap((lead) => {
      const id = phoneLockId(lead.phone || "");
      if (!id || sold.has(id) || seen.has(id)) return [];
      seen.add(id);
      const cameMs = ms(lead.createdAt);
      return [{
        lead, phone: normalizePhone(lead.phone), name: waLeadName(lead), campaigns: campaignsOf(lead), status: STATUS_TEXT[lead.status] ?? "",
        what: (lead.notes || "").replace(/\s+/g, " ").trim(), cameMs, contactMs: Math.max(ms(lead.lastUpdated), cameMs),
      }];
    });
}

export function filterNotConverted(rows: NotConvertedRow[], campaign: string, query: string): NotConvertedRow[] {
  const q = query.trim().toLowerCase();
  return rows.filter((r) =>
    (campaign === "all" || (campaign === NO_CAMPAIGN ? r.campaigns.length === 0 : r.campaigns.includes(campaign)))
    && (!q || r.name.toLowerCase().includes(q) || r.what.toLowerCase().includes(q) || phoneMatchesQuery(r.phone, q)));
}

/** "Copy list": a heading per campaign, then number by number with what happened. With one campaign picked, only its heading. */
export function notConvertedText(rows: readonly NotConvertedRow[], campaign: string): string {
  const groups = new Map<string, NotConvertedRow[]>();
  for (const r of rows) {
    const at = campaign === "all" ? r.campaigns[r.campaigns.length - 1] ?? NO_CAMPAIGN : campaign;
    groups.set(at, [...(groups.get(at) ?? []), r]);
  }
  return [...groups].sort(([a], [b]) => Number(a === NO_CAMPAIGN) - Number(b === NO_CAMPAIGN))
    .map(([name, list]) => [`${name} (${list.length})`, ...list.map((r, i) => `${i + 1}. ${[r.name, r.phone, r.what || r.status].filter(Boolean).join(" - ")}`)].join("\n")).join("\n");
}

/** What a short note says about the call, in the app's own statuses. Null when it does not say. */
export function statusFromNote(note: string): LeadStatus | null {
  const t = note.toLowerCase().replace(/[’']/g, "");
  if (/\bnot? ?int[a-z]*rest|\bno need\b|\bnot needed\b|\bdo(?:es)?nt (?:want|need)\b|\bvaddu\b|\boddu\b/.test(t)) return "not_interested";
  if (/\b(?:not|no|didnt|did not|doesnt|isnt) ?(?:answer|lift|pick|attend|respon|repl|reach)|\bbusy\b|\bswitch(?:ed)? ?off\b|\bno ring|\b(?:et|ett)aledu\b/.test(t)) return "not_answered";
  if (/\blater\b|\bcall ?back\b|\btomorrow\b|\bnext (?:week|month|time)\b|\bthink|\bwill (?:tell|call|say|inform)\b|\btarvata\b|\brepu\b/.test(t)) return "call_later";
  return null;
}

export interface PastedLead { phone: string; name: string; note: string; line: string }

/** An Indian mobile at the start of a line, however it is spaced, and what follows it. */
const LEADING_PHONE = /^[\s"'(]*((?:\+?\s*91[\s-]*|0)?[6-9](?:[\s-]?\d){9})(?!\d)["')]* *[,\t;:|-]? *(.*)$/;

/** Lines of "number, name, what happened" (commas, or the tabs of a pasted sheet). A number written twice is taken once, with both notes. */
export function readPastedLeads(text: string): { leads: PastedLead[]; bad: string[]; repeated: number } {
  const leads = new Map<string, PastedLead>();
  const bad: string[] = [];
  let repeated = 0;
  for (const whole of text.split(/\r?\n/)) {
    // "1. 98…" from a numbered list.
    const line = whole.trim().replace(/^\d{1,3}\s*[.)]\s+/, "");
    if (!/[\p{L}\p{N}]/u.test(line)) continue;
    const found = line.match(LEADING_PHONE);
    const phone = found && bookPhone(found[1]);
    if (!found || !phone) { bad.push(whole.trim()); continue; }
    const rest = found[2];
    const cut = rest.search(/[,\t]/);
    const clean = (s: string) => s.replace(/^[\s",]+|[\s",]+$/g, "").replace(/\s+/g, " ");
    const name = clean(cut < 0 ? rest : rest.slice(0, cut)).slice(0, 60);
    const note = clean(cut < 0 ? "" : rest.slice(cut + 1)).slice(0, 300);
    const before = leads.get(phone);
    if (!before) { leads.set(phone, { phone, name, note, line }); continue; }
    repeated++;
    leads.set(phone, { ...before, name: before.name || name, note: addNote(before.note, note) });
  }
  return { leads: [...leads.values()], bad, repeated };
}

/** A note is added under what is there; the same words are not written twice, and nothing already written is cut. */
export function addNote(old: string, note: string): string {
  const had = (old || "").trim();
  if (!note || had.toLowerCase().includes(note.toLowerCase())) return had;
  const both = had ? `${had}\n${note}` : note;
  return both.length > NOTE_MAX ? (had || note.slice(0, NOTE_MAX)) : both;
}
