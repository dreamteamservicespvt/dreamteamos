/**
 * Daily Operations storage (2026-12-05): `daily_ops/{uid}_{yyyy-MM-dd}` — one person's plan for one day,
 * and its end-of-day report on the same document. Rules: `utils/dailyOps`; module: `orders-work.md` §9.24.
 *
 * Reads are scoped (read quota, §28): a person's own days by `uid`; the team view by `teamAdminUid` + `date`
 * (two equalities, no composite index needed).
 */
import { collection, doc, onSnapshot, query, runTransaction, serverTimestamp, where } from "firebase/firestore";
import { db } from "@/services/firebase";
import type { AppUser } from "@/types";
import { dailyOpsDocId, teamAdminUidOf, usableItems, withJobs, type DailyOpsItem, type JobLike } from "@/utils/dailyOps";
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

// ── Writes (2026-12-31) ─────────────────────────────────────────────────────────────────────────
// Every write reads the day as it is NOW on the server and changes it work by work (by id). Before, each one wrote back the
// whole list from the copy on that screen: a stale copy (another device, the check-out's first look, an old tab, the
// morning popup over a plan written elsewhere) silently dropped works and moved the plan's time, so a day of 3 works
// was reported as 2 and its streak was not counted (Anjali, 2026-12-30).

/** Today's plan was already written (on another device, or a moment ago): nothing was overwritten. */
export class PlanExistsError extends Error { constructor() { super("Today's plan is already saved. It is open in Daily Operations."); } }
/** The plan changed while the report was open: the report shows the new list; nothing was saved. */
export class PlanChangedError extends Error { constructor() { super("Your plan changed while this was open. Check the list again and send it."); } }

const clean = (i: DailyOpsItem) => ({ id: i.id, text: i.text, status: i.status ?? null, remark: i.remark ?? null, ...(i.jobId ? { jobId: i.jobId } : {}) });
const live = (d: Record<string, unknown> | undefined) => usableItems(((d?.items as DailyOpsItem[]) || []));

/**
 * Saves the morning plan, or an edit of it (`before` = the plan as the editor opened it). A new plan never replaces one that
 * is already there (`PlanExistsError`). Statuses already given stay with their works; works taken off go to `removed`;
 * `plannedAt`, the time the streak goes by, is set once and never moved.
 */
export async function saveDailyPlan(user: AppUser, date: string, items: DailyOpsItem[], before?: DailyOpsDay | null): Promise<void> {
  const ref = doc(db, DAILY_OPS, dailyOpsDocId(user.uid, date));
  await runTransaction(db, async (t) => {
    const snap = await t.get(ref);
    const data = snap.exists() ? snap.data() : undefined;
    const now = live(data);
    if (now.length && !(before && usableItems(before.items).length)) throw new PlanExistsError();
    const list = usableItems(items).map((i) => clean({ ...i, status: i.status ?? now.find((n) => n.id === i.id)?.status ?? null, remark: i.remark ?? now.find((n) => n.id === i.id)?.remark ?? null, jobId: i.jobId ?? now.find((n) => n.id === i.id)?.jobId }));
    // A work added elsewhere after this editor opened (a job, another device) is kept, not dropped.
    const opened = new Set(usableItems(before?.items || []).map((i) => i.id));
    for (const n of now) if (!opened.has(n.id) && !list.some((i) => i.id === n.id)) list.push(clean(n));
    const gone = now.filter((n) => opened.has(n.id) && !list.some((i) => i.id === n.id)).map((n) => n.text);
    t.set(ref, {
      uid: user.uid, name: user.name, role: user.role, teamAdminUid: teamAdminUidOf(user), date, items: list,
      planSubmittedAt: serverTimestamp(),
      ...(data?.plannedAt ? {} : { plannedAt: serverTimestamp() }),
      ...(gone.length ? { removed: [...((data?.removed as string[]) || []), ...gone] } : {}),
    }, { merge: true });
  });
}

/** A work ticked (or unticked) during the day. Only that work changes. */
export async function toggleDailyTick(id: string, itemId: string): Promise<void> {
  const ref = doc(db, DAILY_OPS, id);
  await runTransaction(db, async (t) => {
    const snap = await t.get(ref);
    if (!snap.exists()) return;
    const items = ((snap.data().items as DailyOpsItem[]) || []).map((i) => (i.id === itemId ? { ...i, status: i.status === "done" ? null : "done" } : i));
    t.update(ref, { items: items.map(clean) });
  });
}

/** Today's jobs into the plan, and a completed job's work completed (`withJobs`). Not once the report is sent. */
export async function syncJobItems(id: string, jobs: readonly JobLike[]): Promise<boolean> {
  const ref = doc(db, DAILY_OPS, id);
  return runTransaction(db, async (t) => {
    const snap = await t.get(ref);
    if (!snap.exists()) return false;
    const d = snap.data();
    if (d.reportSubmittedAt || !live(d).length) return false;
    const next = withJobs((d.items as DailyOpsItem[]) || [], jobs, (d.removed as string[]) || []);
    if (!next) return false;
    t.update(ref, { items: next.map(clean) });
    return true;
  });
}

/**
 * Saves the end-of-day report: each work's done / not done and remark, by id, on the plan as it is now. A work on the plan
 * that the report did not show refuses it (`PlanChangedError`), so a work can never disappear from a report.
 */
export async function saveDailyReport(user: AppUser, date: string, items: DailyOpsItem[]): Promise<void> {
  const ref = doc(db, DAILY_OPS, dailyOpsDocId(user.uid, date));
  const marks = new Map(usableItems(items).map((i) => [i.id, i]));
  await runTransaction(db, async (t) => {
    const snap = await t.get(ref);
    const now = live(snap.exists() ? snap.data() : undefined);
    if (now.some((n) => !marks.has(n.id))) throw new PlanChangedError();
    const list = (now.length ? now : usableItems(items)).map((n) => {
      const m = marks.get(n.id);
      return clean({ ...n, status: m?.status ?? n.status ?? null, remark: m?.remark?.trim() || null });
    });
    t.set(ref, {
      uid: user.uid, name: user.name, role: user.role, teamAdminUid: teamAdminUidOf(user), date, items: list,
      reportSubmittedAt: serverTimestamp(),
    }, { merge: true });
  });
}
