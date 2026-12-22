import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { BellRing } from "lucide-react";
import "@/components/money/money.css";
import MoneyAlert from "@/components/money/MoneyAlert";
import ThemeSwitch from "@/components/money/ThemeSwitch";
import { holdBack, useKeyboardRoom, useQuestion } from "@/components/money/screen";
import { useMoneyTheme } from "@/components/money/theme";
import { Toaster } from "@/components/ui/toaster";
import { useAuth } from "@/hooks/useAuth";
import IncomeExpenses from "@/pages/shared/IncomeExpenses";
import { onUpdateAvailable, openNewVersion, safeToAutoApply, startUpdateWatch } from "@/services/appUpdate";
import { isMoneyRole, MONEY_APP_NAME } from "@/utils/moneyApp";
import type { AppUser } from "@/types";
import Bell from "@/money/Bell";
import Gate, { BigButton } from "@/money/Gate";
import Install from "@/money/Install";
import { Lock, LockSetup, type Who } from "@/money/LockScreen";
import Me from "@/money/Settings";
import SignIn from "@/money/SignIn";
import { isInstalled, isPhone, kept, passing } from "@/money/device";
import { leave } from "@/money/leave";
import { isAsking } from "@/money/lock";
import { pushState, refreshPhone, startWorker, stopRinging, turnOnPush } from "@/money/push";
import { takeSharedPicture } from "@/money/shared";
import { useAppLock } from "@/money/useAppLock";

/**
 * DTS Money (owner, 2026-12-22): Income & Expenses alone, as an app on the phones of the people who keep the book. It is the same page as in
 * DTS-OS (`pages/shared/IncomeExpenses`) inside its own frame: put on the home screen, signed in once with the DTS login, opened with the
 * phone's own lock, and told by the phone when money moves. One screen after the other asks for each of these, once.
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
  useEffect(() => { void startWorker(); }, []);
  // Nobody is signed in: by hand, or because the password was changed elsewhere. Then nobody's news comes to this phone either.
  useEffect(() => { if (!loading && !user) void stopRinging(); }, [loading, user]);

  if (installing) return <Install onSkip={() => { passing.set(IN_BROWSER, "1"); setInBrowser(true); }} />;
  if (loading) return <Splash />;
  if (!user) return <SignIn />;
  if (!isMoneyRole(user.role)) return <NotForYou user={user} />;
  return <Inside key={user.uid} user={user} />;
}

/** The same picture `money.html` shows while the code is on its way: from one to the other nothing moves. */
const Splash = () => <div className="mn-splash" role="status" aria-label={`Opening ${MONEY_APP_NAME}`}><img src="/dts-money/icon-192.png" width={96} height={96} alt="" /></div>;

function NotForYou({ user }: { user: AppUser }) {
  const { ask, question } = useQuestion();
  return (
    <>
      <Gate title="Not for this login" text={<>{MONEY_APP_NAME} is for the four admins who keep the money book. <b>{user.email}</b> is not one of them.</>} test="not-for-you"
        foot={<BigButton onClick={() => void leave(user.uid, ask)}>Sign out</BigButton>} />
      <MoneyAlert question={question} />
    </>
  );
}

function Inside({ user }: { user: AppUser }) {
  const who = useMemo<Who>(() => ({ uid: user.uid, name: user.name ?? "", email: user.email ?? "" }), [user.uid, user.name, user.email]);
  const { lock, locked, open, shut, change, again } = useAppLock(user.uid);
  const { ask, question } = useQuestion();
  const [askedPush, setAskedPush] = useState(() => !!kept.get(ASKED_PUSH) || pushState() !== "off");
  const signOut = useCallback(() => void leave(user.uid, ask), [user.uid, ask]);
  useUpdates(locked);
  useLinks();
  // Open, not only started: whoever finds the phone can start the app, and must not put it back on the list of those that ring.
  useEffect(() => { if (!locked) void refreshPhone(user.uid); }, [user.uid, locked]);
  // Locked while something was being asked here: the answer is no. What the page was asking waits under the lock.
  const asked = useRef(question);
  asked.current = question;
  useEffect(() => { if (locked) asked.current?.answer(false); }, [locked]);
  useEffect(() => { holdBack(locked); return () => holdBack(false); }, [locked]);

  if (!lock) return <LockSetup who={who} onPhone={again} onChoose={change} />;
  // Offered to whoever has opened the lock, not to somebody who found the phone.
  if (!askedPush && !locked) return <AskPush uid={user.uid} onDone={() => { kept.set(ASKED_PUSH, "1"); setAskedPush(true); }} />;
  return (
    <>
      <div className="mn-app">
        <main>
          <IncomeExpenses shell={{
            title: "Money", locked, takePicture: takeSharedPicture,
            tools: <><ThemeSwitch /><Bell uid={user.uid} locked={locked} /><Me user={user} lock={lock} onLock={change} onAgain={again} onShut={shut} onSignOut={signOut} /></>,
          }} />
        </main>
      </div>
      <Lock open={locked} lock={lock} who={who} onOpen={open} onAgain={again} onSignOut={signOut} />
      <MoneyAlert question={question} overLock />
      <Toaster />
    </>
  );
}

const ASKED_PUSH = "dts.money.askedPush";

/** Asked in our own words first: the phone's own question comes once, and a "no" there can only be taken back in its settings. */
function AskPush({ uid, onDone }: { uid: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Gate icon={<span className="mn-gate-sign" aria-hidden="true"><BellRing size={40} strokeWidth={1.8} /></span>} title="Know when money moves" test="ask-push"
      text="When somebody adds an expense, it comes to the top of your screen like a message. Every evening you get the day in one line, and a reminder before a usual bill is forgotten."
      foot={<><BigButton busy={busy} data-test="ask-push-yes" onClick={async () => { setBusy(true); await turnOnPush(uid).catch(() => undefined); onDone(); }}>Turn on notifications</BigButton>
        <button type="button" className="mn-link" onClick={onDone} data-test="ask-push-no">Not now</button></>} />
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
  useEffect(() => { document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#09090b" : "#f2f2f7"); }, [theme]);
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
/** A password half typed at the lock. (React keeps `defaultValue` level with what is typed, so the general check does not see it.) */
const isTyping = (): boolean => [...document.querySelectorAll<HTMLInputElement>("[data-lock] input[type=password]")].some((field) => !!field.value);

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
      if (passing.get(TAKEN) === ready || (document.visibilityState !== "hidden" && !locked) || isAsking() || isTyping() || !safeToAutoApply()) return;
      passing.set(TAKEN, ready);
      openNewVersion();
    };
    take();
    document.addEventListener("visibilitychange", take);
    return () => document.removeEventListener("visibilitychange", take);
  }, [ready, locked]);
}
