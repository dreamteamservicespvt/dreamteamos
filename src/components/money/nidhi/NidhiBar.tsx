import { useEffect, useRef, useState } from "react";
import { Camera, Mic, X } from "lucide-react";
import "@/components/money/nidhi/bar.css";
import { useCover } from "@/components/money/cover";
import SmallFace from "@/components/money/nidhi/SmallFace";
import { useHerName } from "@/components/money/nidhi/herName";
import { holdUpdates } from "@/services/appUpdate";
import { formatMoney } from "@/utils/formatters";
import type { EarState } from "@/services/nidhi/wake";
import type { Draft } from "@/utils/nidhiDrafts";
import type { Feeling } from "@/utils/nidhiFeelings";

/** What people say to her, one after the other: that is all the manual there is. */
const EXAMPLES = ["500 cash for petrol", "What is the cash balance?", "Show a photo of a bill", "Got 25,000 from a client", "How much was spent this month?"];
const EACH_MS = 3_800;
/** She does not hear her name now, and this is why. */
const EAR: Record<Exclude<EarState, "on">, string> = { touch: "Touch the screen once", denied: "Allow the mic for \u201CHey\u201D", trying: "Waiting for the mic\u2026" };

/** The camera is open: the app must not take a new version behind it, or the picture comes back to a page that has just begun. */
function holdForPhoto(): void {
  const letGo = holdUpdates();
  const back = () => { if (document.visibilityState === "visible") { stop(); setTimeout(letGo, 4000); } };
  const late = setTimeout(() => { stop(); letGo(); }, 5 * 60_000);
  const stop = () => { clearTimeout(late); window.removeEventListener("focus", back); document.removeEventListener("visibilitychange", back); };
  window.addEventListener("focus", back);
  document.addEventListener("visibilitychange", back);
}

/** Reading down the list, the bar folds into its microphone, which stays under the thumb; the first move up brings the rest back. */
function useFolded(ref: React.RefObject<HTMLElement>, on: boolean): boolean {
  const [folded, setFolded] = useState(false);
  useEffect(() => {
    if (!on) return;
    let pane: HTMLElement | null = ref.current?.parentElement ?? null;
    while (pane && !/auto|scroll/.test(getComputedStyle(pane).overflowY)) pane = pane.parentElement;
    const from: HTMLElement | Window = pane ?? window, at = () => (pane ? pane.scrollTop : window.scrollY);
    let last = at();
    const move = () => {
      const now = at(), by = now - last;
      if (Math.abs(by) < 14) return;
      last = now;
      setFolded(by > 0 && now > 120);
    };
    from.addEventListener("scroll", move, { passive: true });
    return () => from.removeEventListener("scroll", move);
  }, [ref, on]);
  return on && folded;
}

/** What waits on her screen: "Petrol" and "₹500"; "3 entries" and what they come to, when all are of one kind. */
function waitingWords(drafts: Draft[]): { what: string; sum: string } {
  const [d] = drafts, alike = drafts.every((x) => x.kind === d.kind && x.amount !== null);
  return {
    what: drafts.length > 1 ? `${drafts.length} entries` : d.description || d.category || (d.kind === "transfer" ? "Transfer" : "1 entry"),
    sum: alike ? formatMoney(drafts.reduce((sum, x) => sum + Math.round((x.amount ?? 0) * 100), 0) / 100) : "",
  };
}

/** She waits at the bottom of the page: say it, show it, or tap her to look and type. */
export default function NidhiBar({ docked, waiting, away, opening, disabled, hears, coach, answers, onOpen, onTalk, onPhoto }: {
  /** Above the phone's three buttons; else a pill of its own at the bottom of the page. */
  docked: boolean;
  /** Entries on her screen that nobody has saved yet. */
  waiting: Draft[];
  /** Her room is open: she is there, not here. */
  away: boolean;
  opening: boolean;
  disabled: boolean;
  /** "Hey <her name>": she hears it now, or why not; "" = off. */
  hears?: EarState | "";
  /** The first time (`src/money/tour.ts`): what she says from here, until she is asked for something or it is put away. */
  coach?: { words: string; onClose: () => void; /** One thing to do about it. */ go?: { label: string; onGo: () => void; /** A link instead of a button: a file, or a screen of the Android app. */ href?: string; download?: string } };
  /** What was just saved without her: her small face answers it, once for each `id`. */
  answers?: { id: number; feels: readonly Feeling[] } | null;
  onOpen: () => void; onTalk: () => void; onPhoto: (file: File) => void;
}) {
  const her = useHerName(), cover = useCover();
  const [at, setAt] = useState(0);
  const bar = useRef<HTMLElement>(null);
  const waits = waiting.length > 0;
  // The offer of "Hey" lies over the list: it goes with the bar while somebody reads, and comes back with it.
  const folded = useFolded(bar, docked && !waits && (!coach || !!coach.go) && !away);
  useEffect(() => {
    if (waits || away || hears || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => { if (document.visibilityState === "visible") setAt((n) => (n + 1) % EXAMPLES.length); }, EACH_MS);
    return () => clearInterval(t);
  }, [waits, away, hears]);
  const words = waits ? waitingWords(waiting) : null;
  const reach = folded ? -1 : undefined;
  return (
    <section className="nb" ref={bar} data-docked={docked || undefined} data-aside={away || undefined} data-folded={folded || undefined} data-waits={waits || undefined} data-busy={opening || undefined} data-hears={hears === "on" || undefined} aria-label={her} data-test="nidhi-bar">
      {coach && !folded && (
        <div className="nb-coach" role="status" data-test="nidhi-coach">
          <p>{coach.words}{coach.go && (coach.go.href ? <a className="mn-btn is-solid nb-go" href={coach.go.href} download={coach.go.download} onClick={coach.go.onGo} data-test="nidhi-coach-go">{coach.go.label}</a>
            : <button type="button" className="mn-btn is-solid nb-go" onClick={coach.go.onGo} data-test="nidhi-coach-go">{coach.go.label}</button>)}</p>
          <button type="button" onClick={coach.onClose} aria-label="Got it" data-test="nidhi-coach-x"><X size={15} strokeWidth={2.6} aria-hidden="true" /></button>
        </div>
      )}
      <button type="button" className="nb-main" onClick={onOpen} disabled={disabled} data-test="nidhi-open" tabIndex={reach}>
        <span className="nb-face"><SmallFace feels={away ? null : answers?.feels ?? null} turn={answers?.id} />{waits && <i className="mn-num" aria-hidden="true">{waiting.length}</i>}</span>
        <span className="nb-words">
          <b>{words ? <><span>{words.what}</span>{words.sum && <span className="mn-num"> · {cover(words.sum)}</span>}</> : <span>Tell {her}</span>}</b>
          <small key={waits ? "waiting" : hears || at}>{waits ? "Not saved yet" : hears === "on" ? <><i aria-hidden="true" />{`Say \u201CHey ${her}\u201D`}</> : hears ? EAR[hears] : `\u201C${EXAMPLES[at]}\u201D`}</small>
        </span>
        {waits && <em className="mn-btn is-solid">View</em>}
      </button>
      {!waits && (
        <label className="nb-round" aria-label={`Show ${her} a photo`} title="Bill photo">
          <Camera size={21} strokeWidth={2} aria-hidden="true" />
          <input type="file" accept="image/*" disabled={disabled} tabIndex={reach} data-test="nidhi-photo" onClick={holdForPhoto}
            onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) onPhoto(file); }} />
        </label>
      )}
      <button type="button" className="nb-mic" onClick={onTalk} disabled={disabled} data-nudge={(!!coach && !coach.go) || undefined} aria-label={`Talk to ${her}`} title={`Talk to ${her}`} data-test="nidhi-talk"><Mic size={25} strokeWidth={2.2} aria-hidden="true" /></button>
    </section>
  );
}
