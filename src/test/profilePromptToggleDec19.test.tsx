import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { needsProfilePrompt } from "@/utils/profileCompletion";
import ProfilePromptToggle from "@/components/team/ProfilePromptToggle";
import type { AppUser } from "@/types";

const member = (extra: Partial<AppUser> = {}) =>
  ({ uid: "u1", name: "A", email: "a@x.com", role: "sales_member", ...extra }) as AppUser;

describe("profile prompt switch (2026-12-19)", () => {
  it("asks by default and when ON", () => {
    expect(needsProfilePrompt(member())).toBe(true);
    expect(needsProfilePrompt(member({ profilePromptEnabled: true }))).toBe(true);
  });
  it("never asks a member the admin switched OFF, for every asked role", () => {
    for (const role of ["sales_member", "tech_member", "tech_team_leader"] as const) {
      expect(needsProfilePrompt(member({ role, profilePromptEnabled: false }))).toBe(false);
    }
  });
  it("toggle shows its state and flips on click", () => {
    const onChange = vi.fn();
    const { rerender } = render(<ProfilePromptToggle value={true} onChange={onChange} />);
    expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("switch"));
    expect(onChange).toHaveBeenCalledWith(false);
    rerender(<ProfilePromptToggle value={false} onChange={onChange} />);
    expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("false");
    expect(screen.getByText(/never asked/i)).toBeTruthy();
  });
});
