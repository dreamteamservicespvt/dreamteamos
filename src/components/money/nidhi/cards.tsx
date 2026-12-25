import { Fragment, useState } from "react";
import { addDays, format } from "date-fns";
import { Bell, Check, ChevronDown, ChevronRight, Mic, Paperclip, TriangleAlert, Undo2, X } from "lucide-react";
import { CategoryTile, Rupees, Swatch } from "@/components/money/parts";
import { LOAN_TILE, shortCategory } from "@/components/money/categoryStyle";
import Charts from "@/components/money/nidhi/charts";
import { lineTile, lineTitle } from "@/components/money/lineWords";
import { shareText, shortDay } from "@/components/money/screen";
import type { AccountSkin } from "@/components/money/accountStyle";
import type { Item } from "@/services/nidhi/nidhi";
import { formatMoney } from "@/utils/formatters";
import { isCounted, type LedgerLine, type MoneyAccount } from "@/utils/moneyAccounts";
import type { MoneyKind } from "@/utils/moneyBook";
import { LOAN_NAME } from "@/utils/moneyLent";
import { loanOfDraft, missingIn, withChange, type Draft } from "@/utils/nidhiDrafts";
import type { AnswerCard as Answer, LinesCard } from "@/utils/nidhiLookup";

/** What Nidhi puts on the screen: the entries she understood, what the book answers, what was saved and what was not. */

type NameOf = (id: string | null | undefined) => string;
export interface CardBook {
  today: string; nameOf: NameOf; skins: Map<string, AccountSkin>;
  /** The day an account's balance was typed for. */
  typedOn: (id: string) => string | undefined;
  /** What a wrong word on the card can be changed to: the accounts in use, and the categories of a kind with the most used first. */
  accounts: MoneyAccount[]; categories: (kind: MoneyKind) => string[]; ledger: LedgerLine[];
  online: boolean;
}

const sign = (kind: Draft["kind"]) => (kind === "income" ? 1 : kind === "expense" ? -1 : 0);
const mark = (kind: Draft["kind"]) => (kind === "income" ? "+" : kind === "expense" ? "\u2212" : "");
const dayWord = (day: string, today: string) => (day === today ? "Today" : shortDay(day));
const totalOf = (list: { kind: Draft["kind"]; amount: number | null }[], kind: Draft["kind"]) => list.reduce((n, x) => n + (x.kind === kind ? Math.round((x.amount ?? 0) * 100) : 0), 0) / 100;
/** What went out and what came in, never one taken from the other: nobody said that figure. */
const Both = ({ out, came }: { out: number; came: number }) => (out + came > 0 ? <span className="nd-both mn-num">{out > 0 && <span>Out {formatMoney(out)}</span>}{came > 0 && <span data-sign={1}>In {formatMoney(came)}</span>}</span> : null);

/** "Given to Ravi": money that comes back is named by the person, never by what it was for. */
const titleOf = (d: Draft) => { const loan = loanOfDraft(d); return loan ? `${loan.way === "gave" ? "Given to" : "Got from"} ${loan.name}` : d.description || (d.kind === "transfer" ? "Transfer" : d.category); };
const tileOf = (d: Draft) => { const loan = loanOfDraft(d); return loan ? LOAN_TILE[loan.way] : d.kind === "transfer" ? "Transfer" : d.category; };
/** The account a loan goes through; "" while nobody said it. */
const throughOf = (d: Draft) => (loanOfDraft(d)?.way === "got" ? d.toId : d.accountId) ?? "";

type What = "category" | "account" | "day";
type Patch = Parameters<typeof withChange>[1];

/** Understood, not saved. One wrong word is changed right here; everything else in the form. What nobody said is marked: that is what is worth a look. */
export function DraftCard({ drafts, book, saving, busy, done, hint, voice, picture, onEdit, onRemove, onChange, onHeld, onSave, onDrop }: {
  drafts: Draft[]; book: CardBook;
  /** On its way into the book: nothing on it can be touched. */
  saving: boolean;
  /** She is still answering, and what she answers may change it. */
  busy: boolean;
  /** Saved this moment: the card is its own receipt, until it is a row in the talk. */
  done: boolean;
  /** Nobody has corrected anything yet on this device: it says how. */
  hint: boolean;
  /** Kept with the entry when it is saved. */
  voice: boolean; picture: boolean;
  /** A draft is known by its own number (`Draft.id`): the list can change under a finger. */
  onEdit: (id: number) => void; onRemove: (id: number) => void; onChange: (id: number, next: Draft) => void; onSave: () => void; onDrop: () => void;
  /** Paid before the balance of that day was typed: these must not be taken off it again. */
  onHeld: (ids: number[], held: boolean) => void;
}) {
  const one = drafts.length === 1, d = drafts[0], idOf = (x: Draft) => x.id ?? 0, off = saving || done;
  const [open, setOpen] = useState<{ id: number; what: What } | null>(null);
  const what = one && !off && open?.id === idOf(d) ? open.what : null;
  const choose = (next: What) => {
    const at = document.activeElement;
    if (at instanceof HTMLTextAreaElement) at.blur(); // the choice needs the room of the keyboard
    setOpen(what === next ? null : { id: idOf(d), what: next });
  };
  const typed = drafts.filter((x) => [x.accountId, x.toId].some((id) => id && book.typedOn(id) === x.date)), held = typed.length > 0 && typed.every((x) => x.held);
  const lacking = drafts.find((x) => missingIn(x)), ready = !lacking;
  const where = (x: Draft) => (loanOfDraft(x) ? (throughOf(x) ? book.nameOf(throughOf(x)) : "Which account?") : x.kind === "transfer" ? `${x.accountId ? book.nameOf(x.accountId) : "From?"} → ${x.toId ? book.nameOf(x.toId) : "To?"}` : x.accountId ? book.nameOf(x.accountId) : "Which account?");
  const lacks = (x: Draft) => !x.accountId || (x.kind === "transfer" && !x.toId);
  /** One that went out and one that came in: the same two figures stand right below. */
  const pair = drafts.length === 2 && drafts.some((x) => x.kind === "expense") && drafts.some((x) => x.kind === "income");
  const small = (x: Draft) => [
    ...(x.kind === "transfer" ? [] : [{ text: shortCategory(x.category), guess: x.guessed.category }]),
    { text: where(x), guess: lacks(x) || x.guessed.account },
    ...(x.date === book.today ? [] : [{ text: shortDay(x.date), guess: false }]),
  ];
  return (
    <section className="nd-card nd-drafts" data-done={done || undefined} aria-label={done ? "Saved" : one ? "Entry, not saved yet" : `${drafts.length} entries, not saved yet`} data-test="nidhi-drafts">
      <header>
        {done && !one && <i className="nd-check" aria-hidden="true"><Check size={17} strokeWidth={3} /></i>}
        <span className="nd-tag">{done ? "Saved" : "Not saved yet"}</span>
        {(voice || picture) && <span className="nd-with">{picture && <Paperclip size={13} strokeWidth={2.4} aria-label="With the photo" />}{voice && <Mic size={13} strokeWidth={2.4} aria-label="With your voice" />}</span>}
        {one ? !done && <button type="button" className="nd-edit" onClick={() => onEdit(idOf(d))} disabled={saving} data-test="nidhi-edit">Edit</button> : !pair && <Both out={totalOf(drafts, "expense")} came={totalOf(drafts, "income")} />}
      </header>
      {one && (
        <div className="nd-one">
          <button type="button" className="nd-one-main" onClick={() => onEdit(idOf(d))} disabled={off} aria-label={`${titleOf(d)}. Change it.`} data-test="nidhi-draft-0">
            {done ? <i className="nd-check is-big" aria-hidden="true"><Check size={23} strokeWidth={3.2} /></i> : <CategoryTile category={tileOf(d)} />}
            <span className="nd-one-text"><b>{titleOf(d)}</b>{loanOfDraft(d) && d.description && <small>{d.description}</small>}{d.party && d.party !== d.description && <small>{d.kind === "income" ? "from" : "to"} {d.party}</small>}</span>
            <span className="nd-one-amt mn-num" data-sign={sign(d.kind)}>{d.amount === null ? "₹ ?" : <>{mark(d.kind)}<Rupees value={d.amount} /></>}</span>
          </button>
        </div>
      )}
      <div className="nd-fold"><div>
        {one ? (
          <>
            <div className="nd-facts">
              {d.kind !== "transfer" && <Word on={what === "category"} off={off} guess={d.guessed.category} onClick={() => choose("category")} test="nidhi-word-category">{shortCategory(d.category)}</Word>}
              <Word on={what === "account"} off={off} guess={d.guessed.account} missing={lacks(d)} onClick={() => (d.kind === "transfer" ? onEdit(idOf(d)) : choose("account"))} test="nidhi-word-account">{book.skins.has(throughOf(d)) && <Swatch skin={book.skins.get(throughOf(d))} />}<span>{where(d)}</span></Word>
              <Word on={what === "day"} off={off} onClick={() => choose("day")} test="nidhi-word-day">{dayWord(d.date, book.today)}</Word>
            </div>
            {what && <Choice key={what} d={d} what={what} book={book} onForm={() => onEdit(idOf(d))} onPick={(patch) => { setOpen(null); onChange(idOf(d), withChange(d, patch, book.ledger)); }} />}
          </>
        ) : (
          <ul>
            {drafts.map((x, i) => (
              <li key={x.id ?? i}>
                <button type="button" className="nd-line" onClick={() => onEdit(idOf(x))} disabled={off} data-test={`nidhi-draft-${i}`}>
                  <CategoryTile category={tileOf(x)} size="small" />
                  <span><b>{titleOf(x)}</b><small>{small(x).map((w, n) => <Fragment key={n}>{n > 0 && " · "}<span data-guess={w.guess || undefined}>{w.text}{w.guess && !w.text.endsWith("?") && "?"}</span></Fragment>)}</small></span>
                  <span className="mn-num" data-sign={sign(x.kind)}>{x.amount === null ? "₹ ?" : <>{mark(x.kind)}<Rupees value={x.amount} /></>}</span>
                </button>
                <button type="button" className="nd-x" onClick={() => onRemove(idOf(x))} disabled={off} aria-label={`Leave out ${titleOf(x)}`}><X size={15} strokeWidth={2.6} /></button>
              </li>
            ))}
          </ul>
        )}
        {drafts.some((x) => x.twin) && <p className="nd-warn"><TriangleAlert size={15} strokeWidth={2.3} aria-hidden="true" />{drafts.some((x) => x.twin?.auto) ? "A sale of this amount is in the book that day already." : "The same entry is in the book that day already."}</p>}
        {typed.length > 0 && ready && (
          <p className="nd-held" data-test="nidhi-held">{held ? "The typed balance had this already. " : `Before ${typed[0].date === book.today ? "today's" : "that day's"} balance was typed? `}
            <button type="button" className="mn-link" onClick={() => onHeld(typed.map(idOf), !held)} disabled={off}>{held ? "Count it" : "Leave the balance"}</button></p>
        )}
        {hint && !what && ready && <p className="nd-hint" data-test="nidhi-hint">Something wrong? Tell me, or tap it.</p>}
        <div className="mn-two">
          <button type="button" className="mn-btn" onClick={onDrop} disabled={off} data-test="nidhi-drop">Don't save</button>
          {ready ? <button type="button" className="mn-btn is-solid" onClick={onSave} disabled={off || busy} data-test="nidhi-save">{saving ? "Saving…" : one ? "Save" : `Save ${drafts.length}`}</button>
            : <button type="button" className="mn-btn is-solid" onClick={() => onEdit(idOf(lacking))} disabled={off} data-test="nidhi-fill">{drafts.some((x) => x.amount === null) ? "Add the amount" : "Choose the account"}</button>}
        </div>
      </div></div>
    </section>
  );
}

/** One word of the entry, and that it can be changed. */
function Word({ on, off, guess, missing, onClick, test, children }: { on: boolean; off: boolean; guess?: boolean; missing?: boolean; onClick: () => void; test: string; children: React.ReactNode }) {
  return <button type="button" onClick={onClick} disabled={off} aria-expanded={on} data-guess={guess || undefined} data-missing={missing || undefined} data-test={test}>{children}<ChevronDown size={13} strokeWidth={2.6} aria-hidden="true" /></button>;
}

/** What it can be changed to, on the card itself: nobody goes through the whole form for one wrong word. Only what the book would take. */
function Choice({ d, what, book, onPick, onForm }: { d: Draft; what: What; book: CardBook; onPick: (patch: Patch) => void; onForm: () => void }) {
  const fits = (over: { accountId?: string; date?: string }) => isCounted({ kind: d.kind, amount: d.amount ?? 1, date: d.date, accountId: d.accountId || null, toAccountId: d.toId || undefined, ...over }, book.accounts);
  const back = (n: number) => format(addDays(new Date(`${book.today}T00:00:00`), -n), "yyyy-MM-dd");
  let options: { key: string; on: boolean; patch: Patch; show: React.ReactNode }[];
  if (what === "account") {
    options = book.accounts.filter((a) => a.id === d.accountId || fits({ accountId: a.id })).map((a) => ({ key: a.id, on: a.id === d.accountId, patch: { accountId: a.id }, show: <><Swatch skin={book.skins.get(a.id)} />{a.name}</> }));
  } else if (what === "category") {
    options = [...new Set([...book.categories(d.kind === "income" ? "income" : "expense"), d.category])].map((c) => ({ key: c, on: c === d.category, patch: { category: c }, show: <><CategoryTile category={c} size="tiny" />{shortCategory(c)}</> }));
  } else {
    options = [...new Set([back(0), back(1), back(2), back(3), d.date])].filter((x) => x === d.date || fits({ date: x })).map((x) => ({ key: x, on: x === d.date, patch: { date: x }, show: x === back(1) ? "Yesterday" : dayWord(x, book.today) }));
  }
  return (
    <div className="nd-choose" role="group" aria-label={what === "account" ? "Which account?" : what === "category" ? "Which category?" : "Which day?"} data-test={`nidhi-choose-${what}`}>
      {options.map((o) => <button type="button" key={o.key} aria-pressed={o.on} onClick={() => onPick(o.patch)}>{o.show}</button>)}
      {what !== "account" && <button type="button" className="is-text" onClick={onForm}>{what === "day" ? "Other day" : "Other"}</button>}
    </div>
  );
}

/** A loan by its person first: that is the word that must not be cut off at the end of the line. */
const loanSaid = (l: { kind: string; category: string; account: string; to?: string }, bare: boolean): string => {
  const [words, through] = l.kind !== "transfer" ? [] : l.category === LOAN_NAME.gave ? [`Given to ${l.to}`, l.account] : l.category === LOAN_NAME.got ? [`Got from ${l.account}`, l.to] : [];
  return !words ? "" : bare ? words : `${words} · ${through}`;
};

export function SavedCard({ item, latest, onUndo, onOpen }: { item: Extract<Item, { who: "saved" }>; /** The last saving: what its account holds now is said beside it. */ latest: boolean; onUndo: () => void; onOpen: () => void }) {
  const one = item.lines.length === 1, l = item.lines[0];
  const out = totalOf(item.lines, "expense"), came = totalOf(item.lines, "income"), mixed = out > 0 && came > 0;
  const now = latest && !item.undone && item.now ? `${item.now.account} now has ${formatMoney(item.now.balance)}` : "";
  /** Under the row and as wide as the card: a balance in lakhs is never cut. */
  const below = [now, item.kept && !item.undone ? "It goes up by itself when the internet is back" : ""].filter(Boolean).join(" · ");
  const what = one ? l.what : mixed ? "" : item.lines.map((x) => x.what).join(", ");
  return (
    <section className="nd-card nd-saved" data-undone={item.undone || undefined} data-test="nidhi-saved">
      <button type="button" className="nd-line" onClick={onOpen} disabled={item.undone || !one}>
        <i className="nd-check" aria-hidden="true">{item.undone ? <Undo2 size={16} strokeWidth={2.6} /> : <Check size={17} strokeWidth={3} />}</i>
        <span><b>{!one && `${item.lines.length} `}{item.undone ? (one ? "Taken back" : "taken back") : one ? "Saved" : "saved"}</b>
          <small>{mixed ? <Both out={out} came={came} /> : (one && loanSaid(l, !!now)) || <>{what}{one && !now && ` · ${l.kind === "transfer" ? `${l.account} → ${l.to}` : l.account}`}</>}</small></span>
        {one ? <span className="mn-num" data-sign={sign(l.kind)}>{mark(l.kind)}<Rupees value={l.amount} /></span> : !mixed && out + came > 0 && <span className="mn-num" data-sign={came > 0 ? 1 : -1}>{came > 0 ? "+" : "\u2212"}<Rupees value={out + came} /></span>}
      </button>
      {!item.undone && <button type="button" className="nd-undo" onClick={onUndo} data-test="nidhi-undo">Undo</button>}
      {below && <p className="nd-now" data-test="nidhi-now">{below}</p>}
    </section>
  );
}

/** Taken off the screen without saving it: a thumb that slipped is put right with one tap. */
export function DroppedCard({ item, onUndo }: { item: Extract<Item, { who: "dropped" }>; onUndo: () => void }) {
  const [d] = item.drafts;
  return (
    <section className="nd-card nd-saved" data-undone data-test="nidhi-dropped">
      <div className="nd-line">
        <i className="nd-check" aria-hidden="true"><X size={16} strokeWidth={2.6} /></i>
        <span><b>Not saved</b><small>{item.drafts.length > 1 ? `${item.drafts.length} entries` : <>{titleOf(d)}{d.amount !== null && <> · <span className="mn-num">{formatMoney(d.amount)}</span></>}</>}</small></span>
      </div>
      <button type="button" className="nd-undo" onClick={onUndo} data-test="nidhi-back">Undo</button>
    </section>
  );
}

export function AnswerCard({ card, book, onOpen, onPerson, onAll }: { card: Answer; book: CardBook; onOpen: (l: LedgerLine) => void; /** Everything with one person. */ onPerson: (key: string) => void; onAll: (card: LinesCard) => void }) {
  if (card.type === "people") {
    return (
      <section className="nd-card nd-lines" data-test="nidhi-people">
        <header><span className="nd-title">{card.title}</span></header>
        <ul>
          {card.people.map((p) => (
            <li key={p.key}>
              <button type="button" className="nd-line" onClick={() => onPerson(p.key)}>
                <span className="nd-who" aria-hidden="true">{([...p.name][0] ?? "").toUpperCase()}</span>
                <span><b>{p.name}</b><small>{p.net === 0 ? "Nothing is open" : `${p.net > 0 ? "owes you" : "you owe"} · since ${shortDay(p.since)}`}</small></span>
                {p.net !== 0 && <span className="mn-num" data-sign={p.net > 0 ? 1 : undefined}><Rupees value={Math.abs(p.net)} /></span>}
              </button>
            </li>
          ))}
        </ul>
      </section>
    );
  }
  if (card.type === "lines") {
    return (
      <section className="nd-card nd-lines" data-test="nidhi-lines">
        <header><span className="nd-title">{card.title}</span><Both out={card.spent} came={card.received} /></header>
        <ul>
          {card.lines.map((l) => (
            <li key={l.key}>
              <button type="button" className="nd-line" onClick={() => onOpen(l)}>
                <CategoryTile category={lineTile(l)} size="small" />
                <span><b>{lineTitle(l, book.nameOf)}</b><small>{[dayWord(l.date, book.today), l.kind === "transfer" ? "" : book.nameOf(l.accountId), l.party ?? ""].filter(Boolean).join(" · ")}</small></span>
                <span className="mn-num" data-sign={sign(l.kind)}>{mark(l.kind)}<Rupees value={l.amount} /></span>
              </button>
            </li>
          ))}
        </ul>
        {card.keys.length > card.lines.length && <button type="button" className="nd-all" onClick={() => onAll(card)} data-test="nidhi-all">See all {card.keys.length} on the page<ChevronRight size={15} strokeWidth={2.5} aria-hidden="true" /></button>}
      </section>
    );
  }
  if (card.type === "notes") {
    return (
      <section className="nd-card nd-notes" data-test="nidhi-notes">
        <header><span className="nd-title">{card.title}</span></header>
        <ul>{card.notes.map((n, i) => <li key={i}><Bell size={15} strokeWidth={2.3} aria-hidden="true" /><b>{n.what}</b><span>{dayWord(n.date, book.today)}</span></li>)}</ul>
      </section>
    );
  }
  const b = card.before, less = b && b.pct < 0;
  return (
    <section className="nd-card nd-figures" data-test="nidhi-figures">
      <header><span className="nd-title">{card.title}</span></header>
      <p className="nd-big mn-num"><span>{card.value < 0 && card.about === "balance" && "\u2212"}<Rupees value={Math.abs(card.value)} /></span>{card.about !== "balance" && <small>{{ spent: "spent", received: "received", overview: card.value < 0 ? "short" : "left" }[card.about]}</small>}</p>
      {b && <p className="nd-than" data-good={(card.about === "spent") === less || undefined}>{b.pct === 0 ? "The same as" : `${shareText(Math.abs(b.pct))} ${less ? "less" : "more"} than`} {b.label} ({formatMoney(b.value)})</p>}
      {card.about === "overview" && <div className="nd-inout"><span><small>In</small><b className="mn-num" data-sign={1}>+<Rupees value={card.received ?? 0} /></b></span><span><small>Out</small><b className="mn-num" data-sign={-1}>{"\u2212"}<Rupees value={card.spent ?? 0} /></b></span></div>}
      <Charts card={card} book={book} />
    </section>
  );
}
