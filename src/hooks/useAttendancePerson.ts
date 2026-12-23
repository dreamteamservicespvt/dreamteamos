/**
 * Whose attendance does this login keep? (2026-12-23)
 *
 * ── Why ─────────────────────────────────────────────────────────────────────────────────────────
 * Some tech members were given a second login as Team Lead. Their attendance, leave and salary stay on the personal
 * account, so they had to sign in there every morning only to check in. The Tech Admin links the two logins
 * (My Team → Link); from then on the lead login does the check-in, check-out and leave FOR the personal account.
 *
 * A tech member keeps their own. A linked Team Lead keeps the personal account's: its live `users` document, used
 * only while it is still an active tech member of the same team, so a stale link records nothing for anybody.
 * Everybody else has none (`null`).
 */
import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/services/firebase";
import { useAuthStore } from "@/store/authStore";
import type { AppUser } from "@/types";

export interface AttendancePerson {
  person: AppUser | null;
  /** True when a Team Lead is acting for their linked personal account. */
  linked: boolean;
  /** The linked account is still being read. */
  loading: boolean;
}

export function useAttendancePerson(): AttendancePerson {
  const user = useAuthStore((s) => s.user);
  const personalUid = user?.role === "tech_team_leader" ? user.personalUid || "" : "";
  const team = user?.createdBy || "";
  const [read, setRead] = useState<{ uid: string; person: AppUser | null } | null>(null);

  useEffect(() => {
    if (!personalUid) { setRead(null); return; }
    return onSnapshot(
      doc(db, "users", personalUid),
      (snap) => {
        const data = snap.exists() ? ({ ...snap.data(), uid: snap.id } as AppUser) : null;
        const usable = !!data && data.role === "tech_member" && data.isActive !== false && !data.externalCreator && data.createdBy === team;
        setRead({ uid: personalUid, person: usable ? data : null });
      },
      () => setRead({ uid: personalUid, person: null }),
    );
  }, [personalUid, team]);

  if (user?.role === "tech_member" && !user.externalCreator) return { person: user, linked: false, loading: false };
  if (!personalUid) return { person: null, linked: false, loading: false };
  // `uid` compared, so a link changed a moment ago never shows the previous account.
  if (!read || read.uid !== personalUid) return { person: null, linked: true, loading: true };
  return { person: read.person, linked: true, loading: false };
}
