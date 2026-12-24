/**
 * The daily check for late work (owner, 2026-12-24; rules in `src/utils/lateWork`, one day read by `lateWorkDay`).
 *
 * Vercel's clock calls it at 8:30, 14:30 and 18:30 India time. The first run after midnight counts the day that
 * ended; every run also counts any day a failed run left out, brings the attendance records in line with the counts
 * and tells people whose work is due soon. The answer comes from the times on the records, not from when this
 * runs, and every write has an id of its own, so a second run changes nothing.
 *
 * `late_strikes/{uid}_{type}_{day}`: one count. Only this file creates them; leaders and admins take them away.
 * Runtime relative imports end in `.js` (CLAUDE.md §28).
 */
import type { VercelRequest, VercelResponse } from "@vercel/node";
import admin from "firebase-admin";
import { cronAuthProblem } from "../src/utils/cronAuth.js";
import {
  dayStartMs, dayText, isSundayDay, isTrialDay, istDayOf, LATE_CYCLE_START_DAY, LATE_START_DAY, LATE_TYPE_LABEL, latePeriodOf,
  PENALTY_STATUS, planPenaltyMarks, plusDays, strikeId, strikeLevels, strikePeriodKey, type LateStrike, type PenaltyMark, type StrikeLevel,
} from "../src/utils/lateWork.js";
import { countDay, dueSoon, worksText, type DayRecords } from "../src/utils/lateWorkDay.js";

export const config = { maxDuration: 60 };

const APP_ICON = "https://dreamteamos.vercel.app/icon-192.png";
/** A day nobody counted is still counted this many days later, no more. */
const CATCH_UP_DAYS = 7;
/** Marks that say the person was not at work that day. */
const OFF = new Set(["leave", "half_leave", "holiday", "comp_off"]);

type Db = admin.firestore.Firestore;
type Doc = Record<string, unknown> & { id: string };

function database(): Db {
  if (!admin.apps.length) {
    admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY || "{}")) });
  }
  return admin.firestore();
}

const list = (s: { docs: { id: string; data: () => unknown }[] }): Doc[] => s.docs.map((d) => ({ ...(d.data() as object), id: d.id }));

async function byIds(db: Db, collection: string, ids: string[]): Promise<Map<string, Doc>> {
  const out = new Map<string, Doc>();
  for (let i = 0; i < ids.length; i += 200) {
    const part = ids.slice(i, i + 200);
    if (!part.length) continue;
    for (const d of await db.getAll(...part.map((id) => db.collection(collection).doc(id)))) {
      if (d.exists) out.set(d.id, { ...(d.data() as object), id: d.id });
    }
  }
  return out;
}

const alreadyThere = (e: unknown): boolean => {
  const code = (e as { code?: unknown }).code;
  return code === 6 || code === "already-exists" || /already exists/i.test(String((e as Error)?.message));
};

/** One bell and one push, once per key. */
async function tell(db: Db, n: { key: string; uid: string; type: string; title: string; message: string; link: string }): Promise<boolean> {
  try {
    await db.collection("notifications").doc(n.key.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 1400)).create({
      userId: n.uid, type: n.type, title: n.title, message: n.message, link: n.link, read: false,
      createdAt: admin.firestore.FieldValue.serverTimestamp(), meta: { source: "late-work" },
    });
  } catch (e) {
    if (alreadyThere(e)) return false;
    throw e;
  }
  try {
    const tokens = list(await db.collection("fcmTokens").where("userId", "==", n.uid).get()).map((d) => String(d.token ?? d.id)).filter(Boolean);
    if (tokens.length) {
      const sent = await admin.messaging().sendEachForMulticast({
        tokens,
        data: { title: n.title, body: n.message, type: n.type, channelId: "default", link: n.link, icon: APP_ICON },
        android: { priority: "high", ttl: 86_400_000 },
        webpush: { headers: { Urgency: "normal" } },
      });
      const gone = ["messaging/invalid-registration-token", "messaging/registration-token-not-registered"];
      await Promise.all(sent.responses.map((r, i) => (!r.success && gone.includes(String(r.error?.code)) ? db.collection("fcmTokens").doc(tokens[i]).delete() : null)));
    }
  } catch (e) {
    console.warn("[late-work] push failed:", e instanceof Error ? e.message : e);
  }
  return true;
}

/** The records a run needs. Jobs handed in before `sinceMs` were settled by earlier runs and are not read again. */
async function read(db: Db, users: Doc[], sinceMs: number, withMonths: boolean): Promise<DayRecords> {
  const [open, done, waiting, months] = await Promise.all([
    db.collection("work_assignments").where("status", "in", ["assigned", "in_progress", "editing"]).get(),
    db.collection("work_assignments").where("completedAt", ">=", admin.firestore.Timestamp.fromMillis(sinceMs)).get(),
    db.collection("orders").where("status", "==", "unassigned").get(),
    withMonths ? db.collection("smm_campaigns").where("status", "==", "active").get() : null,
  ]);
  const jobs = [...new Map([...list(open), ...list(done)].map((j) => [j.id, j])).values()];
  const orders = new Map(list(waiting).map((o) => [o.id, o]));
  const wanted = [...new Set(jobs.map((j) => String(j.orderId || "")).filter((id) => id && !orders.has(id)))];
  for (const [id, o] of await byIds(db, "orders", wanted)) orders.set(id, o);
  return { users, jobs, orders: [...orders.values()], months: months ? list(months) : [] };
}

/** Count one day. Returns the counts that are new, and work that was late with nobody to ask. */
async function countOneDay(db: Db, day: string, r: DayRecords, now: number) {
  if (isSundayDay(day) || (await db.collection("holidays").doc(day).get()).exists) return { fresh: [] as LateStrike[], unowned: [] };
  const marks = new Map(list(await db.collection("attendance").where("date", "==", day).get()).map((m) => [String(m.memberId), String(m.status)]));
  const { counts, unowned } = countDay(day, r, (uid) => OFF.has(marks.get(uid) || ""));
  const fresh: LateStrike[] = [];
  for (const c of counts) {
    const strike: LateStrike = {
      id: strikeId(c.uid, c.type, day), uid: c.uid, name: c.name, type: c.type, date: day, teamAdminUid: c.teamAdminUid,
      periodKey: strikePeriodKey(c.teamAdminUid, latePeriodOf(day)), works: c.works, trial: isTrialDay(day), createdMs: now, removed: null,
    };
    try {
      await db.collection("late_strikes").doc(strike.id).create(strike);
      fresh.push(strike);
    } catch (e) {
      if (!alreadyThere(e)) throw e;
    }
  }
  return { fresh, unowned };
}

/**
 * Attendance says what the counts say. Whole pay periods are read (this one, and the last one for its first days),
 * because what a count means depends on the ones before it. A day that has since become a leave or a
 * holiday takes its count away.
 */
async function bringInLine(db: Db, today: string, now: number): Promise<Map<string, StrikeLevel>> {
  const since = `${latePeriodOf(plusDays(today, -12))}-${String(LATE_CYCLE_START_DAY).padStart(2, "0")}`;
  const strikes = list(await db.collection("late_strikes").where("date", ">=", since).get()) as unknown as LateStrike[];
  const marks = await byIds(db, "attendance", [...new Set(strikes.map((s) => `${s.uid}_${s.date}`))]);
  for (const s of strikes) {
    if (s.removed || !OFF.has(String(marks.get(`${s.uid}_${s.date}`)?.status || ""))) continue;
    s.removed = { byUid: "late-work", byName: "Late work", at: now, why: "The day is a leave or a holiday", auto: true };
    await db.collection("late_strikes").doc(s.id).update({ removed: s.removed });
  }
  for (const uid of new Set(strikes.map((s) => s.uid))) {
    const mine = strikes.filter((s) => s.uid === uid);
    const own: Record<string, PenaltyMark | undefined> = {};
    for (const s of mine) {
      const m = marks.get(`${uid}_${s.date}`);
      if (m) own[s.date] = m as unknown as PenaltyMark;
    }
    const plan = planPenaltyMarks(mine, own);
    const stamp = admin.firestore.FieldValue.serverTimestamp();
    for (const { date, before } of plan.set) {
      await db.collection("attendance").doc(`${uid}_${date}`).set({
        memberId: uid, memberName: mine[0].name, date, month: date.slice(0, 7), status: PENALTY_STATUS, before,
        markedBy: "late-work", markedByName: "Late work", markedAt: stamp,
      }, { merge: true });
    }
    for (const { date, restore } of plan.clear) {
      const ref = db.collection("attendance").doc(`${uid}_${date}`);
      if (restore) await ref.set({ status: restore, before: null, markedAt: stamp }, { merge: true });
      else await ref.delete();
    }
  }
  return strikeLevels(strikes);
}

function countNews(s: LateStrike, level: StrikeLevel | undefined): { title: string; message: string } {
  const what = `${dayText(s.date)}, ${LATE_TYPE_LABEL[s.type]}. ${worksText(s.works)}.`;
  if (level?.kind === "absent") return { title: `Marked absent: ${dayText(s.date)}`, message: `Late again after 3 warnings. ${what} Open to give your reason.` };
  if (level?.kind === "warning") return { title: `Late work: warning ${level.n} of 3`, message: `${what} After 3 warnings each late day is an absent.` };
  return { title: "Late work (trial week)", message: `${what} This week nothing is counted.` };
}

export async function runLateWork(db: Db, now: number): Promise<{ days: string[]; counts: number; soon: number; off?: boolean }> {
  const today = istDayOf(now);
  const hour = new Date(now + 5.5 * 3_600_000).getUTCHours();
  const settings = db.collection("app_settings").doc("late_work");
  const saved = (await settings.get()).data() as { enabled?: boolean; doneDay?: string } | undefined;
  const yesterday = plusDays(today, -1);

  // Off: days pass uncounted, so switching it on again never looks back.
  if (saved?.enabled === false) {
    if ((saved.doneDay || "") < yesterday) await settings.set({ doneDay: yesterday }, { merge: true });
    return { days: [], counts: 0, soon: 0, off: true };
  }

  const first = [LATE_START_DAY, plusDays(today, -CATCH_UP_DAYS), saved?.doneDay ? plusDays(saved.doneDay, 1) : ""].sort().pop() as string;
  const days: string[] = [];
  for (let d = first; d <= yesterday; d = plusDays(d, 1)) days.push(d);

  const users = list(await db.collection("users").get()).map((u) => ({ ...u, uid: String(u.uid || u.id) })) as (Doc & { uid: string })[];
  const records = await read(db, users, dayStartMs(days[0] || today), days.length > 0);

  let counts = 0;
  const leadersOf = (adminUid: string) => users.filter((u) => u.isActive !== false && u.role === "tech_team_leader" && u.createdBy === adminUid);
  for (const day of days) {
    const { fresh, unowned } = await countOneDay(db, day, records, now);
    counts += fresh.length;
    const levels = await bringInLine(db, today, now);
    await Promise.all(fresh.map((s) => tell(db, { key: `late_${s.id}`, uid: s.uid, type: "late_work", link: "/late-work", ...countNews(s, levels.get(s.id)) })));

    // One line a day for the people who decide, never one per count.
    for (const boss of users.filter((u) => u.isActive !== false && u.role === "tech_admin")) {
      const team = fresh.filter((s) => s.teamAdminUid === boss.uid);
      const left = unowned.length ? ` ${unowned.length} late order${unowned.length === 1 ? " was" : "s were"} never given to anyone: ${unowned.slice(0, 3).map((w) => w.title).join(", ")}.` : "";
      if (!team.length && !left) continue;
      const names = [...new Set(team.map((s) => s.name))];
      const message = `${team.length ? `${names.slice(0, 5).join(", ")}${names.length > 5 ? ` and ${names.length - 5} more` : ""} had late work.` : ""}${left}`.trim();
      const title = `Late work on ${dayText(day)}: ${team.length || unowned.length}`;
      for (const u of [boss, ...(team.length ? leadersOf(boss.uid) : [])]) {
        await tell(db, { key: `late_day_${day}_${u.uid}`, uid: u.uid, type: "late_work", title, message, link: "/late-work?view=team" });
      }
    }
    await settings.set({ doneDay: day }, { merge: true });
  }
  if (!days.length) await bringInLine(db, today, now);

  let soon = 0;
  if (hour >= 7 && hour < 22) {
    // The evening run is the last before the night, so it looks as far as the next morning.
    const notices = dueSoon(now, records, hour >= 18 ? 16 : 9);
    const sent = await Promise.all(notices.map((n) => tell(db, {
      key: `late_soon_${n.jobId}_${n.dueMs}`, uid: n.uid, type: "late_work", title: n.title, message: n.message, link: "/tech/my-work",
    })));
    soon = sent.filter(Boolean).length;

    const held = list(await db.collection("orders").where("clientHold.since", ">", 0).get()).filter((o) => ["unassigned", "assigned"].includes(String(o.status)));
    if (held.length) {
      const names = held.slice(0, 3).map((o) => String(o.businessName || "Client work")).join(", ");
      for (const u of users.filter((x) => x.isActive !== false && x.role === "tech_team_leader" && !x.smmLeader)) {
        await tell(db, {
          key: `late_waiting_${today}_${u.uid}`, uid: u.uid, type: "client_hold", link: "/late-work?view=client",
          title: `${held.length} client${held.length === 1 ? " is" : "s are"} holding work`, message: `${names}${held.length > 3 ? ` and ${held.length - 3} more` : ""}. Remind them with the ready message.`,
        });
      }
    }
  }
  return { days, counts, soon };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  // As `api/money`: with no CRON_SECRET anyone may start it, and a run anybody starts can only do what the clock does.
  const secret = process.env.CRON_SECRET;
  const denied = secret ? cronAuthProblem(req.headers, secret) : null;
  if (denied) return res.status(denied.status).json({ error: denied.error });
  try {
    const done = await runLateWork(database(), Date.now());
    return res.status(200).json({ ok: true, days: done.days.length, counts: done.counts });
  } catch (e) {
    console.error("[late-work] run failed:", e);
    return res.status(500).json({ error: "The check failed" });
  }
}
