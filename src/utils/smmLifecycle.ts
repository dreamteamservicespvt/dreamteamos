/**
 * Where a client's month stands in its life — the five tabs of Social Media (owner, 2026-12-19).
 *
 * ── Why this exists ───────────────────────────────────────────────────────────────────────────
 * The board put everything together: running months, paused ones, ended ones, clients who said no and
 * clients from years back, with only health filters (Off track / At risk …) over the lot. The owner:
 * "ongoing, paused, expired, not taking, old clients — all in one place, no filters, confusing". So every
 * month now belongs to exactly ONE of five piles, worked out here from facts that already exist (status,
 * pause, renewal decision, dates) — no new stored state to drift from them:
 *
 *   • ongoing — running, not started yet, or waiting for a team. The default view, for everybody.
 *   • paused  — the client asked to hold the work for some days (`smmPause`), until its restart day.
 *   • expired — the month's last day has passed and nobody has renewed it or said the client is leaving
 *               (what the board called On hold): the salesperson's call is still to come.
 *   • off     — the client is not continuing (marked Not renewing / filed `lapsed`). A month marked so
 *               while it still has days left keeps running in Ongoing — it is paid for — with its
 *               "Not renewing" chip, and moves here on its last day.
 *   • old     — finished months of clients that have no running month any more (`oldClientMonths`).
 *
 * Pure: no React, no Firestore.
 */
import { cyclePhase, closingStatus, isOnHold, isPaused } from "@/utils/smmPackage";
import type { SmmCampaign, SmmPile } from "@/types/smm";

export type SmmLifecycle = SmmPile;

export const SMM_LIFECYCLES: { key: SmmLifecycle; label: string; hint: string }[] = [
  { key: "ongoing", label: "Ongoing", hint: "Running now, or starting soon" },
  { key: "paused", label: "Paused", hint: "The client asked to hold the work for some days" },
  { key: "expired", label: "Expired", hint: "The month ended and nobody has renewed it yet" },
  { key: "off", label: "Off", hint: "The client is not continuing" },
  { key: "old", label: "Old clients", hint: "Finished months of clients with nothing running" },
];

/** A month that is gone (removed with its order, or deleted) belongs to no pile. */
const isGone = (c: Pick<SmmCampaign, "status">) => c.status === "removed" || c.status === "deleted";

/**
 * The pile ONE month is in. A month filed `completed` / `renewed` is "old" here; whether it is shown
 * among the old clients is `oldClientMonths`' call (a client whose next month is running is not old).
 */
export function lifecycleOf(c: SmmCampaign, today: string): SmmLifecycle | null {
  if (isGone(c) || !c.cycle) return null;
  return handPile(c) ?? derivedLifecycleOf(c, today);
}

const PILES: readonly string[] = SMM_LIFECYCLES.map((l) => l.key);

/**
 * The pile somebody chose by hand (2026-12-21), or null. Ignored once the month was renewed — the next month then
 * carries the client, and a month left in Ongoing by hand would show the client twice.
 */
export function handPile(c: Pick<SmmCampaign, "pileOverride" | "renewal">): SmmLifecycle | null {
  const p = c.pileOverride?.pile;
  if (!p || !PILES.includes(p)) return null;
  if (c.renewal?.nextCampaignId || c.renewal?.state === "won") return null;
  return p;
}

/** The pile the month's own facts give — no hand choice (what "back to automatic" returns to). */
export function derivedLifecycleOf(c: SmmCampaign, today: string): SmmLifecycle | null {
  if (isGone(c) || !c.cycle) return null;
  if (c.status === "lapsed") return "off";
  if (c.status === "completed" || c.status === "renewed") return "old";
  // Active from here. A month past its last day with a decision behind it is only waiting to be filed
  // (the sweep runs when an admin opens the board) — it is already where it will be filed.
  const closing = closingStatus(c, today);
  if (closing === "lapsed") return "off";
  if (closing === "renewed") return "old";
  if (isPaused(c, today)) return "paused";
  if (isOnHold(c, today)) return "expired";
  return "ongoing";
}

/** The client a month belongs to — the number every month of theirs carries, else the month itself. */
export const clientKeyOf = (c: Pick<SmmCampaign, "id" | "clientPhoneId" | "clientPhone">): string =>
  c.clientPhoneId || (c.clientPhone || "").replace(/\D/g, "") || c.id;

/**
 * The Off and Old piles, one month per client (2026-12-19).
 *
 * A client who has been with us for ten months has ten finished months — listing all of them would bury the
 * one that matters. So each client appears ONCE, with their latest month, and only when they have no
 * month still alive (ongoing, paused or expired) in `months`. The latest month decides the pile: filed
 * `lapsed` (or marked Not renewing) → Off, anything else finished → Old clients. Months the viewer is
 * not allowed to see are simply not in `months`, so a client another salesperson still serves can show as
 * old to someone who only ever saw their finished months — they see only their own months by design.
 */
export function oldClientMonths(
  months: SmmCampaign[], today: string,
): { off: SmmCampaign[]; old: SmmCampaign[] } {
  const alive = new Set<string>();
  // A month whose next month is here is not the client's last one — also when that one is on another number.
  const here = new Set(months.filter((c) => !isGone(c)).map((c) => c.id));
  const latest = new Map<string, SmmCampaign>();
  for (const c of months) {
    const life = lifecycleOf(c, today);
    if (!life) continue;
    const key = clientKeyOf(c);
    if (life === "ongoing" || life === "paused" || life === "expired") { alive.add(key); continue; }
    if (c.renewal?.nextCampaignId && here.has(c.renewal.nextCampaignId)) continue;
    const seen = latest.get(key);
    if (!seen || (c.cycle?.startDate || "") > (seen.cycle?.startDate || "")) latest.set(key, c);
  }
  const off: SmmCampaign[] = [];
  const old: SmmCampaign[] = [];
  for (const [key, c] of latest) {
    if (alive.has(key)) continue;
    (lifecycleOf(c, today) === "off" ? off : old).push(c);
  }
  const newestFirst = (a: SmmCampaign, b: SmmCampaign) => (b.cycle?.startDate || "").localeCompare(a.cycle?.startDate || "");
  return { off: off.sort(newestFirst), old: old.sort(newestFirst) };
}

/** True when a month is still running its days but its client said they will not continue. */
export function isLeavingAfterThisMonth(c: Pick<SmmCampaign, "status" | "renewal" | "cycle" | "history">, today: string): boolean {
  return c.status === "active" && c.renewal?.state === "lost" && !!c.cycle && cyclePhase(c.cycle, today) !== "ended";
}

/** The newest thing the client said, for a card's one line. */
export function latestClientNote(c: Pick<SmmCampaign, "clientNotes" | "renewal" | "pause">): string {
  const notes = c.clientNotes || [];
  if (notes.length > 0) return notes[notes.length - 1].text;
  if (c.renewal?.state === "lost" && c.renewal.note) return c.renewal.note;
  return "";
}
