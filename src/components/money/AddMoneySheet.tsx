import { Fragment, useEffect, useId, useMemo, useRef, useState } from "react";
import { addDays, format } from "date-fns";
import { CircleAlert, LoaderCircle, MessageSquareText, Minus, Plus, ScanLine, X } from "lucide-react";
import MoneySheet from "@/components/money/MoneySheet";
import NumberPad, { usePad } from "@/components/money/NumberPad";
import { AmountField, CategoryTile, DateField, Segmented, Waiting, type SegmentOption } from "@/components/money/parts";
import { emsOf, fitVars, inWords, shortDay } from "@/components/money/screen";
import { accountIcon, skinVars, type AccountSkin } from "@/components/money/accountStyle";
import { shortCategory } from "@/components/money/categoryStyle";
import "@/components/money/message.css";
import { attachReceipt } from "@/services/moneyReceipt";
import { looksLikeBankMessage } from "@/utils/bankMessage";
import { bankGuess } from "@/utils/bankStatement";
import { formatMoney } from "@/utils/formatters";
import { sameToday, suggestionsFor, type Suggestion } from "@/utils/moneySuggest";
import { validateMoneyEntry, whyNotSaved, type MoneyEntry, type MoneyEntryInput, type MoneyKind, type PaymentMode } from "@/utils/moneyBook";
import {
  balanceAfter, bookStart, entryLine, isCounted, isInside, partOf, transferLine, validateTransfer, type MoneyAccount, type Movement, type Transfer, type TransferInput,
} from "@/utils/moneyAccounts";

/**
 * The one place money is added or corrected. The amount first and biggest; then the account; then the category as chips, the
 * ones the team really uses in front. A payment screenshot can fill most of it: the app reads the amount, the day and who was
 * paid. Income, Expense and Transfer share the sheet, and before anything is saved it says what the account will hold after.
 */

export type SheetMode = MoneyKind | "transfer";

/** `inside`: the balance typed that very day held this money already, or did not. Absent when nobody said anything about it. */
export type SheetSave = { inside?: boolean } & (
  | { type: "entry"; input: MoneyEntryInput }
  | { type: "transfer"; input: TransferInput }
);

/** What a new entry opens with: a line of the bank statement, a bill of last month. All of it can still be changed. */
export interface SheetStart {
  amount?: number;
  date?: string;
  /** The account it belongs to; for a transfer, where the money comes from. */
  accountId?: string;
  toId?: string;
  category?: string;
  description?: string;
  party?: string;
  /** How it was paid, said to Nidhi. The form does not ask for it. */
  paymentMode?: PaymentMode;
  /** The amount is last month's: a screenshot of this payment knows better. */
  guess?: boolean;
  /** Said already: the balance typed that day held this (`SheetSave.inside`). */
  inside?: boolean;
  /** Something to know before it is added. */
  note?: string;
  /** A payment screenshot another app sent here: read at once, like one that was picked. */
  picture?: File;
}

const CUSTOM = "__custom__";
const NONE: MoneyEntry[] = [];
const MODES: readonly SegmentOption<SheetMode>[] = [
  { key: "income", label: "Income", test: "mode-income" }, { key: "expense", label: "Expense", test: "mode-expense" }, { key: "transfer", label: "Transfer", test: "mode-transfer" },
];
/** Two lines of chips on a phone, with "More": the account below stays in sight over the number pad. "+ Other" is behind "More". */
const FIRST_CHIPS = 5;

export default function AddMoneySheet({ mode: startMode, entry, transfer, start, draft = false, accounts, skins, balances, loading, today, entries = NONE, categories, categoryOf, defaultAccountId, onManageAccounts, onMessage, onLent, onClose, onSave }: {
  mode: SheetMode;
  entry?: MoneyEntry;
  transfer?: Transfer;
  start?: SheetStart;
  /** One of Nidhi's cards, to be put right: nothing new. */
  draft?: boolean;
  /** Live (not archived) accounts in display order, and the archived one of an old entry that is being corrected. */
  accounts: MoneyAccount[];
  skins: Map<string, AccountSkin>;
  balances: Map<string, number>;
  /** The book is still on its way: people open the page and press "+ Expense" at once, so the sheet does not wait for it. */
  loading: boolean;
  today: string;
  /** The book's own entries: what was typed before is offered again. */
  entries?: MoneyEntry[];
  /** Every category of a kind, the most used first. */
  categories: (kind: MoneyKind) => string[];
  /** What this name was filed under the last time. */
  categoryOf: (kind: MoneyKind, party: string | null | undefined) => string | undefined;
  defaultAccountId: (mode: SheetMode) => string;
  onManageAccounts: () => void;
  /** A bank's message instead (`MessageSheet`): what was pasted, or nothing, and then what was copied is looked at. Called in the tap itself. */
  onMessage?: (text?: string) => void;
  /** It is no account's: money lent to a person or borrowed, with what was typed so far. */
  onLent?: (amount: number | undefined, accountId: string) => void;
  onClose: () => void;
  onSave: (payload: SheetSave) => Promise<void>;
}) {
  const editing = !!entry || !!transfer;
  const [mode, setMode] = useState<SheetMode>(startMode);
  const kind: MoneyKind = mode === "income" ? "income" : "expense";

  const [amount, setAmount] = useState(String(entry?.amount ?? transfer?.amount ?? start?.amount ?? ""));
  const [date, setDate] = useState(entry?.date || transfer?.date || start?.date || today);
  // Empty until one is tapped. Until then it is the usual account, also when the accounts come after the sheet has opened.
  const [chosenId, setChosenId] = useState(entry?.accountId ?? start?.accountId ?? "");
  const [chosenFromId, setChosenFromId] = useState(transfer?.fromId ?? start?.accountId ?? "");
  const accountId = chosenId || defaultAccountId(kind);
  const fromId = chosenFromId || defaultAccountId("transfer");
  const [toId, setToId] = useState(transfer?.toId ?? start?.toId ?? "");
  /** Paid before the balance of that day was typed (`SheetSave`)? Null until somebody says so here. */
  const [held, setHeld] = useState<boolean | null>(start?.inside ?? null);
  /**
   * Nobody's category is chosen for them: when the usual one stood ready, tea was saved as "Ads spend" and nobody looked. The ones the team really uses are
   * the first chips, one tap away, and the button says what is missing. An amount that filled itself in (a bank line, what a check found missing, a
   * screenshot) opens on what its name was the last time.
   */
  const suited = (k: MoneyKind, who?: string | null, words = "") => categoryOf(k, who) ?? bankGuess(words, k === "expense").category ?? "";
  const firstCategory = (k: MoneyKind) => (start?.amount && !start.guess ? suited(k, start.party) : "");
  const [category, setCategory] = useState(() => entry?.category ?? start?.category ?? firstCategory(startMode === "income" ? "income" : "expense"));
  const chose = useRef(editing || !!start?.category);
  const choose = (c: string) => { chose.current = true; setCategory(c); };
  const [custom, setCustom] = useState("");
  const [allChips, setAllChips] = useState(false);
  const [description, setDescription] = useState(entry?.description ?? transfer?.note ?? start?.description ?? "");
  const [party, setParty] = useState(entry?.party ?? start?.party ?? "");
  const [receiptUrl, setReceiptUrl] = useState(entry?.receiptUrl ?? "");
  /** What the app filled in from the screenshot; null when nothing was read (an older entry's picture). */
  const [filled, setFilled] = useState<string[] | null>(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const amountRef = useRef<HTMLInputElement>(null);
  const customRef = useRef<HTMLInputElement>(null);
  const kinds = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const typedAmount = useRef(editing || (!!start?.amount && !start.guess));
  const pad = usePad(amount, (v) => { typedAmount.current = true; setAmount(v); }, !editing && !start?.amount && !start?.picture);
  /** The field whose earlier words are offered. */
  const [asks, setAsks] = useState<"description" | "party" | null>(null);
  const details = useRef<HTMLDivElement>(null);
  const old = useMemo(() => (asks && mode !== "transfer" ? suggestionsFor(entries, kind, asks, asks === "party" ? party : description, today) : []), [asks, mode, entries, kind, party, description, today]);
  const askFor = (field: "description" | "party") => {
    setAsks(field); pad.setOpen(false);
    // Above the phone's keyboard, which comes a moment later and covers the lower half.
    if (pad.has) for (const wait of [80, 380]) setTimeout(() => {
      // Only what scrolls in the sheet: `scrollIntoView` moved the sheet itself up as well, and left an empty space under it.
      const el = details.current, pane = el?.closest(".mn-sheet-body");
      if (el && pane) pane.scrollTo?.({ top: pane.scrollTop + el.getBoundingClientRect().top - pane.getBoundingClientRect().top, behavior: "smooth" });
    }, wait);
  };
  /** One tap on something typed before: it is said there what it fills in. What was typed or chosen here already stays. */
  const again = (s: Suggestion) => {
    if (asks === "party") { setParty(s.party); if (!description.trim()) setDescription(s.description); } else { setDescription(s.description); if (!party.trim()) setParty(s.party); }
    if (!chose.current) choose(s.category);
    if (!Number(amount)) { typedAmount.current = true; setAmount(String(s.amount)); }
    if (!chosenId && s.accountId && accounts.some((a) => a.id === s.accountId && !a.archived)) setChosenId(s.accountId);
    setAsks(null);
    (document.activeElement as HTMLElement | null)?.blur?.();
  };
  // What was wrong is being put right: the red line goes as soon as anything is changed.
  useEffect(() => setError(null), [amount, date, chosenId, chosenFromId, toId, category, custom, description, party]);

  const given = entry?.category ?? (kind === startMode ? start?.category : undefined);
  const options = useMemo(() => {
    const all = categories(kind);
    return given && !all.includes(given) ? [given, ...all] : all;
  }, [categories, kind, given]);
  const first = allChips ? options : options.slice(0, FIRST_CHIPS);
  const chips = !category || category === CUSTOM || first.includes(category) ? first : [...first, category];

  const switchMode = (next: SheetMode) => {
    setMode(next);
    setError(null);
    setAllChips(false);
    const own = start?.accountId ?? "";
    if (next !== "transfer") {
      setCategory(firstCategory(next));
      chose.current = false;
      setChosenId(own);
    } else if (own) {
      // Money that came into its account came from another one; money that left it went to another one.
      const into = mode === "income";
      setChosenFromId(into ? accounts.find((a) => a.id !== own)?.id ?? "" : own);
      setToId(into ? own : "");
    }
  };

  /** The form as it stands now: a picture takes seconds to read, and what is typed meanwhile stays. */
  const stands = useRef({ mode, party, description, date });
  stands.current = { mode, party, description, date };
  const attach = async (file: File | undefined | null) => {
    if (!file || uploading || mode === "transfer") return;
    if (!file.type.startsWith("image/")) { setError("Attach a picture (a screenshot or a photo)."); return; }
    if (file.size > 12 * 1024 * 1024) { setError("That picture is over 12 MB. Attach a smaller one."); return; }
    setUploading(true); setProgress(0); setError(null);
    try {
      const { url, reading: r } = await attachReceipt(file, setProgress);
      setReceiptUrl(url);
      const is = stands.current;
      if (is.mode === "transfer") return;
      const did: string[] = [], typed = editing || typedAmount.current;
      const to: MoneyKind = typed || !r.direction ? is.mode : r.direction === "received" ? "income" : "expense";
      if (to !== is.mode) { switchMode(to); did.push("type"); }
      if (r.amount && !typedAmount.current) { setAmount(String(r.amount)); did.push("amount"); }
      if (r.date && r.date <= today && is.date === today) { setDate(r.date); did.push("day"); }
      if (r.party && !is.party.trim()) { setParty(r.party); did.push("name"); }
      if (r.note && !is.description.trim()) { setDescription(r.note); did.push("note"); }
      if (r.amount && !chose.current) {
        const known = suited(to, r.party, `${r.party ?? ""} ${r.note ?? ""}`);
        if (known) did.push("category");
        if (known || !typed) setCategory(known);
      }
      setFilled(did);
    } catch {
      setError("Could not upload the picture. Check the connection and try again.");
    } finally {
      setUploading(false);
    }
  };
  /** Not where something is being put right, or was filled in already. */
  const offersMessage = !!onMessage && !editing && !draft && !start?.amount;
  const pictureIn = (files: FileList) => [...files].find((f) => f.type.startsWith("image/"));
  const sent = useRef(start?.picture);
  useEffect(() => { const file = sent.current; sent.current = undefined; if (file) void attach(file); });

  /** The category is asked for, and not said yet. */
  const unsorted = mode !== "transfer" && !(category === CUSTOM ? custom : category).trim();
  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (busy.current || uploading) return;
    // What is missing is where the eye goes next.
    if (!Number(amount)) { pad.setOpen(true); amountRef.current?.focus(); }
    else if (unsorted) kinds.current?.scrollIntoView?.({ block: "center", behavior: "smooth" });
    let payload: SheetSave;
    if (mode === "transfer") {
      const input: TransferInput = { date, amount: Number(amount), fromId, toId, note: description };
      const problem = validateTransfer(input, today);
      if (problem) { setError(problem); return; }
      payload = { type: "transfer", input, inside };
    } else {
      const cat = category === CUSTOM ? custom : category;
      const input: MoneyEntryInput = {
        kind, date, category: cat, description: description.trim() || cat.trim(), amount: Number(amount),
        party, accountId: accountId || undefined,
        // Nidhi's photo may arrive while this form is open: a picture nobody touched here is not written back.
        ...(!entry || receiptUrl !== (entry.receiptUrl ?? "") ? { receiptUrl: receiptUrl || undefined } : {}),
        // An entry that had a mode keeps it; new ones do not ask (the account says how it was paid, also when another one is chosen than was said).
        paymentMode: entry ? entry.paymentMode : accountId === (start?.accountId ?? accountId) ? start?.paymentMode : undefined,
      };
      if (!accountId && accounts.length > 0) { setError(mode === "income" ? "Choose the account it went into." : "Choose the account that paid."); return; }
      const problem = validateMoneyEntry(input, today, entry?.category);
      if (problem) { setError(problem); return; }
      payload = { type: "entry", input, inside };
    }
    busy.current = true; setSaving(true); setError(null);
    try {
      await onSave(payload);
    } catch (e) {
      setError(whyNotSaved(e));
    } finally {
      busy.current = false; setSaving(false);
    }
  };

  // What the accounts will hold once this is saved, or why one of them stays as it is.
  const before = entry ? entryLine(entry) : transfer ? transferLine(transfer) : undefined;
  const next: Movement = { key: before?.key ?? "new", kind: mode, date, amount: Number(amount) || 0, accountId: mode === "transfer" ? fromId : accountId, toAccountId: mode === "transfer" ? toId : undefined };
  const ends = next.amount > 0 ? (mode === "transfer" ? [fromId, toId] : [accountId]).flatMap((id) => accounts.find((a) => a.id === id) ?? []) : [];
  /** Typed for this very day: which came first, the balance or this, only somebody who was there can tell. */
  const asked = ends.filter((a) => a.openingDate === date);
  const inside = held === null || asked.length === 0 ? undefined : held;
  const isHeld = asked.length > 0 && (inside ?? asked.every((a) => isInside(next, a)));
  const then = (a: MoneyAccount): MoneyAccount => {
    const others = a.inside?.filter((k) => k !== next.key) ?? [];
    return inside === undefined || a.openingDate !== date ? a : { ...a, inside: inside ? [...others, next.key!] : others };
  };
  const moves = ends.filter((a) => !a.archived || balances.has(a.id)).map((a) => ({ name: a.name, now: balances.get(a.id) ?? 0, balance: balanceAfter(a, balances.get(a.id) ?? 0, next, before, then(a)) })).filter((a) => a.balance !== a.now);
  const low = moves.some((a) => a.balance < 0 && a.balance < a.now);
  const opened = accounts.find((a) => a.id === (mode === "transfer" ? fromId : accountId));
  const tooEarly = !!opened && (mode !== "transfer" || !!toId) && !isCounted(next, accounts);
  /** In their list, and older than the balance that was typed again later. */
  const older = ends.filter((a) => date < a.openingDate && partOf(next, a) !== 0);

  /** Nothing is stopped: two teas a day are two teas. */
  const twin = editing || draft || mode === "transfer" ? undefined : sameToday(entries, { kind, date, amount: next.amount, category: category === CUSTOM ? custom.trim() : category });

  const yesterday = format(addDays(new Date(`${today}T00:00:00`), -1), "yyyy-MM-dd");
  const picked = date !== today && date !== yesterday;
  /** Nothing to choose from yet. Saved now, the entry would have no account. */
  const noneYet = loading && accounts.length === 0;
  const title = editing || draft ? `Edit ${mode}` : mode === "transfer" ? "New transfer" : `Add ${mode}`;
  /** The button says what a tap will do: how much, and out of which account. */
  const verb = editing ? "Save changes" : draft ? "Save"
    : next.amount <= 0 ? (mode === "transfer" ? "Transfer" : `Add ${mode}`)
      : mode === "transfer" ? `Transfer ${formatMoney(next.amount)}`
        : unsorted ? "Choose a category" : `Add ${formatMoney(next.amount)}${opened ? ` · ${opened.name}` : ""}`;

  return (
    <MoneySheet title={title} onClose={onClose} locked={saving} onSubmit={submit} focusRef={amountRef} onPull={pad.open ? () => pad.setOpen(false) : undefined}
      onPaste={(e) => { const file = pictureIn(e.clipboardData.files); if (file) { e.preventDefault(); void attach(file); return; } const words = e.clipboardData.getData("text"); if (offersMessage && looksLikeBankMessage(words)) { e.preventDefault(); onMessage!(words); } }}
      onDrop={(e) => { e.preventDefault(); void attach(pictureIn(e.dataTransfer.files) ?? e.dataTransfer.files[0]); }}
      footer={
        <>
          <NumberPad pad={pad} />
          {error && <p className="mn-error" role="alert" data-test="money-error"><CircleAlert size={17} strokeWidth={2.3} aria-hidden="true" /><span>{error}</span></p>}
          <button type="submit" className="mn-btn is-big is-solid" disabled={saving || uploading || noneYet} data-test="save-money">
            {saving && <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />}<span>{saving ? "Saving…" : verb}</span>
          </button>
        </>
      }>
      {!editing && <Segmented label="Type" value={mode} onChange={switchMode} options={MODES} />}

      <AmountField value={amount} label="Amount in rupees" inputRef={amountRef} test="amount" pad={pad} onChange={(v) => { typedAmount.current = true; setAmount(v); }} />
      {pad.words && <p className="np-sum mn-num" data-test="sum">{pad.words}</p>}
      {start?.note && <p className="mn-tip is-start">{start.note}</p>}

      {mode !== "transfer" && (
        <>
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { void attach(e.target.files?.[0]); e.target.value = ""; }} />
          {receiptUrl ? (
            <div className="mn-shot-got">
              <a href={receiptUrl} target="_blank" rel="noreferrer"><img src={receiptUrl} alt="Attached payment screenshot" /></a>
              <div>
                <b>Screenshot attached</b>
                {filled && (filled.length > 0 ? `Filled in the ${inWords(filled)}. Please check.` : "The details could not be read. Type them in.")}
              </div>
              <button type="button" className="mn-round is-small" onClick={() => { setReceiptUrl(""); setFilled(null); }} aria-label="Remove the screenshot"><X size={15} strokeWidth={2.6} /></button>
            </div>
          ) : (
            <div className="mm-ways">
            {offersMessage && !uploading && <span aria-hidden="true">Fill from</span>}
            <button type="button" className="mn-shot" onClick={() => fileRef.current?.click()} disabled={uploading} aria-label={uploading ? undefined : "Fill from a payment screenshot"} data-test="attach-screenshot">
              {uploading
                ? <><LoaderCircle size={17} className="animate-spin" aria-hidden="true" /><span className="mn-num" role="status">{progress < 100 ? `Uploading ${progress}%` : "Reading the screenshot…"}</span></>
                : <><ScanLine size={17} strokeWidth={2.3} aria-hidden="true" /> {offersMessage ? "Screenshot" : "Fill from a payment screenshot"}</>}
            </button>
            {offersMessage && !uploading && <button type="button" className="mn-shot" onClick={() => onMessage()} aria-label="Fill from a bank message" data-test="from-message"><MessageSquareText size={17} strokeWidth={2.3} aria-hidden="true" /> Bank message</button>}
            </div>
          )}
        </>
      )}

      {twin && (
        <p className="mn-tip" role="status" data-test="twin">{formatMoney(twin.amount)} for <b>{twin.description || shortCategory(twin.category)}</b> is in the book {date === today ? "today" : "that day"} already. Add it only if this is another one.</p>
      )}

      {mode !== "transfer" && (
        <div className="mn-block" ref={kinds}>
          <p className="mn-cap">Category{!category && <span data-ask>Choose one</span>}</p>
          <div className="mn-chips" role="group" aria-label="Category">
            {chips.map((c) => (
              <button type="button" key={c} className="mn-chip" onClick={() => choose(c)} aria-pressed={category === c} title={c === shortCategory(c) ? undefined : c}>
                <CategoryTile category={c} size="tiny" />{shortCategory(c)}
              </button>
            ))}
            {!allChips && options.length > FIRST_CHIPS && <button type="button" className="mn-chip is-text" onClick={() => setAllChips(true)}>More</button>}
            {(allChips || options.length <= FIRST_CHIPS || category === CUSTOM) && <button type="button" className="mn-chip is-text" onClick={() => { choose(CUSTOM); pad.setOpen(false); requestAnimationFrame(() => customRef.current?.focus()); }} aria-pressed={category === CUSTOM}>+ Other</button>}
          </div>
          {category === CUSTOM && (
            <div className="mn-group" style={{ marginTop: 10 }}>
              <label className="mn-field"><span>Name</span><input ref={customRef} value={custom} onChange={(e) => setCustom(e.target.value)} maxLength={60} placeholder="New category" aria-label="Category name" /></label>
            </div>
          )}
        </div>
      )}

      {noneYet ? (
        <div className="mn-block" aria-busy="true">
          <p className="mn-cap">{mode === "income" ? "Received in" : mode === "expense" ? "Paid from" : "From"}</p>
          <div className="mn-picks">{[1, 2].map((n) => <div className="mn-pick" key={n}><span className="mn-skel" style={{ width: 46, height: 32 }} /><span><b><Waiting /></b><small><Waiting /></small></span></div>)}</div>
        </div>
      ) : accounts.length === 0 ? (
        <div className="mn-block mn-group">
          <button type="button" className="mn-acct" onClick={onManageAccounts}>
            <span className="mn-swatch is-big" aria-hidden="true"><Plus size={18} /></span>
            <div><b>Add your accounts first</b><small>DTS bank, Cash … so every rupee has a place.</small></div>
          </button>
        </div>
      ) : mode === "transfer" ? (
        <>
          <AccountPicks label="From" accounts={accounts} skins={skins} balances={balances} loading={loading} value={fromId} onChange={(id) => { setChosenFromId(id); if (id === toId) setToId(""); }} />
          {accounts.length > 1
            ? <AccountPicks label="To" accounts={accounts.filter((a) => a.id !== fromId)} skins={skins} balances={balances} loading={loading} value={toId} onChange={setToId} />
            : <p className="mn-tip">A transfer needs a second account. <button type="button" className="mn-link" onClick={onManageAccounts}>Add one</button></p>}
          {onLent && !editing && !draft && <p className="mn-tip">Lent to somebody, or got it back? <button type="button" className="mn-link" onClick={() => onLent(Number(amount) || undefined, fromId)} data-test="to-lent">Use Given and owed</button></p>}
        </>
      ) : (
        <AccountPicks label={mode === "income" ? "Received in" : "Paid from"} accounts={accounts} skins={skins} balances={balances} loading={loading} value={accountId} onChange={setChosenId} />
      )}
      {tooEarly && opened ? (
        <p className="mn-tip" data-warn role="status">The count for {opened.name} starts on {shortDay(bookStart(opened))}. An entry before that day is saved, but it is not shown or counted.</p>
      ) : !loading && (
        <>
          {moves.length > 0 && (
            <p className="mn-tip" data-warn={low || undefined} role="status">
              After this, {moves.map((a, i) => <Fragment key={a.name}>{i > 0 && " and "}{a.name} {i === 0 && "holds "}<b className="mn-num">{formatMoney(a.balance)}</b></Fragment>)}.{low && " Check the amount and the account."}
            </p>
          )}
          {older.length > 0 && <p className="mn-tip" data-test="older">The balance of {inWords(older.map((a) => a.name))} was typed after that day, on {shortDay(older[0].openingDate)}. This goes into the list, and that balance stays as it is.</p>}
          {asked.length > 0 && (
            <p className="mn-tip" data-test="held">
              {isHeld ? `${inWords(asked.map((a) => a.name))} had this already when the balance was typed. ` : `${mode === "transfer" ? "Moved" : mode === "income" ? "Received" : "Paid"} before ${date === today ? "today's" : "that day's"} balance was typed? `}
              <button type="button" className="mn-link" onClick={() => setHeld(!isHeld)}>{isHeld ? "Count it" : "Leave the balance"}</button>
            </p>
          )}
        </>
      )}

      <div className="mn-block" ref={details}>
        <p className="mn-cap">Details</p>
        <div className="mn-group">
          <label className="mn-field">
            <span>{mode === "transfer" ? "Note" : "What for"}</span>
            <input value={description} onChange={(e) => setDescription(e.target.value)} onFocus={() => askFor("description")} onBlur={() => setAsks(null)} maxLength={200} placeholder="Optional" aria-label={mode === "transfer" ? "Note" : "What was it for"} enterKeyHint="done" autoComplete="off" />
          </label>
          {asks === "description" && <Earlier list={old} by="description" onPick={again} />}
          {mode !== "transfer" && (
            <label className="mn-field">
              <span>{mode === "income" ? "Received from" : "Paid to"}</span>
              <input value={party} onChange={(e) => setParty(e.target.value)} onFocus={() => askFor("party")} onBlur={() => setAsks(null)} maxLength={100} placeholder="Optional" aria-label={mode === "income" ? "Received from" : "Paid to"} enterKeyHint="done" autoComplete="off" />
            </label>
          )}
          {asks === "party" && <Earlier list={old} by="party" onPick={again} />}
        </div>
      </div>

      <div className="mn-block">
        <p className="mn-cap">When</p>
        <Segmented label="When" value={date} onChange={setDate} options={[{ key: today, label: "Today" }, { key: yesterday, label: "Yesterday" }]} extraOn={picked}>
          <DateField className="mn-seg-item" on={picked} value={date} max={today} label="Pick a date" onChange={setDate}>{picked ? shortDay(date) : "Other day"}</DateField>
        </Segmented>
      </div>
    </MoneySheet>
  );
}

/** Typed before, and offered under the field it belongs to. */
function Earlier({ list, by, onPick }: { list: Suggestion[]; by: "description" | "party"; onPick: (s: Suggestion) => void }) {
  return (
    <>
      {list.map((s) => {
        const name = by === "party" ? s.party : s.description, more = [shortCategory(s.category), by === "party" ? s.description : s.party].filter(Boolean).join(" · ");
        return (
          // Held back from taking the keyboard: the field would lose it first, and the list with it, before the tap arrives.
          <button type="button" key={s.key} className="np-old" onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(s)} data-test="earlier">
            <CategoryTile category={s.category} size="tiny" /><span><b>{name}</b><small>{more}</small></span><span className="mn-num">{formatMoney(s.amount)}</span>
          </button>
        );
      })}
    </>
  );
}

export function AccountPicks({ label, accounts, skins, balances, loading, value, onChange, none }: {
  label: string; accounts: MoneyAccount[]; skins: Map<string, AccountSkin>; balances: Map<string, number>; loading: boolean; value: string; onChange: (id: string) => void;
  /** One more to choose, last: none of them. */
  none?: { id: string; name: string; note: string };
}) {
  const id = useId();
  return (
    <div className="mn-block">
      <p className="mn-cap">{label}</p>
      <div className="mn-picks" role="group" aria-label={label}>
        {accounts.map((a) => {
          const Icon = accountIcon(a.kind), holds = a.archived && !balances.has(a.id) ? "Archived" : formatMoney(balances.get(a.id) ?? 0);
          return (
            <button type="button" key={a.id} className="mn-pick" onClick={() => onChange(a.id)} aria-pressed={value === a.id} aria-label={a.name} aria-describedby={`${id}${a.id}`}>
              <span className="mn-swatch is-big" style={skinVars(skins.get(a.id))} aria-hidden="true"><Icon size={17} /></span>
              <span><b>{a.name}</b><small className="mn-num" id={`${id}${a.id}`} style={fitVars(emsOf(holds))}>{loading ? <Waiting /> : holds}</small></span>
            </button>
          );
        })}
        {none && (
          <button type="button" className="mn-pick" onClick={() => onChange(none.id)} aria-pressed={value === none.id} data-test="pick-none">
            <span className="mn-swatch is-big is-none" aria-hidden="true"><Minus size={17} /></span><span><b>{none.name}</b><small style={fitVars(emsOf(none.note))}>{none.note}</small></span>
          </button>
        )}
      </div>
    </div>
  );
}
