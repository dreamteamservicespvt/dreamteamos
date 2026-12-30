import { describe, it, expect } from "vitest";
import { getNavItems, defaultRouteForUser, navPathsOf, leaderSwitchableItems } from "@/utils/roleHelpers";
import { leaderPathBlocked, leaderMenuAllows, LEADER_DEFAULT_MENU } from "@/utils/leaderMenu";

const leader = (menuAccess?: string[]) => ({ role: "tech_team_leader" as const, externalCreator: false, menuAccess });
const paths = (items: { path?: string }[]) => items.map((i) => i.path);
const ALL = { invoiceBuilder: true, dailyOps: true };

describe("Tech Team Leader menu switches (2026-12-10)", () => {
  it("a new leader sees only Orders, Work Assign, Daily Operations + Late Work, Daily Reports and My Profile", () => {
    expect(paths(getNavItems("tech_team_leader", leader([...LEADER_DEFAULT_MENU]), ALL))).toEqual([
      "/team-leader/orders", "/team-leader/work-assign", "/late-work", "/daily-ops", "/daily-reports", "/team-leader/profile",
    ]);
  });

  it("a leader created before the switch (no list) keeps the whole menu", () => {
    expect(getNavItems("tech_team_leader", leader(undefined), ALL).length).toBe(getNavItems("tech_team_leader", null, ALL).length);
    expect(leaderPathBlocked(leader(undefined), "/smm", navPathsOf("tech_team_leader"))).toBe(false);
  });

  it("switching an item on shows it; off hides it again", () => {
    const on = getNavItems("tech_team_leader", leader([...LEADER_DEFAULT_MENU, "/team-leader/attendance"]), ALL);
    expect(paths(on)).toContain("/team-leader/attendance");
    expect(paths(getNavItems("tech_team_leader", leader([...LEADER_DEFAULT_MENU]), ALL))).not.toContain("/team-leader/attendance");
  });

  it("other switches still apply (Daily Ops needs full-time even when on)", () => {
    expect(paths(getNavItems("tech_team_leader", leader([...LEADER_DEFAULT_MENU]), { dailyOps: false }))).not.toContain("/daily-ops");
  });

  it("a switched-off page is closed by URL, sub-pages included; allowed and non-menu pages are not", () => {
    const u = leader([...LEADER_DEFAULT_MENU]);
    const menu = navPathsOf("tech_team_leader");
    expect(leaderPathBlocked(u, "/smm", menu)).toBe(true);
    expect(leaderPathBlocked(u, "/smm/control", menu)).toBe(true);
    expect(leaderPathBlocked(u, "/SMM/", menu)).toBe(true);
    expect(leaderPathBlocked(u, "/%73mm", menu)).toBe(true);
    expect(leaderPathBlocked(u, "/dev-os/profile", menu)).toBe(true);
    expect(leaderPathBlocked(u, "/team-leader/agreements", menu)).toBe(true);
    expect(leaderPathBlocked(u, "/team-leader/work-assign/abc", menu)).toBe(false);
    expect(leaderPathBlocked(u, "/team-leader/profile", menu)).toBe(false);
    expect(leaderPathBlocked(u, "/team-leader/chat-unknown", menu)).toBe(false);
  });

  it("other roles are never affected", () => {
    const admin = { role: "tech_admin", menuAccess: [] as string[] };
    expect(leaderMenuAllows(admin, "/smm")).toBe(true);
    expect(leaderPathBlocked(admin, "/smm", navPathsOf("tech_admin"))).toBe(false);
  });

  it("lands on Work Assign, or the first page on when Work Assign is off", () => {
    expect(defaultRouteForUser(leader([...LEADER_DEFAULT_MENU]))).toBe("/team-leader/work-assign");
    expect(defaultRouteForUser(leader(["/team-leader/orders"]))).toBe("/team-leader/orders");
    expect(defaultRouteForUser(leader([]))).toBe("/team-leader/profile");
  });

  it("the switch list is every item but My Profile", () => {
    const list = paths(leaderSwitchableItems());
    expect(list).not.toContain("/team-leader/profile");
    expect(list).toEqual(expect.arrayContaining([...LEADER_DEFAULT_MENU, "/smm", "/team-leader/ai-accounts"]));
  });
});
