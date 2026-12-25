import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type ComponentType } from "react";
import { AnimatePresence } from "framer-motion";
import { useLocation, useNavigate } from "react-router-dom";
import { signOut } from "firebase/auth";
import { BellRing, ChevronRight, WalletCards } from "lucide-react";
import "@/components/money/money.css";
import { soundsHere } from "@/components/money/feel";
import MoneyAlert from "@/components/money/MoneyAlert";
import type { StartFrame } from "@/components/money/StartSheet";
import ThemeSwitch from "@/components/money/ThemeSwitch";
import { LINES } from "@/components/money/nidhi/lines";
import { holdBack, useKeyboardRoom, useQuestion } from "@/components/money/screen";
import { pageUnderClock, useMoneyTheme } from "@/components/money/theme";
import { Toaster } from "@/components/ui/toaster";
import { toast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { auth } from "@/services/firebase";
import IncomeExpenses from "@/pages/shared/IncomeExpenses";
import { closePhotos, forgetDetailKeys } from "@/services/moneyDetails";
import { onUpdateAvailable, openNewVersion, safeToAutoApply, startUpdateWatch } from "@/services/appUpdate";
import { isMoneyRole, MONEY_APP_NAME } from "@/utils/moneyApp";
import type { AppUser } from "@/types";
import Bell from "@/money/Bell";
import Gate, { BigButton, Words } from "@/money/Gate";
import Install from "@/money/Install";
import { Lock, LockSetup } from "@/money/LockScreen";
import { LockMore, missingWays, type LockStep, type Who } from "@/money/LockSteps";
import Me from "@/money/Settings";
import SignIn from "@/money/SignIn";
import { isInstalled, isPhone, kept, passing } from "@/money/device";
import { isLooking } from "@/money/face";
import { leave } from "@/money/leave";
import { isAsking } from "@/money/lock";
import { pushState, refreshPhone, startWorker, stopRinging, turnOnPush } from "@/money/push";
import { takeSharedPicture, takeSharedText } from "@/money/shared";
import { isSure, noteSure, notSure } from "@/money/sure";
import { firstTime, useTour, useTourPart, type Tour, type TourPart, type TourStep } from "@/money/tour";
import { useAppLock } from "@/money/useAppLock";

/**
 * DTS Money (owner, 2026-12-22): Income & Expenses alone, as an app on the phones of the people who keep the book. It is the same page as in
 * DTS-OS (`pages/shared/IncomeExpenses`) inside its own frame: put on the home screen, signed in once with the DTS login, opened with the
 * phone's own lock, and told by the phone when money moves. One screen after the other asks for each of these, once; the first time Nidhi leads
 * through them (`tour.ts`).
 */
const IN_BROWSER = "dts.money.inBrowser";
/** The install screen has its own address: a notification that is tapped looks for the app by it (`public/money-sw.js`), and must not find this page left open in the browser. */
const BOOK = "/money", INSTALL = "/money/install";

export default function MoneyApp() {
  const { user, loading } = useAuth();
  const [inBrowser, setInBrowser] = useState(() => !!passing.get(IN_BROWSER));
  const installing = isPhone && !isInstalled() && !inBrowser;
  useKeyboardRoom();
  useStatusBar();
  useAddress(installing ? INSTALL : BOOK);
  useEffect(() => { soundsHere(); void startWorker(); }, []);
  // Nobody is signed in: by hand, or because the password was changed elsewhere. Then nobody's news comes to this phone either.
  // (Signed in and the profile did not come is another matter: a poor line, and the phone goes on ringing.)
  // Only for a login this phone had kept: while somebody signs in here, the form stays and says itself what is wrong.
  const signingIn = useRef(false);
  if (!loading) signingIn.current = !user && (signingIn.current || !auth.currentUser);
  const unread = !loading && !user && !signingIn.current;
  useEffect(() => { if (!loading && !user && !auth.currentUser) { void stopRinging(); shutDetails(); } }, [loading, user]);
  useLinks();
  const tour = useTour();
  const part = useTourPart(tour.phase !== "over" && !installing, tour.asked);
  const here = part === "gone" ? null : part;

  const screen = () => {
    if (installing) return <Install onSkip={() => { passing.set(IN_BROWSER, "1"); setInBrowser(true); }} />;
    if (loading) return <Splash />;
    if (unread) return <Unread />;
    if (!user) {
      if (tour.phase === "hello" && part !== "gone") return here ? <here.Hello onDone={tour.begin} /> : <Splash />;
      return <SignIn guide={here && tour.phase === "steps" ? "sign" : undefined} />;
    }
    if (!isMoneyRole(user.role)) return <NotForYou user={user} />;
    return <Inside key={user.uid} user={user} tour={tour} part={part} />;
  };
  return <>{here && <here.Host />}{screen()}</>;
}

/** The same picture `money.html` shows while the code is on its way: from one to the other nothing moves. */
const Splash = () => <div className="mn-splash" role="status" aria-label={`Opening ${MONEY_APP_NAME}`}><img src="/dts-money/icon-192.png" width={96} height={96} alt="" /></div>;

/** The sign-in ended without "Sign out" (the password was changed: a lost phone): this phone can open nothing of "My details" any more. Entries not sent yet stay for the next sign-in. */
const shutDetails = (): void => { closePhotos(); void forgetDetailKeys().catch(() => undefined); };

/** The login stands, but who it is could not be read: no reason to ask for the password again. It tries by itself when the internet is back. */
function Unread() {
  const { ask, question } = useQuestion();
  const [going, setGoing] = useState(false);
  useEffect(() => {
    const again = () => window.location.reload();
    window.addEventListener("online", again);
    return () => window.removeEventListener("online", again);
  }, []);
  // The same way out as everywhere: the phone stops ringing, and the lock and the copy of the book go too.
  const out = () => { const uid = auth.currentUser?.uid; if (uid) void leave(uid, ask, () => setGoing(true)); else { shutDetails(); void signOut(auth); } };
  return (
    <>
      <Gate title="Could not open the book" text="The internet is too slow, or not there. You are still signed in." test="unread" foot={<BigButton onClick={() => window.location.reload()}>Try again</BigButton>}
        row={<button type="button" className="mn-link" disabled={going} onClick={out} data-test="unread-out">Sign out</button>} />
      <MoneyAlert question={question} />
    </>
  );
}

const Leaving = () => <div className="mn-leaving" role="status" data-test="leaving"><p>Signing out…</p></div>;

function NotForYou({ user }: { user: AppUser }) {
  const { ask, question } = useQuestion();
  const [going, setGoing] = useState(false);
  return (
    <>
      <Gate title="Not for this login" text={<>{MONEY_APP_NAME} is for the four admins who keep the money book. <b>{user.email}</b> is not one of them.</>} test="not-for-you"
        foot={<BigButton busy={going} onClick={() => void leave(user.uid, ask, () => setGoing(true))}>Sign out</BigButton>} />
      <MoneyAlert question={question} />
    </>
  );
}

/** A notification, a shortcut of the phone or a shared picture leads somewhere: that comes first. */
const leadsSomewhere = (): boolean => /[?&](entry|add|do|ask)=/.test(window.location.search);

function Inside({ user, tour, part }: { user: AppUser; tour: Tour; part: TourPart | "gone" | null }) {
  const who = useMemo<Who>(() => ({ uid: user.uid, name: user.name ?? "", email: user.email ?? "" }), [user.uid, user.name, user.email]);
  const { lock, locked, proved, inFront, open, shut, change, again } = useAppLock(user.uid);
  const { ask, question } = useQuestion();
  const [askedPush, setAskedPush] = useState(() => !!kept.get(ASKED_PUSH) || pushState() !== "off");
  // The easy ways to open it, for whoever had the lock before they were there: once, and only to somebody who has just opened it.
  const [more, setMore] = useState<LockStep[] | null>(null);
  useEffect(() => { if (!kept.get(ASKED_MORE)) void missingWays(user.uid).then(setMore); }, [user.uid]);
  const enough = () => { kept.set(ASKED_MORE, "1"); setMore(null); };
  const [going, setGoing] = useState(false);
  const goOut = useCallback(() => void leave(user.uid, ask, () => setGoing(true)), [user.uid, ask]);
  useUpdates(locked);
  // Open, not only started: whoever finds the phone can start the app, and must not put it back on the list of those that ring.
  useEffect(() => { if (!locked) void refreshPhone(user.uid); }, [user.uid, locked]);
  // Locked while something was being asked here: the answer is no. What the page was asking waits under the lock.
  const asked = useRef(question);
  asked.current = question;
  useEffect(() => { if (locked) asked.current?.answer(false); }, [locked]);
  useEffect(() => { holdBack(locked); return () => holdBack(false); }, [locked]);

  // ── "My details": a part of its own, fetched when nothing else is to be done. What is secret in it is shown only to somebody who has just proved who they are ──
  const [details, setDetails] = useState(0);
  const Details = useDetailsPart(details > 0, () => setDetails(0));
  const wanted = useRef<(() => void) | null>(null);
  const [asking, setAsking] = useState(false);
  const sure = useCallback((run: () => void) => {
    if (lock?.way === "off" || isSure()) { noteSure(); run(); return; }
    wanted.current = run;
    setAsking(true);
  }, [lock?.way]);
  const answered = (yes: boolean) => { const run = wanted.current; wanted.current = null; setAsking(false); if (yes) { noteSure(); run?.(); } };
  useEffect(() => { if (locked) { notSure(); closePhotos(); wanted.current = null; setAsking(false); } }, [locked]);
  const openDetails = useCallback(() => setDetails((n) => n + 1), []);

  // ── The first time: she greets, then stands beside each question this phone has not answered yet ──
  const [hurried] = useState(leadsSomewhere);
  const { phase, toPage, end } = tour, here = part === "gone" ? null : part;
  const welcome = (phase === "hello" || phase === "steps") && part !== "gone" && (!hurried || tour.asked > 0);
  const guide = (step: TourStep) => (here && welcome ? step : undefined);
  useEffect(() => { if (locked) here?.hush(); }, [locked, here]);
  const [met] = useState(phase === "over");
  const coach = useMemo(() => (phase === "page" && here ? {
    say: (line: "start" | "done") => { if (firstTime(line)) void here.say(line); },
    end: () => { here.hush(); end(); },
    ask: (({ text, ...parts }) => <Gate guide="start" test="tour-count" text={text ?? <Words>{LINES.start}</Words>} {...parts} />) as StartFrame,
  } : undefined), [phase, here, end]);

  if (welcome && phase === "hello" && !locked) return here ? <here.Hello name={user.name} onDone={tour.begin} onLater={lock ? tour.later : undefined} /> : <Splash />;
  if (!lock) return <LockSetup guide={guide("lock")} who={who} onPhone={() => { enough(); again(); }} onChoose={(to) => { enough(); change(to); }} />;
  if (!locked && proved && !hurried && lock.way !== "off" && more?.length) return <LockMore who={who} steps={more} onDone={() => { enough(); again(); }} />;
  // Offered to whoever has opened the lock, not to somebody who found the phone.
  if (!locked && !askedPush) return <AskPush guide={guide("news")} uid={user.uid} onDone={() => { kept.set(ASKED_PUSH, "1"); setAskedPush(true); }} />;
  /** While her last question is on the screen the book is fetched behind it: after "Continue" it is there, not on its way. */
  const behind = welcome && !locked;
  return (
    <>
      <div className="mn-app" data-behind={behind || undefined}>
        <main>
          <IncomeExpenses shell={{
            title: "Money", locked: locked || behind, coach, met, takePicture: takeSharedPicture, takeText: takeSharedText, busy: details > 0, onDetails: openDetails,
            shortcuts: <DetailsButton onClick={openDetails} busy={details > 0 && !Details} />,
            tools: <><ThemeSwitch /><Bell uid={user.uid} locked={locked} /><Me user={user} lock={lock} onLock={change} onAgain={again} onShut={shut} onSignOut={goOut} onWelcome={tour.again} /></>,
          }} />
        </main>
      </div>
      {behind && (here ? <here.Talk onDone={toPage} /> : <Splash />)}
      <AnimatePresence>{details > 0 && Details && <Details key={`details-${details}`} uid={user.uid} locked={locked || asking} shut={locked} sure={sure} onClose={() => setDetails(0)} />}</AnimatePresence>
      <Lock sure open={asking && !locked} lock={lock} who={who} onOpen={() => answered(true)} onAgain={() => { again(); answered(true); }} onSignOut={() => answered(false)} />
      <Lock open={locked} lock={lock} who={who} calm={inFront} onOpen={open} onAgain={again} onSignOut={goOut} />
      <MoneyAlert question={question} overLock />
      {going && <Leaving />}
      <Toaster />
    </>
  );
}

type DetailsPart = ComponentType<ComponentProps<typeof import("@/money/details/Details").default>>;

/** Fetched a while after the page is there, or at the tap; not there and not to be had: said, and nothing hangs. */
function useDetailsPart(wanted: boolean, onGone: () => void): DetailsPart | null {
  const [part, setPart] = useState<{ Part: DetailsPart } | null>(null);
  const gone = useRef(onGone);
  gone.current = onGone;
  useEffect(() => {
    if (part) return;
    let over = false;
    const fetchIt = () => import("@/money/details/Details").then((m) => { if (!over) setPart({ Part: m.default }); }, () => {
      if (over || !wanted) return;
      gone.current();
      toast({ title: "My details could not open", description: "Look at the internet and tap again.", className: "mn mn-toast", variant: "destructive" });
    });
    const late = wanted ? undefined : setTimeout(fetchIt, 6000);
    if (wanted) void fetchIt();
    return () => { over = true; clearTimeout(late); };
  }, [wanted, part]);
  return part?.Part ?? null;
}

function DetailsButton({ onClick, busy }: { onClick: () => void; busy: boolean }) {
  return (
    <button type="button" className="mn-short" onClick={onClick} aria-busy={busy || undefined} data-test="my-details">
      <span aria-hidden="true"><WalletCards size={22} strokeWidth={2} /></span>
      <span><b>My details</b><small>Bank, UPI, cards, PAN: copy in one tap</small></span>
      <ChevronRight size={18} strokeWidth={2.4} aria-hidden="true" />
    </button>
  );
}

const ASKED_PUSH = "dts.money.askedPush", ASKED_MORE = "dts.money.askedMore";

/** Asked in our own words first: the phone's own question comes once, and a "no" there can only be taken back in its settings. */
function AskPush({ uid, onDone, guide }: { uid: string; onDone: () => void; guide?: TourStep }) {
  const [busy, setBusy] = useState(false);
  return (
    <Gate guide={guide} icon={<span className="mn-gate-sign" aria-hidden="true"><BellRing size={40} strokeWidth={1.8} /></span>} title="Know when money moves" test="ask-push"
      text={guide ? <Words>{LINES.news}</Words> : "When somebody adds an expense, it comes to the top of your screen like a message. Every evening the day's total, and a reminder before a bill."}
      foot={<>{guide && <p className="mn-gate-small">Every evening the day's total, and a reminder before a bill.</p>}
        <BigButton busy={busy} data-test="ask-push-yes" onClick={async () => { setBusy(true); await turnOnPush(uid).catch(() => undefined); onDone(); }}>Turn on notifications</BigButton></>}
      row={<button type="button" className="mn-link" onClick={onDone} data-test="ask-push-no">Not now</button>} />
  );
}

/** Whatever way it was opened: each screen stands at its own address. */
function useAddress(path: string): void {
  const at = useLocation(), go = useNavigate();
  useEffect(() => { if (at.pathname !== path) go(path + at.search + at.hash, { replace: true }); }, [at, path, go]);
}

/** The phone's own bar above the app takes the colour of the page under it. */
function useStatusBar(): void {
  const { theme } = useMoneyTheme();
  useEffect(() => pageUnderClock(theme === "dark" ? "#09090b" : "#f2f2f7"), [theme]);
}

/** A notification that was tapped while the app was already open: the worker only says where to go, so nothing half-typed is lost. */
function useLinks(): void {
  const go = useNavigate();
  useEffect(() => {
    const worker = navigator.serviceWorker;
    if (!worker) return;
    const hear = (e: MessageEvent) => { const to = e.data?.open; if (typeof to === "string" && /^\/money(\?|$)/.test(to)) go(to); };
    worker.addEventListener("message", hear);
    return () => worker.removeEventListener("message", hear);
  }, [go]);
}

const TAKEN = "dts.money.taken";
/** After that long the same version is tried once more: the last time the line may have been too slow for it. */
const TRY_AGAIN_MS = 10 * 60_000;
const tookLately = (version: string): boolean => { const [v, at] = (passing.get(TAKEN) ?? "").split("@"); return v === version && Date.now() - Number(at) < TRY_AGAIN_MS; };
/** A password or a PIN half typed at the lock. (React keeps `defaultValue` level with what is typed, so the general check does not see it.) */
const isTyping = (): boolean => [...document.querySelectorAll<HTMLInputElement>("[data-lock] input[type=password]")].some((field) => !!field.value) || !!document.querySelector("[data-lock] [data-typed]:not([data-typed='0'])");

/**
 * A new version is taken by itself when nobody is looking: the app is in the background, or locked with nothing open behind the lock and nobody
 * at it. Each version once: where the internet is slow the kept page opens again (`public/money-sw.js`), and it would go round and round.
 */
function useUpdates(locked: boolean): void {
  const [ready, setReady] = useState<string | null>(null);
  useEffect(() => startUpdateWatch(), []);
  useEffect(() => onUpdateAvailable(setReady), []);
  useEffect(() => {
    if (!ready) return;
    const take = () => {
      if (tookLately(ready) || (document.visibilityState !== "hidden" && !locked) || isAsking() || isLooking() || isTyping() || !safeToAutoApply()) return;
      passing.set(TAKEN, `${ready}@${Date.now()}`);
      openNewVersion();
    };
    take();
    document.addEventListener("visibilitychange", take);
    return () => document.removeEventListener("visibilitychange", take);
  }, [ready, locked]);
}
