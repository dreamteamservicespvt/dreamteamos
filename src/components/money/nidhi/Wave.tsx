import { useEffect, useRef } from "react";

const BARS = 31;

/** Both voices as a line of bars, the newest in the middle: orange is the person, rose is Nidhi. Moved directly: nothing is drawn anew for it. */
export default function Wave({ levels, on }: { levels: () => { me: number; her: number }; on: boolean }) {
  const line = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bars = [...(line.current?.children ?? [])] as HTMLElement[];
    if (!on) { for (const b of bars) b.style.transform = ""; return; }
    const past = new Array<number>(Math.ceil(BARS / 2)).fill(0);
    let hers = false;
    const step = () => {
      const { me, her } = levels(), v = Math.max(me, her);
      if (v > 0.06) hers = her >= me;
      past.pop(); past.unshift(v);
      line.current?.toggleAttribute("data-hers", hers);
      bars.forEach((b, i) => {
        const from = Math.abs(i - (BARS - 1) / 2), edge = 1 - (from / (BARS / 2)) ** 2 * 0.7;
        b.style.transform = `scaleY(${Math.max(0.1, Math.min(1, past[Math.round(from)] * 1.15 * edge)).toFixed(3)})`;
      });
    };
    const timer = setInterval(step, 55);
    return () => clearInterval(timer);
  }, [levels, on]);
  return <div className="nd-wave" ref={line} aria-hidden="true">{Array.from({ length: BARS }, (_, i) => <i key={i} />)}</div>;
}
