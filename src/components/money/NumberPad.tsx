import { useEffect, useRef, useState } from "react";
import { Delete, Minus, Plus, X } from "lucide-react";
import { groupDigits, useMedia } from "@/components/money/screen";
import { hasSense } from "@/components/money/feel";
import { isSum, press, sumInWords, totalOf, type PadKey } from "@/utils/amountSum";
import "@/components/money/pad.css";

/**
 * ── The form's own number pad (2026-12-25) ──
 *
 * On a phone the system keyboard covered the accounts and the categories: one typed, put the keyboard away, chose, and scrolled for the button. This pad
 * stands in the form's foot from the start, half as high, and knows + − ×. It goes away when the form is pulled or words are typed, and comes back with
 * a tap on the amount. A computer keeps its keyboard: there is no pad there.
 */

export interface Pad {
  /** This is a phone, so there is a pad at all. */
  has: boolean;
  open: boolean;
  setOpen: (open: boolean) => void;
  /** "120 + 45", while it is a sum. */
  words: string;
  key: (k: PadKey) => void;
}

/** `redraw`: + changes no amount, so the page behind would not draw again, and the sign showed only with the next digit. */
export function usePad(value: string, onChange: (amount: string) => void, startOpen: boolean): Pad {
  const has = useMedia("(max-width: 639px) and (pointer: coarse)");
  const [open, setOpen] = useState(startOpen);
  const sum = useRef(value), [, redraw] = useState(0);
  // Changed from outside (a screenshot, a suggestion, a real keyboard): the sum of before is over.
  if (totalOf(sum.current) !== value) sum.current = value;
  return {
    has, open: has && open, setOpen,
    words: isSum(sum.current) ? sumInWords(sum.current, groupDigits) : "",
    key: (k) => { const next = press(sum.current, k); if (next === sum.current) return; sum.current = next; redraw((n) => n + 1); onChange(totalOf(next)); },
  };
}

type Key = { k: PadKey; twice?: true; name?: string; face: React.ReactNode; sign?: true };
const digit = (d: string): Key => ({ k: d as PadKey, face: d });
const KEYS: Key[] = [
  digit("1"), digit("2"), digit("3"), { k: "back", name: "Delete the last digit", face: <Delete size={23} strokeWidth={1.9} />, sign: true },
  digit("4"), digit("5"), digit("6"), { k: "+", name: "Plus", face: <Plus size={22} strokeWidth={2} />, sign: true },
  digit("7"), digit("8"), digit("9"), { k: "-", name: "Minus", face: <Minus size={22} strokeWidth={2} />, sign: true },
  { k: ".", name: "Point", face: "." }, digit("0"), { k: "0", twice: true, name: "Two zeros", face: "00" }, { k: "*", name: "Times", face: <X size={21} strokeWidth={2} />, sign: true },
];

export default function NumberPad({ pad }: { pad: Pad }) {
  const held = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(held.current), []);
  if (!pad.has) return null;
  const hit = (x: Key) => {
    if (hasSense("trembles")) try { navigator.vibrate?.(7); } catch { /* not allowed here */ }
    pad.key(x.k);
    if (x.twice) pad.key(x.k);
  };
  return (
    <div className="np" data-open={pad.open || undefined} {...(!pad.open && { inert: "" })} data-test="pad">
      <div className="np-in">
        <div className="np-keys" role="group" aria-label="Number pad" onContextMenu={(e) => e.preventDefault()}>
          {KEYS.map((x) => (
            // The finger's touch counts, not its lifting: two thumbs type faster than clicks are made. A click without a finger is a screen reader's or a key's.
            <button type="button" key={x.name ?? x.k} className="np-key" data-sign={x.sign} aria-label={x.name}
              onPointerDown={(e) => {
                if (e.button) return;
                hit(x);
                if (x.k === "back") { clearTimeout(held.current); held.current = setTimeout(() => pad.key("clear"), 480); }
              }}
              onPointerUp={() => clearTimeout(held.current)} onPointerCancel={() => clearTimeout(held.current)} onPointerLeave={() => clearTimeout(held.current)}
              onMouseDown={(e) => e.preventDefault()} onClick={(e) => { if (e.detail === 0) hit(x); }}>{x.face}</button>
          ))}
        </div>
      </div>
    </div>
  );
}
