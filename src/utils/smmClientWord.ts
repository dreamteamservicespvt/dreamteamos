/**
 * What the client said — the rules (owner, 2026-12-19). The writes are `services/smmClientWord`.
 *
 * The salesperson is the one on the phone with the client. Three things they need to put on a month, and
 * the Social Media board to follow at once for everybody:
 *   • a NOTE — "will decide after Diwali", "wants more reels";
 *   • GOING ON — the client is continuing (takes back a "not renewing" they had noted);
 *   • OFF — the client is not continuing. This is the existing "Not renewing" decision (`renewal.state:
 *     "lost"`), so renewal alerts, Money and the salesperson's card already agree with it; a month that is
 *     past its last day is filed `lapsed` at once, a running one runs to its last day and then moves to Off.
 * Pausing keeps its own dates and dialog (`utils/smmPause`) — "pass" is a pause.
 *
 * Pure: no React, no Firestore (the server timestamp is handed in).
 */
import { cyclePhase } from "@/utils/smmPackage";
import type { SmmCampaign, SmmClientNote, SmmClientNoteKind } from "@/types/smm";

/** The newest notes kept on a month; older ones fall off the front. */
export const SMM_CLIENT_NOTES_LIMIT = 20;
/** A note's longest text. */
export const SMM_CLIENT_NOTE_MAX = 400;

export interface ClientWordActor { uid: string; name: string }

/** Why this cannot be saved, in a sentence — "" when it can. The button is off exactly then. */
export function clientWordProblem(
  c: Pick<SmmCampaign, "status" | "renewal">, kind: SmmClientNoteKind, text: string,
): string {
  const t = text.trim();
  if (t.length > SMM_CLIENT_NOTE_MAX) return `Keep it under ${SMM_CLIENT_NOTE_MAX} letters.`;
  if (c.renewal?.nextCampaignId || c.renewal?.state === "won") {
    if (kind !== "note") return "This month was renewed — the client is going on. Open the next month instead.";
  }
  if (c.status !== "active" && c.status !== "lapsed" && kind !== "note") {
    return "Only a running, ended or not-renewed month can be changed.";
  }
  if (kind === "note" && t.length < 2) return "Write what the client said.";
  if (kind === "off" && t.length < 3) return "Write what the client said — why they are not continuing.";
  if (kind === "going_on" && !isMarkedOff(c)) return "This client is not marked Off — there is nothing to take back.";
  return "";
}

/** Marked not continuing: the decision, or a month already filed as not renewed. */
export const isMarkedOff = (c: Pick<SmmCampaign, "status" | "renewal">): boolean =>
  c.status === "lapsed" || c.renewal?.state === "lost";

/** One line of the record. */
export function clientNote(kind: SmmClientNoteKind, text: string, actor: ClientWordActor, at: number): SmmClientNote {
  return { kind, text: text.trim(), at, byUid: actor.uid, byName: actor.name };
}

/** The notes with `note` added last, the oldest dropped past the limit. */
export function withClientNote(c: Pick<SmmCampaign, "clientNotes">, note: SmmClientNote): SmmClientNote[] {
  return [...(c.clientNotes || []), note].slice(-SMM_CLIENT_NOTES_LIMIT);
}

/**
 * The change one answer makes, from the month as it stands. `renewalAt` is the server timestamp for the
 * renewal record (the one thing the pure side cannot make).
 */
export function clientWordPatch(
  c: SmmCampaign, kind: SmmClientNoteKind, text: string, actor: ClientWordActor, today: string, at: number, renewalAt: unknown,
): Partial<SmmCampaign> {
  const note = clientNote(kind, text, actor, at);
  const patch: Partial<SmmCampaign> = { clientNotes: withClientNote(c, note) };
  if (kind === "off") {
    patch.renewal = {
      state: "lost", at: renewalAt, byName: actor.name, note: note.text, nextCampaignId: c.renewal?.nextCampaignId ?? null,
    };
    // Past its last day, the decision files it at once (the board's sweep would do it on the next admin visit).
    if (c.status === "active" && cyclePhase(c.cycle, today) === "ended") patch.status = "lapsed";
  } else if (kind === "going_on") {
    patch.renewal = { state: "none", at: renewalAt, byName: actor.name, note: null, nextCampaignId: c.renewal?.nextCampaignId ?? null };
    // Back from "not renewed": it is a live month again — an ended one then shows as Expired, to be renewed.
    if (c.status === "lapsed") patch.status = "active";
  }
  return patch;
}
