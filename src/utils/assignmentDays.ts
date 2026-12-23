import { addDays, format, parseISO } from "date-fns";
import type { WorkAssignment } from "@/types";
import { isSmmMonthJob } from "@/utils/smmPackage";
import { assignedAtMs, workCountsOn } from "@/utils/workDates";

/**
 * Work Assign's day rules (owner, 2026-12-23): which ads were handed out on a day, which are finished,
 * and which old ones somebody forgot to mark complete. One place, shared by both member pages, the
 * member cards and the member's own reminder, so they can never disagree.
 */

/** The member has handed it in. Approval (verified) is the lead's step, not the member's. */
export const isFinished = (a: Pick<WorkAssignment, "status">): boolean =>
  a.status === "completed" || a.status === "verified";

/**
 * Still owed by the member: not handed in yet.
 *
 * A finished ad waiting for approval is NOT pending: it counted until 2026-12-23, so a member who had
 * finished everything still showed "3 active". Nor is a social-media month's job card: it stays open for the
 * whole month by design and is worked from Social Media, never from My Work (`isSmmMonthJob`). Nor is a
 * job whose sale was deleted: nobody is to finish that one.
 */
export const isPendingWork = (a: WorkAssignment): boolean =>
  !isFinished(a) && !isSmmMonthJob(a) && !a.saleDeleted;

/**
 * The ads handed out on one day, and only that day.
 *
 * "Today" used to add every open ad from earlier days, so choosing it showed the whole backlog.
 */
export function assignedOnDay(assignments: WorkAssignment[], day: string): WorkAssignment[] {
  return assignments.filter((a) => workCountsOn(a) === day);
}

export interface AssignedDay {
  /** yyyy-MM-dd; "" when the record says nothing about its day. */
  day: string;
  items: WorkAssignment[];
}

/** Newest day first, newest ad first inside a day; ads with no day on record come last. */
export function groupByAssignedDay(assignments: WorkAssignment[]): AssignedDay[] {
  const byDay = new Map<string, WorkAssignment[]>();
  for (const a of assignments) {
    const day = workCountsOn(a) ?? "";
    const list = byDay.get(day);
    if (list) list.push(a);
    else byDay.set(day, [a]);
  }
  return [...byDay.entries()]
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([day, items]) => ({
      day,
      items: items.sort((x, y) => (assignedAtMs(y) ?? 0) - (assignedAtMs(x) ?? 0)),
    }));
}

/** "Today · 23 Dec", "Yesterday · 22 Dec", "Mon, 21 Dec"; the year is added when it is not this one. */
export function assignedDayLabel(day: string, today: string): string {
  if (!day) return "No date";
  const date = parseISO(day);
  if (day === today) return `Today · ${format(date, "d MMM")}`;
  if (day === format(addDays(parseISO(today), -1), "yyyy-MM-dd")) return `Yesterday · ${format(date, "d MMM")}`;
  return format(date, day.slice(0, 4) === today.slice(0, 4) ? "EEE, d MMM" : "EEE, d MMM yyyy");
}

/** The ads from before `today` the member never marked complete, the longest waiting first. */
export function forgottenAds(assignments: WorkAssignment[], today: string): WorkAssignment[] {
  return assignments
    .filter((a) => {
      const day = workCountsOn(a);
      return isPendingWork(a) && !!day && day < today;
    })
    .sort((x, y) => (assignedAtMs(x) ?? 0) - (assignedAtMs(y) ?? 0));
}
