import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { KeyRound, LoaderCircle, LockKeyhole, ScanFace } from "lucide-react";
import { feel, readyFeel } from "@/components/money/feel";
import { useBackCloses } from "@/components/money/screen";
import { MONEY_APP_NAME } from "@/utils/moneyApp";
import { LINES } from "@/components/money/nidhi/lines";
import Gate, { AppIcon, BigButton, Problem, Words } from "@/money/Gate";
import { isApple, isPhone, kept, ownCheck } from "@/money/device";
import { cameraAllowed, checkFace, checkLivingFace, faceOpens, faceTrusted, hasCamera, knowsFace, warmFace, type FaceEnd, type FaceHint } from "@/money/face";
import FaceRun, { FACE_SAID } from "@/money/FaceRun";
import { openWithPassword, openWithPhone, phoneCanCheck, readLock, setPhoneLock, stopAsking, type LockKept } from "@/money/lock";
import LockSteps, { missingWays, Sign, type LockStep, type Who } from "@/money/LockSteps";
import { knowsPin, pinTries, pinTrusted, tryPin } from "@/money/pin";
import PinPad from "@/money/PinPad";
import { noteSure } from "@/money/sure";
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
export function Lock({ open, lock, who, calm, sure, onOpen, onAgain, onSignOut }: { open: boolean; lock: LockKept; who: Who; /** It locked in front of somebody: the camera waits for a tap. */ calm?: boolean; /** The app is open, and something private is asked for: who holds it now? The face has to blink, and `onSignOut` is "Not now". */ sure?: boolean; onOpen: () => void; onAgain: () => void; onSignOut: () => void }) {
  return (
    <Dialog.Root open={open}>
      <Dialog.Portal>
        <Dialog.Content className="mn mn-lock" data-lock="" aria-describedby={undefined} data-test="lock"
          onEscapeKeyDown={(e) => { e.preventDefault(); if (sure) onSignOut(); }} onPointerDownOutside={(e) => e.preventDefault()} onInteractOutside={(e) => e.preventDefault()}
          // The keyboard leaves whatever is behind the lock. On a phone it does not open by itself: first the person sees what is asked.
          onOpenAutoFocus={(e) => { e.preventDefault(); const box = e.currentTarget as HTMLElement; ((!isPhone && box.querySelector<HTMLElement>("input[type=password]")) || box).focus({ preventScroll: true }); }}>
          <Inside lock={lock} who={who} calm={calm} sure={sure} onOpen={onOpen} onAgain={onAgain} onSignOut={onSignOut} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Two taps in one moment are one question to the phone; later than this it is asked anew. */
const ONE_TAP_MS = 1200;
/** Looking so long and not opened, the phone is asked by itself: a finger needs no tap first. Longer when the face is known already and only its blink is missing; and at the latest, whatever the camera does. */
const LOOKS_MS = 1800, BLINKS_MS = 4000, LATEST_MS = 6000;
/** The face is looked at first. Whoever opened with the finger so many times in a row is asked for the finger at once; a face that opens it starts the count anew. */
const THUMBS = "dts.money.thumbs", HABIT = 3;
const thumbs = (): number => Number(kept.get(THUMBS)) || 0;

/** The finger, not the phone's own face check: what the place on the lock says. */
const THUMB = isPhone && !isApple;
/**
 * The place for the thumb, low in the middle where phones have their sensor under the glass. The phone's own window reads the finger (no page can), so it is asked the moment the thumb
 * comes DOWN: whoever leaves it lying there is read by the sensor under it. An iPhone answers only a finished tap.
 */
function Thumb({ onPress, waiting }: { onPress: () => void; waiting: boolean }) {
  const down = useRef(false);
  return (
    <button type="button" className="mn-thumb" data-waiting={waiting || undefined} aria-busy={waiting} data-test="unlock" onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => { if (!THUMB || e.button > 0) return; down.current = true; onPress(); }} onClick={() => { const was = down.current; down.current = false; if (!was) onPress(); }}>
      <span aria-hidden="true"><Sign size={38} strokeWidth={1.6} /></span>
      {THUMB ? waiting ? "Touch the finger sensor" : "Put your thumb here" : waiting ? "Waiting…" : `Use ${ownCheck}`}
    </button>
  );
}

function Inside({ lock, who, calm, sure, onOpen, onAgain, onSignOut }: Omit<Parameters<typeof Lock>[0], "open">) {
  useBackCloses(onSignOut, !!sure);
  const seeFace = sure ? checkLivingFace : checkFace;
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
  const opened = (then: () => void, way?: "face" | "phone") => {
    if (last.current.at) dropPhone();
    if (way) kept.set(THUMBS, String(way === "phone" ? thumbs() + 1 : 0));
    faceTrusted(who.uid, way !== "face"); pinTrusted(who.uid);
    if (way !== "face") noteSure(); // a face says it itself, when it blinked (`face.faceLivedAt`)
    then();
  };
  /** What stands on the screen while no password is typed. */
  const pad = pin === "ready" && !typing;

  /** The phone may still be asked without a tap: once each time the lock comes up, and not when somebody types or chose a way themselves. */
  const byItself = useRef(true);
  const hint = useRef<FaceHint>("load");
  // Never two questions at once: whichever is asked for ends the other. (The phone's window stays on the screen until it is answered, nothing here can close it on Android: a face
  // that opened the app meanwhile would leave it lying over the money.)
  const withFace = () => {
    if (last.current.at) dropPhone();
    setError(null); setFaceSaid(null);
    setFace("runs");
  };
  const onFace = (end: FaceEnd) => {
    if (end === "yes") { feel("open"); opened(onOpen, "face"); return; }
    setFace(faceOpens(who.uid) ? "ready" : "closed");
    setFaceSaid(FACE_SAID[end] ?? null);
    if (end !== "stopped" && byItself.current && lock.way === "phone") void withPhone();
  };
  const faceByHand = () => { byItself.current = false; withFace(); };

  const withPhone = async () => {
    if (Date.now() - last.current.at < ONE_TAP_MS) return;
    byItself.current = false;
    dropFace();
    const turn = last.current.turn + 1;
    last.current = { turn, at: Date.now() };
    setWaiting(true); setError(null);
    const yes = await openWithPhone(lock.key!);
    if (!alive.current || turn !== last.current.turn) return; // asked again since, or the password was chosen
    last.current.at = 0;
    setWaiting(false);
    if (yes) { feel("open"); opened(onOpen, "phone"); return; }
    setRefused((n) => n + 1);
    if (!calm) void look(); // its window was sent away: the face looks on, and the PIN stands there
  };
  const withPin = async (typed: string) => {
    readyFeel("open", "wrong");
    setError(null);
    if (await tryPin(who.uid, typed)) { if (alive.current) { feel("open"); opened(onOpen); } return true; }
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
  const look = async () => { if (!mayLook.current() || !await cameraAllowed() || !mayLook.current()) return false; hint.current = "load"; withFace(); return true; };
  useEffect(() => {
    alive.current = true;
    warmFace(who.uid); // it is ready by the time the phone is in front of the face
    const go = () => {
      if (!document.hasFocus() || document.visibilityState !== "visible") return;
      window.removeEventListener("focus", go);
      const phone = () => { if (lock.way === "phone" && alive.current && !last.current.at) void start.current(); };
      if (calm || !mayLook.current() || (lock.way === "phone" && thumbs() >= HABIT)) phone(); else void look().then((runs) => { if (!runs) phone(); });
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

  // The face did not open it in a moment (dark, a mask, somebody else holds it): the finger is asked for, and nobody had to tap.
  useEffect(() => {
    if (face !== "runs" || lock.way !== "phone") return;
    const begun = Date.now();
    let looks = 0;
    const timer = setInterval(() => {
      const now = Date.now(), says = hint.current;
      if (says !== "load") looks ||= now;
      if (byItself.current && (now - begun > LATEST_MS || (looks && now - looks > (says === "blink" || says === "turn" ? BLINKS_MS : LOOKS_MS)))) void start.current();
    }, 100);
    return () => clearInterval(timer);
  }, [face, lock.way]);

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
      <div className={`mn-gate-in is-pad${lock.way === "phone" ? " has-thumb" : ""}`}>
        <Dialog.Title className="mn-sr">{sure ? "Is it you?" : `${MONEY_APP_NAME} is locked for ${who.name.split(" ")[0] || "you"}`}</Dialog.Title>
        <div className="mn-gate-top">
          {face === "runs" ? <FaceRun uid={who.uid} run={seeFace} onEnd={onFace} onHint={(h) => { hint.current = h; }} />
            : face === "ready" ? <button type="button" className="mn-look is-again" onClick={faceByHand} data-test="unlock-face"><span className="mn-look-ring"><ScanFace size={42} strokeWidth={1.5} aria-hidden="true" /></span><p>{faceSaid ? "Tap to try again" : "Tap to use your face"}</p></button>
              : <div className="mn-look is-again"><AppIcon size={72} /><p>Hello {who.name.split(" ")[0]}</p></div>}
          {line ? <p className="mn-pad-line is-wrong" role="alert" data-test="gate-error">{line}</p>
            : face === "closed" ? <p className="mn-pad-line" data-test="face-closed">Your face was missed five times. The PIN opens it.</p>
              : <p className="mn-pad-line">{sure ? "First show that it is you" : `${face === "none" ? "" : lock.way === "phone" ? "Face, " : "Face or "}PIN${lock.way === "phone" ? ` or ${THUMB ? "thumb" : ownCheck}` : ""} opens it`}</p>}
          <PinPad onPin={withPin} onType={() => { byItself.current = false; }} />
          {lock.way === "phone" && <Thumb onPress={withPhone} waiting={waiting} />}
        </div>
        <div className="mn-gate-links">
          <button type="button" className="mn-link" onClick={otherWay} data-test="unlock-other">Forgot the PIN?</button>
          <button type="button" className="mn-link" onClick={onSignOut} data-test="lock-sign-out">{sure ? "Not now" : "Sign out"}</button>
        </div>
      </div>
    );
  }
  return (
    <form className="mn-gate-in" noValidate onSubmit={submit}>
      <div className="mn-gate-top">
        {face === "runs" ? <FaceRun uid={who.uid} run={seeFace} onEnd={onFace} onHint={(h) => { hint.current = h; }} /> : <AppIcon size={76} />}
        <Dialog.Title asChild><h1>{MONEY_APP_NAME}</h1></Dialog.Title>
        <p className="mn-gate-text">{sure ? "First show that it is you" : `Locked for ${who.name.split(" ")[0] || "you"}`}</p>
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
        {face === "ready" && (lock.way === "phone" ? !typing : !password) && <button type="button" className="mn-btn is-big" onClick={faceByHand} data-test="unlock-face"><ScanFace size={20} strokeWidth={2} aria-hidden="true" />{faceSaid ? "Try again" : "Unlock with face"}</button>}
        {typing ? <BigButton type="submit" busy={busy} data-test="unlock-go">{busy ? "Opening…" : "Open"}</BigButton>
          : <BigButton onClick={withPhone} aria-busy={waiting} data-test="unlock">{waiting ? <LoaderCircle size={18} className="animate-spin" aria-hidden="true" /> : <Sign size={20} strokeWidth={2} aria-hidden="true" />}{waiting ? "Waiting for the phone…" : "Unlock"}</BigButton>}
        <div className="mn-gate-links">
          {(lock.way === "phone" || pin === "ready") && <button type="button" className="mn-link" onClick={otherWay} data-test="unlock-other">{typing ? pin === "ready" ? "Use the PIN" : <><Sign size={16} aria-hidden="true" />Use {ownCheck}</> : <><KeyRound size={15} aria-hidden="true" />Use the DTS password</>}</button>}
          <button type="button" className="mn-link" onClick={onSignOut} data-test="lock-sign-out">{sure ? "Not now" : "Sign out"}</button>
        </div>
      </div>
    </form>
  );
}
