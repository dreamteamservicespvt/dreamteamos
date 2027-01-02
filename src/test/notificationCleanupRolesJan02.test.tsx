/**
 * The 90-day notification clean-up stays off the sales side's phones (2027-01-02, owner: "sales
 * login must be very fast").
 *
 * It ran 30 s after ANY sign-in, so the day's first app — often a salesperson's phone — did up to
 * 2,000 reads and deletes while loading its leads. Now only non-sales staff roles run it
 * (`mayRunNotificationCleanup`), and only once the browser is idle after the same 30 s
 * (`requestIdleCallback`, a plain timeout where there is none). The sweep itself and its daily claim
 * are unchanged (notificationRowsOct13.test.tsx).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";

const cleanupMock = vi.fn(async () => 0);
vi.mock("@/services/notificationCleanup", () => ({
  CLEANUP_DELAY_MS: 30_000,
  CLEANUP_IDLE_TIMEOUT_MS: 10_000,
  CLEANUP_IDLE_FALLBACK_MS: 2_000,
  cleanUpOldNotificationsOnOpen: (...a: unknown[]) => cleanupMock(...(a as [])),
}));
vi.mock("@/services/notificationInbox", () => ({
  watchInboxState: () => () => {},
  watchNotifications: () => () => {},
  clearNotifications: vi.fn(), dismissNotification: vi.fn(), markAllNotificationsRead: vi.fn(),
  markNotificationRead: vi.fn(), markNotificationUnread: vi.fn(), undoClearNotifications: vi.fn(),
  undoDismissNotification: vi.fn(),
}));
vi.mock("@/utils/audio", () => ({ playNotificationSound: vi.fn() }));

const { useNotifications } = await import("@/hooks/useNotifications");
const { useAuthStore } = await import("@/store/authStore");
const { mayRunNotificationCleanup } = await import("@/utils/notificationInbox");

const signIn = (role: string, extra: Record<string, unknown> = {}) =>
  useAuthStore.setState({ user: { uid: "u1", role, name: "Someone", ...extra } as never });

const w = window as unknown as { requestIdleCallback?: unknown; cancelIdleCallback?: unknown };

beforeEach(() => {
  vi.useFakeTimers();
  cleanupMock.mockClear();
  delete w.requestIdleCallback;
  delete w.cancelIdleCallback;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  delete w.requestIdleCallback;
  delete w.cancelIdleCallback;
  useAuthStore.setState({ user: null });
});

describe("mayRunNotificationCleanup (pure)", () => {
  it("lets the non-sales staff roles sweep, never the sales side or an outsider", () => {
    for (const r of ["main_admin", "tech_admin", "accounts_admin", "tech_team_leader", "tech_member"]) {
      expect(mayRunNotificationCleanup(r)).toBe(true);
    }
    expect(mayRunNotificationCleanup("sales_member")).toBe(false);
    expect(mayRunNotificationCleanup("sales_admin")).toBe(false);
    expect(mayRunNotificationCleanup("tech_member", true)).toBe(false);
    expect(mayRunNotificationCleanup(null)).toBe(false);
    expect(mayRunNotificationCleanup(undefined)).toBe(false);
  });
});

describe("the bell starts the clean-up", () => {
  it("never on a sales member's or sales admin's app", () => {
    for (const role of ["sales_member", "sales_admin"]) {
      signIn(role);
      const h = renderHook(() => useNotifications());
      act(() => { vi.advanceTimersByTime(120_000); });
      h.unmount();
    }
    expect(cleanupMock).not.toHaveBeenCalled();
  });

  it("on an admin's app: after 30 s, when the browser is idle", () => {
    const idleCalls: Array<{ cb: () => void; opts: unknown }> = [];
    w.requestIdleCallback = (cb: () => void, opts: unknown) => { idleCalls.push({ cb, opts }); return 7; };
    w.cancelIdleCallback = vi.fn();
    signIn("tech_admin");
    renderHook(() => useNotifications());
    act(() => { vi.advanceTimersByTime(29_999); });
    expect(idleCalls).toHaveLength(0);
    act(() => { vi.advanceTimersByTime(1); });
    expect(idleCalls).toHaveLength(1);
    expect(idleCalls[0].opts).toEqual({ timeout: 10_000 });
    expect(cleanupMock).not.toHaveBeenCalled(); // not before the browser is idle
    act(() => idleCalls[0].cb());
    expect(cleanupMock).toHaveBeenCalledTimes(1);
    expect(cleanupMock).toHaveBeenCalledWith("u1");
  });

  it("without requestIdleCallback (Safari): a short plain wait after the 30 s", () => {
    signIn("main_admin");
    renderHook(() => useNotifications());
    act(() => { vi.advanceTimersByTime(30_000 + 1_999); });
    expect(cleanupMock).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1); });
    expect(cleanupMock).toHaveBeenCalledTimes(1);
  });

  it("a waiting idle callback is cancelled when the person leaves", () => {
    w.requestIdleCallback = () => 42;
    const cancel = vi.fn();
    w.cancelIdleCallback = cancel;
    signIn("accounts_admin");
    const h = renderHook(() => useNotifications());
    act(() => { vi.advanceTimersByTime(30_000); });
    h.unmount();
    expect(cancel).toHaveBeenCalledWith(42);
    expect(cleanupMock).not.toHaveBeenCalled();
  });

  it("never for an external creator", () => {
    signIn("tech_member", { externalCreator: true });
    renderHook(() => useNotifications());
    act(() => { vi.advanceTimersByTime(120_000); });
    expect(cleanupMock).not.toHaveBeenCalled();
  });
});
