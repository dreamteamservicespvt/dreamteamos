import { useEffect, useRef, useState } from "react";
import { ChevronRight, CircleAlert, LoaderCircle, Plus } from "lucide-react";
import MoneySheet from "@/components/money/MoneySheet";
import { AmountField, DateField, Rupees, Segmented } from "@/components/money/parts";
import { emsOf, fitVars, shortDay } from "@/components/money/screen";
import { accountIcon, accountSkins, skinVars, type AccountSkin } from "@/components/money/accountStyle";
import { formatMoney } from "@/utils/formatters";
import { ACCOUNT_KINDS, validateAccount, type AccountInput, type AccountKind, type MoneyAccount } from "@/utils/moneyAccounts";

/**
 * The accounts and what each holds. The first time it suggests the three the owner sketched (a company bank, Cash, a personal
 * account), so setting up is three taps and three numbers. Editing one is a step inside the same sheet, with the card itself on
 * top changing as it is typed. An account is archived, never deleted: its name sits on every entry that went through it.
 */

const SUGGESTIONS: { name: string; kind: AccountKind; salesLand: boolean }[] = [
  { name: "DTS", kind: "bank", salesLand: true },
  { name: "Cash", kind: "cash", salesLand: false },
  { name: "Personal", kind: "personal", salesLand: false },
];

const NEW = "new";
interface Draft { existing?: MoneyAccount; initial: AccountInput; name: string; kind: AccountKind; opening: string; openingDate: string; salesLand: boolean }

/**
 * The day the count starts from. A new balance on an existing account starts it again from today: what the owner types is what it
 * holds NOW, and the days between the old opening date and today are not replayed (owner 2026-12-21: "from that time onward").
 */
const typedBalance = (d: Draft) => (d.opening.trim() === "" ? 0 : Number(d.opening));
const countsFrom = (d: Draft, today: string) => (d.existing && typedBalance(d) !== d.initial.openingBalance && d.openingDate === d.initial.openingDate ? today : d.openingDate);

const draftOf = (initial: AccountInput, existing?: MoneyAccount): Draft => ({
  existing, initial, name: initial.name, kind: initial.kind, opening: initial.openingBalance ? String(initial.openingBalance) : "", openingDate: initial.openingDate, salesLand: initial.salesLand,
});
const draftOfAccount = (a: MoneyAccount) => draftOf({ name: a.name, kind: a.kind, openingBalance: a.openingBalance, openingDate: a.openingDate, salesLand: a.salesLand }, a);

export default function AccountsSheet({ accounts, balances, startEditId, today, onSave, onArchive, onClose }: {
  /** Every account, archived ones too. */
  accounts: MoneyAccount[];
  balances: Map<string, number>;
  /** Open straight on this account's edit form (from the page's "set the balance" hint). */
  startEditId?: string;
  today: string;
  /** Gives back the id of the account it saved. */
  onSave: (input: AccountInput, existing?: MoneyAccount) => Promise<string>;
  onArchive: (account: MoneyAccount, archived: boolean) => Promise<void>;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Draft | null>(() => { const a = accounts.find((x) => x.id === startEditId); return a ? draftOfAccount(a) : null; });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** The account just saved or restored: its row lights up. A message over the sheet would cover the very list that shows it. */
  const [changed, setChanged] = useState<string | null>(null);
  const busy = useRef(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const balanceRef = useRef<HTMLInputElement>(null);
  // The first screen comes in with the sheet; every step after it slides, forward from the right and back from the left.
  const stepped = useRef(false);
  const live = accounts.filter((a) => !a.archived);
  const archived = accounts.filter((a) => a.archived);

  const open = (d: Draft | null, saved: string | null = null) => { stepped.current = true; setDraft(d); setError(null); setChanged(saved); };
  const change = (part: Partial<Draft>) => { setDraft((d) => d && { ...d, ...part }); setError(null); };
  const blank = (over: Partial<AccountInput> = {}): AccountInput => ({
    name: "", kind: "bank", openingBalance: 0, openingDate: today, salesLand: live.every((a) => !a.salesLand) && accounts.length === 0, ...over,
  });

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!draft || busy.current) return;
    const { existing } = draft;
    const input: AccountInput = { name: draft.name, kind: draft.kind, openingBalance: typedBalance(draft), openingDate: countsFrom(draft, today), salesLand: draft.salesLand };
    const problem = validateAccount(input, today, accounts, existing?.id);
    if (problem) { setError(problem); return; }
    busy.current = true; setSaving(true); setError(null);
    try { open(null, await onSave(input, existing)); }
    catch (e) { setError(e instanceof Error && e.message ? e.message : "Could not save. Check the connection and try again."); }
    finally { busy.current = false; setSaving(false); }
  };

  return (
    <MoneySheet title={!draft ? "Accounts" : draft.existing ? "Edit account" : "New account"} onClose={onClose} onBack={draft ? () => open(null) : undefined} locked={saving} onSubmit={submit}
      focusRef={draft?.name ? balanceRef : nameRef}
      footer={draft && (
        <>
          {error && <p className="mn-error" role="alert" data-test="account-error"><CircleAlert size={17} strokeWidth={2.3} aria-hidden="true" /><span>{error}</span></p>}
          <button type="submit" className="mn-btn is-big is-solid" disabled={saving} data-test="save-account">
            {saving && <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />}{saving ? "Saving…" : draft.existing ? "Save" : "Add account"}
          </button>
        </>
      )}>
      {draft ? (
        <AccountForm key={draft.existing?.id ?? NEW} slide={stepped.current} draft={draft} change={change} today={today} skin={skinFor(draft, accounts, today)} now={draft.existing && balances.get(draft.existing.id)} nameRef={nameRef} balanceRef={balanceRef}
          onArchive={draft.existing && (async () => { await onArchive(draft.existing!, true); open(null); })} />
      ) : (
        <div className="mn-step" data-from={stepped.current ? "left" : undefined}>
          <p className="mn-tip is-lead">Type what each account holds today. From then on every sale, salary and entry moves it.</p>
          {live.length === 0 ? (
            <div className="mn-block">
              <p className="mn-cap">Start with these</p>
              <div className="mn-group">
                {SUGGESTIONS.map((s) => (
                  <button type="button" key={s.name} className="mn-acct" onClick={() => open(draftOf(blank(s)))} data-test={`suggest-${s.name}`}>
                    <AccountBadge kind={s.kind} skin={skinFor(draftOf(blank(s)), accounts, today)} />
                    <div><b>{s.name}</b><small>{ACCOUNT_KINDS.find((k) => k.key === s.kind)?.label}{s.salesLand && " · sales come here"}</small></div>
                    <Plus size={19} strokeWidth={2.4} color="var(--mn-tint)" aria-hidden="true" />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="mn-block mn-group" data-long={live.some((a) => formatMoney(balances.get(a.id) ?? a.openingBalance).length > 10) || undefined}>
              {live.map((a) => (
                <button type="button" key={a.id} className="mn-acct" data-fresh={a.id === changed || undefined} onClick={() => open(draftOfAccount(a))} aria-label={`Edit ${a.name}`}>
                  <AccountBadge kind={a.kind} skin={accountSkins(accounts).get(a.id)} />
                  <div><b><span className="mn-cut">{a.name}</span>{a.salesLand && <span className="mn-auto">Sales</span>}</b><small>Since {shortDay(a.openingDate)}</small></div>
                  <span className="mn-num"><Rupees value={balances.get(a.id) ?? a.openingBalance} /></span>
                  <ChevronRight size={16} strokeWidth={2.4} color="var(--mn-ink3)" aria-hidden="true" />
                </button>
              ))}
              <button type="button" className="mn-acct is-add" onClick={() => open(draftOf(blank()))} data-test="add-account"><Plus size={20} strokeWidth={2.3} aria-hidden="true" /> Add an account</button>
            </div>
          )}
          {archived.length > 0 && (
            <div className="mn-block">
              <p className="mn-cap">Archived</p>
              <div className="mn-group">
                {archived.map((a) => (
                  <div key={a.id} className="mn-field"><span className="mn-cut">{a.name}</span><button type="button" className="mn-link" onClick={() => { setChanged(a.id); void onArchive(a, false); }} aria-label={`Restore ${a.name}`}>Restore</button></div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </MoneySheet>
  );
}

/** The card this account has, or will have once it is saved, so the preview is the card the wallet will show. */
function skinFor({ existing, kind }: Pick<Draft, "existing" | "kind">, accounts: MoneyAccount[], today: string): AccountSkin | undefined {
  const id = existing?.id ?? NEW;
  const card: MoneyAccount = existing
    ? { ...existing, kind }
    : { id: NEW, name: "", kind, openingBalance: 0, openingDate: today, salesLand: false, archived: false, order: accounts.reduce((m, a) => Math.max(m, a.order), 0) + 1 };
  return accountSkins([...accounts.filter((a) => a.id !== id), card]).get(id);
}

function AccountBadge({ kind, skin }: { kind: AccountKind; skin: AccountSkin | undefined }) {
  const Icon = accountIcon(kind);
  return <span className="mn-swatch is-big" style={skinVars(skin)} aria-hidden="true"><Icon size={17} /></span>;
}

function AccountForm({ slide, draft, change, today, skin, now, nameRef, balanceRef, onArchive }: {
  slide: boolean; draft: Draft; change: (part: Partial<Draft>) => void; today: string; skin: AccountSkin | undefined;
  /** What an existing account holds by the app's count: the card shows it until another balance is typed. */
  now?: number;
  nameRef: React.RefObject<HTMLInputElement>; balanceRef: React.RefObject<HTMLInputElement>; onArchive?: () => void;
}) {
  const Icon = accountIcon(draft.kind);
  const typed = Number(draft.opening) || 0;
  const untouched = !!draft.existing && typed === draft.initial.openingBalance && draft.openingDate === draft.initial.openingDate;
  const balance = untouched ? now ?? typed : typed;
  const from = countsFrom(draft, today);
  // On a computer only, like the sheet itself: a phone's keyboard would cover the form before it is read.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (window.matchMedia?.("(min-width: 640px)").matches) (draft.name ? balanceRef : nameRef).current?.focus(); }, []);
  return (
    <div className="mn-step" data-from={slide ? "right" : undefined}>
      <div className="mn-acc is-preview" style={skinVars(skin)} aria-hidden="true">
        <span className="mn-acc-name"><Icon size={19} /><span>{draft.name.trim() || "Account name"}</span></span>
        <span className="mn-acc-bal" style={fitVars(emsOf(formatMoney(balance), 0.6))}><Rupees value={balance} /></span>
      </div>

      <div className="mn-block"><Segmented label="Type" value={draft.kind} onChange={(kind) => change({ kind })} options={ACCOUNT_KINDS} /></div>

      <div className="mn-block mn-group">
        <label className="mn-field"><span>Name</span><input ref={nameRef} value={draft.name} onChange={(e) => change({ name: e.target.value })} maxLength={40} placeholder="DTS, Cash, Srinu …" aria-label="Account name" autoComplete="off" /></label>
        <div className="mn-field"><span>{from === today ? "It holds today" : `It held on ${shortDay(from)}`}</span><AmountField row value={draft.opening} onChange={(opening) => change({ opening })} label="Balance in rupees" inputRef={balanceRef} test="opening-balance" allowMinus /></div>
        <div className="mn-field"><span>Counted from</span>
          <DateField value={from} max={today} label="Balance date" onChange={(openingDate) => change({ openingDate })}>{from === today ? "Today" : shortDay(from)}</DateField>
        </div>
      </div>
      <p className="mn-tip">{untouched ? "Not what the account really holds? Type today's balance, and the count starts again from today." : "Sales, entries and salaries from this day on move the balance. Anything older is left out."}</p>

      <div className="mn-block mn-group">
        <label className="mn-field is-tall">
          <span>Sales come here<small>Approved sales come in by themselves, and the salaries Payroll pays go out.</small></span>
          <input type="checkbox" role="switch" className="mn-switch" checked={draft.salesLand} onChange={(e) => change({ salesLand: e.target.checked })} />
        </label>
      </div>

      {onArchive && (
        <>
          <div className="mn-block mn-group"><button type="button" className="mn-acct is-add is-danger" onClick={onArchive}>Archive this account</button></div>
          <p className="mn-tip">It leaves the total. Its entries stay, and you can restore it here.</p>
        </>
      )}
    </div>
  );
}
