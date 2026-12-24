import { onSnapshot, type Query, type QuerySnapshot } from "firebase/firestore";

/**
 * A listener that also says whose word it is: the server's (true), or only what this device had kept from the last time (false).
 *
 * The page may show what was kept, but a balance typed "as of now" is counted from everything that moved until now (`accountsChange`), so it
 * waits for the server (2026-12-23). That needs the changes of who says it as well; the records come again only when something in them changed.
 */
const PASSING = /unavailable|resource-exhausted|internal|deadline-exceeded|unknown|aborted|cancelled|data-loss/;
const AGAIN_MS = [3000, 8000, 15_000, 30_000, 60_000];
const troubled = new Set<() => void>();
/** Told when a part of the book does not answer, once until it does; it is asked again by itself. */
export function whenTroubled(tell: () => void): () => void { troubled.add(tell); return () => { troubled.delete(tell); }; }

/**
 * A listener that ends for a passing reason (the server is busy, the day's reads are used up) begins again by itself (2026-12-24). It used to
 * be taken for an empty list, and the balance was shown without it: a wrong figure, and no word about it. What was here stays; what never
 * came is still "loading". Only a refusal is final.
 */
export function keepListening(listen: (onEnd: (e: Error) => void, alive: () => void) => () => void, onWord: (sure: boolean) => void, onRefused: (e: Error) => void): () => void {
  let stop = () => {}, timer: ReturnType<typeof setTimeout> | undefined, tries = 0, over = false;
  const begin = () => {
    stop = listen((e) => {
      if (over) return;
      if (!PASSING.test(String((e as { code?: unknown }).code ?? ""))) { onRefused(e); return; }
      onWord(false);
      if (tries === 0) troubled.forEach((tell) => tell());
      timer = setTimeout(begin, AGAIN_MS[Math.min(tries++, AGAIN_MS.length - 1)]);
    }, () => { tries = 0; });
  };
  begin();
  return () => { over = true; clearTimeout(timer); stop(); };
}

export function listenWithWord(q: Query, onRecords: (snap: QuerySnapshot) => void, onWord: (sure: boolean) => void, onRefused: (e: Error) => void): () => void {
  let given = false;
  return keepListening((onEnd, alive) => onSnapshot(q, { includeMetadataChanges: true }, (snap) => {
    if (!snap.metadata.fromCache) alive();
    if (!given || snap.docChanges().length > 0) { given = true; onRecords(snap); }
    onWord(!snap.metadata.fromCache);
  }, onEnd), onWord, (e) => { onRefused(e); onWord(true); }); // nothing more will come
}

/** Told for each part of the book by its name. */
export type OnWord = (part: string, sure: boolean) => void;
