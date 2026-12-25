import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Plus } from "lucide-react";
import { CategoryTile } from "@/components/money/parts";
import { shortCategory } from "@/components/money/categoryStyle";
import { useCover } from "@/components/money/cover";
import { formatMoney } from "@/utils/formatters";
import type { Habit } from "@/utils/moneyHabits";

/** The check stays this long, and until then the same thing is not added twice by a second touch. */
const CHECK_MS = 2_400;

/**
 * One tap, one entry (here, and in Nidhi's room): the same thing is not added twice by a second touch, and tea and petrol tapped one after the other are
 * both added, however slow the line is.
 */
export function useOneTap(add: (h: Habit) => Promise<boolean>): { stateOf: (key: string) => "busy" | "done" | undefined; tap: (h: Habit) => void } {
  const state = useRef(new Map<string, "busy" | "done">()), timers = useRef(new Set<ReturnType<typeof setTimeout>>()), latest = useRef(add);
  latest.current = add;
  const [, draw] = useState(0);
  useEffect(() => { const all = timers.current; return () => all.forEach(clearTimeout); }, []);
  const put = useCallback((key: string, to: "busy" | "done" | null) => { if (to) state.current.set(key, to); else state.current.delete(key); draw((n) => n + 1); }, []);
  const tap = useCallback((h: Habit) => {
    if (state.current.has(h.key)) return;
    put(h.key, "busy");
    void latest.current(h).catch(() => false).then((ok) => {
      put(h.key, ok ? "done" : null);
      if (ok) timers.current.add(setTimeout(() => put(h.key, null), CHECK_MS));
    });
  }, [put]);
  return { stateOf: (key) => state.current.get(key), tap };
}

/** Tea, petrol, water: what is paid every few days, like "order again" in a food app. One tap and it is in the book for today; Undo is in the message. */
export default function AddAgain({ habits, onAdd }: { habits: Habit[]; onAdd: (h: Habit) => Promise<boolean> }) {
  const cover = useCover();
  const { stateOf, tap } = useOneTap(onAdd);
  if (habits.length === 0) return null;
  return (
    <section className="mn-again" aria-label="Add again" data-test="add-again">
      <h3>Add again</h3>
      <ul>
        {habits.map((h) => {
          const name = h.description || shortCategory(h.category), state = stateOf(h.key), ready = state === "done";
          return (
            <li key={h.key}>
              <button type="button" onClick={() => tap(h)} aria-disabled={state === "busy" || undefined} data-done={ready || undefined} data-test="again"
                aria-label={`Add ${name}, ${cover(formatMoney(h.amount))}, for today${h.today ? ". It is in the book once today already." : ""}`}>
                <CategoryTile category={h.category} size="small" />
                <span><b>{name}</b><small className="mn-num">{cover(formatMoney(h.amount))}{h.today && !ready ? " · added today" : ""}</small></span>
                <i aria-hidden="true">{ready ? <Check size={15} strokeWidth={3} /> : <Plus size={15} strokeWidth={2.8} />}</i>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
