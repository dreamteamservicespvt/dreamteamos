/**
 * My Leads' duplicate scan remembers today's work on this device (2027-01-02, owner: "sales login
 * must be very fast").
 *
 * The scan asked about every number of the member's leads (~300 `in` queries for 3,000 leads) once
 * per session. Now the day's first scan is full and later sessions that day ask only about new
 * numbers and numbers that already had another holder (utils/duplicateScanMemory). Proven here on
 * the in-memory Firestore: the incremental answer equals a full scan's, it asks far fewer queries,
 * a new day / Recheck / a corrupt memory run the full scan, a failed read is never remembered, the
 * holders' status is always fresh, and the memory holds numbers only. The one documented gap — a
 * number another member gets after today's full scan — is pinned too.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("firebase/firestore", async () => await import("./memoryFirestore"));
vi.mock("@/services/firebase", () => ({ db: {} }));

const mem = await import("./memoryFirestore");
const fs = await import("firebase/firestore");
const { findMemberDuplicates } = await import("@/services/duplicateLeads");
const {
  duplicateScanMemoryKey, nextDuplicateScanMemory, planDuplicateScan, readDuplicateScanMemory, scanDay,
  DUPLICATE_SCAN_MEMORY_VERSION,
} = await import("@/utils/duplicateScanMemory");

const ME = "kusuma";
const KEY = duplicateScanMemoryKey(ME);
const TODAY = new Date(2027, 0, 2, 10, 0);       // 10:00 local
const LATER = new Date(2027, 0, 2, 17, 30);      // same day
const TOMORROW = new Date(2027, 0, 3, 9, 30);
const phone = (i: number) => `+9190000${String(i).padStart(5, "0")}`;

type Mine = { id: string; phone: string };
let mine: Mine[];

function addMine(i: number) {
  const l = { id: `m${i}`, phone: phone(i) };
  mine.push(l);
  mem.__seed(`leads/${l.id}`, { assignedTo: ME, phone: l.phone, status: "not_called" });
}

/** Counts the `getDocs` queries the scan makes (each is one `in` batch of ≤10 numbers). */
function countQueries() {
  const real = fs.getDocs;
  let n = 0;
  const spy = vi.spyOn(fs, "getDocs").mockImplementation(async (q: never) => { n++; return real(q); });
  return { get: () => n, done: () => spy.mockRestore() };
}

beforeEach(() => {
  mem.__reset();
  localStorage.clear();
  mine = [];
  for (let i = 1; i <= 45; i++) addMine(i);
  mem.__seed("leads/r7", { assignedTo: "ravi", phone: phone(7), status: "answered" });
  mem.__seed("leads/r30", { assignedTo: "ravi", phone: phone(30), status: "not_called" });
  mem.__seed("leads/f12", { assignedTo: "ravi", phone: phone(12), status: "answered", frozen: true });
});

describe("the incremental scan", () => {
  it("gives the same answer as a full scan, with far fewer queries", async () => {
    const c = countQueries();
    const first = await findMemberDuplicates(mine, ME, { remember: true, now: TODAY });
    expect(c.get()).toBe(5); // 45 numbers → 5 batches
    expect(Object.keys(first).sort()).toEqual(["m30", "m7"]);

    // New leads since: one another member also holds, one clean.
    addMine(46);
    addMine(47);
    mem.__seed("leads/s46", { assignedTo: "sita", phone: phone(46), status: "answered" });

    const before = c.get();
    const incremental = await findMemberDuplicates(mine, ME, { remember: true, now: LATER });
    expect(c.get() - before).toBe(1); // 2 new + 2 known duplicates → one batch
    c.done();

    const full = await findMemberDuplicates(mine, ME); // the old behaviour: no memory
    expect(incremental).toEqual(full);
    expect(Object.keys(incremental).sort()).toEqual(["m30", "m46", "m7"]);
  });

  it("reads a known duplicate's holders fresh, so the auto-freeze decides on today's facts", async () => {
    await findMemberDuplicates(mine, ME, { remember: true, now: TODAY });
    await mem.updateDoc(mem.doc(null, "leads/r30"), { status: "answered", saleDone: true });
    await mem.updateDoc(mem.doc(null, "leads/r7"), { frozen: true }); // resolved meanwhile

    const incremental = await findMemberDuplicates(mine, ME, { remember: true, now: LATER });
    expect(incremental).toEqual(await findMemberDuplicates(mine, ME));
    expect(Object.keys(incremental)).toEqual(["m30"]);
    expect(incremental.m30[0]).toMatchObject({ leadId: "r30", saleDone: true, status: "answered" });
    // m7 is no longer a duplicate: it leaves the remembered list.
    expect(readDuplicateScanMemory(localStorage.getItem(KEY))!.dupPhones).toEqual([phone(30)]);
  });

  it("a number another member gets after today's full scan shows from the next day's full scan (documented)", async () => {
    await findMemberDuplicates(mine, ME, { remember: true, now: TODAY });
    mem.__seed("leads/r20", { assignedTo: "ravi", phone: phone(20), status: "answered" });

    const sameDay = await findMemberDuplicates(mine, ME, { remember: true, now: LATER });
    expect(sameDay.m20).toBeUndefined();

    const recheck = await findMemberDuplicates(mine, ME, { remember: true, full: true, now: LATER });
    expect(recheck.m20).toBeDefined();

    localStorage.clear();
    await findMemberDuplicates(mine, ME, { remember: true, now: TODAY });
    const nextDay = await findMemberDuplicates(mine, ME, { remember: true, now: TOMORROW });
    expect(nextDay.m20).toBeDefined();
  });
});

describe("when the full scan runs", () => {
  it("on the first session of a new day", async () => {
    await findMemberDuplicates(mine, ME, { remember: true, now: TODAY });
    const c = countQueries();
    await findMemberDuplicates(mine, ME, { remember: true, now: TOMORROW });
    expect(c.get()).toBe(5);
    c.done();
    expect(readDuplicateScanMemory(localStorage.getItem(KEY))!.lastFullScanDay).toBe("2027-01-03");
  });

  it("on Recheck, even the same day", async () => {
    await findMemberDuplicates(mine, ME, { remember: true, now: TODAY });
    const c = countQueries();
    await findMemberDuplicates(mine, ME, { remember: true, full: true, now: LATER });
    expect(c.get()).toBe(5);
    c.done();
  });

  it("when the memory is missing, corrupt or of another shape", async () => {
    const bad = [
      "{not json",
      "null",
      JSON.stringify({ v: 99, lastFullScanDay: "2027-01-02", phones: [], dupPhones: [] }),
      JSON.stringify({ v: DUPLICATE_SCAN_MEMORY_VERSION, lastFullScanDay: "2027-01-02", phones: "x", dupPhones: [] }),
      JSON.stringify({ v: DUPLICATE_SCAN_MEMORY_VERSION, lastFullScanDay: "2 Jan", phones: [], dupPhones: [] }),
      JSON.stringify({ v: DUPLICATE_SCAN_MEMORY_VERSION, lastFullScanDay: "2027-01-02", phones: [1, 2], dupPhones: [] }),
    ];
    for (const raw of bad) {
      localStorage.setItem(KEY, raw);
      const c = countQueries();
      const map = await findMemberDuplicates(mine, ME, { remember: true, now: LATER });
      expect(c.get()).toBe(5);
      c.done();
      expect(Object.keys(map).sort()).toEqual(["m30", "m7"]);
      // …and the memory is written fresh.
      expect(readDuplicateScanMemory(localStorage.getItem(KEY))).not.toBeNull();
    }
  });

  it("a failed read answers {} and is never remembered as clean", async () => {
    mem.__failReads("leads");
    expect(await findMemberDuplicates(mine, ME, { remember: true, now: TODAY })).toEqual({});
    expect(localStorage.getItem(KEY)).toBeNull();
    mem.__reset();
    mine.forEach((l) => mem.__seed(`leads/${l.id}`, { assignedTo: ME, phone: l.phone }));
    mem.__seed("leads/r7", { assignedTo: "ravi", phone: phone(7), status: "answered" });
    const c = countQueries();
    const map = await findMemberDuplicates(mine, ME, { remember: true, now: LATER });
    expect(c.get()).toBe(5);
    c.done();
    expect(Object.keys(map)).toEqual(["m7"]);
  });

  it("without `remember` nothing is stored (the behaviour before)", async () => {
    await findMemberDuplicates(mine, ME, { now: TODAY });
    expect(localStorage.getItem(KEY)).toBeNull();
  });
});

describe("the memory itself (pure)", () => {
  it("holds numbers only, per member, and today's India day", async () => {
    await findMemberDuplicates(mine, ME, { remember: true, now: TODAY });
    const raw = localStorage.getItem(KEY)!;
    const m = JSON.parse(raw);
    expect(Object.keys(m).sort()).toEqual(["dupPhones", "lastFullScanDay", "phones", "v"]);
    expect(m.lastFullScanDay).toBe("2027-01-02");
    expect(m.phones).toHaveLength(45);
    expect(m.dupPhones.sort()).toEqual([phone(30), phone(7)].sort());
    expect(raw).not.toContain("ravi");
    expect(raw).not.toContain("m7");
    expect(localStorage.getItem(duplicateScanMemoryKey("someone-else"))).toBeNull();
  });

  it("uses the local day, not the UTC day", () => {
    // 00:30 on 2 Jan local is still 1 Jan in UTC for India; the local helper must say 2 Jan.
    expect(scanDay(new Date(2027, 0, 2, 0, 30))).toBe("2027-01-02");
  });

  it("plans: new and known-duplicate numbers only, and drops numbers that left the list", () => {
    const memory = { v: DUPLICATE_SCAN_MEMORY_VERSION, lastFullScanDay: "2027-01-02", phones: ["a", "b", "c", "gone"], dupPhones: ["b", "gone"] } as const;
    const plan = planDuplicateScan(["a", "b", "c", "d"], { ...memory, phones: [...memory.phones], dupPhones: [...memory.dupPhones] }, "2027-01-02");
    expect(plan).toEqual({ full: false, query: ["b", "d"] });
    const next = nextDuplicateScanMemory(plan, ["a", "b", "c", "d"], { ...memory, phones: [...memory.phones], dupPhones: [...memory.dupPhones] }, "2027-01-02", ["d"]);
    expect(next).toEqual({ v: DUPLICATE_SCAN_MEMORY_VERSION, lastFullScanDay: "2027-01-02", phones: ["a", "b", "c", "d"], dupPhones: ["d"] });
    expect(planDuplicateScan(["a"], null, "2027-01-02")).toEqual({ full: true, query: ["a"] });
  });
});
