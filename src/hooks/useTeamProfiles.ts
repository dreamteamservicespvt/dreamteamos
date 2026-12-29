import { useEffect, useMemo, useState } from "react";
import { watchTeamProfiles } from "@/services/hr";
import type { EmployeeProfile } from "@/types/hr";

/** The HR records of these people, live, for screens that only list them (the joining date, the designation). */
export function useTeamProfiles(uids: string[]): Map<string, EmployeeProfile> {
  const [profiles, setProfiles] = useState<Map<string, EmployeeProfile>>(new Map());
  // By value: a list of members is a new array on every snapshot, and must not open the listeners again.
  const key = useMemo(() => [...new Set(uids)].filter(Boolean).sort().join("|"), [uids]);
  useEffect(() => watchTeamProfiles(key ? key.split("|") : [], "tech", setProfiles), [key]);
  return profiles;
}
