import { useMemo, useState } from "react";
import { CircleAlert, LoaderCircle } from "lucide-react";
import MoneySheet from "@/components/money/MoneySheet";
import type { SheetMode, SheetStart } from "@/components/money/AddMoneySheet";
import { CategoryTile } from "@/components/money/parts";
import { emsOf, fitVars, shortDay } from "@/components/money/screen";
import { accountIcon, skinVars, type AccountSkin } from "@/components/money/accountStyle";
import { shortCategory } from "@/components/money/categoryStyle";
import { lineTitle, type NameOf } from "@/components/money/lineWords";
import { accountOfTail, keepTail } from "@/components/money/tails";
import "@/components/money/message.css";
import { alreadyIn, NOT_READ, readBankMessage, type BankMessage } from "@/utils/bankMessage";
import { bankGuess } from "@/utils/bankStatement";
import { formatMoney } from "@/utils/formatters";
import type { LedgerLine, MoneyAccount } from "@/utils/moneyAccounts";
import { whyNotSaved, type MoneyKind } from "@/utils/moneyBook";
import type { Draft } from "@/utils/nidhiDrafts";

/**
 * A bank's message becomes an entry with one tap (2026-12-25): shared into the app, marked in another app, pasted here or pasted where one talks to Nidhi.
 * The phone reads it itself (`utils/bankMessage`), and it goes to nobody. Nothing is saved until somebody says what it was for.
 */
interface Props {
  /** "" = nothing was copied or shared that could be read. */
  text: string;
  today: string;
  /** The book is on its way: what is in it already cannot be told yet. */
  loading: boolean;
  accounts: MoneyAccount[]; skins: Map<string, AccountSkin>; ledger: LedgerLine[];
  categories: (kind: MoneyKind) => string[];
  categoryOf: (kind: MoneyKind, party: string | null | undefined) => string | undefined;
  usualAccount: (mode: SheetMode) => string;
  nameOfAccount: NameOf;
  onText: (text: string) => void;
  onSave: (draft: Draft) => Promise<void>;
  /** The whole form, filled in with what was read. */
  onForm: (mode: SheetMode, start: SheetStart) => void;
  onOpen: (line: LedgerLine) => void;
  onClose: () => void;
}

const FIRST_TILES = 8;

export default function MessageSheet(p: Props) {
  const read = useMemo(() => (p.text.trim() ? readBankMessage(p.text, p.today) : null), [p.text, p.today]);
  if (!read) return <Paste {...p} why="" code={false} />;
  if ("not" in read) return <Paste key={read.not} {...p} why={NOT_READ[read.not]} code={read.not === "otp"} />;
  return <Read {...p} m={read} />;
}

function Paste({ text, why, code, onText, onClose }: Props & { why: string; /** It holds a one-time code: that is not put on the screen once more. */ code: boolean }) {
  const [typed, setTyped] = useState(code ? "" : text);
  return (
    <MoneySheet title="Bank message" onClose={onClose} onSubmit={(e) => { e.preventDefault(); if (typed.trim()) onText(typed); }}
      footer={<button type="submit" className="mn-btn is-big is-solid" disabled={!typed.trim()} data-test="message-read"><span>Read it</span></button>}>
      <textarea className="mm-paste" value={typed} maxLength={2000} onChange={(e) => setTyped(e.target.value)} placeholder="Paste the message from your bank or UPI app" aria-label="Message from the bank" data-test="message-text"
        onPaste={(e) => { const whole = e.clipboardData.getData("text"); if (!typed.trim() && whole.trim()) { e.preventDefault(); setTyped(whole); onText(whole); } }} />
      {why && <p className="mn-tip" data-warn role="alert" data-test="message-why">{why}</p>}
      <p className="mn-tip">It is read on this phone and sent to nobody.</p>
    </MoneySheet>
  );
}

function Read({ m, text, today, loading, accounts, skins, ledger, categories, categoryOf, usualAccount, nameOfAccount, onSave, onForm, onOpen, onClose }: Props & { m: BankMessage }) {
  const kind: MoneyKind = m.out ? "expense" : "income";
  const cashBox = accounts.find((a) => a.kind === "cash"), banks = accounts.filter((a) => a.kind !== "cash");
  /** A bank never writes about the cash box. */
  const usual = usualAccount(kind), first = accountOfTail(m.tail, banks) || (banks.find((a) => a.id === usual) ?? banks.find((a) => a.salesLand) ?? banks[0])?.id || "";
  const [chosen, setChosen] = useState("");
  /** Nobody has said yet which account ends in these digits: that stands above the tiles, where one tap saves, and not under them. */
  const [asked] = useState(() => !!m.tail && banks.length > 1 && !accountOfTail(m.tail, banks));
  const accountId = chosen || first, account = banks.find((a) => a.id === accountId);
  const moved = m.cash && !!cashBox && !!account;
  const [fromId, toId] = m.out ? [accountId, cashBox?.id ?? ""] : [cashBox?.id ?? "", accountId];

  const [anyway, setAnyway] = useState(false);
  /** Also one of another bank account: which one the message is about may not be known yet. What was paid out of the cash box is never what a bank writes about. */
  const twin = loading || anyway ? undefined : alreadyIn(m, ledger, accountId) ?? alreadyIn(m, ledger.filter((l) => l.kind === "transfer" || !cashBox || l.accountId !== cashBox.id), "");

  const known = categoryOf(kind, m.party), like = known ?? bankGuess(`${m.party} ${text}`, m.out).category;
  const list = useMemo(() => { const all = categories(kind); return like ? [like, ...all.filter((c) => c !== like)] : all; }, [categories, kind, like]);
  const [all, setAll] = useState(false);
  const tiles = all ? list : list.slice(0, FIRST_TILES);

  const [saving, setSaving] = useState("");
  const [error, setError] = useState("");
  const start = (category?: string): SheetStart => ({
    amount: m.amount, date: m.date, accountId: (moved ? fromId : accountId) || undefined, ...(moved ? { toId } : { party: m.party || undefined, category, paymentMode: undefined }),
  });
  /** The balance was typed on that day or later: only somebody who was there knows whether it held this already, and the form asks. */
  const early = [account, ...(moved ? [cashBox] : [])].some((a) => a && m.date <= a.openingDate);
  const save = async (category: string) => {
    if (saving) return;
    if (early) { keepTail(m.tail, accountId); onForm(moved ? "transfer" : kind, start(moved ? undefined : category)); return; }
    setSaving(category); setError("");
    try {
      await onSave(moved
        ? { kind: "transfer", amount: m.amount, date: m.date, category: "Transfer", description: "", accountId: fromId, toId, guessed: {} }
        : { kind, amount: m.amount, date: m.date, category, description: m.party || category, ...(m.party ? { party: m.party } : {}), accountId, guessed: {} });
      keepTail(m.tail, accountId);
    } catch (e) { setError(whyNotSaved(e)); setSaving(""); }
  };

  const figure = formatMoney(m.amount), day = m.date === today ? "Today" : shortDay(m.date);
  const change = <button type="button" className="mn-btn is-big" onClick={() => onForm(moved ? "transfer" : kind, start())} disabled={!!saving} data-test="message-form"><span>{moved ? "Change" : "Change something"}</span></button>;
  const ask = asked ? `Which account ends in ${m.tail}?` : m.out ? "Paid from" : "Received in";
  const which = banks.length > 1 && (
    <div className="mn-block">
      <p className="mn-cap">{ask}</p>
      <div className="mn-picks" role="group" aria-label={ask}>
        {banks.map((a) => {
          const Icon = accountIcon(a.kind);
          return <button type="button" key={a.id} className="mn-pick" onClick={() => setChosen(a.id)} aria-pressed={a.id === accountId} disabled={!!saving} data-test="message-account">
            <span className="mn-swatch is-big" style={skinVars(skins.get(a.id))} aria-hidden="true"><Icon size={17} /></span><span><b>{a.name}</b></span></button>;
        })}
      </div>
      {asked && <p className="mn-tip">Asked once: this phone remembers it.</p>}
    </div>
  );
  return (
    <MoneySheet title={moved ? "Cash moved" : m.out ? "Money paid" : "Money received"} onClose={onClose} locked={!!saving}
      footer={
        <>
          {error && <p className="mn-error" role="alert" data-test="message-error"><CircleAlert size={17} strokeWidth={2.3} aria-hidden="true" /><span>{error}</span></p>}
          {twin ? (
            <div className="mm-two">
              <button type="button" className="mn-btn is-big" onClick={() => setAnyway(true)} data-test="message-anyway"><span>Add it anyway</span></button>
              <button type="button" className="mn-btn is-big is-solid" onClick={() => onOpen(twin)} data-test="message-open"><span>Open it</span></button>
            </div>
          ) : moved ? (
            <div className="mm-two">{change}
              <button type="button" className="mn-btn is-big is-solid" onClick={() => void save("Transfer")} disabled={!!saving || loading} data-test="message-move">{saving && <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />}<span>{saving ? "Saving…" : "Save"}</span></button>
            </div>
          ) : change}
        </>
      }>
      <div className="mm-top" data-test="message-read-as">
        <b className="mn-num" style={fitVars(emsOf(figure))} data-in={(!m.out && !moved) || undefined}>{figure}</b>
        <p>{moved ? `${nameOfAccount(fromId)} → ${nameOfAccount(toId)}` : m.party ? `${m.out ? "to" : "from"} ${m.party}` : m.out ? "paid" : "received"}</p>
        <small>{day}{m.tail && ` · account ending ${m.tail}`}</small>
      </div>
      {m.unsure && <p className="mn-tip is-mid" data-warn data-test="message-unsure">There is more than one amount in this message. Check that this is the right one.</p>}

      {twin ? (
        <div className="mn-block" data-test="message-twin">
          <p className="mn-cap">In the book already</p>
          <div className="mn-group"><button type="button" className="mn-acct" onClick={() => onOpen(twin)}>
            <CategoryTile category={twin.category} size="small" />
            <div><b><span className="mn-cut">{lineTitle(twin, nameOfAccount)}</span></b><small>{twin.date === today ? "Today" : shortDay(twin.date)} · {nameOfAccount(twin.accountId)} · <span className="mn-num">{formatMoney(twin.amount)}</span></small></div>
          </button></div>
        </div>
      ) : (
        <>
          {asked && which}
          {!moved && (
            <div className="mn-block">
              <p className="mn-cap">{m.out ? "What was it for?" : "What is it?"}</p>
              <div className="mm-tiles" role="group" aria-label={m.out ? "What was it for?" : "What is it?"} aria-busy={loading || undefined}>
                {tiles.map((c) => (
                  <button type="button" key={c} onClick={() => void save(c)} disabled={!!saving || loading} data-on={saving === c || undefined} title={c === shortCategory(c) ? undefined : c} data-test="message-for">
                    {saving === c ? <LoaderCircle size={22} className="animate-spin" aria-hidden="true" /> : <CategoryTile category={c} size="small" />}
                    <span>{shortCategory(c).replace("/", "/\u200b")}{c === known && <small>Like last time</small>}</span>
                  </button>
                ))}
              </div>
              {!all && list.length > FIRST_TILES && <button type="button" className="mm-more" onClick={() => setAll(true)} data-test="message-more">More</button>}
              <p className="mn-tip">{early ? "One tap opens the form: the balance was typed on that day or later." : "One tap saves it."}{!m.out && " Paid for a sale? Leave it out: an approved sale comes by itself."}</p>
            </div>
          )}
          {!asked && which}
        </>
      )}
    </MoneySheet>
  );
}
