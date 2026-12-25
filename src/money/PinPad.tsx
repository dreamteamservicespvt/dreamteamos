import { useCallback, useEffect, useRef, useState } from "react";
import { Delete } from "lucide-react";
import { feel } from "@/components/money/feel";
import { isEasyPin, PIN_LENGTH } from "@/utils/appPin";

/** How long a wrong one is shown before the dots are empty again. Whoever types on sooner is not held up. */
const WRONG_MS = 420;

/**
 * Four dots and ten keys, like the phone's own. A key counts when the finger comes down on it, so fast typing loses nothing; the fourth digit asks by
 * itself (`onPin`: true = taken). On a computer the keyboard types too.
 */
export default function PinPad({ onPin, onType }: { onPin: (pin: string) => boolean | Promise<boolean>; /** A key was pressed: somebody is typing. */ onType?: () => void }) {
  const [count, setCount] = useState(0);
  const [wrong, setWrong] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const typed = useRef(""), asking = useRef(false), alive = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const latest = useRef(onPin);
  latest.current = onPin;
  const typing = useRef(onType);
  typing.current = onType;
  useEffect(() => { alive.current = true; return () => { alive.current = false; clearTimeout(timer.current); }; }, []);

  const show = (pin: string) => { typed.current = pin; setCount(pin.length); };
  const press = useCallback(async (key: string) => {
    typing.current?.();
    if (asking.current) return;
    clearTimeout(timer.current); setWrong(false);
    if (key === "back") { show(typed.current.slice(0, -1)); return; }
    show(typed.current + key);
    if (typed.current.length < PIN_LENGTH) return;
    const pin = typed.current;
    typed.current = ""; asking.current = true;
    const taken = await latest.current(pin);
    asking.current = false;
    if (!alive.current) return;
    if (taken) { setCount(0); return; }
    feel("wrong"); setWrong(true);
    timer.current = setTimeout(() => { setWrong(false); setCount(typed.current.length); }, WRONG_MS);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The app locked over a pad that chooses a new PIN: what is typed now is for the lock alone.
      const lock = document.querySelector("[data-lock]");
      if (lock && !lock.contains(box.current)) return;
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement | null)?.closest?.("input, textarea, select")) return;
      if (/^\d$/.test(e.key)) void press(e.key); else if (e.key === "Backspace") void press("back"); else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [press]);

  /** The finger's own click comes after it: that one is not a second digit. A click alone is a keyboard's, or a screen reader's. */
  const down = useRef<string | null>(null);
  const on = (key: string) => ({
    onPointerDown: (e: React.PointerEvent) => { if (e.button > 0) return; down.current = key; void press(key); },
    onClick: () => { const was = down.current; down.current = null; if (was !== key) void press(key); },
  });
  return (
    <div ref={box} className="mn-pad" data-typed={count} data-wrong={wrong || undefined} data-test="pin-pad">
      <p className="mn-pad-dots" role="img" aria-label={`${count} of ${PIN_LENGTH} digits typed`}>{Array.from({ length: PIN_LENGTH }, (_, i) => <i key={i} data-on={i < count || undefined} />)}</p>
      <div className="mn-pad-keys">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => <button type="button" key={d} {...on(d)} data-test={`pin-${d}`}>{d}</button>)}
        <span />
        <button type="button" {...on("0")} data-test="pin-0">0</button>
        <button type="button" className="is-sign" {...on("back")} disabled={!count} aria-label="Delete the last digit" data-test="pin-back"><Delete size={26} strokeWidth={1.7} aria-hidden="true" /></button>
      </div>
    </div>
  );
}

/** A new PIN, typed twice. */
export function usePinChoice(onChosen: (pin: string) => void) {
  const [first, setFirst] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const onPin = (pin: string): boolean => {
    setSaid(null);
    if (first === null) {
      if (isEasyPin(pin)) { setSaid("That one is too easy to guess. Choose another."); return false; }
      setFirst(pin);
      return true;
    }
    if (pin !== first) { setFirst(null); setSaid("The two were not the same. Choose it once more."); return false; }
    onChosen(pin);
    return true;
  };
  return {
    title: first === null ? "Choose a PIN" : "The same PIN again",
    line: <p className={`mn-pad-line${said ? " is-wrong" : ""}`} role={said ? "alert" : undefined} data-test={said ? "gate-error" : undefined}>{said ?? (first === null ? "Four digits. They open only this app, on this device." : "To be sure it is typed right.")}</p>,
    pad: <PinPad onPin={onPin} />,
  };
}
