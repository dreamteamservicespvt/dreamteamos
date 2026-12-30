/**
 * Daily Operations storage (2026-12-05): `daily_ops/{uid}_{yyyy-MM-dd}` — one person's plan for one day,
 * and its end-of-day report on the same document. Rules: `utils/dailyOps`; module: `orders-work.md` §9.24.
 *
 * Reads are scoped (read quota, §28): a person's own days by `uid`; the team view by `teamAdminUid` + `date`
 * (two equalities, no composite index needed).
 */
import { collection, doc, onSnapshot, query, serverTimestamp, setDoc, updateDoc, where } from "firebase/firestore";
import { db } from "@/services/firebase";
import type { AppUser } from "@/types";
import { dailyOpsDocId, teamAdminUidOf, usableItems, type DailyOpsItem } from "@/utils/dailyOps";
import type { DayProgress } from "@/utils/dailyStreak";

export const DAILY_OPS = "daily_ops";

export interface DailyOpsDay {
  id: string;
  uid: string;
  name: string;
  role: AppUser["role"];
  teamAdminUid: string;
  date: string;
  items: DailyOpsItem[];
  /** When the plan was FIRST written (2026-12-30); `planSubmittedAt` moves with every edit. The streak goes by this. */
  plannedAt?: { toDate?: () => Date } | null;
  planSubmittedAt?: { toDate?: () => Date } | null;
  reportSubmittedAt?: { toDate?: () => Date } | null;
  /** What the AI read from the last progress update; written by `api/daily-streak`. */
  progress?: DayProgress | null;
  /** Works taken off the plan after it was written, for the team leader to see. */
  removed?: string[];
}

const fromSnap = (id: string, data: Record<string, unknown>): DailyOpsDay => ({ id, items: [], ...(data as Omit<DailyOpsDay, "id">) });

/** One person's day, live. `null` when nothing was written that day. */
export function watchDailyOpsDay(uid: string, date: string, cb: (day: DailyOpsDay | null) => void): () => void {
  return onSnapshot(
    doc(db, DAILY_OPS, dailyOpsDocId(uid, date)),
    (snap) => cb(snap.exists() ? fromSnap(snap.id, snap.data()) : null),
    () => cb(null),
  );
}

/** Every day this person wrote — the calendar's dots and the history. */
export function watchMyDailyOps(uid: string, cb: (days: DailyOpsDay[]) => void): () => void {
  return onSnapshot(
    query(collection(db, DAILY_OPS), where("uid", "==", uid)),
    (snap) => cb(snap.docs.map((d) => fromSnap(d.id, d.data()))),
    () => cb([]),
  );
}

/** Everyone in the team on one day — the team leader's and the tech admin's view. */
export function watchTeamDailyOps(teamAdminUid: string, date: string, cb: (days: DailyOpsDay[]) => void): () => void {
  return onSnapshot(
    query(collection(db, DAILY_OPS), where("teamAdminUid", "==", teamAdminUid), where("date", "==", date)),
    (snap) => cb(snap.docs.map((d) => fromSnap(d.id, d.data()))),
    () => cb([]),
  );
}

/** Saves the morning plan (again, when edited: `before` = the plan as it was). Statuses already given are kept for items that stay. */
export async function saveDailyPlan(user: AppUser, date: string, items: DailyOpsItem[], before?: DailyOpsDay | null): Promise<void> {
  const list = usableItems(items).map((i) => ({ id: i.id, text: i.text, status: i.status ?? null, remark: i.remark ?? null }));
  await setDoc(doc(db, DAILY_OPS, dailyOpsDocId(user.uid, date)), {
    uid: user.uid,
    name: user.name,
    role: user.role,
    teamAdminUid: teamAdminUidOf(user),
    date,
    items: list,
    planSubmittedAt: serverTimestamp(),
    ...(before && usableItems(before.items).length ? { removed: [...(before.removed || []), ...usableItems(before.items).filter((b) => !list.some((i) => i.id === b.id)).map((b) => b.text)] } : { plannedAt: serverTimestamp() }),
  }, { merge: true });
}

/** Works ticked during the day. */
export async function saveDailyTicks(id: string, items: DailyOpsItem[]): Promise<void> {
  await updateDoc(doc(db, DAILY_OPS, id), { items: items.map((i) => ({ id: i.id, text: i.text, status: i.status ?? null, remark: i.remark ?? null })) });
}

/** Saves the end-of-day report: every item's done / not done and remark. */
export async function saveDailyReport(user: AppUser, date: string, items: DailyOpsItem[]): Promise<void> {
  const list = usableItems(items).map((i) => ({ id: i.id, text: i.text, status: i.status ?? null, remark: i.remark?.trim() || null }));
  await setDoc(doc(db, DAILY_OPS, dailyOpsDocId(user.uid, date)), {
    uid: user.uid,
    name: user.name,
    role: user.role,
    teamAdminUid: teamAdminUidOf(user),
    date,
    items: list,
    reportSubmittedAt: serverTimestamp(),
  }, { merge: true });
}
