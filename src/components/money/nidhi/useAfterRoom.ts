import { useEffect, useRef } from "react";
import type { Item, Nidhi } from "@/services/nidhi/nidhi";

export type SavedItem = Extract<Item, { who: "saved" }>;
const savedBy = (nidhi: Nidhi | undefined): SavedItem[] => (nidhi?.get().items ?? []).filter((i): i is SavedItem => i.who === "saved");

/**
 * Her room lies over the page. When the page is seen again, `seen` is told what was saved there in the meantime and not taken back: whoever closed the room
 * sees on the page that it is really in the book, and can still undo it.
 */
export function useAfterRoom(open: boolean, nidhi: Nidhi | undefined, seen: (saved: SavedItem[]) => void): void {
  const latest = useRef(seen);
  latest.current = seen;
  /** The last thing saved before the room was opened; null while it is closed. */
  const from = useRef<number | null>(null);
  useEffect(() => {
    if (open) { from.current ??= savedBy(nidhi).pop()?.id ?? 0; return; }
    const before = from.current;
    if (before === null) return;
    from.current = null;
    latest.current(savedBy(nidhi).filter((i) => i.id > before && !i.undone));
  }, [open, nidhi]);
}
