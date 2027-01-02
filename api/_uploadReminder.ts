/**
 * The upload reminder of the daily check (rules in `src/utils/driveReminder`). Morning and evening, one bell and one push per
 * member while a finished job's file is missing. The underscore keeps Vercel from making it a function of its own.
 */
import type admin from "firebase-admin";
import { tellOnce } from "./_tell.js";
import { REMIND_DAYS, uploadNotices } from "../src/utils/driveReminder.js";
import { istDayOf, plusDays } from "../src/utils/lateWork.js";

type Row = Record<string, unknown> & { id: string };
const rows = (s: { docs: { id: string; data: () => unknown }[] }): Row[] => s.docs.map((d) => ({ ...(d.data() as object), id: d.id }));

export async function remindUploads(db: admin.firestore.Firestore, now: number): Promise<number> {
  const hour = new Date(now + 5.5 * 3_600_000).getUTCHours();
  // The clock also runs at 14:30: two a day are enough.
  const part = hour >= 7 && hour < 12 ? "morning" : hour >= 17 && hour < 22 ? "evening" : "";
  if (!part) return 0;
  const today = istDayOf(now);
  const [jobs, users] = await Promise.all([
    db.collection("work_assignments").where("completedDate", ">=", plusDays(today, -REMIND_DAYS)).get(),
    db.collection("users").where("role", "==", "tech_member").get(),
  ]);
  const sent = await Promise.all(uploadNotices(rows(jobs), rows(users)).map((n) => tellOnce(db, "late-work", {
    key: `drive_remind_${n.uid}_${today}_${part}`, type: "drive_upload", link: "/tech/my-work", ...n,
  })));
  return sent.filter(Boolean).length;
}
