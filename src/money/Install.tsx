import { useEffect, useState } from "react";
import { Check, Copy, EllipsisVertical, Share, SquarePlus } from "lucide-react";
import { MONEY_APP_HOST, MONEY_APP_NAME, MONEY_APP_URL } from "@/utils/moneyApp";
import Gate, { BigButton } from "@/money/Gate";
import { isApple, isInsideApp } from "@/money/device";

/**
 * Onto the home screen first (owner, 2026-12-22: "so that we can install it on our phones like an app"): on an iPhone the alerts and the face
 * lock of an app only exist there. Android asks with its own window; on an iPhone only the person's own fingers can do it, so the steps are
 * shown. `money.html` catches Android's offer: it can come before this code does.
 */
interface Offer extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> }
declare global { interface Window { __moneyInstall?: Offer | null } }

export function useInstall() {
  const [offer, setOffer] = useState<Offer | null>(() => window.__moneyInstall ?? null);
  const [done, setDone] = useState(false);
  useEffect(() => {
    const came = () => setOffer(window.__moneyInstall ?? null);
    const installed = () => { window.__moneyInstall = null; setOffer(null); setDone(true); };
    window.addEventListener("money-install", came);
    window.addEventListener("appinstalled", installed);
    came();
    return () => { window.removeEventListener("money-install", came); window.removeEventListener("appinstalled", installed); };
  }, []);
  const install = async () => {
    if (!offer) return;
    await offer.prompt();
    const { outcome } = await offer.userChoice;
    window.__moneyInstall = null; // an offer can be used once; the browser makes a new one when it wants to
    setOffer(null);
    if (outcome === "accepted") setDone(true);
  };
  return { canInstall: !!offer, done, install };
}

const Steps = ({ steps }: { steps: React.ReactNode[] }) => (
  <ol className="mn-group mn-steps">{steps.map((step, i) => <li key={i}><i aria-hidden="true">{i + 1}</i><span>{step}</span></li>)}</ol>
);

export default function Install({ onSkip }: { onSkip: () => void }) {
  const { canInstall, done, install } = useInstall();
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const skip = <button type="button" className="mn-link" onClick={onSkip} data-test="in-browser">Use it in the browser instead</button>;

  if (isInsideApp) {
    const copy = () => navigator.clipboard?.writeText(MONEY_APP_URL).then(() => setCopied(true), () => undefined);
    return (
      <Gate title={`Open it in ${isApple ? "Safari" : "Chrome"}`} text={<>This page was opened inside another app, and nothing can be installed from here. Open <b>{MONEY_APP_HOST}</b> in {isApple ? "Safari" : "Chrome"}.</>} test="install-elsewhere"
        foot={<BigButton onClick={copy}>{copied ? <Check size={18} aria-hidden="true" /> : <Copy size={17} aria-hidden="true" />}{copied ? "Copied" : "Copy the address"}</BigButton>} />
    );
  }
  if (done) {
    return <Gate title="It is on your phone" text={<>Close this page and open <b>{MONEY_APP_NAME}</b> from the home screen. It can take a moment to appear there.</>} test="install-done" foot={skip} />;
  }
  if (isApple) {
    return (
      <Gate title={MONEY_APP_NAME} text="Put it on your home screen first. From there it opens like any app, with your face, and it can tell you when money moves." test="install-apple" foot={skip}>
        <Steps steps={[
          <>Tap <Share size={18} strokeWidth={2.1} aria-label="the Share sign" /> <b>Share</b>. On a newer iPhone it is behind the three dots.</>,
          <>Scroll down and tap <SquarePlus size={18} strokeWidth={2.1} aria-hidden="true" /> <b>Add to Home Screen</b>, then <b>Add</b>.</>,
          <>Open <b>{MONEY_APP_NAME}</b> from the home screen and sign in there.</>,
        ]} />
      </Gate>
    );
  }
  return (
    <Gate title={MONEY_APP_NAME} text="Income and expenses, on your phone. It opens with your face or finger, and tells you when money moves." test="install-android"
      foot={<>{canInstall && <BigButton busy={busy} data-test="install" onClick={async () => { setBusy(true); try { await install(); } catch { /* the steps below stay */ } finally { setBusy(false); } }}>Install</BigButton>}{skip}</>}>
      {!canInstall && (
        <Steps steps={[
          <>Tap <EllipsisVertical size={18} strokeWidth={2.3} aria-label="the three dots" /> at the top right of the browser.</>,
          <>Tap <b>Add to Home screen</b>, then <b>Install</b>.</>,
          <>Open <b>{MONEY_APP_NAME}</b> from the home screen. Installed already? It is there.</>,
        ]} />
      )}
    </Gate>
  );
}
