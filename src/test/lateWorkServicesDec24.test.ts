/** Late work (2026-12-24): stopping the clock for a client and forgiving a count, on the in-memory Firestore. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Timestamp, __read, __reset, __seed } from "./memoryFirestore";

const h = vi.hoisted(() => ({ bells: [] as { userId?: string; title: string; link?: string }[], leaders: [] as { teamAdminUid?: string }[], me: { uid: "l1", role: "tech_team_leader", personalUid: "m2" } as Record<string, string> }));
vi.mock("firebase/firestore", async () => await import("./memoryFirestore"));
vi.mock("@/services/firebase", () => ({ db: {}, auth: {} }));
vi.mock("@/services/notifications", () => ({
  sendNotification: async (n: { userId: string; title: string }) => { h.bells.push(n); },
  notifyTechTeamLeaders: async (n: { teamAdminUid: string; title: string }) => { h.leaders.push(n); },
}));
vi.mock("@/store/authStore", () => ({ useAuthStore: Object.assign(() => h.me, { getState: () => ({ user: h.me }) }) }));

import { endClientHold, startClientHold } from "@/services/clientHold";
import { giveReason, NotYoursToDecide, putCountBack, removeCount, removeCountsOfDay, setLateWorkEnabled } from "@/services/lateWork";
import { clientHoldMessage, heldFor, promiseAfterHold } from "@/utils/clientHold";
import { strikeId, type LateStrike } from "@/utils/lateWork";
import type { PromiseDeadline } from "@/types";

const at = (s: string) => Date.parse(`${s}:00+05:30`);
const promise = () => ({ presetKey: "promotional_24h", label: "24 hours", hours: 24, source: "preset", startAt: Timestamp.fromMillis(at("2027-01-04T18:00")), dueAt: Timestamp.fromMillis(at("2027-01-05T18:00")) });
const member = { uid: "m1", name: "Ravi", role: "tech_member", createdBy: "a1" };
const lead = { uid: "l1", name: "Lead", role: "tech_team_leader", createdBy: "a1" };
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const read = (p: string) => __read(p) as Row;

beforeEach(() => {
  __reset(); h.bells.length = 0; h.leaders.length = 0; h.me = { uid: "l1", role: "tech_team_leader", personalUid: "m2" };
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(at("2027-01-05T10:00"));
  __seed("orders/o1", { status: "assigned", businessName: "Shop", promise: promise(), assignedTo: "m1", techAdminId: "l1" });
  __seed("work_assignments/j1", { orderId: "o1", status: "in_progress", assignedTo: "m1", promise: promise() });
  __seed("work_assignments/j0", { orderId: "o1", status: "verified", assignedTo: "m9" });
});

describe("waiting for the client", () => {
  it("stops order and job, tells the leaders of the member's own team, and gives back exactly the wait", async () => {
    expect((await startClientHold({ orderId: "o1" }, { waitingFor: "approval", note: " sent " }, member)).ok).toBe(true);
    expect(read("orders/o1").clientHold).toMatchObject({ since: at("2027-01-05T10:00"), note: "sent", byUid: "m1" });
    expect(read("work_assignments/j1").clientHold.byUid).toBe("m1");
    expect(read("work_assignments/j0").clientHold).toBeUndefined();
    await vi.waitFor(() => expect(h.leaders[0]?.teamAdminUid).toBe("a1"));

    // Pressed again an hour later: the first time stands.
    vi.setSystemTime(at("2027-01-05T11:00"));
    await startClientHold({ orderId: "o1" }, { waitingFor: "photos" }, lead);
    expect(read("orders/o1").clientHold.since).toBe(at("2027-01-05T10:00"));

    vi.setSystemTime(at("2027-01-07T10:00"));
    const r = await endClientHold({ orderId: "o1" }, { giveBack: true }, lead);
    expect(r.dueMs).toBe(at("2027-01-07T18:00"));
    expect(read("orders/o1")).toMatchObject({ clientHold: null, promise: { heldMs: 48 * 3_600_000 } });
    expect(read("orders/o1").clientHolds).toMatchObject([{ gaveBack: true, endedByName: "Lead" }]);
    expect(read("work_assignments/j1").promise.dueAt.toMillis()).toBe(at("2027-01-07T18:00"));
    expect(h.bells.find((b) => b.userId === "m1")?.title).toBe("Client replied: start again");
  });
  it("not the client after all: the clock runs, no time given back", async () => {
    await startClientHold({ orderId: "o1" }, { waitingFor: "approval" }, member);
    vi.setSystemTime(at("2027-01-06T10:00"));
    await endClientHold({ orderId: "o1" }, { giveBack: false }, lead);
    expect(read("orders/o1").promise.dueAt.toMillis()).toBe(at("2027-01-05T18:00"));
  });
  it("work with no sale holds the wait itself; closed work cannot wait", async () => {
    __seed("work_assignments/s1", { status: "assigned", assignedTo: "m1", promise: promise() });
    expect((await startClientHold({ assignmentId: "s1" }, { waitingFor: "details" }, member)).ok).toBe(true);
    expect(read("work_assignments/s1").clientHold.waitingFor).toBe("details");
    expect(await startClientHold({ assignmentId: "j0" }, { waitingFor: "details" }, member)).toMatchObject({ ok: false, message: "This work is already closed." });
  });
  it("two waits add up, and the message says what, when and why", () => {
    const once = promiseAfterHold(promise() as unknown as PromiseDeadline, 0, 3_600_000);
    expect(promiseAfterHold(once, 0, 3_600_000).heldMs).toBe(7_200_000);
    expect([heldFor(20 * 60000), heldFor(5 * 3_600_000), heldFor(51 * 3_600_000)]).toEqual(["20 min", "5 h", "2 days 3 h"]);
    const text = clientHoldMessage({ clientName: "Suresh", business: "Shop", service: "Logo", dueMs: at("2027-01-05T18:00"), sinceMs: at("2027-01-04T10:00"), waitingFor: "photos" });
    for (const part of ["Suresh", "Logo work (Shop) by", "5 Jan, 6:00 pm", "4 Jan, 10:00 am", "photos", "not responsible"]) expect(text).toContain(part);
    expect(text).not.toMatch(/undefined|null|NaN/);
  });
});

describe("forgiving a count", () => {
  const days = ["2027-01-11", "2027-01-12", "2027-01-13", "2027-01-14"];
  const strikeOf = (date: string, uid = "m1") => ({ id: strikeId(uid, "ad", date), uid, name: "Ravi", type: "ad", date, works: [], trial: false, createdMs: 0 }) as unknown as LateStrike;
  beforeEach(() => {
    days.forEach((d) => __seed(`late_strikes/${strikeId("m1", "ad", d)}`, { ...strikeOf(d) }));
    __seed("attendance/m1_2027-01-14", { memberId: "m1", date: "2027-01-14", status: "penalty_absent", before: "full" });
  });
  it("the absent becomes what it was before, and comes back when the count does", async () => {
    await removeCount(strikeOf(days[3]), "First time", { uid: "l1", name: "Lead" });
    expect(read(`late_strikes/${strikeId("m1", "ad", days[3])}`).removed).toMatchObject({ byName: "Lead", why: "First time" });
    expect(read("attendance/m1_2027-01-14").status).toBe("full");
    await putCountBack(strikeOf(days[3]));
    expect(read("attendance/m1_2027-01-14")).toMatchObject({ status: "penalty_absent", before: "full" });
  });
  it("a day nobody had marked is empty again", async () => {
    __seed("attendance/m1_2027-01-14", { memberId: "m1", date: "2027-01-14", status: "penalty_absent", before: null });
    await removeCount(strikeOf(days[0]), "", { uid: "l1", name: "Lead" });
    expect(__read("attendance/m1_2027-01-14")).toBeUndefined();
  });
  it("nobody decides their own: not their login, not the linked one, not a member", async () => {
    for (const uid of ["l1", "m2"]) await expect(removeCount(strikeOf(days[0], uid), "", { uid: "l1", name: "Lead" })).rejects.toBeInstanceOf(NotYoursToDecide);
    h.me = { uid: "m5", role: "tech_member" };
    await expect(removeCount(strikeOf(days[0]), "", { uid: "m5", name: "X" })).rejects.toBeInstanceOf(NotYoursToDecide);
  });
  it("Present set by hand on Team Attendance stays, and the member's reason is kept", async () => {
    __seed("attendance/m1_2027-01-14", { memberId: "m1", date: "2027-01-14", status: "full" });
    await removeCountsOfDay("m1", "2027-01-14", { uid: "a1", name: "Admin" });
    expect(read("attendance/m1_2027-01-14").status).toBe("full");
    await giveReason(strikeOf(days[0]), "  power cut ");
    expect(read(`late_strikes/${strikeId("m1", "ad", days[0])}`).reason).toBe("power cut");
    await setLateWorkEnabled(false, { uid: "a1", name: "Admin" });
    expect(read("app_settings/late_work").enabled).toBe(false);
  });
});
