import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/** 2026-12-26: Firestore's own store on the device answers first, with whatever other pages happened to read. Profit was shown from that. */
type Snap = { empty: boolean; metadata: { fromCache: boolean }; docs: { id: string; data: () => object }[]; docChanges: () => object[] };
const h = vi.hoisted(() => ({ say: new Map<string, (s: unknown) => void>() }));
vi.mock("@/services/firebase", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  collection: (_: unknown, name: string) => name,
  onSnapshot: (name: string, _: unknown, next: (s: unknown) => void) => { h.say.set(name, next); return () => h.say.delete(name); },
}));
const { useProfitRecords } = await import("@/hooks/useProfitRecords");

const NAMES = ["users", "leads", "work_assignments", "expenses", "other_income", "payroll_lines"];
const snap = (n: number, fromCache: boolean): Snap => {
  const docs = Array.from({ length: n }, (_, i) => ({ id: `d${i}`, data: () => ({ amount: 100 }) }));
  return { empty: n === 0, metadata: { fromCache }, docs, docChanges: () => docs };
};
const say = (name: string, n: number, fromCache = false) => act(() => h.say.get(name)!(snap(n, fromCache)));

beforeEach(() => { vi.useFakeTimers(); vi.spyOn(navigator, "onLine", "get").mockReturnValue(true); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

it("a part of the book out of the device's own store is no answer; the server's is", () => {
  const { result } = renderHook(() => useProfitRecords());
  for (const name of NAMES) say(name, 2, true);
  expect(result.current.records).toBeNull();
  for (const name of NAMES) say(name, 5);
  expect(result.current.records!.expenses).toHaveLength(5);
  say("expenses", 6, true); // written here a moment ago, not confirmed yet
  expect(result.current.records!.expenses).toHaveLength(6);
});

it("nothing after a while is said, and what comes later still counts", () => {
  const { result } = renderHook(() => useProfitRecords());
  for (const name of NAMES.slice(1)) say(name, 1);
  expect(result.current.trouble).toBe(false);
  act(() => { vi.advanceTimersByTime(26_000); });
  expect(result.current).toMatchObject({ trouble: true, records: null });
  say("users", 1);
  expect(result.current.trouble).toBe(false); expect(result.current.records).not.toBeNull();
});

it("without internet it says so at once", () => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const { result } = renderHook(() => useProfitRecords());
  act(() => { vi.advanceTimersByTime(1); });
  expect(result.current.trouble).toBe(true);
});
