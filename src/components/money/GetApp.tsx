import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { Bell, Fingerprint, Smartphone, Zap } from "lucide-react";
import MoneySheet from "@/components/money/MoneySheet";
import { MONEY_APP_HOST, MONEY_APP_NAME, MONEY_APP_URL } from "@/utils/moneyApp";

/** From DTS-OS to the DTS Money app: on a phone a plain link, on a computer a sheet with a code to point the phone at. */
export const GetAppLink = () => (
  <a className="mn-link mn-getapp" href={MONEY_APP_URL} target="_blank" rel="noopener" data-test="get-app-link"><Smartphone size={16} strokeWidth={2.2} aria-hidden="true" />Get the phone app</a>
);

export const GetAppButton = ({ onClick }: { onClick: () => void }) => (
  <button type="button" className="mn-round" onClick={onClick} aria-label="Get the phone app" title="Get the phone app" data-test="get-app"><Smartphone size={18} strokeWidth={2.1} aria-hidden="true" /></button>
);

export function GetAppSheet({ onClose }: { onClose: () => void }) {
  const [code, setCode] = useState("");
  const link = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    let here = true;
    // Always dark on white, with its own margin: a phone's camera reads that in either look.
    QRCode.toDataURL(MONEY_APP_URL, { margin: 2, width: 440, errorCorrectionLevel: "M" }).then((url) => { if (here) setCode(url); }, () => undefined);
    return () => { here = false; };
  }, []);
  return (
    <MoneySheet title={MONEY_APP_NAME} onClose={onClose} focusRef={link}>
      <div className="mn-verdict">
        <h3>This page, as an app on your phone</h3>
        <p>Point the phone's camera at the code and open the link. The page there shows how to install it.</p>
        <span className="mn-qr">{code && <img src={code} width={220} height={220} alt={`Code that opens ${MONEY_APP_HOST}`} />}</span>
        <p>or type <a ref={link} className="mn-link" href={MONEY_APP_URL} target="_blank" rel="noopener">{MONEY_APP_HOST}</a></p>
      </div>
      <div className="mn-group">
        {([[Bell, "Tells you when money is added", "On the phone's own screen, also when the app is closed"], [Fingerprint, "Opens with your face or finger", "Or the phone's own lock"], [Zap, "Your DTS login, nothing new", "The same book as here, always up to date"]] as const).map(([Icon, title, text]) => (
          <div className="mn-acct" key={title}><span className="mn-way"><Icon size={16} strokeWidth={2.2} aria-hidden="true" /></span><div><b>{title}</b><small>{text}</small></div></div>
        ))}
      </div>
    </MoneySheet>
  );
}
