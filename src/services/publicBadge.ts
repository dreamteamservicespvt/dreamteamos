/**
 * The one thing about an employee that the whole internet may read.
 *
 * An ID card's QR opens `/verify/{uid}` in whatever phone scanned it — a client's security desk, a
 * landlord, a bank — so that page cannot require an account. Pointing it at `employee_profiles`
 * meant leaving the record that holds PAN, Aadhaar, addresses and salary readable by anyone with
 * the public API key, which is far too high a price for confirming somebody works here.
 *
 * So the handful of fields already printed on the card the person is holding are copied to their
 * own document, and only that is public. Verification tells a stranger nothing the badge in their
 * hand did not already tell them; the HR record can then be locked to the employee and their admin.
 *
 * A copy has to be kept in step, which is the cost. It is written from the two records it derives
 * from whenever either changes, and `syncPublicBadges` rebuilds the lot if they ever drift.
 */
import { doc, getDoc, setDoc, serverTimestamp } from "firebase/firestore";
import { db } from "@/services/firebase";
import type { AppUser } from "@/types";
import type { EmployeeProfile } from "@/types/hr";
import { orgUnitLabel } from "@/types/hr";
import { endIdCard, syncIdCardStatus } from "@/services/publicIdCard";
import { loginEnded } from "@/utils/publicIdCard";

export const PUBLIC_BADGES = "public_badges";

/** Exactly what is printed on the card — nothing else may be added here. */
export interface PublicBadge {
  name: string;
  employeeId: string;
  designation: string;
  department: string;
  photoUrl: string | null;
  /** yyyy-MM-dd, as stored. The page formats it. */
  joiningDate: string | null;
  /** Whether they work here today. The question a scan is actually asking. */
  active: boolean;
  /** Their last day, when they have left — so an old card says so rather than nothing. */
  lastWorkingDay: string | null;
  updatedAt?: unknown;
}


/**
 * Build the badge from the two records.
 *
 * Pure, so the rule about what may be exposed is testable on its own — the expensive mistake here
 * is not a stale badge, it is a field creeping in that should never have left the HR record.
 */
export function buildPublicBadge(
  user: Partial<AppUser> & { uid: string },
  profile?: Partial<EmployeeProfile> | null,
): PublicBadge {
  const role = String(user.role || "");
  return {
    name: (user.name || "").trim() || "—",
    employeeId: (user.employeeId || "").trim(),
    designation: (profile?.designation || "").trim(),
    // The department by name — the org unit, so a Creative or Marketing hire verifies as what they
    // actually are rather than as whichever admin happens to run their paperwork.
    department: orgUnitLabel(
      profile?.orgUnit || profile?.department
        ? { orgUnit: profile?.orgUnit, department: profile?.department }
        : { department: role.startsWith("sales") ? "sales" : "tech" },
    ),
    photoUrl: profile?.photoUrl || user.avatar || null,
    joiningDate: profile?.joiningDate || null,
    // Someone deactivated, or marked exited by HR, is not currently employed here.
    active: user.isActive !== false && profile?.stage !== "exited",
    lastWorkingDay: profile?.separation?.lastWorkingDay || null,
  };
}

/**
 * Refresh one person's badge from whatever the records say now.
 *
 * Best effort throughout: a failed badge write must never take down the save that triggered it.
 * The badge is a projection, and the records it is built from remain the truth. The answer is false
 * when something was not written, so an admin's screen can say that a scan may still show the old status.
 *
 * ── A record that could not be read is not a missing record (2026-12-30) ──
 * An admin has no HR record, and that is fine. But when the read itself fails, the exit and the last
 * working day are only unknown: writing then once could have made a person who left valid again.
 */
export async function syncPublicBadge(uid: string): Promise<boolean> {
  if (!uid) return true;
  try {
    const [userSnap, profileSnap] = await Promise.all([
      getDoc(doc(db, "users", uid)),
      getDoc(doc(db, "employee_profiles", uid)).catch(() => "unread" as const),
    ]);
    if (!userSnap.exists()) return true;

    const user = { uid, ...(userSnap.data() as Partial<AppUser>) };
    if (profileSnap === "unread") {
      if (!loginEnded(user)) return false;
      const ended = await endIdCard(uid);
      await setDoc(doc(db, PUBLIC_BADGES, uid), { active: false, updatedAt: serverTimestamp() }, { merge: true });
      return ended;
    }
    const profile = profileSnap.exists() ? (profileSnap.data() as Partial<EmployeeProfile>) : null;

    // The new ID card (services/publicIdCard) follows the same saves: only whether it is still valid.
    const cardDone = await syncIdCardStatus(user, profile);

    // Outside creators are not employees; publishing a badge for one would let a card be
    // "verified" for somebody the company never employed.
    if (user.externalCreator) {
      await setDoc(doc(db, PUBLIC_BADGES, uid), { active: false, updatedAt: serverTimestamp() }, { merge: true });
      return cardDone;
    }

    await setDoc(
      doc(db, PUBLIC_BADGES, uid),
      { ...buildPublicBadge(user, profile), updatedAt: serverTimestamp() },
      { merge: true },
    );
    return cardDone;
  } catch (err) {
    console.error("[publicBadge] could not sync", uid, err);
    return false;
  }
}

/** Rebuild a whole team's badges — used by the admin backfill after this shipped. */
export async function syncPublicBadges(uids: string[]): Promise<number> {
  let done = 0;
  for (const uid of [...new Set(uids)].filter(Boolean)) {
    if (await syncPublicBadge(uid)) done += 1;
  }
  return done;
}
