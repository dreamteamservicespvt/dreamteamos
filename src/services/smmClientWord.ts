/**
 * What the client said — the writes (owner, 2026-12-19). Rules: `utils/smmClientWord`.
 *
 * ONE transaction through `smm.mutateCampaign` (the view-only lead's guard and the order's counters hold),
 * checked again inside it against the month as it is at that instant. The salesperson who sold the month is
 * told when somebody else changes it, so nobody finds their client moved without a word.
 */
import { Timestamp } from "firebase/firestore";
import { sendNotification } from "@/services/notifications";
import { mutateCampaign } from "@/services/smm";
import { useAuthStore } from "@/store/authStore";
import { isoDay } from "@/utils/smmPlan";
import { clientWordPatch, clientWordProblem, type ClientWordActor } from "@/utils/smmClientWord";
import type { SmmCampaign, SmmClientNoteKind } from "@/types/smm";

const KIND_WORDS: Record<SmmClientNoteKind, string> = {
  note: "noted what the client said",
  going_on: "marked the client as going on",
  off: "marked the client as not continuing (Off)",
};

export async function recordClientWord(
  campaignId: string, kind: SmmClientNoteKind, text: string, actorIn: ClientWordActor,
): Promise<SmmCampaign> {
  // The signed-in person when there is one (the rule reads `request.auth`, so do we).
  const u = useAuthStore.getState().user as { uid?: string; name?: string } | null;
  const actor = u?.uid ? { uid: u.uid, name: u.name || actorIn.name } : actorIn;
  const today = isoDay(new Date());
  const at = Date.now();
  const next = await mutateCampaign(campaignId, (c) => {
    const problem = clientWordProblem(c, kind, text);
    if (problem) throw new Error(problem);
    return clientWordPatch(c, kind, text, actor, today, at, Timestamp.now());
  });
  if (!next) throw new Error("This month could not be changed.");
  if (next.soldBy && next.soldBy !== actor.uid) {
    await sendNotification({
      userId: next.soldBy, type: "smm_client_word", title: "Social media client updated",
      message: `${actor.name} ${KIND_WORDS[kind]} — ${next.businessName || next.clientName}: "${text.trim()}"`,
      link: `/smm/${next.id}`, dedupeKey: `smm_client_word_${next.id}_${at}`,
    }).catch(() => undefined);
  }
  return next;
}
