import { collection, getDocs, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/services/firebase";
import type { AppUser, Lead } from "@/types";

/**
 * Free-plan quota helpers.
 *
 * The old pattern — `onSnapshot(collection(db, "leads"))` + client-side filtering — re-reads
 * EVERY lead in the org on each page open, and `onSnapshot(collection(db, "users"))` does the
 * same for users. With several admins/members navigating all day this alone blew through the
 * 50K/day free read quota. These helpers scope reads to just the current admin's team.
 */

/** One-time fetch of a sales admin's team members (users change rarely — no listener needed). */
export async function fetchTeamMembers(adminUid: string): Promise<AppUser[]> {
  const snap = await getDocs(
    query(collection(db, "users"), where("role", "==", "sales_member"), where("createdBy", "==", adminUid)),
  );
  return snap.docs.map((d) => ({ uid: d.id, ...d.data() } as AppUser));
}

/**
 * How long a team's leads listener stays open after the last page using it closed. Moving between
 * the sales admin's Dashboard, Analytics, Leads Management, Sales Approvals and the Leaderboard
 * (each of which wants the same team's leads) then re-uses the open listener instead of reading
 * the whole team's leads again.
 */
export const TEAM_LEADS_LINGER_MS = 2 * 60_000;

/** One open listener for one exact list of member ids, shared by every page that asks for it. */
interface SharedTeamLeads {
  key: string;
  /** The `in` groups of ≤ 10 ids, in the order the ids were given. */
  chunks: string[][];
  /** Per chunk: the leads by id, the objects kept between snapshots (see `applySnapshot`). */
  byChunk: Map<number, Map<string, Lead>>;
  /** Per chunk: the merged order of its last snapshot. */
  ordered: Map<number, Lead[]>;
  /** The last merged list handed out, or null until every chunk has answered once. */
  current: Lead[] | null;
  /** One token per `subscribeTeamLeads` call still open (a Set of tokens, so the same callback may subscribe twice). */
  subscribers: Set<{ cb: (leads: Lead[]) => void }>;
  unsubs: (() => void)[];
  stopTimer: ReturnType<typeof setTimeout> | null;
  /** A chunk's listener failed: Firestore has closed it, so this entry is never handed to a new page. */
  broken: boolean;
}
const sharedTeamLeads = new Map<string, SharedTeamLeads>();

function stopShared(entry: SharedTeamLeads) {
  if (entry.stopTimer) clearTimeout(entry.stopTimer);
  entry.stopTimer = null;
  entry.unsubs.forEach((u) => u());
  entry.unsubs = [];
  if (sharedTeamLeads.get(entry.key) === entry) sharedTeamLeads.delete(entry.key);
}

function emitShared(entry: SharedTeamLeads) {
  if (entry.ordered.size !== entry.chunks.length) return;
  // Chunk order, then each chunk's snapshot order — the same merged order the page always got.
  const merged: Lead[] = [];
  for (let idx = 0; idx < entry.chunks.length; idx++) merged.push(...(entry.ordered.get(idx) ?? []));
  entry.current = merged;
  for (const sub of [...entry.subscribers]) if (entry.subscribers.has(sub)) sub.cb(merged);
}

/**
 * Live-listen to ONLY the given members' leads, using chunked `in` queries (10 ids per query)
 * instead of streaming the whole collection. Emits the merged list after every change, once all
 * chunks have delivered their first snapshot.
 *
 * ── One listener per team, shared (2027-01-02, read-quota audit) ──
 * Five sales pages each opened their own copy of this listener for the same team, so every move
 * between them read the whole team's leads again (a long-serving member alone has ~2,000). Now the
 * listener is kept per exact id list (same ids, same order — what `fetchTeamMembers` gives every
 * page): the first page starts it, every later page gets the list it already holds at once, and it
 * closes `TEAM_LEADS_LINGER_MS` after the last page left. Each snapshot is applied through
 * `docChanges()`: an unchanged lead keeps its object, so a page's memos keyed on a lead see no change.
 * Every page gets the same leads, in the same order, as it did with its own listener. A chunk that
 * fails (rules / quota) still counts as empty for the pages already open, as before, but the broken
 * listener is never handed to a page opened later — that page opens a fresh one, as it used to.
 * The list handed out is shared between pages: treat it (and its leads) as read-only, as every page
 * already does (they `filter` / `map`, never sort in place).
 */
export function subscribeTeamLeads(memberIds: string[], cb: (leads: Lead[]) => void): () => void {
  const ids = [...new Set(memberIds)].filter(Boolean);
  if (ids.length === 0) {
    cb([]);
    return () => {};
  }
  const key = ids.join(",");
  let entry = sharedTeamLeads.get(key);
  if (!entry || entry.broken) {
    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += 10) chunks.push(ids.slice(i, i + 10));
    const created: SharedTeamLeads = {
      key, chunks, byChunk: new Map(), ordered: new Map(), current: null,
      subscribers: new Set(), unsubs: [], stopTimer: null, broken: false,
    };
    entry = created;
    sharedTeamLeads.set(key, created);
    created.unsubs = chunks.map((chunk, idx) =>
      onSnapshot(
        query(collection(db, "leads"), where("assignedTo", "in", chunk)),
        (snap) => {
          // Keep the objects of unchanged leads: only what `docChanges()` names is rebuilt.
          const known = created.byChunk.get(idx) ?? new Map<string, Lead>();
          for (const change of snap.docChanges()) {
            if (change.type === "removed") known.delete(change.doc.id);
            else known.set(change.doc.id, { id: change.doc.id, ...change.doc.data() } as Lead);
          }
          created.byChunk.set(idx, known);
          // The snapshot's own order; a lead the map somehow lacks is read from the snapshot itself.
          created.ordered.set(idx, snap.docs.map((d) => {
            let lead = known.get(d.id);
            if (!lead) { lead = { id: d.id, ...d.data() } as Lead; known.set(d.id, lead); }
            return lead;
          }));
          emitShared(created);
        },
        () => {
          // A failed chunk (rules / quota) must not hang the page in "loading" forever —
          // treat it as empty and still emit what the other chunks delivered.
          created.broken = true;
          if (sharedTeamLeads.get(key) === created) sharedTeamLeads.delete(key);
          created.byChunk.set(idx, new Map());
          created.ordered.set(idx, []);
          emitShared(created);
        },
      ),
    );
  }

  const shared = entry;
  if (shared.stopTimer) { clearTimeout(shared.stopTimer); shared.stopTimer = null; }
  const sub = { cb };
  shared.subscribers.add(sub);
  // A page joining an open listener gets what it holds — asynchronously, as a first snapshot arrives.
  if (shared.current) {
    queueMicrotask(() => { if (shared.subscribers.has(sub) && shared.current) sub.cb(shared.current); });
  }

  let closed = false;
  return () => {
    if (closed) return;
    closed = true;
    shared.subscribers.delete(sub);
    if (shared.subscribers.size > 0) return;
    // A broken listener has nothing worth keeping; a healthy one waits for the next page a while.
    if (shared.broken) { stopShared(shared); return; }
    shared.stopTimer = setTimeout(() => stopShared(shared), TEAM_LEADS_LINGER_MS);
  };
}

/** Live-listen to a single member's leads (member detail / history pages). */
export function subscribeMemberLeads(memberId: string, cb: (leads: Lead[]) => void): () => void {
  return onSnapshot(
    query(collection(db, "leads"), where("assignedTo", "==", memberId)),
    (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Lead))),
    () => cb([]), // error → emit empty so the page renders instead of hanging
  );
}
