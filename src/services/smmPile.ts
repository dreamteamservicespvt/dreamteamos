/**
 * Moving a month to a Social Media tab by hand — the writes (owner, 2026-12-21). Rules: `utils/smmPile`.
 *
 * ONE transaction through `smm.mutateCampaign` (the view-only lead's guard and the order's counters hold), the
 * move checked again inside it against the month as it is at that instant. The salesperson who sold the month is
 * told when somebody else moves it, so nobody finds their client in another tab without a word.
 */
import { Timestamp } from "firebase/firestore";
import { sendNotification } from "@/services/notifications";
import { mutateCampaign } from "@/services/smm";
import { useAuthStore } from "@/store/authStore";
import { isoDay } from "@/utils/smmPlan";
import { clearPilePatch, pileLabel, pileMovePatch } from "@/utils/smmPile";
import type { SmmCampaign, SmmPile } from "@/types/smm";

type Actor = { uid: string; name: string; role?: string | null };

/** The signed-in person when there is one (the rule reads `request.auth`, so do we); else the caller's. */
function whoActs(actor: Actor): Actor {
  const u = useAuthStore.getState().user as { uid?: string; name?: string; role?: string } | null;
  return u?.uid ? { uid: u.uid, name: u.name || actor.name, role: u.role ?? null } : actor;
}

async function tellSeller(c: SmmCampaign, actor: Actor, message: string, at: number) {
  if (!c.soldBy || c.soldBy === actor.uid) return;
  await sendNotification({
    userId: c.soldBy, type: "smm_client_word", title: "Social media client moved",
    message, link: `/smm/${c.id}`, dedupeKey: `smm_pile_${c.id}_${at}`,
  }).catch(() => undefined);
}

const nameOf = (c: SmmCampaign) => c.businessName || c.clientName || "A client";

/** Put the month in `target`. `text` is the reason (needed for Off). */
export async function moveMonthToPile(
  campaignId: string, target: SmmPile, text: string, actorIn: Actor,
): Promise<SmmCampaign> {
  const actor = whoActs(actorIn);
  const today = isoDay(new Date());
  const at = Date.now();
  const next = await mutateCampaign(campaignId, (c) => pileMovePatch(c, target, text, actor, today, at, Timestamp.now()));
  if (!next) throw new Error("This month could not be moved.");
  await tellSeller(next, actor, `${actor.name} moved ${nameOf(next)} to ${pileLabel(target)}${text.trim() ? ` — "${text.trim()}"` : ""}.`, at);
  return next;
}

/** Take the hand choice away: the month goes back to the tab its dates and decisions give. */
export async function putPileBackToAutomatic(campaignId: string, actorIn: Actor): Promise<SmmCampaign> {
  const actor = whoActs(actorIn);
  const at = Date.now();
  const next = await mutateCampaign(campaignId, (c) => clearPilePatch(c, actor, at));
  if (!next) throw new Error("This month could not be changed.");
  await tellSeller(next, actor, `${actor.name} put ${nameOf(next)} back to automatic — its tab follows its dates again.`, at);
  return next;
}
