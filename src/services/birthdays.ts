/**
 * Telling the team whose birthday it is.
 *
 * ── Why this runs in the browser ──────────────────────────────────────────────────────────────
 * There is no server. The same on-open sweep pattern the delivery deadlines already use
 * (services/orders.notifyDueOrdersOnOpen) applies here: whoever opens the platform first that day
 * does the telling, and everyone else's sweep finds the work already done.
 *
 * That only works because `sendNotification` de-duplicates on a key. The key here is
 * `birthday_<person>_<date>_<recipient>`, so a birthday produces exactly one notification per
 * teammate per year no matter how many people open the app or how many times — without it, a team
 * of fifteen would each get fifteen copies.
 *
 * ── What it costs ─────────────────────────────────────────────────────────────────────────────
 * One read of the active team per tab per day (kept in sessionStorage under the day, see
 * `fetchTeamForBirthdays`), and only on a day that actually has a birthday do any writes happen at
 * all. On most days this does nothing.
 */
import { collection, getDocs, query, where } from "firebase/firestore";
import { db } from "@/services/firebase";
import { sendNotification } from "@/services/notifications";
import { birthdayNoticeMessage, birthdaysOn, isoDay } from "@/utils/birthdays";
import type { AppUser } from "@/types";

/** Roles that are actual colleagues. External creators are outside people with tool access only. */
function isTeammate(u: AppUser): boolean {
  return u.isActive !== false && !u.externalCreator;
}

/**
 * What the birthday screens need of a teammate: who they are, when they were born, how to wish them.
 * Nothing else of the user record is read by the strip, the greeting or the sweep below.
 */
export type BirthdayTeammate = Pick<AppUser, "uid" | "name" | "dob" | "avatar" | "phone">;

const TEAM_KEPT_PREFIX = "dts_birthday_team_";

/** The team kept for `day`, or null when this tab has not read it today (or the copy is unreadable). */
function keptTeam(day: string): BirthdayTeammate[] | null {
  try {
    const raw = sessionStorage.getItem(TEAM_KEPT_PREFIX + day);
    const list = raw ? JSON.parse(raw) : null;
    return Array.isArray(list) ? (list as BirthdayTeammate[]) : null;
  } catch {
    return null;
  }
}

/** Keeps today's team and drops any earlier day's copy (a tab left open past midnight). Best-effort. */
function keepTeam(day: string, team: BirthdayTeammate[]): void {
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const key = sessionStorage.key(i);
      if (key && key.startsWith(TEAM_KEPT_PREFIX) && key !== TEAM_KEPT_PREFIX + day) sessionStorage.removeItem(key);
    }
    sessionStorage.setItem(TEAM_KEPT_PREFIX + day, JSON.stringify(team));
  } catch { /* storage full or blocked — the next open simply reads the team again */ }
}

/**
 * The team, once a day per tab. Fetched rather than subscribed.
 *
 * ── Why it is kept under the day (2027-01-02) ────────────────────────────────────────────────
 * AppLayout mounts BirthdayGreeting again whenever the shell is re-created (a sign-in, a role's
 * layout giving way to another), and every mount read EVERY active user — the whole team, for a
 * strip that is empty on almost every day. Whose birthday it is changes only with the day, so the
 * answer is kept in sessionStorage under `day` (the reader's own day, utils/birthdays `isoDay`);
 * a new day, or a new tab, reads the team afresh. Only the fields above are kept — no other part
 * of anyone's user record sits in storage. A failed read is not kept, so the next open tries again.
 */
export async function fetchTeamForBirthdays(day: string = isoDay(new Date())): Promise<BirthdayTeammate[]> {
  const kept = keptTeam(day);
  if (kept) return kept;
  try {
    const snap = await getDocs(query(collection(db, "users"), where("isActive", "==", true)));
    const team = snap.docs
      .map((d) => ({ uid: d.id, ...d.data() } as AppUser))
      .filter(isTeammate)
      .map(({ uid, name, dob, avatar, phone }) => ({ uid, name, dob, avatar, phone }));
    keepTeam(day, team);
    return team;
  } catch (err) {
    console.error("[birthdays] could not read the team:", err);
    return [];
  }
}

/**
 * Tell everyone else whose birthday it is. Never throws — nobody's day should break over a
 * greeting, and the sweep runs on every page load.
 *
 * The birthday people are not notified about themselves; they get the greeting instead.
 */
export async function notifyBirthdaysOnOpen(
  team: BirthdayTeammate[],
  today: Date = new Date(),
): Promise<void> {
  const celebrating = birthdaysOn(team.map((u) => ({ ...u, dob: u.dob })), today);
  if (celebrating.length === 0) return;

  const day = isoDay(today);
  const celebratingIds = new Set(celebrating.map((p) => p.uid));
  const message = birthdayNoticeMessage(celebrating);
  const key = celebrating.map((p) => p.uid).join("-");

  // All at once rather than one after another (2027-01-02): each row has its own recipient and its own
  // dedupe key, so nothing here depends on another row's write, and a team of thirty was thirty
  // round-trips in a row on the opener's phone. Each failure is still caught and logged by itself.
  await Promise.all(team.filter((member) => !celebratingIds.has(member.uid)).map(async (member) => {
    try {
      await sendNotification({
        userId: member.uid,
        type: "birthday",
        title: celebrating.length === 1 ? "🎂 Birthday today" : "🎂 Birthdays today",
        message,
        // One per teammate per birthday per day, however many people open the app — `once`, or every
        // teammate's open more than ten minutes after the last re-sent it to everyone.
        dedupeKey: `birthday_${key}_${day}_${member.uid}`,
        once: true,
      });
    } catch (err) {
      console.error("[birthdays] could not notify a teammate:", err);
    }
  }));
}
