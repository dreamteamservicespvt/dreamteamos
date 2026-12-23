/**
 * "Is this record my own?" for a Team Lead whose login is linked to their personal account (2026-12-23).
 *
 * ── Why ─────────────────────────────────────────────────────────────────────────────────────────
 * A Team Lead has two logins: the lead login and the personal one their attendance, leave and salary belong to
 * (`users.personalUid`, set by the Tech Admin in My Team). The lead login can mark attendance, decide leave and
 * verify work, so without this check a lead could give themself a Full Day, approve their own leave or pass their
 * own ads. The Tech Admin decides those. Checked in the services, so no screen can forget it.
 */
import { useAuthStore } from "@/store/authStore";

export const OWN_ACCOUNT_MESSAGE = "This is your own account. Your Tech Admin decides it.";

/** Is `uid` the personal account of the Team Lead who is signed in? False for everybody else. */
export function isMyPersonalAccount(uid: string | null | undefined): boolean {
  const me = useAuthStore.getState?.()?.user;
  return !!uid && !!me && me.role === "tech_team_leader" && me.personalUid === uid;
}

export class OwnAccountError extends Error {
  constructor() { super(OWN_ACCOUNT_MESSAGE); this.name = "OwnAccountError"; }
}

/** Refuses a decision a linked Team Lead would be making about themself. */
export function assertNotMyPersonalAccount(uid: string | null | undefined): void {
  if (isMyPersonalAccount(uid)) throw new OwnAccountError();
}
