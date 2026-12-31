/**
 * The daily streak of the tech team (owner, 2026-12-30; rules in `src/utils/dailyStreak`, module `orders-work.md` §9.29).
 *
 *   GET  (Vercel's clock, six a day): the first run after midnight settles the days that ended (streaks, certificates);
 *        the daytime runs send each person the reminder their own progress asks for, or none.
 *   POST {action, uid?, …} by a signed-in tech person:
 *        `update` reads their progress note with AI and stores how far each work is; `close` counts today once the
 *        report is in; `mark` is the Tech Lead's word on a reason (the Tech Admin's for a Tech Lead); `open` settles the days if no run has done it yet; `report` is the month
 *        report of the tech leads, the tech admin, the sales admin and the CEO, who are also told when a month is finished.
 *
 * Only this file writes `discipline_streaks`, `discipline_reasons` and `discipline_certificates`. Every write has an id of its own, so a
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
  addDay, CERTIFICATES, certificateId, certificateNumber, currentStreak, dayOf, dayPercent, doneCount, isSunday, judgeDay, longestStreak, minuteOf, mondayOf,
  progressPrompt, readProgress, REASONS, reasonState, reasonTasks, reminderFor, reminderPrompt, reminderWords, isSunday as sunday, MONTHS_FROM, onLeave, slotOf, STREAKS, trimBook, verifierOf, weekEarned,
  type Certificate, type DayProgress, type DayVerdict, type JobFact, type LeaveAsked, type ReasonDay, type Reminder, type ReminderFacts, type StreakItem, type StreakRow,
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

/** The attendance mark of a day, or "leave" when leave was asked for it. */
const markOf = (mark: string | undefined, asked: LeaveAsked[], uid: string, day: string) => (!OFF.has(mark || "") && onLeave(asked, uid, day) ? "leave" : mark);

const recordOf = (d: Row | undefined, date: string) => ({
  date, items: (d?.items as StreakItem[]) || [], plannedMs: ms(d?.plannedAt) ?? ms(d?.planSubmittedAt), reportedMs: ms(d?.reportSubmittedAt),
});

const leadsOf = async (db: Db): Promise<Row[]> => rows(await db.collection("users").where("role", "==", "tech_team_leader").get()).filter((l) => l.isActive !== false);

/** Who marks this person's reasons: the team's Tech Leads, their own too (owner); the Tech Admin only in a team without one. */
function markers(u: Row, leads: Row[]): { forAdmin: boolean; uids: string[] } {
  const own = leads.filter((l) => teamOf(l) === teamOf(u)).map((l) => l.id);
  return { forAdmin: !own.length, uids: own.length ? own : [teamOf(u)].filter(Boolean) };
}

/** Put the reasons of one day's report before the person who marks them. Sent again unchanged, nothing happens. */
async function sendReasons(db: Db, u: Row, date: string, record: Row | undefined, old: ReasonDay | undefined, leads: Row[], now: number): Promise<ReasonDay | undefined> {
  const r = recordOf(record, date);
  const ref = db.collection(REASONS).doc(`${u.id}_${date}`);
  if (old && judgeDay(r) === "kept") { await ref.delete(); return undefined; } // finished after all
  const tasks = reasonTasks(r, old?.tasks);
  const { forAdmin, uids } = markers(u, leads);
  if (!tasks || (old && old.forAdmin === forAdmin && JSON.stringify(old.tasks) === JSON.stringify(tasks))) return old;
  const day: ReasonDay = {
    uid: u.id, name: String(u.name || "Team member"), avatar: typeof u.avatar === "string" ? u.avatar : null, teamAdminUid: teamOf(u), date, month: date.slice(0, 7),
    ...doneCount(r.items), tasks, state: reasonState(tasks), forAdmin, sentMs: now, markedBy: old?.markedBy ?? null, markedMs: old?.markedMs ?? null,
  };
  await ref.set(day as never);
  if (day.state === "waiting") {
    const open = tasks.filter((t) => !t.mark);
    await Promise.all(uids.map((uid) => tellOnce(db, "daily-streak", {
      key: `reason_${u.id}_${date}_${now}_${uid}`, uid, type: "daily_streak", link: `${LINK}?tab=reasons`,
      title: `${day.name} sent ${open.length === 1 ? "a reason" : `${open.length} reasons`}`, message: `${open[0].text}: ${open[0].reason}`.slice(0, 180),
    })));
  }
  return day;
}

/** Bring one person's streak up to date from the days given, and make the certificates that are now earned. */
async function settle(
  db: Db, u: Row, before: Partial<StreakRow> | undefined, days: { date: string; record?: Row; mark?: string; reason?: ReasonDay }[], holidays: Set<string>, now: number,
): Promise<{ row: StreakRow; made: Certificate[] }> {
  const today = dayOf(now);
  const kept = { ...(before?.days || {}) };
  const left = { ...(before?.left || {}) };
  const plan: Record<string, number> = { ...(before?.plan || {}) };
  const held = new Set(before?.held || []);
  const off = new Set(before?.off || []);
  let takenBack = false;
  for (const d of days) {
    const r = recordOf(d.record, d.date);
    const verdict = judgeDay(r, d.reason?.state);
    if (verdict === "verifying") held.add(d.date); else held.delete(d.date);
    if (verdict === "kept") {
      const { done, total } = doneCount(r.items);
      kept[d.date] = done;
      if (r.plannedMs !== null) plan[d.date] = minuteOf(r.plannedMs);
      if (done < total) left[d.date] = total - done; else delete left[d.date];
    } else if (d.reason && d.date in kept) {
      // Counted for a genuine reason, and the Tech Lead changed the mark.
      delete kept[d.date]; delete left[d.date];
      takenBack = true;
    }
    if (OFF.has(d.mark || "")) off.add(d.date); else off.delete(d.date);
  }
  const book = trimBook({ days: kept, off: [...off], left, held: [...held] }, today);
  const current = currentStreak(book, today, holidays);
  const base = { uid: u.id, name: String(u.name || "Team member"), teamAdminUid: teamOf(u) };

  const made: Certificate[] = [];
  // This week, the last one, and the week of a reason marked later than that.
  for (const monday of new Set([mondayOf(addDay(today, -7)), mondayOf(today), ...days.map((d) => mondayOf(d.date))])) {
    const week = weekEarned(book, monday, today, holidays);
    if (!week) {
      if (takenBack) await db.collection(CERTIFICATES).doc(certificateId(u.id, monday)).delete();
      continue;
    }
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
    current, best: takenBack ? longestStreak(book, today, holidays) : Math.max(before?.best || 0, current),
    total: takenBack ? Object.keys(book.days).length : Math.max(before?.total || 0, Object.keys(book.days).length),
    certificates: made.length || takenBack || before?.certificates === undefined
      ? (await db.collection(CERTIFICATES).where("uid", "==", u.id).get()).docs.length : before.certificates,
    lastDay: Object.keys(book.days).sort().pop() || null, days: book.days, off: book.off, left: book.left, held: book.held,
    plan: Object.fromEntries(Object.entries(plan).filter(([d]) => d in book.days)),
  };
  if (JSON.stringify({ ...before, id: undefined }) !== JSON.stringify({ ...row, id: undefined })) await db.collection(STREAKS).doc(u.id).set(row);
  await Promise.all(made.map((c) => congratulate(db, c, `Congratulations ${c.name}!`,
    `${c.name} completed all ${c.days} working days of the week, with ${c.planned ? `${c.tasks} of ${c.planned}` : c.tasks} tasks done, and receives the weekly certificate.`)));
  return { row, made };
}

/** A certificate is news for the whole company, whatever the role (owner). */
async function congratulate(db: Db, c: Certificate, title: string, message: string): Promise<void> {
  const all = rows(await db.collection("users").get()).filter((p) => p.isActive !== false && !p.externalCreator);
  // The certificate itself in the bell and on the phone (owner). Without it the words still go.
  const image = await import("./_certificateImage.js").then((m) => m.imageUrl(docIdOf(c), c)).catch((e) => { console.warn("[daily-streak] no certificate image:", e); return undefined; });
  await Promise.all(all.map((p) => tellOnce(db, "daily-streak", {
    key: `streak_award_${c.kind || "week"}_${certificateId(c.uid, c.from)}_${p.id}`, uid: p.id, type: "daily_streak",
    link: ["tech_admin", "tech_member", "tech_team_leader"].includes(String(p.role)) ? `${LINK}?tab=board` : "/", title, message, image,
  })));
}

/** Where a certificate is kept: the week's under its Monday, the month's under `month_yyyy-MM`. */
const docIdOf = (c: Pick<Certificate, "uid" | "from" | "kind">): string => (c.kind === "month" ? `${c.uid}_month_${c.from.slice(0, 7)}` : certificateId(c.uid, c.from));

/** `GET ?image=<id>&sig=…`: the certificate's picture for a notification. Signed, so no sign-in is needed. */
async function servePicture(req: VercelRequest, res: VercelResponse): Promise<unknown> {
  const id = String(req.query.image || "");
  const pic = await import("./_certificateImage.js");
  if (!/^[A-Za-z0-9_-]{1,200}$/.test(id) || !pic.sigOk(id, req.query.sig)) return res.status(403).json({ error: "Not allowed" });
  const db = database();
  const snap = await db.collection(CERTIFICATES).doc(id).get();
  if (!snap.exists) return res.status(404).json({ error: "Not found" });
  const cert = snap.data() as Certificate;
  const user = await db.collection("users").doc(cert.uid).get();
  const avatar = user.data()?.avatar;
  const jpeg = await pic.certificateJpeg(cert, typeof avatar === "string" ? avatar : null);
  res.setHeader("Content-Type", "image/jpeg");
  // The link changes (`v`) when the certificate does, so a copy may be kept.
  res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=2592000");
  return res.status(200).send(jpeg);
}

/**
 * Last month's first place: most counted working days from the 1st to the last day; equal scores share it. Read from the
 * month's own records, not from the look-back. Waits up to the 3rd for reasons still being verified.
 */
async function awardMonth(db: Db, team: Row[], today: string, done: string | undefined, now: number): Promise<string | null> {
  const last = addDay(`${today.slice(0, 7)}-01`, -1);
  const month = last.slice(0, 7);
  if (month < MONTHS_FROM || done === month) return null;
  const [ops, sent] = await Promise.all([
    db.collection("daily_ops").where("date", ">=", `${month}-01`).where("date", "<=", last).get(), db.collection(REASONS).where("month", "==", month).get(),
  ]);
  const reasonBy = new Map(rows(sent).map((r) => [r.id, (r as unknown as ReasonDay).state]));
  let waiting = false;
  const scores = team.map((u) => {
    const s = { u, days: 0, tasks: 0, left: 0 };
    for (const d of rows(ops)) {
      const date = String(d.date);
      if (d.uid !== u.id || sunday(date)) continue;
      const r = recordOf(d, date);
      const verdict = judgeDay(r, reasonBy.get(`${u.id}_${date}`));
      if (verdict === "verifying") waiting = true;
      if (verdict !== "kept") continue;
      const n = doneCount(r.items);
      s.days++; s.tasks += n.done; s.left += n.total - n.done;
    }
    return s;
  });
  if (waiting && Number(today.slice(8)) < 3) return null;
  const best = Math.max(0, ...scores.map((s) => s.days));
  const name = new Date(`${month}-01T00:00:00Z`).toLocaleString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
  for (const { u, days, tasks, left } of best ? scores.filter((s) => s.days === best) : []) {
    const from = `${month}-01`;
    const c: Certificate = {
      kind: "month", uid: u.id, name: String(u.name || "Team member"), teamAdminUid: teamOf(u), from, to: last, days, tasks, ...(left ? { planned: tasks + left } : {}),
      streak: days, number: certificateNumber(u.id, from).replace("-DC-", "-MC-"), createdMs: now,
    };
    await db.collection(CERTIFICATES).doc(`${u.id}_month_${month}`).set(c as never);
    const n = (await db.collection(CERTIFICATES).where("uid", "==", u.id).get()).docs.length;
    await db.collection(STREAKS).doc(u.id).set({ certificates: n }, { merge: true });
    await congratulate(db, c, `Congratulations ${c.name}!`, `1st place on the ${name} streak board: ${days} working days completed, ${tasks} tasks done. ${c.name} receives the monthly certificate.`);
  }
  return month;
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
  const before = ((await settings.get()).data() || {}) as { doneDay?: string; monthDone?: string };
  if (before.doneDay === today) return null;
  const since = addDay(today, -LOOK_BACK);
  const [team, holidays, ops, marks, old, sent, leads, asked] = await Promise.all([
    people(db), holidaysOf(db),
    db.collection("daily_ops").where("date", ">=", since).get(), db.collection("attendance").where("date", ">=", since).get(), db.collection(STREAKS).get(),
    db.collection(REASONS).where("date", ">=", since).get(), leadsOf(db), db.collection("leave_requests").where("toDate", ">=", since).get(),
  ]);
  const leaves = rows(asked) as LeaveAsked[];
  const reasonBy = new Map(rows(sent).map(({ id, ...r }) => [id, r as unknown as ReasonDay]));
  const opsBy = new Map(rows(ops).map((d) => [d.id, d]));
  const markBy = new Map(rows(marks).map((m) => [`${m.memberId}_${m.date}`, String(m.status)]));
  const oldBy = new Map(rows(old).map((r) => [r.id, r]));
  const dates = Array.from({ length: LOOK_BACK + 1 }, (_, i) => addDay(since, i));
  let certificates = 0;
  for (const u of team) {
    const { id: _id, ...row } = (oldBy.get(u.id) || { id: "" }) as Row;
    const days = await Promise.all(dates.map(async (date) => {
      const id = `${u.id}_${date}`;
      const record = opsBy.get(id);
      return { date, record, mark: markOf(markBy.get(id), leaves, u.id, date), reason: await sendReasons(db, u, date, record, reasonBy.get(id), leads, now) };
    }));
    certificates += (await settle(db, u, row as Partial<StreakRow>, days, holidays, now)).made.length;
  }
  const ids = new Set(team.map((u) => u.id));
  for (const r of oldBy.values()) if (!ids.has(r.id) && r.active !== false) await db.collection(STREAKS).doc(r.id).set({ active: false }, { merge: true });
  await tellReport(db, today);
  const awarded = await awardMonth(db, team, today, before.monthDone, now);
  await settings.set({ doneDay: today, ...(awarded ? { monthDone: awarded } : {}) }, { merge: true });
  return { people: team.length, certificates };
}

/** Today's reminders: who gets one is decided by the rules, the words by the AI when it answers. */
export async function remind(db: Db, now: number, ask: Ask): Promise<number> {
  const today = dayOf(now);
  const minute = minuteOf(now);
  const slot = slotOf(now);
  if (!slot || isSunday(today)) return 0;
  const settings = db.collection("app_settings").doc("daily_streak");
  if (((await settings.get()).data() as { lastSlot?: string } | undefined)?.lastSlot === slot) return 0;
  // Several apps and Vercel's clock may ask at the same moment: one of them gets it.
  const mine = await db.runTransaction(async (t) => {
    if (((await t.get(settings)).data() as { lastSlot?: string } | undefined)?.lastSlot === slot) return false;
    t.set(settings, { lastSlot: slot }, { merge: true });
    return true;
  });
  if (!mine) return 0;

  const [team, holidays, ops, marks, streaks, checkins, waiting, leads, asked] = await Promise.all([
    people(db), holidaysOf(db),
    db.collection("daily_ops").where("date", "==", today).get(), db.collection("attendance").where("date", "==", today).get(),
    db.collection(STREAKS).get(), db.collection("daily_checkins").where("date", "==", today).get(),
    db.collection(REASONS).where("state", "==", "waiting").get(), leadsOf(db), db.collection("leave_requests").where("toDate", ">=", today).get(),
  ]);
  if (holidays.has(today)) return 0;
  // Reasons still waiting from an earlier day: whoever marks them is reminded once a day.
  const queue = new Map<string, number>();
  for (const r of rows(waiting) as unknown as ReasonDay[]) {
    const u = r.date < today && team.find((t) => t.id === r.uid);
    if (u) for (const uid of markers(u, leads).uids) queue.set(uid, (queue.get(uid) || 0) + 1);
  }
  await Promise.all([...queue].map(([uid, n]) => tellOnce(db, "daily-streak", {
    key: `reasons_waiting_${today}_${uid}`, uid, type: "daily_streak", link: `${LINK}?tab=reasons`,
    title: n === 1 ? "A reason is waiting for you" : `Reasons from ${n} reports are waiting for you`, message: "Mark each one Genuine or Not genuine, so the streak can be counted.",
  })));
  const opsBy = new Map(rows(ops).map((d) => [d.id, d]));
  const markBy = new Map(rows(marks).map((m) => [String(m.memberId), String(m.status)]));
  const streakBy = new Map(rows(streaks).map((r) => [r.id, r as unknown as StreakRow]));
  const came = new Set(rows(checkins).map((c) => String(c.memberId)));

  const send: { u: Row; f: ReminderFacts; r: Reminder }[] = [];
  for (const u of team) {
    if (OFF.has(markOf(markBy.get(u.id), rows(asked) as LeaveAsked[], u.id, today) || "")) continue;
    const d = opsBy.get(`${u.id}_${today}`);
    const items = ((d?.items as StreakItem[]) || []).filter((i) => i.text?.trim());
    // A member who has not checked in is not at work (yet); the check-in screen asks them itself.
    if (!items.length && u.role === "tech_member" && !came.has(u.id)) continue;
    const s = streakBy.get(u.id);
    // Counted already, or the reason is with the Tech Lead: nothing more to ask of them today.
    if (s && (today in s.days || s.held?.includes(today))) continue;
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

/** Count one day for one person: today, right after the report; or the day whose reason was just marked. */
async function countDay(db: Db, u: Row, date: string, now: number, marked?: ReasonDay) {
  const id = `${u.id}_${date}`;
  const [day, mark, old, holidays, asked] = await Promise.all([
    db.collection("daily_ops").doc(id).get(), db.collection("attendance").doc(id).get(), db.collection(STREAKS).doc(u.id).get(), holidaysOf(db),
    db.collection("leave_requests").where("memberId", "==", u.id).get(),
  ]);
  const record = day.exists ? ({ ...(day.data() as object), id: day.id } as Row) : undefined;
  const reason = marked ?? await sendReasons(db, u, date, record, (await db.collection(REASONS).doc(id).get()).data() as ReasonDay | undefined, await leadsOf(db), now);
  const { row, made } = await settle(db, u, old.data() as StreakRow | undefined, [{ date, record, reason, mark: markOf((mark.data() as { status?: string } | undefined)?.status, rows(asked) as LeaveAsked[], u.id, date) }], holidays, now);
  return {
    verdict: judgeDay(recordOf(record, date), reason?.state), current: row.current, best: row.best, certificate: made[0] ? certificateId(u.id, made[0].from) : null,
    verifier: reason ? verifierOf(reason) : null,
  };
}
export const close = (db: Db, u: Row, now: number) => countDay(db, u, dayOf(now), now);

/** The Tech Lead's word on one reason (the Tech Admin's for a Tech Lead). It can be changed later; the streak follows. */
export async function markReason(db: Db, actorUid: string, body: Record<string, unknown>, now: number): Promise<ReasonDay> {
  const { id, task, reason, mark } = body;
  if (typeof id !== "string" || !/^[\w-]+$/.test(id) || (mark !== "genuine" && mark !== "not_genuine")) throw new Refused(400, "Choose Genuine or Not genuine.");
  const ref = db.collection(REASONS).doc(id);
  const [actor, before] = await Promise.all([db.collection("users").doc(actorUid).get(), ref.get()]);
  const me = actor.data() as Row | undefined;
  const asked = before.data() as ReasonDay | undefined;
  if (!asked) throw new Refused(404, "This reason is no longer here. The work may be completed.");
  const lead = me?.role === "tech_team_leader" && me.createdBy === asked.teamAdminUid;
  // The Tech Admin only looks on (owner), unless the team has no Tech Lead.
  const boss = asked.forAdmin && me?.role === "tech_admin" && actorUid === asked.teamAdminUid;
  if (!me || me.isActive === false || !(boss || lead)) throw new Refused(403, "Reasons are marked by the Tech Lead.");

  let day = asked;
  let changed = false;
  await db.runTransaction(async (t) => {
    const fresh = (await t.get(ref)).data() as ReasonDay | undefined;
    const it = fresh?.tasks.find((x) => x.id === task);
    // They mark what they read: a reason written again meanwhile is shown first.
    if (!fresh || !it || it.reason !== reason) throw new Refused(409, "This reason was just changed. Read it again.");
    changed = it.mark !== mark;
    const tasks = fresh.tasks.map((x) => (x.id === task ? { ...x, mark } : x)) as ReasonDay["tasks"];
    day = { ...fresh, tasks, state: reasonState(tasks), markedBy: String(me.name || "Tech Lead"), markedMs: now };
    t.set(ref, day as never);
  });
  const person = await db.collection("users").doc(day.uid).get();
  if (!person.exists) return day;
  // Counted on every call, so a mark saved while the count failed is put right by pressing again.
  const { verdict, current } = await countDay(db, { ...(person.data() as object), id: day.uid } as Row, day.date, now, day);
  if (changed && day.state !== "waiting" && day.state !== (asked.state as string)) {
    const on = new Date(`${day.date}T00:00:00Z`).toLocaleString("en-IN", { day: "numeric", month: "long", timeZone: "UTC" });
    const good = verdict === "kept";
    await tellOnce(db, "daily-streak", {
      key: `reason_marked_${id}_${now}`, uid: day.uid, type: "daily_streak", link: `${LINK}?tab=mine&date=${day.date}`,
      title: good ? "Your reason is accepted" : "Your reason is not accepted",
      message: good ? `${on} is counted. Your streak: ${current} ${current === 1 ? "day" : "days"}.` : `${on} is not counted in your streak.`,
    });
  }
  return day;
}

const ALLOWED = [/^https:\/\/dreamteamos\.vercel\.app$/, /^https:\/\/dreamteamos-[a-z0-9-]+\.vercel\.app$/, /^https:\/\/localhost$/, /^http:\/\/localhost(:\d+)?$/];

/** Who gets the monthly report (owner, 2026-12-30; the Tech Lead too since the same evening). */
const REPORT_ROLES = ["main_admin", "sales_admin", "tech_admin", "tech_team_leader"];

/** Everybody with a streak record (the tech admin and the tech lead: their own team), and one person's days of one month. */
export async function report(db: Db, uid: string, month: unknown, person: unknown) {
  const me = (await db.collection("users").doc(uid).get()).data() as { role?: string; createdBy?: string; isActive?: boolean } | undefined;
  if (!REPORT_ROLES.includes(me?.role || "") || me?.isActive === false) throw new Refused(403, "This report is for the Tech Lead, the admins and the CEO.");
  const ownTeam = me?.role === "tech_admin" ? uid : me?.role === "tech_team_leader" ? String(me.createdBy || "") : null;
  if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Refused(400, "Choose a month.");
  const all = rows(await db.collection(STREAKS).get()) as unknown as StreakRow[];
  const team = all.filter((r) => r.active !== false && (ownTeam === null || r.teamAdminUid === ownTeam)).sort((a, b) => a.name.localeCompare(b.name));
  const who = team.find((r) => r.uid === person) ?? team[0] ?? null;
  // By person only (no composite index): one person's days are a few hundred small documents at most.
  const days = who ? rows(await db.collection("daily_ops").where("uid", "==", who.uid).get()) : [];
  const marks = new Map(who ? rows(await db.collection(REASONS).where("uid", "==", who.uid).get()).flatMap((r) => (r as unknown as ReasonDay).tasks.map((t) => [`${r.date}|${t.id}`, t.mark ?? "waiting"] as const)) : []);
  return {
    people: team.map((r) => ({ uid: r.uid, name: r.name })),
    row: who,
    // The earliest day tells a missed day from one before the person began.
    days: days.filter((d) => String(d.date).startsWith(month) || d.date === days.map((x) => String(x.date)).sort()[0])
      .map((d) => ({ id: d.id, date: String(d.date), items: ((d.items as StreakItem[]) || []).map((i) => { const m = i.status !== "done" && marks.get(`${d.date}|${i.id}`); return m ? { ...i, reasonMark: m } : i; }), removed: d.removed ?? [], reportSubmittedAt: ms(d.reportSubmittedAt) })),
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
    if (req.method === "GET" && req.query.image) return await servePicture(req, res);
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
    if (body.action === "open" || body.action === "remind") {
      const role = ((await db.collection("users").doc(uid).get()).data() as { role?: string } | undefined)?.role;
      if (!["tech_admin", "tech_member", "tech_team_leader"].includes(role || "")) throw new Refused(403, "Streaks are for the tech team.");
      if (body.action === "remind") await remind(db, now, askGemini(db));
      else await settleAll(db, now);
      return res.status(200).json({ ok: true, result: null });
    }
    if (body.action === "report") return res.status(200).json({ ok: true, result: await report(db, uid, body.month, body.person) });
    if (body.action === "mark") return res.status(200).json({ ok: true, result: await markReason(db, uid, body, now) });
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
