import { useEffect, useState } from "react";
import { Fingerprint, LockKeyhole, ScanFace } from "lucide-react";
import { buzz } from "@/components/money/screen";
import Gate, { BigButton, Problem } from "@/money/Gate";
import { isApple, isPhone, ownCheck } from "@/money/device";
import { hasCamera, knowsFace, learnFace, type FaceEnd } from "@/money/face";
import FaceRun, { FACE_SAID } from "@/money/FaceRun";
import { phoneCanCheck, readLock, setPhoneLock, stopAsking } from "@/money/lock";
import { knowsPin, setPin } from "@/money/pin";
import { usePinChoice } from "@/money/PinPad";

export interface Who { uid: string; name: string; email: string }
export const Sign = isApple ? ScanFace : Fingerprint;
const Badge = ({ sign: S }: { sign: typeof ScanFace }) => <span className="mn-gate-sign" aria-hidden="true"><S size={42} strokeWidth={1.7} /></span>;

/** The quick ways to open the app, in the order they are set up. */
export type LockStep = "pin" | "phone" | "face";
/** Which of them this device could have and does not have yet. */
export async function missingWays(uid: string): Promise<LockStep[]> {
  const phone = readLock(uid)?.way !== "phone" && await phoneCanCheck();
  return [...(knowsPin(uid) ? [] : ["pin" as const]), ...(phone ? ["phone" as const] : []), ...(isPhone && hasCamera() && !knowsFace(uid) ? ["face" as const] : [])];
}

/** One after the other, each on a screen of its own. The PIN always works, so it comes first and is not left out; the others may be. */
export default function LockSteps({ who, steps, onEnd, onLeave }: { who: Who; steps: LockStep[]; onEnd: () => void; /** Back to where it was asked, before anything was set. */ onLeave: () => void }) {
  const [at, setAt] = useState(0);
  useEffect(() => { if (at >= steps.length) onEnd(); }, [at]); // eslint-disable-line react-hooks/exhaustive-deps -- when the last one is done
  const next = () => setAt((n) => n + 1);
  const step = steps[at];
  if (step === "pin") return <PinStep uid={who.uid} onDone={next} onLeave={onLeave} />;
  if (step === "phone") return <PhoneStep who={who} onDone={next} />;
  if (step === "face") return <FaceStep uid={who.uid} onDone={next} />;
  return null;
}

function PinStep({ uid, onDone, onLeave }: { uid: string; onDone: () => void; onLeave: () => void }) {
  const choice = usePinChoice((pin) => void setPin(uid, pin).then(() => { buzz(); onDone(); }));
  return <Gate pad title={choice.title} test="step-pin" row={<button type="button" className="mn-link" onClick={onLeave} data-test="pin-leave">Go back</button>}>{choice.line}{choice.pad}</Gate>;
}

const Later = ({ onClick }: { onClick: () => void }) => <button type="button" className="mn-link" onClick={onClick} data-test="step-later">Not now</button>;

function PhoneStep({ who, onDone }: { who: Who; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const turnOn = async () => {
    setBusy(true); setFailed(false);
    if (await setPhoneLock(who)) { buzz(); onDone(); } else { setFailed(true); setBusy(false); }
  };
  return (
    <Gate icon={<Badge sign={Sign} />} title={isApple || !isPhone ? `Open it with ${ownCheck}` : "Open it with your finger"} test="step-phone"
      text={!isPhone ? "The same check this computer uses when you sign in to it." : isApple ? "The same check that opens your phone. It never leaves the phone." : "What opens the phone opens this app too: the finger, and on some phones the face. It never leaves the phone."}
      foot={<>{failed && <Problem>That did not work. Try again, or leave it for later: the PIN opens the app.</Problem>}<BigButton busy={busy} onClick={turnOn} data-test="lock-phone">{busy ? `Waiting for the ${isPhone ? "phone" : "computer"}…` : "Turn it on"}</BigButton></>}
      row={<Later onClick={() => { stopAsking(); onDone(); }} />} />
  );
}

function FaceStep({ uid, onDone }: { uid: string; onDone: () => void }) {
  const [state, setState] = useState<"ask" | "runs" | "known">("ask");
  const [said, setSaid] = useState<string | null>(null);
  const ended = (end: FaceEnd) => {
    if (end === "yes") buzz();
    setState(end === "yes" ? "known" : "ask"); setSaid(FACE_SAID[end] ?? null);
  };
  if (state === "known") return <Gate icon={<Badge sign={ScanFace} />} title="It knows your face now" text="Look at the phone and the app opens. Now and then it asks you to blink once. For a day after your phone's lock or the PIN it does not, so a good photo of you could open it too. Too dark for it? The PIN is on the same screen." test="step-face-known" foot={<BigButton onClick={onDone} data-test="face-known">Done</BigButton>} row={<></>} />;
  return (
    <Gate icon={state === "runs" ? <FaceRun uid={uid} run={learnFace} onEnd={ended} /> : <Badge sign={ScanFace} />} title="Open it with your face" test="step-face"
      text={state === "runs" ? undefined : "Hold the phone as you always do, with light on your face. Look at it, then turn your head a little to each side. The camera sees it; only numbers are kept, on this phone."}
      foot={state === "runs" ? undefined : <>{said && <Problem>{said}</Problem>}<BigButton onClick={() => { setSaid(null); setState("runs"); }} data-test="lock-face">{said ? "Try again" : "Start"}</BigButton></>}
      row={<Later onClick={onDone} />} />
  );
}

/** For somebody who had the lock before these ways were there: offered once, right after they opened it. */
export function LockMore({ who, steps, onDone }: { who: Who; steps: LockStep[]; onDone: () => void }) {
  const [on, setOn] = useState(false);
  if (on) return <LockSteps who={who} steps={steps} onEnd={onDone} onLeave={() => setOn(false)} />;
  return (
    <Gate icon={<Badge sign={LockKeyhole} />} title="Open it the easy way" test="lock-more" text={`${isPhone ? "Your face, your finger or a PIN" : "A PIN of four digits"}: whichever is quickest at that moment opens the app. Setting it up takes half a minute.`}
      foot={<BigButton onClick={() => setOn(true)} data-test="more-start">Set it up</BigButton>} row={<button type="button" className="mn-link" onClick={onDone} data-test="more-later">Not now</button>} />
  );
}
