/**
 * Stopping and restarting a job's clock while the client is the one holding it up (`utils/clientHold`).
 *
 * The order is the one truth when there is one; its jobs carry a copy so a member's own card, the
 * Late Work page and the server's nightly check (`api/late-work`) need no second read. Work given out with
 * no sale behind it holds the wait on the job itself.
 */
import {
  arrayUnion, collection, doc, getDoc, getDocs, query, runTransaction, serverTimestamp, where, writeBatch,
} from "firebase/firestore";
import { db } from "@/services/firebase";
import { notifyTechTeamLeaders, sendNotification } from "@/services/notifications";
import { heldFor, holdReasonLabel, isHeld, promiseAfterHold } from "@/utils/clientHold";
import { momentText } from "@/utils/lateWork";
import { promiseDueMs } from "@/utils/promiseSla";
import type { ClientHold, ClientHoldReason, ClientHoldRecord, PromiseDeadline } from "@/types";

export interface HoldTarget { orderId?: string | null; assignmentId?: string | null }
export interface HoldActor { uid: string; name: string; role?: string; createdBy?: string | null }

const OPEN = new Set(["assigned", "in_progress", "editing"]);

type Held = {
  promise?: PromiseDeadline | null;
  clientHold?: ClientHold | null;
  businessName?: string;
  assignedTo?: string | null;
  techAdminId?: string | null;
  soldBy?: string | null;
  status?: string;
};

const mainRef = (t: HoldTarget) =>
  t.orderId ? doc(db, "orders", t.orderId) : doc(db, "work_assignments", t.assignmentId as string);

/** The open jobs of an order, so each member's card says the same as the order. */
async function openJobs(t: HoldTarget): Promise<{ id: string; assignedTo?: string; promise?: PromiseDeadline }[]> {
  if (!t.orderId) return [];
  const snap = await getDocs(query(collection(db, "work_assignments"), where("orderId", "==", t.orderId)));
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as { status?: string; assignedTo?: string; promise?: PromiseDeadline }) }))
    .filter((j) => OPEN.has(String(j.status)));
}

export async function startClientHold(
  target: HoldTarget, input: { waitingFor: ClientHoldReason; note?: string }, actor: HoldActor,
): Promise<{ ok: boolean; message: string }> {
  try {
    const hold: ClientHold = {
      since: Date.now(), waitingFor: input.waitingFor, note: input.note?.trim() || null, byUid: actor.uid, byName: actor.name,
    };
    const before = await runTransaction(db, async (tx) => {
      const snap = await tx.get(mainRef(target));
      if (!snap.exists()) throw new Error("This work is no longer here.");
      const cur = snap.data() as Held;
      if (isHeld(cur)) return null; // somebody pressed it a moment earlier: their time stands
      if (["completed", "verified", "deleted", "cancelled"].includes(String(cur.status))) throw new Error("This work is already closed.");
      tx.update(snap.ref, { clientHold: hold, updatedAt: serverTimestamp() });
      return cur;
    });
    if (!before) return { ok: true, message: "It is already waiting for the client." };

    const jobs = await openJobs(target);
    if (jobs.length) {
      const batch = writeBatch(db);
      jobs.forEach((j) => batch.update(doc(db, "work_assignments", j.id), { clientHold: hold }));
      await batch.commit();
    }
    void tellLeaders(target, before, hold, actor);
    return { ok: true, message: "The clock is stopped until the client replies." };
  } catch (err) {
    console.error("[clientHold] start failed:", err);
    return { ok: false, message: err instanceof Error && err.message.startsWith("This work") ? err.message : "Could not save. Try again." };
  }
}

/**
 * The client has answered (`giveBack`), or a leader says the client was never the reason.
 *
 * `quiet` is for the hand-in: work delivered while it was waiting closes the wait without telling the
 * member to start again. `jobId` is that job: no longer open, but its copy of the wait must go too.
 */
export async function endClientHold(
  target: HoldTarget, opts: { giveBack: boolean; quiet?: boolean; jobId?: string }, actor: HoldActor,
): Promise<{ ok: boolean; message: string; dueMs?: number }> {
  try {
    const now = Date.now();
    const done = await runTransaction(db, async (tx) => {
      const snap = await tx.get(mainRef(target));
      if (!snap.exists()) throw new Error("This work is no longer here.");
      const cur = snap.data() as Held;
      const hold = cur.clientHold;
      if (!hold?.since) return null;
      const promise = cur.promise && opts.giveBack ? promiseAfterHold(cur.promise, hold.since, now) : cur.promise ?? null;
      const record: ClientHoldRecord = { ...hold, until: now, endedByName: actor.name, gaveBack: opts.giveBack };
      tx.update(snap.ref, {
        clientHold: null,
        clientHolds: arrayUnion(record),
        ...(promise ? { promise } : {}),
        // A moved deadline is a new one: the "overdue" alert may speak about it again.
        ...(target.orderId ? { lastDeadlineNotifiedAt: null } : {}),
        updatedAt: serverTimestamp(),
      });
      return { cur, promise, hold };
    });

    // The copies on the jobs are cleared even when the order had none left (a half-finished earlier try).
    if (target.orderId) {
      const jobs = await openJobs(target);
      if (opts.jobId && !jobs.some((j) => j.id === opts.jobId)) jobs.push({ id: opts.jobId });
      const fresh = done?.promise ?? ((await getDoc(mainRef(target))).data() as Held | undefined)?.promise;
      if (jobs.length) {
        const batch = writeBatch(db);
        jobs.forEach((j) => batch.update(doc(db, "work_assignments", j.id), { clientHold: null, ...(fresh ? { promise: fresh } : {}) }));
        await batch.commit();
      }
      if (done && !opts.quiet) tellMembers(target, done.cur, done.promise, done.hold, jobs.map((j) => j.assignedTo), opts.giveBack, actor, now);
    } else if (done && !opts.quiet) {
      tellMembers(target, done.cur, done.promise, done.hold, [done.cur.assignedTo], opts.giveBack, actor, now);
    }
    const dueMs = promiseDueMs(done?.promise);
    return {
      ok: true, dueMs,
      message: opts.giveBack && dueMs ? `The clock runs again. New delivery time: ${momentText(dueMs)}.` : "The clock runs again.",
    };
  } catch (err) {
    console.error("[clientHold] end failed:", err);
    return { ok: false, message: err instanceof Error && err.message.startsWith("This work") ? err.message : "Could not save. Try again." };
  }
}

/** The Team Lead (and the admin) hear at once: they are the ones who write to the client. */
async function tellLeaders(target: HoldTarget, work: Held, hold: ClientHold, actor: HoldActor): Promise<void> {
  const key = `client_hold_${target.orderId || target.assignmentId}_${hold.since}`;
  // The actor's own team first: an order handed out by a Team Lead carries the LEAD's uid as `techAdminId`.
  const adminUid = (actor.role === "tech_admin" ? actor.uid : actor.role === "main_admin" ? "" : actor.createdBy) || work.techAdminId || "";
  const message = `"${work.businessName || "Client work"}" waits for the client's ${holdReasonLabel(hold.waitingFor).toLowerCase()} (${actor.name}). Send the client the message.`;
  const common = { type: "client_hold", title: "Client is late: send the message", message, link: "/late-work?view=client" };
  try {
    await Promise.all([
      notifyTechTeamLeaders({ teamAdminUid: adminUid, excludeUserId: actor.uid, ...common, dedupeKey: key }),
      adminUid && adminUid !== actor.uid ? sendNotification({ userId: adminUid, ...common, dedupeKey: `${key}_${adminUid}` }) : null,
    ]);
  } catch (err) {
    console.error("[clientHold] notify failed:", err);
  }
}

function tellMembers(
  target: HoldTarget, work: Held, promise: PromiseDeadline | null, hold: ClientHold,
  uids: (string | null | undefined)[], gaveBack: boolean, actor: HoldActor, now: number,
): void {
  const due = promiseDueMs(promise);
  for (const uid of new Set(uids.filter((u): u is string => !!u && u !== actor.uid))) {
    void sendNotification({
      userId: uid,
      type: "client_hold",
      title: gaveBack ? "Client replied: start again" : "The clock is running again",
      message: `"${work.businessName || "Client work"}": ${gaveBack ? `${heldFor(now - hold.since)} given back.` : `${actor.name} says the client was not the reason.`}${due ? ` Deliver by ${momentText(due)}.` : ""}`,
      link: "/tech/my-work",
      dedupeKey: `client_hold_end_${target.orderId || target.assignmentId}_${hold.since}_${uid}`,
    });
  }
}
