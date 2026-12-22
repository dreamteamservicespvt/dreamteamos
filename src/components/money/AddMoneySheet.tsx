import { useEffect, useId, useMemo, useRef, useState } from "react";
import { addDays, format } from "date-fns";
import { CircleAlert, LoaderCircle, Plus, ScanLine, X } from "lucide-react";
import MoneySheet from "@/components/money/MoneySheet";
import { AmountField, CategoryTile, DateField, Segmented, Waiting, type SegmentOption } from "@/components/money/parts";
import { emsOf, fitVars, shortDay } from "@/components/money/screen";
import { accountIcon, skinVars, type AccountSkin } from "@/components/money/accountStyle";
import { shortCategory } from "@/components/money/categoryStyle";
import { attachReceipt } from "@/services/moneyReceipt";
import { formatMoney } from "@/utils/formatters";
import { validateMoneyEntry, type MoneyEntry, type MoneyEntryInput, type MoneyKind } from "@/utils/moneyBook";
import { balanceAfter, entryLine, isCounted, transferLine, validateTransfer, type MoneyAccount, type Movement, type Transfer, type TransferInput } from "@/utils/moneyAccounts";

/**
 * The one place money is added or corrected. The amount first and biggest; then the account; then the category as chips, the
 * ones the team really uses in front. A payment screenshot can fill most of it: the app reads the amount, the day and who was
 * paid. Income, Expense and Transfer share the sheet, and before anything is saved it says what the account will hold after.
 */

export type SheetMode = MoneyKind | "transfer";

export type SheetSave =
  | { type: "entry"; input: MoneyEntryInput }
  | { type: "transfer"; input: TransferInput };

const CUSTOM = "__custom__";
const MODES: readonly SegmentOption<SheetMode>[] = [
  { key: "income", label: "Income", test: "mode-income" }, { key: "expense", label: "Expense", test: "mode-expense" }, { key: "transfer", label: "Transfer", test: "mode-transfer" },
];
/** Three lines of chips on a phone, with "More" and "+ Other"; the rest are one tap away. */
const FIRST_CHIPS = 5;

const inWords = (list: string[]) => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`);

export default function AddMoneySheet({ mode: startMode, entry, transfer, accounts, skins, balances, loading, today, categories, defaultAccountId, onManageAccounts, onClose, onSave }: {
  mode: SheetMode;
  entry?: MoneyEntry;
  transfer?: Transfer;
  /** Live (not archived) accounts, in display order. */
  accounts: MoneyAccount[];
  skins: Map<string, AccountSkin>;
  balances: Map<string, number>;
  /** The book is still on its way: people open the page and press "+ Expense" at once, so the sheet does not wait for it. */
  loading: boolean;
  today: string;
  /** Every category of a kind, the most used first. */
  categories: (kind: MoneyKind) => string[];
  defaultAccountId: (mode: SheetMode) => string;
  onManageAccounts: () => void;
  onClose: () => void;
  onSave: (payload: SheetSave) => Promise<void>;
}) {
  const editing = !!entry || !!transfer;
  const [mode, setMode] = useState<SheetMode>(startMode);
  const kind: MoneyKind = mode === "income" ? "income" : "expense";

  const [amount, setAmount] = useState(entry ? String(entry.amount) : transfer ? String(transfer.amount) : "");
  const [date, setDate] = useState(entry?.date || transfer?.date || today);
  // Empty until one is tapped. Until then it is the usual account, also when the accounts come after the sheet has opened.
  const [chosenId, setChosenId] = useState(entry?.accountId ?? "");
  const [chosenFromId, setChosenFromId] = useState(transfer?.fromId ?? "");
  const accountId = chosenId || defaultAccountId(kind);
  const fromId = chosenFromId || defaultAccountId("transfer");
  const [toId, setToId] = useState(transfer?.toId ?? "");
  const [category, setCategory] = useState(() => entry?.category ?? categories(startMode === "income" ? "income" : "expense")[0]);
  const [custom, setCustom] = useState("");
  const [allChips, setAllChips] = useState(false);
  const [description, setDescription] = useState(entry?.description ?? transfer?.note ?? "");
  const [party, setParty] = useState(entry?.party ?? "");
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
  const fileRef = useRef<HTMLInputElement>(null);
  const typedAmount = useRef(editing);
  // What was wrong is being put right: the red line goes as soon as anything is changed.
  useEffect(() => setError(null), [amount, date, chosenId, chosenFromId, toId, category, custom, description, party]);

  const options = useMemo(() => {
    const all = categories(kind);
    return entry && !all.includes(entry.category) ? [entry.category, ...all] : all;
  }, [categories, kind, entry]);
  const first = allChips ? options : options.slice(0, FIRST_CHIPS);
  const chips = category === CUSTOM || first.includes(category) ? first : [...first, category];

  const switchMode = (next: SheetMode) => {
    setMode(next);
    setError(null);
    setAllChips(false);
    if (next !== "transfer") {
      setCategory(categories(next)[0]);
      setChosenId("");
    }
  };

  const attach = async (file: File | undefined | null) => {
    if (!file || uploading || mode === "transfer") return;
    if (!file.type.startsWith("image/")) { setError("Attach a picture (a screenshot or a photo)."); return; }
    if (file.size > 12 * 1024 * 1024) { setError("That picture is over 12 MB. Attach a smaller one."); return; }
    setUploading(true); setProgress(0); setError(null);
    try {
      const { url, reading: r } = await attachReceipt(file, setProgress);
      setReceiptUrl(url);
      const did: string[] = [];
      if (!editing && !typedAmount.current) {
        if (r.direction === "received" && mode !== "income") { switchMode("income"); did.push("type"); }
        if (r.direction === "paid" && mode !== "expense") { switchMode("expense"); did.push("type"); }
      }
      if (r.amount && !typedAmount.current) { setAmount(String(r.amount)); did.push("amount"); }
      if (r.date && r.date <= today && date === today) { setDate(r.date); did.push("day"); }
      if (r.party && !party.trim()) { setParty(r.party); did.push("name"); }
      if (r.note && !description.trim()) { setDescription(r.note); did.push("note"); }
      setFilled(did);
    } catch {
      setError("Could not upload the picture. Check the connection and try again.");
    } finally {
      setUploading(false);
    }
  };
  const pictureIn = (files: FileList) => [...files].find((f) => f.type.startsWith("image/"));

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (busy.current || uploading) return;
    let payload: SheetSave;
    if (mode === "transfer") {
      const input: TransferInput = { date, amount: Number(amount), fromId, toId, note: description };
      const problem = validateTransfer(input, today);
      if (problem) { setError(problem); return; }
      payload = { type: "transfer", input };
    } else {
      const cat = category === CUSTOM ? custom : category;
      const input: MoneyEntryInput = {
        kind, date, category: cat, description: description.trim() || cat.trim(), amount: Number(amount),
        party, accountId: accountId || undefined, receiptUrl: receiptUrl || undefined,
        // An entry that had a mode keeps it; new ones do not ask (the account says how it was paid).
        paymentMode: entry?.paymentMode,
      };
      if (!accountId && accounts.length > 0) { setError(mode === "income" ? "Choose the account it went into." : "Choose the account that paid."); return; }
      const problem = validateMoneyEntry(input, today, entry?.category);
      if (problem) { setError(problem); return; }
      payload = { type: "entry", input };
    }
    busy.current = true; setSaving(true); setError(null);
    try {
      await onSave(payload);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "Could not save. Check the connection and try again.");
    } finally {
      busy.current = false; setSaving(false);
    }
  };

  // What the accounts will hold once this is saved, or why it will not show at all.
  const next: Movement = { kind: mode, date, amount: Number(amount) || 0, accountId: mode === "transfer" ? fromId : accountId, toAccountId: mode === "transfer" ? toId : undefined };
  const before = entry ? entryLine(entry) : transfer ? transferLine(transfer) : undefined;
  const after = (id: string) => {
    const a = accounts.find((x) => x.id === id), now = balances.get(id) ?? 0;
    const balance = a && next.amount > 0 ? balanceAfter(a, now, next, before) : now;
    return a && balance !== now ? { name: a.name, balance } : null;
  };
  const source = after(mode === "transfer" ? fromId : accountId);
  const target = mode === "transfer" ? after(toId) : null;
  const opened = accounts.find((a) => a.id === (mode === "transfer" ? fromId : accountId));
  const tooEarly = !!opened && (mode !== "transfer" || !!toId) && !isCounted(next, accounts);

  const yesterday = format(addDays(new Date(`${today}T00:00:00`), -1), "yyyy-MM-dd");
  const picked = date !== today && date !== yesterday;
  /** Nothing to choose from yet. Saved now, the entry would have no account. */
  const noneYet = loading && accounts.length === 0;
  const title = editing ? `Edit ${mode}` : mode === "transfer" ? "New transfer" : `Add ${mode}`;
  const verb = editing ? "Save changes" : mode === "transfer" ? "Transfer" : `Add ${mode}`;

  return (
    <MoneySheet title={title} onClose={onClose} locked={saving} onSubmit={submit} focusRef={amountRef}
      onPaste={(e) => { const file = pictureIn(e.clipboardData.files); if (file) { e.preventDefault(); void attach(file); } }}
      onDrop={(e) => { e.preventDefault(); void attach(pictureIn(e.dataTransfer.files) ?? e.dataTransfer.files[0]); }}
      footer={
        <>
          {error && <p className="mn-error" role="alert" data-test="money-error"><CircleAlert size={17} strokeWidth={2.3} aria-hidden="true" /><span>{error}</span></p>}
          <button type="submit" className="mn-btn is-big is-solid" disabled={saving || uploading || noneYet} data-test="save-money">
            {saving && <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />}{saving ? "Saving…" : verb}
          </button>
        </>
      }>
      {!editing && <Segmented label="Type" value={mode} onChange={switchMode} options={MODES} />}

      <AmountField value={amount} label="Amount in rupees" inputRef={amountRef} test="amount" onChange={(v) => { typedAmount.current = true; setAmount(v); }} />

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
            <button type="button" className="mn-shot" onClick={() => fileRef.current?.click()} disabled={uploading} data-test="attach-screenshot">
              {uploading
                ? <><LoaderCircle size={17} className="animate-spin" aria-hidden="true" /><span className="mn-num" role="status">{progress < 100 ? `Uploading ${progress}%` : "Reading the screenshot…"}</span></>
                : <><ScanLine size={17} strokeWidth={2.3} aria-hidden="true" /> Fill from a payment screenshot</>}
            </button>
          )}
        </>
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
        </>
      ) : (
        <AccountPicks label={mode === "income" ? "Received in" : "Paid from"} accounts={accounts} skins={skins} balances={balances} loading={loading} value={accountId} onChange={setChosenId} />
      )}
      {tooEarly && opened ? (
        <p className="mn-tip" data-warn role="status">The count for {opened.name} starts on {shortDay(opened.openingDate)}. An entry before that day is saved, but it is not shown or counted.</p>
      ) : !loading && source && (
        <p className="mn-tip" data-warn={source.balance < 0 || undefined} role="status">
          After this, {source.name} holds <b className="mn-num">{formatMoney(source.balance)}</b>{target && <> and {target.name} <b className="mn-num">{formatMoney(target.balance)}</b></>}.{source.balance < 0 && " Check the amount and the account."}
        </p>
      )}

      {mode !== "transfer" && (
        <div className="mn-block">
          <p className="mn-cap">Category</p>
          <div className="mn-chips" role="group" aria-label="Category">
            {chips.map((c) => (
              <button type="button" key={c} className="mn-chip" onClick={() => setCategory(c)} aria-pressed={category === c} title={c === shortCategory(c) ? undefined : c}>
                <CategoryTile category={c} size="tiny" />{shortCategory(c)}
              </button>
            ))}
            {!allChips && options.length > FIRST_CHIPS && <button type="button" className="mn-chip is-text" onClick={() => setAllChips(true)}>More</button>}
            <button type="button" className="mn-chip is-text" onClick={() => { setCategory(CUSTOM); requestAnimationFrame(() => customRef.current?.focus()); }} aria-pressed={category === CUSTOM}>+ Other</button>
          </div>
          {category === CUSTOM && (
            <div className="mn-group" style={{ marginTop: 10 }}>
              <label className="mn-field"><span>Name</span><input ref={customRef} value={custom} onChange={(e) => setCustom(e.target.value)} maxLength={60} placeholder="New category" aria-label="Category name" /></label>
            </div>
          )}
        </div>
      )}

      <div className="mn-block">
        <p className="mn-cap">Details</p>
        <div className="mn-group">
          <label className="mn-field">
            <span>{mode === "transfer" ? "Note" : "What for"}</span>
            <input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} placeholder="Optional" aria-label={mode === "transfer" ? "Note" : "What was it for"} enterKeyHint="done" autoComplete="off" />
          </label>
          {mode !== "transfer" && (
            <label className="mn-field">
              <span>{mode === "income" ? "Received from" : "Paid to"}</span>
              <input value={party} onChange={(e) => setParty(e.target.value)} maxLength={100} placeholder="Optional" aria-label={mode === "income" ? "Received from" : "Paid to"} enterKeyHint="done" autoComplete="off" />
            </label>
          )}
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

function AccountPicks({ label, accounts, skins, balances, loading, value, onChange }: {
  label: string; accounts: MoneyAccount[]; skins: Map<string, AccountSkin>; balances: Map<string, number>; loading: boolean; value: string; onChange: (id: string) => void;
}) {
  const id = useId();
  return (
    <div className="mn-block">
      <p className="mn-cap">{label}</p>
      <div className="mn-picks" role="group" aria-label={label}>
        {accounts.map((a) => {
          const Icon = accountIcon(a.kind), holds = formatMoney(balances.get(a.id) ?? 0);
          return (
            <button type="button" key={a.id} className="mn-pick" onClick={() => onChange(a.id)} aria-pressed={value === a.id} aria-label={a.name} aria-describedby={`${id}${a.id}`}>
              <span className="mn-swatch is-big" style={skinVars(skins.get(a.id))} aria-hidden="true"><Icon size={17} /></span>
              <span><b>{a.name}</b><small className="mn-num" id={`${id}${a.id}`} style={fitVars(emsOf(holds))}>{loading ? <Waiting /> : holds}</small></span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
