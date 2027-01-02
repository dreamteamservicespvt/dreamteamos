/**
 * A sales login downloads the leads first, the orders right after (2027-01-02, owner: "sales login
 * must be very fast").
 *
 * `useMyOrdersSync` used to open its listener in the same instant as the leads', so a cold phone
 * downloaded ~3,000 leads and ~3,000 orders at once while the Dashboard needed only the leads. Now the
 * orders start at the first of: the leads' first answer, `ORDERS_START_FALLBACK_MS`, or a screen that
 * reads orders (`useMyOrders`). Proven here on the in-memory Firestore: nothing is read before then,
 * `loading` stays true while waiting (no screen shows "no orders"), each trigger starts it, and other
 * roles never get the listener.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";

vi.mock("firebase/firestore", async () => await import("./memoryFirestore"));
vi.mock("@/services/firebase", () => ({ db: {} }));

const mem = await import("./memoryFirestore");
const fs = await import("firebase/firestore");
const { useMyOrdersSync, useMyOrders, ORDERS_START_FALLBACK_MS } = await import("@/hooks/useMyOrders");
const { useAuthStore } = await import("@/store/authStore");
const { useSalesLeadsStore } = await import("@/store/salesLeadsStore");
const { useSalesOrdersStore } = await import("@/store/salesOrdersStore");

const UID = "member-1";
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));

beforeEach(() => {
  mem.__reset();
  useSalesLeadsStore.getState().reset();
  useSalesOrdersStore.getState().reset();
  useAuthStore.setState({ user: { uid: UID, role: "sales_member", name: "Kusuma" } as never });
  for (let i = 1; i <= 3; i++) mem.__seed(`orders/o${i}`, { soldBy: UID, status: "unassigned" });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  useAuthStore.setState({ user: null });
});

describe("the orders listener waits for the leads", () => {
  it("reads nothing and stays loading until the leads answer, then loads", async () => {
    const spy = vi.spyOn(fs, "onSnapshot");
    renderHook(() => useMyOrdersSync());
    await tick();
    expect(spy).not.toHaveBeenCalled();
    expect(useSalesOrdersStore.getState().loading).toBe(true);
    expect(useSalesOrdersStore.getState().orders).toEqual([]);

    act(() => useSalesLeadsStore.getState().setLeads(UID, []));
    await waitFor(() => expect(useSalesOrdersStore.getState().loading).toBe(false));
    expect(useSalesOrdersStore.getState().orders.map((o) => o.id).sort()).toEqual(["o1", "o2", "o3"]);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("does not take another login's leads as the signal", async () => {
    const spy = vi.spyOn(fs, "onSnapshot");
    useSalesLeadsStore.getState().setLeads("someone-else", []);
    renderHook(() => useMyOrdersSync());
    await tick();
    expect(spy).not.toHaveBeenCalled();
  });

  it("starts at once when a screen that reads orders is mounted", async () => {
    const { result } = renderHook(() => { useMyOrdersSync(); return useMyOrders(); });
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.orders).toHaveLength(3);
    expect(useSalesLeadsStore.getState().loading).toBe(true); // the leads never answered
  });

  it("a screen mounted later still starts a waiting listener", async () => {
    renderHook(() => useMyOrdersSync());
    await tick();
    expect(useSalesOrdersStore.getState().loading).toBe(true);
    const page = renderHook(() => useMyOrders());
    await waitFor(() => expect(page.result.current.loading).toBe(false));
    expect(page.result.current.orders).toHaveLength(3);
    page.unmount();
    expect(useSalesOrdersStore.getState().demand).toBe(0);
  });

  it("starts by itself after the fallback time", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const spy = vi.spyOn(fs, "onSnapshot");
    renderHook(() => useMyOrdersSync());
    act(() => { vi.advanceTimersByTime(ORDERS_START_FALLBACK_MS - 1); });
    expect(spy).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1); });
    expect(spy).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
    await waitFor(() => expect(useSalesOrdersStore.getState().loading).toBe(false));
  });

  it("opens one listener only, however many triggers fire", async () => {
    const spy = vi.spyOn(fs, "onSnapshot");
    renderHook(() => { useMyOrdersSync(); useMyOrders(); useMyOrders(); });
    act(() => useSalesLeadsStore.getState().setLeads(UID, []));
    await waitFor(() => expect(useSalesOrdersStore.getState().loading).toBe(false));
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("other roles never open the orders listener", async () => {
    useAuthStore.setState({ user: { uid: UID, role: "tech_member", name: "Ravi" } as never });
    const spy = vi.spyOn(fs, "onSnapshot");
    renderHook(() => { useMyOrdersSync(); return useMyOrders(); });
    act(() => useSalesLeadsStore.getState().setLeads(UID, []));
    await tick();
    expect(spy).not.toHaveBeenCalled();
    expect(useSalesOrdersStore.getState().loading).toBe(true);
  });
});
