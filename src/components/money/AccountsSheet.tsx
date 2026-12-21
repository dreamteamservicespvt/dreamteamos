import { useEffect, useRef, useState } from "react";
import { Archive, ArchiveRestore, Loader2, Pencil, Plus, X } from "lucide-react";
import { formatCurrency } from "@/utils/formatters";
import { ACCOUNT_KINDS, validateAccount, type AccountInput, type AccountKind, type BeforeOpening, type MoneyAccount } from "@/utils/moneyAccounts";
import { accountIcon, accountTint } from "@/components/money/accountStyle";

/**
 * "Money on Banks" — the team's accounts and what each holds today (2026-12-21). The first time it opens it suggests the
 * three the owner sketched (a company bank, Cash, a personal account) so setting up is three taps and three numbers.
 * An account is archived, never deleted: its name sits on every entry that went through it.
 */

const SUGGESTIONS: { name: string; kind: AccountKind; salesLand: boolean }[] = [
  { name: "DTS", kind: "bank", salesLand: true },
  { name: "Cash", kind: "cash", salesLand: false },
  { name: "Personal", kind: "personal", salesLand: false },
];

export default function AccountsSheet({ accounts, balances, before, startEditId, today, onSave, onArchive, onClose }: {
  accounts: MoneyAccount[];
  balances: Map<string, number>;
  /** Entries dated before each account's opening date (not in its balance). */
  before: Map<string, BeforeOpening>;
  /** Open straight on this account's edit form (from the page's "set the balance" hint). */
  startEditId?: string;
  today: string;
  onSave: (input: AccountInput, existing?: MoneyAccount) => Promise<void>;
  onArchive: (account: MoneyAccount, archived: boolean) => Promise<void>;
  onClose: () => void;
}) {
  const [form, setForm] = useState<{ existing?: MoneyAccount; input: AccountInput } | null>(() => {
    const a = startEditId ? accounts.find((x) => x.id === startEditId) : undefined;
    return a ? { existing: a, input: { name: a.name, kind: a.kind, openingBalance: a.openingBalance, openingDate: a.openingDate, salesLand: a.salesLand } } : null;
  });
  const live = accounts.filter((a) => !a.archived);
  const archived = accounts.filter((a) => a.archived);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") (form ? setForm(null) : onClose()); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [form, onClose]);

  const blank = (over: Partial<AccountInput> = {}): AccountInput => ({
    name: "", kind: "bank", openingBalance: 0, openingDate: today, salesLand: live.every((a) => !a.salesLand) && accounts.length === 0, ...over,
  });

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="accounts-title"
        className="w-full sm:max-w-md bg-card border border-border rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[94dvh] overflow-y-auto overscroll-contain">
        <div className="sm:hidden mx-auto mt-2 h-1 w-10 rounded-full bg-border" />
        <div className="px-5 pt-3 pb-2 flex items-center justify-between">
          <h2 id="accounts-title" className="font-display font-semibold text-foreground">Accounts</h2>
          <button onClick={onClose} aria-label="Close" className="w-10 h-10 -mr-2 flex items-center justify-center text-muted-foreground hover:text-foreground"><X size={18} /></button>
        </div>

        {form ? (
          <AccountForm key={form.existing?.id ?? "new"} initial={form.input} existing={form.existing} all={accounts} today={today} before={form.existing ? before.get(form.existing.id) : undefined}
            onCancel={() => setForm(null)} onArchive={onArchive} onSave={async (input) => { await onSave(input, form.existing); setForm(null); }} />
        ) : (
          <div className="px-5 pb-5 space-y-3">
            <p className="text-xs text-muted-foreground">Where the company's money is. Type what each holds today; from then on every entry, sale and salary moves it.</p>

            {live.length === 0 && (
              <div className="rounded-xl border border-dashed border-primary/40 bg-primary/5 p-3 space-y-2">
                <p className="text-sm text-foreground font-medium">Start with these</p>
                <div className="flex flex-wrap gap-2">
                  {SUGGESTIONS.map((s) => (
                    <button key={s.name} onClick={() => setForm({ input: blank(s) })} data-test={`suggest-${s.name}`}
                      className="h-10 px-3 rounded-xl border border-border bg-card text-sm text-foreground hover:bg-accent flex items-center gap-2">
                      <Plus size={14} /> {s.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <ul className="space-y-2">
              {live.map((a) => {
                const Icon = accountIcon(a.kind);
                return (
                  <li key={a.id} className="rounded-xl border border-border p-3 flex items-center gap-3">
                    <span className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${accountTint(a.kind)}`}><Icon size={18} /></span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-foreground truncate">{a.name}</p>
                      <p className="text-xs text-muted-foreground">{a.salesLand ? "Sales land here · " : ""}Opening {formatCurrency(a.openingBalance)} on {a.openingDate}</p>
                    </div>
                    <p className="font-mono text-sm font-semibold text-foreground shrink-0">{formatCurrency(balances.get(a.id) ?? a.openingBalance)}</p>
                    <button onClick={() => setForm({ existing: a, input: { name: a.name, kind: a.kind, openingBalance: a.openingBalance, openingDate: a.openingDate, salesLand: a.salesLand } })}
                      aria-label={`Edit ${a.name}`} className="w-10 h-10 shrink-0 rounded-md flex items-center justify-center text-muted-foreground hover:text-primary hover:bg-primary/10"><Pencil size={15} /></button>
                  </li>
                );
              })}
            </ul>

            {live.length > 0 && (
              <button onClick={() => setForm({ input: blank() })} data-test="add-account"
                className="w-full h-11 rounded-xl border border-dashed border-border text-sm text-foreground hover:bg-accent flex items-center justify-center gap-2">
                <Plus size={15} /> Add an account
              </button>
            )}

            {archived.length > 0 && (
              <div className="pt-2">
                <p className="text-xs font-medium text-muted-foreground mb-2">Archived</p>
                <ul className="space-y-1">
                  {archived.map((a) => (
                    <li key={a.id} className="flex items-center gap-2 text-sm text-muted-foreground">
                      <span className="flex-1 truncate">{a.name}</span>
                      <button onClick={() => void onArchive(a, false)} className="h-9 px-2 rounded-md hover:bg-accent flex items-center gap-1 text-xs"><ArchiveRestore size={14} /> Restore</button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );

}

function AccountForm({ initial, existing, all, today: day, before, onCancel, onSave: save, onArchive }: {
  initial: AccountInput; existing?: MoneyAccount; all: MoneyAccount[]; today: string; before?: BeforeOpening; onCancel: () => void; onSave: (input: AccountInput) => Promise<void>;
  onArchive: (account: MoneyAccount, archived: boolean) => Promise<void>;
}) {
  const [name, setName] = useState(initial.name);
  const [kind, setKind] = useState<AccountKind>(initial.kind);
  const [opening, setOpening] = useState(initial.openingBalance ? String(initial.openingBalance) : "");
  const [openingDate, setOpeningDate] = useState(initial.openingDate);
  const [salesLand, setSalesLand] = useState(initial.salesLand);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (busy.current) return;
    const input: AccountInput = { name, kind, openingBalance: opening.trim() === "" ? 0 : Number(opening), openingDate, salesLand };
    const problem = validateAccount(input, day, all, existing?.id);
    if (problem) { setError(problem); return; }
    busy.current = true; setSaving(true); setError(null);
    try { await save(input); }
    catch (e) { setError(e instanceof Error && e.message ? e.message : "Could not save. Check the connection and try again."); }
    finally { busy.current = false; setSaving(false); }
  };

  return (
    <form onSubmit={submit} noValidate className="px-5 pb-5 space-y-4">
      <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Account name (e.g. DTS, Cash, Srinu)" aria-label="Account name" autoFocus
        className="w-full h-12 px-3 rounded-xl bg-background border border-border text-sm text-foreground placeholder:text-muted-foreground" />
      <div className="grid grid-cols-3 gap-2" role="group" aria-label="Type">
        {ACCOUNT_KINDS.map((k) => {
          const Icon = accountIcon(k.key);
          return (
            <button type="button" key={k.key} onClick={() => setKind(k.key)} aria-pressed={kind === k.key}
              className={`h-11 rounded-xl border text-sm flex items-center justify-center gap-2 ${kind === k.key ? "bg-primary/15 border-primary text-primary font-medium" : "border-border text-muted-foreground hover:bg-accent"}`}>
              <Icon size={15} /> {k.label}
            </button>
          );
        })}
      </div>
      <div>
        <p className="text-xs font-medium text-muted-foreground mb-2">It holds today</p>
        <div className="flex items-baseline gap-1 rounded-xl bg-accent/40 px-4 py-3">
          <span className="text-lg font-semibold text-primary">₹</span>
          <input value={opening} onChange={(e) => setOpening(e.target.value.replace(/[^\d.-]/g, ""))} inputMode="decimal" placeholder="0" aria-label="Balance in rupees" data-test="opening-balance"
            className="flex-1 min-w-0 bg-transparent font-mono text-2xl font-bold text-foreground placeholder:text-muted-foreground/40 focus:outline-none" />
        </div>
        <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
          <span>As on</span>
          <input type="date" value={openingDate} max={day} onChange={(e) => e.target.value && setOpeningDate(e.target.value)} aria-label="Balance date"
            className="h-9 px-2 rounded-lg bg-background border border-border text-foreground" />
        </div>
        <p className="mt-1 text-xs text-muted-foreground">Only money after this day moves the balance, so nothing is counted twice.</p>
        {before && before.count > 0 && before.earliest && openingDate > before.earliest && (
          <div className="mt-3 rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs text-foreground" data-test="before-opening-note">
            <p><strong>{before.count} earlier {before.count === 1 ? "entry" : "entries"}</strong> ({formatCurrency(before.income)} in, {formatCurrency(before.expense)} out, from {before.earliest}) are dated before {openingDate}, so this balance does not count them.</p>
            <button type="button" data-test="count-past" onClick={() => { setOpeningDate(before.earliest); setOpening(""); }}
              className="mt-2 h-9 px-3 rounded-lg border border-warning/50 text-foreground font-medium hover:bg-warning/20">Count them too: start from {before.earliest} at ₹0</button>
          </div>
        )}
      </div>
      <label className="flex items-start gap-3 rounded-xl border border-border p-3 cursor-pointer">
        <input type="checkbox" checked={salesLand} onChange={(e) => setSalesLand(e.target.checked)} className="mt-0.5 h-5 w-5 accent-primary" />
        <span className="text-sm">
          <span className="block font-medium text-foreground">Sales land here</span>
          <span className="block text-xs text-muted-foreground">Approved sales come in to this account by themselves, and Payroll's salaries go out of it.</span>
        </span>
      </label>
      {error && <p className="text-sm text-destructive" role="alert" data-test="account-error">{error}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={onCancel} className="h-12 px-4 rounded-xl border border-border text-sm text-foreground hover:bg-accent">Back</button>
        <button type="submit" disabled={saving} data-test="save-account" className="flex-1 h-12 rounded-xl bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-60 flex items-center justify-center gap-2">
          {saving && <Loader2 size={16} className="animate-spin" />} {existing ? "Save account" : "Add account"}
        </button>
      </div>
      {existing && (
        <button type="button" onClick={async () => { await onArchive(existing, true); onCancel(); }}
          className="w-full h-10 text-xs text-muted-foreground hover:text-destructive flex items-center justify-center gap-1"><Archive size={13} /> Archive this account</button>
      )}
    </form>
  );
}
