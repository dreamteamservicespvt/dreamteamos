/**
 * Restarting a month whose dates ran out before its work was done (owner, 2026-12-22).
 *
 * ── The case ──────────────────────────────────────────────────────────────────────────────────
 * Mee Developers paid for a month on 17 Nov, went quiet, nothing was posted, and the first post went up on
 * 22 Dec. The month had "ended" on 17 Dec, so it was locked and the only way on was "Create next renewal" — a
 * second month for a client who has not had the first. It is no renewal: the SAME sale's month now runs
 * 22 Dec → 22 Jan. So a month that ended still owing posts may be given new dates by the people who set months up.
 *
 * What stays locked (the 2026-10-12 rule, "never edit a finished month into the next one"): a month delivered in
 * full, one already renewed, and a history record. Posts already delivered stay delivered: a month with some
 * posted keeps days that cover them — only its end moves.
 *
 * Pure: no React, no Firestore.
 */
import { fulfilment, isOwnDay, isPosted } from "@/utils/smmPlan";
import { isMonthLocked, shortDayLabel } from "@/utils/smmPackage";
import { pieceDayOf } from "@/utils/smmMonthDates";
import type { SmmCampaign, SmmContentItem, SmmCycle } from "@/types/smm";

type RestartMonth = Pick<SmmCampaign, "status" | "history" | "cycle" | "renewal" | "items" | "commitments">;

/** Ended still owing posts, and not renewed: `posted` of `owed` — or null when it cannot be restarted. */
export function restartableMonth(c: RestartMonth | null | undefined, today: string): { posted: number; owed: number } | null {
  if (!c?.cycle || c.history || (c.status !== "active" && c.status !== "lapsed") || !isMonthLocked(c, today)) return null;
  if (c.renewal?.nextCampaignId || c.renewal?.state === "won") return null;
  const f = fulfilment({ items: c.items || [], commitments: c.commitments, cycle: c.cycle });
  return f.committed > 0 && f.posted < f.committed ? { posted: f.posted, owed: f.committed } : null;
}

/** Why these new dates cannot restart the month, or "". (Overlaps are `monthDatesCheck`'s.) */
export function restartProblem(c: RestartMonth, next: Pick<SmmCycle, "startDate" | "endDate">, today: string): string {
  if (!restartableMonth(c, today)) return "This month was delivered or renewed — its next period is a renewal.";
  if (next.endDate <= today) return "Pick dates that are not over yet.";
  const days = (c.items || []).filter(isPosted).map((i) => pieceDayOf(i)).filter((d): d is string => !!d && isOwnDay(c.cycle, d));
  const lost = days.filter((d) => !isOwnDay(next, d)).sort();
  if (lost.length === 0) return "";
  return `${lost.length === 1 ? "A post" : `${lost.length} posts`} already went up from ${shortDayLabel(lost[0])}. Keep the start on or before that day and move only "Renews on".`;
}

/**
 * The plan on the new dates: posted pieces stay as they are; an unposted one whose day has passed, or is outside
 * the new dates, loses its day (kept in its notes) — else the restarted month opens full of "late" posts.
 */
export function restartedItems(items: SmmContentItem[], next: Pick<SmmCycle, "startDate" | "endDate">, today: string): SmmContentItem[] {
  return (items || []).map((i) => {
    if (isPosted(i) || !i.uploadDate || (i.uploadDate >= today && isOwnDay(next, i.uploadDate))) return i;
    const was = `Was planned for ${shortDayLabel(i.uploadDate)}, before the month was restarted.`;
    return { ...i, uploadDate: null, uploadTime: null, notes: [i.notes?.trim(), was].filter(Boolean).join("\n") };
  });
}
