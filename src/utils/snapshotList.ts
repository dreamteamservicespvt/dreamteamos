/**
 * Turning a live query's snapshot into a list WITHOUT rebuilding the rows that did not change.
 *
 * ── Why (2027-01-02, performance audit) ───────────────────────────────────────────────────────
 * The session listeners (`useMyLeadsSync`, `useMyOrdersSync`) used to answer every snapshot with
 * `snap.docs.map((d) => ({ id: d.id, ...d.data() }))`: one saved note on ONE lead rebuilt all ~3,000
 * lead objects of a long-serving member, so every `useMemo` keyed on an item (and every
 * `React.memo` row) saw "everything changed" and recomputed. Firestore already says which documents
 * changed (`docChanges()`); the rest keep the very object they had, so only the touched rows are new.
 *
 * ── What stays exactly as before ──────────────────────────────────────────────────────────────
 * The ORDER is always `snap.docs` — the same order the full rebuild gave (Firestore's query order; by
 * document id when the query has no `orderBy`). We only decide, per document, whether to reuse the
 * previous object or build a new one, so the result is element-for-element equal to a full rebuild.
 * A document is rebuilt when its change is `added` / `modified`, or when we had no object for it (a
 * safety net: never keep a stale row because a change was missed). When nothing at all changed the
 * previous ARRAY itself is returned, so consumers keyed on the list do not recompute either.
 *
 * Pure (no Firestore import): it works on the snapshot's shape, so it is unit-tested with
 * `src/test/memoryFirestore.ts` and cannot drift from the SDK's own objects.
 */

/** The parts of a Firestore `QuerySnapshot` this needs. */
export interface SnapshotLike<D> {
  docs: readonly D[];
  docChanges: () => readonly { type: string; doc: { id: string } }[];
}

export function listFromSnapshot<T extends { id: string }, D extends { id: string }>(
  prev: readonly T[] | null,
  snap: SnapshotLike<D>,
  build: (doc: D) => T,
): T[] {
  // The first snapshot of a listener has nothing to reuse: build it the ordinary way.
  if (!prev) return snap.docs.map(build);

  const rebuilt = new Set<string>();
  for (const c of snap.docChanges()) if (c.type !== "removed") rebuilt.add(c.doc.id);

  const before = new Map<string, T>();
  for (const row of prev) before.set(row.id, row);

  let same = snap.docs.length === prev.length;
  const next = snap.docs.map((d, i) => {
    const kept = rebuilt.has(d.id) ? undefined : before.get(d.id);
    const row = kept ?? build(d);
    if (same && row !== prev[i]) same = false;
    return row;
  });
  // Nothing changed (same rows, same order): hand back the list the consumers already have.
  return same ? (prev as T[]) : next;
}
