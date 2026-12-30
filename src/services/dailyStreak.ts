/**
 * The daily streak in the browser (2026-12-30, `orders-work.md` §9.29): reads only. Streaks and certificates are
 * written by `api/daily-streak`, from the server's clock. During `vite dev` and in the Android app the server is the live one.
 */
import { collection, doc, onSnapshot, query, where } from "firebase/firestore";
import { auth, db } from "@/services/firebase";
import type { DailyOpsDay } from "@/services/dailyOps";
import { isNative } from "@/utils/platform";
import { addDay, CERTIFICATES, mondayOf, REASONS, STREAKS, type Certificate, type DayProgress, type DayVerdict, type ReasonDay, type ReasonMark, type ReasonState, type ReasonTask, type StreakRow } from "@/utils/dailyStreak";

export type SavedCertificate = Certificate & { id: string };
export interface CloseResult { verdict: DayVerdict; current: number; best: number; certificate: string | null;
  /** Who reads the reasons sent with this report ("Tech Lead"), or null when there are none. */
  verifier?: string | null }
export type SavedReason = ReasonDay & { id: string };

export function watchStreak(uid: string, cb: (row: StreakRow | null) => void): () => void {
  return onSnapshot(doc(db, STREAKS, uid), (s) => cb(s.exists() ? (s.data() as StreakRow) : null), () => cb(null));
}

/** The team's board. `null` = it could not be read. */
export function watchBoard(teamAdminUid: string, cb: (rows: StreakRow[] | null) => void): () => void {
  return onSnapshot(
    query(collection(db, STREAKS), where("teamAdminUid", "==", teamAdminUid)),
    (s) => cb(s.docs.map((d) => d.data() as StreakRow).filter((r) => r.active !== false)),
    () => cb(null),
  );
}

const certs = (docs: { id: string; data(): unknown }[]) => docs.map((d) => ({ ...(d.data() as Certificate), id: d.id })).sort((a, b) => b.from.localeCompare(a.from) || a.name.localeCompare(b.name));

export function watchMyCertificates(uid: string, teamAdminUid: string, cb: (list: SavedCertificate[]) => void): () => void {
  return onSnapshot(query(collection(db, CERTIFICATES), where("teamAdminUid", "==", teamAdminUid), where("uid", "==", uid)), (s) => cb(certs(s.docs)), () => cb([]));
}

/** Everybody's certificates of this week and the last one. */
export function watchRecentCertificates(teamAdminUid: string, today: string, cb: (list: SavedCertificate[]) => void): () => void {
  const monday = mondayOf(today);
  return onSnapshot(
    query(collection(db, CERTIFICATES), where("teamAdminUid", "==", teamAdminUid), where("from", "in", [...new Set([monday, addDay(monday, -7), `${addDay(`${today.slice(0, 7)}-01`, -1).slice(0, 7)}-01`])])),
    (s) => cb(certs(s.docs)), () => cb([]),
  );
}

/** One person's reasons of one day. */
export function watchReason(uid: string, date: string, cb: (r: ReasonDay | null) => void): () => void {
  return onSnapshot(doc(db, REASONS, `${uid}_${date}`), (s) => cb(s.exists() ? (s.data() as ReasonDay) : null), () => cb(null));
}

/** The team's reasons: every one still waiting (oldest first), or those marked, of this month and the last (newest first). */
export function watchReasons(teamAdminUid: string, state: ReasonState, cb: (list: SavedReason[] | null) => void): () => void {
  const month = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 7);
  const mine = [where("teamAdminUid", "==", teamAdminUid), where("state", "==", state)];
  const sign = state === "waiting" ? 1 : -1;
  return onSnapshot(
    query(collection(db, REASONS), ...mine, ...(state === "waiting" ? [] : [where("month", "in", [month, addDay(`${month}-01`, -1).slice(0, 7)])])),
    (s) => cb(s.docs.map((d) => ({ ...(d.data() as ReasonDay), id: d.id })).sort((a, b) => sign * (a.sentMs - b.sentMs))),
    () => cb(null),
  );
}

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error("Please sign in again.");
  const base = isNative() || import.meta.env.DEV ? "https://dreamteamos.vercel.app" : "";
  const res = await fetch(`${base}/api/daily-streak`, {
    method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body),
  }).catch(() => { throw new Error("Check the connection and try again."); });
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: T; error?: string };
  if (!res.ok || !json.ok) throw new Error(json.error || "Something went wrong. Please try again.");
  return json.result as T;
}

/** The AI reads what moved and says how far each work is. */
export const sendProgressUpdate = (uid: string, text: string) => call<DayProgress>({ action: "update", uid, text });
/** Counts today, once the report is saved. */
export const closeDay = (uid: string) => call<CloseResult>({ action: "close", uid });
/** The Tech Lead's word on one reason; `t.reason` goes along so that they mark what they read. */
export const markReason = (id: string, t: ReasonTask, mark: ReasonMark) => call<ReasonDay>({ action: "mark", id, task: t.id, reason: t.reason, mark });
export interface TeamReport { people: { uid: string; name: string }[]; row: StreakRow | null; days: DailyOpsDay[] }
/** One person's month, for the tech lead, the tech admin, the sales admin and the CEO; the server checks who asks. */
export const loadTeamReport = (month: string, person: string | null) => call<TeamReport>({ action: "report", month, person });
/** Settles the days that ended when the nightly run has not. */
/** Time for the next look at everybody's progress; the server sends each part of the day once. */
export const askReminders = () => call<null>({ action: "remind" });
export const openBoard = () => call<null>({ action: "open" });
