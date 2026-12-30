/**
 * The daily streak in the browser (2026-12-30, `orders-work.md` §9.29): reads only. Streaks and certificates are
 * written by `api/daily-streak`, from the server's clock. During `vite dev` and in the Android app the server is the live one.
 */
import { collection, doc, onSnapshot, query, where } from "firebase/firestore";
import { auth, db } from "@/services/firebase";
import type { DailyOpsDay } from "@/services/dailyOps";
import { isNative } from "@/utils/platform";
import { addDay, CERTIFICATES, mondayOf, STREAKS, type Certificate, type DayProgress, type DayVerdict, type StreakRow } from "@/utils/dailyStreak";

export type SavedCertificate = Certificate & { id: string };
export interface CloseResult { verdict: DayVerdict; current: number; best: number; certificate: string | null }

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
    query(collection(db, CERTIFICATES), where("teamAdminUid", "==", teamAdminUid), where("from", "in", [monday, addDay(monday, -7)])),
    (s) => cb(certs(s.docs)), () => cb([]),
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
export interface TeamReport { people: { uid: string; name: string }[]; row: StreakRow | null; days: DailyOpsDay[] }
/** One person's month, for the tech admin, the sales admin and the CEO; the server checks who asks. */
export const loadTeamReport = (month: string, person: string | null) => call<TeamReport>({ action: "report", month, person });
/** Settles the days that ended when the nightly run has not. */
export const openBoard = () => call<null>({ action: "open" });
