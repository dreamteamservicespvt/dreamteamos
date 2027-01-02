/**
 * What a device remembers between sessions about My Leads' duplicate scan (2027-01-02, owner:
 * "sales login must be very fast"). Pure rules; services/duplicateLeads reads and writes the memory.
 *
 * ── Why ──
 * The scan (`findMemberDuplicates`) asks, for EVERY number of the member's leads, whether another
 * member holds it: `where("phone", "in", 10 numbers)` — ~300 queries and their reads for a member
 * with 3,000 leads, once per session. A salesperson opens the app many times a day (every reload of
 * a phone's browser is a new session), so the same 3,000 numbers were asked again and again.
 *
 * ── What is kept ──
 * Per member (the key carries the uid), in localStorage: the India day of the last FULL scan, the
 * numbers it (and later scans that day) covered, and which of them had another holder. Numbers
 * only: no lead, no holder, no name. On a later session the same day only these are asked again:
 *   - numbers not covered yet (leads that are new, or came back from frozen / cleared), and
 *   - numbers that HAD another holder (so the holders' status, sale and age — what
 *     `resolveNonSaleDuplicates` decides the auto-freeze on — are always read fresh).
 * Every number covered and clean earlier today is taken as still clean. The first session of a day,
 * "Recheck", and a missing, unreadable or foreign-shaped memory run the full scan as before.
 *
 * ── The one thing an incremental scan does not see ──
 * A number found clean at today's full scan that ANOTHER member gets later today (an admin hands it
 * out, or a takeover after the 24-hour reservation) shows as a duplicate from the next day's full
 * scan, or at once on "Recheck". A member cannot simply claim a colleague's live number meanwhile:
 * `numberLock.claimNumber` is a transaction on `numberLocks/{phone}` that refuses a number another
 * member reserved (24 h) or sold (sale-freeze).
 */
import { format } from "date-fns";

/** Bump when the stored shape changes: an older memory is then ignored (a full scan). */
export const DUPLICATE_SCAN_MEMORY_VERSION = 1;

export interface DuplicateScanMemory {
  v: typeof DUPLICATE_SCAN_MEMORY_VERSION;
  /** The India day ("yyyy-MM-dd", device-local) of the last FULL scan. */
  lastFullScanDay: string;
  /** Normalised numbers covered since that full scan (the member's unfrozen leads at the last scan). */
  phones: string[];
  /** The covered numbers that had another member's live lead at the last scan. */
  dupPhones: string[];
}

export const duplicateScanMemoryKey = (uid: string) => `dts_dup_scan_${uid}`;

/** The device's local day — India for this team. Never `toISOString().slice(0, 10)` (the UTC day). */
export const scanDay = (now: Date) => format(now, "yyyy-MM-dd");

const isStringList = (x: unknown): x is string[] => Array.isArray(x) && x.every((p) => typeof p === "string");

/** The stored memory, or null when there is none or it is not exactly the shape written (→ full scan). */
export function readDuplicateScanMemory(raw: string | null | undefined): DuplicateScanMemory | null {
  if (!raw) return null;
  try {
    const m = JSON.parse(raw) as Partial<DuplicateScanMemory> | null;
    if (!m || typeof m !== "object") return null;
    if (m.v !== DUPLICATE_SCAN_MEMORY_VERSION) return null;
    if (typeof m.lastFullScanDay !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(m.lastFullScanDay)) return null;
    if (!isStringList(m.phones) || !isStringList(m.dupPhones)) return null;
    return { v: DUPLICATE_SCAN_MEMORY_VERSION, lastFullScanDay: m.lastFullScanDay, phones: m.phones, dupPhones: m.dupPhones };
  } catch {
    return null;
  }
}

export interface DuplicateScanPlan {
  /** True = every number is asked (first scan of the day, Recheck, no usable memory). */
  full: boolean;
  /** The numbers to ask Firestore about, in the order given. */
  query: string[];
}

/** Which of the member's numbers (`phonesNow`, normalised, unique) this scan must ask about. */
export function planDuplicateScan(
  phonesNow: string[],
  memory: DuplicateScanMemory | null,
  today: string,
  forceFull = false,
): DuplicateScanPlan {
  if (forceFull || !memory || memory.lastFullScanDay !== today) return { full: true, query: phonesNow };
  const covered = new Set(memory.phones);
  const dup = new Set(memory.dupPhones);
  return { full: false, query: phonesNow.filter((p) => !covered.has(p) || dup.has(p)) };
}

/**
 * The memory after a scan that SUCCEEDED. Every number of `phonesNow` is now covered (asked just
 * now, or clean at an earlier scan today); `foundDupPhones` are the asked numbers that had another
 * holder — a number asked again and no longer held elsewhere leaves the list. Numbers that left the
 * member's list are dropped, so the memory stays the size of the list.
 */
export function nextDuplicateScanMemory(
  plan: DuplicateScanPlan,
  phonesNow: string[],
  memory: DuplicateScanMemory | null,
  today: string,
  foundDupPhones: Iterable<string>,
): DuplicateScanMemory {
  const now = new Set(phonesNow);
  return {
    v: DUPLICATE_SCAN_MEMORY_VERSION,
    lastFullScanDay: plan.full || !memory ? today : memory.lastFullScanDay,
    phones: [...now],
    dupPhones: [...new Set(foundDupPhones)].filter((p) => now.has(p)),
  };
}
