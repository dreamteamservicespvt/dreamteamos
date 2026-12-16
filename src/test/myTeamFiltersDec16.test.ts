import { describe, it, expect } from "vitest";
import { filterTeam, teamFilterCounts, teamFiltersFromParams, DEFAULT_TEAM_FILTERS } from "@/utils/teamFilters";
import type { AppUser } from "@/types";

const people = [
  { uid: "a", isActive: true, employmentType: "full_time" as const },
  { uid: "b", employmentType: "part_time" as const },
  { uid: "c", isActive: false },
  { uid: "d", isActive: true, employmentType: "part_time" as const },
] as unknown as AppUser[];
const arr = (uid: string) => (uid === "b" ? "remote" : uid === "d" ? "hybrid" : null);
const ids = (xs: { uid: string }[]) => xs.map((x) => x.uid);

describe("My Team filters (2026-12-16)", () => {
  it("default shows active only (missing isActive = active)", () => {
    expect(ids(filterTeam(people, DEFAULT_TEAM_FILTERS, arr))).toEqual(["a", "b", "d"]);
  });
  it("combines status, type and place", () => {
    expect(ids(filterTeam(people, { status: "active", type: "part_time", place: "remote" }, arr))).toEqual(["b"]);
    expect(ids(filterTeam(people, { status: "inactive", type: "all", place: "all" }, arr))).toEqual(["c"]);
    expect(ids(filterTeam(people, { status: "all", type: "full_time", place: "onsite" }, arr))).toEqual(["a", "c"]);
  });
  it("counts respect the other groups", () => {
    const c = teamFilterCounts(people, { status: "active", type: "part_time", place: "all" }, arr);
    expect(c.status).toEqual({ active: 2, inactive: 0, all: 2 });
    expect(c.type).toEqual({ all: 3, full_time: 1, part_time: 2 });
    expect(c.place).toEqual({ all: 2, onsite: 0, hybrid: 1, remote: 1 });
  });
  it("reads the URL, unknown values fall back", () => {
    expect(teamFiltersFromParams(new URLSearchParams("status=inactive&type=bad&place=remote"))).toEqual({ status: "inactive", type: "all", place: "remote" });
  });
});
