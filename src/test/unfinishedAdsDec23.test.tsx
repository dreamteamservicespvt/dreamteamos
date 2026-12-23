import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkAssignment } from "@/types";

/**
 * "You did not mark this video complete" (owner, 2026-12-23): after the check-in, once a day, only for ads
 * of an earlier day, and handed in the same way as from My Work.
 */
const state = { checkedIn: true, jobs: [] as Partial<WorkAssignment>[] };
const complete = vi.fn(async () => true);
let push: (() => void) | null = null;

vi.mock("firebase/firestore", () => ({
  collection: (_db: unknown, name: string) => ({ name }),
  query: (ref: { name: string }) => ref,
  where: () => ({}),
  onSnapshot: (ref: { name: string }, next: (snap: unknown) => void) => {
    if (ref.name === "daily_checkins") next({ empty: !state.checkedIn });
    else {
      push = () => next({ docs: state.jobs.map((j) => ({ id: j.id, data: () => j })) });
      push();
    }
    return () => undefined;
  },
}));
vi.mock("@/services/firebase", () => ({ db: {} }));
vi.mock("@/hooks/useCompleteWork", () => ({ useCompleteWork: () => ({ completing: false, complete }) }));
vi.mock("@/components/ai-accounts/useCreditGate", () => ({
  useCreditGate: () => ({ request: (_a: unknown, go: () => Promise<unknown>) => go(), dialog: null }),
}));
vi.mock("@/components/work/useDriveUploadStep", () => ({
  useDriveUploadStep: () => ({ sheet: null, submit: (_a: unknown, run: (saved: () => void) => Promise<boolean>) => run(() => undefined) }),
}));
vi.mock("@/store/authStore", () => ({
  useAuthStore: (select: (s: unknown) => unknown) => select({ user: { uid: "m1", name: "Ravi", role: "tech_member" } }),
}));

const { default: UnfinishedAdsPrompt } = await import("@/components/work/UnfinishedAdsPrompt");
const { __resetPopupsForTests, usePopupStore } = await import("@/store/popupStore");

const job = (id: string, date: string, status: WorkAssignment["status"] = "assigned"): Partial<WorkAssignment> =>
  ({ id, date, status, businessName: `Shop ${id}`, assignedTo: "m1" });
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const title = () => screen.queryByText(/not marked complete/);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-23T10:00:00"));
  localStorage.clear();
  __resetPopupsForTests();
  complete.mockClear();
  state.checkedIn = true;
  state.jobs = [job("old", "2026-12-21"), job("today", "2026-12-23"), job("done", "2026-12-20", "completed")];
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("the unfinished-ads popup", () => {
  it("lists only the open ads of earlier days", async () => {
    render(<UnfinishedAdsPrompt />);
    await wait(4100);
    expect(title()?.textContent).toBe("1 ad is not marked complete");
    expect(screen.getByText("Shop old")).toBeTruthy();
    expect(screen.queryByText("Shop today")).toBeNull();
    expect(screen.queryByText("Shop done")).toBeNull();
  });

  it("stays away before the check-in, and when nothing old is open", async () => {
    state.checkedIn = false;
    const view = render(<UnfinishedAdsPrompt />);
    await wait(60_000);
    expect(title()).toBeNull();
    view.unmount();
    state.checkedIn = true;
    state.jobs = [job("today", "2026-12-23")];
    render(<UnfinishedAdsPrompt />);
    await wait(60_000);
    expect(title()).toBeNull();
  });

  it("Later puts it away for the day; the next day it asks again", async () => {
    const view = render(<UnfinishedAdsPrompt />);
    await wait(4100);
    fireEvent.click(screen.getByText("Later"));
    expect(title()).toBeNull();
    expect(usePopupStore.getState().claims).toHaveLength(0);
    view.unmount();
    const again = render(<UnfinishedAdsPrompt />);
    await wait(60_000);
    expect(title()).toBeNull();
    again.unmount();
    vi.setSystemTime(new Date("2026-12-24T10:00:00"));
    render(<UnfinishedAdsPrompt />);
    await wait(4100);
    expect(title()?.textContent).toBe("2 ads are not marked complete");
  });

  it("waits for another popup to close", async () => {
    const id = usePopupStore.getState().claim("daily_ops");
    render(<UnfinishedAdsPrompt />);
    await wait(20_000);
    expect(title()).toBeNull();
    usePopupStore.getState().release(id);
    await wait(5100);
    expect(title()).toBeTruthy();
  });

  it("Mark complete hands the ad in, and the popup closes itself after the last one", async () => {
    render(<UnfinishedAdsPrompt />);
    await wait(4100);
    await act(async () => { fireEvent.click(screen.getByText("Mark complete")); });
    expect(complete).toHaveBeenCalledTimes(1);
    expect((complete.mock.calls[0] as unknown as [WorkAssignment])[0].id).toBe("old");
    state.jobs = state.jobs.map((j) => (j.id === "old" ? { ...j, status: "completed" as const } : j));
    await act(async () => push?.());
    expect(title()).toBeNull();
    expect(usePopupStore.getState().claims).toHaveLength(0);
  });
});
