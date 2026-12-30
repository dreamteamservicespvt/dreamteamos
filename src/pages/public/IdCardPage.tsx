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
import { BadgeCheck, Loader2, RefreshCw, ShieldAlert, ShieldX, WifiOff } from "lucide-react";
import IdCard3D from "@/components/idcard/IdCard3D";
import { usePublicPage } from "@/hooks/usePublicPage";
import { readPublicIdCard } from "@/services/publicIdCard";
import { COMPANY } from "@/utils/company";
import { prettyDate } from "@/utils/idCard";
import { cardDocId, cardPath, indiaToday, isCardValid, parseCardId, type PublicIdCard } from "@/utils/publicIdCard";

type Result = { state: "loading" | "unknown" | "failed" } | { state: "found"; card: PublicIdCard };

export default function IdCardPage() {
  const { employeeId = "" } = useParams();
  const address = parseCardId(employeeId);
  const id = address ? cardDocId(address) : "";
  const [result, setResult] = useState<Result>({ state: "loading" });
  const [isBack, setIsBack] = useState(false);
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
    <main
      className="flex min-h-[100dvh] flex-col items-center justify-between gap-5 overflow-hidden bg-background px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))]"
      data-test="id-card-page"
      data-state={card ? (valid ? "valid" : "ended") : result.state}
    >
      {card ? (
        <>
          <div role="status" className="text-center" data-test="id-card-status">
            <p className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-semibold text-white ${valid ? "bg-emerald-700" : "bg-red-700"}`}>
              {valid ? <BadgeCheck className="h-4 w-4" /> : <ShieldAlert className="h-4 w-4" />}
              {valid ? "Valid ID card" : "This ID card is no longer valid"}
            </p>
            <p className="mt-1.5 text-xs text-muted-foreground">
              {valid
                ? `Works at ${COMPANY.name}`
                : `${card.name} does not work at ${COMPANY.name} any more${lastDay ? `. Last working day: ${lastDay}` : ""}.`}
            </p>
          </div>
          <IdCard3D card={card} ended={!valid} onTurn={setIsBack} />
          <p className="pb-2 text-sm text-muted-foreground" aria-hidden>Tap the card to see the {isBack ? "front" : "back"}</p>
        </>
      ) : (
        <div className="m-auto w-full max-w-sm text-center" role="status">
          {result.state === "loading" && (
            <>
              <Loader2 className="mx-auto h-7 w-7 animate-spin text-muted-foreground" />
              <p className="mt-3 text-sm text-muted-foreground">Opening the ID card…</p>
            </>
          )}
          {result.state === "unknown" && (
            <>
              <ShieldX className="mx-auto h-11 w-11 text-destructive" />
              <h1 className="mt-4 text-xl font-bold text-foreground">No ID card found</h1>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {COMPANY.name} has no card at this address. Scan the QR on the back of the card once more.
                If this page comes again, do not accept the card.
              </p>
            </>
          )}
          {result.state === "failed" && (
            <>
              <WifiOff className="mx-auto h-11 w-11 text-muted-foreground" />
              <h1 className="mt-4 text-xl font-bold text-foreground">The card did not open</h1>
              <p className="mt-2 text-sm text-muted-foreground">Check your internet connection and try again.</p>
              <button onClick={load} className="mt-5 inline-flex h-11 items-center gap-2 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary/90">
                <RefreshCw className="h-4 w-4" /> Try again
              </button>
            </>
          )}
        </div>
      )}
    </main>
  );
}
