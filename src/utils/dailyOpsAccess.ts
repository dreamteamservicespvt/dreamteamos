/**
 * Who has Daily Operations (owner, 2026-12-05): full-time AND on-site tech people; the tech admin reads.
 * On its own, without the `@/` alias, because the server (`api/daily-streak`) asks the same question (2026-12-30).
 * The app goes on using `utils/dailyOps.hasDailyOpsAccess`.
 */
export interface OpsPerson { role?: string; externalCreator?: boolean; employmentType?: string }

export function mayHaveDailyOps(person: OpsPerson | null | undefined, arrangement: string | null | undefined): boolean {
  if (!person || person.externalCreator) return false;
  if (person.role === "tech_admin") return true;
  if (person.role !== "tech_member" && person.role !== "tech_team_leader") return false;
  if (person.employmentType === "part_time") return false;
  return arrangement !== "remote";
}
