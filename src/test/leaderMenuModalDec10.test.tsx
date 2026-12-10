import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const updateDoc = vi.fn(async () => {});
vi.mock("firebase/firestore", () => ({ doc: (_db: unknown, c: string, id: string) => `${c}/${id}`, updateDoc: (...a: unknown[]) => updateDoc(...(a as [])), serverTimestamp: () => "ts" }));
vi.mock("@/services/firebase", () => ({ db: {} }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

import LeaderMenuModal from "@/components/team/LeaderMenuModal";
import type { AppUser } from "@/types";

const member = (menuAccess?: string[]) => ({ uid: "L1", name: "Ravi", role: "tech_team_leader", menuAccess } as unknown as AppUser);

describe("LeaderMenuModal", () => {
  it("starts with the leader's switches and saves the new list in menu order", async () => {
    const onSaved = vi.fn();
    render(<LeaderMenuModal member={member(["/team-leader/orders", "/team-leader/work-assign", "/daily-ops"])} onClose={() => {}} onSaved={onSaved} />);
    expect(document.querySelector(`[data-test="menu-switch-/team-leader/orders"]`)!.getAttribute("data-state")).toBe("checked");
    expect(document.querySelector(`[data-test="menu-switch-/smm"]`)!.getAttribute("data-state")).toBe("unchecked");
    fireEvent.click(document.querySelector(`[data-test="menu-switch-/smm"]`)!);
    fireEvent.click(document.querySelector(`[data-test="menu-switch-/daily-ops"]`)!);
    fireEvent.click(document.querySelector(`[data-test="leader-menu-save"]`)!);
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(onSaved.mock.calls[0][0]).toEqual(["/team-leader/orders", "/smm", "/team-leader/work-assign"]);
    expect(updateDoc).toHaveBeenCalledWith("users/L1", expect.objectContaining({ menuAccess: ["/team-leader/orders", "/smm", "/team-leader/work-assign"] }));
  });

  it("a leader with no list (made before the switch) shows every switch on", () => {
    render(<LeaderMenuModal member={member(undefined)} onClose={() => {}} onSaved={() => {}} />);
    expect(document.querySelector(`[data-test="menu-switch-/team-leader/ai-accounts"]`)!.getAttribute("data-state")).toBe("checked");
  });
});
