import { describe, it, expect } from "vitest";
import { leaderSeesPay, LEADER_PAY_TOKEN, leaderPathBlocked } from "@/utils/leaderMenu";

describe("leader attendance salary choice (2026-12-16)", () => {
  it("old leader with no list keeps the full view", () => {
    expect(leaderSeesPay({ role: "tech_team_leader" })).toBe(true);
  });
  it("switched leader without the token sees attendance only", () => {
    expect(leaderSeesPay({ role: "tech_team_leader", menuAccess: ["/team-leader/attendance"] })).toBe(false);
  });
  it("switched leader with the token sees salary", () => {
    expect(leaderSeesPay({ role: "tech_team_leader", menuAccess: ["/team-leader/attendance", LEADER_PAY_TOKEN] })).toBe(true);
  });
  it("admins always see it", () => {
    expect(leaderSeesPay({ role: "tech_admin", menuAccess: [] })).toBe(true);
  });
  it("the token never opens a page", () => {
    expect(leaderPathBlocked({ role: "tech_team_leader", menuAccess: [LEADER_PAY_TOKEN] }, "/team-leader/attendance", ["/team-leader/attendance"])).toBe(true);
  });
});
