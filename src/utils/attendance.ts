import { doc, runTransaction, serverTimestamp } from "firebase/firestore";
import { format } from "date-fns";
import { db } from "@/services/firebase";
import { sendNotification } from "@/services/notifications";
import { getWhatsAppUrl } from "@/utils/phone";
import type { AppUser, WorkAssignment } from "@/types";

/** Admin WhatsApp number that receives attendance + work report messages. */
export const ADMIN_WHATSAPP = "9959935203";

export interface TodayWorkStats {
  /** Videos finished today (completed or verified with today's completedDate) */
  completedToday: number;
  /** Tasks not yet started (status: assigned) */
  pending: number;
  /** Tasks being worked on (status: in_progress or editing) */
  inProgress: number;
  /** pending + inProgress */
  activeTotal: number;
}

/** Compute a member's live work snapshot from their assignments. */
export function getTodayWorkStats(assignments: WorkAssignment[], todayStr?: string): TodayWorkStats {
  const today = todayStr || format(new Date(), "yyyy-MM-dd");
  // Count videos actually completed today: prefer completedDate (when the member marked it done),
  // fall back to a.date (assignment date) when completedDate is absent.
  const completedToday = assignments.filter(
    (a) =>
      (a.status === "completed" || a.status === "verified") &&
      (a.completedDate ? a.completedDate === today : a.date === today)
  ).length;
  const pending = assignments.filter((a) => a.status === "assigned").length;
  const inProgress = assignments.filter((a) => a.status === "in_progress" || a.status === "editing").length;
  return { completedToday, pending, inProgress, activeTotal: pending + inProgress };
}

/** WhatsApp message sent to admin when a member checks in. Plain text, no emojis. */
export function buildCheckinMessage(name: string, dateStr: string, stats: TodayWorkStats): string {
  const time = format(new Date(), "hh:mm a");
  return [
    `*CHECK-IN* — ${dateStr}`,
    ``,
    `*${name}*`,
    `Checked in at ${time}`,
    ``,
    `*My Work:*`,
    `In Progress: ${stats.inProgress}`,
    `Pending: ${stats.pending}`,
    ``,
    `Please assign me the work — I will start the work now.`,
  ].join("\n");
}

export interface CheckoutReport {
  name: string;
  dateStr: string;
  checkInTime: string;
  checkOutTime: string;
  totalVideos: number;
  stats: TodayWorkStats;
  /** Member's editable note for the day. */
  note: string;
}

/** WhatsApp message sent to admin when a member checks out (Today Work Report). Plain text, no emojis. */
export function buildCheckoutMessage(r: CheckoutReport): string {
  return [
    `*TODAY WORK REPORT* — ${r.dateStr}`,
    ``,
    `*${r.name}*`,
    `In: ${r.checkInTime}  →  Out: ${r.checkOutTime}`,
    ``,
    `Videos Completed: *${r.totalVideos}*`,
    `In Progress: ${r.stats.inProgress}`,
    `Pending: ${r.stats.pending}`,
    ...(r.note ? [``, `*Note:* ${r.note}`] : []),
    ``,
    `Thank you! I will continue the work tomorrow.`,
  ].join("\n");
}

/**
 * Shared check-in routine: creates today's daily_checkins doc with a work
 * snapshot, notifies the tech admin in-app, and returns the WhatsApp URL
 * with the prefilled attendance message (caller opens it).
 *
 * One record per person per day (2026-12-23): the id is `{uid}_{date}` and it is written only when it is not there, so a
 * check-in from the Team Lead login and one from the personal login (or two quick taps) make one check-in and one
 * notification. Older records have random ids; every screen finds a day by `memberId` + `date`, not by id.
 */
export async function performCheckIn(user: AppUser, assignments: WorkAssignment[]): Promise<string> {
  const todayStr = format(new Date(), "yyyy-MM-dd");
  const stats = getTodayWorkStats(assignments, todayStr);

  const ref = doc(db, "daily_checkins", `${user.uid}_${todayStr}`);
  const isNew = await runTransaction(db, async (tx) => {
    if ((await tx.get(ref)).exists()) return false;
    tx.set(ref, {
      memberId: user.uid,
      memberName: user.name,
      date: todayStr,
      checkedInAt: serverTimestamp(),
      status: "checked_in",
      checkinPendingTasks: stats.pending,
      checkinInProgressTasks: stats.inProgress,
    });
    return true;
  });

  if (isNew) {
    await sendNotification({
      userId: user.createdBy,
      type: "check_in",
      title: "Team Check-In",
      message: `${user.name} has checked in for today.`,
      link: `/tech-admin/team/${user.uid}`,
    });
  }

  return getWhatsAppUrl(ADMIN_WHATSAPP, buildCheckinMessage(user.name, todayStr, stats));
}
