/**
 * Moving one client's month to a Social Media tab by hand — the rules (owner, 2026-12-21).
 *
 * ── Why ────────────────────────────────────────────────────────────────────────────────────────
 * The five tabs (Ongoing · Paused · Expired · Off · Old clients) are worked out from dates and decisions
 * (`utils/smmLifecycle`). The owner wanted to place ONE client in a tab himself — "this client has not
 * answered for days, put it in Off; that one is only waiting, put it in Paused". So a month can carry a
 * hand choice, `pileOverride`, that wins over the derived pile until it is put "back to automatic".
 *
 * Moving is more than a label where the client's word is involved, so it also does the matching decision:
 *   • to Off  → the existing "Not renewing" decision (renewal state `lost`, the reason is required) so the
 *     renewal bells, Money and the salesperson's card agree; an ended month is filed `lapsed` at once.
 *   • out of Off (to any other tab) → "Going on": the decision is taken back, a filed month is live again.
 *   • Paused with real dates (the renewal day moves by the paused days) is the Pause dialog's job
 *     (`utils/smmPause`, which now also takes a start day in the past); moving to Paused here is the
 *     lighter "park it" — only its tab changes, nothing is recalculated.
 * Every move leaves one line in the client's record (`clientNotes`), and the seller is told by the service.
 *
 * Pure: no React, no Firestore.
 */
import { canPauseMonth } from "@/utils/smmPause";
import { clientNote, clientWordPatch, isMarkedOff, SMM_CLIENT_NOTE_MAX, withClientNote, type ClientWordActor } from "@/utils/smmClientWord";
import { derivedLifecycleOf, handPile, lifecycleOf, SMM_LIFECYCLES } from "@/utils/smmLifecycle";
import type { SmmCampaign, SmmPile, SmmPileOverride } from "@/types/smm";

export const pileLabel = (p: SmmPile | string): string => SMM_LIFECYCLES.find((l) => l.key === p)?.label || String(p);

/** Who may move a month: the same people who note the client's word (its salesperson and the SMM admins). */
export const canMovePile = (user: { uid?: string | null; role?: string | null } | null | undefined, c: Pick<SmmCampaign, "soldBy">): boolean =>
  canPauseMonth(user, c);

/** True when a month sits where it is because somebody put it there. */
export const isHandPlaced = (c: Pick<SmmCampaign, "pileOverride" | "renewal">): boolean => handPile(c) !== null;

/** Why this move cannot be made, in a sentence — "" when it can. The button is off exactly then. */
export function pileMoveProblem(c: SmmCampaign, target: SmmPile, text: string, today: string): string {
  if (c.status === "removed" || c.status === "deleted" || !c.cycle) return "This month cannot be moved.";
  if (c.renewal?.nextCampaignId || c.renewal?.state === "won") {
    return "This month was renewed — its next month carries the client. Move that month instead.";
  }
  const t = text.trim();
  if (t.length > SMM_CLIENT_NOTE_MAX) return `Keep it under ${SMM_CLIENT_NOTE_MAX} letters.`;
  const here = lifecycleOf(c, today);
  if (here === target) return `It is already in ${pileLabel(target)}.`;
  if (target === "off" && !isMarkedOff(c) && t.length < 3) return "Write why the client is not continuing.";
  return "";
}

/**
 * The change one move makes, from the month as it stands. `renewalAt` is the server timestamp for the renewal
 * record (the one thing the pure side cannot make). Throws the refusal sentence.
 */
export function pileMovePatch(
  c: SmmCampaign, target: SmmPile, text: string, actor: ClientWordActor & { role?: string | null },
  today: string, at: number, renewalAt: unknown,
): Partial<SmmCampaign> {
  if (!canMovePile(actor, c)) throw new Error("Only the month's salesperson or an SMM admin can move it.");
  const problem = pileMoveProblem(c, target, text, today);
  if (problem) throw new Error(problem);
  const words = text.trim();
  const label = pileLabel(target);

  let patch: Partial<SmmCampaign> = {};
  if (target === "off" && !isMarkedOff(c)) {
    patch = clientWordPatch(c, "off", words, actor, today, at, renewalAt);
  } else if (target !== "off" && isMarkedOff(c)) {
    patch = clientWordPatch(c, "going_on", `Moved to ${label}${words ? ` — ${words}` : ""}`, actor, today, at, renewalAt);
  } else {
    const line = `Moved to ${label}${words ? ` — ${words}` : ""}`;
    patch = { clientNotes: withClientNote(c, clientNote("note", line, actor, at)) };
  }

  // Where would it sit on its own after that? If it is already there, no hand choice is needed.
  const after = { ...c, ...patch } as SmmCampaign;
  const override: SmmPileOverride | null = derivedLifecycleOf(after, today) === target
    ? null
    : { pile: target, at, byUid: actor.uid, byName: actor.name };
  return { ...patch, pileOverride: override };
}

/** "Back to automatic": the hand choice goes, the month sits where its dates and decisions put it. */
export function clearPilePatch(
  c: SmmCampaign, actor: ClientWordActor & { role?: string | null }, at: number,
): Partial<SmmCampaign> {
  if (!canMovePile(actor, c)) throw new Error("Only the month's salesperson or an SMM admin can change it.");
  if (!c.pileOverride) throw new Error("This month is already placed by its dates.");
  return {
    pileOverride: null,
    clientNotes: withClientNote(c, clientNote("note", "Put back to automatic — the tab follows its dates again", actor, at)),
  };
}
