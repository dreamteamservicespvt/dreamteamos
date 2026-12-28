import { useEffect, useRef, useState } from "react";
import { doc, updateDoc } from "firebase/firestore";
import * as Dialog from "@radix-ui/react-dialog";
import { AnimatePresence } from "framer-motion";
import { Bell, BellOff, Check, ChevronDown, ChevronRight, Download, ExternalLink, Fingerprint, Grip, KeyRound, LoaderCircle, LockKeyhole, LockOpen, Mic, RefreshCw, SlidersHorizontal, Smartphone, Sparkles, Timer } from "lucide-react";
import { canTremble, feel, hasSense, readyFeel, setSense } from "@/components/money/feel";
import MoneySheet from "@/components/money/MoneySheet";
import { GetAppSheet } from "@/components/money/GetApp";
import { useHerName } from "@/components/money/nidhi/herName";
import { AmountField, Segmented } from "@/components/money/parts";
import { useBackCloses } from "@/components/money/screen";
import { useMoneyTheme, type MoneyLook } from "@/components/money/theme";
import { db } from "@/services/firebase";
import { checkForUpdate, openNewVersion, pendingBuildId, RUNNING_BUILD_ID } from "@/services/appUpdate";
import { testMoneyNews } from "@/services/moneyNews";
import { saveLarge } from "@/services/moneySettings";
import { useMoneySettings } from "@/hooks/useMoneySettings";
import { LOCK_AFTER, lockAfterWords, readLockAfter } from "@/utils/appLock";
import { MONEY_APP_NAME, moneyRouteOf } from "@/utils/moneyApp";
import { whyNoLimit } from "@/utils/moneyLimits";
import { QUIET, wantsNews, type MoneyNotify } from "@/utils/moneyNews";
import type { AppUser } from "@/types";
import { ANDROID_APP, canHaveApp, homeScreen, HOW_TO_INSTALL, inAndroidApp, isInstalled, oldAndroidApp, isPhone, ownCheck } from "@/money/device";
import { forgetFace, hasCamera, knowsFace, learnFace, type FaceEnd } from "@/money/face";
import FaceRun, { FACE_SAID } from "@/money/FaceRun";
import { useInstall } from "@/money/Install";
import { keepLockAfter, lockAfter, openWithPassword, openWithPhone, phoneCanCheck, setPhoneLock, stopAsking, type LockKept } from "@/money/lock";
import { knowsPin, setPin } from "@/money/pin";
import { usePinChoice } from "@/money/PinPad";
import { pushState, thisToken, turnOnPush, type PushState } from "@/money/push";

type Ring = Exclude<keyof MoneyNotify, "quiet">;
const RINGS: { key: Ring; title: string; text: string }[] = [
  { key: "entries", title: "What the others do", text: "Every expense, income, transfer and correction" },
  { key: "own", title: "What I do myself", text: "A quiet copy, like the bank's message" },
  { key: "evening", title: "The day, every evening", text: "About 8:30: what moved, and what is left" },
  { key: "week", title: "The week, on Sunday", text: "In the evening: spent, came in, and most on what" },
  { key: "limits", title: "Limits", text: "An account runs low, a budget is nearly used, a large expense" },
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
  const her = useHerName();
  /** The Android app was asked for: what to do with the file. */
  const [fetched, setFetched] = useState(false);

  return (
    <MoneySheet title="Settings" onClose={onClose}>
      <div className="mn-group">
        <div className="mn-acct"><span className="mn-face"><Face user={user} /></span><div><b><span className="mn-cut">{user.name}</span></b><small>{user.email}</small></div></div>
      </div>

      <Block title="Look"><Segmented<MoneyLook> label="Look" value={own ?? "light"} onChange={setTheme} options={[{ key: "auto", label: "Automatic", test: "look-auto" }, { key: "light", label: "Light", test: "look-light" }, { key: "dark", label: "Dark", test: "look-dark" }]} /></Block>
      <SenseBlock />
      <LockBlock user={user} lock={lock} onLock={onLock} onAgain={onAgain} onShut={() => { onClose(); onShut(); }} />
      <NewsBlock user={user} />

      <Block title="App" tip={fetched ? HOW_TO_INSTALL : undefined}>
        <div className="mn-group">
          {canInstall && !isInstalled() && <Row icon={<Download size={18} />} onClick={() => void install().catch(() => undefined)} test="settings-install">Install {MONEY_APP_NAME}</Row>}
          {!isPhone && <Row icon={<Smartphone size={18} />} onClick={onPhone} test="settings-phone">Get it on the phone</Row>}
          {inAndroidApp() && <a className="mn-acct is-row" href={homeScreen()} data-test="settings-nidhi-home"><Mic size={18} aria-hidden="true" /><span>{her} on your home screen</span><ChevronRight size={17} strokeWidth={2.6} className="mn-go" aria-hidden="true" /></a>}
          {(canHaveApp() || oldAndroidApp()) && <a className="mn-acct is-row" href={ANDROID_APP} download="DTS-Money.apk" onClick={() => setFetched(true)} data-test="settings-android"><Mic size={18} aria-hidden="true" /><span>{oldAndroidApp() ? "Update the Android app" : `${her} on your home screen`}</span><Download size={17} strokeWidth={2.4} className="mn-go" aria-hidden="true" /></a>}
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

/** On this phone only: another one may lie in a meeting. */
function SenseBlock() {
  const [sounds, setSounds] = useState(() => hasSense("sounds")), [trembles, setTrembles] = useState(() => hasSense("trembles"));
  const sound = (on: boolean) => { setSense("sounds", on); setSounds(on); if (on) { readyFeel("came"); feel("came"); } };
  const tremble = (on: boolean) => { setSense("trembles", on); setTrembles(on); if (on) try { navigator.vibrate([16, 94, 20, 90, 44]); } catch { /* not allowed here */ } };
  return (
    <Block title="Sounds and touch">
      <div className="mn-group">
        <label className="mn-field is-tall"><span>Sounds<small>Soft notes when something is done</small></span>
          <input type="checkbox" role="switch" className="mn-switch" checked={sounds} onChange={(e) => sound(e.target.checked)} data-test="sense-sounds" /></label>
        {canTremble() && <label className="mn-field is-tall"><span>Vibration<small>A short tap of the phone when it is done</small></span>
          <input type="checkbox" role="switch" className="mn-switch" checked={trembles} onChange={(e) => tremble(e.target.checked)} data-test="sense-trembles" /></label>}
      </div>
    </Block>
  );
}

function Row({ icon, children, onClick, busy, on, test }: { icon: React.ReactNode; children: React.ReactNode; onClick?: () => void; busy?: boolean; on?: boolean; test?: string }) {
  return (
    <button type="button" className="mn-acct is-row" onClick={onClick} disabled={busy} aria-pressed={on} data-test={test}>
      {icon}<span>{children}</span>{busy ? <LoaderCircle size={17} className="animate-spin" aria-hidden="true" /> : on === undefined ? <ChevronRight size={17} strokeWidth={2.3} aria-hidden="true" /> : on && <Check className="is-tick" size={18} strokeWidth={2.8} aria-hidden="true" />}
    </button>
  );
}

export function LockBlock({ user, lock, onLock, onAgain, onShut }: { user: AppUser; lock: LockKept; onLock: (lock: LockKept) => void; onAgain: () => void; onShut: () => void }) {
  const [can, setCan] = useState(lock.way === "phone");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [after, setAfter] = useState(lockAfter);
  useEffect(() => { void phoneCanCheck().then(setCan); }, []);
  // Whoever only holds the open app must not make its lock another one, or take it off: first it is asked who they are. Good for a minute, since a phone may want a new tap.
  const then = useRef<() => void>(() => undefined), provedAt = useRef(0);
  const proof = useProof(lock, "way", () => { provedAt.current = Date.now(); then.current(); });
  const sure = (run: () => void) => {
    then.current = run;
    if (lock.way === "off" || Date.now() - provedAt.current < 60_000) run(); else void proof.ask();
  };
  const choose = (way: "password" | "off") => { if (lock.way !== way) sure(() => onLock({ way })); };
  // Tapped again where it is on already: a new key, for a phone that was reset or has a new screen lock.
  const withPhone = async () => {
    setBusy(true); setFailed(false);
    if (await setPhoneLock(user)) onAgain(); else setFailed(true);
    setBusy(false);
  };
  return (
    <Block title="Lock" tip={failed ? "That did not work, so nothing was changed. Try again." : lock.way === "off" ? "Anybody who opens this computer can open the book." : "It also locks when nobody has touched it for 10 minutes."}>
      <div className="mn-group">
        {can && <Row icon={<Fingerprint size={18} />} on={lock.way === "phone"} busy={busy} onClick={() => (lock.way === "phone" ? void withPhone() : sure(() => void withPhone()))} test="lock-way-phone">{ownCheck[0].toUpperCase() + ownCheck.slice(1)}</Row>}
        <Row icon={<KeyRound size={18} />} on={lock.way === "password"} onClick={() => choose("password")} test="lock-way-password">DTS password</Row>
        {!isPhone && <Row icon={<LockOpen size={18} />} on={lock.way === "off"} onClick={() => choose("off")} test="lock-way-off">No lock</Row>}
        {proof.said && <p className="mn-field"><small role="status" className="mn-look-said" data-test="way-said">{proof.said}</small></p>}
        {proof.form}
        {lock.way !== "off" && <PinRow key={`pin-${lock.way}`} uid={user.uid} lock={lock} />}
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

/** Whoever holds the open app could teach it their own face, or give it their own PIN: first the lock is asked who they are. */
function useProof(lock: LockKept, name: string, onProved: () => void) {
  const [step, setStep] = useState<"off" | "phone" | "password">("off");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const turns = useRef(0);
  useEffect(() => () => { turns.current = -1; }, []);
  const drop = () => { turns.current += 1; setSaid(null); setPassword(""); setBusy(false); if (step === "phone") stopAsking(); setStep("off"); };
  const ask = async () => {
    const mine = ++turns.current;
    setSaid(null); setPassword(""); setBusy(false);
    if (lock.way !== "phone") { setStep("password"); return; }
    setStep("phone");
    const yes = await openWithPhone(lock.key!);
    if (mine !== turns.current) return;
    setStep("off");
    if (yes) onProved(); else setSaid(`The ${here} did not recognise you. Try again.`);
  };
  const prove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !password) return;
    const mine = turns.current;
    setBusy(true); setSaid(null);
    const problem = await openWithPassword(password);
    if (mine !== turns.current) return;
    setBusy(false); setPassword("");
    if (problem) setSaid(problem); else { setStep("off"); onProved(); }
  };
  const form = step === "password" && (
    <form className="mn-field" onSubmit={prove} data-test={`${name}-prove`}>
      <input type="password" autoComplete="current-password" aria-label="DTS password" placeholder="DTS password, to be sure it is you" value={password} onChange={(e) => setPassword(e.target.value)} data-test={`${name}-password`} />
      <button type="submit" className="mn-btn is-solid" disabled={busy || !password} data-test={`${name}-go`}>{busy ? "Checking…" : "Next"}</button>
    </form>
  );
  return { ask, drop, form, said, on: step !== "off" };
}

/** The app's own face check, beside the lock chosen above: most Android phones never let their own face unlock speak for an app. */
export function FaceRow({ uid, lock }: { uid: string; lock: LockKept }) {
  const [on, setOn] = useState(() => knowsFace(uid));
  const [learning, setLearning] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const proof = useProof(lock, "face", () => setLearning(true));
  const turn = (to: boolean) => {
    setSaid(null);
    if (to) { void proof.ask(); return; }
    proof.drop(); setLearning(false); forgetFace(uid); setOn(false);
  };
  const done = (end: FaceEnd) => {
    setLearning(false); setOn(knowsFace(uid));
    setSaid(end === "yes" ? "It knows your face now. Look at the phone, and it opens." : FACE_SAID[end] ?? null);
  };
  const words = proof.said ?? said;
  return (
    <>
      <label className="mn-field is-tall"><span>Face unlock<small>Kept on this {here} only. For a day after your {here}'s lock or the PIN it opens without a blink, so a good photo of you could open it too.</small>{words && <small role="status" className="mn-look-said" data-test="face-said">{words}</small>}</span>
        <input type="checkbox" role="switch" className="mn-switch" checked={on || proof.on || learning} onChange={(e) => turn(e.target.checked)} data-test="face-switch" /></label>
      {proof.form}
      {learning && <div className="mn-look-box"><FaceRun uid={uid} run={learnFace} onEnd={done} /></div>}
    </>
  );
}

/** The app's own PIN: set, or changed by somebody the lock knows. */
export function PinRow({ uid, lock }: { uid: string; lock: LockKept }) {
  const [known, setKnown] = useState(() => knowsPin(uid));
  const [choosing, setChoosing] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const proof = useProof(lock, "pin", () => setChoosing(true));
  const words = proof.said ?? said;
  return (
    <>
      <Row icon={<Grip size={18} />} onClick={() => { setSaid(null); if (proof.on) proof.drop(); else void proof.ask(); }} test="pin-row">{known ? "Change the PIN" : "Open it with a PIN"}</Row>
      {words && <p className="mn-field"><small role="status" className="mn-look-said" data-test="pin-said">{words}</small></p>}
      {proof.form}
      <Dialog.Root open={choosing} onOpenChange={setChoosing}>
        <Dialog.Portal>
          <Dialog.Content className="mn mn-lock" aria-describedby={undefined} data-test="pin-choose" onOpenAutoFocus={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).focus({ preventScroll: true }); }}>
            <ChoosePin uid={uid} onBack={() => setChoosing(false)} onDone={() => { setChoosing(false); setKnown(true); setSaid("Done. The new PIN opens the app."); }} />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
function ChoosePin({ uid, onBack, onDone }: { uid: string; onBack: () => void; onDone: () => void }) {
  const choice = usePinChoice((pin) => void setPin(uid, pin).then(onDone));
  useBackCloses(onBack);
  return (
    <div className="mn-gate-in is-pad">
      <div className="mn-gate-top"><Dialog.Title asChild><h1>{choice.title}</h1></Dialog.Title>{choice.line}{choice.pad}</div>
      <div className="mn-gate-links"><button type="button" className="mn-link" onClick={onBack} data-test="pin-cancel">Cancel</button></div>
    </div>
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
  /** Chosen once and then left alone: the switches are behind one row. */
  const [all, setAll] = useState(false);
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
  const set = (key: keyof MoneyNotify, on: MoneyNotify[keyof MoneyNotify]) => {
    setFailed(false);
    // At once: each switch is a field of its own, and without internet a write answers only when it is back, so nothing may wait behind it.
    updateDoc(doc(db, "users", user.uid), { [`moneyNotify.${key}`]: on }).catch(() => setFailed(true));
  };
  const blocked = state === "blocked", quiet = user.moneyNotify?.quiet || null;
  const wanted = RINGS.filter((r) => wantsNews(user.moneyNotify, r.key)).length;
  return (
    <Block title="Notifications" tip={failed ? "That could not be saved. Try again." : said ?? (blocked ? undefined : STATE[state])}>
      {/* Green switches say that it rings. (They can still be changed: another phone of this person may.) */}
      {blocked && <p className="mn-offline is-in-sheet" role="status" data-test="push-blocked"><BellOff size={18} strokeWidth={2.1} aria-hidden="true" /><span>{STATE.blocked}</span></p>}
      <div className="mn-group" data-mute={blocked || undefined}>
        {state === "off" && <Row icon={<Bell size={18} />} busy={busy} onClick={turnOn} test="push-on">Turn on for this {here}</Row>}
        <button type="button" className="mn-acct is-row" onClick={() => setAll(!all)} aria-expanded={all} data-test="rings"><SlidersHorizontal size={18} aria-hidden="true" /><span>What you are told</span>
          <small>{wanted === RINGS.length ? "Everything" : wanted === 0 ? "Nothing" : `${wanted} of ${RINGS.length}`}{quiet && ", quiet hours"}</small><ChevronDown className="mn-turns" size={17} strokeWidth={2.3} aria-hidden="true" /></button>
        {all && RINGS.map((r) => (
          <label className="mn-field is-tall" key={r.key}><span>{r.title}<small>{r.text}</small></span>
            <input type="checkbox" role="switch" className="mn-switch" checked={wantsNews(user.moneyNotify, r.key)} onChange={(e) => set(r.key, e.target.checked)} data-test={`ring-${r.key}`} /></label>
        ))}
        {state === "on" && <Row icon={<Bell size={18} />} busy={busy} onClick={test} test="push-test">Send a test</Row>}
      </div>
      {all && <><div className="mn-group mn-block" data-mute={blocked || undefined}>
        <label className="mn-field is-tall"><span>Quiet hours<small>The news still comes, without a sound</small></span>
          <input type="checkbox" role="switch" className="mn-switch" checked={!!quiet} onChange={(e) => set("quiet", e.target.checked ? QUIET : false)} data-test="quiet" /></label>
        {quiet && ([["from", "From"], ["to", "Until"]] as const).map(([end, words]) => (
          <label className="mn-field" key={end}><span>{words}</span>
            <input type="time" className="mn-time" value={quiet[end]} onChange={(e) => { if (e.target.value) set("quiet", { ...quiet, [end]: e.target.value }); }} data-test={`quiet-${end}`} /></label>
        ))}
      </div>
      <LargeRow /></>}
    </Block>
  );
}

/** From which amount one expense is said louder. One number for all four admins (`money_settings/book`), saved when the field is left. */
function LargeRow() {
  const settings = useMoneySettings(true);
  const [typed, setTyped] = useState<string | null>(null), [error, setError] = useState("");
  const now = settings?.big ? String(settings.big) : "";
  const save = async () => {
    if (typed === null || Number(typed || 0) === Number(now || 0)) { setTyped(null); return; }
    const amount = Number(typed) > 0 ? Number(typed) : null, problem = amount === null ? null : whyNoLimit(amount);
    if (problem) { setError(problem); return; }
    setError("");
    const refused = () => setError("That could not be saved. Try again.");
    try { await saveLarge(amount, refused); setTyped(null); } catch { refused(); }
  };
  return (
    <>
      <div className="mn-group mn-block" onBlur={() => void save()} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLElement).blur?.(); }}>
        <div className="mn-field is-tall"><span>A large expense<small>From this amount on it is said louder. Empty: never.</small></span>
          <AmountField row value={typed ?? now} onChange={(v) => { setTyped(v); setError(""); }} label="A large expense starts at" test="large-from" /></div>
      </div>
      <p className="mn-tip" data-warn={!!error || undefined} role={error ? "alert" : undefined}>{error || "The amount is the same for all admins. The switches and quiet hours are yours alone."}</p>
    </>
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
