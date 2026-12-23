/** Choosing the personal account of a Team Lead login (2026-12-23). Pure, unit-tested. */
import type { AppUser } from "@/types";

const digits = (s?: string) => (s || "").replace(/\D/g, "").slice(-10);
const words = (s?: string) => (s || "").toLowerCase().replace(/[^\p{L}\p{N} ]/gu, " ").split(/\s+/).filter((w) => w.length > 2);

/** Is this member's link to a lead real? A lead that was deleted, or that points elsewhere, holds nobody. */
export function linkedLeadOf(member: AppUser, team: readonly AppUser[]): AppUser | null {
  const lead = member.leadUid ? team.find((u) => u.uid === member.leadUid) : undefined;
  return lead?.personalUid === member.uid ? lead : null;
}

/** How likely is it the same person: same phone first, then names in common. */
export function samePersonScore(leader: AppUser, member: AppUser): number {
  const phone = digits(leader.phone);
  const leaderWords = new Set(words(leader.name));
  return (phone.length === 10 && phone === digits(member.phone) ? 100 : 0) + words(member.name).filter((w) => leaderWords.has(w)).length;
}

/** The team's personal accounts this lead may be linked to, the likely one first. */
export function linkCandidates(leader: AppUser, team: readonly AppUser[]): AppUser[] {
  return team
    .filter((m) => m.role === "tech_member" && m.isActive !== false && !m.externalCreator && !linkedLeadOf(m, team))
    .sort((a, b) => samePersonScore(leader, b) - samePersonScore(leader, a) || (a.name || "").localeCompare(b.name || ""));
}
