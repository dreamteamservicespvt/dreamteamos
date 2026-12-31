/**
 * Daily Operations (2026-12-05) — the pure rules: who has it, the day's to-do list in priority order,
 * and the two WhatsApp messages (the morning plan and the end-of-day report).
 *
 * ── Why ─────────────────────────────────────────────────────────────────────────────────────────
 * The owner wants every on-site, full-time tech person (members AND the team leader) to post the day's
 * plan in priority order on WhatsApp after check-in, and the same list back at check-out marked done /
 * not done with remarks. Typing that message by hand every day was uneven; the app writes it, the person
 * only lists the works. Every day is saved so anybody can open a past date on the calendar.
 *
 * Pure: no React, no Firestore. Storage is `services/dailyOps` (`daily_ops/{uid}_{date}`).
 */
import { format } from "date-fns";
import type { UserRole } from "@/types";
import type { WorkArrangement } from "@/types/hr";
import type { ReasonState } from "@/utils/dailyStreak";
import { mayHaveDailyOps } from "@/utils/dailyOpsAccess";
import { dayOf, minuteOf } from "@/utils/dailyStreak";

export type DailyOpsItemStatus = "done" | "not_done";

export interface DailyOpsItem {
  id: string;
  text: string;
  /** Set at the end of the day. Absent = not reported yet. */
  status?: DailyOpsItemStatus | null;
  remark?: string | null;
  /** Only in the monthly report: what became of the reason (`discipline_reasons`). */
  reasonMark?: ReasonState;
  /** A job assigned to this person today (`work_assignments` id, 2026-12-31): added by itself, completed with the job. */
  jobId?: string | null;
}

/** The roles that write a daily plan. The tech admin only reads (owner, 2026-12-05). */
export const DAILY_OPS_WRITER_ROLES: readonly UserRole[] = ["tech_member", "tech_team_leader"];
/** The roles that see the section at all. */
export const DAILY_OPS_ROLES: readonly UserRole[] = ["tech_member", "tech_team_leader", "tech_admin"];

export interface DailyOpsPerson {
  role: UserRole;
  externalCreator?: boolean;
  employmentType?: "full_time" | "part_time";
}

/**
 * Who has Daily Operations and AI Influencers & Products (owner, 2026-12-05): full-time AND on-site
 * tech people. Part-time and remote people do not. The tech admin always has them (to see the team).
 *
 * `employmentType` unset = full time (the field's own default). `workArrangement` unset = on site
 * (older HR records never asked); "hybrid" people come to the office, so they count as on site.
 */
export function hasDailyOpsAccess(person: DailyOpsPerson | null | undefined, arrangement: WorkArrangement | null | undefined): boolean {
  return mayHaveDailyOps(person, arrangement);
}

/** The team a tech person belongs to: the tech admin who created them (the tech admin's own uid for them). */
export function teamAdminUidOf(user: { uid: string; role: UserRole; createdBy?: string }): string {
  return user.role === "tech_admin" ? user.uid : (user.createdBy || "");
}

/** `daily_ops` doc id: one per person per day, so saving twice never makes two plans. */
export function dailyOpsDocId(uid: string, date: string): string {
  return `${uid}_${date}`;
}

/** Lines typed or pasted → items. Blank lines and "1." / "-" / "•" prefixes are dropped (the app numbers them). */
export function cleanItemText(text: string): string {
  return text.replace(/^\s*(?:\d+[.)]|[-*•]|\d+\u{FE0F}?\u{20E3})\s*/u, "").replace(/\s+/g, " ").trim();
}

/** The items that count: non-empty text, in the order given (that order IS the priority). */
export function usableItems(items: readonly DailyOpsItem[]): DailyOpsItem[] {
  return items.map((i) => ({ ...i, text: cleanItemText(i.text) })).filter((i) => i.text.length > 0);
}

/** Moves one item up or down; the priority numbers follow the order. */
export function moveItem<T>(items: readonly T[], index: number, delta: -1 | 1): T[] {
  const to = index + delta;
  if (index < 0 || index >= items.length || to < 0 || to >= items.length) return [...items];
  const next = [...items];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

/** "Thursday, 25 Dec 2025" for a `yyyy-MM-dd`. */
export function longDate(date: string): string {
  return format(new Date(`${date}T00:00:00`), "EEEE, dd MMM yyyy");
}

/** 1️⃣ … 🔟, then "11." — keycap emojis read well on WhatsApp. */
export function priorityBadge(n: number): string {
  const caps = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣", "🔟"];
  return caps[n - 1] ?? `${n}.`;
}

/** The morning message. The date is the plan's own date, never "today" at the time of copying. */
export function buildPlanMessage(name: string, date: string, items: readonly DailyOpsItem[]): string {
  const list = usableItems(items);
  return [
    `👋 Hi, I'm ${name}`,
    `📅 Today (${longDate(date)})`,
    "",
    "🗂️ *My daily operations, in order of priority:*",
    "",
    ...list.map((i, n) => `${priorityBadge(n + 1)} ${i.text}`),
    "",
    `🎯 ${list.length} ${list.length === 1 ? "task" : "tasks"} planned for today.`,
  ].join("\n");
}

export interface ReportCount { done: number; notDone: number; total: number }

export function reportCount(items: readonly DailyOpsItem[]): ReportCount {
  const list = usableItems(items);
  return {
    done: list.filter((i) => i.status === "done").length,
    notDone: list.filter((i) => i.status === "not_done").length,
    total: list.length,
  };
}

/** Every item marked, and every "not completed" one has a remark (the reason is the point of the report). */
export function reportReady(items: readonly DailyOpsItem[]): boolean {
  const list = usableItems(items);
  return list.length > 0 && list.every((i) => i.status === "done" || (i.status === "not_done" && !!i.remark?.trim()));
}

/** The end-of-day message: completed first, then not completed with the reason, then the score. */
export function buildReportMessage(name: string, date: string, items: readonly DailyOpsItem[]): string {
  const list = usableItems(items).map((i, n) => ({ ...i, n: n + 1 }));
  const done = list.filter((i) => i.status === "done");
  const notDone = list.filter((i) => i.status !== "done");
  const line = (i: (typeof list)[number]) => {
    const remark = i.remark?.trim();
    return `${priorityBadge(i.n)} ${i.text}${remark ? `\n      💬 ${remark}` : ""}`;
  };
  const { total } = reportCount(items);
  const out = [
    `👋 Hi, I'm ${name}`,
    `📅 Today (${longDate(date)})`,
    "",
    "📋 *End-of-day update on my schedule:*",
  ];
  if (done.length) out.push("", "✅ *I have completed:*", ...done.map(line));
  if (notDone.length) out.push("", "⏳ *Not completed yet:*", ...notDone.map(line));
  out.push("", `📊 Completed ${done.length} of ${total} ${total === 1 ? "task" : "tasks"}.`, "🙏 Thank you!");
  return out.join("\n");
}

// ── Jobs assigned today (owner, 2026-12-31) ─────────────────────────────────────────────────────
// An ad the Tech Lead or the tech admin assigns comes into the person's Daily Operations by itself, and is completed there
// the moment the job is marked complete. Only jobs assigned TODAY from 10 AM (India) on: yesterday's and the night's
// are not (owner, same day). A job the person took off the plan is not put back.

/** Assigned from this hour of the day on. */
export const JOBS_FROM_HOUR = 10;

export interface JobLike {
  id: string; assignedTo?: string; assignedBy?: string; status?: string;
  businessName?: string; uniqueId?: string; displayTitle?: string;
  /** When it was assigned, ms. */
  assignedMs: number | null;
}

export const jobDone = (status: string | undefined) => status === "completed" || status === "verified";
export const jobText = (j: Pick<JobLike, "businessName" | "uniqueId" | "displayTitle">): string =>
  cleanItemText([j.businessName || j.displayTitle || j.uniqueId || "Assigned job", j.uniqueId && (j.businessName || j.displayTitle) ? `(${j.uniqueId})` : ""].filter(Boolean).join(" "));

/** The jobs others assigned to `uid` on `date`, from 10 AM. Oldest first, so the list keeps the order they came in. */
export function todaysJobs(jobs: readonly JobLike[], uid: string, date: string): JobLike[] {
  return jobs
    .filter((j) => j.assignedTo === uid && j.assignedBy !== uid && j.assignedMs !== null
      && dayOf(j.assignedMs) === date && minuteOf(j.assignedMs) >= JOBS_FROM_HOUR * 60)
    .sort((a, b) => (a.assignedMs || 0) - (b.assignedMs || 0));
}

const same = (a: string, b: string) => cleanItemText(a).toLowerCase() === cleanItemText(b).toLowerCase();

/**
 * The plan with today's jobs in it: a job not on it is added at the end (a work typed with the same words is that job);
 * a job marked complete completes its work. `null` = nothing to change.
 */
export function withJobs(items: readonly DailyOpsItem[], jobs: readonly JobLike[], removed: readonly string[] = []): DailyOpsItem[] | null {
  const next = items.map((i) => ({ ...i }));
  let changed = false;
  for (const j of jobs) {
    const text = jobText(j);
    const at = next.find((i) => i.jobId === j.id) ?? next.find((i) => !i.jobId && same(i.text, text));
    if (!at) {
      if (removed.some((r) => same(r, text))) continue;
      next.push({ id: `job_${j.id}`, text, jobId: j.id, status: jobDone(j.status) ? "done" : null, remark: null });
      changed = true;
      continue;
    }
    if (at.jobId !== j.id) { at.jobId = j.id; changed = true; }
    if (jobDone(j.status) && at.status !== "done") { at.status = "done"; at.remark = null; changed = true; }
  }
  return changed ? next : null;
}
