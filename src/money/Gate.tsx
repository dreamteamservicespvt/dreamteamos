import { CircleAlert, LoaderCircle } from "lucide-react";

/** The app's own sign: a white ₹ on DTS orange, drawn like the icon on the home screen. */
export const AppIcon = ({ size = 84 }: { size?: number }) => <img className="mn-app-icon" src="/dts-money/icon-192.png" width={size} height={size} alt="" />;

/** One screen that asks one thing (install, sign in, the lock, the alerts): what it is about on top, the answer under the thumb. */
export default function Gate({ icon, title, text, children, foot, test }: {
  icon?: React.ReactNode; title: string; text?: React.ReactNode; children?: React.ReactNode; foot?: React.ReactNode; test?: string;
}) {
  return (
    <div className="mn mn-gate" data-test={test}>
      <div className="mn-gate-in">
        <div className="mn-gate-top">
          {icon ?? <AppIcon />}
          <h1>{title}</h1>
          {text && <p className="mn-gate-text">{text}</p>}
          {children}
        </div>
        {foot && <div className="mn-gate-foot">{foot}</div>}
      </div>
    </div>
  );
}

export const Problem = ({ children }: { children: React.ReactNode }) => (
  <p className="mn-error" role="alert" data-test="gate-error"><CircleAlert size={17} strokeWidth={2.3} aria-hidden="true" /><span>{children}</span></p>
);

export const BigButton = ({ busy, children, ...rest }: { busy?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button type="button" {...rest} className="mn-btn is-big is-solid" disabled={busy || rest.disabled}>{busy && <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />}{children}</button>
);
