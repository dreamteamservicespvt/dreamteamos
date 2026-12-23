import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Fingerprint, KeyRound, LoaderCircle, LockKeyhole, ScanFace } from "lucide-react";
import { buzz } from "@/components/money/screen";
import { MONEY_APP_NAME } from "@/utils/moneyApp";
import { LINES } from "@/components/money/nidhi/lines";
import Gate, { AppIcon, BigButton, Problem, Words } from "@/money/Gate";
import { isApple, isPhone, ownCheck } from "@/money/device";
import { cameraAllowed, checkFace, faceMissed, faceOpens, faceTrusted, hasCamera, knowsFace, type FaceEnd } from "@/money/face";
import FaceRun, { FACE_SAID } from "@/money/FaceRun";
import { openWithPassword, openWithPhone, phoneCanCheck, setPhoneLock, stopAsking, type LockKept } from "@/money/lock";
import type { TourStep } from "@/money/tour";

const Sign = isApple ? ScanFace : Fingerprint;
const Badge = () => <span className="mn-gate-sign" aria-hidden="true"><Sign size={42} strokeWidth={1.7} /></span>;
export interface Who { uid: string; name: string; email: string }

/** The first time on this phone: how it will open from now on. */
export function LockSetup({ who, onPhone, onChoose, guide }: { who: Who; onPhone: () => void; onChoose: (lock: LockKept) => void; guide?: TourStep }) {
  const [can, setCan] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // A screen lock made in the phone's settings just now counts as soon as the person is back.
  useEffect(() => {
    const look = () => { if (document.visibilityState === "visible") void phoneCanCheck().then(setCan); };
    look();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, []);
  if (can === null) return <Gate guide={guide} title={`Lock ${MONEY_APP_NAME}`} />;
  const turnOn = async () => {
    setBusy(true); setFailed(false);
    if (await setPhoneLock(who)) { buzz(); onPhone(); } else { setFailed(true); setBusy(false); }
  };
  const withPassword = () => { stopAsking(); onChoose({ way: "password" }); };
  const none = !isPhone && <button type="button" className="mn-link" onClick={() => onChoose({ way: "off" })} data-test="lock-off">No lock on this computer</button>;
  return can ? (
    <Gate guide={guide} icon={<Badge />} title={`Open it with ${ownCheck}`} test="lock-setup"
      text={guide ? <Words>{LINES.lock}</Words> : !isPhone ? "The same check this computer uses when you sign in to it." : `${isApple ? "" : "Your finger, your face or the PIN: whatever opens the phone also opens this app. "}Somebody else who holds your phone cannot see the money. Your face and finger never leave the phone.`}
      foot={<>{failed ? <Problem>That did not work. Try again, or use the DTS password.</Problem> : guide && isPhone && <p className="mn-gate-small">Your face and finger never leave the phone.</p>}<BigButton busy={busy} onClick={turnOn} data-test="lock-phone">{busy ? "Waiting for the phone…" : "Turn it on"}</BigButton></>}
      row={<><button type="button" className="mn-link" onClick={withPassword} data-test="lock-password">Use the DTS password instead</button>{none}</>} />
  ) : (
    <Gate guide={guide} icon={<span className="mn-gate-sign" aria-hidden="true"><LockKeyhole size={38} strokeWidth={1.8} /></span>} title={isPhone ? "This phone has no screen lock" : "Lock it on this computer?"} test="lock-setup"
      text={isPhone ? "Set a face, a finger or a PIN in the phone's settings and come back: then the app opens with it. Until then it asks for your DTS password every time, which needs the internet." : "This computer has no check of its own for this. The app can ask for your DTS password each time."}
      foot={<BigButton onClick={withPassword} data-test="lock-password">Use the DTS password</BigButton>} row={none} />
  );
}

/**
 * The lock itself. A dialog of the same kind as the sheets, opened after them: so it lies over whatever was open, takes the keyboard from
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
  const [typing, setTyping] = useState(lock.way !== "phone");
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
  const dropFace = () => { setFace((was) => (was === "runs" ? "ready" : was)); setFaceSaid(null); };
  const opened = (then: () => void) => { faceTrusted(who.uid); then(); };

  // Never two questions at once: whichever is asked for ends the other.
  const withFace = () => {
    if (last.current.at) dropPhone();
    setError(null); setFaceSaid(null);
    setFace("runs");
  };
  const onFace = (end: FaceEnd) => {
    if (end === "yes") { buzz(); opened(onOpen); return; }
    if (end === "other" || end === "still") faceMissed(who.uid);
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
  const otherWay = () => {
    setTyping(!typing); setError(null);
    if (typing) { void withPhone(); return; }
    dropFace(); dropPhone();
  };
  // Ask at once, as the phone's own lock does. Safari wants a tap first; then the button is there.
  const start = useRef(withPhone);
  /** Can the camera begin by itself now? Not over the phone's own question, and not while a password is being typed. */
  const mayLook = useRef<() => boolean>(() => false);
  mayLook.current = () => alive.current && face === "ready" && !last.current.at && !password && (!typing || lock.way !== "phone");
  useEffect(() => {
    alive.current = true;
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

  return (
    <form className="mn-gate-in" noValidate onSubmit={submit}>
      <div className="mn-gate-top">
        {face === "runs" ? <FaceRun uid={who.uid} run={checkFace} onEnd={onFace} /> : <AppIcon size={76} />}
        <Dialog.Title asChild><h1>{MONEY_APP_NAME}</h1></Dialog.Title>
        <p className="mn-gate-text">Locked for {who.name.split(" ")[0] || "you"}</p>
        {typing && (
          <div className="mn-group mn-gate-form">
            <input type="email" value={who.email} readOnly hidden autoComplete="username" aria-hidden="true" tabIndex={-1} />
            <label className="mn-field"><span className="mn-sr">DTS password</span><input ref={field} type="password" value={password} onChange={(e) => { setPassword(e.target.value); setError(null); dropFace(); }} placeholder="DTS password" autoComplete="current-password" enterKeyHint="go" data-test="unlock-password" autoFocus={lock.way === "phone"} /></label>
          </div>
        )}
      </div>
      <div className="mn-gate-foot">
        {error ? <Problem>{error}</Problem> : !typing && refused > 1 && face !== "runs" && !faceSaid && <Problem>Not opened. Try again, or use the DTS password.</Problem>}
        {!error && faceSaid && face !== "closed" && <Problem>{faceSaid}</Problem>}
        {face === "closed" && <p className="mn-gate-small" data-test="face-closed">The face way is closed after five misses. Open it once {lock.way === "phone" ? "the other way" : "with the password"}, and it is back.</p>}
        {face === "ready" && (lock.way === "phone" ? !typing : !password) && <button type="button" className="mn-btn is-big" onClick={withFace} data-test="unlock-face"><ScanFace size={20} strokeWidth={2} aria-hidden="true" />{faceSaid ? "Try again" : "Unlock with face"}</button>}
        {typing ? <BigButton type="submit" busy={busy} data-test="unlock-go">{busy ? "Opening…" : "Open"}</BigButton>
          : <BigButton onClick={withPhone} aria-busy={waiting} data-test="unlock">{waiting ? <LoaderCircle size={18} className="animate-spin" aria-hidden="true" /> : <Sign size={20} strokeWidth={2} aria-hidden="true" />}{waiting ? "Waiting for the phone…" : "Unlock"}</BigButton>}
        <div className="mn-gate-links">
          {lock.way === "phone" && <button type="button" className="mn-link" onClick={otherWay} data-test="unlock-other">{typing ? <><Sign size={16} aria-hidden="true" />Use {ownCheck}</> : <><KeyRound size={15} aria-hidden="true" />Use the DTS password</>}</button>}
          <button type="button" className="mn-link" onClick={onSignOut} data-test="lock-sign-out">Sign out</button>
        </div>
      </div>
    </form>
  );
}
