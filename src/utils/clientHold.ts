/**
 * "Waiting for the client": the clock of a job stops while the client is the one holding it up
 * (owner, 2026-12-24).
 *
 * ── Why ──────────────────────────────────────────────────────────────────────────────────────────
 * Late work is counted against people now (`utils/lateWork`). A member who sent the script and heard
 * nothing for two days did nothing wrong, so those days must not be theirs. The member or the leader
 * says so once; the Team Lead, who is the one talking to the client, gets a message ready to send; and
 * when the client answers, the delivery time moves by exactly as long as the client took. Unlike the one
 * extension of `promiseSla` this may happen as often as the client does it: it gives back time, it
 * does not grant any.
 */
import { Timestamp } from "firebase/firestore";
import type { ClientHold, ClientHoldReason, PromiseDeadline, UserRole } from "@/types";
import { momentText } from "@/utils/lateWork";
import { promiseDueMs } from "@/utils/promiseSla";

export const CLIENT_HOLD_REASONS: { key: ClientHoldReason; label: string; words: string }[] = [
  { key: "approval", label: "Approval", words: "approval" },
  { key: "details", label: "Details / matter", words: "business details" },
  { key: "photos", label: "Photos, logo, videos", words: "photos / logo / videos" },
  { key: "payment", label: "Payment", words: "payment" },
  { key: "access", label: "Page / login access", words: "page access" },
  { key: "other", label: "Something else", words: "reply" },
];

export const holdReasonLabel = (k: ClientHoldReason | string | null | undefined): string =>
  CLIENT_HOLD_REASONS.find((r) => r.key === k)?.label ?? "Reply";

export const isHeld = (x: { clientHold?: ClientHold | null } | null | undefined): boolean => !!x?.clientHold?.since;

/** Who may stop or restart a job's clock: whoever is doing it, and the people who hand work out. */
export function canHoldForClient(user: { uid?: string; role?: UserRole | string } | null | undefined, assigneeUid?: string | null): boolean {
  if (!user?.uid) return false;
  if (["tech_team_leader", "tech_admin", "main_admin"].includes(String(user.role))) return true;
  return !!assigneeUid && assigneeUid === user.uid;
}

/** Only a leader or an admin may say the client was not the reason after all. */
export const canRefuseHold = (role: UserRole | string | null | undefined): boolean =>
  ["tech_team_leader", "tech_admin", "main_admin"].includes(String(role));

/** The promise once the client has answered: due later by exactly the time they took. */
export function promiseAfterHold(promise: PromiseDeadline, sinceMs: number, nowMs: number): PromiseDeadline {
  const due = promiseDueMs(promise);
  const held = Math.max(0, nowMs - sinceMs);
  if (!due || !held) return promise;
  return {
    ...promise,
    originalDueAt: promise.originalDueAt ?? promise.dueAt,
    dueAt: Timestamp.fromMillis(due + held),
    heldMs: (promise.heldMs || 0) + held,
  };
}

/** "2 days 3 h", "5 h", "20 min". */
export function heldFor(ms: number): string {
  const min = Math.max(0, Math.round(ms / 60000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h`;
  const d = Math.floor(h / 24);
  return `${d} day${d === 1 ? "" : "s"}${h % 24 ? ` ${h % 24} h` : ""}`;
}

/**
 * The message the Team Lead sends the client. In English, like the whole app (owner, 2026-12-24);
 * the owner's own points: your late reply is what delays it, this was the time we planned, it is not on us, we go
 * on the moment you answer and until then the work is stopped.
 */
export function clientHoldMessage(x: {
  clientName?: string | null;
  business?: string | null;
  service: string;
  dueMs?: number;
  sinceMs?: number;
  waitingFor?: ClientHoldReason | string | null;
}): string {
  const words = CLIENT_HOLD_REASONS.find((r) => r.key === x.waitingFor)?.words ?? "reply";
  const what = `${x.service} work${x.business?.trim() ? ` (${x.business.trim()})` : ""}`;
  return [
    `Hello ${x.clientName?.trim() || "Sir/Madam"},`,
    "",
    x.dueMs
      ? `We had planned to complete your ${what} by ${momentText(x.dueMs)}.`
      : `We had planned to complete your ${what} on time.`,
    `We have been waiting for your ${words}${x.sinceMs ? ` since ${momentText(x.sinceMs)}` : ""}. As we have not received it, the work is on hold for now.`,
    "",
    "The delivery time will be extended by as long as your reply takes. Please note that we are not responsible for this delay.",
    "As soon as you reply, we will continue the work and tell you the new delivery time.",
    "",
    "Thank you,",
    "Dream Team Services",
  ].join("\n");
}
