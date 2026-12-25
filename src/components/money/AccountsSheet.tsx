import { useEffect, useRef, useState } from "react";
import { ChevronRight, CircleAlert, LoaderCircle, Plus } from "lucide-react";
import { AccountPreview } from "@/components/money/AccountTiles";
import MoneySheet from "@/components/money/MoneySheet";
import { AccountBadge, AmountField, DateField, Rupees, Segmented } from "@/components/money/parts";
import { shortDay } from "@/components/money/screen";
import { accountSkins, type AccountSkin } from "@/components/money/accountStyle";
import { formatMoney } from "@/utils/formatters";
import { ACCOUNT_KINDS, bookStart, cashAccountOf, validateAccount, type AccountInput, type AccountKind, type MoneyAccount } from "@/utils/moneyAccounts";
import { whyNotSaved } from "@/utils/moneyBook";
import { whyNoLimit } from "@/utils/moneyLimits";

/**
 * The accounts and what each holds (the first ones are typed together, on `StartSheet`). Editing one is a step inside the same sheet,
 * with the card itself on top changing as it is typed. An account is archived, never deleted: its name sits on every entry that went
 * through it.
 */

const NEW = "new";
interface Draft {
  existing?: MoneyAccount; initial: AccountInput; name: string; kind: AccountKind; openingDate: string; salesLand: boolean;
  opening: string;
  /** Somebody typed in the amount. The same number again is an answer too: it holds that much NOW. */
  touched?: boolean;
  /** "Tell me below": what is typed there; saved only when it was changed. */
  low: string; lowTouched?: boolean;
}

const hasAmount = (d: Draft) => /\d/.test(d.opening);
const typedBalance = (d: Draft) => (hasAmount(d) ? Number(d.opening) : 0);
/** A balance was typed. A field that was emptied says nothing, so the account keeps the balance it has. */
const isTyped = (d: Draft) => !!d.touched && hasAmount(d);
/**
 * The day the balance is for. A new one on an existing account is what it holds NOW, and the days between the old one and today
 * are not replayed on top of it (owner 2026-12-21: "from that time onward").
 */
const countsFrom = (d: Draft, today: string) => (d.existing && isTyped(d) && d.openingDate === d.initial.openingDate ? today : d.openingDate);
/** Only the name, the type or the sales mark was changed: the balance stays what it is, also when money moves while the form is open. */
const sameBalance = (d: Draft) => !!d.existing && !isTyped(d) && d.openingDate === d.initial.openingDate;

const draftOf = (initial: AccountInput, existing?: MoneyAccount): Draft => ({
  existing, initial, name: initial.name, kind: initial.kind, opening: initial.openingBalance ? String(initial.openingBalance) : "", openingDate: initial.openingDate, salesLand: initial.salesLand,
  low: existing?.lowAt ? String(existing.lowAt) : "",
});

export default function AccountsSheet({ accounts, balances, startEditId, today, onTypeAll, onSave, onArchive, onClose }: {
  /** Every account, archived ones too. */
  accounts: MoneyAccount[];
  balances: Map<string, number>;
  /** Open straight on this account's edit form (from the page's "set the balance" hint). */
  startEditId?: string;
  today: string;
  /** Every balance at once, on its own sheet. */
  onTypeAll: () => void;
  /** Gives back the id of the account it saved. */
  onSave: (input: AccountInput, existing?: MoneyAccount) => Promise<string>;
  onArchive: (account: MoneyAccount, archived: boolean) => Promise<void>;
  onClose: () => void;
}) {
  // On the day it was typed the form shows what the account holds now; any later day the number that was typed.
  const draftOfAccount = (a: MoneyAccount) =>
    draftOf({ name: a.name, kind: a.kind, openingBalance: a.openingDate === today ? balances.get(a.id) ?? a.openingBalance : a.openingBalance, openingDate: a.openingDate, salesLand: a.salesLand }, a);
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
    // As it is now: another admin may have changed it while the form was open, and what was not touched here is not put back (2026-12-23).
    const existing = draft.existing && (accounts.find((a) => a.id === draft.existing!.id) ?? draft.existing);
    const was = draft.initial;
    const openingDate = countsFrom(draft, today);
    if (existing && !hasAmount(draft) && openingDate !== existing.openingDate) { setError(`Type what it held as ${shortDay(openingDate)} began.`); return; }
    const input: AccountInput = {
      name: existing && draft.name === was.name ? existing.name : draft.name,
      kind: existing && draft.kind === was.kind ? existing.kind : draft.kind,
      salesLand: existing && draft.salesLand === was.salesLand ? existing.salesLand : draft.salesLand,
      ...(existing && sameBalance(draft)
        ? { openingBalance: existing.openingBalance, openingDate: existing.openingDate }
        : { openingBalance: typedBalance(draft), openingDate, asOfNow: openingDate === today && hasAmount(draft) }),
    };
    if (draft.lowTouched) input.lowAt = Number(draft.low) > 0 ? Number(draft.low) : null;
    const problem = validateAccount(input, today, accounts, existing?.id) ?? (input.lowAt ? whyNoLimit(input.lowAt) : null);
    if (problem) { setError(problem); return; }
    busy.current = true; setSaving(true); setError(null);
    try { open(null, await onSave(input, existing)); }
    catch (e) { setError(whyNotSaved(e)); }
    finally { busy.current = false; setSaving(false); }
  };

  const archive = async (a: MoneyAccount) => {
    // Without an account for them, no sale and no salary would be in the books any more, and nothing would say so.
    if (a.salesLand && live.some((x) => x.id !== a.id)) { setError("Sales come into this account. Open the account they should go to, switch on “Sales come here”, then archive this one."); return; }
    await onArchive(a, true);
    open(null);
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
        <AccountForm key={draft.existing?.id ?? NEW} slide={stepped.current} draft={draft} change={change} today={today} cash={cashAccountOf(accounts.filter((a) => a.id !== draft.existing?.id))} skin={skinFor(draft, accounts, today)} now={draft.existing && balances.get(draft.existing.id)} nameRef={nameRef} balanceRef={balanceRef}
          onArchive={draft.existing && (() => archive(accounts.find((a) => a.id === draft.existing!.id) ?? draft.existing!))} />
      ) : (
        <div className="mn-step" data-from={stepped.current ? "left" : undefined}>
          <p className="mn-tip is-lead">Type what each account holds today. From then on every sale, salary and entry moves it.</p>
          <div className="mn-block mn-group" data-long={live.some((a) => formatMoney(balances.get(a.id) ?? a.openingBalance).length > 10) || undefined}>
            {live.map((a) => (
              <button type="button" key={a.id} className="mn-acct" data-fresh={a.id === changed || undefined} onClick={() => open(draftOfAccount(a))} aria-label={`Edit ${a.name}`}>
                <AccountBadge kind={a.kind} skin={accountSkins(accounts).get(a.id)} />
                <div><b><span className="mn-cut">{a.name}</span>{a.salesLand && <span className="mn-auto">Sales</span>}</b><small>Since {shortDay(bookStart(a))}</small></div>
                <span className="mn-num"><Rupees value={balances.get(a.id) ?? a.openingBalance} /></span>
                <ChevronRight size={16} strokeWidth={2.4} color="var(--mn-ink3)" aria-hidden="true" />
              </button>
            ))}
            <button type="button" className="mn-acct is-add" onClick={() => open(draftOf(blank()))} data-test="add-account"><Plus size={20} strokeWidth={2.3} aria-hidden="true" /> Add an account</button>
          </div>
          {live.length > 1 && <p className="mn-tip">Do they hold something else now? <button type="button" className="mn-link" onClick={onTypeAll} data-test="type-all">Type all the balances again</button></p>}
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

/** The card this account has, or will have once it is saved, so the preview is the tile the page will show. */
function skinFor({ existing, kind }: Pick<Draft, "existing" | "kind">, accounts: MoneyAccount[], today: string): AccountSkin | undefined {
  const id = existing?.id ?? NEW;
  const card: MoneyAccount = existing
    ? { ...existing, kind }
    : { id: NEW, name: "", kind, openingBalance: 0, openingDate: today, salesLand: false, archived: false, order: accounts.reduce((m, a) => Math.max(m, a.order), 0) + 1 };
  return accountSkins([...accounts.filter((a) => a.id !== id), card]).get(id);
}

function AccountForm({ slide, draft, change, today, cash, skin, now, nameRef, balanceRef, onArchive }: {
  slide: boolean; draft: Draft; change: (part: Partial<Draft>) => void; today: string; skin: AccountSkin | undefined;
  /** The Cash account, when another one is it: sales paid in cash go there. */
  cash: MoneyAccount | null;
  /** What an existing account holds by the app's count: the card shows it until another balance is typed. */
  now?: number;
  nameRef: React.RefObject<HTMLInputElement>; balanceRef: React.RefObject<HTMLInputElement>; onArchive?: () => void;
}) {
  const typed = Number(draft.opening) || 0;
  const untouched = sameBalance(draft);
  const balance = untouched ? now ?? typed : typed;
  const from = countsFrom(draft, today);
  /** The day alone was changed: “It holds now” stands beside the amount then, and the number of an older day would be saved as today's. */
  const dated = (openingDate: string) => {
    const kept = openingDate === today && now !== undefined ? now : draft.initial.openingBalance;
    change({ openingDate, ...(draft.existing && !draft.touched ? { opening: kept ? String(kept) : "" } : {}) });
  };
  // On a computer only, like the sheet itself: a phone's keyboard would cover the form before it is read.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (window.matchMedia?.("(min-width: 640px)").matches) (draft.name ? balanceRef : nameRef).current?.focus(); }, []);
  return (
    <div className="mn-step" data-from={slide ? "right" : undefined}>
      <AccountPreview name={draft.name.trim() || "Account name"} kind={draft.kind} skin={skin} balance={balance} note={draft.salesLand ? "Sales come here" : ACCOUNT_KINDS.find((k) => k.key === draft.kind)?.label ?? ""} />

      <div className="mn-block"><Segmented label="Type" value={draft.kind} onChange={(kind) => change({ kind })} options={ACCOUNT_KINDS} /></div>

      <div className="mn-block mn-group">
        <label className="mn-field"><span>Name</span><input ref={nameRef} value={draft.name} onChange={(e) => change({ name: e.target.value })} maxLength={40} placeholder="DTS, Cash, Srinu …" aria-label="Account name" autoComplete="off" /></label>
        <div className="mn-field"><span>{from === today ? "It holds now" : `${untouched ? "Held on" : "Start of"} ${shortDay(from)}`}</span><AmountField row value={draft.opening} onChange={(opening) => change({ opening, touched: true })} label="Balance in rupees" inputRef={balanceRef} test="opening-balance" allowMinus /></div>
        <div className="mn-field"><span>Counted from</span>
          <DateField value={from} max={today} label="Balance date" onChange={dated}>{from === today ? "Today" : shortDay(from)}</DateField>
        </div>
      </div>
      <p className="mn-tip">{untouched ? "Not what the account really holds? Type what it holds now. The count goes on from that number, and the entries stay in the list."
        : `${draft.kind === "cash" ? "Sales paid in cash and the entries" : "Sales, entries and salaries"} ${from === today ? "from now" : "from this day"} on move the balance.${draft.existing ? "" : " Anything older is left out."}`}</p>

      <div className="mn-block mn-group">
        <label className="mn-field is-tall">
          <span>Sales come here<small>Approved sales come in by themselves{cash && draft.kind !== "cash" ? ` (cash ones go to ${cash.name})` : ""}, and the salaries and incentives paid go out.</small></span>
          <input type="checkbox" role="switch" className="mn-switch" checked={draft.salesLand} onChange={(e) => change({ salesLand: e.target.checked })} />
        </label>
        <div className="mn-field is-tall">
          <span>Tell me below<small>The phones ring when it holds less than this. Empty: never.</small></span>
          <AmountField row value={draft.low} onChange={(low) => change({ low, lowTouched: true })} label="Tell me when it holds less than" test="account-low" />
        </div>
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
