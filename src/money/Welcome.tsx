import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Camera, MessageCircle, Mic, Volume2, VolumeX } from "lucide-react";
import "@/components/money/nidhi/nidhi.css";
import "@/money/welcome.css";
import Face, { useWallAbove } from "@/components/money/nidhi/Face";
import Voices from "@/components/money/nidhi/Voices";
import { MET, MIC_KNOWN, lineOf, voiceNow } from "@/components/money/nidhi/clips";
import { LINES, type Line } from "@/components/money/nidhi/lines";
import { after, hush, isQuiet, lineNow, say, setQuiet, watchSay } from "@/components/money/nidhi/say";
import { allowMic, canListen, wakeSound } from "@/services/nidhi/sound";
import Gate, { BigButton, Problem, Words } from "@/money/Gate";
import { kept } from "@/money/device";
import type { Feeling } from "@/utils/nidhiFeelings";
import { TOUR_STEPS, stepNow, watchStep, type TourStep } from "@/money/tour";

/** What is seen and heard of the welcome (`tour.ts`): Nidhi herself, her greeting, and the choice of her voice. */

export { hush, say };

/** What she says when a screen comes. While somebody signs in she says nothing new: a password wants quiet. */
const SAYS: Partial<Record<TourStep, Line>> = { hi: "first", lock: "lock", news: "news", voice: "talk" };
const SOON: Feeling[] = ["hello", "tell-soft", "welcome", "tell-bright", "idle"];

/** She herself, behind every guided screen: one picture that stays, so that from one question to the next only the words change. */
export function Host() {
  const step = useSyncExternalStore(watchStep, stepNow);
  const line = useSyncExternalStore(watchSay, lineNow);
  const quiet = useSyncExternalStore(watchSay, isQuiet);

  useEffect(() => {
    const next = step && SAYS[step];
    return next ? after("first", () => void say(next)) : undefined;
  }, [step]);
  // An iPhone gives sound to the click itself, whatever it was for: the page may have loaded itself again in the middle.
  useEffect(() => {
    if (!step) return;
    const wake = () => { wakeSound(); };
    window.addEventListener("click", wake, true);
    return () => window.removeEventListener("click", wake, true);
  }, [step]);

  const [box, setBox] = useState<HTMLDivElement | null>(null);
  useWallAbove(box, 540, true);

  if (!step) return null;
  const at = TOUR_STEPS.indexOf(step);
  return (
    <>
      <div className="mn nd-wall" aria-hidden="true" />
      <div className="mn nd-host" ref={setBox} data-step={step} data-test="tour-host">
        <div className="nd-stage"><Face mood={step === "hi" ? "hello" : line ? "talk" : "idle"} soon={SOON} /></div>
      </div>
      <div className="mn mn-tour">
        {at >= 0 && (
          <div className="mn-tour-bar" role="progressbar" aria-label="Setting up" aria-valuemin={1} aria-valuemax={TOUR_STEPS.length} aria-valuenow={at + 1}>
            {TOUR_STEPS.map((s, i) => <i key={s} data-on={i <= at || undefined} />)}
          </div>
        )}
        {step !== "hello" && (
          <button type="button" className="nd-glass" onClick={() => setQuiet(!quiet)} aria-pressed={quiet} aria-label={quiet ? "Let her speak" : "Without her voice"} data-test="tour-quiet">
            {quiet ? <VolumeX size={20} strokeWidth={2.1} aria-hidden="true" /> : <Volume2 size={20} strokeWidth={2.1} aria-hidden="true" />}
          </button>
        )}
      </div>
    </>
  );
}

const WAYS = [
  { icon: Mic, name: "Say it", text: "\u201C500 cash for petrol\u201D" },
  { icon: Camera, name: "Show it", text: "A photo of a bill or a payment" },
  { icon: MessageCircle, name: "Ask", text: "\u201CWhat is the cash balance?\u201D" },
];

/**
 * She receives them. The first tap wakes her: a phone gives sound only to a finger, and nobody likes an app that speaks before it was touched.
 * Then she greets, says who she is, and under her come the three ways to tell her something.
 */
export function Hello({ name = "", onDone, onLater }: { name?: string; onDone: () => void; /** For somebody who has the app already and is in a hurry. */ onLater?: () => void }) {
  const [met, setMet] = useState(false);
  useEffect(() => { void fetch(lineOf(voiceNow(), "first")).catch(() => undefined); }, []); // so that she answers the tap at once
  const first = name.trim().split(/\s+/)[0];
  if (!met) {
    return (
      <Gate guide="hello" title="Meet Nidhi" test="tour-hello" text="Tell her an expense, or show her a bill. She keeps your accounts."
        foot={<BigButton onClick={() => { wakeSound(); kept.set(MET, "1"); setMet(true); }} data-test="tour-start">Start</BigButton>}
        row={onLater && <button type="button" className="mn-link" onClick={onLater} data-test="tour-later">Not now</button>} />
    );
  }
  return (
    <Gate guide="hi" title={first ? `Nice to meet you, ${first}` : "Nice to meet you"} test="tour-hi" text={<Words>{LINES.first}</Words>}
      foot={<BigButton onClick={onDone} data-test="tour-next">Continue</BigButton>}>
      <ul className="mn-group mn-ways">
        {WAYS.map(({ icon: Icon, name: way, text }, i) => (
          <li key={way} style={{ "--i": i } as React.CSSProperties}><span aria-hidden="true"><Icon size={20} strokeWidth={2.1} /></span><div><b>{way}</b><small>{text}</small></div></li>
        ))}
      </ul>
    </Gate>
  );
}

/** Her voice, chosen by listening; and the phone's question about the microphone, asked when it is clear what for. */
export function Talk({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<"denied" | "none" | null>(null);
  const [ready] = useState(() => kept.get(MIC_KNOWN) === "1" || !canListen());
  const allow = useCallback(async () => {
    setBusy(true);
    hush();
    const answer = await allowMic();
    setBusy(false);
    if (answer !== "yes") { setProblem(answer); return; }
    kept.set(MIC_KNOWN, "1");
    onDone();
  }, [onDone]);
  const done = ready || !!problem;
  return (
    <Gate guide="voice" title="Talk to her" test="tour-voice" text={<Words>{LINES.talk}</Words>}
      foot={<>
        {problem ? <Problem>{problem === "denied" ? "The mic is not allowed yet. You can type to her and show her photos. Tap her mic later: she shows how to allow it." : "No mic could be used here. You can still type to her and show her photos."}</Problem>
          : <p className="mn-gate-small">The mic is on only while you talk to her. Google's Gemini understands what you say, and may use it to make its products better.</p>}
        <BigButton busy={busy} onClick={done ? onDone : allow} data-test="tour-mic">{done ? "Continue" : busy ? "Waiting for the phone…" : "Turn on the mic"}</BigButton>
      </>} row={!done && <button type="button" className="mn-link" onClick={onDone} data-test="tour-no-mic">Not now</button>}>
      <Voices test="tour-voice" />
    </Gate>
  );
}
