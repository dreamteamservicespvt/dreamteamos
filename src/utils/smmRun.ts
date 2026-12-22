/**
 * A client's months are ONE run — Month 1 → Month 2 → Month 3 (owner, 2026-12-22).
 *
 * ── The bug this closes ───────────────────────────────────────────────────────────────────────
 * "The client finished the first month and took the second: it should be a renewal, but a new card is
 * created." A month was linked to the one before it only when the salesperson pressed **Renew**. The same
 * client sold through the ordinary Add Sale (or a My Clients upsell) opened an unrelated "Month 1": a new
 * card with no team, while the old card stayed under Expired asking to be renewed. So:
 *   • the sale form and the month's creation look for the client's last month themselves (`openMonthOf`);
 *   • months already split are joined when the board opens (`splitMonths().join`);
 *   • a pair only a person can judge — one number, two business names; or one name on two numbers — is
 *     asked about on the board (`splitMonths().ask`), never guessed: one owner may run two shops.
 *
 * Pure: no React, no Firestore.
 */
import { daysBetween } from "@/utils/smmPlan";
import { cyclePhase } from "@/utils/smmPackage";
import type { SmmCampaign } from "@/types/smm";

/**
 * How many days the next month may share with the one before and still be its renewal: a renewal recorded a few
 * days early used to start on the sale day, and a pause (at most 15 days) moves the old end date later.
 * More than this is two months running side by side, not one after the other.
 */
export const MAX_SHARED_DAYS = 15;

const gone = (c: Pick<SmmCampaign, "status">) => c.status === "removed" || c.status === "deleted";
const usable = (c: SmmCampaign) => !gone(c) && !!c.cycle?.startDate && !!c.cycle?.endDate;

const plainName = (s: string | null | undefined) => (s || "").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");

/** The same business, however it was typed: "Sri Sai Silks" = "sri sai silks." = "Sri Sai Silks Kakinada". */
export function sameBusinessName(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = plainName(a);
  const y = plainName(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.length >= 5 && long.includes(short);
}

/**
 * The client's last month that nothing follows — the one a new month renews. `months` are one client's.
 * A month marked "not renewing" counts: a client who comes back continues their run. A forward link to a
 * month that is gone is no link. Null for a new client.
 */
export function openMonthOf(months: SmmCampaign[], ownId?: string): SmmCampaign | null {
  const live = months.filter((c) => c.id !== ownId && usable(c));
  const ids = new Set(live.map((c) => c.id));
  return live
    .filter((c) => !c.renewal?.nextCampaignId || !ids.has(c.renewal.nextCampaignId))
    .sort((a, b) => b.cycle.startDate.localeCompare(a.cycle.startDate))[0] || null;
}

export interface SplitPair { prev: SmmCampaign; next: SmmCampaign }

/**
 * The months on the board that are one client's run but not linked: `join` — certainly (same number, same
 * business, one after the other); `ask` — a person must say (see the header). `prev` is always a month with no
 * decision, `next` one that renews nothing; a month marked "Different business" is never offered again.
 */
export function splitMonths(months: SmmCampaign[]): { join: SplitPair[]; ask: SplitPair[] } {
  const join: SplitPair[] = [];
  const ask: SplitPair[] = [];
  const taken = new Set<string>();
  const live = months.filter(usable).sort((a, b) => a.cycle.startDate.localeCompare(b.cycle.startDate));
  for (const next of live) {
    if (next.renewalOf || next.separateBusiness) continue;
    const before = live.filter((c) => c.id !== next.id && !taken.has(c.id) && c.status === "active"
      && c.cycle.startDate < next.cycle.startDate
      && !c.renewal?.nextCampaignId && c.renewal?.state !== "won" && c.renewal?.state !== "lost"
      && daysBetween(next.cycle.startDate, c.cycle.endDate) <= MAX_SHARED_DAYS).reverse();
    const samePhone = before.filter((c) => !!c.clientPhoneId && c.clientPhoneId === next.clientPhoneId);
    const sure = samePhone.find((c) => sameBusinessName(c.businessName || c.clientName, next.businessName || next.clientName));
    const maybe = sure ? null : samePhone[0]
      || before.find((c) => c.soldBy === next.soldBy && !!plainName(c.businessName) && plainName(c.businessName) === plainName(next.businessName));
    const prev = sure || maybe;
    if (!prev) continue;
    taken.add(prev.id);
    (sure ? join : ask).push({ prev, next });
  }
  return { join, ask };
}

/**
 * Next months shown ON the card of the month before, by that month's id: a client renewed early has the
 * running month and the coming one, and two cards read as two clients. Until the running month ends, the
 * coming one is a line on its card. `cardIds` are the months that have a card in Ongoing or Paused.
 */
export function comingMonths(months: SmmCampaign[], cardIds: Set<string>, today: string): Map<string, SmmCampaign> {
  const out = new Map<string, SmmCampaign>();
  const byId = new Map(months.map((c) => [c.id, c]));
  for (const next of months) {
    if (!usable(next) || next.status !== "active" || next.pileOverride || !next.renewalOf) continue;
    const prev = byId.get(next.renewalOf);
    if (!prev || !cardIds.has(prev.id) || prev.renewal?.nextCampaignId !== next.id) continue;
    if (cyclePhase(prev.cycle, today) !== "ended") out.set(prev.id, next);
  }
  return out;
}
