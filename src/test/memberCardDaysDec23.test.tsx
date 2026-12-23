import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppUser, WorkAssignment } from "@/types";

vi.mock("@/hooks/useToday", () => ({ useToday: () => "2026-12-23" }));
const { default: MemberWorkloadCard } = await import("@/components/work/MemberWorkloadCard");

/** The arrow on a member's card (owner, 2026-12-23): ads date by date, a tick when handed in, a cross when not. */
const job = (id: string, date: string, status: WorkAssignment["status"]) =>
  ({ id, date, status, businessName: `Shop ${id}` } as WorkAssignment);
const member = { uid: "m1", name: "Ravi", role: "tech_member" } as AppUser;
const jobs = [job("a", "2026-12-23", "completed"), job("b", "2026-12-23", "assigned"), job("c", "2026-12-22", "verified")];

afterEach(cleanup);

describe("the member card", () => {
  it("counts only what is not handed in, and says what waits for approval", () => {
    render(<MemberWorkloadCard member={member} assignments={jobs} onOpen={vi.fn()} />);
    expect(screen.getByText("1 pending")).toBeTruthy();
    expect(screen.getByText(/1 to verify/)).toBeTruthy();
  });

  it("opens the date-wise list under the arrow without opening the page", () => {
    const onOpen = vi.fn();
    const { container } = render(<MemberWorkloadCard member={member} assignments={jobs} onOpen={onOpen} />);
    fireEvent.click(screen.getByLabelText("Show Ravi's ads by date"));
    expect(onOpen).not.toHaveBeenCalled();
    const list = within(container.querySelector("[data-test=assigned-days]") as HTMLElement);
    expect(list.getByText("Today · 23 Dec")).toBeTruthy();
    expect(list.getByText("Yesterday · 22 Dec")).toBeTruthy();
    expect(list.getByText("1 of 2 done")).toBeTruthy();
    expect(list.getAllByLabelText("Completed")).toHaveLength(2);
    expect(list.getAllByLabelText("Not completed")).toHaveLength(1);
    fireEvent.click(screen.getByLabelText("Hide Ravi's ads by date"));
    expect(container.querySelector("[data-test=assigned-days]")).toBeNull();
  });
});
