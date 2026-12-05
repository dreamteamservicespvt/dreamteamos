import { useEffect, useState } from "react";
import { useAuthStore } from "@/store/authStore";
import { watchEmployeeProfile } from "@/services/hr";
import { DAILY_OPS_WRITER_ROLES, hasDailyOpsAccess } from "@/utils/dailyOps";
import type { WorkArrangement } from "@/types/hr";

/**
 * Has this person Daily Operations and AI Influencers & Products? (2026-12-05, `utils/dailyOps.hasDailyOpsAccess`)
 * Full-time and on-site tech members and team leaders, and the tech admin. The on-site part is the HR record's
 * `workArrangement`, read once per session for the person themself (one document, their own).
 *
 * `null` while the HR record is still being read, so nothing flashes in or out.
 */
export function useDailyOpsAccess(): boolean | null {
  const user = useAuthStore((s) => s.user);
  const needsProfile = !!user && !user.externalCreator && DAILY_OPS_WRITER_ROLES.includes(user.role) && user.employmentType !== "part_time";
  const [arrangement, setArrangement] = useState<WorkArrangement | null | undefined>(undefined);

  useEffect(() => {
    if (!needsProfile || !user) return;
    return watchEmployeeProfile(user.uid, "tech", (p) => setArrangement(p.workArrangement ?? null));
  }, [user?.uid, needsProfile]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!user) return false;
  if (!needsProfile) return hasDailyOpsAccess(user, null);
  if (arrangement === undefined) return null;
  return hasDailyOpsAccess(user, arrangement);
}
