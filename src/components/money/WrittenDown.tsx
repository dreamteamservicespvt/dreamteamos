import { useMemo } from "react";
import { Check } from "lucide-react";
import type { LedgerLine } from "@/utils/moneyAccounts";
import { writtenStreak, type WrittenDay } from "@/utils/moneyStreak";

const SAID: Record<WrittenDay["state"], string> = { written: "written down", open: "still open", rest: "a Sunday off", none: "nothing written down" };

/** The last seven days and how many in a row something was written down. From two days on: one day is not a row, and a gap is not pointed at. */
export default function WrittenDown({ lines, today }: { lines: LedgerLine[]; today: string }) {
  const { days, week } = useMemo(() => writtenStreak(lines, today), [lines, today]);
  if (days < 2) return null;
  const open = week[6].state === "open";
  return (
    <section className="mn-panel mn-row7" aria-label="Written down" data-test="written-down">
      <p><b><span className="mn-num" key={days}>{days}</span> days in a row</b><small>{open ? "Today is still open" : "Today is written down"}</small></p>
      <ol>
        {week.map((d) => {
          const day = new Date(`${d.date}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long" });
          return <li key={d.date} data-day={d.state} aria-label={`${day}: ${SAID[d.state]}`}><i aria-hidden="true">{d.state === "written" && <Check size={12} strokeWidth={3.6} />}</i><small aria-hidden="true">{day[0]}</small></li>;
        })}
      </ol>
    </section>
  );
}
