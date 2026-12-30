/**
 * `/id/:employeeId`: what a scanned ID card opens. The person's card in 3D, exactly as it is printed,
 * and one line above it that the plastic cannot say: whether it is valid today.
 *
 * The QR on the back of the card says `/ID/<EMPLOYEE_ID>-<CODE>` in capitals; both spellings land here. The ID
 * alone gets the same answer as a card that never was: a hint would help somebody who is guessing.
 *
 * No login: the people who check a card are outside the company. It reads one document,
 * `public_id_cards/{EMPLOYEE_ID}-{CODE}`, which holds only what is printed (`utils/publicIdCard`).
 */
import { useCallback, useEffect, useState } from "react";
import { Navigate, useParams } from "react-router-dom";
import { BadgeCheck, Globe, Phone, RefreshCw, ShieldAlert, ShieldX, WifiOff } from "lucide-react";
import IdCard3D from "@/components/idcard/IdCard3D";
import { usePublicPage } from "@/hooks/usePublicPage";
import { readPublicIdCard } from "@/services/publicIdCard";
import { COMPANY } from "@/utils/company";
import { prettyDate } from "@/utils/idCard";
import { RETURN_PHONE, RETURN_SITE } from "@/utils/idCardArt";
import { cardDocId, cardPath, indiaToday, isCardValid, parseCardId, type PublicIdCard } from "@/utils/publicIdCard";
import "./idCardPage.css";

type Result = { state: "loading" | "unknown" | "failed" } | { state: "found"; card: PublicIdCard };

export default function IdCardPage() {
  const { employeeId = "" } = useParams();
  const address = parseCardId(employeeId);
  const id = address ? cardDocId(address) : "";
  const [result, setResult] = useState<Result>({ state: "loading" });
  usePublicPage(result.state === "found" ? `${result.card.name} · ${COMPANY.name}` : `ID card · ${COMPANY.name}`);

  const load = useCallback(() => {
    if (!id) { setResult({ state: "unknown" }); return () => {}; }
    let alive = true;
    setResult({ state: "loading" });
    readPublicIdCard(id)
      .then((card) => { if (alive) setResult(card ? { state: "found", card } : { state: "unknown" }); })
      .catch(() => { if (alive) setResult({ state: "failed" }); });
    return () => { alive = false; };
  }, [id]);
  useEffect(load, [load]);

  if (address && id !== employeeId) return <Navigate to={cardPath(address)} replace />;

  const card = result.state === "found" ? result.card : null;
  const valid = !!card && isCardValid(card, indiaToday());
  const lastDay = card && prettyDate(card.lastWorkingDay);

  return (
    <main className="idp" data-test="id-card-page" data-state={card ? (valid ? "valid" : "ended") : result.state}>
      <div className="idp-sky" aria-hidden><span className="idp-glow a" /><span className="idp-glow b" /><span className="idp-big" /></div>
      <header className="idp-head"><span className="idp-logo" role="img" aria-label={`${COMPANY.name}. Just dream big, we build it.`} /></header>

      {result.state === "unknown" || result.state === "failed" ? (
        <div className="idp-main">
          <div className="idp-note" role="status">
            {result.state === "unknown" ? (
              <>
                <ShieldX size={44} className="mx-auto" aria-hidden />
                <h1>No ID card found</h1>
                <p>
                  {COMPANY.name} has no card at this address. Scan the QR on the back of the card once more.
                  If this page comes again, do not accept the card.
                </p>
              </>
            ) : (
              <>
                <WifiOff size={44} className="mx-auto" aria-hidden />
                <h1>The card did not open</h1>
                <p>Check your internet connection and try again.</p>
                <button onClick={load} className="idp-again"><RefreshCw size={17} /> Try again</button>
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="idp-main">
          <IdCard3D card={card} ended={!!card && !valid} />
          {card ? (
            <div className="idp-who">
              <h1>{card.name}</h1>
              <p className="idp-role">{card.role}</p>
              <p className="idp-status" role="status" data-valid={valid} data-test="id-card-status">
                <b>{valid ? <BadgeCheck size={19} aria-hidden /> : <ShieldAlert size={19} aria-hidden />}{valid ? "Valid ID card" : "This ID card is no longer valid"}</b>
                <span>
                  {valid
                    ? `Works at ${COMPANY.name}`
                    : `${card.name} does not work at ${COMPANY.name} any more${lastDay ? `. Last working day: ${lastDay}` : ""}.`}
                </span>
              </p>
              <div className="idp-call">
                <a href={`tel:+91${RETURN_PHONE.replace(/\D/g, "")}`}><Phone size={17} aria-hidden /> {RETURN_PHONE}</a>
                <a href={`https://www.${RETURN_SITE}`} target="_blank" rel="noreferrer"><Globe size={17} aria-hidden /> {RETURN_SITE}</a>
              </div>
            </div>
          ) : (
            <div className="idp-who" role="status"><p className="idp-role">Opening the ID card…</p></div>
          )}
        </div>
      )}
    </main>
  );
}
