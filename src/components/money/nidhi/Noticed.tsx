import { useState } from "react";
import { X } from "lucide-react";
import SmallFace from "@/components/money/nidhi/SmallFace";
import { useHerName } from "@/components/money/nidhi/herName";
import { useCover } from "@/components/money/cover";
import type { Notice } from "@/utils/moneyNotice";

const KEY = "dts.money.noticed", MOST = 60;
interface Kept { /** The day something was last put away: no other one comes on that day. */ day: string; away: string[] }
const kept = (): Kept => {
  try {
    const k = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Kept> | null;
    return { day: typeof k?.day === "string" ? k.day : "", away: Array.isArray(k?.away) ? k.away.filter((x): x is string => typeof x === "string") : [] };
  } catch { return { day: "", away: [] }; }
};

/** The one to show of all there are: none that was put away on this phone, and after a "put away" nothing more until tomorrow. */
export function useNoticed(all: Notice[], today: string): { notice: Notice | null; putAway: (id: string) => void } {
  const [had, setHad] = useState(kept);
  const putAway = (id: string) => {
    const next: Kept = { day: today, away: [id, ...had.away.filter((x) => x !== id)].slice(0, MOST) };
    setHad(next);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode: until the page is closed */ }
  };
  return { notice: had.day === today ? null : all.find((n) => !had.away.includes(n.id)) ?? null, putAway };
}

const DOES: Record<Notice["go"]["to"], string> = { lines: "Show the entries", category: "Show the entries", account: "Show the account", talk: "Tell her", income: "Show the income", person: "Show what is open" };

/** One thing in the book she would say something about (`utils/moneyNotice`), with the face that goes with it. A tap shows it; the cross puts it away for good. */
export default function Noticed({ notice, onGo, onAway }: { notice: Notice; onGo: () => void; onAway: () => void }) {
  const her = useHerName(), cover = useCover();
  return (
    <section className="mn-panel nn" data-good={notice.good || undefined} aria-label={`${her} noticed`} data-test="noticed">
      <span className="nn-face"><SmallFace feels={notice.feels} turn={notice.id} /></span>
      <div className="nn-words">
        <small>{her} noticed</small>
        <b>{cover(notice.title)}</b>
        <p>{cover(notice.text)}</p>
      </div>
      <button type="button" className="nn-go" onClick={onGo} aria-label={`${cover(notice.title)}. ${DOES[notice.go.to]}`} data-test="noticed-go" />
      <button type="button" className="mn-round is-small" onClick={onAway} aria-label="Put away" title="Put away" data-test="noticed-away"><X size={15} strokeWidth={2.6} aria-hidden="true" /></button>
    </section>
  );
}
