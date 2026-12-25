import { useMemo, useRef, useState } from "react";
import { addDays, format } from "date-fns";
import { Check, ChevronRight, CircleAlert, Copy, MessageCircle } from "lucide-react";
import MoneySheet from "@/components/money/MoneySheet";
import NumberPad, { usePad } from "@/components/money/NumberPad";
import { AccountPicks } from "@/components/money/AddMoneySheet";
import { AmountField, CategoryTile, DateField, Segmented, type SegmentOption } from "@/components/money/parts";
import { LOAN_TILE } from "@/components/money/categoryStyle";
import { buzz, emsOf, fitVars, shortDay } from "@/components/money/screen";
import type { AccountSkin } from "@/components/money/accountStyle";
import { copyText } from "@/money/details/copy";
import { formatMoney } from "@/utils/formatters";
import { nameKey, whyNotSaved } from "@/utils/moneyBook";
import { balanceAfter, bookStart, transferLine, validateTransfer, type MoneyAccount, type Movement, type Transfer } from "@/utils/moneyAccounts";
import {
  addUp, endName, lentReminder, lentTotals, loanEffect, loanOfTransfer, loanTransfer, LONGEST_NAME, OUTSIDE, standingWords, whyNoLoan, type LoanInput, type LoanWay, type Standing,
} from "@/utils/moneyLent";
import "@/components/money/tools/tools.css";

/**
 * ── Given and owed (2026-12-25) ──
 *
 * Who still has our money, and whom we owe. Every entry is a transfer to or from a person (`utils/moneyLent`), so income and expense never hear of it.
 * Three steps in one sheet: everybody, one person with all that went back and forth, and the form.
 */

export interface LentForm { way: LoanWay; name?: string; amount?: number; accountId?: string | null; note?: string; date?: string; was?: Transfer; /** One of Nidhi's drafts (`Draft.id`): saved, it is off her screen, and the sheet closes. */ draft?: number }
export type LentView = { at: "list" } | { at: "person"; key: string } | ({ at: "form" } & LentForm);

const WAYS: readonly SegmentOption<LoanWay>[] = [{ key: "gave", label: "I gave", test: "lent-gave" }, { key: "got", label: "I got", test: "lent-got" }];
const first = (name: string) => ([...name][0] ?? "").toUpperCase();
const sideOf = (net: number) => (net > 0 ? "owes you" : net < 0 ? "you owe" : "even");

export default function LentSheet({ start, standings, names, accounts, skins, balances, loading, today, canEdit, usualAccount, nameOfAccount, onSave, onDelete, onClose }: {
  /** Where it opens. */
  start: LentView;
  standings: Standing[];
  /** Names the book knows already, the likeliest first. */
  names: string[];
  /** All of them: an entry of an archived one can still be corrected, but nothing new is put there. */
  accounts: MoneyAccount[];
  skins: Map<string, AccountSkin>;
  balances: Map<string, number>;
  loading: boolean;
  today: string;
  canEdit: boolean;
  usualAccount: (way: LoanWay) => string;
  nameOfAccount: (id: string | null | undefined) => string;
  onSave: (input: LoanInput, was?: Transfer, draft?: number) => Promise<void>;
  /** False when it was not deleted after all. */
  onDelete: (t: Transfer) => Promise<boolean>;
  onClose: () => void;
}) {
  const [trail, setTrail] = useState<LentView[]>([start]);
  const [came, setCame] = useState<"right" | "left" | undefined>();
  const [locked, setLocked] = useState(false);
  const steps = useRef(0);
  const move = (to: LentView[], from: "right" | "left") => { steps.current++; setCame(from); setTrail(to); };
  const go = (to: LentView) => move([...trail, to], "right");
  const view = trail[trail.length - 1];
  // Everything with somebody was deleted: there is nobody to show any more.
  const person = view.at === "person" ? standings.find((s) => s.key === view.key) : undefined;
  const back = trail.length > 1 ? () => move(trail.slice(0, -1), "left") : undefined;
  const common = { onClose, onBack: back, from: came };

  if (view.at === "form") return (
    <Form key={steps.current} {...common} {...{ start: view, standings, names, accounts, skins, balances, loading, today, usualAccount, locked }}
      onSave={async (input, was) => {
        setLocked(true);
        try { await onSave(input, was, view.draft); } finally { setLocked(false); }
        if (view.draft !== undefined) return onClose();
        move([{ at: "list" }, { at: "person", key: nameKey(input.name) }], "left");
      }}
      onDelete={async (t) => { if (await onDelete(t)) { const key = loanOfTransfer(t)!.key; move([{ at: "list" }, ...(standings.some((s) => s.key === key && s.lines.length > 1) ? [{ at: "person" as const, key }] : [])], "left"); } }} />
  );
  if (person) return <Person key={steps.current} {...common} {...{ person, today, canEdit, nameOfAccount }} onForm={(f) => go({ at: "form", ...f })} />;
  return <Everybody key={steps.current} {...common} onBack={undefined} {...{ standings, today, canEdit }} onPerson={(key) => go({ at: "person", key })} onForm={(way) => go({ at: "form", way })} />;
}

interface Step { onClose: () => void; onBack?: () => void; from?: "right" | "left" }

function Everybody({ standings, today, canEdit, onPerson, onForm, onClose, onBack, from }: Step & {
  standings: Standing[]; today: string; canEdit: boolean; onPerson: (key: string) => void; onForm: (way: LoanWay) => void;
}) {
  const { owed, owe } = lentTotals(standings), open = standings.filter((s) => s.net !== 0), even = standings.filter((s) => s.net === 0), year = today.slice(0, 4);
  const figure = formatMoney(owed > 0 || owe === 0 ? owed : owe);
  const row = (s: Standing) => (
    <li key={s.key}>
      <button type="button" className="mt-row" onClick={() => onPerson(s.key)} data-test="lent-person">
        <span className="mt-face" aria-hidden="true">{first(s.name)}</span>
        <span className="mt-row-text"><b>{s.name}</b><small>{s.net === 0 ? `Even since ${shortDay(s.last, year)}` : `${sideOf(s.net)} · since ${shortDay(s.since, year)}`}</small></span>
        {s.net !== 0 && <span className={`mt-row-sum mn-num${s.net > 0 ? " mn-in" : ""}`}>{formatMoney(Math.abs(s.net))}</span>}
        <ChevronRight size={16} strokeWidth={2.4} aria-hidden="true" />
      </button>
    </li>
  );
  return (
    <MoneySheet title="Given and owed" onClose={onClose} onBack={onBack} footer={canEdit && <Ways onForm={onForm} />}>
      <div className="mn-step" data-from={from}>
        {standings.length === 0 ? (
          <div className="mt-none"><b>Who has your money?</b><p>Write down what you lend and what you borrow. It is not an expense and not an income: it comes back.</p></div>
        ) : <>
          <div className="mt-top" style={fitVars(emsOf(figure))}>
            <small>{open.length === 0 ? "Nothing is open" : owed > 0 ? "Comes back to you" : "You have to give back"}</small>
            <b className="mn-num" data-test="lent-total">{figure}</b>
            {owed > 0 && owe > 0 && <dl><div><dt>You have to give back</dt><dd className="mn-num" data-test="lent-owe">{formatMoney(owe)}</dd></div></dl>}
          </div>
          {open.length > 0 && <ul className="mt-rows mn-block">{open.map(row)}</ul>}
          {even.length > 0 && <><p className="mn-cap mn-block">Settled</p><ul className="mt-rows">{even.map(row)}</ul></>}
        </>}
      </div>
    </MoneySheet>
  );
}

const Ways = ({ onForm }: { onForm: (way: LoanWay) => void }) => (
  <div className="mt-two">
    <button type="button" className="mn-btn is-big" onClick={() => onForm("got")} data-test="lent-add-got"><span>I got money</span></button>
    <button type="button" className="mn-btn is-big is-solid" onClick={() => onForm("gave")} data-test="lent-add-gave"><span>I gave money</span></button>
  </div>
);

function Person({ person: s, today, canEdit, nameOfAccount, onForm, onClose, onBack, from }: Step & {
  person: Standing; today: string; canEdit: boolean; nameOfAccount: (id: string | null | undefined) => string; onForm: (f: LentForm) => void;
}) {
  const [copied, setCopied] = useState<"" | "yes" | "again">("");
  const year = today.slice(0, 4), figure = formatMoney(Math.abs(s.net)), text = lentReminder(s.name, figure, shortDay(s.since, year));
  const copy = async () => { if (await copyText(text, false)) { buzz(); setCopied("yes"); } else setCopied("again"); };
  return (
    <MoneySheet title={s.name} onClose={onClose} onBack={onBack} footer={canEdit && <Ways onForm={(way) => onForm({ way, name: s.name })} />}>
      <div className="mn-step" data-from={from}>
        <div className="mt-top" style={fitVars(emsOf(figure))} data-test="lent-standing">
          <small>{s.net > 0 ? `${s.name} owes you` : s.net < 0 ? `You owe ${s.name}` : "Nothing is open"}</small>
          <b className="mn-num">{figure}</b>
          <dl><div><dt>You gave</dt><dd className="mn-num">{formatMoney(s.gave)}</dd></div><div><dt>You got</dt><dd className="mn-num">{formatMoney(s.got)}</dd></div></dl>
        </div>
        {canEdit && s.net !== 0 && (
          <div className="mn-block mn-group">
            <button type="button" className="mn-acct is-add" onClick={() => onForm({ way: s.net > 0 ? "got" : "gave", name: s.name, amount: Math.abs(s.net) })} data-test="lent-settle">
              <Check size={20} strokeWidth={2.4} aria-hidden="true" /> {s.net > 0 ? "All of it came back" : "I gave all of it back"}
            </button>
          </div>
        )}
        {s.net > 0 && (
          <div className="mn-block">
            <p className="mn-cap">Remind {s.name}</p>
            <div className="mt-two">
              <button type="button" className="mn-btn is-big" onClick={() => void copy()} data-test="lent-copy">{copied === "yes" ? <Check size={18} strokeWidth={2.6} aria-hidden="true" /> : <Copy size={17} strokeWidth={2.2} aria-hidden="true" />}<span>{copied === "yes" ? "Copied" : copied ? "Tap again" : "Copy"}</span></button>
              <a className="mn-btn is-big" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer" data-test="lent-whatsapp"><MessageCircle size={18} strokeWidth={2.2} aria-hidden="true" /><span>WhatsApp</span></a>
            </div>
            <p className="mn-tip">“{text}”</p>
          </div>
        )}
        <p className="mn-cap mn-block">{s.lines.length === 1 ? "1 entry" : `${s.lines.length} entries`}</p>
        <ul className="mt-rows">
          {s.lines.map((l) => {
            const inside = <>
              <CategoryTile category={LOAN_TILE[l.way]} size="small" />
              <span className="mt-row-text"><b>{l.way === "gave" ? "You gave" : "You got"}</b><small>{[shortDay(l.t.date, year), l.accountId ? nameOfAccount(l.accountId) : endName(OUTSIDE), l.t.note].filter(Boolean).join(" · ")}</small></span>
              <span className={`mt-row-sum mn-num${l.way === "got" ? " mn-in" : ""}`}>{l.way === "got" ? "+" : "\u2212"}{formatMoney(l.t.amount)}</span>
            </>;
            return <li key={l.t.id} data-test="lent-line">{canEdit
              ? <button type="button" className="mt-row" onClick={() => onForm({ way: l.way, was: l.t })}>{inside}<ChevronRight size={16} strokeWidth={2.4} aria-hidden="true" /></button>
              : <div className="mt-row">{inside}</div>}</li>;
          })}
        </ul>
      </div>
    </MoneySheet>
  );
}

function Form({ start, standings, names, accounts, skins, balances, loading, today, usualAccount, locked, onSave, onDelete, onClose, onBack, from }: Step & {
  start: LentForm; standings: Standing[]; names: string[]; accounts: MoneyAccount[]; skins: Map<string, AccountSkin>; balances: Map<string, number>; loading: boolean; today: string;
  usualAccount: (way: LoanWay) => string; locked: boolean; onSave: (input: LoanInput, was?: Transfer) => Promise<void>; onDelete: (t: Transfer) => Promise<void>;
}) {
  const was = start.was, had = was && loanOfTransfer(was)!;
  const [way, setWay] = useState<LoanWay>(had?.way ?? start.way);
  const [name, setName] = useState(had?.name ?? start.name ?? "");
  const [amount, setAmount] = useState(String(was?.amount ?? start.amount ?? ""));
  const [date, setDate] = useState(was?.date ?? start.date ?? today);
  /** Null until one is tapped: then it is the usual one of that way. */
  const [chosen, setChosen] = useState<string | null>(had ? had.accountId ?? OUTSIDE : start.accountId === null ? OUTSIDE : start.accountId ?? null);
  const [note, setNote] = useState(was?.note ?? start.note ?? "");
  const [error, setError] = useState(""), [naming, setNaming] = useState(false);
  const busy = useRef(false), amountRef = useRef<HTMLInputElement>(null), nameRef = useRef<HTMLInputElement>(null);
  const pad = usePad(amount, (v) => { setAmount(v); setError(""); }, !was && !start.amount);
  const at = chosen ?? (usualAccount(way) || OUTSIDE), account = accounts.find((a) => a.id === at), sum = Number(amount) || 0;

  const key = nameKey(name), known = standings.find((s) => s.key === key), called = name.replace(/\s+/g, " ").trim();
  /** How it stands without the entry that is being corrected. */
  const before = addUp(known?.net ?? 0, had?.key === key && was ? -loanEffect(had.way, was.amount) : 0), after = addUp(before, loanEffect(way, sum));
  const all = !was && (way === "got" ? before > 0 : before < 0) && Math.abs(before) !== sum ? Math.abs(before) : 0;
  const like = useMemo(() => {
    const typed = name.toLowerCase().trim();
    return names.filter((n) => nameKey(n) !== key && (!typed || ` ${n.toLowerCase()}`.includes(` ${typed}`))).slice(0, 5);
  }, [names, name, key]);

  const input: LoanInput = { way, name, amount: sum, date, accountId: at === OUTSIDE ? null : at, note };
  const next: Movement = { key: was ? transferLine(was).key : "new", kind: "transfer", date, amount: sum, accountId: loanTransfer(input).fromId, toAccountId: loanTransfer(input).toId };
  const now = account ? balances.get(account.id) ?? 0 : 0, then = account && sum > 0 && (!account.archived || balances.has(account.id)) ? balanceAfter(account, now, next, was && transferLine(was)) : now;
  const early = !!account && date < bookStart(account);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy.current) return;
    if (!sum) { pad.setOpen(true); amountRef.current?.focus(); } else if (!key) nameRef.current?.focus();
    const problem = (sum ? whyNoLoan(input) : null) ?? validateTransfer(loanTransfer(input), today);
    if (problem) { setError(problem); return; }
    busy.current = true; setError("");
    try { await onSave(input, was); } catch (x) { setError(whyNotSaved(x)); } finally { busy.current = false; }
  };
  const yesterday = format(addDays(new Date(`${today}T00:00:00`), -1), "yyyy-MM-dd"), picked = date !== today && date !== yesterday;
  const change = <T,>(set: (v: T) => void) => (v: T) => { set(v); setError(""); };

  return (
    <MoneySheet title={was ? "Edit" : way === "gave" ? "Money given" : "Money got"} onClose={onClose} onBack={onBack} locked={locked} onSubmit={submit} focusRef={amountRef} onPull={pad.open ? () => pad.setOpen(false) : undefined}
      footer={<>
        <NumberPad pad={pad} />
        {error && <p className="mn-error" role="alert" data-test="lent-error"><CircleAlert size={17} strokeWidth={2.3} aria-hidden="true" /><span>{error}</span></p>}
        <button type="submit" className="mn-btn is-big is-solid" disabled={locked || (loading && accounts.length === 0)} data-test="lent-save"><span>
          {locked ? "Saving…" : was ? "Save changes" : sum > 0 ? `${way === "gave" ? "Gave" : "Got"} ${formatMoney(sum)}${called ? ` · ${called}` : ""}` : "Save"}
        </span></button>
      </>}>
      <div className="mn-step" data-from={from}>
        <Segmented label="Which way" value={way} onChange={(k: LoanWay) => change(setWay)(k)} options={WAYS} />
        <AmountField value={amount} label="Amount in rupees" inputRef={amountRef} test="lent-amount" pad={pad} onChange={change(setAmount)} />
        {pad.words && <p className="np-sum mn-num">{pad.words}</p>}
        {all > 0 && <div className="mn-chips mt-all"><button type="button" className="mn-chip" onClick={() => { setAmount(String(all)); setError(""); }} data-test="lent-all">All of it: {formatMoney(all)}</button></div>}

        <div className="mn-block">
          <p className="mn-cap">{way === "gave" ? "To whom" : "From whom"}</p>
          <div className="mn-group">
            <label className="mn-field"><span>Name</span>
              <input ref={nameRef} value={name} onChange={(e) => change(setName)(e.target.value)} onFocus={() => { setNaming(true); pad.setOpen(false); }} onBlur={() => setNaming(false)} maxLength={LONGEST_NAME} placeholder="Ravi" aria-label="The person's name" enterKeyHint="done" autoComplete="off" autoCapitalize="words" data-test="lent-name" />
            </label>
          </div>
          {(naming || !key) && like.length > 0 && (
            <div className="mn-chips mt-like" role="group" aria-label="Names you used before">
              {/* Held back from taking the keyboard, or the list is gone before the tap arrives. */}
              {like.map((n) => <button type="button" key={n} className="mn-chip" onMouseDown={(e) => e.preventDefault()} onClick={() => { change(setName)(n); setNaming(false); nameRef.current?.blur(); }} data-test="lent-like">{n}</button>)}
            </div>
          )}
        </div>

        <AccountPicks label={way === "gave" ? "Out of" : "Went into"} accounts={accounts.filter((a) => !a.archived || a.id === had?.accountId)} skins={skins} balances={balances} loading={loading} value={at} onChange={change(setChosen)} none={{ id: OUTSIDE, name: endName(OUTSIDE), note: "Just noted" }} />
        {(sum > 0 && key || early) && (
          <p className="mn-tip" role="status" data-test="lent-after">
            {sum > 0 && key && <>After this <b>{standingWords(called, after, formatMoney(Math.abs(after)))}</b>{then !== now && account ? <>, and {account.name} holds <b className="mn-num">{formatMoney(then)}</b></> : ""}. </>}
            {early && `The count for ${account!.name} starts on ${shortDay(bookStart(account!))}, so its balance stays as it is.`}
          </p>
        )}
        {account?.openingDate === date && !was && <p className="mn-tip">The balance of {account.name} was typed on this day. If it knew of this money already, choose “{endName(OUTSIDE)}”.</p>}

        <div className="mn-block mn-group">
          <label className="mn-field"><span>Note</span><input value={note} onChange={(e) => change(setNote)(e.target.value)} onFocus={() => pad.setOpen(false)} maxLength={200} placeholder="Optional" aria-label="Note" enterKeyHint="done" autoComplete="off" /></label>
        </div>
        <div className="mn-block">
          <p className="mn-cap">When</p>
          <Segmented label="When" value={date} onChange={change(setDate)} options={[{ key: today, label: "Today" }, { key: yesterday, label: "Yesterday" }]} extraOn={picked}>
            <DateField className="mn-seg-item" on={picked} value={date} max={today} label="Pick a date" onChange={change(setDate)}>{picked ? shortDay(date) : "Other day"}</DateField>
          </Segmented>
        </div>
        {was && <div className="mn-block mn-group"><button type="button" className="mn-acct is-add is-danger" disabled={locked} onClick={() => void onDelete(was)} data-test="lent-delete">Delete this entry</button></div>}
      </div>
    </MoneySheet>
  );
}
