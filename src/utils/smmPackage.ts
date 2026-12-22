/**
 * A social-media month as a package: its dates, its video length, its pace, and who may do what
 * with it (2026-10-03).
 *
 * Pure — no Firestore, no React. `smmPlan` holds what a month owes and what has been delivered;
 * this is the layer above it that every screen of the section turns into a decision: the board's
 * tabs and tiles, the card's pace, the tech side's setup, the renewal. Kept in one file so the
 * board, the month page, the setup dialog and the services cannot hold different opinions about
 * when a month ends or whether it is behind.
 */

import { CLIP_SECONDS, clipChoiceLabel, durationForClips, humanDuration } from "@/utils/assignmentDuration";
import {
  clientWaitSummary, dayToDate, daysBetween, daysLeftInCycle, fulfilment, isOverdue, isOwnDay, isPosted, isoDay,
  itemDatedOutside, lastOwnDay, ownDayCount,
} from "@/utils/smmPlan";

/*
  The month's own days live in smmPlan (the layer below, which `fulfilment` needs them in); they are
  re-exported here because this is where every screen looks for a month's date rules (2026-10-15).
*/
export { isOwnDay, itemDatedOutside, lastOwnDay, ownDayCount } from "@/utils/smmPlan";
import { SMM_RENEWAL_NOTICE_DAYS } from "@/utils/smmReminders";
import { activePause } from "@/utils/smmPause";
import {
  SMM_ITEM_STATUSES, SMM_PLATFORMS,
  type SmmAssignee, type SmmCampaign, type SmmContentItem, type SmmContentKind, type SmmCycle, type SmmItemStatus,
  type SmmPlatform, type SmmRenewalPrefill, type SmmTeam,
} from "@/types/smm";
import type { Lead, OrderTrack, SaleDetail, WorkAssignment } from "@/types";

/* ── How long each video is ─────────────────────────────────────────────────────────────────── */

/** Four 8-second clips — a 32-second video — is what most months are sold as. */
export const DEFAULT_SMM_CLIPS_PER_VIDEO = 4;

/** The lengths offered first: 16, 32, 48 and 64 seconds. Anything else goes in the custom box. */
export const SMM_CLIP_PRESETS: readonly number[] = [2, 4, 6, 8];

/** The AI studio's own ceiling — it builds at most 120 seconds (see utils/assignmentFormSpec). */
export const MAX_SMM_CLIPS_PER_VIDEO = 15;

/** A typed or stored clip count, made safe: whole, at least 1, at most the studio's ceiling. */
export function normaliseClipsPerVideo(n: unknown): number {
  const v = Math.floor(Number(n));
  if (!Number.isFinite(v) || v < 1) return DEFAULT_SMM_CLIPS_PER_VIDEO;
  return Math.min(MAX_SMM_CLIPS_PER_VIDEO, v);
}

/** The month's clips per video — 4 when it was never set (every month before 2026-10-03). */
export function clipsPerVideoOf(c?: { clipsPerVideo?: number | null } | null): number {
  return c?.clipsPerVideo ? normaliseClipsPerVideo(c.clipsPerVideo) : DEFAULT_SMM_CLIPS_PER_VIDEO;
}

/** Seconds of finished video for that many clips. */
export function videoSeconds(clips: number): number {
  return normaliseClipsPerVideo(clips) * CLIP_SECONDS;
}

/** "4 clips · 32 sec" — clips first, the way the production side counts. */
export function videoLengthLabel(clips: number): string {
  return clipChoiceLabel(normaliseClipsPerVideo(clips));
}

/** "32s" — the duration string a work assignment and the AI studio speak. */
export function videoDuration(clips: number): string {
  return durationForClips(normaliseClipsPerVideo(clips));
}

/** "4 videos × 32 sec" — the line every card reads. Empty when the month owes no AI video. */
export function videosLine(c: Pick<SmmCampaign, "commitments"> & { clipsPerVideo?: number | null }): string {
  const n = Math.max(0, Math.floor(c.commitments?.ai_ad || 0));
  if (!n) return "";
  return `${n} video${n === 1 ? "" : "s"} × ${humanDuration(videoSeconds(clipsPerVideoOf(c)))}`;
}

/* ── The month's dates ──────────────────────────────────────────────────────────────────────── */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/**
 * The same day N months on, clamped to that month's last day: 3 Oct → 3 Nov, 31 Jan → 28 Feb
 * (29 in a leap year). Invalid input comes back unchanged.
 */
export function addMonthsIso(iso: string, months: number): string {
  const d = dayToDate(iso);
  if (!d) return iso;
  const target = new Date(d.getFullYear(), d.getMonth() + months, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(d.getDate(), lastDay));
  return isoDay(target);
}

/** The day of the month (1–31) of a `yyyy-MM-dd`, or 0 when it is not a date. */
const dayOfMonth = (iso: string | null | undefined): number => dayToDate(iso)?.getDate() || 0;

/**
 * The day after `startIso`'s month on which the client's run is billed: `anchorDay` of the next
 * calendar month, clamped to that month's length — 28 Feb with anchor 31 → 31 Mar, 31 Jan → 28 Feb.
 */
function nextAnchorDate(startIso: string, anchorDay: number): string {
  const d = dayToDate(startIso);
  if (!d) return startIso;
  const target = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(anchorDay, lastDay));
  return isoDay(target);
}

/**
 * A month as the business sells it: from the start date to the same date next month — the end date
 * being the RENEWAL DAY, not one of the month's own days (2026-10-15, see smmPlan `lastOwnDay`).
 *
 * ── Why not thirty days ──────────────────────────────────────────────────────────────────────
 * Until 2026-10-03 a month ran thirty days (sold on the 22nd, ended on the 21st). That is not how
 * the client is billed — "from the 3rd to the 3rd" is — so a month that ended two days before the
 * client expected was a renewal conversation started on the wrong foot. The next month starts on
 * this end date, so a client who renews stays on the same date every month.
 *
 * ── The billing day survives a short month (2026-10-15) ──────────────────────────────────────
 * "Same date next month" clamps: 31 Jan → 28 Feb. The renewal then started on 28 Feb and ran to
 * 28 Mar, and a client sold on the 31st was on the 28th for ever. `anchorDay` is the day the client is
 * billed on: the end is that day of the next month, clamped to the month's length (28 Feb → 31 Mar
 * with anchor 31), and the cycle remembers it (`SmmCycle.anchorDay`) while it differs from the start's
 * own day. Only an anchor AFTER the start's day is honoured — that is the only way a clamp can have
 * moved it; anything else is the start's own day (absent = legacy, the start's day).
 *
 * An end date somebody typed is honoured when it is after the start; anything else falls back to
 * the rule.
 */
export function monthCycle(startIso: string, endIso?: string | null, anchorDay?: number | null): SmmCycle {
  const start = dayToDate(startIso) ? startIso : isoDay(new Date());
  const startDay = dayOfMonth(start);
  const anchor = anchorDay && Number.isInteger(anchorDay) && anchorDay > startDay && anchorDay <= 31 ? anchorDay : startDay;
  const end = endIso && dayToDate(endIso) && endIso > start ? endIso : nextAnchorDate(start, anchor);
  return { month: start.slice(0, 7), startDate: start, endDate: end, ...(anchor !== startDay ? { anchorDay: anchor } : {}) };
}

/** The day of the month a cycle is billed on: its `anchorDay`, else its start's own day. */
export function anchorDayOf(cycle: Pick<SmmCycle, "startDate" | "anchorDay">): number {
  return cycle.anchorDay || dayOfMonth(cycle.startDate);
}

/**
 * The month that follows `prev` — what every renewal is built with (2026-10-15).
 *
 * Starts on `start` (default: `prev`'s end date, its renewal day). When it starts exactly there — the
 * client renewed in time — it keeps the client's billing day (`anchorDayOf(prev)`), so 31 Jan → 28 Feb
 * is followed by 28 Feb → 31 Mar, not 28 Mar. A month that starts later (the client had a gap) is
 * billed on its own new start day.
 */
export function nextCycleAfter(prev: Pick<SmmCycle, "startDate" | "endDate" | "anchorDay">, start?: string | null): SmmCycle {
  const from = start && dayToDate(start) ? start : prev.endDate;
  return monthCycle(from, null, from === prev.endDate ? anchorDayOf(prev) : null);
}

export type SmmPhase = "upcoming" | "running" | "ended";

/**
 * Before its first day, on one of its own days, or over (from its end date — the renewal day — on).
 *
 * ── The end date is not a running day (owner, 2026-10-15) ─────────────────────────────────────
 * It was: on 6 Oct "6 Sep → 6 Oct" and "6 Oct → 6 Nov" were both running. Now a month runs while
 * start ≤ today < end, and on the renewal day it has ended — On hold if nobody renewed it.
 */
export function cyclePhase(cycle: SmmCycle, today: string): SmmPhase {
  if (today < cycle.startDate) return "upcoming";
  if (today > lastOwnDay(cycle)) return "ended";
  return "running";
}

/**
 * How much of the month has gone, 0 to 1, over its OWN days — today counts as gone, so the last own day
 * (the day before the renewal day) reads 1.
 */
export function cycleElapsed(cycle: SmmCycle, today: string): number {
  const total = ownDayCount(cycle);
  const gone = daysBetween(cycle.startDate, today) + 1;
  return Math.max(0, Math.min(1, gone / total));
}

/**
 * "12 days left", "Last day", "Starts in 3 days", "Ended today", "Ended yesterday" — one sentence for
 * every screen, counted from `daysLeftInCycle` like the bell and the renewal chip (2026-10-15).
 *
 * The month's last own day (the day before its end date) reads "Last day"; the end date itself is the
 * renewal day, when the month has ended ("Ended today"). The card once said "Last day" on the day after
 * a month ended; then, until 2026-10-15, on the renewal day — while the chip beside it said "Renewal is
 * today".
 */
export function cycleTimeLabel(cycle: SmmCycle, today: string): string {
  if (today < cycle.startDate) {
    const n = daysBetween(today, cycle.startDate);
    return n === 1 ? "Starts tomorrow" : `Starts in ${n} days`;
  }
  const left = daysLeftInCycle(cycle, today);
  if (left > 1) return `${left} days left`;
  if (left === 1) return "Last day";
  if (left === 0) return "Ended today";
  return left === -1 ? "Ended yesterday" : `Ended ${-left} days ago`;
}

/** "3 Oct 2026". */
export function dayLabel(iso: string | null | undefined): string {
  const d = dayToDate(iso);
  return d ? `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}` : "—";
}

/** "3 Oct" — for places that already say which year it is. */
export function shortDayLabel(iso: string | null | undefined): string {
  const d = dayToDate(iso);
  return d ? `${d.getDate()} ${MONTHS[d.getMonth()]}` : "—";
}

/** "October 2026" — what a month is called, from the day it started. */
export function monthLabel(iso: string | null | undefined): string {
  const d = dayToDate(iso);
  return d ? `${MONTHS_LONG[d.getMonth()]} ${d.getFullYear()}` : "";
}

/** "3 Oct → 3 Nov 2026" — a month's dates in one breath, as the client is billed (end = renewal day). */
export function cycleRangeLabel(cycle: SmmCycle): string {
  return `${shortDayLabel(cycle.startDate)} → ${dayLabel(cycle.endDate)}`;
}

/**
 * "6 Sep – 5 Oct" — the month's OWN days, first to last (2026-10-15): what a warning about a date
 * outside the month names, so the reader sees that the renewal day (6 Oct) is not one of them.
 */
export function ownDaysLabel(cycle: Pick<SmmCycle, "startDate" | "endDate">): string {
  return `${shortDayLabel(cycle.startDate)} – ${shortDayLabel(lastOwnDay(cycle))}`;
}

/* ── Pieces dated outside the month (2026-10-15) ──────────────────────────────────────────────── */

/**
 * The month's pieces split by their dates: `inside` count toward it (dated on one of its own days, or
 * undated), `outside` do not (smmPlan `itemDatedOutside` — a post dated on the renewal day is the next
 * month's). Order kept.
 */
export function splitByMonthDates<T extends Pick<SmmContentItem, "uploadDate">>(
  items: T[],
  cycle: Pick<SmmCycle, "startDate" | "endDate"> | null | undefined,
): { inside: T[]; outside: T[] } {
  const inside: T[] = [];
  const outside: T[] = [];
  for (const item of items) (itemDatedOutside(item, cycle) ? outside : inside).push(item);
  return { inside, outside };
}

/**
 * "3 posts are dated outside 6 Sep – 5 Oct" — the amber line on the card, the month page, the timeline
 * and the renewal popup. Empty when there are none.
 */
export function datedOutsideLine(count: number, cycle: Pick<SmmCycle, "startDate" | "endDate">): string {
  if (count <= 0) return "";
  return `${count} ${count === 1 ? "post is" : "posts are"} dated outside ${ownDaysLabel(cycle)}`;
}

/** The hint after that line — the fix is the date, in the Content list. */
export const DATED_OUTSIDE_HINT =
  "They don't count toward this month. If they belong to it, fix their upload dates in the Content list.";

/**
 * Where a new ad run starts by default (2026-10-15): today while the month is running, else the
 * month's first day — so a run added on a month that has ended or not begun is inside its dates (its
 * reports count on the month's report only on its own days, smmPlan `monthAdReports`).
 */
export function defaultAdRunStart(cycle: SmmCycle | null | undefined, today: string): string {
  if (!cycle?.startDate) return today;
  return cyclePhase(cycle, today) === "running" ? today : cycle.startDate;
}

/* ── Pace: time gone against work posted ────────────────────────────────────────────────────── */

export type SmmPaceState = "done" | "on_track" | "behind" | "upcoming" | "ended_short" | "nothing";

export interface SmmPace {
  state: SmmPaceState;
  /** How many posts short of where the month should be by now. */
  behindBy: number;
  /** Posts there should be by today if they were spread evenly over the month. */
  expected: number;
  posted: number;
  committed: number;
}

/**
 * Whether the month is keeping up with its own calendar.
 *
 * ── Why this and not the percentage ───────────────────────────────────────────────────────────
 * "50% posted" means two opposite things on the 5th and on the 28th. The question a leader scanning
 * twenty clients asks is "who is behind", and that is the posts done against the posts there should
 * be by now — the month's quota spread evenly over its days, rounded down so a month is never
 * called behind for a post that is not due yet.
 */
export function paceOf(campaign: Pick<SmmCampaign, "items" | "commitments" | "cycle">, today: string): SmmPace {
  const f = fulfilment(campaign);
  const base = { posted: f.posted, committed: f.committed };
  if (f.committed === 0) return { state: "nothing", behindBy: 0, expected: 0, ...base };
  if (f.complete) return { state: "done", behindBy: 0, expected: f.committed, ...base };
  const phase = cyclePhase(campaign.cycle, today);
  if (phase === "upcoming") return { state: "upcoming", behindBy: 0, expected: 0, ...base };
  if (phase === "ended") {
    return { state: "ended_short", behindBy: f.committed - f.posted, expected: f.committed, ...base };
  }
  const expected = Math.floor(f.committed * cycleElapsed(campaign.cycle, today));
  const behindBy = Math.max(0, expected - f.posted);
  return { state: behindBy > 0 ? "behind" : "on_track", behindBy, expected, ...base };
}

/** The pace in words: "On track", "Behind by 2", "All posted", "2 not posted". */
export function paceLabel(p: SmmPace): string {
  switch (p.state) {
    case "done": return "All posted";
    case "on_track": return "On track";
    case "behind": return `Behind by ${p.behindBy}`;
    case "upcoming": return "Not started yet";
    case "ended_short": return `${p.behindBy} not posted`;
    default: return "Nothing committed";
  }
}

/* ── One block per piece, for the bars ──────────────────────────────────────────────────────── */

/** The colour a piece is drawn in. `late` overrides everything that is not posted. */
export type SmmTone = "idle" | "work" | "wait" | "ready" | "done" | "late";

export interface SmmSegment {
  id: string;
  tone: SmmTone;
  title: string;
  uploadDate: string | null;
  status: SmmItemStatus;
  /**
   * Dated outside the month's own days (2026-10-15) — drawn apart, and never counted as this month's
   * post even when `tone` is "done". False when no month was given.
   */
  outside: boolean;
}

export function toneOf(item: SmmContentItem, today: string): SmmTone {
  if (isPosted(item)) return "done";
  if (isOverdue(item, today)) return "late";
  return SMM_ITEM_STATUSES.find((s) => s.key === item.status)?.tone || "idle";
}

/** Furthest along on the left, so the bar fills like a bar; anything late sits at the end in red. */
const TONE_ORDER: Record<SmmTone, number> = { done: 0, ready: 1, wait: 2, work: 3, idle: 4, late: 5 };

/** The legend, in bar order. One list for every screen, so a colour means the same thing everywhere. */
export const SMM_TONE_LEGEND: { tone: SmmTone; label: string }[] = [
  { tone: "done", label: "Posted" },
  { tone: "ready", label: "Approved / scheduled" },
  { tone: "wait", label: "With the client" },
  { tone: "work", label: "Being made" },
  { tone: "idle", label: "Planned" },
  { tone: "late", label: "Late" },
];

/**
 * One block per piece the month owes of this kind — extra work is a gift or an invoice, not a target.
 * Given the month's dates, a piece dated outside them is flagged `outside` and sorted after the rest:
 * it is not this month's (2026-10-15), whatever stage it reached.
 */
export function kindSegments(
  items: SmmContentItem[],
  kind: SmmContentKind,
  today: string,
  cycle?: Pick<SmmCycle, "startDate" | "endDate"> | null,
): SmmSegment[] {
  return items
    .filter((i) => i.kind === kind && !i.extra)
    .map((i) => {
      const outside = itemDatedOutside(i, cycle);
      return {
        id: i.id,
        tone: toneOf(i, today),
        title: `${i.title?.trim() || "Untitled"}${outside ? " — dated outside this month" : ""}`,
        uploadDate: i.uploadDate,
        status: i.status,
        outside,
      };
    })
    .sort((a, b) => Number(a.outside) - Number(b.outside) || TONE_ORDER[a.tone] - TONE_ORDER[b.tone]);
}

/* ── What needs whom ────────────────────────────────────────────────────────────────────────── */

/* ── The accounts a month covers (2026-10-05) ───────────────────────────────────────────────── */

/**
 * A list of accounts made safe: known accounts only, each once, in the order the app always lists them
 * (Instagram, Facebook, YouTube, LinkedIn, X) so two equal choices compare equal.
 */
export function cleanPlatforms(list: readonly unknown[] | null | undefined): SmmPlatform[] {
  const wanted = new Set(list || []);
  return SMM_PLATFORMS.map((p) => p.key).filter((k) => wanted.has(k));
}

const samePlatforms = (a: readonly SmmPlatform[] | null | undefined, b: readonly SmmPlatform[] | null | undefined) =>
  cleanPlatforms(a).join() === cleanPlatforms(b).join();

/**
 * The month's pieces once its accounts change in setup (2026-10-05).
 *
 * ── Why the pieces follow, and which ones ─────────────────────────────────────────────────────
 * Every piece carries the accounts it goes on, copied from the month when it was planned. The accounts
 * were only ever chosen on the sale, so a client who added YouTube a week in had no way onto the plan.
 * Setup now changes them, and the plan has to agree with it, or the next post still goes on the old
 * accounts and nobody notices until the client asks where their YouTube posts are:
 *   • a piece already POSTED keeps the accounts it went on — that is history, and its links are there;
 *   • a piece still on the month's old accounts (nobody chose differently for it) takes the new ones;
 *   • a piece somebody gave its own accounts keeps that choice, minus any account the month dropped —
 *     and if that leaves it on none, it goes on the month's accounts.
 * Returns the same array when nothing changes, so a setup saved without touching accounts writes nothing.
 */
export function itemsForAccounts(
  items: SmmContentItem[],
  before: readonly SmmPlatform[] | null | undefined,
  after: readonly SmmPlatform[],
): SmmContentItem[] {
  const next = cleanPlatforms(after);
  if (samePlatforms(before, next)) return items;
  let changed = false;
  const out = items.map((item) => {
    if (isPosted(item)) return item;
    const own = cleanPlatforms(item.platforms);
    const kept = own.filter((p) => next.includes(p));
    const platforms = samePlatforms(own, before) || kept.length === 0 ? next : kept;
    if (samePlatforms(own, platforms)) return item;
    changed = true;
    return { ...item, platforms };
  });
  return changed ? out : items;
}

/** The client's page links for the accounts the month covers — a box the form no longer shows is not kept. */
export function linksForAccounts(
  links: Partial<Record<SmmPlatform, string>> | null | undefined,
  platforms: readonly SmmPlatform[],
): Partial<Record<SmmPlatform, string>> | null {
  if (!links) return null;
  const out: Partial<Record<SmmPlatform, string>> = {};
  for (const p of cleanPlatforms(platforms)) if (links[p]?.trim()) out[p] = links[p]!.trim();
  return Object.keys(out).length ? out : null;
}

/** Somebody holds at least one of the three jobs. Assistants alone are not a team. */
export function hasTeam(team: SmmTeam | null | undefined): boolean {
  return !!(team?.creator?.uid || team?.publisher?.uid || team?.marketer?.uid);
}

/** A running (or about to start) month with nobody on it — the tech side's half of the handover. */
export function needsSetup(c: SmmCampaign, today: string): boolean {
  if (c.status !== "active" || c.history) return false;
  if (cyclePhase(c.cycle, today) === "ended") return false;
  return !hasTeam(c.team);
}

/**
 * A month ending within the notice window — or already ended — with no renewal decision.
 *
 * A history month counts too since 2026-10-05: one still on the board (`active`) is on hold — the old
 * client's last month, waiting for its salesperson's Renew — so it shows "Renewal overdue" and Renew like
 * any month that ended undecided. A history month a later month followed is filed (`completed`) and never
 * gets here.
 */
export function renewalDue(c: SmmCampaign, today: string, withinDays = SMM_RENEWAL_NOTICE_DAYS): boolean {
  if (c.status !== "active") return false;
  if (renewalDecided(c.renewal)) return false;
  // A history month only ever as one on hold — it has no countdown of its own to warn about.
  if (c.history && !isOnHold(c, today)) return false;
  return daysLeftInCycle(c.cycle, today) <= withinDays;
}

/** A renewal decision has been made: the next month is linked or won, or the client is not renewing. */
const renewalDecided = (r: SmmCampaign["renewal"] | null | undefined): boolean =>
  !!r?.nextCampaignId || r?.state === "won" || r?.state === "lost";

/**
 * On hold (owner, 2026-10-05: "if the social is not renewal then keep it as hold").
 *
 * A month whose last day has passed with nothing decided about the next one — not renewed, not marked
 * not renewing. On hold starts ON the end date, the renewal day (owner, 2026-10-15: "On hold starts on
 * 6 Oct if not renewed" — `cyclePhase`). It stays on the board under its own "On hold" count, said in those words, until the
 * salesperson renews it (filed as renewed) or says the client is not renewing (filed as not renewed —
 * the owner's choice: "On hold" means only "no decision yet"). A month recorded after it ended (history)
 * is on hold too when nothing follows it: an old client's last month is a renewal nobody has made yet.
 * Before this, an ended month read "Off track — Month ended with 3 posts not live", and a history month
 * was filed under Finished the moment it was added — so the board had no month for the client at all
 * (the owner's AIRAVATH: "already has a month on these dates", but no month on the board).
 */
/**
 * Paused today (2026-11-05, `utils/smmPause`): a running month the client asked to hold — its renewal day
 * already moved by the paused days.
 * A paused month is never On hold: it has not ended.
 */
export function isPaused(c: Pick<SmmCampaign, "status" | "history" | "pause" | "pauses">, today: string): boolean {
  return c.status === "active" && !c.history && !!activePause(c, today);
}

export function isOnHold(c: Pick<SmmCampaign, "status" | "cycle" | "renewal">, today: string): boolean {
  if (c.status !== "active" || !c.cycle) return false;
  if (cyclePhase(c.cycle, today) !== "ended") return false;
  return !renewalDecided(c.renewal);
}

/**
 * Where a month recorded after its dates (history) is filed (2026-10-05):
 *   • followed — a next month is linked, or the client has any later month (one who came back after a
 *     gap) → `completed`, under Finished, as every history month was before;
 *   • the client is not renewing → `lapsed`;
 *   • otherwise `active` — on hold on the board (`isOnHold`) until the salesperson renews it.
 */
export function historyFiling(
  renewal: SmmCampaign["renewal"] | null | undefined,
  followed: boolean,
): "active" | "completed" | "lapsed" {
  if (followed || renewal?.nextCampaignId || renewal?.state === "won") return "completed";
  if (renewal?.state === "lost") return "lapsed";
  return "active";
}

/**
 * The history months on hold that a later month of the same client has followed — to be filed as
 * `completed`: the client's run went on, so that month is no renewal still to be made. Only history
 * months: a month that ran in the app is its salesperson's renewal to decide (Renew, or Not renewing).
 * `months` may hold several clients' months; gone ones (removed, deleted) follow nothing.
 */
export function historyMonthsFollowed(months: SmmCampaign[], today: string): SmmCampaign[] {
  const live = months.filter((m) => m.status !== "removed" && m.status !== "deleted" && !!m.cycle && !!m.clientPhoneId);
  return live.filter((c) => c.history && isOnHold(c, today)
    && live.some((m) => m.id !== c.id && m.clientPhoneId === c.clientPhoneId && m.cycle.startDate > c.cycle.startDate));
}

/**
 * The three ways a running month quietly fails: work past its date, the client sitting on an
 * approval, or the month running out with nobody saying what happens next.
 */
export function needsAttention(c: SmmCampaign, today: string): boolean {
  if (c.status !== "active" || c.history) return false;
  const late = c.items.some((i) => isOverdue(i, today));
  const waiting = clientWaitSummary(c.items).openCount > 0;
  const endedOpen = cyclePhase(c.cycle, today) === "ended";
  return late || waiting || endedOpen;
}

/**
 * What a month that has run out of days should now be filed as — or null to leave it running.
 *
 * Renewed once the salesperson's renewal has opened the next month, lapsed once they have said the
 * client is not renewing. Anything else stays active past its end on purpose: that is a renewal
 * nobody has decided, and it belongs in front of people rather than filed away — on hold
 * (`isOnHold`). There is no scheduler on this stack, so this runs when an overseer opens the board
 * (services/smm). A history month on hold is filed the same way once it is decided (2026-10-05).
 */
export function closingStatus(c: SmmCampaign, today: string): "renewed" | "lapsed" | null {
  if (c.status !== "active") return null;
  if (cyclePhase(c.cycle, today) !== "ended") return null;
  if (c.renewal?.nextCampaignId || c.renewal?.state === "won") return "renewed";
  if (c.renewal?.state === "lost") return "lapsed";
  return null;
}

/* ── Renewal ────────────────────────────────────────────────────────────────────────────────── */

/**
 * The day a renewal month starts by default: the old month's END DATE — its renewal day, the first day
 * that is no longer its own — so the client stays on the same date every month. Its end follows from
 * `nextCycleAfter`, which keeps the client's billing day.
 *
 * ── Never "today" (owner, 2026-10-15) ─────────────────────────────────────────────────────────
 * It used to be the old end date when renewed by then, else the day the renewal was recorded — so a
 * renewal typed in three days late silently started three days late, and the sale form's "the next month
 * starts …" (worked out when the form opened) could differ from what was saved. The owner: a renewal
 * defaults to the old month's end date ALWAYS; the sale form's "Month starts on" is where a real gap is
 * typed (`SmmSaleSpec.startDate`). `today` is no longer read; the parameter stays for older callers.
 */
export function renewalStartDate(prev: SmmCycle, _today?: string): string {
  return prev.endDate;
}

/**
 * What the sale form opens on when the salesperson presses Renew on this month — "Month starts on" opens
 * on its end date (`renewalStartDate`), and that is the date saved unless the salesperson changes it.
 */
export function renewalPrefillOf(c: SmmCampaign, _today?: string): SmmRenewalPrefill {
  return {
    campaignId: c.id,
    businessName: c.businessName || c.clientName,
    packageKey: c.packageKey,
    platforms: c.platforms || [],
    clipsPerVideo: c.clipsPerVideo ?? null,
    monthLabel: monthLabel(c.cycle.startDate),
    nextStart: renewalStartDate(c.cycle),
    previousEnd: c.cycle.endDate,
    ...(_today && !c.history && cyclePhase(c.cycle, _today) === "ended" && c.items && fulfilment(c).posted === 0 ? { nothingPosted: true } : {}),
  };
}

/** Where the Renew button sends the salesperson: their lead for this client, sale form open on SMM. */
export function renewalLeadUrl(leadId: string, campaignId: string): string {
  return `/sales/leads?lead=${encodeURIComponent(leadId)}&sale=1&category=social_media_management&renew=${encodeURIComponent(campaignId)}`;
}

/* ── The renewal countdown popup (2026-10-03) ───────────────────────────────────────────────── */

/**
 * The salesperson's popup starts three days before the renewal date.
 *
 * ── Why three, when the dashboard card says five ─────────────────────────────────────────────
 * The owner asked for it: the card is a list a salesperson reads when they choose to, and five days
 * gives them time to plan the call. The popup interrupts, so it is kept to the last three days —
 * "3 days, 2 days, 1 day, today" — where it means "make the call now, with this report in hand".
 */
export const SMM_RENEWAL_POPUP_DAYS = 3;

/**
 * Whole days from today to the renewal date — the month's end date, which is also the day a renewed
 * month starts (`renewalStartDate`). 3, 2, 1, then 0 on the day itself; negative once it has passed.
 *
 * The same number as `daysLeftInCycle` since 2026-10-15 — the end date is the renewal day, not one of
 * the month's own days, so "days left in the month" and "days to renewal" are one count, and the bell,
 * the card's time line and its renewal chip can no longer disagree.
 */
export function daysToRenewal(cycle: SmmCycle, today: string): number {
  return daysLeftInCycle(cycle, today);
}

/**
 * "Renewal in 4 days", "Renewal tomorrow", "Renewal is today", "Renewal was 2 days ago" — from
 * `daysToRenewal`: the card's renewal chip, the renewals card, the Money tab and the bell's words.
 */
export function renewalWhenLabel(days: number): string {
  if (days > 1) return `Renewal in ${days} days`;
  if (days === 1) return "Renewal tomorrow";
  if (days === 0) return "Renewal is today";
  return days === -1 ? "Renewal was yesterday" : `Renewal was ${-days} days ago`;
}

/** "3 days to renewal", "1 day to renewal — tomorrow", "Renewal is today". */
export function renewalCountdownLabel(days: number): string {
  if (days > 1) return `${days} days to renewal`;
  if (days === 1) return "1 day to renewal — tomorrow";
  if (days === 0) return "Renewal is today";
  return "Renewal date has passed";
}

export type SmmCountdownState = "past" | "now" | "next";

export interface SmmCountdownStep {
  days: number;
  /** "3 days", "2 days", "1 day", "Renewal day". */
  label: string;
  state: SmmCountdownState;
}

/**
 * The four stops of the countdown — 3 days, 2 days, 1 day, renewal day — each marked as gone,
 * today, or still to come. Drawn as a strip so the salesperson sees where they are in the run-up
 * at a glance, not just a number.
 */
export function renewalCountdownSteps(days: number, from = SMM_RENEWAL_POPUP_DAYS): SmmCountdownStep[] {
  const steps: SmmCountdownStep[] = [];
  for (let d = from; d >= 0; d -= 1) {
    steps.push({
      days: d,
      label: d === 0 ? "Renewal day" : `${d} day${d === 1 ? "" : "s"}`,
      state: d > days ? "past" : d === days ? "now" : "next",
    });
  }
  return steps;
}

/**
 * The salesperson's own months whose renewal date is within the popup's three days (or is today),
 * with no decision yet — soonest first.
 *
 * Same "no decision" rule as `renewalDue` (a renewal linked, won or lost ends it; a pitch does not —
 * the client still has to say yes). A month that has already passed its date is left to the
 * dashboard card and the board: the countdown is over, and a popup saying "−2 days" helps nobody.
 */
export function renewalPopupMonths(
  campaigns: SmmCampaign[],
  uid: string,
  today: string,
  withinDays = SMM_RENEWAL_POPUP_DAYS,
): SmmCampaign[] {
  return campaigns
    // Days left and days to renewal are one count since 2026-10-15 (the end date is the renewal day).
    .filter((c) => c.soldBy === uid && renewalDue(c, today, withinDays))
    .filter((c) => {
      const d = daysToRenewal(c.cycle, today);
      return d >= 0 && d <= withinDays;
    })
    .sort((a, b) => a.cycle.endDate.localeCompare(b.cycle.endDate));
}

/** Remembers that the salesperson has seen this month's popup today, so it pops once a day, not on every page. */
export function renewalPopupSeenKey(uid: string, campaignId: string, day: string): string {
  return `dts_smm_renewal_popup_${uid}_${campaignId}_${day}`;
}

/**
 * How many of the month's promised pieces sit at each stage — the stacked status bar in the popup and
 * the card's ring. Extra work is left out (it is not what was sold); a promise with no row yet counts
 * as `unplanned`.
 *
 * `outside` (2026-10-15): pieces POSTED with an upload date outside the month's own days — live, but not
 * this month's, so not `done` (smmPlan `isDeliveredInMonth`). A piece not posted keeps its stage
 * wherever it is dated: it is not delivered either way, and late is late. Needs the month's `cycle`;
 * without it nothing is outside, as before.
 */
export function toneCounts(
  campaign: Pick<SmmCampaign, "items" | "commitments"> & { cycle?: SmmCycle | null; carriedOut?: SmmCampaign["carriedOut"] },
  today: string,
): Record<SmmTone, number> & { outside: number; unplanned: number; moved: number; total: number } {
  const counts = { done: 0, ready: 0, wait: 0, work: 0, idle: 0, late: 0 } as Record<SmmTone, number>;
  let outside = 0;
  let rows = 0;
  for (const item of campaign.items) {
    if (item.extra) continue;
    rows += 1;
    if (isPosted(item) && itemDatedOutside(item, campaign.cycle)) {
      outside += 1;
      continue;
    }
    counts[toneOf(item, today)] += 1;
  }
  const committed = Object.values(campaign.commitments || {}).reduce((n, v) => n + Math.max(0, Math.floor(v || 0)), 0);
  /*
    Pieces moved into the next month ("Move them here", `carriedOut`) are owed THERE now (2026-10-15): they
    left this month's plan while its commitments stayed as sold (its report says honestly they were not
    posted in its dates). Counted as `moved` — never as "not started" / "not live" here, which is what the
    gap between commitments and rows made them before.
  */
  const moved = (campaign.carriedOut || []).length;
  const unplanned = Math.max(0, committed - rows - moved);
  return { ...counts, outside, unplanned, moved, total: rows + unplanned };
}

/* ── The team, as jobs ──────────────────────────────────────────────────────────────────────── */

export type SmmSeat = "creator" | "publisher" | "marketer";

/** The order's three tracks, seat by seat — assigning a seat IS assigning that track. */
export const SEAT_TRACKS: Record<SmmSeat, OrderTrack> = {
  creator: "ad_creation",
  publisher: "social_upload",
  marketer: "digital_marketing",
};

export const SMM_SEATS: { seat: SmmSeat; label: string; short: string }[] = [
  { seat: "creator", label: "Makes the content", short: "makes" },
  { seat: "publisher", label: "Posts it", short: "posts" },
  { seat: "marketer", label: "Runs the ads", short: "runs ads" },
];

/**
 * Each person on the month with the jobs they hold — ONE entry per person however many seats, because
 * somebody holding two of the three gets one job card naming both, not two cards for one month.
 */
export function jobsByMember(team: SmmTeam): { uid: string; name: string; tracks: OrderTrack[] }[] {
  const map = new Map<string, { uid: string; name: string; tracks: OrderTrack[] }>();
  for (const { seat } of SMM_SEATS) {
    const who = team[seat];
    if (!who?.uid) continue;
    const entry = map.get(who.uid) || { uid: who.uid, name: who.name, tracks: [] };
    entry.tracks.push(SEAT_TRACKS[seat]);
    map.set(who.uid, entry);
  }
  return [...map.values()];
}

/** The seats as `OrderProgress.tracks` stores them. */
export function tracksFromTeam(team: SmmTeam): Partial<Record<OrderTrack, SmmAssignee>> {
  const out: Partial<Record<OrderTrack, SmmAssignee>> = {};
  for (const { seat } of SMM_SEATS) {
    const who = team[seat];
    if (who?.uid) out[SEAT_TRACKS[seat]] = { uid: who.uid, name: who.name };
  }
  return out;
}

/** The order's tracks back as seats — what the split dialog on Orders hands the month. */
export function teamFromTracks(
  tracks: Partial<Record<OrderTrack, SmmAssignee>>,
  assistants: SmmAssignee[] = [],
): SmmTeam {
  return {
    creator: tracks.ad_creation ?? null,
    publisher: tracks.social_upload ?? null,
    marketer: tracks.digital_marketing ?? null,
    assistants,
  };
}

/* ── Sales already recorded for a number ────────────────────────────────────────────────────── */

export interface SmmSaleOnLead {
  leadId: string;
  itemIndex: number;
  item: SaleDetail;
  /** Whoever owns the lead — the salesperson the sale belongs to. */
  sellerUid: string;
  soldAtMs: number;
}

function tsToMs(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === "number") return ts;
  const t = ts as { toMillis?: () => number; seconds?: number };
  if (typeof t.toMillis === "function") return t.toMillis();
  return typeof t.seconds === "number" ? t.seconds * 1000 : 0;
}

/**
 * Every social-media sale on these leads, oldest first.
 *
 * Reads the legacy single `saleDetails` too — a lead from before `saleItems` existed still holds a
 * sale, and a lookup that skipped it would offer to record that month a second time.
 */
export function smmSalesOnLeads(leads: Lead[]): SmmSaleOnLead[] {
  const out: SmmSaleOnLead[] = [];
  for (const lead of leads) {
    const items = lead.saleItems || (lead.saleDetails ? [lead.saleDetails] : []);
    items.forEach((item, itemIndex) => {
      if (item?.category !== "social_media_management") return;
      out.push({ leadId: lead.id, itemIndex, item, sellerUid: lead.assignedTo, soldAtMs: tsToMs(item.submittedAt) });
    });
  }
  return out.sort((a, b) => a.soldAtMs - b.soldAtMs);
}

/** The day a sale was made, `yyyy-MM-dd` — the default first day of the month it sold. */
export function saleDay(item: Pick<SaleDetail, "submittedAt">, fallback: string): string {
  const ms = tsToMs(item.submittedAt);
  return ms ? isoDay(new Date(ms)) : fallback;
}

/* ── The board ──────────────────────────────────────────────────────────────────────────────── */

export interface SmmBoardStats {
  /** Months inside their dates (or about to start). */
  running: number;
  /** What those months bring in, together. */
  monthlyValue: number;
  committed: number;
  posted: number;
  deliveredPercent: number;
  /** Pieces due in the next seven days, not yet posted. */
  dueThisWeek: number;
  late: number;
  /** Pieces sitting with the client for an answer. */
  waiting: number;
  renewalsDue: number;
  needsSetup: number;
}

/** The six numbers across the top of the board, from the months the viewer can see. */
export function boardStats(campaigns: SmmCampaign[], today: string): SmmBoardStats {
  const live = campaigns.filter((c) => c.status === "active" && !c.history);
  const running = live.filter((c) => cyclePhase(c.cycle, today) !== "ended");
  const weekEnd = isoDay(new Date((dayToDate(today) ?? new Date()).getTime() + 6 * 86_400_000));

  let committed = 0;
  let posted = 0;
  for (const c of running) {
    const f = fulfilment(c);
    committed += f.committed;
    posted += f.posted;
  }

  let dueThisWeek = 0;
  let late = 0;
  let waiting = 0;
  for (const c of live) {
    for (const i of c.items) {
      if (isPosted(i)) continue;
      if (isOverdue(i, today)) late += 1;
      else if (i.uploadDate && i.uploadDate >= today && i.uploadDate <= weekEnd) dueThisWeek += 1;
    }
    waiting += clientWaitSummary(c.items).openCount;
  }

  return {
    running: running.length,
    monthlyValue: running.reduce((n, c) => n + (Number(c.amount) || 0), 0),
    committed,
    posted,
    deliveredPercent: committed > 0 ? Math.min(100, Math.round((posted / committed) * 100)) : 0,
    dueThisWeek,
    late,
    waiting,
    renewalsDue: live.filter((c) => renewalDue(c, today)).length,
    needsSetup: live.filter((c) => needsSetup(c, today)).length,
  };
}

/* ── Who may do what ────────────────────────────────────────────────────────────────────────── */

type Viewer = { uid?: string; role?: string; smmLeader?: boolean } | null | undefined;

/**
 * Record a social-media sale for the salesperson who made it ("Add SMM sale").
 *
 * It creates a sale — money, commission, an approval — so it is kept to the three people who run the
 * tech side. The Social Media Team Lead sets months up but does not write sales.
 */
export function canRecordSmmSaleForSeller(user: Viewer): boolean {
  return ["main_admin", "tech_admin", "tech_team_leader"].includes(user?.role || "");
}

/**
 * Set a month up — dates, video length, page links, team — and change any of it later: the tech admin,
 * the team leaders and the main admin. The Social Media Team Lead could until 2026-10-12, when the
 * owner made her view-only on the months others work (smmPlan.isViewOnlySmmLead); on a month she is on
 * she works like any member, and a member does not set months up either.
 */
export function canSetUpSmm(user: Viewer): boolean {
  if (!user) return false;
  return ["main_admin", "tech_admin", "tech_team_leader"].includes(user.role || "");
}

/**
 * Whether this person sees "Create next renewal" — starting Month N+1 straight away, with no renewal
 * sale (services/smm `createRenewalMonth`).
 *
 * ── Only the main admin and the tech admin (owner, 2026-10-13) ──────────────────────────────────
 * Added on 2026-10-12 for the main admin, tech admin AND tech team leader. The owner: "don't show this
 * to the team lead, show this only to the admin and the sales person". The salesperson's own way to
 * renew stays their Renew button — the renewal SALE (`canRenewSmm`: Sales Approvals, commission) —
 * because this button makes a month with no sale behind it (asked, the owner kept it that way). A
 * team leader now gets "Remind <salesperson>" on an undecided month instead, as before 2026-10-12.
 * The Social Media Team Lead never had it (she is view-only, `isViewOnlySmmLead`). The service asks
 * the same question of whoever is signed in (`assertMayCreateRenewalMonth`).
 */
export function canAdminRenewSmm(user: Viewer): boolean {
  return ["main_admin", "tech_admin"].includes(user?.role || "");
}

/**
 * Whether a social media month is completed or historical, and therefore locked against being
 * edited to represent the next renewal.
 *
 * Once a month's own days are past — from its end date, the renewal day, on (2026-10-15) — or its status
 * is completed/renewed/lapsed or it is marked as history, its dates, assignments, content and history
 * are locked. A new period must be created as a new month.
 */
export function isMonthLocked(
  c: Pick<SmmCampaign, "status" | "history" | "cycle"> | null | undefined,
  today: string,
): boolean {
  if (!c) return false;
  if (c.history) return true;
  if (c.status === "completed" || c.status === "renewed" || c.status === "lapsed") return true;
  if (c.cycle?.endDate && c.cycle.endDate <= today) return true;
  return false;
}

/**
 * The words on a locked month's badge (2026-10-15) — or null when the month is not locked.
 *
 * ── Why not "Completed" for every locked month ───────────────────────────────────────────────
 * The badge said "Completed (Locked)" on any month whose end had passed — including an undecided On
 * hold month, whose renewal row beneath it said "has not been renewed". Completed is said only for a
 * month that IS finished: filed completed / renewed / lapsed, or recorded as history. An ended month
 * still on the board reads by its renewal: not decided yet (On hold), renewed, or not renewing.
 */
export function lockedMonthLabel(
  c: Pick<SmmCampaign, "status" | "history" | "cycle" | "renewal"> | null | undefined,
  today: string,
): { label: string; finished: boolean } | null {
  if (!c || !isMonthLocked(c, today)) return null;
  if (c.history || c.status === "completed" || c.status === "renewed" || c.status === "lapsed") {
    return { label: "Completed", finished: true };
  }
  if (c.renewal?.nextCampaignId || c.renewal?.state === "won") return { label: "Ended — renewed", finished: false };
  if (c.renewal?.state === "lost") return { label: "Ended — not renewing", finished: false };
  return { label: "Ended — not renewed yet", finished: false };
}

/**
 * Renew a month: its own salesperson, through a sale, and nobody else (2026-10-03). The renewal is
 * a sale like any other — approved by the sales admin, paid by the existing commission formula.
 */
export function canRenewSmm(c: Pick<SmmCampaign, "soldBy">, user: Viewer): boolean {
  return user?.role === "sales_member" && !!user.uid && c.soldBy === user.uid;
}

/* ── A member's job on a month, worked from Social Media (2026-10-04) ───────────────────────── */

type MonthJob = Pick<WorkAssignment, "category" | "smmCampaignId" | "orderId">;

/**
 * A job card that belongs to a social-media month.
 *
 * ── Why it is not in My Work ────────────────────────────────────────────────────────────────
 * The owner wants a member's social-media work in one place, the Social Media section. A month's
 * card in My Work carried a second copy of the month — its counters, its "each video" length, a link
 * back to the plan — beside one-off ads it has nothing in common with, and a member looking for
 * their month had two places to look. The card itself still exists: it is how a month reaches the
 * AI studio, holds the access code and the client chat, and records the time spent. It is simply
 * opened from the month's own page now (SmmMyJobPanel → My Work's `?open=` link).
 *
 * Linked by `smmCampaignId`, or by the order for the cards made before that field existed (the
 * month's id IS its order's id).
 */
export function isSmmMonthJob(job: MonthJob): boolean {
  return job.category === "social_media_management" && !!(job.smmCampaignId || job.orderId);
}

/** The month a month job belongs to — the id of its page under /smm. */
export function smmMonthIdOf(job: Pick<WorkAssignment, "smmCampaignId" | "orderId">): string {
  return job.smmCampaignId || job.orderId || "";
}

/**
 * My Work, opened on one month job and returning to the month when it closes: `open` goes straight
 * into the AI studio (behind the job's access code), `chat` into the client chat.
 */
export function monthJobLink(jobId: string, campaignId: string, what: "open" | "chat"): string {
  return `/tech/my-work?${what}=${encodeURIComponent(jobId)}&back=${encodeURIComponent(`/smm/${campaignId}`)}`;
}

/** The page My Work may send the member back to — only a month page, so a link cannot point anywhere else. */
export function safeMonthReturn(back: string | null | undefined): string | null {
  return back && /^\/smm\/[\w-]+$/.test(back) ? back : null;
}

/* ── A month with no sale behind it (2026-10-03) ────────────────────────────────────────────── */

/** A month run before sales were recorded in the app — no order, no amount, nobody's revenue. */
export function isNoSaleMonth(c: Pick<SmmCampaign, "origin"> | null | undefined): boolean {
  return c?.origin === "no_sale";
}

/** What a no-sale month is, in one sentence — the same words on the board, the month and the form. */
export const NO_SALE_NOTE = "Run before sales were recorded in the app — not counted in anyone's revenue or commission.";

/**
 * Whose month it is, as the people line reads it. A sold month was sold by somebody and a month
 * started directly was added by somebody; a no-sale month belongs to its salesperson, who did not
 * sell it here — "sold by" would claim a sale that is in nobody's figures.
 */
export function sellerLineOf(c: Pick<SmmCampaign, "origin" | "soldByName">): string {
  return `${sellerLabelOf(c)} ${c.soldByName}`;
}

/** The words before the name in `sellerLineOf`, for a line that sets the name in bold. */
export function sellerLabelOf(c: Pick<SmmCampaign, "origin">): string {
  if (c.origin === "direct") return "added by";
  if (c.origin === "no_sale") return "salesperson";
  return "sold by";
}

/**
 * Do two months share a day of work? The end date is the renewal day, not one of a month's own days
 * (2026-10-15), so ends are exclusive: "6 Sep → 6 Oct" and "6 Oct → 6 Nov" — one ends on the day the
 * next starts — do NOT overlap; "6 Sep → 7 Oct" and "6 Oct → 6 Nov" do (6 Oct is both's).
 */
export function cyclesOverlap(a: SmmCycle, b: SmmCycle): boolean {
  return a.startDate < b.endDate && b.startDate < a.endDate;
}

/**
 * Add a no-sale month: the tech admin, team leader or main admin.
 *
 * ── Why the Social Media Team Lead no longer may (owner, 2026-10-12) ───────────────────────────
 * From 2026-10-05 the lead could, because she was listing an old client's earlier months and their
 * work. On 2026-10-12 the owner made her view-only on every month she is not on — "no ability to edit,
 * delete, or manage other members' work" — and asked, chose to take this away too: adding a month
 * creates a client month and hands its work to the people named on it. A no-sale month has no money in
 * it — amount 0, nobody's revenue or commission — and its clash rules (noSaleMonthClash) stop it from
 * standing in for a recorded sale or a renewal; recording a NEW sale stays with the same three admins
 * (`canRecordSmmSaleForSeller`).
 */
export function canAddNoSaleMonth(user: Viewer): boolean {
  return canRecordSmmSaleForSeller(user);
}

/**
 * Why a no-sale month cannot be added, or "" when it can — only the rules about it having no sale;
 * its name, counts, dates and team are checked by the ordinary setup rules (services/smmSetup).
 *
 * A month that has not started yet is new business, which is a sale: the salesperson records it, and
 * it counts. Only a month already running or already over can be added without one.
 */
export function noSaleMonthProblem(p: { phone: string; sellerUid: string; startDate: string }, today: string): string {
  if (p.phone.replace(/\D/g, "").length < 10) return "Enter the client's 10-digit WhatsApp number.";
  if (!p.sellerUid) return "Choose the salesperson who looks after this client.";
  if (p.startDate > today) return "A month that hasn't started yet is a sale — the salesperson records it.";
  return "";
}
