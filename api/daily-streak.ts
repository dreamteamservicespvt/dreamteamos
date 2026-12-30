/**
 * The daily streak of the tech team (owner, 2026-12-30; rules in `src/utils/dailyStreak`, module `orders-work.md` §9.29).
 *
 *   GET  (Vercel's clock, six a day): the first run after midnight settles the days that ended (streaks, certificates);
 *        the daytime runs send each person the reminder their own progress asks for, or none.
 *   POST {action, uid?, …} by a signed-in tech person:
 *        `update` reads their progress note with AI and stores how far each work is; `close` counts today once the
 *        report is in; `open` settles the days if no run has done it yet; `report` is the month
 *        report of the tech admin, the sales admin and the CEO, who are also told when a month is finished.
 *
 * Only this file writes `discipline_streaks` and `discipline_certificates`. Every write has an id of its own, so a
 * second run changes nothing. Runtime relative imports end in `.js` (CLAUDE.md §28).
 */
import type { VercelRequest, VercelResponse } from "@vercel/node";
import admin from "firebase-admin";
import { alreadyThere, tellOnce } from "./_tell.js";
import { geminiPort } from "../src/devos/engine/geminiPort.js";
import { cronAuthProblem } from "../src/utils/cronAuth.js";
import { mayHaveDailyOps, type OpsPerson } from "../src/utils/dailyOpsAccess.js";
import { serverGeminiKeys } from "../src/utils/serverGeminiKeys.js";
import {
  addDay, CERTIFICATES, certificateId, certificateNumber, currentStreak, dayOf, dayPercent, doneCount, isSunday, judgeDay, minuteOf, mondayOf,
  progressPrompt, readProgress, reminderFor, reminderPrompt, reminderWords, STREAKS, trimBook, weekEarned,
  type Certificate, type DayProgress, type DayVerdict, type JobFact, type Reminder, type ReminderFacts, type StreakItem, type StreakRow,
} from "../src/utils/dailyStreak.js";

export const config = { maxDuration: 60 };

const LINK = "/daily-ops";
/** Days a leave approved late, or a missed run, is still put right. */
const LOOK_BACK = 7;
/** AI readings one person may ask for in a day. */
const CHECKS_A_DAY = 20;
/** Marks that say the person was not (fully) at work: the day neither adds nor breaks. */
const OFF = new Set(["leave", "half_leave", "holiday", "comp_off"]);

type Db = admin.firestore.Firestore;
type Row = Record<string, unknown> & { id: string };
/** One AI question. Tests give their own. */
export type Ask = (purpose: string, system: string, user: string) => Promise<unknown>;

const rows = (s: { docs: { id: string; data(): unknown }[] }): Row[] => s.docs.map((d) => ({ ...(d.data() as object), id: d.id }));
const ms = (t: unknown): number | null => (t && typeof (t as { toMillis?: unknown }).toMillis === "function" ? (t as { toMillis(): number }).toMillis() : null);

class Refused extends Error { constructor(public status: number, message: string) { super(message); } }

function database(): Db {
  if (!admin.apps.length) {
    admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY || "{}")) });
  }
  return admin.firestore();
}

const askGemini = (db: Db): Ask => async (purpose, system, user) => {
  const port = geminiPort({ keys: await serverGeminiKeys(db as never, process.env), maxCalls: 10, timeoutMs: 15_000 });
  return (await port.json(purpose, system, user)).value;
};

const teamOf = (u: Row) => String(u.createdBy || "");
const holidaysOf = async (db: Db) => new Set((await db.collection("holidays").get()).docs.map((d) => d.id));

/** Everyone with Daily Operations, one row per person: a Team Lead linked to a personal account is that account. */
async function people(db: Db): Promise<Row[]> {
  const [users, profiles] = await Promise.all([
    db.collection("users").where("role", "in", ["tech_member", "tech_team_leader"]).get(),
    db.collection("employee_profiles").where("workArrangement", "==", "remote").get(),
  ]);
  const remote = new Set(profiles.docs.map((d) => d.id));
  const here = rows(users).filter((u) => u.isActive !== false && mayHaveDailyOps(u as OpsPerson, remote.has(u.id) ? "remote" : null));
  const ids = new Set(here.map((u) => u.id));
  return here.filter((u) => !(u.personalUid && ids.has(String(u.personalUid))));
}

const recordOf = (d: Row | undefined, date: string) => ({
  date, items: (d?.items as StreakItem[]) || [], plannedMs: ms(d?.plannedAt) ?? ms(d?.planSubmittedAt), reportedMs: ms(d?.reportSubmittedAt),
});

/** Bring one person's streak up to date from the days given, and make the certificates that are now earned. */
async function settle(
  db: Db, u: Row, before: Partial<StreakRow> | undefined, days: { date: string; record?: Row; mark?: string }[], holidays: Set<string>, now: number,
): Promise<{ row: StreakRow; made: Certificate[] }> {
  const today = dayOf(now);
  const kept = { ...(before?.days || {}) };
  const off = new Set(before?.off || []);
  for (const d of days) {
    const r = recordOf(d.record, d.date);
    if (judgeDay(r) === "kept") kept[d.date] = doneCount(r.items).total;
    if (OFF.has(d.mark || "")) off.add(d.date); else off.delete(d.date);
  }
  const book = trimBook({ days: kept, off: [...off] }, today);
  const current = currentStreak(book, today, holidays);
  const base = { uid: u.id, name: String(u.name || "Team member"), teamAdminUid: teamOf(u) };

  const made: Certificate[] = [];
  for (const monday of [mondayOf(addDay(today, -7)), mondayOf(today)]) {
    const week = weekEarned(book, monday, today, holidays);
    if (!week) continue;
    const c: Certificate = { ...base, ...week, streak: Math.max(current, week.days), number: certificateNumber(u.id, monday), createdMs: now };
    try {
      await db.collection(CERTIFICATES).doc(certificateId(u.id, monday)).create(c);
      made.push(c);
    } catch (e) {
      if (!alreadyThere(e)) throw e;
    }
  }
  const row: StreakRow = {
    ...base, avatar: typeof u.avatar === "string" ? u.avatar : null, role: String(u.role), active: true,
    current, best: Math.max(before?.best || 0, current), total: Math.max(before?.total || 0, Object.keys(book.days).length),
    certificates: made.length || before?.certificates === undefined
      ? (await db.collection(CERTIFICATES).where("uid", "==", u.id).get()).docs.length : before.certificates,
    lastDay: Object.keys(book.days).sort().pop() || null, days: book.days, off: book.off,
  };
  if (JSON.stringify({ ...before, id: undefined }) !== JSON.stringify({ ...row, id: undefined })) await db.collection(STREAKS).doc(u.id).set(row);
  await Promise.all(made.map((c) => tellOnce(db, "daily-streak", {
    key: `streak_cert_${certificateId(c.uid, c.from)}`, uid: u.id, type: "daily_streak", link: `${LINK}?tab=board`,
    title: "Your certificate is ready", message: `Congratulations on a full week: ${c.days} working days and ${c.tasks} tasks completed. Open it to download.`,
  })));
  return { row, made };
}

/** In the first days of a month: last month's report is ready. Once each, whichever day the run comes. */
async function tellReport(db: Db, today: string): Promise<void> {
  if (Number(today.slice(8)) > 3) return;
  const month = addDay(`${today.slice(0, 7)}-01`, -1).slice(0, 7);
  const name = new Date(`${month}-01T00:00:00Z`).toLocaleString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
  const admins = rows(await db.collection("users").where("role", "in", REPORT_ROLES).get()).filter((u) => u.isActive !== false);
  await Promise.all(admins.map((u) => tellOnce(db, "daily-streak", {
    key: `tech_report_${month}_${u.id}`, uid: u.id, type: "daily_streak", link: `/daily-reports?month=${month}`,
    title: `${name} report is ready`, message: "Each tech member's works, day by day, with holidays marked. Open it and download the PDF.",
  })));
}

/** The days that ended, for everybody, once a day. */
export async function settleAll(db: Db, now: number): Promise<{ people: number; certificates: number } | null> {
  const today = dayOf(now);
  const settings = db.collection("app_settings").doc("daily_streak");
  if (((await settings.get()).data() as { doneDay?: string } | undefined)?.doneDay === today) return null;
  const since = addDay(today, -LOOK_BACK);
  const [team, holidays, ops, marks, old] = await Promise.all([
    people(db), holidaysOf(db),
    db.collection("daily_ops").where("date", ">=", since).get(), db.collection("attendance").where("date", ">=", since).get(), db.collection(STREAKS).get(),
  ]);
  const opsBy = new Map(rows(ops).map((d) => [d.id, d]));
  const markBy = new Map(rows(marks).map((m) => [`${m.memberId}_${m.date}`, String(m.status)]));
  const oldBy = new Map(rows(old).map((r) => [r.id, r]));
  const dates = Array.from({ length: LOOK_BACK + 1 }, (_, i) => addDay(since, i));
  let certificates = 0;
  for (const u of team) {
    const { id: _id, ...before } = (oldBy.get(u.id) || { id: "" }) as Row;
    const days = dates.map((date) => ({ date, record: opsBy.get(`${u.id}_${date}`), mark: markBy.get(`${u.id}_${date}`) }));
    certificates += (await settle(db, u, before as Partial<StreakRow>, days, holidays, now)).made.length;
  }
  const ids = new Set(team.map((u) => u.id));
  for (const r of oldBy.values()) if (!ids.has(r.id) && r.active !== false) await db.collection(STREAKS).doc(r.id).set({ active: false }, { merge: true });
  await tellReport(db, today);
  await settings.set({ doneDay: today }, { merge: true });
  return { people: team.length, certificates };
}

/** Today's reminders: who gets one is decided by the rules, the words by the AI when it answers. */
export async function remind(db: Db, now: number, ask: Ask): Promise<number> {
  const today = dayOf(now);
  const minute = minuteOf(now);
  if (minute < 600 || minute >= 1320 || isSunday(today)) return 0;
  const slot = `${today}_${Math.floor(minute / 60)}`;
  const settings = db.collection("app_settings").doc("daily_streak");
  if (((await settings.get()).data() as { lastSlot?: string } | undefined)?.lastSlot === slot) return 0;
  await settings.set({ lastSlot: slot }, { merge: true });

  const [team, holidays, ops, marks, streaks, checkins] = await Promise.all([
    people(db), holidaysOf(db),
    db.collection("daily_ops").where("date", "==", today).get(), db.collection("attendance").where("date", "==", today).get(),
    db.collection(STREAKS).get(), db.collection("daily_checkins").where("date", "==", today).get(),
  ]);
  if (holidays.has(today)) return 0;
  const opsBy = new Map(rows(ops).map((d) => [d.id, d]));
  const markBy = new Map(rows(marks).map((m) => [String(m.memberId), String(m.status)]));
  const streakBy = new Map(rows(streaks).map((r) => [r.id, r as unknown as StreakRow]));
  const came = new Set(rows(checkins).map((c) => String(c.memberId)));

  const send: { u: Row; f: ReminderFacts; r: Reminder }[] = [];
  for (const u of team) {
    if (OFF.has(markBy.get(u.id) || "")) continue;
    const d = opsBy.get(`${u.id}_${today}`);
    const items = ((d?.items as StreakItem[]) || []).filter((i) => i.text?.trim());
    // A member who has not checked in is not at work (yet); the check-in screen asks them itself.
    if (!items.length && u.role === "tech_member" && !came.has(u.id)) continue;
    const s = streakBy.get(u.id);
    const f: ReminderFacts = {
      name: String(u.name || ""), minute, planned: items.length > 0, percent: dayPercent(items, d?.progress as DayProgress), ...doneCount(items),
      reported: !!d?.reportSubmittedAt, streak: s ? currentStreak(s, today, holidays) : 0, open: items.filter((i) => i.status !== "done").map((i) => String(i.text)),
    };
    const r = reminderFor(f);
    if (r) send.push({ u, f, r });
  }
  if (!send.length) return 0;
  const p = reminderPrompt(send.map(({ f, r }) => ({ ...f, kind: r.kind })));
  const words = await ask("streak_reminders", p.system, p.user).catch(() => null);
  const sent = await Promise.all(send.map(({ u, r }, i) => {
    const w = reminderWords(words, i + 1, r);
    return tellOnce(db, "daily-streak", { key: `streak_${slot}_${u.id}`, uid: u.id, type: "daily_streak", title: w.title, message: w.message, link: LINK });
  }));
  return sent.filter(Boolean).length;
}

/** The person this login may act for: themself, or the personal account a Team Lead is linked to. */
async function target(db: Db, actorUid: string, wanted: unknown): Promise<Row> {
  const get = async (uid: string) => { const s = await db.collection("users").doc(uid).get(); return s.exists ? ({ ...(s.data() as object), id: uid } as Row) : null; };
  const me = await get(actorUid);
  if (!me || me.isActive === false) throw new Refused(403, "Your account was not found.");
  const uid = typeof wanted === "string" && wanted ? wanted : actorUid;
  const u = uid === actorUid ? me : me.role === "tech_team_leader" && me.personalUid === uid ? await get(uid) : null;
  if (!u || u.isActive === false) throw new Refused(403, "This day belongs to somebody else.");
  const profile = (await db.collection("employee_profiles").doc(uid).get()).data() as { workArrangement?: string } | undefined;
  if (u.role === "tech_admin" || !mayHaveDailyOps(u as OpsPerson, profile?.workArrangement)) throw new Refused(403, "Streaks are for the tech team.");
  return u;
}

/** Read a progress note with AI. Works it calls finished are marked completed, as if the member had ticked them. */
export async function update(db: Db, u: Row, text: unknown, now: number, ask: Ask): Promise<DayProgress> {
  const note = typeof text === "string" ? text.trim().slice(0, 1000) : "";
  if (note.length < 3) throw new Refused(400, "Write a few words on what moved.");
  const today = dayOf(now);
  const ref = db.collection("daily_ops").doc(`${u.id}_${today}`);
  const d = (await ref.get()).data() as { items?: StreakItem[]; progress?: DayProgress; aiChecks?: number } | undefined;
  const items = (d?.items || []).filter((i) => i.text?.trim());
  if (!items.length) throw new Refused(409, "Write today's plan first.");
  if ((d?.aiChecks || 0) >= CHECKS_A_DAY) throw new Refused(429, "That is enough updates for today. Tick the works by hand.");
  if (d?.progress && now - d.progress.at < 10_000) throw new Refused(429, "One moment, your last update was just read.");

  const jobs: JobFact[] = rows(await db.collection("work_assignments").where("assignedTo", "==", u.id).get()).flatMap((j): JobFact[] => {
    const title = [j.businessName, j.uniqueId].filter(Boolean).join(" ") || "Client work";
    if (["assigned", "in_progress", "editing"].includes(String(j.status))) return [{ title, state: "open" }];
    const done = ms(j.completedAt);
    return done !== null && dayOf(done) === today ? [{ title, state: "completed today" }] : [];
  }).slice(0, 40);
  const m = minuteOf(now);
  const p = progressPrompt(items, note, jobs, `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`, d?.progress);
  const read = readProgress(await ask("streak_progress", p.system, p.user).catch(() => null), items, d?.progress, now);
  if (!read) throw new Refused(503, "The AI did not answer. Tick the works by hand, or try again in a minute.");

  await db.runTransaction(async (t) => {
    const fresh = (await t.get(ref)).data() as { items?: StreakItem[]; aiChecks?: number } | undefined;
    t.set(ref, {
      // Read again: a work ticked or added while the AI was reading stays as it is.
      items: (fresh?.items || []).map((i) => (read.items[i.id || ""]?.percent === 100 && !i.status ? { ...i, status: "done" } : i)),
      progress: read, aiChecks: (fresh?.aiChecks || 0) + 1, lastUpdate: { text: note, at: now },
    }, { merge: true });
  });
  return read;
}

/** Count today for one person, right after the report. */
export async function close(db: Db, u: Row, now: number): Promise<{ verdict: DayVerdict; current: number; best: number; certificate: string | null }> {
  const today = dayOf(now);
  const [day, mark, old, holidays] = await Promise.all([
    db.collection("daily_ops").doc(`${u.id}_${today}`).get(), db.collection("attendance").doc(`${u.id}_${today}`).get(),
    db.collection(STREAKS).doc(u.id).get(), holidaysOf(db),
  ]);
  const record = day.exists ? ({ ...(day.data() as object), id: day.id } as Row) : undefined;
  const { row, made } = await settle(db, u, old.data() as StreakRow | undefined, [{ date: today, record, mark: String((mark.data() as { status?: string } | undefined)?.status || "") }], holidays, now);
  return { verdict: judgeDay(recordOf(record, today)), current: row.current, best: row.best, certificate: made[0] ? certificateId(u.id, made[0].from) : null };
}

const ALLOWED = [/^https:\/\/dreamteamos\.vercel\.app$/, /^https:\/\/dreamteamos-[a-z0-9-]+\.vercel\.app$/, /^https:\/\/localhost$/, /^http:\/\/localhost(:\d+)?$/];

/** Who gets the monthly report (owner, 2026-12-30). A team leader does not. */
const REPORT_ROLES = ["main_admin", "sales_admin", "tech_admin"];

/** Everybody with a streak record (the tech admin: their own team), and one person's days of one month. */
export async function report(db: Db, uid: string, month: unknown, person: unknown) {
  const role = ((await db.collection("users").doc(uid).get()).data() as { role?: string } | undefined)?.role;
  if (!REPORT_ROLES.includes(role || "")) throw new Refused(403, "This report is for the admins and the CEO.");
  if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Refused(400, "Choose a month.");
  const all = rows(await db.collection(STREAKS).get()) as unknown as StreakRow[];
  const team = all.filter((r) => r.active !== false && (role !== "tech_admin" || r.teamAdminUid === uid)).sort((a, b) => a.name.localeCompare(b.name));
  const who = team.find((r) => r.uid === person) ?? team[0] ?? null;
  // By person only (no composite index): one person's days are a few hundred small documents at most.
  const days = who ? rows(await db.collection("daily_ops").where("uid", "==", who.uid).get()) : [];
  return {
    people: team.map((r) => ({ uid: r.uid, name: r.name })),
    row: who,
    // The earliest day tells a missed day from one before the person began.
    days: days.filter((d) => String(d.date).startsWith(month) || d.date === days.map((x) => String(x.date)).sort()[0])
      .map((d) => ({ id: d.id, date: String(d.date), items: d.items, removed: d.removed ?? [], reportSubmittedAt: ms(d.reportSubmittedAt) })),
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader("Cache-Control", "no-store");
  const origin = String(req.headers.origin ?? "");
  if (ALLOWED.some((re) => re.test(origin))) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  }
  if (req.method === "OPTIONS") return res.status(204).end();
  try {
    const now = Date.now();
    if (req.method === "GET") {
      // As `api/money`: with no CRON_SECRET anyone may start it, and a run anybody starts can only do what the clock does.
      const secret = process.env.CRON_SECRET;
      const denied = secret ? cronAuthProblem(req.headers, secret) : null;
      if (denied) return res.status(denied.status).json({ error: denied.error });
      const db = database();
      const settled = await settleAll(db, now);
      return res.status(200).json({ ok: true, settled: !!settled, reminders: await remind(db, now, askGemini(db)) });
    }
    if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
    const db = database();
    const token = /^Bearer\s+(.+)$/i.exec(String(req.headers.authorization ?? ""))?.[1];
    const uid = token ? await admin.auth().verifyIdToken(token).then((t) => t.uid, () => "") : "";
    if (!uid) throw new Refused(401, "Please sign in again.");
    const body = (typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body ?? {}) as Record<string, unknown>;
    if (body.action === "open") {
      const role = ((await db.collection("users").doc(uid).get()).data() as { role?: string } | undefined)?.role;
      if (!["tech_admin", "tech_member", "tech_team_leader"].includes(role || "")) throw new Refused(403, "Streaks are for the tech team.");
      await settleAll(db, now);
      return res.status(200).json({ ok: true, result: null });
    }
    if (body.action === "report") return res.status(200).json({ ok: true, result: await report(db, uid, body.month, body.person) });
    const u = await target(db, uid, body.uid);
    if (body.action === "update") return res.status(200).json({ ok: true, result: await update(db, u, body.text, now, askGemini(db)) });
    if (body.action === "close") return res.status(200).json({ ok: true, result: await close(db, u, now) });
    throw new Refused(400, "Unknown action");
  } catch (e) {
    if (e instanceof Refused) return res.status(e.status).json({ ok: false, error: e.message });
    console.error("[daily-streak] failed:", e);
    return res.status(500).json({ ok: false, error: "Something went wrong. Please try again." });
  }
}
