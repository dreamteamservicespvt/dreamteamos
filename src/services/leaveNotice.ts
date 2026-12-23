/**
 * "X is on leave today" to the people who plan the day (2026-12-23).
 *
 * A check-in tells the Tech Admin that the person is here. Leave asked for today said nothing to anybody, so the team
 * waited for someone who was not coming. Sent only when the request covers today; one per person per request.
 * Never blocks the request: it is already saved when this runs.
 */
import { collection, getDocs, query, where } from "firebase/firestore";
import { db } from "@/services/firebase";
import { sendNotification } from "@/services/notifications";
import { printDay } from "@/services/leave";
import { leaderMenuAllows } from "@/utils/leaderMenu";
import type { AppUser } from "@/types";

const LEADER_ATTENDANCE = "/team-leader/attendance";

export async function notifyLeaveToday(
  person: Pick<AppUser, "uid" | "name" | "createdBy" | "leadUid">,
  request: { id: string; fromDate: string; toDate: string; reason: string; what: string },
  today: string,
): Promise<void> {
  if (request.fromDate > today || request.toDate < today || !person.createdBy) return;
  try {
    const leaders = await getDocs(query(collection(db, "users"),
      where("createdBy", "==", person.createdBy), where("role", "==", "tech_team_leader")))
      .then((s) => s.docs.map((d) => ({ ...d.data(), uid: d.id } as AppUser)))
      .catch(() => [] as AppUser[]);
    const span = request.toDate !== request.fromDate ? ` (until ${printDay(request.toDate)})` : "";
    const message = `${person.name} asked for ${request.what} today${span}.${request.reason.trim() ? ` Reason: ${request.reason.trim()}` : ""}`;
    const to = [
      { uid: person.createdBy, link: "/tech-admin/attendance" },
      // A leader who has Attendance in their menu; never the person's own Team Lead login.
      ...leaders.filter((l) => l.isActive !== false && l.uid !== person.leadUid && leaderMenuAllows(l, LEADER_ATTENDANCE))
        .map((l) => ({ uid: l.uid, link: LEADER_ATTENDANCE })),
    ];
    await Promise.all(to.map((t) => sendNotification({
      userId: t.uid, type: "leave_request", title: "Leave asked for today", message, link: t.link,
      dedupeKey: `leave_today_${request.id}_${t.uid}`,
    })));
  } catch (err) {
    console.error("[leave] could not tell the team about today's leave:", err);
  }
}
