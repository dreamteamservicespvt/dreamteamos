/**
 * ── My Team filters (owner, 2026-12-16) ──────────────────────────────────────────────────────────
 * "Show the active members by default, and filters on top: full-time / part-time, remote, and active / inactive."
 * Three groups that combine (AND); each chip shows how many people it would leave with the OTHER groups applied, so
 * a count is always the number you get by tapping it. Pure: no React, no Firestore.
 *
 * - Status: `isActive !== false` is active (legacy users without the field are active — §7).
 * - Type: `employmentType` — absent = full-time (how the rest of the app reads it).
 * - Place: the HR record's `workArrangement` — absent / unknown = office (on site).
 */
import type { AppUser } from "@/types";
import type { WorkArrangement } from "@/types/hr";

export type StatusFilter = "active" | "inactive" | "all";
export type TypeFilter = "all" | "full_time" | "part_time";
export type PlaceFilter = "all" | "onsite" | "hybrid" | "remote";

export interface TeamFilters {
  status: StatusFilter;
  type: TypeFilter;
  place: PlaceFilter;
}

export const DEFAULT_TEAM_FILTERS: TeamFilters = { status: "active", type: "all", place: "all" };

type Member = Pick<AppUser, "uid" | "isActive" | "employmentType">;

export const statusOf = (m: Member): "active" | "inactive" => (m.isActive === false ? "inactive" : "active");
export const typeOf = (m: Member): "full_time" | "part_time" => (m.employmentType === "part_time" ? "part_time" : "full_time");
export const placeOf = (arrangement: WorkArrangement | null | undefined): "onsite" | "hybrid" | "remote" =>
  arrangement === "remote" ? "remote" : arrangement === "hybrid" ? "hybrid" : "onsite";

function passes(m: Member, f: TeamFilters, arrangementOf: (uid: string) => WorkArrangement | null | undefined, skip?: keyof TeamFilters) {
  if (skip !== "status" && f.status !== "all" && statusOf(m) !== f.status) return false;
  if (skip !== "type" && f.type !== "all" && typeOf(m) !== f.type) return false;
  if (skip !== "place" && f.place !== "all" && placeOf(arrangementOf(m.uid)) !== f.place) return false;
  return true;
}

export function filterTeam<T extends Member>(members: T[], f: TeamFilters, arrangementOf: (uid: string) => WorkArrangement | null | undefined): T[] {
  return members.filter((m) => passes(m, f, arrangementOf));
}

/** How many each chip would show: every group's count respects the other two groups' current choice. */
export function teamFilterCounts(members: Member[], f: TeamFilters, arrangementOf: (uid: string) => WorkArrangement | null | undefined) {
  const count = <K extends keyof TeamFilters>(key: K, value: TeamFilters[K]) =>
    members.filter((m) => passes(m, { ...f, [key]: value }, arrangementOf)).length;
  return {
    status: { active: count("status", "active"), inactive: count("status", "inactive"), all: count("status", "all") },
    type: { all: count("type", "all"), full_time: count("type", "full_time"), part_time: count("type", "part_time") },
    place: { all: count("place", "all"), onsite: count("place", "onsite"), hybrid: count("place", "hybrid"), remote: count("place", "remote") },
  };
}

/** Read the filters from the URL (`?status=&type=&place=`); anything unknown falls back to the default. */
export function teamFiltersFromParams(p: URLSearchParams): TeamFilters {
  const pick = <T extends string>(v: string | null, ok: readonly T[], d: T): T => (ok.includes(v as T) ? (v as T) : d);
  return {
    status: pick(p.get("status"), ["active", "inactive", "all"] as const, "active"),
    type: pick(p.get("type"), ["all", "full_time", "part_time"] as const, "all"),
    place: pick(p.get("place"), ["all", "onsite", "hybrid", "remote"] as const, "all"),
  };
}

export const isDefaultTeamFilters = (f: TeamFilters) =>
  f.status === DEFAULT_TEAM_FILTERS.status && f.type === DEFAULT_TEAM_FILTERS.type && f.place === DEFAULT_TEAM_FILTERS.place;
