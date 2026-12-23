import { useEffect, useRef, useState } from "react";
import { doc, updateDoc } from "firebase/firestore";
import { AnimatePresence } from "framer-motion";
import { Bell, BellOff, Check, ChevronRight, Download, ExternalLink, Fingerprint, KeyRound, LoaderCircle, LockKeyhole, LockOpen, RefreshCw, Smartphone, Sparkles, Timer } from "lucide-react";
import MoneySheet from "@/components/money/MoneySheet";
import { GetAppSheet } from "@/components/money/GetApp";
import { Segmented } from "@/components/money/parts";
import { useMoneyTheme, type MoneyTheme } from "@/components/money/theme";
import { db } from "@/services/firebase";
import { checkForUpdate, openNewVersion, pendingBuildId, RUNNING_BUILD_ID } from "@/services/appUpdate";
import { testMoneyNews } from "@/services/moneyNews";
import { LOCK_AFTER, lockAfterWords, readLockAfter } from "@/utils/appLock";
import { MONEY_APP_NAME, moneyRouteOf } from "@/utils/moneyApp";
import { wantsNews, type MoneyNotify } from "@/utils/moneyNews";
import type { AppUser } from "@/types";
import { isInstalled, isPhone, ownCheck } from "@/money/device";
import { forgetFace, hasCamera, knowsFace, learnFace, type FaceEnd } from "@/money/face";
import FaceRun, { FACE_SAID } from "@/money/FaceRun";
import { useInstall } from "@/money/Install";
import { keepLockAfter, lockAfter, openWithPassword, openWithPhone, phoneCanCheck, setPhoneLock, stopAsking, type LockKept } from "@/money/lock";
import { pushState, thisToken, turnOnPush, type PushState } from "@/money/push";

const RINGS: { key: keyof MoneyNotify; title: string; text: string }[] = [
  { key: "entries", title: "What the others do", text: "Every expense, income, transfer and correction" },
  { key: "own", title: "What I do myself", text: "A quiet copy, like the bank's message" },
  { key: "evening", title: "The day, every evening", text: "About 8:30: what moved, and what is left" },
  { key: "reminders", title: "Reminders", text: "The usual bills, and the check at the month's end" },
];

interface Props { user: AppUser; lock: LockKept; onLock: (lock: LockKept) => void; onAgain: () => void; onShut: () => void; onSignOut: () => void; /** Nidhi's welcome once more (`tour.ts`). */ onWelcome: () => void }

/** The person's own face at the top right, and behind it everything that is about this phone and not about the money. */
export default function Me(props: Props) {
  const [open, setOpen] = useState(0);
  const [phone, setPhone] = useState(0);
  const { user } = props;
  return (
    <>
      <button type="button" className="mn-round mn-me" onClick={() => setOpen((n) => n + 1)} aria-label="Settings" title="Settings" data-test="me"><Face user={user} /></button>
      <AnimatePresence>
        {open > 0 && <SettingsSheet key={`settings-${open}`} {...props} onClose={() => setOpen(0)} onPhone={() => { setOpen(0); setPhone((n) => n + 1); }} />}
        {phone > 0 && <GetAppSheet key={`phone-${phone}`} onClose={() => setPhone(0)} />}
      </AnimatePresence>
    </>
  );
}

const Face = ({ user }: { user: AppUser }) => (user.avatar ? <img src={user.avatar} alt="" /> : <span aria-hidden="true">{(user.name || user.email || "?").trim()[0]?.toUpperCase()}</span>);

function SettingsSheet({ user, lock, onLock, onAgain, onShut, onSignOut, onWelcome, onClose, onPhone }: Props & { onClose: () => void; onPhone: () => void }) {
  const { own, setTheme } = useMoneyTheme();
  const { canInstall, install } = useInstall();

  return (
    <MoneySheet title="Settings" onClose={onClose}>
      <div className="mn-group">
        <div className="mn-acct"><span className="mn-face"><Face user={user} /></span><div><b><span className="mn-cut">{user.name}</span></b><small>{user.email}</small></div></div>
      </div>

      <Block title="Look"><Segmented<MoneyTheme | "auto"> label="Look" value={own ?? "auto"} onChange={(v) => setTheme(v === "auto" ? null : v)} options={[{ key: "auto", label: "Automatic", test: "look-auto" }, { key: "light", label: "Light", test: "look-light" }, { key: "dark", label: "Dark", test: "look-dark" }]} /></Block>
      <LockBlock user={user} lock={lock} onLock={onLock} onAgain={onAgain} onShut={() => { onClose(); onShut(); }} />
      <NewsBlock user={user} />

      <Block title="App">
        <div className="mn-group">
          {canInstall && !isInstalled() && <Row icon={<Download size={18} />} onClick={() => void install().catch(() => undefined)} test="settings-install">Install {MONEY_APP_NAME}</Row>}
          {!isPhone && <Row icon={<Smartphone size={18} />} onClick={onPhone} test="settings-phone">Get it on the phone</Row>}
          <Row icon={<Sparkles size={18} />} onClick={() => { onClose(); onWelcome(); }} test="settings-welcome">Nidhi's welcome, once more</Row>
          <a className="mn-acct is-row" href={`https://dreamteamos.vercel.app${moneyRouteOf(user.role)}`} target="_blank" rel="noopener"><ExternalLink size={18} aria-hidden="true" /><span>Open DTS Manager</span><ChevronRight size={17} strokeWidth={2.3} aria-hidden="true" /></a>
          <Version />
        </div>
      </Block>
      <div className="mn-group mn-block"><button type="button" className="mn-acct is-add is-danger" onClick={onSignOut} data-test="sign-out">Sign out</button></div>
    </MoneySheet>
  );
}

const Block = ({ title, tip, children }: { title: string; tip?: React.ReactNode; children: React.ReactNode }) => (
  <section className="mn-block"><h3 className="mn-cap">{title}</h3>{children}{tip && <p className="mn-tip">{tip}</p>}</section>
);

function Row({ icon, children, onClick, busy, on, test }: { icon: React.ReactNode; children: React.ReactNode; onClick?: () => void; busy?: boolean; on?: boolean; test?: string }) {
  return (
    <button type="button" className="mn-acct is-row" onClick={onClick} disabled={busy} aria-pressed={on} data-test={test}>
      {icon}<span>{children}</span>{busy ? <LoaderCircle size={17} className="animate-spin" aria-hidden="true" /> : on === undefined ? <ChevronRight size={17} strokeWidth={2.3} aria-hidden="true" /> : on && <Check className="is-tick" size={18} strokeWidth={2.8} aria-hidden="true" />}
    </button>
  );
}

function LockBlock({ user, lock, onLock, onAgain, onShut }: { user: AppUser; lock: LockKept; onLock: (lock: LockKept) => void; onAgain: () => void; onShut: () => void }) {
  const [can, setCan] = useState(lock.way === "phone");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [after, setAfter] = useState(lockAfter);
  useEffect(() => { void phoneCanCheck().then(setCan); }, []);
  const withPhone = async () => {
    if (lock.way === "phone") return;
    setBusy(true); setFailed(false);
    if (await setPhoneLock(user)) onAgain(); else setFailed(true);
    setBusy(false);
  };
  return (
    <Block title="Lock" tip={failed ? "That did not work, so nothing was changed. Try again." : lock.way === "off" ? "Anybody who opens this computer can open the book." : "It also locks when nobody has touched it for 10 minutes."}>
      <div className="mn-group">
        {can && <Row icon={<Fingerprint size={18} />} on={lock.way === "phone"} busy={busy} onClick={withPhone} test="lock-way-phone">{ownCheck[0].toUpperCase() + ownCheck.slice(1)}</Row>}
        <Row icon={<KeyRound size={18} />} on={lock.way === "password"} onClick={() => onLock({ way: "password" })} test="lock-way-password">DTS password</Row>
        {!isPhone && <Row icon={<LockOpen size={18} />} on={lock.way === "off"} onClick={() => onLock({ way: "off" })} test="lock-way-off">No lock</Row>}
        {lock.way !== "off" && hasCamera() && <FaceRow key={lock.way} uid={user.uid} lock={lock} />}
        {lock.way !== "off" && (
          <label className="mn-field mn-choose"><Timer size={18} aria-hidden="true" /><span>Ask again after</span>
            <select value={after} onChange={(e) => { const m = readLockAfter(e.target.value); setAfter(m); keepLockAfter(m); }} data-test="lock-after">{LOCK_AFTER.map((m) => <option key={m} value={m}>{lockAfterWords(m)}</option>)}</select>
          </label>
        )}
        {lock.way !== "off" && <Row icon={<LockKeyhole size={18} />} onClick={onShut} test="lock-now">Lock it now</Row>}
      </div>
    </Block>
  );
}

const here = isPhone ? "phone" : "computer";

/** The app's own face check, beside the lock chosen above: most Android phones never let their own face unlock speak for an app. */
export function FaceRow({ uid, lock }: { uid: string; lock: LockKept }) {
  const [on, setOn] = useState(() => knowsFace(uid));
  /** Whoever holds the open app could teach it their own face: first the lock is asked who they are. */
  const [step, setStep] = useState<"off" | "phone" | "password" | "learn">("off");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const turns = useRef(0);
  useEffect(() => () => { turns.current = -1; }, []);
  const learning = step === "learn", setLearning = (yes: boolean) => setStep(yes ? "learn" : "off");
  const turn = async (to: boolean) => {
    const mine = ++turns.current;
    setSaid(null); setPassword(""); setBusy(false);
    if (!to) {
      if (step === "phone") stopAsking();
      setStep("off"); forgetFace(uid); setOn(false);
      return;
    }
    if (lock.way !== "phone") { setStep("password"); return; }
    setStep("phone");
    const yes = await openWithPhone(lock.key!);
    if (mine !== turns.current) return;
    setStep(yes ? "learn" : "off");
    if (!yes) setSaid(`The ${here} did not recognise you. Try again.`);
  };
  const prove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !password) return;
    const mine = turns.current;
    setBusy(true); setSaid(null);
    const problem = await openWithPassword(password);
    if (mine !== turns.current) return;
    setBusy(false); setPassword("");
    if (problem) setSaid(problem); else setStep("learn");
  };
  const done = (end: FaceEnd) => {
    setLearning(false); setOn(knowsFace(uid));
    setSaid(end === "yes" ? "It knows your face now. Look and blink once, and it opens." : FACE_SAID[end] ?? null);
  };
  return (
    <>
      <label className="mn-field is-tall"><span>Face unlock<small>Kept on this {here} only. The {here}'s own lock is stronger.</small>{said && <small role="status" className="mn-look-said" data-test="face-said">{said}</small>}</span>
        <input type="checkbox" role="switch" className="mn-switch" checked={on || step !== "off"} onChange={(e) => void turn(e.target.checked)} data-test="face-switch" /></label>
      {step === "password" && (
        <form className="mn-field" onSubmit={prove} data-test="face-prove">
          <input type="password" autoComplete="current-password" aria-label="DTS password" placeholder="DTS password, to be sure it is you" value={password} onChange={(e) => setPassword(e.target.value)} data-test="face-password" />
          <button type="submit" className="mn-btn is-solid" disabled={busy || !password} data-test="face-go">{busy ? "Checking…" : "Next"}</button>
        </form>
      )}
      {learning && <div className="mn-look-box"><FaceRun uid={uid} run={learnFace} onEnd={done} /></div>}
    </>
  );
}
const STATE: Record<PushState, string> = {
  on: isPhone ? "This phone rings, also when the app is closed." : "This computer shows them, also when the app is closed.", off: isPhone ? "This phone does not ring yet." : "This computer does not show them yet.",
  blocked: `Notifications are switched off for this app in the ${isPhone ? "phone" : "browser"}'s own settings. Allow them there, then come back.`,
  none: "This browser cannot ring. Install the app on the home screen, and it can.",
};

function NewsBlock({ user }: { user: AppUser }) {
  const [state, setState] = useState<PushState>(pushState);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  // Allowed in the phone's own settings, it counts as soon as the person is back.
  useEffect(() => {
    const look = () => setState(pushState());
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, []);
  const turnOn = async () => {
    setBusy(true); setSaid(null);
    const { state: now, listed } = await turnOnPush(user.uid);
    setState(now);
    if (now === "on" && !listed) setSaid(`Allowed, but this ${here} could not be put on the list. Check the internet and try once more.`);
    setBusy(false);
  };
  const test = async () => {
    setBusy(true); setSaid(null);
    try {
      if (!thisToken() && !(await turnOnPush(user.uid)).listed) { setSaid(`This ${here} is not on the list yet. Check the internet and try once more.`); return; }
      const { rang } = await testMoneyNews(thisToken() ?? undefined);
      setSaid(rang > 0 ? "Sent. It should be at the top of the screen now." : `It could not be sent to this ${here}. Turn the notifications off and on once in the ${isPhone ? "phone" : "browser"}'s settings.`);
    } catch { setSaid("It could not be sent. Check the internet and try again."); } finally { setBusy(false); }
  };
  const saving = useRef(Promise.resolve());
  const set = (key: keyof MoneyNotify, on: boolean) => {
    setFailed(false);
    // One after the other: two switches tapped quickly must not undo each other.
    saving.current = saving.current.then(() => updateDoc(doc(db, "users", user.uid), { [`moneyNotify.${key}`]: on })).catch(() => setFailed(true));
  };
  const blocked = state === "blocked";
  return (
    <Block title="Notifications" tip={failed ? "That could not be saved. Try again." : said ?? (blocked ? undefined : STATE[state])}>
      {/* Four green switches say that it rings. (They can still be changed: another phone of this person may.) */}
      {blocked && <p className="mn-offline is-in-sheet" role="status" data-test="push-blocked"><BellOff size={18} strokeWidth={2.1} aria-hidden="true" /><span>{STATE.blocked}</span></p>}
      <div className="mn-group" data-mute={blocked || undefined}>
        {state === "off" && <Row icon={<Bell size={18} />} busy={busy} onClick={turnOn} test="push-on">Turn on for this {here}</Row>}
        {RINGS.map((r) => (
          <label className="mn-field is-tall" key={r.key}><span>{r.title}<small>{r.text}</small></span>
            <input type="checkbox" role="switch" className="mn-switch" checked={wantsNews(user.moneyNotify, r.key)} onChange={(e) => set(r.key, e.target.checked)} data-test={`ring-${r.key}`} /></label>
        ))}
        {state === "on" && <Row icon={<Bell size={18} />} busy={busy} onClick={test} test="push-test">Send a test</Row>}
      </div>
    </Block>
  );
}

function Version() {
  const [state, setState] = useState<"" | "looking" | "latest" | "new">(() => (pendingBuildId() ? "new" : ""));
  const look = async () => {
    if (state === "new") { openNewVersion(); return; }
    setState("looking");
    setState(await checkForUpdate() ? "new" : "latest");
  };
  const built = Number(RUNNING_BUILD_ID) ? new Date(Number(RUNNING_BUILD_ID)).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "test";
  return (
    <button type="button" className="mn-acct is-row" onClick={look} disabled={state === "looking"} data-test="version">
      <RefreshCw size={18} className={state === "looking" ? "animate-spin" : undefined} aria-hidden="true" />
      <span>{state === "new" ? "Take the new version" : state === "latest" ? "This is the latest version" : "Look for a new version"}</span><small className="mn-num">{built}</small>
    </button>
  );
}
