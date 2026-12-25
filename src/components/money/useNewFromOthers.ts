import { useCallback, useEffect, useMemo, useState } from "react";
import type { LedgerLine } from "@/utils/moneyAccounts";
import { newFromOthers } from "@/utils/moneyDays";

/**
 * What the other admins wrote down since this phone last looked. Kept on the phone and counted by the book's own clock (the newest entry it has shown),
 * so a phone whose clock is wrong misses nothing. The first time there is no news: the whole book would be some.
 */
type Seen = { all: number; [uid: string]: number };
const keyOf = (uid: string) => `dts.money.seen.${uid}`;
const read = (uid: string): Seen | null => { try { const s = JSON.parse(localStorage.getItem(keyOf(uid)) ?? "null"); return typeof s?.all === "number" ? s : null; } catch { return null; } };

export function useNewFromOthers(lines: LedgerLine[], uid: string, ready: boolean) {
  const [seen, setSeen] = useState<Seen | null>(() => read(uid));
  const newest = useMemo(() => lines.reduce((n, l) => (l.createdAtSec > n && Number.isFinite(l.createdAtSec) ? l.createdAtSec : n), 0), [lines]);
  const keep = useCallback((next: Seen) => {
    setSeen(next);
    try { localStorage.setItem(keyOf(uid), JSON.stringify(next)); } catch { /* private mode: until the app is opened again */ }
  }, [uid]);
  useEffect(() => { if (ready && !seen) keep({ all: newest }); }, [ready, seen, newest, keep]);
  const from = useMemo(() => (ready && seen ? newFromOthers(lines, uid, (who) => Math.max(seen.all, seen[who] ?? 0), Date.now()) : []), [ready, seen, lines, uid]);
  /** One person's, or everybody's. */
  return { from, seen: (who?: string) => keep(who ? { ...(seen ?? { all: 0 }), [who]: newest } : { all: newest }) };
}
