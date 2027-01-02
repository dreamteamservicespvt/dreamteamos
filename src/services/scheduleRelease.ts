import { collection, getDocs, doc, query, where, writeBatch, serverTimestamp } from "firebase/firestore";
import { db } from "@/services/firebase";
import { format, subDays } from "date-fns";
import type { SchedulePool } from "@/types";

/**
 * Firestore allows at most 500 writes in one batch. A day's release is `dailyLimit` new leads + the pool's
 * own update, so a normal day is one batch; a very large `dailyLimit` is split, never refused.
 */
const MAX_BATCH_WRITES = 500;

/**
 * Process all active schedule pools for a given admin.
 * For each pool, check if:
 * 1. It hasn't been released today yet
 * 2. The assigned member meets the min completion % from yesterday
 * 3. There are remaining numbers to release
 *
 * If all conditions are met, release the next batch of numbers as leads.
 * Returns a summary of what was released.
 *
 * ── Why the reads are scoped (2027-01-02, read-quota audit) ──
 * This runs every time a sales admin opens their Dashboard. It used to read the WHOLE `schedulePools`
 * collection and the WHOLE `leads` collection (every member of every team, thousands of documents) and then
 * filter in the browser, even on a day when nothing was due. Now:
 *  - pools: `where createdBy == admin` + `where isActive == true` (two equality filters — Firestore merges the
 *    single-field indexes, no composite index). Pools are only ever written with `isActive: true | false`
 *    (ScheduleNumbers / MemberLeadsDetail create with `true`, Pause/Activate writes `!pool.isActive`), so
 *    `== true` is the same set as the old truthy `p.isActive` check;
 *  - when no pool is due today (released already, or nothing left) it returns before reading a single lead;
 *  - the completion check and the "C<n>" numbering read only the pool member's own leads
 *    (`where assignedTo == member`) — exactly the `l.assignedTo === memberId` filter it did in JS.
 *    Each member's leads are read ONCE per run, before the first write, and reused for a second pool of the
 *    same member, because the old code also worked from one read taken before any release (same completion,
 *    same "C<n>" names);
 *  - the new leads go in `writeBatch`es (≤ 500 writes) instead of one `addDoc` round-trip each, with the
 *    pool's own update in the same batch as the last leads — a failure half-way no longer leaves released
 *    leads behind with the pool still saying "not released today". Same document data as before.
 */
export async function processScheduledPools(adminUid: string): Promise<{ released: number; blocked: number; done: number }> {
  const todayStr = format(new Date(), "yyyy-MM-dd");
  const yesterdayStr = format(subDays(new Date(), 1), "yyyy-MM-dd");

  // This admin's active pools only.
  const poolsSnap = await getDocs(query(
    collection(db, "schedulePools"),
    where("createdBy", "==", adminUid),
    where("isActive", "==", true),
  ));
  const activePools = poolsSnap.docs.map((d) => ({ id: d.id, ...d.data() } as SchedulePool));

  let released = 0;
  let blocked = 0;
  let done = 0;

  // The same two early exits, in the same order, as the old loop: "released today" first, then "done".
  const duePools: SchedulePool[] = [];
  for (const pool of activePools) {
    // Skip if already released today
    if (pool.lastReleasedDate === todayStr) continue;
    const remaining = pool.numbers.length - pool.releasedCount;
    if (remaining <= 0) {
      done++;
      continue;
    }
    duePools.push(pool);
  }
  // Nothing due today → no lead is read at all.
  if (duePools.length === 0) return { released, blocked, done };

  // One read per member, all taken before the first write (see the banner).
  const memberIds = [...new Set(duePools.map((p) => p.assignedTo))];
  const leadsByMember = new Map<string, any[]>();
  await Promise.all(memberIds.map(async (memberId) => {
    const snap = await getDocs(query(collection(db, "leads"), where("assignedTo", "==", memberId)));
    leadsByMember.set(memberId, snap.docs.map((d) => ({ id: d.id, ...d.data() } as any)));
  }));

  for (const pool of duePools) {
    const remaining = pool.numbers.length - pool.releasedCount;
    const memberId = pool.assignedTo;
    const memberLeads = leadsByMember.get(memberId) ?? [];

    // Check yesterday's completion
    const yesterdayLeads = memberLeads.filter((l: any) => {
      const ts = l.createdAt?.seconds;
      if (!ts) return false;
      return format(new Date(ts * 1000), "yyyy-MM-dd") === yesterdayStr;
    });

    if (yesterdayLeads.length > 0) {
      const calledYesterday = yesterdayLeads.filter((l: any) => l.status !== "not_called").length;
      const completionPct = Math.round((calledYesterday / yesterdayLeads.length) * 100);
      if (completionPct < pool.minCompletionPercent) {
        blocked++;
        continue;
      }
    }

    // Release the next batch
    const batchSize = Math.min(pool.dailyLimit, remaining);
    const nextNumbers = pool.numbers.slice(pool.releasedCount, pool.releasedCount + batchSize);
    const existingCount = memberLeads.length;

    // Every write of this pool's release, in order; committed in chunks of ≤ 500, the pool's update last.
    type Batch = ReturnType<typeof writeBatch>;
    const writes: ((b: Batch) => void)[] = nextNumbers.map((phone, i) => (b: Batch) => {
      b.set(doc(collection(db, "leads")), {
        assignedTo: memberId,
        assignedBy: adminUid,
        phone,
        displayName: `C${existingCount + i + 1}`,
        status: "not_called",
        notes: "",
        saleDone: false,
        lastUpdated: serverTimestamp(),
        createdAt: serverTimestamp(),
      });
    });
    writes.push((b: Batch) => {
      b.update(doc(db, "schedulePools", pool.id), {
        releasedCount: pool.releasedCount + batchSize,
        lastReleasedAt: serverTimestamp(),
        lastReleasedDate: todayStr,
      });
    });
    for (let start = 0; start < writes.length; start += MAX_BATCH_WRITES) {
      const batch = writeBatch(db);
      for (const write of writes.slice(start, start + MAX_BATCH_WRITES)) write(batch);
      await batch.commit();
    }

    released += batchSize;
  }

  return { released, blocked, done };
}
