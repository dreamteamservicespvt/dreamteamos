import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { KeyRound, LoaderCircle, LockKeyhole, ScanFace } from "lucide-react";
import { buzz } from "@/components/money/screen";
import { MONEY_APP_NAME } from "@/utils/moneyApp";
import { LINES } from "@/components/money/nidhi/lines";
import Gate, { AppIcon, BigButton, Problem, Words } from "@/money/Gate";
import { isPhone, ownCheck } from "@/money/device";
import { cameraAllowed, checkFace, faceOpens, faceTrusted, hasCamera, knowsFace, warmFace, type FaceEnd } from "@/money/face";
import FaceRun, { FACE_SAID } from "@/money/FaceRun";
import { openWithPassword, openWithPhone, phoneCanCheck, readLock, setPhoneLock, stopAsking, type LockKept } from "@/money/lock";
import LockSteps, { missingWays, Sign, type LockStep, type Who } from "@/money/LockSteps";
import { knowsPin, pinTries, pinTrusted, tryPin } from "@/money/pin";
import PinPad from "@/money/PinPad";
import type { TourStep } from "@/money/tour";

/** The first time on this phone: how it will open from now on. */
export function LockSetup({ who, onPhone, onChoose, guide }: { who: Who; /** The phone's own key is made (`lock.ts` kept it). */ onPhone: () => void; onChoose: (lock: LockKept) => void; guide?: TourStep }) {
  const [steps, setSteps] = useState<LockStep[] | null>(null);
  const begin = async () => setSteps(await missingWays(who.uid));
  const done = () => { if (readLock(who.uid)?.way === "phone") onPhone(); else onChoose({ way: "password" }); };
  if (steps) return <LockSteps who={who} steps={steps} onEnd={done} onLeave={() => setSteps(null)} />;
  return (
    <Gate guide={guide} icon={<span className="mn-gate-sign" aria-hidden="true"><LockKeyhole size={38} strokeWidth={1.8} /></span>} title={`Lock ${MONEY_APP_NAME}`} test="lock-setup"
      text={guide ? <Words>{LINES.lock}</Words> : `${isPhone ? "Your face, your finger or a PIN: whichever is quickest opens it." : "A PIN of four digits opens it."} Somebody else who holds this ${isPhone ? "phone" : "computer"} cannot see the money.`}
      foot={<>{guide && isPhone && <p className="mn-gate-small">Your face, your finger or a PIN: whichever is quickest opens it.</p>}<BigButton onClick={() => void begin()} data-test="lock-start">Choose a PIN</BigButton></>}
      row={<><button type="button" className="mn-link" onClick={() => onChoose({ way: "password" })} data-test="lock-password">Use the DTS password instead</button>
        {!isPhone && <button type="button" className="mn-link" onClick={() => onChoose({ way: "off" })} data-test="lock-off">No lock on this computer</button>}</>} />
  );
}

/**
 * The lock itself: the face, the finger and the PIN at the same time, and the first that fits opens it (owner, 2026-12-24). A dialog of the same kind as the sheets, opened after them: so it lies over whatever was open, takes the keyboard from
 * it, and gives everything back as it was left.
 */
export function Lock({ open, lock, who, calm, onOpen, onAgain, onSignOut }: { open: boolean; lock: LockKept; who: Who; /** It locked in front of somebody: the camera waits for a tap. */ calm?: boolean; onOpen: () => void; onAgain: () => void; onSignOut: () => void }) {
  return (
    <Dialog.Root open={open}>
      <Dialog.Portal>
        <Dialog.Content className="mn mn-lock" data-lock="" aria-describedby={undefined} data-test="lock"
          onEscapeKeyDown={(e) => e.preventDefault()} onPointerDownOutside={(e) => e.preventDefault()} onInteractOutside={(e) => e.preventDefault()}
          // The keyboard leaves whatever is behind the lock. On a phone it does not open by itself: first the person sees what is asked.
          onOpenAutoFocus={(e) => { e.preventDefault(); const box = e.currentTarget as HTMLElement; ((!isPhone && box.querySelector<HTMLElement>("input[type=password]")) || box).focus({ preventScroll: true }); }}>
          <Inside lock={lock} who={who} calm={calm} onOpen={onOpen} onAgain={onAgain} onSignOut={onSignOut} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Two taps in one moment are one question to the phone; later than this it is asked anew. */
const ONE_TAP_MS = 1200;

function Inside({ lock, who, calm, onOpen, onAgain, onSignOut }: Omit<Parameters<typeof Lock>[0], "open">) {
  /** The PIN of this device: none, open, or closed after five misses. */
  const [pin, setPin] = useState<"none" | "ready" | "closed">(() => (!knowsPin(who.uid) ? "none" : pinTries(who.uid) ? "ready" : "closed"));
  /** The DTS password is asked for: when there is nothing else, or chosen. */
  const [typing, setTyping] = useState(lock.way !== "phone" && pin !== "ready");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  /** The password is being checked. */
  const [busy, setBusy] = useState(false);
  /** The phone was asked and has not answered. An iPhone can forget a question altogether, so meanwhile it can be asked again, and the password is never held up. */
  const [waiting, setWaiting] = useState(false);
  /** The question the phone has now: which one it is, and since when (0 = none). */
  const last = useRef({ turn: 0, at: 0 });
  /** The phone said no this many times: perhaps its key is gone (a reset, a new screen lock). The password then makes a new one. */
  const [refused, setRefused] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const alive = useRef(true);
  /** The app's own look at the face: none known here, a tap away, running, or closed after five misses. */
  const [face, setFace] = useState<"none" | "ready" | "runs" | "closed">(() => (!knowsFace(who.uid) || !hasCamera() ? "none" : faceOpens(who.uid) ? "ready" : "closed"));
  const [faceSaid, setFaceSaid] = useState<string | null>(null);

  /** The phone's own window goes, and what it still answers counts for nothing. */
  const dropPhone = () => {
    last.current = { turn: last.current.turn + 1, at: 0 };
    stopAsking();
    setWaiting(false);
  };
  const dropFace = () => { setFace((was) => (was === "runs" ? (faceOpens(who.uid) ? "ready" : "closed") : was)); setFaceSaid(null); };
  const opened = (then: () => void) => { if (last.current.at) dropPhone(); faceTrusted(who.uid); pinTrusted(who.uid); then(); };
  /** What stands on the screen while no password is typed. */
  const pad = pin === "ready" && !typing;

  // Never two questions at once: whichever is asked for ends the other.
  const withFace = () => {
    if (last.current.at) dropPhone();
    setError(null); setFaceSaid(null);
    setFace("runs");
  };
  const onFace = (end: FaceEnd) => {
    if (end === "yes") { buzz(); opened(onOpen); return; }
    setFace(faceOpens(who.uid) ? "ready" : "closed");
    setFaceSaid(FACE_SAID[end] ?? null);
  };

  const withPhone = async () => {
    if (Date.now() - last.current.at < ONE_TAP_MS) return;
    dropFace();
    const turn = last.current.turn + 1;
    last.current = { turn, at: Date.now() };
    setWaiting(true); setError(null);
    const yes = await openWithPhone(lock.key!);
    if (!alive.current || turn !== last.current.turn) return; // asked again since, or the password was chosen
    last.current.at = 0;
    setWaiting(false);
    if (yes) { buzz(); opened(onOpen); } else setRefused((n) => n + 1);
  };
  const withPin = async (typed: string) => {
    setError(null);
    if (await tryPin(who.uid, typed)) { if (alive.current) { buzz(); opened(onOpen); } return true; }
    if (!alive.current) return false;
    const left = pinTries(who.uid);
    if (left) setError(`That is not the PIN. ${left === 1 ? "One more try." : `${left} tries left.`}`);
    else { setPin("closed"); if (lock.way !== "phone") setTyping(true); }
    return false;
  };
  const otherWay = () => {
    setTyping(!typing); setError(null); setPassword("");
    if (typing) { if (pin !== "ready") void withPhone(); return; }
    dropFace(); dropPhone();
  };
  // Ask at once, as the phone's own lock does. Safari wants a tap first; then the button is there.
  const start = useRef(withPhone);
  /** Can the camera begin by itself now? Not over the phone's own question, and not while a password is being typed. */
  const mayLook = useRef<() => boolean>(() => false);
  mayLook.current = () => alive.current && face === "ready" && !last.current.at && !password && (!typing || lock.way !== "phone");
  useEffect(() => {
    alive.current = true;
    warmFace(who.uid); // it is ready by the time the phone is in front of the face
    const look = async () => { if (!mayLook.current() || !await cameraAllowed() || !mayLook.current()) return false; withFace(); return true; };
    const go = () => {
      if (!document.hasFocus() || document.visibilityState !== "visible") return;
      window.removeEventListener("focus", go);
      const phone = () => { if (lock.way === "phone" && alive.current && !last.current.at) void start.current(); };
      if (calm || !mayLook.current()) phone(); else void look().then((runs) => { if (!runs) phone(); });
    };
    go();
    if (!document.hasFocus()) window.addEventListener("focus", go);
    // Out of sight the camera went off (`face.ts`); whoever comes back to the lock is looked at again.
    const onSight = () => { if (document.visibilityState === "visible") void look(); };
    document.addEventListener("visibilitychange", onSight);
    return () => {
      alive.current = false;
      window.removeEventListener("focus", go);
      document.removeEventListener("visibilitychange", onSight);
      if (last.current.at) stopAsking(); // signed out meanwhile: nobody waits for the phone's answer any more
      last.current.at = 0;
    };
  }, [lock.way]); // eslint-disable-line react-hooks/exhaustive-deps -- once, when the lock comes up

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!password) { setError("Type the password."); field.current?.focus(); return; }
    dropFace();
    setBusy(true); setError(null);
    const problem = await openWithPassword(password);
    if (!alive.current) return;
    if (problem) { setBusy(false); setError(problem); field.current?.select(); return; }
    // Its owner is here and the phone's key does not open: make a new one now, or it would be the password for ever.
    if (lock.way === "phone" && refused > 1 && await phoneCanCheck() && await setPhoneLock(who)) { opened(onAgain); return; }
    opened(onOpen);
  };

  if (pad) {
    const line = error ?? faceSaid ?? (refused > 1 && face !== "runs" ? "The phone did not open it. The PIN does." : null);
    return (
      <div className="mn-gate-in is-pad">
        <Dialog.Title className="mn-sr">{MONEY_APP_NAME} is locked for {who.name.split(" ")[0] || "you"}</Dialog.Title>
        <div className="mn-gate-top">
          {face === "runs" ? <FaceRun uid={who.uid} run={checkFace} onEnd={onFace} />
            : face === "ready" ? <button type="button" className="mn-look is-again" onClick={withFace} data-test="unlock-face"><span className="mn-look-ring"><ScanFace size={42} strokeWidth={1.5} aria-hidden="true" /></span><p>{faceSaid ? "Tap to try again" : "Tap to use your face"}</p></button>
              : <div className="mn-look is-again"><AppIcon size={72} /><p>Hello {who.name.split(" ")[0]}</p></div>}
          {line ? <p className="mn-pad-line is-wrong" role="alert" data-test="gate-error">{line}</p>
            : face === "closed" ? <p className="mn-pad-line" data-test="face-closed">Your face was missed five times. The PIN opens it.</p>
              : <p className="mn-pad-line">{lock.way === "phone" ? `Type the PIN, or tap the ${Sign === ScanFace ? "sign" : "finger"} below` : "Type the PIN"}</p>}
          <PinPad onPin={withPin} corner={lock.way === "phone" && <button type="button" className="is-sign" onClick={withPhone} aria-busy={waiting} aria-label={`Use ${ownCheck}`} data-test="unlock">{waiting ? <LoaderCircle size={26} className="animate-spin" aria-hidden="true" /> : <Sign size={30} strokeWidth={1.7} aria-hidden="true" />}</button>} />
        </div>
        <div className="mn-gate-links">
          <button type="button" className="mn-link" onClick={otherWay} data-test="unlock-other">Forgot the PIN?</button>
          <button type="button" className="mn-link" onClick={onSignOut} data-test="lock-sign-out">Sign out</button>
        </div>
      </div>
    );
  }
  return (
    <form className="mn-gate-in" noValidate onSubmit={submit}>
      <div className="mn-gate-top">
        {face === "runs" ? <FaceRun uid={who.uid} run={checkFace} onEnd={onFace} /> : <AppIcon size={76} />}
        <Dialog.Title asChild><h1>{MONEY_APP_NAME}</h1></Dialog.Title>
        <p className="mn-gate-text">Locked for {who.name.split(" ")[0] || "you"}</p>
        {typing && (
          <div className="mn-group mn-gate-form">
            <input type="email" value={who.email} readOnly hidden autoComplete="username" aria-hidden="true" tabIndex={-1} />
            <label className="mn-field"><span className="mn-sr">DTS password</span><input ref={field} type="password" value={password} onChange={(e) => { setPassword(e.target.value); setError(null); dropFace(); }} placeholder="DTS password" autoComplete="current-password" enterKeyHint="go" data-test="unlock-password" autoFocus={lock.way === "phone" || pin === "ready"} /></label>
          </div>
        )}
      </div>
      <div className="mn-gate-foot">
        {error ? <Problem>{error}</Problem> : !typing && refused > 1 && face !== "runs" && !faceSaid && <Problem>Not opened. Try again, or use the DTS password.</Problem>}
        {!error && faceSaid && face !== "closed" && <Problem>{faceSaid}</Problem>}
        {pin === "closed" && <p className="mn-gate-small" data-test="pin-closed">The PIN is closed after five misses. Open it once {lock.way === "phone" ? "another way" : "with the password"}, and it is back.</p>}
        {face === "closed" && <p className="mn-gate-small" data-test="face-closed">The face way is closed after five misses. Open it once {lock.way === "phone" ? "the other way" : "with the password"}, and it is back.</p>}
        {face === "ready" && (lock.way === "phone" ? !typing : !password) && <button type="button" className="mn-btn is-big" onClick={withFace} data-test="unlock-face"><ScanFace size={20} strokeWidth={2} aria-hidden="true" />{faceSaid ? "Try again" : "Unlock with face"}</button>}
        {typing ? <BigButton type="submit" busy={busy} data-test="unlock-go">{busy ? "Opening…" : "Open"}</BigButton>
          : <BigButton onClick={withPhone} aria-busy={waiting} data-test="unlock">{waiting ? <LoaderCircle size={18} className="animate-spin" aria-hidden="true" /> : <Sign size={20} strokeWidth={2} aria-hidden="true" />}{waiting ? "Waiting for the phone…" : "Unlock"}</BigButton>}
        <div className="mn-gate-links">
          {(lock.way === "phone" || pin === "ready") && <button type="button" className="mn-link" onClick={otherWay} data-test="unlock-other">{typing ? pin === "ready" ? "Use the PIN" : <><Sign size={16} aria-hidden="true" />Use {ownCheck}</> : <><KeyRound size={15} aria-hidden="true" />Use the DTS password</>}</button>}
          <button type="button" className="mn-link" onClick={onSignOut} data-test="lock-sign-out">Sign out</button>
        </div>
      </div>
    </form>
  );
}
