/**
 * Scheduled pools (2027-01-02, read-quota audit): `processScheduledPools` now reads only the admin's active pools and
 * only the due members' leads, and writes the release in batches. This checks, on the in-memory Firestore, that the
 * result and every written document are the same as the old whole-collection version (kept below as `oldRelease`,
 * copied from the code before the change), and that no other member's lead is read.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { format, subDays } from "date-fns";
import * as mem from "./memoryFirestore";

vi.mock("@/services/firebase", () => ({ db: {} }));
/** Every `getDocs` answer is recorded, so the test can see which documents were read. */
const reads: { path: string; docs: { id: string; data: () => any }[] }[] = [];
vi.mock("firebase/firestore", async () => {
  const real = await import("./memoryFirestore");
  return {
    ...real,
    getDocs: async (q: Parameters<typeof real.getDocs>[0]) => {
      const snap = await real.getDocs(q);
      reads.push({ path: q.path, docs: snap.docs as never });
      return snap;
    },
  };
});

import { processScheduledPools } from "@/services/scheduleRelease";

/** The release as it was before 2027-01-02 (whole collections, one addDoc per lead), for comparison. */
async function oldRelease(adminUid: string) {
  const { collection, getDocs, addDoc, updateDoc, doc, serverTimestamp } = mem;
  const todayStr = format(new Date(), "yyyy-MM-dd");
  const yesterdayStr = format(subDays(new Date(), 1), "yyyy-MM-dd");
  const poolsSnap = await getDocs(collection(null, "schedulePools"));
  const activePools = poolsSnap.docs.map((d) => ({ id: d.id, ...d.data() } as any)).filter((p) => p.createdBy === adminUid && p.isActive);
  const leadsSnap = await getDocs(collection(null, "leads"));
  const allLeads = leadsSnap.docs.map((d) => ({ id: d.id, ...d.data() } as any));
  let released = 0, blocked = 0, done = 0;
  for (const pool of activePools) {
    if (pool.lastReleasedDate === todayStr) continue;
    const remaining = pool.numbers.length - pool.releasedCount;
    if (remaining <= 0) { done++; continue; }
    const memberId = pool.assignedTo;
    const memberLeads = allLeads.filter((l: any) => l.assignedTo === memberId);
    const yesterdayLeads = memberLeads.filter((l: any) => {
      const ts = l.createdAt?.seconds;
      if (!ts) return false;
      return format(new Date(ts * 1000), "yyyy-MM-dd") === yesterdayStr;
    });
    if (yesterdayLeads.length > 0) {
      const calledYesterday = yesterdayLeads.filter((l: any) => l.status !== "not_called").length;
      const completionPct = Math.round((calledYesterday / yesterdayLeads.length) * 100);
      if (completionPct < pool.minCompletionPercent) { blocked++; continue; }
    }
    const batchSize = Math.min(pool.dailyLimit, remaining);
    const nextNumbers = pool.numbers.slice(pool.releasedCount, pool.releasedCount + batchSize);
    const existingCount = memberLeads.length;
    for (let i = 0; i < nextNumbers.length; i++) {
      await addDoc(collection(null, "leads"), {
        assignedTo: memberId, assignedBy: adminUid, phone: nextNumbers[i], displayName: `C${existingCount + i + 1}`,
        status: "not_called", notes: "", saleDone: false, lastUpdated: serverTimestamp(), createdAt: serverTimestamp(),
      });
    }
    await updateDoc(doc(null, "schedulePools", pool.id), {
      releasedCount: pool.releasedCount + batchSize, lastReleasedAt: serverTimestamp(), lastReleasedDate: todayStr,
    });
    released += batchSize;
  }
  return { released, blocked, done };
}

const today = format(new Date(), "yyyy-MM-dd");
const yesterdayNoon = (() => { const d = subDays(new Date(), 1); d.setHours(12, 0, 0, 0); return mem.Timestamp.fromDate(d); })();
const lastWeek = mem.Timestamp.fromDate(subDays(new Date(), 7));
const nums = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `+91${prefix}${String(i).padStart(4, "0")}`);

function seed() {
  // Admin A's team: m1 (called everything yesterday), m2 (called 1 of 4 yesterday → blocked at 75%).
  mem.__seed("leads/m1a", { assignedTo: "m1", status: "answered", createdAt: yesterdayNoon });
  mem.__seed("leads/m1b", { assignedTo: "m1", status: "call_later", createdAt: yesterdayNoon });
  mem.__seed("leads/m1c", { assignedTo: "m1", status: "not_called", createdAt: lastWeek });
  ["a", "b", "c", "d"].forEach((k, i) => mem.__seed(`leads/m2${k}`, { assignedTo: "m2", status: i === 0 ? "answered" : "not_called", createdAt: yesterdayNoon }));
  // m5: no lead yesterday → never blocked.
  // Admin B's member m3 and an unrelated member m4 — never to be read for admin A.
  mem.__seed("leads/m3a", { assignedTo: "m3", status: "not_called", createdAt: yesterdayNoon });
  for (let i = 0; i < 6; i++) mem.__seed(`leads/m4_${i}`, { assignedTo: "m4", status: "not_called", createdAt: yesterdayNoon });

  const pool = (id: string, data: Record<string, unknown>) =>
    mem.__seed(`schedulePools/${id}`, { poolName: id, releasedCount: 0, dailyLimit: 3, minCompletionPercent: 75, isActive: true, ...data });
  pool("p1", { createdBy: "A", assignedTo: "m1", numbers: nums("70", 10) });
  pool("p2", { createdBy: "A", assignedTo: "m2", numbers: nums("71", 10) });
  pool("p3", { createdBy: "A", assignedTo: "m1", numbers: nums("72", 2), releasedCount: 1 }); // second pool of m1
  pool("p4", { createdBy: "A", assignedTo: "m1", numbers: nums("73", 2), releasedCount: 2 }); // done
  pool("p5", { createdBy: "A", assignedTo: "m2", numbers: nums("74", 5), lastReleasedDate: today }); // released today
  pool("p6", { createdBy: "A", assignedTo: "m5", numbers: nums("75", 4), isActive: false }); // paused
  pool("p7", { createdBy: "A", assignedTo: "m5", numbers: nums("76", 4), dailyLimit: 10 });
  pool("p8", { createdBy: "B", assignedTo: "m3", numbers: nums("77", 4) }); // another admin's
}

/** The store, without auto ids and server times, so two runs compare. */
function snapshot() {
  const leads = mem.__all("leads")
    .map(({ id, createdAt, lastUpdated, ...rest }) => ({ ...rest, seeded: !id.startsWith("auto"), createdAt: id.startsWith("auto") ? "server" : createdAt, lastUpdated: lastUpdated ? "server" : undefined }))
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  const pools = mem.__all("schedulePools").map(({ lastReleasedAt, ...rest }) => ({ ...rest, lastReleasedAt: lastReleasedAt ? "server" : undefined }));
  return { leads, pools };
}

beforeEach(() => { mem.__reset(); reads.length = 0; });

describe("processScheduledPools — scoped reads, batched writes (2027-01-02)", () => {
  it("gives the same result and writes the same documents as the old whole-collection version", async () => {
    seed();
    const before = await oldRelease("A");
    const oldState = snapshot();

    mem.__reset(); reads.length = 0;
    seed();
    const after = await processScheduledPools("A");
    const newState = snapshot();

    expect(after).toEqual(before);
    expect(after).toEqual({ released: 3 + 1 + 4, blocked: 1, done: 1 });
    expect(newState).toEqual(oldState);
    // The second pool of m1 numbers on from the same read as the first (C4…C6, then C4 again), as before.
    const m1New = mem.__all("leads").filter((l) => l.assignedTo === "m1" && l.id.startsWith("auto")).map((l) => `${l.displayName} ${l.phone}`).sort();
    expect(m1New).toEqual(["C4 +91700000", "C4 +91720001", "C5 +91700001", "C6 +91700002"].sort());
  });

  it("reads only admin A's active pools and only the due members' leads", async () => {
    seed();
    await processScheduledPools("A");
    const poolReads = reads.filter((r) => r.path === "schedulePools").flatMap((r) => r.docs.map((d) => d.id)).sort();
    expect(poolReads).toEqual(["p1", "p2", "p3", "p4", "p5", "p7"]);
    const leadReads = reads.filter((r) => r.path === "leads").flatMap((r) => r.docs.map((d) => d.data().assignedTo));
    expect(new Set(leadReads)).toEqual(new Set(["m1", "m2"])); // m5 has no leads; m3 / m4 never read
    expect(leadReads.filter((a) => a === "m1")).toHaveLength(3); // m1 read once although two pools are due
  });

  it("reads no lead at all when nothing is due today", async () => {
    mem.__seed("leads/x", { assignedTo: "m1", status: "not_called", createdAt: yesterdayNoon });
    mem.__seed("schedulePools/d", { createdBy: "A", assignedTo: "m1", numbers: nums("70", 2), releasedCount: 2, dailyLimit: 3, minCompletionPercent: 75, isActive: true });
    mem.__seed("schedulePools/t", { createdBy: "A", assignedTo: "m1", numbers: nums("71", 5), releasedCount: 0, dailyLimit: 3, minCompletionPercent: 75, isActive: true, lastReleasedDate: today });
    expect(await processScheduledPools("A")).toEqual({ released: 0, blocked: 0, done: 1 });
    expect(reads.filter((r) => r.path === "leads")).toHaveLength(0);
  });

  it("splits a release larger than one batch and still updates the pool once", async () => {
    mem.__seed("schedulePools/big", { createdBy: "A", assignedTo: "m9", numbers: nums("8", 1200), releasedCount: 0, dailyLimit: 1100, minCompletionPercent: 75, isActive: true });
    expect(await processScheduledPools("A")).toEqual({ released: 1100, blocked: 0, done: 0 });
    const made = mem.__all("leads");
    expect(made).toHaveLength(1100);
    expect(new Set(made.map((l) => l.displayName)).size).toBe(1100);
    expect(mem.__read("schedulePools/big")).toMatchObject({ releasedCount: 1100, lastReleasedDate: today });
  });
});
