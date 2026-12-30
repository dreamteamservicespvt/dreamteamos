/**
 * Employee numbers: one per person, never reused.
 *
 * They were typed by hand into the invite form, which is how a company ends up with two people
 * holding DTS-012 and a third holding "dts 12". The number is now proposed from the highest one
 * already issued, so the person onboarding a new joiner confirms a number rather than inventing it.
 *
 * ── Three series (2026-12-30) ─────────────────────────────────────────────────────────────────
 * DTS-035 is the old, company-wide series. The new ID cards number each team by itself:
 * DTS-TECH-001 (technical) and DTS-BD-001 (business development). The series are counted apart:
 * DTS-TECH-004 and DTS-BD-004 are two people, and neither moves the other's next number.
 */

export const EMPLOYEE_ID_PREFIX = "DTS";

/** "" is the old series without a team in it. */
export type EmployeeIdSeries = "" | "TECH" | "BD";

/**
 * Where numbering resumes, whatever the records say.
 *
 * The team was numbered up to DTS-023 on paper long before this app existed, and the numbers
 * between that and here were spent on people who came and went without ever being entered. Reusing
 * them would put a new joiner's payslips under a number that already appears on somebody else's
 * paperwork, so the counter starts clear of the lot.
 *
 * The same for the team series: TECH-001 to 012 and BD-001 to 003 were given out on the company's list
 * of 2026-12-30, before most of those people had the new number in their record here.
 */
export const EMPLOYEE_ID_FLOOR = 35;
const FLOORS: Record<EmployeeIdSeries, number> = { "": EMPLOYEE_ID_FLOOR, TECH: 13, BD: 4 };

/** The series a new joiner's number comes from: the admin who hires them decides the department. */
export function employeeIdSeriesFor(department: "tech" | "sales"): EmployeeIdSeries {
  return department === "sales" ? "BD" : "TECH";
}

/**
 * Reads an ID the way people type it: "dts tech 2", "DTS-TECH-002", and the letter O for a zero
 * ("DTS-BD-OO1", which is how one really arrived). Null for anything that is not one of ours.
 */
export function parseEmployeeId(id: string | null | undefined): { series: EmployeeIdSeries; number: number } | null {
  const match = /^DTS[-\s]*(?:(TECH|BD)[-\s]*)?([\dO]{1,5})$/.exec((id || "").trim().toUpperCase());
  if (!match) return null;
  const number = parseInt(match[2].replace(/O/g, "0"), 10);
  return number > 0 ? { series: (match[1] ?? "") as EmployeeIdSeries, number } : null;
}

/** The numeric part of "DTS-014" or "DTS-TECH-014", or 0 for anything that isn't one of ours. */
export function employeeIdNumber(id: string | null | undefined): number {
  return parseEmployeeId(id)?.number ?? 0;
}

/** "DTS-035", "DTS-TECH-001" — always three digits, so they sort and line up in a column. */
export function formatEmployeeId(n: number, series: EmployeeIdSeries = ""): string {
  return [EMPLOYEE_ID_PREFIX, series, String(n).padStart(3, "0")].filter(Boolean).join("-");
}

/** The one way an ID of ours is written, or null. "dts tech 2" → "DTS-TECH-002". */
export function canonicalEmployeeId(id: string | null | undefined): string | null {
  const parsed = parseEmployeeId(id);
  return parsed && formatEmployeeId(parsed.number, parsed.series);
}

/**
 * The number to offer the next joiner: one past the highest issued in that series, never below its floor.
 *
 * Takes whatever the caller has rather than reading the whole users collection itself.
 */
export function nextEmployeeId(existing: (string | null | undefined)[], series: EmployeeIdSeries = ""): string {
  const highest = existing.reduce((max, id) => {
    const parsed = parseEmployeeId(id);
    return parsed?.series === series ? Math.max(max, parsed.number) : max;
  }, 0);
  return formatEmployeeId(Math.max(highest + 1, FLOORS[series]), series);
}
