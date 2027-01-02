import { collection, doc, getDoc, getDocs, query, serverTimestamp, Timestamp, updateDoc, where } from "firebase/firestore";
import { db } from "@/services/firebase";
import { normalizePhone } from "@/utils/phone";
import type { Lead, LeadStatus } from "@/types";
import {
  duplicateScanMemoryKey, nextDuplicateScanMemory, planDuplicateScan, readDuplicateScanMemory, scanDay,
  type DuplicateScanMemory,
} from "@/utils/duplicateScanMemory";

export interface DuplicateHolder {
  leadId: string;
  memberId: string;
  saleDone: boolean;
  status: LeadStatus;
  createdAtSeconds: number;
}

/**
 * Find other members who currently hold the same phone number (excluding the given member's
 * own leads and frozen / taken-over leads). Used to detect duplicate-sale disputes — when the
 * same client number ends up with more than one sales member.
 *
 * Reads the shared `leads` collection by phone. If security rules ever deny the cross-member
 * read it degrades gracefully (returns []), so detection failing never blocks a legitimate sale.
 */
export async function findOtherHolders(phone: string, excludeMemberId: string): Promise<DuplicateHolder[]> {
  const normalized = normalizePhone(phone);
  if (!normalized) return [];
  try {
    const snap = await getDocs(query(collection(db, "leads"), where("phone", "==", normalized)));
    return snap.docs
      .map((d) => ({ leadId: d.id, ...(d.data() as Lead) }))
      .filter((l) => l.assignedTo !== excludeMemberId && !l.frozen && !l.duplicateCleared)
      .map((l) => ({
        leadId: l.leadId,
        memberId: l.assignedTo,
        saleDone: !!l.saleDone,
        status: l.status,
        createdAtSeconds: (l.createdAt as any)?.seconds || 0,
      }));
  } catch {
    return [];
  }
}

/** True when another member has already recorded a sale on this number (i.e. a disputed duplicate). */
export async function isDuplicateSale(phone: string, excludeMemberId: string): Promise<boolean> {
  const others = await findOtherHolders(phone, excludeMemberId);
  return others.some((o) => o.saleDone);
}

/** How many `in` queries the duplicate scan keeps in flight at once (see findMemberDuplicates). */
export const DUPLICATE_SCAN_CONCURRENCY = 6;

/**
 * Who else holds each of `phones` (normalised): phone → the other members' live leads on it.
 * Batches the lookups into `in` queries (≤10 each), DUPLICATE_SCAN_CONCURRENCY at a time. THROWS on
 * a failed read, so a caller never mistakes "could not ask" for "nobody else has it".
 */
async function otherHoldersByPhone(phones: string[], memberId: string): Promise<Record<string, DuplicateHolder[]>> {
  const othersByPhone: Record<string, DuplicateHolder[]> = {};
  if (phones.length === 0) return othersByPhone;
  const batches: string[][] = [];
  for (let i = 0; i < phones.length; i += 10) batches.push(phones.slice(i, i + 10));
  /*
    A few at a time, not all at once (2026-10-19). A member with 2,000 leads fired ~200 queries in
    the same instant every time My Leads opened; on a phone that queue took the whole connection,
    so the page — and "Create Lead", whose transaction waited behind it — crawled. Six in flight
    keeps the scan quick and leaves room for the member's own reads and writes.
  */
  const snaps: Awaited<ReturnType<typeof getDocs>>[] = [];
  let next = 0;
  const worker = async () => {
    while (next < batches.length) {
      const i = next++;
      snaps[i] = await getDocs(query(collection(db, "leads"), where("phone", "in", batches[i])));
    }
  };
  await Promise.all(Array.from({ length: Math.min(DUPLICATE_SCAN_CONCURRENCY, batches.length) }, worker));

  snaps.forEach((snap) => {
    snap.docs.forEach((d) => {
      const data = d.data() as Lead;
      if (data.assignedTo === memberId || data.frozen || data.duplicateCleared) return;
      const np = normalizePhone(data.phone);
      if (!othersByPhone[np]) othersByPhone[np] = [];
      othersByPhone[np].push({
        leadId: d.id,
        memberId: data.assignedTo,
        saleDone: !!data.saleDone,
        status: data.status,
        createdAtSeconds: (data.createdAt as any)?.seconds || 0,
      });
    });
  });
  return othersByPhone;
}

function loadScanMemory(memberId: string): DuplicateScanMemory | null {
  try {
    return readDuplicateScanMemory(localStorage.getItem(duplicateScanMemoryKey(memberId)));
  } catch {
    return null; // no storage (private window): a full scan, as before
  }
}

function saveScanMemory(memberId: string, memory: DuplicateScanMemory): void {
  try {
    localStorage.setItem(duplicateScanMemoryKey(memberId), JSON.stringify(memory));
  } catch {
    /* storage full or blocked: the next session simply runs a full scan */
  }
}

export interface DuplicateScanOptions {
  /**
   * Use and update this device's memory of today's scan (utils/duplicateScanMemory, 2027-01-02):
   * after the day's first full scan, a later session asks only about new numbers and the numbers
   * that already had another holder. Without it (the default) every number is asked and nothing is
   * remembered — the behaviour before.
   */
  remember?: boolean;
  /** Ask about every number even when the memory would allow less ("Recheck"); the memory is renewed. */
  full?: boolean;
  /** The moment that decides "today" (tests). */
  now?: Date;
}

/**
 * For a member's own leads, find which ones are duplicates — i.e. another member also holds the
 * same number. Returns a map of the member's leadId → the other members' holdings on that number.
 * Batches phone lookups into `in` queries (≤10 each), run DUPLICATE_SCAN_CONCURRENCY at a time.
 *
 * With `remember` (My Leads, 2027-01-02) a number already found clean by today's scans on this
 * device is not asked again, so the map is the one a full scan gives for every number except a
 * number ANOTHER member got after it was found clean today — that one shows from the next day's full
 * scan or on Recheck (utils/duplicateScanMemory explains why that is safe). A failed read returns {}
 * as before and leaves the memory untouched, so a failure is never remembered as "clean".
 */
export async function findMemberDuplicates(
  memberLeads: { id: string; phone: string; frozen?: boolean }[],
  memberId: string,
  options: DuplicateScanOptions = {},
): Promise<Record<string, DuplicateHolder[]>> {
  const phoneToLeadIds = new Map<string, string[]>();
  for (const l of memberLeads) {
    if (l.frozen) continue;
    const np = normalizePhone(l.phone);
    if (!np) continue;
    if (!phoneToLeadIds.has(np)) phoneToLeadIds.set(np, []);
    phoneToLeadIds.get(np)!.push(l.id);
  }
  const phones = [...phoneToLeadIds.keys()];
  const result: Record<string, DuplicateHolder[]> = {};
  if (phones.length === 0) return result;

  const today = scanDay(options.now ?? new Date());
  const memory = options.remember ? loadScanMemory(memberId) : null;
  const plan = options.remember
    ? planDuplicateScan(phones, memory, today, !!options.full)
    : { full: true, query: phones };

  try {
    const othersByPhone = await otherHoldersByPhone(plan.query, memberId);
    if (options.remember) {
      const found = plan.query.filter((p) => (othersByPhone[p]?.length ?? 0) > 0);
      saveScanMemory(memberId, nextDuplicateScanMemory(plan, phones, memory, today, found));
    }
    for (const [np, leadIds] of phoneToLeadIds) {
      const holders = othersByPhone[np];
      if (holders && holders.length > 0) {
        for (const lid of leadIds) result[lid] = holders;
      }
    }
  } catch {
    return {};
  }
  return result;
}

export interface DuplicateResolution {
  /** My lead-ids whose duplicate was settled (no longer shown in the Duplicates tab). */
  resolvedMyLeadIds: Set<string>;
  /** How many of MY leads were frozen (the other member kept the number). */
  frozeMineCount: number;
  /** How many duplicates I WON (the other member's lead was frozen). */
  wonCount: number;
}

/**
 * Auto-resolve duplicates among old admin-added numbers where NO sale is involved on either side.
 *
 * Rule (per business policy):
 *  - the first member to ENGAGE the number (status changed away from "not_called") keeps it,
 *    even if their lead was added later — calling first beats being added first;
 *  - if both or neither engaged, the earlier-created lead wins (first added);
 *  - ties broken by lead id so both members' clients compute the same winner.
 *
 * The loser's lead is frozen (frozenReason "duplicate_resolved") exactly like a takeover, so it
 * drops out of duplicate detection and its member can't keep working it. Duplicates where ANY
 * side has recorded a sale are left alone — those go through the proof/dispute flow instead.
 *
 * Deterministic + idempotent: whichever member's client runs first applies the same outcome.
 * All writes are best-effort; a permission failure just leaves the pair unresolved (still shown).
 */
export async function resolveNonSaleDuplicates(
  myLeads: Lead[],
  dupMap: Record<string, DuplicateHolder[]>,
  me: { uid: string; name: string },
): Promise<DuplicateResolution> {
  const res: DuplicateResolution = { resolvedMyLeadIds: new Set(), frozeMineCount: 0, wonCount: 0 };

  // Resolve member uids → display names so the frozen lead shows WHO kept the number
  // (1 cached read per distinct member, only when they win a duplicate).
  /*
    Each member's name — and whether they are still here (2026-10-19). A member deleted from My Team keeps
    their leads, and those leads won duplicates: Kusuma's own custom lead on 9885719740 was frozen in favour of
    a deleted member's, "kept by another member", with no one left to ask. A member who has LEFT (no `users`
    document, or switched off) never keeps a number: their unsold lead is closed instead. An unreadable profile
    counts as present — a network error must not take a number off anybody.
  */
  const memberCache = new Map<string, { name: string; gone: boolean }>([[me.uid, { name: me.name, gone: false }]]);
  const memberOf = async (uid: string): Promise<{ name: string; gone: boolean }> => {
    if (memberCache.has(uid)) return memberCache.get(uid)!;
    const m = { name: "another member", gone: false };
    try {
      const snap = await getDoc(doc(db, "users", uid));
      if (!snap.exists()) m.gone = true;
      else {
        const data = snap.data() as { name?: string; isActive?: boolean };
        m.name = data.name || m.name;
        m.gone = data.isActive === false;
      }
    } catch { /* fall back to generic, present */ }
    memberCache.set(uid, m);
    return m;
  };
  const memberNameOf = async (uid: string) => (await memberOf(uid)).name;

  for (const [myLeadId, allHolders] of Object.entries(dupMap)) {
    const mine = myLeads.find((l) => l.id === myLeadId);
    if (!mine || mine.frozen || mine.duplicateCleared) continue;

    // Departed members' unsold leads are closed, and they are no contender.
    const holders: DuplicateHolder[] = [];
    let closeFailed = false;
    for (const h of allHolders) {
      if (!h.saleDone && (await memberOf(h.memberId)).gone) {
        try {
          await updateDoc(doc(db, "leads", h.leadId), {
            frozen: true,
            frozenAt: Timestamp.now(),
            frozenReason: "member_left",
            takenOverBy: me.name,
            lastUpdated: serverTimestamp(),
          });
        } catch {
          closeFailed = true;
          holders.push(h);
        }
      } else {
        holders.push(h);
      }
    }
    if (holders.length === 0) {
      if (!closeFailed) { res.resolvedMyLeadIds.add(myLeadId); res.wonCount++; }
      continue;
    }

    // Any sale on either side → dispute flow (proof + admin decision), don't auto-resolve.
    if (mine.saleDone || holders.some((h) => h.saleDone)) continue;

    type Contender = { leadId: string; memberId: string; isMine: boolean; engaged: boolean; createdAt: number };
    const contenders: Contender[] = [
      {
        leadId: mine.id,
        memberId: me.uid,
        isMine: true,
        engaged: mine.status !== "not_called",
        createdAt: (mine.createdAt as any)?.seconds || 0,
      },
      ...holders.map((h) => ({
        leadId: h.leadId,
        memberId: h.memberId,
        isMine: false,
        engaged: h.status !== "not_called",
        createdAt: h.createdAtSeconds,
      })),
    ];

    const engagedOnes = contenders.filter((c) => c.engaged);
    const pool = engagedOnes.length === 1 ? engagedOnes : contenders;
    // Earliest created wins within the pool; deterministic tie-break on leadId.
    const winner = [...pool].sort((a, b) => (a.createdAt - b.createdAt) || (a.leadId < b.leadId ? -1 : 1))[0];
    const losers = contenders.filter((c) => c.leadId !== winner.leadId);

    const winnerName = await memberNameOf(winner.memberId);

    let allOk = true;
    for (const loser of losers) {
      try {
        await updateDoc(doc(db, "leads", loser.leadId), {
          frozen: true,
          frozenAt: Timestamp.now(),
          frozenReason: "duplicate_resolved",
          takenOverBy: winnerName,
          lastUpdated: serverTimestamp(),
        });
        if (loser.isMine) res.frozeMineCount++;
      } catch {
        allOk = false; // couldn't write (likely rules) — leave this pair visible as a duplicate
      }
    }
    if (allOk) {
      res.resolvedMyLeadIds.add(myLeadId);
      if (winner.isMine) res.wonCount++;
    }
  }
  return res;
}
