import { useLayoutEffect } from "react";
import { CircleAlert, LoaderCircle } from "lucide-react";
import { standAt, type TourStep } from "@/money/tour";

/** The app's own sign: a white ₹ on DTS orange, drawn like the icon on the home screen. */
export const AppIcon = ({ size = 84 }: { size?: number }) => <img className="mn-app-icon" src="/dts-money/icon-192.png" width={size} height={size} alt="" />;

/**
 * One screen that asks one thing (install, sign in, the lock, the alerts): what it is about on top, the answer under the thumb. Small print stands above the
 * button, to be read before it is tapped, and under it is one row (`row`) at most: so the button is at the same place on every screen.
 */
export default function Gate({ icon, title, text, children, foot, row, test, guide, pad }: {
  icon?: React.ReactNode; title: string; text?: React.ReactNode; children?: React.ReactNode; foot?: React.ReactNode; /** The other way: "Not now". */ row?: React.ReactNode; test?: string;
  /** The first time on this phone Nidhi stands where the sign is (`tour.ts`). */
  guide?: TourStep;
  /** Digits are typed here: no sign on top, the keys take its room. */
  pad?: boolean;
}) {
  useLayoutEffect(() => (guide ? standAt(guide) : undefined), [guide]);
  return (
    <div className="mn mn-gate" data-test={test} data-guide={guide} data-pad={pad || undefined}>
      <div className="mn-gate-in">
        <div className="mn-gate-top">
          {!guide && !pad && (icon ?? <AppIcon />)}
          <h1>{title}</h1>
          {text && <p className="mn-gate-text">{text}</p>}
          {children}
        </div>
        {(foot || row) && <div className="mn-gate-foot">{foot}{(row || guide) && <div className="mn-gate-row">{row}</div>}</div>}
      </div>
    </div>
  );
}

/** What Nidhi says on a guided screen, to be read: word after word. */
export const Words = ({ children }: { children: string }) => (
  <span className="mn-words">{children.split(" ").map((word, i) => <span key={i} style={{ "--i": i } as React.CSSProperties}>{word} </span>)}</span>
);

export const Problem = ({ children }: { children: React.ReactNode }) => (
  <p className="mn-error" role="alert" data-test="gate-error"><CircleAlert size={17} strokeWidth={2.3} aria-hidden="true" /><span>{children}</span></p>
);

export const BigButton = ({ busy, children, ...rest }: { busy?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button type="button" {...rest} className="mn-btn is-big is-solid" disabled={busy || rest.disabled}>{busy && <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />}{children}</button>
);
