/**
 * The late-work counts on screen, and forgiving one (owner, 2026-12-24; rules in `utils/lateWork`).
 *
 * Counts (`late_strikes`) are written only by the server's check (`api/late-work`). From here a leader or an
 * admin takes one away or puts it back, and the member gives their reason. After either, the person's
 * attendance is brought in line at once (`planPenaltyMarks`), the same plan the server runs every night.
 */
import {
  collection, deleteDoc, doc, getDoc, getDocs, onSnapshot, query, serverTimestamp, setDoc, updateDoc, where,
} from "firebase/firestore";
import { db } from "@/services/firebase";
import { sendNotification } from "@/services/notifications";
import { useAuthStore } from "@/store/authStore";
import {
  dayText, LATE_TYPE_LABEL, PENALTY_STATUS, planPenaltyMarks, strikePeriodKey, type LateStrike, type PenaltyMark,
} from "@/utils/lateWork";

const STRIKES = "late_strikes";
export const LATE_SETTINGS = "late_work";
/** Who the attendance record says marked a penalty. */
export const LATE_MARKER = "late-work";

export interface LateActor { uid: string; name: string }
export interface LateSettings { enabled: boolean; doneDay?: string | null; updatedByName?: string | null }

const rows = (snap: { docs: { id: string; data: () => unknown }[] }): LateStrike[] =>
  snap.docs.map((d) => ({ ...(d.data() as LateStrike), id: d.id })).sort((a, b) => b.date.localeCompare(a.date));

/** One person's counts, every period (a member's own page). */
export function watchCountsOf(uid: string, cb: (s: LateStrike[]) => void, onError?: (e: Error) => void): () => void {
  return onSnapshot(query(collection(db, STRIKES), where("uid", "==", uid)), (s) => cb(rows(s)), (e) => onError?.(e));
}

/** A team's counts of one pay period. */
export function watchTeamCounts(
  teamAdminUid: string, period: string, cb: (s: LateStrike[]) => void, onError?: (e: Error) => void,
): () => void {
  return onSnapshot(
    query(collection(db, STRIKES), where("periodKey", "==", strikePeriodKey(teamAdminUid, period))),
    (s) => cb(rows(s)), (e) => onError?.(e),
  );
}

/**
 * Everything that waits for its client: orders, and jobs with no order behind them. Whose team it is, is the
 * screen's question: `techAdminId` is whoever handed the order out (a Team Lead as often as the admin).
 */
export function watchHeld<T>(from: "orders" | "work_assignments", cb: (rows: T[]) => void, onError?: (e: Error) => void): () => void {
  return onSnapshot(
    query(collection(db, from), where("clientHold.since", ">", 0)),
    (s) => cb(s.docs.map((d) => ({ ...(d.data() as object), id: d.id }) as T)),
    (e) => onError?.(e),
  );
}

export function watchLateSettings(cb: (s: LateSettings) => void): () => void {
  return onSnapshot(doc(db, "app_settings", LATE_SETTINGS),
    (s) => cb({ enabled: true, ...(s.data() as Partial<LateSettings> | undefined) }), () => cb({ enabled: true }));
}

/** The whole system on or off (tech admin, main admin). Off = nothing new is counted; what stands stays. */
export async function setLateWorkEnabled(enabled: boolean, by: LateActor): Promise<void> {
  await setDoc(doc(db, "app_settings", LATE_SETTINGS), {
    enabled, updatedAt: serverTimestamp(), updatedByUid: by.uid, updatedByName: by.name,
  }, { merge: true });
}

/** Nobody forgives themself: not the login they are in, not the personal account linked to it. */
export function canDecideCount(uid: string): boolean {
  const me = useAuthStore.getState?.()?.user;
  if (!me || !["tech_team_leader", "tech_admin", "main_admin"].includes(me.role)) return false;
  return uid !== me.uid && uid !== me.personalUid;
}

export class NotYoursToDecide extends Error {
  constructor() { super("Only your Tech Admin can decide this one."); this.name = "NotYoursToDecide"; }
}

/** Make one person's attendance say what their counts say. */
export async function syncPenaltyMarks(uid: string): Promise<void> {
  const strikes = rows(await getDocs(query(collection(db, STRIKES), where("uid", "==", uid))));
  const dates = [...new Set(strikes.map((s) => s.date))];
  const marks: Record<string, PenaltyMark | undefined> = {};
  await Promise.all(dates.map(async (date) => {
    const snap = await getDoc(doc(db, "attendance", `${uid}_${date}`));
    if (snap.exists()) marks[date] = snap.data() as PenaltyMark;
  }));
  const plan = planPenaltyMarks(strikes, marks);
  const name = strikes[0]?.name || "";
  await Promise.all([
    ...plan.set.map(({ date, before }) => setDoc(doc(db, "attendance", `${uid}_${date}`), {
      memberId: uid, memberName: name, date, month: date.slice(0, 7), status: PENALTY_STATUS, before,
      markedBy: LATE_MARKER, markedByName: "Late work", markedAt: serverTimestamp(),
    }, { merge: true })),
    ...plan.clear.map(({ date, restore }) => restore
      ? setDoc(doc(db, "attendance", `${uid}_${date}`), { status: restore, before: null, markedAt: serverTimestamp() }, { merge: true })
      : deleteDoc(doc(db, "attendance", `${uid}_${date}`))),
  ]);
}

/** Take a count away: the day's work is forgiven, the ones after it move down, an absence becomes present again. */
export async function removeCount(strike: LateStrike, why: string, by: LateActor): Promise<void> {
  if (!canDecideCount(strike.uid)) throw new NotYoursToDecide();
  await updateDoc(doc(db, STRIKES, strike.id), {
    removed: { byUid: by.uid, byName: by.name, at: Date.now(), why: why.trim() || "Forgiven" },
  });
  await syncPenaltyMarks(strike.uid);
  void sendNotification({
    userId: strike.uid,
    type: "late_work",
    title: "Late count removed",
    message: `${by.name} removed your late count of ${dayText(strike.date)} (${LATE_TYPE_LABEL[strike.type]}).`,
    link: "/late-work",
    dedupeKey: `late_removed_${strike.id}`,
  });
}

export async function putCountBack(strike: LateStrike): Promise<void> {
  if (!canDecideCount(strike.uid)) throw new NotYoursToDecide();
  await updateDoc(doc(db, STRIKES, strike.id), { removed: null });
  await syncPenaltyMarks(strike.uid);
}

/** The member's own word on why it was late; the leader or the admin decides. */
export async function giveReason(strike: LateStrike, reason: string): Promise<void> {
  await updateDoc(doc(db, STRIKES, strike.id), { reason: reason.trim().slice(0, 500), reasonAt: Date.now() });
}

/** A Penalty Absent changed by hand on Team Attendance: what stood behind it that day is forgiven too. */
export async function removeCountsOfDay(uid: string, date: string, by: LateActor): Promise<void> {
  const snap = await getDocs(query(collection(db, STRIKES), where("uid", "==", uid)));
  await Promise.all(rows(snap).filter((s) => s.date === date && !s.removed).map((s) => updateDoc(doc(db, STRIKES, s.id), {
    removed: { byUid: by.uid, byName: by.name, at: Date.now(), why: "Changed on Team Attendance" },
  })));
  // The day itself was just set by hand and stays as set; later days move down by one.
  await syncPenaltyMarks(uid);
}
