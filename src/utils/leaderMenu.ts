/**
 * ── Tech Team Leader menu switches (owner, 2026-12-10) ──────────────────────────────────────────
 * A NEW Tech Team Leader starts with only three menu items — Orders, Work Assign and Daily Operations —
 * and the Tech Admin switches the others on (and off again) per leader from My Team → "Menu".
 *
 * Stored as `users.menuAccess`: the menu paths that are ON. **Absent = every item** (each leader created before
 * the switch keeps the whole menu they had — nobody's work stops). My Profile is never switchable: a leader is an
 * employee and needs their own record and documents to sign.
 *
 * A switched-off page is also closed by URL (AppLayout → `leaderPathBlocked`), so a typed link, a bookmark or a
 * notification does not open it; the leader lands on their first allowed page.
 *
 * Alias-free and import-free on purpose: `api/onboarding.ts` imports it (`../src/utils/leaderMenu.js`).
 */

/** The three items a new Tech Team Leader starts with. */
export const LEADER_DEFAULT_MENU: readonly string[] = ["/team-leader/orders", "/team-leader/work-assign", "/daily-ops"];

/**
 * Always shown, never switchable. My Attendance (2026-12-23) shows only on a login linked to a personal account; Late Work
 * (2026-12-24) is where the leader finds the messages for clients who hold work up. Daily Reports (2026-12-30): every leader
 * is told when the month's report is ready, so the page is open to every leader.
 */
export const LEADER_ALWAYS_ON: readonly string[] = ["/team-leader/profile", "/team-leader/my-day", "/late-work", "/daily-reports"];

/**
 * ── Attendance: "Only attendance" or "Full, with salary" (owner, 2026-12-16) ──
 * Junior team leaders must never see a salary. This token in `menuAccess` (not a menu path, so it never shows as
 * an item) lets a switched leader see the salary line under each member on Team Attendance. Absent = attendance
 * only. A leader with no list (created before the switches, e.g. the first lead) keeps the full view.
 */
export const LEADER_PAY_TOKEN = "pay:attendance-salary";

/** May this person see salary figures on Team Attendance? Everyone but a switched leader without the token: yes. */
export function leaderSeesPay(user: MenuUser | null | undefined): boolean {
  if (!hasLeaderMenuSwitches(user)) return true;
  return (user!.menuAccess as string[]).includes(LEADER_PAY_TOKEN);
}

/** Pages reached under another path that belong to a menu item (the agreements route is the HR screen). */
const PATH_ALIASES: Record<string, string> = { "/team-leader/agreements": "/team-leader/hr" };

interface MenuUser {
  role?: string;
  menuAccess?: string[] | null;
}

/** Does this person have menu switches at all? Only a Tech Team Leader whose record carries the list. */
export function hasLeaderMenuSwitches(user: MenuUser | null | undefined): boolean {
  return !!user && user.role === "tech_team_leader" && Array.isArray(user.menuAccess);
}

/** Is this menu path shown to this person? Everyone but a switched leader: yes. */
export function leaderMenuAllows(user: MenuUser | null | undefined, path: string): boolean {
  if (!hasLeaderMenuSwitches(user)) return true;
  if (LEADER_ALWAYS_ON.includes(path)) return true;
  return (user!.menuAccess as string[]).includes(path);
}

/**
 * Is this URL a switched-off page for this person? `menuPaths` = every path of the role's menu. A page is the
 * menu item whose path equals it or is its parent (`/team-leader/work-assign/abc` → Work Assign, `/smm/control` →
 * Social Media, `/dev-os/profile` → Development OS). A URL that is no menu item at all is never blocked here.
 */
export function leaderPathBlocked(user: MenuUser | null | undefined, pathname: string, menuPaths: readonly string[]): boolean {
  if (!hasLeaderMenuSwitches(user)) return false;
  // React Router matches case-insensitively and ignores a trailing slash ("/SMM/" opens Social Media), so compare the same way.
  let clean = pathname;
  try { clean = decodeURIComponent(pathname); } catch { /* a malformed URL keeps its raw form */ }
  clean = clean.toLowerCase().replace(/\/+$/, "") || "/";
  const path = PATH_ALIASES[clean] ?? clean;
  const owner = menuPaths
    .filter((p) => path === p || path.startsWith(p + "/"))
    .sort((a, b) => b.length - a.length)[0];
  return !!owner && !leaderMenuAllows(user, owner);
}
