/**
 * The session listeners keep unchanged rows (2027-01-02, performance audit).
 *
 * `useMyLeadsSync` / `useMyOrdersSync` used to rebuild every lead / order object on every snapshot, so
 * one saved note re-ran every memo over a member's ~3,000 leads. Now a snapshot after the first only
 * rebuilds what `docChanges()` names (utils/snapshotList). Proven here on the in-memory Firestore:
 * an unchanged lead keeps the SAME object, a changed / added / removed one is handled, the list is
 * always equal (content AND order) to a full rebuild, and a write the query does not see keeps the
 * very same array.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";

vi.mock("firebase/firestore", async () => await import("./memoryFirestore"));
vi.mock("@/services/firebase", () => ({ db: {} }));

const mem = await import("./memoryFirestore");
const { listFromSnapshot } = await import("@/utils/snapshotList");
const { useMyLeadsSync } = await import("@/hooks/useMyLeads");
const { useMyOrdersSync } = await import("@/hooks/useMyOrders");
const { useAuthStore } = await import("@/store/authStore");
const { useSalesLeadsStore } = await import("@/store/salesLeadsStore");
const { useSalesOrdersStore } = await import("@/store/salesOrdersStore");

const UID = "member-1";

/** What the old code produced: a full rebuild from a fresh read of the same query. */
async function fullRebuild(col: string, field: string) {
  const snap = await mem.getDocs(mem.query(mem.collection(null, col), mem.where(field, "==", UID)));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as object) }));
}

beforeEach(() => {
  mem.__reset();
  useSalesLeadsStore.getState().reset();
  useSalesOrdersStore.getState().reset();
  useAuthStore.setState({ user: { uid: UID, role: "sales_member", name: "Kusuma" } as never });
});
afterEach(() => {
  cleanup();
  useAuthStore.setState({ user: null });
});

describe("listFromSnapshot (pure)", () => {
  const build = (d: { id: string; v: number }) => ({ id: d.id, v: d.v });
  const snap = (docs: { id: string; v: number }[], changed: { type: string; id: string }[]) => ({
    docs,
    docChanges: () => changed.map((c) => ({ type: c.type, doc: { id: c.id } })),
  });

  it("builds the first snapshot normally", () => {
    const out = listFromSnapshot(null, snap([{ id: "a", v: 1 }, { id: "b", v: 2 }], []), build);
    expect(out).toEqual([{ id: "a", v: 1 }, { id: "b", v: 2 }]);
  });

  it("keeps unchanged objects, rebuilds changed ones, follows the snapshot's order", () => {
    const first = listFromSnapshot(null, snap([{ id: "a", v: 1 }, { id: "b", v: 2 }, { id: "c", v: 3 }], []), build);
    const next = listFromSnapshot(first, snap(
      [{ id: "c", v: 3 }, { id: "a", v: 9 }, { id: "d", v: 4 }],
      [{ type: "modified", id: "a" }, { type: "added", id: "d" }, { type: "removed", id: "b" }],
    ), build);
    expect(next).toEqual([{ id: "c", v: 3 }, { id: "a", v: 9 }, { id: "d", v: 4 }]);
    expect(next[0]).toBe(first[2]);
    expect(next[1]).not.toBe(first[0]);
  });

  it("returns the previous array when nothing changed", () => {
    const first = listFromSnapshot(null, snap([{ id: "a", v: 1 }], []), build);
    expect(listFromSnapshot(first, snap([{ id: "a", v: 1 }], []), build)).toBe(first);
  });

  it("rebuilds a document it has no object for, even if no change names it", () => {
    const first = listFromSnapshot(null, snap([{ id: "a", v: 1 }], []), build);
    const next = listFromSnapshot(first, snap([{ id: "a", v: 1 }, { id: "z", v: 5 }], []), build);
    expect(next).toEqual([{ id: "a", v: 1 }, { id: "z", v: 5 }]);
  });
});

describe("useMyLeadsSync on the in-memory Firestore", () => {
  it("keeps the same object for every lead that did not change, and always equals a full rebuild", async () => {
    for (let i = 1; i <= 5; i++) mem.__seed(`leads/L${i}`, { assignedTo: UID, phone: `9000000${i}`, status: "not_called" });
    mem.__seed("leads/OTHER", { assignedTo: "someone-else", status: "not_called" });

    renderHook(() => useMyLeadsSync());
    await waitFor(() => expect(useSalesLeadsStore.getState().loading).toBe(false));
    const first = useSalesLeadsStore.getState().leads;
    expect(first).toEqual(await fullRebuild("leads", "assignedTo"));
    expect(first).toHaveLength(5);

    // One lead changes: only that object is new.
    await mem.updateDoc(mem.doc(null, "leads/L3"), { status: "answered" });
    await waitFor(() => expect(useSalesLeadsStore.getState().leads).not.toBe(first));
    const second = useSalesLeadsStore.getState().leads;
    expect(second).toEqual(await fullRebuild("leads", "assignedTo"));
    const byId = (list: typeof first) => new Map(list.map((l) => [l.id, l]));
    const a = byId(first), b = byId(second);
    for (const id of ["L1", "L2", "L4", "L5"]) expect(b.get(id)).toBe(a.get(id));
    expect(b.get("L3")).not.toBe(a.get("L3"));
    expect(b.get("L3")?.status).toBe("answered");

    // Added and removed.
    await mem.setDoc(mem.doc(null, "leads/L6"), { assignedTo: UID, status: "not_called" });
    await mem.deleteDoc(mem.doc(null, "leads/L1"));
    await waitFor(() => expect(useSalesLeadsStore.getState().leads.map((l) => l.id)).toEqual(["L2", "L3", "L4", "L5", "L6"]));
    const third = useSalesLeadsStore.getState().leads;
    expect(third).toEqual(await fullRebuild("leads", "assignedTo"));
    expect(byId(third).get("L2")).toBe(a.get("L2"));

    // A lead leaving the member's query (handed to a colleague) drops out; the rest are untouched.
    await mem.updateDoc(mem.doc(null, "leads/L4"), { assignedTo: "someone-else" });
    await waitFor(() => expect(useSalesLeadsStore.getState().leads.map((l) => l.id)).toEqual(["L2", "L3", "L5", "L6"]));
    const fourth = useSalesLeadsStore.getState().leads;
    expect(fourth).toEqual(await fullRebuild("leads", "assignedTo"));
    expect(byId(fourth).get("L5")).toBe(a.get("L5"));

    // A write this query does not see: the store keeps the very same array.
    await mem.updateDoc(mem.doc(null, "leads/OTHER"), { status: "answered" });
    await new Promise((r) => setTimeout(r, 10));
    expect(useSalesLeadsStore.getState().leads).toBe(fourth);
  });
});

describe("useMyOrdersSync on the in-memory Firestore", () => {
  it("keeps unchanged orders and equals a full rebuild", async () => {
    for (let i = 1; i <= 3; i++) mem.__seed(`orders/o${i}`, { soldBy: UID, status: "unassigned", amount: i * 1000 });
    // The orders listener starts once the leads have answered (ordersAfterLeadsJan02.test.tsx).
    useSalesLeadsStore.getState().setLeads(UID, []);

    renderHook(() => useMyOrdersSync());
    await waitFor(() => expect(useSalesOrdersStore.getState().loading).toBe(false));
    const first = useSalesOrdersStore.getState().orders;
    expect(first).toEqual(await fullRebuild("orders", "soldBy"));

    await mem.updateDoc(mem.doc(null, "orders/o2"), { status: "assigned" });
    await waitFor(() => expect(useSalesOrdersStore.getState().orders).not.toBe(first));
    const second = useSalesOrdersStore.getState().orders;
    expect(second).toEqual(await fullRebuild("orders", "soldBy"));
    expect(second[0]).toBe(first[0]);
    expect(second[2]).toBe(first[2]);
    expect(second[1]).not.toBe(first[1]);
  });
});
