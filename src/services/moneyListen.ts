import { onSnapshot, type Query, type QuerySnapshot } from "firebase/firestore";

/**
 * A listener that also says whose word it is: the server's (true), or only what this device had kept from the last time (false).
 *
 * The page may show what was kept, but a balance typed "as of now" is counted from everything that moved until now (`accountsChange`), so it
 * waits for the server (2026-12-23). That needs the changes of who says it as well; the records come again only when something in them changed.
 */
export function listenWithWord(q: Query, onRecords: (snap: QuerySnapshot) => void, onWord: (sure: boolean) => void, onRefused: (e: Error) => void): () => void {
  let given = false;
  return onSnapshot(q, { includeMetadataChanges: true }, (snap) => {
    if (!given || snap.docChanges().length > 0) { given = true; onRecords(snap); }
    onWord(!snap.metadata.fromCache);
  }, (e) => { onRefused(e); onWord(true); }); // nothing more will come
}

/** Told for each part of the book by its name. */
export type OnWord = (part: string, sure: boolean) => void;
