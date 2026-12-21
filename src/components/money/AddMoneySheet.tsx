import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Camera, CheckCircle2, ImageIcon, Loader2, Sparkles, X } from "lucide-react";
import { addDays, format } from "date-fns";
import { attachReceipt, type ReceiptReading } from "@/services/moneyReceipt";
import { categoriesFor, validateMoneyEntry, type MoneyEntry, type MoneyEntryInput, type MoneyKind } from "@/utils/moneyBook";
import { validateTransfer, type MoneyAccount, type Transfer, type TransferInput } from "@/utils/moneyAccounts";
import { accountIcon } from "@/components/money/accountStyle";

/**
 * The one place money is added or corrected (2026-12-21): a bottom sheet on a phone, a centred card on a desktop.
 * Amount first, big; then which account; then the category as chips; then (optionally) a payment screenshot that the
 * app reads to fill the amount, the day and who was paid. Income / Expense / Transfer share the same sheet.
 */

export type SheetMode = MoneyKind | "transfer";

export type SheetSave =
  | { type: "entry"; input: MoneyEntryInput }
  | { type: "transfer"; input: TransferInput };

const CUSTOM = "__custom__";

export default function AddMoneySheet({ mode: startMode, entry, transfer, accounts, today, usedCategories, defaultAccountId, onManageAccounts, onClose, onSave }: {
  mode: SheetMode;
  entry?: MoneyEntry;
  transfer?: Transfer;
  /** Live (not archived) accounts, in display order. */
  accounts: MoneyAccount[];
  today: string;
  usedCategories: string[];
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
  const [accountId, setAccountId] = useState(entry?.accountId ?? defaultAccountId(startMode));
  const [fromId, setFromId] = useState(transfer?.fromId ?? defaultAccountId("transfer"));
  const [toId, setToId] = useState(transfer?.toId ?? "");
  const [category, setCategory] = useState(entry?.category ?? categoriesFor(startMode === "income" ? "income" : "expense")[0]);
  const [custom, setCustom] = useState("");
  const [description, setDescription] = useState(entry?.description ?? transfer?.note ?? "");
  const [party, setParty] = useState(entry?.party ?? "");
  const [receiptUrl, setReceiptUrl] = useState(entry?.receiptUrl ?? "");
  const [reading, setReading] = useState<ReceiptReading | null>(null);
  const [filled, setFilled] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const amountRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const typedAmount = useRef(!!entry || !!transfer);

  useEffect(() => { if (window.matchMedia("(min-width: 640px)").matches) amountRef.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy.current) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const options = useMemo(() => {
    const all = new Set<string>([...categoriesFor(kind), ...(kind === (startMode === "income" ? "income" : "expense") ? usedCategories : [])]);
    if (entry?.category) all.add(entry.category);
    return [...all];
  }, [kind, startMode, usedCategories, entry]);

  const switchMode = (next: SheetMode) => {
    setMode(next);
    setError(null);
    if (next !== "transfer") {
      setCategory(categoriesFor(next)[0]);
      setAccountId(defaultAccountId(next));
    }
  };

  const attach = async (file: File | undefined | null) => {
    if (!file || uploading) return;
    if (!file.type.startsWith("image/")) { setError("Attach a picture (a screenshot or a photo)."); return; }
    if (file.size > 12 * 1024 * 1024) { setError("That picture is over 12 MB. Attach a smaller one."); return; }
    setUploading(true); setProgress(0); setError(null);
    try {
      const { url, reading: r } = await attachReceipt(file, setProgress);
      setReceiptUrl(url);
      setReading(r);
      const did: string[] = [];
      if (r.amount && !typedAmount.current) { setAmount(String(r.amount)); did.push("amount"); }
      if (r.date && r.date <= today && date === today) { setDate(r.date); did.push("day"); }
      if (r.party && !party.trim() && mode !== "transfer") { setParty(r.party); did.push("name"); }
      if (r.note && !description.trim()) { setDescription(r.note); did.push("note"); }
      if (!editing && !typedAmount.current && mode !== "transfer") {
        if (r.direction === "received" && mode !== "income") { switchMode("income"); did.push("income"); }
        if (r.direction === "paid" && mode !== "expense") { switchMode("expense"); did.push("expense"); }
      }
      setFilled(did);
    } catch {
      setError("Could not upload the picture. Check the connection and try again.");
    } finally {
      setUploading(false);
    }
  };

  const onPaste = (e: React.ClipboardEvent) => {
    const file = [...e.clipboardData.files].find((f) => f.type.startsWith("image/"));
    if (file) { e.preventDefault(); void attach(file); }
  };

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

  const toneText = mode === "income" ? "text-success" : mode === "expense" ? "text-primary" : "text-info";
  const toneBtn = mode === "income" ? "bg-success hover:bg-success/90 text-white" : mode === "expense" ? "bg-primary hover:bg-primary/90 text-primary-foreground" : "bg-info hover:bg-info/90 text-white";
  const yesterday = format(addDays(new Date(`${today}T00:00:00`), -1), "yyyy-MM-dd");
  const title = editing ? (mode === "transfer" ? "Edit transfer" : kind === "income" ? "Edit income" : "Edit expense") : mode === "transfer" ? "Move money" : kind === "income" ? "Add income" : "Add expense";
  const verb = editing ? "Save changes" : mode === "transfer" ? "Move money" : kind === "income" ? "Add income" : "Add expense";

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4" onClick={() => !busy.current && onClose()}>
      <form onSubmit={submit} noValidate onClick={(e) => e.stopPropagation()} onPaste={onPaste} role="dialog" aria-modal="true" aria-labelledby="money-sheet-title"
        className="w-full sm:max-w-md bg-card border border-border rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[94dvh] overflow-y-auto overscroll-contain">
        <div className="sm:hidden mx-auto mt-2 h-1 w-10 rounded-full bg-border" />
        <div className="px-5 pt-3 pb-2 flex items-center justify-between">
          <h2 id="money-sheet-title" className="font-display font-semibold text-foreground">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="w-10 h-10 -mr-2 flex items-center justify-center text-muted-foreground hover:text-foreground"><X size={18} /></button>
        </div>

        <div className="px-5 pb-5 space-y-4">
          {!editing && (
            <div className="grid grid-cols-3 rounded-xl border border-border overflow-hidden" role="group" aria-label="Type">
              {([["income", "Income"], ["expense", "Expense"], ["transfer", "Transfer"]] as const).map(([k, label]) => (
                <button type="button" key={k} onClick={() => switchMode(k)} aria-pressed={mode === k} data-test={`mode-${k}`}
                  className={`h-11 text-sm font-medium transition-colors ${mode === k ? (k === "income" ? "bg-success text-white" : k === "expense" ? "bg-primary text-primary-foreground" : "bg-info text-white") : "bg-card text-muted-foreground hover:bg-accent"}`}>
                  {label}
                </button>
              ))}
            </div>
          )}

          {/* Amount — the one thing everybody types, so it is the biggest thing on the sheet. */}
          <label className="block">
            <span className="sr-only">Amount in rupees</span>
            <div className="flex items-baseline justify-center rounded-2xl bg-accent/40 py-4">
              <span className={`text-2xl font-semibold ${toneText}`}>₹</span>
              <input ref={amountRef} value={amount} inputMode="decimal" placeholder="0" data-test="amount" autoComplete="off"
                onChange={(e) => { typedAmount.current = true; setAmount(e.target.value.replace(/[^\d.]/g, "")); }}
                className="w-40 bg-transparent text-center font-mono text-4xl font-bold text-foreground placeholder:text-muted-foreground/40 focus:outline-none" />
            </div>
          </label>

          {accounts.length === 0 ? (
            <button type="button" onClick={onManageAccounts} className="w-full rounded-xl border border-dashed border-primary/50 bg-primary/5 p-3 text-sm text-primary text-left">
              Add your accounts first (DTS bank, cash …) so every rupee has a place. Tap here.
            </button>
          ) : mode === "transfer" ? (
            <div className="space-y-2">
              <AccountChips label="From" accounts={accounts} value={fromId} onChange={setFromId} />
              <div className="flex justify-center text-muted-foreground"><ArrowRight size={16} className="rotate-90" /></div>
              <AccountChips label="To" accounts={accounts.filter((a) => a.id !== fromId)} value={toId} onChange={setToId} />
            </div>
          ) : (
            <AccountChips label={mode === "income" ? "Received in" : "Paid from"} accounts={accounts} value={accountId} onChange={setAccountId} />
          )}

          {mode !== "transfer" && (
            <div>
              <p className="text-xs font-medium text-muted-foreground mb-2">Category</p>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Category">
                {options.map((c) => (
                  <button type="button" key={c} onClick={() => setCategory(c)} aria-pressed={category === c}
                    className={`min-h-9 px-3 py-1.5 rounded-full text-xs border transition-colors text-left ${category === c ? "bg-primary/15 border-primary text-primary font-medium" : "border-border text-muted-foreground hover:bg-accent"}`}>
                    {c}
                  </button>
                ))}
                <button type="button" onClick={() => setCategory(CUSTOM)} aria-pressed={category === CUSTOM}
                  className={`min-h-9 px-3 py-1.5 rounded-full text-xs border border-dashed transition-colors ${category === CUSTOM ? "bg-primary/15 border-primary text-primary font-medium" : "border-border text-muted-foreground hover:bg-accent"}`}>
                  + Other
                </button>
              </div>
              {category === CUSTOM && (
                <input value={custom} onChange={(e) => setCustom(e.target.value)} maxLength={60} placeholder="Category name" aria-label="Category name"
                  className="mt-2 w-full h-11 px-3 rounded-lg bg-background border border-border text-sm text-foreground" />
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3">
            <input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} aria-label={mode === "transfer" ? "Note" : "What was it for"}
              placeholder={mode === "transfer" ? "Note (optional)" : "What was it for? (optional)"}
              className="h-11 px-3 rounded-lg bg-background border border-border text-sm text-foreground placeholder:text-muted-foreground" />
            {mode !== "transfer" && (
              <input value={party} onChange={(e) => setParty(e.target.value)} maxLength={100} aria-label={mode === "income" ? "Received from" : "Paid to"}
                placeholder={mode === "income" ? "Received from (optional)" : "Paid to (optional)"}
                className="h-11 px-3 rounded-lg bg-background border border-border text-sm text-foreground placeholder:text-muted-foreground" />
            )}
          </div>

          <div>
            <p className="text-xs font-medium text-muted-foreground mb-2">Date</p>
            <div className="flex flex-wrap gap-2 items-center">
              {([[today, "Today"], [yesterday, "Yesterday"]] as const).map(([d, label]) => (
                <button type="button" key={label} onClick={() => setDate(d)} aria-pressed={date === d}
                  className={`h-9 px-3 rounded-full text-xs border transition-colors ${date === d ? "bg-primary/15 border-primary text-primary font-medium" : "border-border text-muted-foreground hover:bg-accent"}`}>
                  {label}
                </button>
              ))}
              <input type="date" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Pick a date"
                className="h-9 px-2 rounded-full bg-background border border-border text-xs text-foreground" />
            </div>
          </div>

          {mode !== "transfer" && (
            <div>
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { void attach(e.target.files?.[0]); e.target.value = ""; }} />
              {receiptUrl ? (
                <div className="flex items-center gap-3 rounded-xl border border-border p-2">
                  <a href={receiptUrl} target="_blank" rel="noreferrer" className="shrink-0">
                    <img src={receiptUrl} alt="Attached payment" className="w-14 h-14 rounded-lg object-cover bg-accent" />
                  </a>
                  <div className="min-w-0 flex-1 text-xs">
                    <p className="text-foreground font-medium flex items-center gap-1"><CheckCircle2 size={13} className="text-success" /> Screenshot attached</p>
                    {filled.length > 0 && <p className="text-muted-foreground flex items-center gap-1"><Sparkles size={12} className="text-primary" /> Filled {filled.join(", ")} from it. Please check.</p>}
                    {reading && filled.length === 0 && <p className="text-muted-foreground">Could not read figures from it. Fill them in.</p>}
                  </div>
                  <button type="button" onClick={() => { setReceiptUrl(""); setReading(null); setFilled([]); }} aria-label="Remove the screenshot"
                    className="w-9 h-9 shrink-0 flex items-center justify-center text-muted-foreground hover:text-destructive"><X size={16} /></button>
                </div>
              ) : (
                <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading} data-test="attach-screenshot"
                  className="w-full rounded-xl border border-dashed border-border p-3 flex items-center gap-3 text-left hover:bg-accent/50 disabled:opacity-60">
                  <span className="w-10 h-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    {uploading ? <Loader2 size={18} className="animate-spin" /> : <Camera size={18} />}
                  </span>
                  <span className="min-w-0 text-xs">
                    <span className="block text-sm font-medium text-foreground">{uploading ? `Reading the screenshot… ${progress}%` : "Attach payment screenshot"}</span>
                    <span className="block text-muted-foreground">Paste (Ctrl+V) or pick a picture. The amount, day and name fill in by themselves.</span>
                  </span>
                  {!uploading && <ImageIcon size={16} className="ml-auto text-muted-foreground shrink-0" />}
                </button>
              )}
            </div>
          )}

          {error && <p className="text-sm text-destructive" role="alert" data-test="money-error">{error}</p>}

          <button type="submit" disabled={saving || uploading} data-test="save-money"
            className={`w-full h-12 rounded-xl text-sm font-semibold disabled:opacity-60 flex items-center justify-center gap-2 ${toneBtn}`}>
            {saving && <Loader2 size={16} className="animate-spin" />}
            {saving ? "Saving…" : verb}
          </button>
        </div>
      </form>
    </div>
  );
}

function AccountChips({ label, accounts, value, onChange }: { label: string; accounts: MoneyAccount[]; value: string; onChange: (id: string) => void }) {
  return (
    <div>
      <p className="text-xs font-medium text-muted-foreground mb-2">{label}</p>
      <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
        {accounts.map((a) => {
          const Icon = accountIcon(a.kind);
          return (
            <button type="button" key={a.id} onClick={() => onChange(a.id)} aria-pressed={value === a.id}
              className={`min-h-10 px-3 rounded-xl border text-sm flex items-center gap-2 transition-colors ${value === a.id ? "bg-primary/15 border-primary text-primary font-medium" : "border-border text-foreground hover:bg-accent"}`}>
              <Icon size={15} className="shrink-0" /> {a.name}
            </button>
          );
        })}
      </div>
    </div>
  );
}
