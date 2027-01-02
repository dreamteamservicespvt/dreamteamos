/**
 * One shared team-leads listener (2027-01-02, read-quota audit): `subscribeTeamLeads` keeps one listener per exact
 * member-id list for every page that asks, keeps it 2 minutes after the last page left, keeps the objects of unchanged
 * leads, and still gives each page the same leads in the same order as its own listener did. In-memory Firestore.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as mem from "./memoryFirestore";

vi.mock("@/services/firebase", () => ({ db: {} }));
/** How many Firestore listeners were opened. */
let opened = 0;
vi.mock("firebase/firestore", async () => {
  const real = await import("./memoryFirestore");
  return { ...real, onSnapshot: (...args: Parameters<typeof real.onSnapshot>) => { opened++; return real.onSnapshot(...args); } };
});

import { subscribeTeamLeads, TEAM_LEADS_LINGER_MS } from "@/services/teamLeads";

const flush = () => new Promise<void>((r) => setTimeout(r, 0));
/*
  The shared listeners live in the module for the whole file, so each test uses its own member ids (a key of
  its own): a listener left waiting by one test is never found by the next.
*/
let ids12: string[] = [];
let testNo = 0;

beforeEach(() => {
  mem.__reset();
  opened = 0;
  testNo++;
  ids12 = Array.from({ length: 12 }, (_, i) => `t${testNo}m${String(i).padStart(2, "0")}`);
  ids12.forEach((m, i) => mem.__seed(`leads/L${String(i).padStart(2, "0")}`, { assignedTo: m, status: "not_called" }));
  mem.__seed("leads/other", { assignedTo: "someone-else", status: "answered" });
});
afterEach(() => { vi.useRealTimers(); });

describe("subscribeTeamLeads — one shared listener per team", () => {
  it("opens one listener per chunk of 10 for every page of the same team, and all get the same leads in order", async () => {
    const a: unknown[][] = [], b: unknown[][] = [];
    const stopA = subscribeTeamLeads(ids12, (l) => a.push(l));
    await flush();
    expect(opened).toBe(2); // 12 ids → two `in` groups
    const stopB = subscribeTeamLeads(ids12, (l) => b.push(l));
    await flush();
    expect(opened).toBe(2); // the second page re-uses them
    const idsOf = (l: unknown[]) => (l as { id: string }[]).map((x) => x.id);
    expect(idsOf(a[a.length - 1])).toEqual(ids12.map((_, i) => `L${String(i).padStart(2, "0")}`));
    expect(b[b.length - 1]).toBe(a[a.length - 1]);
    stopA(); stopB();
  });

  it("keeps the object of an unchanged lead, and gives the changed one anew", async () => {
    const got: { id: string; status: string }[][] = [];
    const stop = subscribeTeamLeads(ids12, (l) => got.push(l as never));
    await flush();
    const first = got[got.length - 1];
    await mem.updateDoc(mem.doc(null, "leads/L03"), { status: "answered" });
    await flush();
    const second = got[got.length - 1];
    expect(second).not.toBe(first);
    expect(second.find((l) => l.id === "L03")).toMatchObject({ status: "answered" });
    expect(second.find((l) => l.id === "L03")).not.toBe(first.find((l) => l.id === "L03"));
    expect(second.find((l) => l.id === "L00")).toBe(first.find((l) => l.id === "L00"));
    expect(second.find((l) => l.id === "L11")).toBe(first.find((l) => l.id === "L11"));
    // A removed lead leaves; an added one arrives.
    await mem.deleteDoc(mem.doc(null, "leads/L05"));
    mem.__seed("leads/L99", { assignedTo: ids12[5], status: "not_called" });
    await flush();
    const third = got[got.length - 1].map((l) => l.id);
    expect(third).not.toContain("L05");
    expect(third).toContain("L99");
    stop();
  });

  it("stays open 2 minutes after the last page left, then closes", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const stop1 = subscribeTeamLeads(ids12.slice(0, 3), () => undefined);
    await Promise.resolve(); await Promise.resolve();
    stop1();
    expect(opened).toBe(1);
    vi.advanceTimersByTime(TEAM_LEADS_LINGER_MS - 1000);
    const seen: unknown[][] = [];
    const stop2 = subscribeTeamLeads(ids12.slice(0, 3), (l) => seen.push(l));
    await Promise.resolve(); await Promise.resolve();
    expect(opened).toBe(1); // back within the 2 minutes: no new read
    expect(seen).toHaveLength(1);
    expect((seen[0] as { id: string }[]).map((l) => l.id)).toEqual(["L00", "L01", "L02"]);
    stop2();
    vi.advanceTimersByTime(TEAM_LEADS_LINGER_MS + 1);
    const stop3 = subscribeTeamLeads(ids12.slice(0, 3), () => undefined);
    expect(opened).toBe(2); // closed after the wait: a later page opens a fresh one
    stop3();
    vi.advanceTimersByTime(TEAM_LEADS_LINGER_MS + 1);
  });

  it("a different list of members gets its own listener; an empty list answers [] at once", async () => {
    const stopA = subscribeTeamLeads(ids12.slice(0, 2), () => undefined);
    const stopB = subscribeTeamLeads(ids12.slice(0, 1), () => undefined);
    expect(opened).toBe(2);
    let empty: unknown[] | null = null;
    subscribeTeamLeads([], (l) => { empty = l; })();
    expect(empty).toEqual([]);
    stopA(); stopB();
  });

  it("a failed read still answers (empty) and is never handed to a later page", async () => {
    mem.__failReads("leads");
    const got: unknown[][] = [];
    const stop = subscribeTeamLeads(ids12.slice(0, 4), (l) => got.push(l));
    await flush();
    expect(got[got.length - 1]).toEqual([]);
    expect(opened).toBe(1);
    const stop2 = subscribeTeamLeads(ids12.slice(0, 4), () => undefined);
    expect(opened).toBe(2); // a fresh listener, as a page opened later always had
    stop(); stop2();
  });
});
