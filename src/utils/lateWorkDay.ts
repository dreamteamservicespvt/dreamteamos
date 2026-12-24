/**
 * One day of late work: every open job, waiting order and social media month in, the counts of that day out.
 *
 * The rules are `lateWork`; this reads the records' own shapes for them. Pure, so the nightly check
 * (`api/late-work.ts`) stays a matter of reading and writing. Alias-free, relative imports end in `.js` (Vercel).
 */
import {
  countedDueMs, countsFromStart, isDueSoon, isLateOn, jobVerdictOn, lateTypeOf, memberDueMs, momentText, msOf, plusDays, smmLateOn,
  type LateJobTimes, type LatePerson, type LateSmmMonth, type LateType, type LateWorkItem,
} from "./lateWork.js";

/* eslint-disable @typescript-eslint/no-explicit-any -- raw Firestore records, read field by field */
type Raw = Record<string, any> & { id: string };

export interface DayRecords {
  users: Raw[];
  /** Open jobs, and those handed in lately. */
  jobs: Raw[];
  /** Orders behind those jobs, and every order still waiting for someone. */
  orders: Raw[];
  months: Raw[];
}

export interface DayCount { uid: string; name: string; type: LateType; teamAdminUid: string; works: LateWorkItem[] }

const OPEN = new Set(["assigned", "in_progress", "editing"]);
const DONE = new Set(["completed", "verified"]);
const LABEL: Record<string, string> = { ad: "Ad", website: "Website", social: "Social media", other: "Work" };

const active = (u: Raw | undefined): u is Raw => !!u && u.isActive !== false && !u.externalCreator;
export const isWorkLeader = (u: Raw): boolean => active(u) && u.role === "tech_team_leader" && !u.smmLeader;

/** A month's job card is judged by its month, never by itself (`smmPackage.isSmmMonthJob`). */
const isMonthJob = (j: Raw) => j.category === "social_media_management" && !!(j.smmCampaignId || j.orderId);

export function jobTimes(j: Raw, order: Raw | undefined): LateJobTimes {
  const promise = j.promise ?? order?.promise ?? null;
  return {
    dueMs: countedDueMs(promise),
    promiseHours: Number(promise?.hours) || 24,
    assignedMs: Math.max(msOf(j.assignedAt) || msOf(j.assignedAtIso), msOf(j.reassignedAt)),
    sentBackMs: msOf(j.sentBackAt),
    deliveredMs: DONE.has(j.status) ? msOf(j.completedAt) || msOf(j.verifiedAt) || 1 : null,
    holdSinceMs: Number(j.clientHold?.since || order?.clientHold?.since) || null,
  };
}

const nameOfWork = (x: Raw | undefined): string => String(x?.businessName || x?.clientName || x?.displayTitle || "Client work");
/** What was sold decides the type: a website handed out as an ordinary job card is still a website. */
const typeOfJob = (j: Raw, order: Raw | undefined): LateType =>
  lateTypeOf(order && !["custom", "social_media_management"].includes(order.category) ? order.category : j.category);

function pausedDaysOf(c: Raw): string[] {
  const out = new Set<string>();
  const add = (from?: string, until?: string) => {
    if (!from || !until) return;
    for (let d = from, n = 0; d < until && n < 400; d = plusDays(d, 1), n += 1) out.add(d);
  };
  for (const p of c.pauses || []) if (p) add(p.from, p.endedOn || p.until);
  if (c.pause) add(c.pause.from, c.pause.until);
  return [...out];
}

const person = (p: any): LatePerson | null => (p?.uid ? { uid: String(p.uid), name: String(p.name || "") } : null);

export function monthForRules(c: Raw): LateSmmMonth {
  const sum = (list: any[] | undefined, pick: (x: any) => unknown) => (list || []).reduce((n: number, x) => n + (Number(pick(x)) || 0), 0);
  const reports = (c.ads || []).flatMap((a: any) => a?.reports || []);
  return {
    id: c.id,
    business: nameOfWork(c),
    startDate: String(c.cycle?.startDate || ""),
    lastDay: c.cycle?.endDate ? plusDays(c.cycle.endDate, -1) : "",
    pausedDays: pausedDaysOf(c),
    posters: Number(c.commitments?.poster) || 0,
    videos: (Number(c.commitments?.ai_ad) || 0) + (Number(c.commitments?.real_video) || 0),
    creator: person(c.team?.creator),
    publisher: person(c.team?.publisher),
    marketer: person(c.team?.marketer),
    items: (c.items || []).map((i: any) => ({
      id: String(i.id), kind: i.kind, title: String(i.title || ""), uploadDate: i.uploadDate || null, status: String(i.status || ""),
      approvalState: String(i.approval?.state || ""), answeredMs: msOf(i.approval?.respondedAt), postedMs: msOf(i.postedAt), extra: !!i.extra,
      maker: i.makerUid ? { uid: i.makerUid, name: String(i.makerName || "") } : null,
      publisher: i.publisherUid ? { uid: i.publisherUid, name: String(i.publisherName || "") } : null,
    })),
    reportDays: reports.map((r: any) => String(r?.date || "")),
    adMoneyIn: sum(c.budgetPayments, (p) => p?.amount),
    adMoneySpent: sum(reports, (r) => r?.spend),
  };
}

export const isRunningMonth = (c: Raw): boolean => c.status === "active" && !c.history && !c.deletedAt && !!c.cycle?.startDate && !!c.cycle?.endDate;

export interface DayResult {
  counts: DayCount[];
  /** Late for the client while nobody had been given it, and no single leader to ask: the admins are told. */
  unowned: LateWorkItem[];
}

/** Everything that was late on `day`, one count per person and type of work. `off(uid)` = that person did not work that day. */
export function countDay(day: string, r: DayRecords, off: (uid: string) => boolean): DayResult {
  const users = new Map(r.users.map((u) => [u.uid || u.id, u]));
  const orders = new Map(r.orders.map((o) => [o.id, o]));
  const found = new Map<string, DayCount>();
  const unowned: LateWorkItem[] = [];

  const add = (uid: string, type: LateType, work: LateWorkItem) => {
    const u = users.get(uid);
    if (!active(u) || !["tech_member", "tech_team_leader"].includes(u.role)) return;
    // A Team Lead login linked to a personal account is one person: their attendance is the personal account's.
    const own = u.role === "tech_team_leader" && u.personalUid ? users.get(u.personalUid) : undefined;
    const who = active(own) ? own : u;
    const id = who.uid || who.id;
    if (off(id)) return;
    const key = `${id}|${type}`;
    const c = found.get(key) ?? { uid: id, name: String(who.name || ""), type, teamAdminUid: String(who.createdBy || ""), works: [] };
    if (!c.works.some((w) => w.id === work.id && w.text === work.text)) c.works.push(work);
    found.set(key, c);
  };

  for (const j of r.jobs) {
    if (isMonthJob(j) || (!OPEN.has(j.status) && !DONE.has(j.status))) continue;
    const order = j.orderId ? orders.get(j.orderId) : undefined;
    if (j.saleDeleted || ["deleted", "cancelled"].includes(order?.status)) continue;
    const t = jobTimes(j, order);
    const verdict = jobVerdictOn(day, t);
    if (verdict === "ok") continue;
    const type = typeOfJob(j, order);
    if (verdict === "member") {
      add(j.assignedTo, type, { id: j.id, kind: "job", title: nameOfWork(j), text: `${LABEL[type]} was due ${momentText(memberDueMs(t))}` });
    } else {
      add(j.assignedBy, "handout", { id: j.id, kind: "handout", title: nameOfWork(j), text: `${LABEL[type]} due ${momentText(t.dueMs)} was given to the member late` });
    }
  }

  const leaders = r.users.filter(isWorkLeader);
  for (const o of r.orders) {
    if (o.status !== "unassigned" || o.deleted || o.category === "social_media_management") continue;
    const due = countedDueMs(o.promise);
    if (!countsFromStart(due) || !isLateOn(day, due, null, Number(o.clientHold?.since) || null)) continue;
    const work: LateWorkItem = { id: o.id, kind: "handout", title: nameOfWork(o), text: `${LABEL[lateTypeOf(o.category)]} due ${momentText(due)} is not given to anyone` };
    if (leaders.length === 1) add(leaders[0].uid || leaders[0].id, "handout", work);
    else unowned.push(work);
  }

  for (const c of r.months) {
    if (!isRunningMonth(c)) continue;
    const m = monthForRules(c);
    for (const l of smmLateOn(m, day)) add(l.person.uid, "social", { id: c.id, kind: l.kind, title: m.business, text: l.text });
  }

  return { counts: [...found.values()], unowned };
}

export interface SoonNotice { uid: string; jobId: string; dueMs: number; title: string; message: string }

/** Who should hear now that their work is due soon. */
export function dueSoon(now: number, r: DayRecords, shortHours?: number): SoonNotice[] {
  const orders = new Map(r.orders.map((o) => [o.id, o]));
  const out: SoonNotice[] = [];
  for (const j of r.jobs) {
    if (!OPEN.has(j.status) || isMonthJob(j) || !j.assignedTo || j.saleDeleted) continue;
    const t = jobTimes(j, j.orderId ? orders.get(j.orderId) : undefined);
    if (!countsFromStart(t.dueMs) || !isDueSoon(t, now, shortHours)) continue;
    const dueMs = memberDueMs(t);
    out.push({
      uid: j.assignedTo, jobId: j.id, dueMs, title: "Deliver before it is late",
      message: `"${nameOfWork(j)}" is due ${momentText(dueMs)}. If the client is the reason it waits, press "Waiting for client".`,
    });
  }
  return out;
}

/** "Gate way hotel (Ad was due 25 Dec, 6:00 pm)", at most three. */
export function worksText(works: LateWorkItem[]): string {
  const shown = works.slice(0, 3).map((w) => `${w.title}: ${w.text}`).join("; ");
  return works.length > 3 ? `${shown}; and ${works.length - 3} more` : shown;
}
