import { useRef, useState } from "react";
import { format } from "date-fns";
import { Check, ChevronRight, FileText, Pencil, RotateCw, Trash2 } from "lucide-react";
import MoneySheet from "@/components/money/MoneySheet";
import VoicePlayer from "@/components/money/VoicePlayer";
import { lineTile, lineTitle, lineWhat } from "@/components/money/lineWords";
import { AccountBadge, CategoryTile, Rupees, Swatch } from "@/components/money/parts";
import { inWords, shortDay } from "@/components/money/screen";
import type { AccountSkin } from "@/components/money/accountStyle";
import { onItsWay } from "@/services/nidhi/kept";
import { paymentModeLabel } from "@/utils/moneyBook";
import { loanOf } from "@/utils/moneyLent";
import { whoKey, whoOf } from "@/utils/moneyNames";
import { PAID_BY_LABEL } from "@/utils/salePayments";
import { bookStart, isInside, signOf, type LedgerLine, type MoneyAccount } from "@/utils/moneyAccounts";

/**
 * One movement in full: everything the row had to shorten, its picture, what was said for it, and where an automatic line comes from. An automatic line
 * is changed where it was made; only the account it went through can be put right here, because nothing else in the app knows it, and
 * whether a balance typed on that very day held it already.
 */

/** Where an automatic line comes from, and so where it is changed. */
const ORIGIN: Partial<Record<LedgerLine["source"], string>> = {
  sale: "This came in by itself from an approved sale. It changes when the sale changes.",
  salary: "Payroll paid this salary, so it was added by itself. It changes only in Payroll.",
  incentive: "Settlements paid this incentive, so it was added by itself. It changes only in Settlements.",
};

export default function EntrySheet({ line: l, accountId, accounts, skins, nameOfAccount, nameOfUser, canEdit, onEdit, onAgain, onDelete, onMove, onInside, onName, onPerson, onBack, onClose }: {
  line: LedgerLine;
  accountId?: string;
  /** Live (not archived) accounts, in display order. */
  accounts: MoneyAccount[];
  skins: Map<string, AccountSkin>;
  nameOfAccount: (id: string | null | undefined) => string;
  nameOfUser: (uid: string | undefined) => string;
  canEdit: boolean;
  onEdit: () => void;
  /** The same once more, for today. */
  onAgain: () => void;
  onDelete: () => void;
  /** Puts an automatic line into another account; false when it was not done. */
  onMove: (to: MoneyAccount) => Promise<boolean>;
  /** Says whether the balance typed for these accounts that day held the money already. */
  onInside: (inside: boolean, accounts: MoneyAccount[]) => void;
  /** Everything with the name this line carries. */
  onName: (key: string) => void;
  /** Everything that went to and from this person (`utils/moneyLent`). */
  onPerson: (key: string) => void;
  /** Back to where it was opened from (a name's sheet). */
  onBack?: () => void;
  onClose: () => void;
}) {
  const [choosing, setChoosing] = useState(false);
  const [moving, setMoving] = useState(false);
  // The details come in with the sheet; after that each step slides, forward from the right and back from the left.
  const stepped = useRef(false);
  const step = (on: boolean) => { stepped.current = true; setChoosing(on); };

  const loan = l.kind === "transfer" ? loanOf(l) : null, transfer = l.kind === "transfer", income = l.kind === "income";
  const sign = signOf(l, accountId);
  const day = new Date(`${l.date}T00:00:00`);
  const account = (id: string | null | undefined) => <>{id && <Swatch skin={skins.get(id)} />}{nameOfAccount(id)}</>;
  // Kept on this phone until there is internet, or going up this moment (`services/nidhi/kept`).
  const waiting = l.auto ? null : onItsWay(l.key);
  const proof = l.entry?.receiptUrl ?? l.transfer?.receiptUrl ?? l.proofUrl ?? waiting?.picture;
  const kept = l.entry?.voice ?? l.transfer?.voice, voice = kept ?? waiting?.voice;
  const movable = canEdit && l.auto && accounts.length > 1;
  const went = income ? "Went into" : "Paid from";
  /** Typed for this very day: which came first, the balance or this, only somebody who was there can tell. */
  const typed = canEdit ? accounts.filter((a) => a.openingDate === l.date && (a.id === l.accountId || a.id === l.toAccountId)) : [];
  const inside = typed.length > 0 && typed.every((a) => isInside(l, a));

  const facts: [string, React.ReactNode][] = loan ? [[loan.way === "gave" ? "Out of" : "Went into", account(loan.way === "gave" ? l.accountId : l.toAccountId)], ...(l.description ? [["Note", l.description] as [string, React.ReactNode]] : [])] : transfer
    ? [["From", account(l.accountId)], ["To", account(l.toAccountId)]]
    : [...(movable ? [] : [[went, account(l.accountId)] as [string, React.ReactNode]]), ["Category", l.category]];
  facts.push(["Date", Number.isNaN(day.getTime()) ? l.date || "No date" : format(day, "EEE, d MMM yyyy")]);
  if (l.entry?.paymentMode) facts.push(["Paid by", paymentModeLabel(l.entry.paymentMode)]);
  if (l.paidBy) facts.push(["Client paid by", PAID_BY_LABEL[l.paidBy]]);
  if (l.byUid) facts.push([l.source === "sale" ? "Sold by" : "Paid by", nameOfUser(l.byUid)]);
  if (l.addedBy) facts.push(["Added by", nameOfUser(l.addedBy)]);

  const who = whoOf(l);

  const choose = async (to: MoneyAccount) => {
    if (moving) return;
    if (to.id === l.accountId) { step(false); return; }
    setMoving(true);
    const done = await onMove(to);
    setMoving(false);
    if (done) step(false);
  };

  return (
    <MoneySheet title={choosing ? went : loan ? (loan.way === "gave" ? "Money given" : "Money got") : transfer ? "Transfer" : income ? "Income" : "Expense"} onClose={onClose} onBack={choosing ? () => step(false) : onBack} locked={moving}
      footer={canEdit && !l.auto && (
        <div className="mn-two">
          <button type="button" className="mn-btn is-big is-danger" onClick={onDelete} data-test="detail-delete"><Trash2 size={18} aria-hidden="true" /> Delete</button>
          <button type="button" className="mn-btn is-big is-solid" onClick={onEdit} data-test="detail-edit"><Pencil size={17} aria-hidden="true" /> Edit</button>
        </div>
      )}>
      {choosing ? (
        <div className="mn-step" data-from="right" key="choose">
          <p className="mn-tip is-lead">{income ? "Which account did this money really go into?" : "Which account really paid this?"}</p>
          <div className="mn-block mn-group" role="group" aria-label={went}>
            {accounts.map((a) => (
              <button type="button" key={a.id} className="mn-acct" onClick={() => void choose(a)} aria-pressed={a.id === l.accountId} disabled={moving} data-test={`move-to-${a.id}`}>
                <AccountBadge kind={a.kind} skin={skins.get(a.id)} />
                <div><b><span className="mn-cut">{a.name}</span></b><small>{(l.homeAccountId ?? l.accountId) === a.id ? "Its usual account" : `Since ${shortDay(bookStart(a))}`}</small></div>
                {a.id === l.accountId && <Check size={19} strokeWidth={2.6} color="var(--mn-tint)" aria-hidden="true" />}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="mn-step" data-from={stepped.current ? "left" : undefined} key="details">
          <div className="mn-detail">
            <CategoryTile category={lineTile(l)} size="hero" />
            <p className="mn-detail-amt" data-sign={sign}>{sign < 0 ? "\u2212" : sign > 0 ? "+" : ""}<Rupees value={l.amount} /></p>
            <p>{lineTitle(l, nameOfAccount)}{l.auto && ` · ${lineWhat(l, nameOfAccount)}`}</p>
          </div>
          <div className="mn-group">
            {movable && (
              <button type="button" className="mn-fact is-tap" onClick={() => step(true)} data-test="move-line" aria-label={`${went} ${nameOfAccount(l.accountId)}. Change it.`}>
                <span>{went}</span><span>{account(l.accountId)}<ChevronRight size={16} strokeWidth={2.4} aria-hidden="true" /></span>
              </button>
            )}
            <dl className="mn-facts">
              {facts.map(([name, value]) => <div className="mn-fact" key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
            </dl>
            {loan && (
              <button type="button" className="mn-fact is-tap" onClick={() => onPerson(loan.key)} data-test="detail-person" aria-label={`All between you and ${loan.name}`}>
                <span>All between you</span><span>{loan.name}<ChevronRight size={16} strokeWidth={2.4} aria-hidden="true" /></span>
              </button>
            )}
            {who && (
              <button type="button" className="mn-fact is-tap" onClick={() => onName(whoKey(l))} data-test="detail-name" aria-label={`Everything with ${who}`}>
                <span>{income ? "Received from" : "Paid to"}</span><span>{who}<ChevronRight size={16} strokeWidth={2.4} aria-hidden="true" /></span>
              </button>
            )}
          </div>
          {l.auto && (
            <p className="mn-tip">
              {ORIGIN[l.source]}
              {l.homeAccountId ? ` It is kept in ${nameOfAccount(l.accountId)}. By itself it would ${income ? "go to" : "come from"} ${nameOfAccount(l.homeAccountId)}.` : movable ? ` If the money ${income ? "went into" : "came from"} another account, tap ${nameOfAccount(l.accountId)}.` : ""}
            </p>
          )}
          {typed.length > 0 && (
            <div className="mn-block mn-group">
              <label className="mn-field is-tall">
                <span>In the typed balance<small>{inWords(typed.map((a) => a.name))} {typed.length > 1 ? "were" : "was"} typed on this day. On: this was {transfer ? "moved" : income ? "received" : "paid"} before that, so the balance does not move.</small></span>
                <input type="checkbox" role="switch" className="mn-switch" checked={inside} onChange={(e) => onInside(e.target.checked, typed)} data-test="inside" />
              </label>
            </div>
          )}
          {voice && <VoicePlayer key={voice.url} voice={voice} waiting={!kept} />}
          {canEdit && !l.auto && <button type="button" className="mn-again-link" onClick={onAgain} data-test="detail-again"><RotateCw size={16} strokeWidth={2.3} aria-hidden="true" />Add again for today</button>}
          {proof && <Proof key={proof} url={proof} name={l.source === "salary" ? "Payment receipt" : l.paidBy === "cash" ? "Photo of the cash" : "Payment screenshot"} />}
        </div>
      )}
    </MoneySheet>
  );
}

/** The picture itself; a PDF receipt, or a picture that will not load, is a row that opens it. */
function Proof({ url, name }: { url: string; name: string }) {
  const [asLink, setAsLink] = useState(/\.pdf(\?|$)/i.test(url));
  return (
    <div className="mn-block">
      <p className="mn-cap">{name}</p>
      {asLink ? (
        <a className="mn-acct mn-proof" href={url} target="_blank" rel="noreferrer"><FileText size={20} color="var(--mn-ink2)" aria-hidden="true" /><div><b>Open the file</b></div><ChevronRight size={16} strokeWidth={2.4} color="var(--mn-ink3)" aria-hidden="true" /></a>
      ) : (
        <a className="mn-proof" href={url} target="_blank" rel="noreferrer" aria-label={`Open the ${name.toLowerCase()}`}><img src={url} alt={name} loading="lazy" onError={() => setAsLink(true)} /></a>
      )}
    </div>
  );
}
