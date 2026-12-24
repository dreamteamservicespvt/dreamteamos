/**
 * Late work: what counts, against whom, and when a count becomes an absence (owner, 2026-12-24).
 *
 * ── Why ──────────────────────────────────────────────────────────────────────────────────────────
 * Ads ran past their 24 hours, websites past the days promised, social media months were not posted
 * week by week. The owner did not want anybody to scold anybody: the system counts, the same way for
 * everyone. In their words: every late day is one count; three warnings first; after that the day is an
 * absence; when the client is the reason the clock stops and nobody is counted; the Team Lead and the
 * Tech Admin may take any count away, "because sometimes we forgive".
 *
 * ── Pure, and free of imports, on purpose ───────────────────────────────────────────────────────
 * `api/late-work.ts` (Vercel, Node ESM, UTC clock) and the browser both run this file, so it imports
 * nothing and works the India day out by itself. Days are `yyyy-MM-dd`, instants are epoch ms.
 */

/** The first day that is counted. Work that was due before it is never held against anyone. */
export const LATE_START_DAY = "2026-12-25";
/** Up to and including this day the counts are shown but lead to no absence: a week to get used to it. */
export const LATE_TRIAL_LAST_DAY = "2026-12-31";
/** Warnings per type of work and pay period before the next count is an absence. */
export const WARNINGS_BEFORE_ABSENT = 3;
/** The pay period starts on this day of the month (`payroll_config` default; no screen edits it). */
export const LATE_CYCLE_START_DAY = 10;
/** A job sent back for changes has at least this long again before it can be late. */
export const SENT_BACK_HOURS = 24;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const IST = 5.5 * HOUR;

/* ── India days ───────────────────────────────────────────────────────────────────────────────── */

export const istDayOf = (ms: number): string => new Date(ms + IST).toISOString().slice(0, 10);
const dayNumber = (day: string): number => Math.floor(Date.parse(`${day}T00:00:00Z`) / DAY);
/** The instant an India day begins. */
export const dayStartMs = (day: string): number => dayNumber(day) * DAY - IST;
/** The instant an India day is over (the next midnight). */
export const dayEndMs = (day: string): number => dayStartMs(day) + DAY;
export const plusDays = (day: string, n: number): string => new Date((dayNumber(day) + n) * DAY).toISOString().slice(0, 10);
export const dayGap = (from: string, to: string): number => dayNumber(to) - dayNumber(from);
export const isSundayDay = (day: string): boolean => new Date(dayNumber(day) * DAY).getUTCDay() === 0;

/** The pay period (`yyyy-MM`, named after the month it starts in) a day belongs to. */
export function latePeriodOf(day: string, startDay = LATE_CYCLE_START_DAY): string {
  const [y, m, d] = day.split("-").map(Number);
  const months = y * 12 + (m - 1) - (d >= startDay ? 0 : 1);
  return `${Math.floor(months / 12)}-${String((months % 12) + 1).padStart(2, "0")}`;
}

/* ── Types of work ────────────────────────────────────────────────────────────────────────────── */

export type LateType = "ad" | "website" | "social" | "other" | "handout";

export const LATE_TYPE_LABEL: Record<LateType, string> = {
  ad: "Ads & posters",
  website: "Websites",
  social: "Social media",
  other: "Other work",
  handout: "Giving work late",
};

const AD_CATEGORIES = new Set(["promotional", "wishes", "cinematic", "bulk_ads", "poster"]);

export function lateTypeOf(category: string | null | undefined): LateType {
  const c = String(category || "");
  if (AD_CATEGORIES.has(c)) return "ad";
  if (c === "website") return "website";
  if (c === "social_media_management") return "social";
  return "other";
}

/* ── One job against the clock ────────────────────────────────────────────────────────────────── */

export interface LateJobTimes {
  /** What the client was promised (already moved forward by every wait for the client). 0 = no promise. */
  dueMs: number;
  /** The promise's own length in hours; half of it is the least a member is given. */
  promiseHours: number;
  /** When the person now holding it got it. */
  assignedMs: number;
  /** When it was last sent back for changes, 0 = never. */
  sentBackMs: number;
  /** When it was handed in; null while it is not. */
  deliveredMs: number | null;
  /** Waiting for the client since this moment; null when it is not. */
  holdSinceMs: number | null;
}

type AnyTime = { toMillis?: () => number; seconds?: number; _seconds?: number } | number | string | null | undefined;

/** Epoch ms of whatever a record holds: a Firestore Timestamp (browser or server), its plain shape, ms, an ISO text. 0 = none. */
export function msOf(t: AnyTime): number {
  if (t == null || t === "") return 0;
  if (typeof t === "number") return Number.isFinite(t) ? t : 0;
  if (typeof t === "string") return Date.parse(t) || 0;
  if (typeof t.toMillis === "function") return t.toMillis();
  const s = t.seconds ?? t._seconds;
  return typeof s === "number" ? s * 1000 : 0;
}

/**
 * The delivery time late work is measured against.
 *
 * The promise as it stands, waits for the client included. One exception: a member's OWN use of "extend once"
 * moves what the team sees, not their count. Otherwise everyone's first late day would be one tap away
 * from never having happened; when the client is the reason, "Waiting for client" is the way.
 */
export function countedDueMs(p: { dueAt?: AnyTime; originalDueAt?: AnyTime; heldMs?: number; extension?: { byRole?: string; hours?: number } | null } | null | undefined): number {
  const due = msOf(p?.dueAt);
  if (!due || p?.extension?.byRole !== "tech_member") return due;
  return p.extension.hours ? due - p.extension.hours * HOUR : (msOf(p.originalDueAt) || due) + (p.heldMs || 0);
}

/**
 * When the job is due from the person who holds it.
 *
 * The promise to the client rules, with two fairnesses: a job handed out late leaves the member at
 * least half of the promised time, and a job sent back leaves them a day for the changes.
 */
export function memberDueMs(t: LateJobTimes): number {
  if (!t.dueMs) return 0;
  const fair = t.assignedMs ? t.assignedMs + (Math.max(1, t.promiseHours) * HOUR) / 2 : 0;
  const again = t.sentBackMs ? t.sentBackMs + SENT_BACK_HOURS * HOUR : 0;
  return Math.max(t.dueMs, fair, again);
}

/**
 * Is this work late ON this India day? True on every late day, so a website five days late is five.
 *
 * Decided from the times alone, so a missed night can be worked out later with the same answer.
 * Handed in at noon the day after it was due is one late day (the day it was due), not two.
 */
export function isLateOn(day: string, dueMs: number, deliveredMs: number | null, holdSinceMs: number | null): boolean {
  if (!dueMs) return false;
  const start = dayStartMs(day);
  const end = dayEndMs(day);
  if (dueMs >= end) return false;
  if (deliveredMs != null && deliveredMs <= dueMs) return false;
  if (holdSinceMs != null && (holdSinceMs <= dueMs || holdSinceMs < start)) return false;
  if (dueMs >= start) return true;
  return deliveredMs == null || deliveredMs >= end;
}

/** Does the system look at this work at all? Whatever was due before the start is left alone. */
export const countsFromStart = (dueMs: number): boolean => !!dueMs && dueMs >= dayStartMs(LATE_START_DAY);

export type JobVerdict = "ok" | "member" | "handout";

/** Whose late day it is: the member's, or — before the member's own time is up — whoever gave it late. */
export function jobVerdictOn(day: string, t: LateJobTimes): JobVerdict {
  if (!countsFromStart(t.dueMs)) return "ok";
  if (!isLateOn(day, t.dueMs, t.deliveredMs, t.holdSinceMs)) return "ok";
  const due = memberDueMs(t);
  if (due <= t.dueMs) return "member";
  if (isLateOn(day, due, t.deliveredMs, t.holdSinceMs)) return "member";
  // Late for the client but inside the member's own time. Changes asked after the hand-in are nobody's
  // late start; only a job given out late is.
  const fairOnly = memberDueMs({ ...t, sentBackMs: 0 });
  return fairOnly > t.dueMs && isLateOn(day, t.dueMs, t.deliveredMs, t.holdSinceMs) && dayStartMs(day) < fairOnly ? "handout" : "ok";
}

/* ── A social media month ─────────────────────────────────────────────────────────────────────── */

export interface LatePerson { uid: string; name: string }

export interface LateSmmItem {
  id: string;
  kind: "poster" | "ai_ad" | "real_video";
  title: string;
  uploadDate: string | null;
  status: string;
  approvalState: string;
  /** When the client was asked / answered (ms), 0 = never. */
  answeredMs: number;
  postedMs: number;
  extra: boolean;
  maker: LatePerson | null;
  publisher: LatePerson | null;
}

export interface LateSmmMonth {
  id: string;
  business: string;
  startDate: string;
  /** The last day of its own (the day before the renewal day). */
  lastDay: string;
  /** Days the month stood still. */
  pausedDays: string[];
  posters: number;
  videos: number;
  creator: LatePerson | null;
  publisher: LatePerson | null;
  marketer: LatePerson | null;
  items: LateSmmItem[];
  /** Days (yyyy-MM-dd) with an ad report, from every run. */
  reportDays: string[];
  /** The client's ad money: paid in and spent so far. Paid 0 = nothing recorded, so nothing is assumed. */
  adMoneyIn: number;
  adMoneySpent: number;
}

/** How many of the month's four weeks were over before this day began. Days it stood still do not count. */
export function smmWeeksOver(m: Pick<LateSmmMonth, "startDate" | "lastDay" | "pausedDays">, day: string): number {
  if (day <= m.startDate) return 0;
  if (day > m.lastDay) return 4;
  const paused = m.pausedDays.filter((d) => d >= m.startDate && d < day).length;
  const lived = dayGap(m.startDate, day) - paused;
  return Math.max(0, Math.min(3, Math.floor(lived / 7)));
}

/** Of `total` pieces, how many the first `weeks` weeks must have seen posted. */
export const quotaAfterWeeks = (total: number, weeks: number): number => Math.floor((Math.max(0, total) * weeks) / 4);

export interface SmmLate {
  person: LatePerson;
  kind: "post" | "ad_run";
  itemId: string | null;
  text: string;
}

const isOut = (i: LateSmmItem, before: number) => i.status === "posted" && (i.postedMs === 0 || i.postedMs < before);

function shortPieces(m: LateSmmMonth, day: string, video: boolean): SmmLate[] {
  const end = dayEndMs(day);
  const weeks = smmWeeksOver(m, day);
  const weeksBefore = smmWeeksOver(m, LATE_START_DAY);
  if (weeks <= weeksBefore) return [];
  const total = video ? m.videos : m.posters;
  const mine = m.items.filter((i) => !i.extra && (video ? i.kind !== "poster" : i.kind === "poster"));
  const out = mine.filter((i) => isOut(i, end));
  const sinceStart = out.filter((i) => i.postedMs >= dayStartMs(LATE_START_DAY)).length;
  // Weeks that ended before the system began are forgiven, so only what those since then still owe counts.
  const short = Math.min(
    quotaAfterWeeks(total, weeks) - out.length,
    quotaAfterWeeks(total, weeks) - quotaAfterWeeks(total, weeksBefore) - sinceStart,
  );
  if (short <= 0) return [];
  const waiting = mine
    .filter((i) => !isOut(i, end))
    .sort((a, b) => (a.uploadDate || "9999").localeCompare(b.uploadDate || "9999"));
  const result: SmmLate[] = [];
  for (let n = 0; n < short; n += 1) {
    const i = waiting[n];
    if (!i) {
      if (m.creator) result.push({ person: m.creator, kind: "post", itemId: null, text: `${video ? "Ad" : "Poster"} not planned or posted` });
      continue;
    }
    // With the client, or answered by them only today: not the team's day.
    if (i.approvalState === "waiting") continue;
    if (i.answeredMs && i.answeredMs >= dayStartMs(day)) continue;
    const ready = i.status === "approved" || i.status === "scheduled" || i.status === "posted";
    const person = ready ? i.publisher || m.publisher : i.maker || m.creator;
    if (person) result.push({ person, kind: "post", itemId: i.id, text: `${i.title || (video ? "Ad" : "Poster")} not posted (week ${weeks})` });
  }
  return result;
}

/**
 * What a social media month owes on this day.
 *
 * The month is four weeks; by the end of each, that week's share of posters and ads must be up (days 29
 * to 31 belong to week 4). And every day an ad could run, the next day must have its report: no report
 * is an ad nobody can show ran. A month standing still owes nothing; a month that ended is followed for
 * one more week, no longer.
 */
export function smmLateOn(m: LateSmmMonth, day: string): SmmLate[] {
  if (day <= m.startDate || day > plusDays(m.lastDay, 7) || m.pausedDays.includes(day)) return [];
  const late = [...shortPieces(m, day, false), ...shortPieces(m, day, true)];
  const ran = plusDays(day, -1);
  const person = m.marketer || m.publisher;
  if (
    person && m.videos > 0 && ran >= LATE_START_DAY && ran > m.startDate && ran <= m.lastDay &&
    !m.pausedDays.includes(ran) && !m.reportDays.includes(ran) &&
    !(m.adMoneyIn > 0 && m.adMoneyIn <= m.adMoneySpent) &&
    m.items.some((i) => i.kind !== "poster" && i.status === "posted" && i.postedMs < dayStartMs(ran))
  ) {
    late.push({ person, kind: "ad_run", itemId: null, text: `Ad not run or not recorded on ${dayText(ran)}` });
  }
  return late;
}

/* ── Counts ───────────────────────────────────────────────────────────────────────────────────── */

export interface LateWorkItem {
  /** The job, order or month. */
  id: string;
  kind: "job" | "handout" | "post" | "ad_run";
  title: string;
  text: string;
}

export interface LateRemoval { byUid: string; byName: string; at: number; why: string; auto?: boolean }

/** `late_strikes/{uid}_{type}_{day}`: one count — one person, one type of work, one day. */
export interface LateStrike {
  id: string;
  uid: string;
  name: string;
  type: LateType;
  date: string;
  teamAdminUid: string;
  /** `<teamAdminUid>_<yyyy-MM>`: the team's list of a pay period with one equality. */
  periodKey: string;
  works: LateWorkItem[];
  trial: boolean;
  createdMs: number;
  /** The member's own word on it. */
  reason?: string | null;
  reasonAt?: number | null;
  removed?: LateRemoval | null;
}

export const strikeId = (uid: string, type: LateType, day: string): string => `${uid}_${type}_${day}`;
export const strikePeriodKey = (teamAdminUid: string, period: string): string => `${teamAdminUid}_${period}`;
export const isTrialDay = (day: string): boolean => day <= LATE_TRIAL_LAST_DAY;

export type StrikeLevel =
  | { kind: "trial" }
  | { kind: "removed" }
  | { kind: "warning"; n: number }
  | { kind: "absent" };

/**
 * What each count means, worked out afresh every time from the counts that stand.
 *
 * Never stored: taking one away moves the ones after it down by one, so a fourth count that was an
 * absence is a third warning again. Per person, type of work and pay period.
 */
export function strikeLevels(strikes: LateStrike[]): Map<string, StrikeLevel> {
  const out = new Map<string, StrikeLevel>();
  const counts = new Map<string, number>();
  for (const s of [...strikes].sort((a, b) => a.date.localeCompare(b.date))) {
    if (s.removed) { out.set(s.id, { kind: "removed" }); continue; }
    if (s.trial) { out.set(s.id, { kind: "trial" }); continue; }
    const key = `${s.uid}|${s.type}|${latePeriodOf(s.date)}`;
    const n = (counts.get(key) || 0) + 1;
    counts.set(key, n);
    out.set(s.id, n <= WARNINGS_BEFORE_ABSENT ? { kind: "warning", n } : { kind: "absent" });
  }
  return out;
}

export function levelText(l: StrikeLevel | undefined): string {
  if (!l) return "";
  if (l.kind === "warning") return `Warning ${l.n} of ${WARNINGS_BEFORE_ABSENT}`;
  if (l.kind === "absent") return "Absent";
  return l.kind === "trial" ? "Trial" : "Removed";
}

/* ── From counts to the attendance record ─────────────────────────────────────────────────────── */

export const PENALTY_STATUS = "penalty_absent";
/** Marks a penalty may replace. Leave, a holiday and comp-off are decisions of their own and stay. */
const REPLACEABLE = new Set(["full", "half", "absent", "work_from_home"]);

export interface PenaltyMark {
  status: string;
  /** What the day said before the penalty; null = nothing was marked. */
  before?: string | null;
}

export interface PenaltyPlan {
  set: { date: string; before: string | null }[];
  clear: { date: string; restore: string | null }[];
}

/**
 * What to write on one person's attendance so that it says what their counts say.
 *
 * At most one absence a day, however many works were late. Safe to run again and again: what is already
 * right is left alone, and a penalty whose count was taken away gets back what the day said before.
 */
export function planPenaltyMarks(strikes: LateStrike[], marks: Record<string, PenaltyMark | undefined>): PenaltyPlan {
  const levels = strikeLevels(strikes);
  const wanted = new Set(strikes.filter((s) => levels.get(s.id)?.kind === "absent").map((s) => s.date));
  const plan: PenaltyPlan = { set: [], clear: [] };
  for (const date of [...wanted].sort()) {
    const m = marks[date];
    if (!m) plan.set.push({ date, before: null });
    else if (REPLACEABLE.has(m.status)) plan.set.push({ date, before: m.status });
  }
  for (const [date, m] of Object.entries(marks)) {
    if (m?.status === PENALTY_STATUS && !wanted.has(date)) plan.clear.push({ date, restore: m.before ?? null });
  }
  return plan;
}

/* ── A nudge before it is late ────────────────────────────────────────────────────────────────── */

/** Due soon: within a day for anything promised in days, within `shortHours` for a 24-hour ad. */
export function isDueSoon(t: LateJobTimes, now: number, shortHours = 9): boolean {
  if (t.deliveredMs != null || t.holdSinceMs != null) return false;
  const left = memberDueMs(t) - now;
  return left > 0 && left <= (t.promiseHours >= 48 ? 24 : shortHours) * HOUR;
}

/* ── Words ────────────────────────────────────────────────────────────────────────────────────── */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const dayText = (day: string): string => `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1] || ""}`;

/** "25 Dec, 3:05 pm", India time. */
export function momentText(ms: number): string {
  const d = new Date(ms + IST);
  const h = d.getUTCHours();
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}
