import {
  doc,
  collection,
  getDoc,
  runTransaction as fsRunTransaction,
  serverTimestamp,
  Timestamp,
} from "firebase/firestore";
import type { Firestore, Transaction } from "firebase/firestore";
import { db } from "@/services/firebase";
import { normalizePhone, phoneLockId } from "@/utils/phone";
import type { Lead, LeadStatus, NumberLock, NumberLockTimelineEntry } from "@/types";

/**
 * All lock writes go through this wrapper, which caps Firestore transaction retries at 2.
 * The SDK default is 5, and it retries even on `resource-exhausted` (429) — so when the project's
 * daily quota is hit, a single click would hammer Firestore 5× per call. Two attempts keeps genuine
 * write-contention resilience without the retry storm.
 */
function runTransaction<T>(database: Firestore, updateFn: (tx: Transaction) => Promise<T>): Promise<T> {
  return fsRunTransaction(database, updateFn, { maxAttempts: 2 });
}

/**
 * Global per-number lock / reservation system.
 *
 * One doc per real phone number lives in the `numberLocks` collection (doc id = digits-only phone).
 * It reserves a number to whoever added it for 24h, allows takeover afterwards (freezing the
 * previous owner's lead), and freezes a sold client for 1–7 days so no other member can poach it.
 *
 * All claim/freeze writes go through Firestore transactions so two members can never grab the
 * same number at the same instant.
 */

const RESERVE_WINDOW_MS = 24 * 60 * 60 * 1000; // 24 hours
const DAY_MS = 24 * 60 * 60 * 1000;

interface LockActor {
  uid: string;
  name: string;
}

/** Clamp a requested freeze length to the allowed 1–7 day range. */
export function clampFreezeDays(days: number): number {
  return Math.min(7, Math.max(1, Math.round(days || 1)));
}

/**
 * Fields mirrored onto the seller's lead doc when a sale-freeze is applied. The canonical lock
 * still lives in `numberLocks` (and is what blocks other members), but mirroring lets the member's
 * own list and the admin Frozen Numbers tab render a live countdown straight from `leads`.
 */
export function buildLeadFreezeFields(days: number, byName: string) {
  const clampedDays = clampFreezeDays(days);
  const nowTs = Timestamp.now();
  return {
    saleFrozen: true,
    saleFrozenAt: nowTs,
    saleFrozenUntil: Timestamp.fromMillis(Date.now() + clampedDays * DAY_MS),
    saleFrozenDays: clampedDays,
    saleFrozenByName: byName,
  };
}

/** Fields to write on a lead when a sale-freeze is cleared / released. */
export function clearedLeadFreezeFields() {
  return {
    saleFrozen: false,
    saleFrozenUntil: null,
    saleFrozenDays: null,
    saleFrozenByName: null,
  };
}

export type ClaimResult =
  | { kind: "created"; leadId: string }
  | { kind: "takeover"; leadId: string; previousOwnerName: string }
  | { kind: "reserved"; ownerName: string; until: Date }
  | { kind: "sale_frozen"; saleByName: string; until: Date }
  | { kind: "already_yours" }
  /**
   * The lock still names this member, but their lead on the number is frozen — another member kept
   * it (a resolved duplicate) or an admin locked it. Said as such instead of "already yours", which
   * sent the member looking for a lead their list hides (2026-10-19).
   */
  | { kind: "held_elsewhere"; ownerName: string };

type TimestampLike = { toMillis?: () => number; seconds?: number } | null | undefined;

function toMillis(ts: TimestampLike): number {
  if (!ts) return 0;
  if (typeof ts.toMillis === "function") return ts.toMillis();
  if (typeof ts.seconds === "number") return ts.seconds * 1000;
  return 0;
}

/** Standard lead document shape for a member-created custom lead. */
export function buildLeadData(user: LockActor, normalized: string, displayName?: string) {
  return {
    assignedTo: user.uid,
    assignedBy: user.uid,
    phone: normalized,
    displayName: displayName?.trim() || normalized,
    realName: null,
    status: "answered" as LeadStatus,
    notes: "",
    saleDone: false,
    saleDetails: null,
    saleItems: [],
    isCustomEntry: true,
    frozen: false,
    lastUpdated: serverTimestamp(),
    createdAt: serverTimestamp(),
  };
}

/**
 * Attempt to claim a phone number for `user` and create their lead atomically.
 * Returns a typed result the caller turns into the appropriate toast.
 */
export async function claimNumber({
  user,
  phone,
  displayName,
  extra,
}: {
  user: LockActor;
  phone: string;
  displayName?: string;
  /** What is already known about a new lead: its campaign, note and status (My Leads > Not converted). */
  extra?: Partial<Pick<Lead, "campaigns" | "notes" | "status">>;
}): Promise<ClaimResult> {
  const normalized = normalizePhone(phone);
  const lockRef = doc(db, "numberLocks", phoneLockId(phone));
  const newLeadRef = doc(collection(db, "leads")); // pre-generate id so we can store it on the lock

  return runTransaction<ClaimResult>(db, async (tx) => {
    const lockSnap = await tx.get(lockRef);
    const now = Date.now();
    const nowTs = Timestamp.now();
    const reserveExpiresAt = Timestamp.fromMillis(now + RESERVE_WINDOW_MS);

    // ── Number is free → create lock + lead ──
    if (!lockSnap.exists()) {
      tx.set(newLeadRef, { ...buildLeadData(user, normalized, displayName), ...extra });
      tx.set(lockRef, {
        phone: normalized,
        ownerId: user.uid,
        ownerName: user.name,
        ownerLeadId: newLeadRef.id,
        claimedAt: nowTs,
        reserveExpiresAt,
        saleFrozen: false,
        saleFrozenUntil: null,
        saleById: null,
        saleByName: null,
        timeline: [{ action: "claimed", byId: user.uid, byName: user.name, at: nowTs }],
        updatedAt: nowTs,
      } as NumberLock);
      return { kind: "created", leadId: newLeadRef.id };
    }

    const lock = lockSnap.data() as NumberLock;

    /**
     * ── Already owned by the same member ──
     *
     * Checked BEFORE the freeze, and that order is the whole point.
     *
     * A sale freezes the number so nobody else can take the client off the person who just sold to
     * them. It was also, accidentally, stopping that person: sell a client a Google listing in the
     * morning, try to add a Wishes video in the afternoon, and the answer was "you sold to this
     * client recently — the number is frozen", naming them to themselves. Adding a second sale to
     * your own client is the ordinary thing this business does all day, and it is exactly what
     * happens without complaint in My Leads, where the lead is already open in front of them.
     *
     * There is nothing to protect here: the number is theirs, and claiming it again changes
     * nothing. The freeze below still blocks everybody else for its full term.
     */
    if (lock.ownerId === user.uid) {
      /*
        ── Is that lead still a working lead? (2026-10-19) ──
        Resolving a duplicate freezes the loser's LEAD but never touches the lock, so the lock kept
        naming a member whose list hides the number: "Already yours", and nothing to find (Kusuma,
        9885719740). The lead the lock holds is read: frozen → say who has the number; gone → the
        lock is stale, so the number is added fresh. No lead id on the lock (older locks) keeps the
        old answer — creating one could duplicate a lead the member already has.
      */
      if (!lock.ownerLeadId) return { kind: "already_yours" };
      const ownSnap = await tx.get(doc(db, "leads", lock.ownerLeadId));
      if (ownSnap.exists()) {
        const own = ownSnap.data() as { assignedTo?: string; frozen?: boolean; takenOverBy?: string };
        if (own.assignedTo === user.uid && own.frozen) {
          return { kind: "held_elsewhere", ownerName: own.takenOverBy || "another member" };
        }
        return { kind: "already_yours" };
      }
      tx.set(newLeadRef, { ...buildLeadData(user, normalized, displayName), ...extra });
      tx.set(lockRef, {
        phone: normalized,
        ownerId: user.uid,
        ownerName: user.name,
        ownerLeadId: newLeadRef.id,
        claimedAt: nowTs,
        reserveExpiresAt,
        saleFrozen: false,
        saleFrozenUntil: null,
        saleById: null,
        saleByName: null,
        timeline: [
          ...(lock.timeline || []),
          { action: "claimed", byId: user.uid, byName: user.name, at: nowTs, note: "Re-added — the lock's lead no longer existed" },
        ],
        updatedAt: nowTs,
      } as NumberLock);
      return { kind: "created", leadId: newLeadRef.id };
    }

    // ── Sold & still frozen → blocked for everyone ELSE, unless the freeze is orphaned ──
    const frozenUntilMs = toMillis(lock.saleFrozenUntil);
    if (lock.saleFrozen && frozenUntilMs > now) {
      // Verify the sale that created this freeze still exists. If its lead was deleted (e.g. an admin
      // removed the number before the auto-release fix existed), the freeze is STALE — clear it and
      // let this member claim the number fresh instead of blocking forever.
      let sellerLeadExists = false;
      if (lock.ownerLeadId) {
        sellerLeadExists = (await tx.get(doc(db, "leads", lock.ownerLeadId))).exists();
      }
      if (sellerLeadExists) {
        return {
          kind: "sale_frozen",
          saleByName: lock.saleByName || lock.ownerName,
          until: new Date(frozenUntilMs),
        };
      }
      // Orphaned freeze (seller's lead is gone) → reclaim fresh for this member, overwriting the stale lock.
      tx.set(newLeadRef, { ...buildLeadData(user, normalized, displayName), ...extra });
      tx.set(lockRef, {
        phone: normalized,
        ownerId: user.uid,
        ownerName: user.name,
        ownerLeadId: newLeadRef.id,
        claimedAt: nowTs,
        reserveExpiresAt,
        saleFrozen: false,
        saleFrozenUntil: null,
        saleById: null,
        saleByName: null,
        timeline: [
          ...(lock.timeline || []),
          { action: "claimed", byId: user.uid, byName: user.name, at: nowTs, note: "Re-added after stale freeze cleared" },
        ],
        updatedAt: nowTs,
      } as NumberLock);
      return { kind: "created", leadId: newLeadRef.id };
    }

    // ── Still inside the 24h reservation held by another member ──
    const reserveMs = toMillis(lock.reserveExpiresAt);
    if (reserveMs > now) {
      return { kind: "reserved", ownerName: lock.ownerName, until: new Date(reserveMs) };
    }

    // ── Past 24h (and not frozen) → takeover ──
    // Read the previous owner's lead before any writes so we can freeze it safely.
    let prevLeadExists = false;
    if (lock.ownerLeadId) {
      const prevSnap = await tx.get(doc(db, "leads", lock.ownerLeadId));
      prevLeadExists = prevSnap.exists();
    }

    if (prevLeadExists) {
      tx.update(doc(db, "leads", lock.ownerLeadId), {
        frozen: true,
        frozenAt: nowTs,
        frozenReason: "taken_over",
        takenOverBy: user.name,
        lastUpdated: serverTimestamp(),
      });
    }

    tx.set(newLeadRef, { ...buildLeadData(user, normalized, displayName), ...extra });
    tx.set(lockRef, {
      phone: normalized,
      ownerId: user.uid,
      ownerName: user.name,
      ownerLeadId: newLeadRef.id,
      claimedAt: nowTs,
      reserveExpiresAt,
      saleFrozen: false,
      saleFrozenUntil: null,
      saleById: null,
      saleByName: null,
      timeline: [
        ...(lock.timeline || []),
        {
          action: "taken_over",
          byId: user.uid,
          byName: user.name,
          at: nowTs,
          note: `Taken over from ${lock.ownerName}`,
        } as NumberLockTimelineEntry,
      ],
      updatedAt: nowTs,
    } as NumberLock);

    return { kind: "takeover", leadId: newLeadRef.id, previousOwnerName: lock.ownerName };
  });
}

export type AdminAssignResult =
  | { kind: "created"; leadId: string }
  | { kind: "takeover"; leadId: string; previousOwnerName: string }
  | { kind: "reserved"; ownerName: string; until: Date }
  | { kind: "sale_frozen"; saleByName: string; until: Date }
  | { kind: "already_with_member" };

/**
 * Admin-side counterpart of claimNumber: assign a number to a member atomically, respecting the
 * same lock rules. If another member holds the number inside its 24h validity (or it's
 * sale-frozen), the assignment is refused — so neither members nor admins can create duplicates.
 * Past the validity window it becomes a takeover, freezing the previous holder's lead.
 */
export async function adminAssignNumber({
  admin,
  member,
  phone,
  displayName,
}: {
  admin: LockActor;
  member: LockActor;
  phone: string;
  displayName: string;
}): Promise<AdminAssignResult> {
  const normalized = normalizePhone(phone);
  const lockRef = doc(db, "numberLocks", phoneLockId(phone));
  const newLeadRef = doc(collection(db, "leads"));

  const adminLeadData = {
    assignedTo: member.uid,
    assignedBy: admin.uid,
    phone: normalized,
    displayName,
    realName: null,
    status: "not_called" as LeadStatus,
    notes: "",
    saleDone: false,
    saleDetails: null,
    saleItems: [],
    isCustomEntry: false,
    frozen: false,
    lastUpdated: serverTimestamp(),
    createdAt: serverTimestamp(),
  };

  return runTransaction<AdminAssignResult>(db, async (tx) => {
    const lockSnap = await tx.get(lockRef);
    const now = Date.now();
    const nowTs = Timestamp.now();
    const reserveExpiresAt = Timestamp.fromMillis(now + RESERVE_WINDOW_MS);

    const newLock = (timeline: NumberLockTimelineEntry[]): NumberLock => ({
      phone: normalized,
      ownerId: member.uid,
      ownerName: member.name,
      ownerLeadId: newLeadRef.id,
      claimedAt: nowTs,
      reserveExpiresAt,
      saleFrozen: false,
      saleFrozenUntil: null,
      saleById: null,
      saleByName: null,
      timeline,
      updatedAt: nowTs,
    });

    if (!lockSnap.exists()) {
      tx.set(newLeadRef, adminLeadData);
      tx.set(lockRef, newLock([
        { action: "claimed", byId: member.uid, byName: member.name, at: nowTs, note: `Assigned by ${admin.name}` },
      ]));
      return { kind: "created", leadId: newLeadRef.id };
    }

    const lock = lockSnap.data() as NumberLock;

    const frozenUntilMs = toMillis(lock.saleFrozenUntil);
    if (lock.saleFrozen && frozenUntilMs > now) {
      return { kind: "sale_frozen", saleByName: lock.saleByName || lock.ownerName, until: new Date(frozenUntilMs) };
    }
    if (lock.ownerId === member.uid) {
      return { kind: "already_with_member" };
    }
    const reserveMs = toMillis(lock.reserveExpiresAt);
    if (reserveMs > now) {
      return { kind: "reserved", ownerName: lock.ownerName, until: new Date(reserveMs) };
    }

    // Past validity → takeover (freeze the previous owner's lead first)
    let prevLeadExists = false;
    if (lock.ownerLeadId) {
      const prevSnap = await tx.get(doc(db, "leads", lock.ownerLeadId));
      prevLeadExists = prevSnap.exists();
    }
    if (prevLeadExists) {
      tx.update(doc(db, "leads", lock.ownerLeadId), {
        frozen: true,
        frozenAt: nowTs,
        frozenReason: "taken_over",
        takenOverBy: member.name,
        lastUpdated: serverTimestamp(),
      });
    }
    tx.set(newLeadRef, adminLeadData);
    tx.set(lockRef, newLock([
      ...(lock.timeline || []),
      {
        action: "taken_over",
        byId: member.uid,
        byName: member.name,
        at: nowTs,
        note: `Reassigned by ${admin.name} from ${lock.ownerName}`,
      } as NumberLockTimelineEntry,
    ]));
    return { kind: "takeover", leadId: newLeadRef.id, previousOwnerName: lock.ownerName };
  });
}

/**
 * Move a number-lock's ownership to a new member when an admin reassigns the lead doc itself
 * (the lead id stays the same). Best-effort: a missing lock or one tracking a different lead
 * is left untouched.
 */
export async function transferLockOwnership({
  phone,
  leadId,
  newOwner,
}: {
  phone: string;
  leadId: string;
  newOwner: LockActor;
}): Promise<void> {
  const lockRef = doc(db, "numberLocks", phoneLockId(phone));
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(lockRef);
    if (!snap.exists()) return;
    const lock = snap.data() as NumberLock;
    if (lock.ownerLeadId !== leadId) return;
    tx.update(lockRef, { ownerId: newOwner.uid, ownerName: newOwner.name, updatedAt: Timestamp.now() });
  });
}

/**
 * Freeze a number after a sale so no other member can claim it for `days` (1–7) days.
 * Creates the lock if one does not exist yet (e.g. the sold lead was admin-assigned).
 */
export async function applySaleFreeze({
  user,
  phone,
  days,
  leadId,
}: {
  user: LockActor;
  phone: string;
  days: number;
  leadId?: string;
}): Promise<void> {
  const normalized = normalizePhone(phone);
  const lockRef = doc(db, "numberLocks", phoneLockId(phone));
  const clampedDays = clampFreezeDays(days);

  await runTransaction(db, async (tx) => {
    const lockSnap = await tx.get(lockRef);
    const now = Date.now();
    const nowTs = Timestamp.now();
    const saleFrozenUntil = Timestamp.fromMillis(now + clampedDays * DAY_MS);
    const soldEntry: NumberLockTimelineEntry = {
      action: "sold",
      byId: user.uid,
      byName: user.name,
      at: nowTs,
      freezeDays: clampedDays,
    };

    if (!lockSnap.exists()) {
      tx.set(lockRef, {
        phone: normalized,
        ownerId: user.uid,
        ownerName: user.name,
        ownerLeadId: leadId || "",
        claimedAt: nowTs,
        reserveExpiresAt: Timestamp.fromMillis(now + RESERVE_WINDOW_MS),
        saleFrozen: true,
        saleFrozenUntil,
        saleById: user.uid,
        saleByName: user.name,
        timeline: [
          { action: "claimed", byId: user.uid, byName: user.name, at: nowTs, note: "Auto-created from sale" },
          soldEntry,
        ],
        updatedAt: nowTs,
      } as NumberLock);
      return;
    }

    const lock = lockSnap.data() as NumberLock;
    tx.update(lockRef, {
      saleFrozen: true,
      saleFrozenUntil,
      saleById: user.uid,
      saleByName: user.name,
      timeline: [...(lock.timeline || []), soldEntry],
      updatedAt: nowTs,
    });
  });
}

/**
 * Release the lock when a member deletes their own custom lead, so the number can be
 * re-added immediately (by them or anyone). Only releases if this member is still the
 * current owner of the lock AND it points to the lead being deleted — so deleting a
 * lead that was already taken over by someone else leaves the new owner's lock intact.
 */
export async function releaseLockForLead({
  user,
  phone,
  leadId,
}: {
  user: LockActor;
  phone: string;
  leadId: string;
}): Promise<void> {
  const lockRef = doc(db, "numberLocks", phoneLockId(phone));
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(lockRef);
    if (!snap.exists()) return;
    const lock = snap.data() as NumberLock;
    if (lock.ownerId !== user.uid) return; // taken over by someone else — don't touch
    if (lock.ownerLeadId && leadId && lock.ownerLeadId !== leadId) return; // not this member's active lead
    tx.delete(lockRef);
  });
}

/**
 * An ADMIN deleted a lead: fully free its number so anyone can add it fresh (no leftover
 * "frozen"/reserved state from the deleted lead's sale). Unlike `releaseLockForLead`, this does
 * NOT check the actor's uid (the admin is acting on the member's behalf). It deletes the lock only
 * if the lock still points to this lead (or has no owner lead) — so a number that has since been
 * taken over by someone else keeps that new owner's lock intact.
 */
export async function releaseLockForDeletedLead({
  phone,
  leadId,
}: {
  phone: string;
  leadId: string;
}): Promise<void> {
  const lockRef = doc(db, "numberLocks", phoneLockId(phone));
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(lockRef);
    if (!snap.exists()) return;
    const lock = snap.data() as NumberLock;
    // Owned by a different (still-active) lead → another member took it over; leave it alone.
    if (lock.ownerLeadId && leadId && lock.ownerLeadId !== leadId) return;
    tx.delete(lockRef);
  });
}

/**
 * A SALE was deleted (but the number/lead stays with the member): lift ONLY the sale-freeze
 * (type 2, the 1–7 day extension) while leaving ownership and the original 24h reservation (type 1)
 * intact. The number then follows the normal lifecycle — claimable by others only once its base
 * validity is over. No-op if there's no active sale-freeze.
 */
export async function clearSaleFreeze({
  phone,
  actor,
}: {
  phone: string;
  actor?: LockActor;
}): Promise<void> {
  const lockRef = doc(db, "numberLocks", phoneLockId(phone));
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(lockRef);
    if (!snap.exists()) return;
    const lock = snap.data() as NumberLock;
    if (!lock.saleFrozen) return; // nothing to clear
    const nowTs = Timestamp.now();
    tx.update(lockRef, {
      saleFrozen: false,
      saleFrozenUntil: null,
      saleById: null,
      saleByName: null,
      timeline: [
        ...(lock.timeline || []),
        { action: "admin_override", byId: actor?.uid || "", byName: actor?.name || "—", at: nowTs, note: "Sale deleted — freeze cleared" },
      ],
      updatedAt: nowTs,
    });
  });
}

/**
 * Whether a lead is one this member can still sell on — theirs, not closed. A number lock can name a
 * lead that is no longer either (a duplicate resolved against it, a takeover, a transfer): a sale
 * written there is saved but My Leads hides it (2027-01-02, owner: "a sale from My Clients is not in
 * My Leads").
 */
export async function isWorkingLeadOf(leadId: string, uid: string): Promise<boolean> {
  const snap = await getDoc(doc(db, "leads", leadId));
  if (!snap.exists()) return false;
  const lead = snap.data() as { assignedTo?: string; frozen?: boolean };
  return lead.assignedTo === uid && !lead.frozen;
}

/** One-off read of a number's lock (for the timeline popover). */
export async function fetchNumberLock(phone: string): Promise<NumberLock | null> {
  const snap = await getDoc(doc(db, "numberLocks", phoneLockId(phone)));
  return snap.exists() ? (snap.data() as NumberLock) : null;
}

/**
 * Admin override: clear any active sale-freeze and make the number immediately claimable again.
 * Only sales_admin / main_admin should call this (gated in the UI).
 */
export async function adminReleaseLock({
  admin,
  phone,
}: {
  admin: LockActor;
  phone: string;
}): Promise<void> {
  const lockRef = doc(db, "numberLocks", phoneLockId(phone));
  await runTransaction(db, async (tx) => {
    const lockSnap = await tx.get(lockRef);
    if (!lockSnap.exists()) return;
    const lock = lockSnap.data() as NumberLock;
    const nowTs = Timestamp.now();
    tx.update(lockRef, {
      saleFrozen: false,
      saleFrozenUntil: null,
      saleById: null,
      saleByName: null,
      reserveExpiresAt: nowTs, // immediately claimable by anyone
      timeline: [
        ...(lock.timeline || []),
        { action: "admin_override", byId: admin.uid, byName: admin.name, at: nowTs, note: "Lock released by admin" },
      ],
      updatedAt: nowTs,
    });
  });
}
