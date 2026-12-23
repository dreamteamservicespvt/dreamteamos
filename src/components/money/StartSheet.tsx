import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CircleAlert, LoaderCircle, Plus } from "lucide-react";
import MoneySheet from "@/components/money/MoneySheet";
import { AccountBadge, AmountField, Rupees, Segmented } from "@/components/money/parts";
import { accountSkins } from "@/components/money/accountStyle";
import { emsOf, fitVars } from "@/components/money/screen";
import { holdUpdates } from "@/services/appUpdate";
import { formatMoney } from "@/utils/formatters";
import { ACCOUNT_KINDS, validateAccount, type AccountEdit, type AccountKind, type MoneyAccount } from "@/utils/moneyAccounts";
import { whyNotSaved } from "@/utils/moneyBook";

/**
 * What every account holds right now, on ONE sheet: the moment the books begin (owner 2026-12-22: "from when we first type how much is in
 * the bank, we are using it; take it automatically from then"). The bank, the cash box and a personal account stand ready: three numbers
 * and one tap, instead of three forms. Later it is the same sheet with the accounts there are, to type all the balances again.
 *
 * A blank amount is an account left alone. A typed ₹0 is an answer: an empty cash box.
 *
 * The first time in the app it is no sheet but the last screen of the welcome (`frame`): Nidhi asks, and the rows, the total and the button are the same.
 */

/** A whole screen round the rows (`MoneyApp`). Without `text` she says it. */
export type StartFrame = (parts: { title: string; text?: string; children: React.ReactNode; foot: React.ReactNode; row: React.ReactNode }) => React.ReactNode;

interface Row { id: string; existing?: MoneyAccount; name: string; kind: AccountKind; amount: string; /** Added here by hand, so its kind is asked. */ extra?: boolean }

/** Their ids are the same on every phone: two people who start the count in the same minute make one set of accounts, not two. */
const FIRST: Row[] = [
  { id: "bank", name: "DTS bank", kind: "bank", amount: "" },
  { id: "cash", name: "Cash", kind: "cash", amount: "" },
  { id: "personal", name: "Personal", kind: "personal", amount: "" },
];
const rowsOf = (accounts: MoneyAccount[]): Row[] => accounts.map((a) => ({ id: a.id, existing: a, name: a.name, kind: a.kind, amount: "" }));

export default function StartSheet({ accounts, balances, today, newId, frame, shut = false, onSave, onClose }: {
  /** Every account, archived ones too (a new name may not repeat theirs). */
  accounts: MoneyAccount[];
  /** What the app says each holds. */
  balances: Map<string, number>;
  today: string;
  newId: () => string;
  frame?: StartFrame;
  /** With `frame`: the app is locked. Nothing of it is seen, and what was typed stays: who looks a balance up in the bank's app comes back to the lock. */
  shut?: boolean;
  onSave: (edits: AccountEdit[]) => Promise<void>;
  onClose: () => void;
}) {
  const live = useMemo(() => accounts.filter((a) => !a.archived), [accounts]);
  const starting = live.length === 0;
  const [rows, setRows] = useState<Row[]>(() => (starting ? FIRST.map((r) => (accounts.length === 0 ? r : { ...r, id: newId() })) : rowsOf(live)));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const first = useRef<HTMLInputElement>(null);
  /** Somebody else has started the count while this sheet was open: it goes on with the accounts there are now, not with a second set. */
  const [overtaken, setOvertaken] = useState(false);
  const began = useRef(starting);
  useEffect(() => {
    if (!began.current || starting || busy.current) return;
    began.current = false;
    setRows(rowsOf(live)); setError(null); setOvertaken(true);
  }, [starting, live, saving]);

  const change = (id: string, part: Partial<Row>) => { setRows((all) => all.map((r) => (r.id === id ? { ...r, ...part } : r))); setError(null); };
  const typed = (r: Row) => r.amount.trim() !== "" && r.amount !== "-";
  const begun = rows.some(typed);
  useEffect(() => (begun ? holdUpdates() : undefined), [begun]); // nor does a new version of the app load itself meanwhile
  /** Where approved sales go: the account marked for it; at the start the first bank that got a balance, else the first personal account. */
  const marked = live.find((a) => a.salesLand)?.id;
  const bankFirst = (list: Row[]) => (list.find((r) => r.kind === "bank") ?? list.find((r) => r.kind === "personal"))?.id;
  const salesId = marked ?? bankFirst(rows.filter(typed)) ?? bankFirst(rows);

  const skins = useMemo(() => accountSkins([
    ...accounts,
    ...rows.filter((r) => !r.existing).map((r, i): MoneyAccount => ({ id: r.id, name: r.name, kind: r.kind, openingBalance: 0, openingDate: today, salesLand: false, archived: false, order: 1000 + i })),
  ]), [accounts, rows, today]);
  const together = Math.round(rows.reduce((sum, r) => sum + (typed(r) ? Number(r.amount) || 0 : r.existing ? balances.get(r.id) ?? 0 : 0), 0) * 100) / 100;

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (busy.current) return;
    const edits = rows.filter(typed).map((r): AccountEdit => {
      const existing = r.existing && (accounts.find((a) => a.id === r.id) ?? r.existing);
      const { name, kind, salesLand } = existing ?? { name: r.name, kind: r.kind, salesLand: r.id === salesId };
      return { id: r.id, existing, input: { name, kind, salesLand, openingBalance: Number(r.amount), openingDate: today, asOfNow: true } };
    });
    if (edits.length === 0) { setError("Type what at least one account holds."); return; }
    const names = [...accounts.filter((a) => !edits.some((e) => e.id === a.id)), ...edits.map((e) => ({ id: e.id, name: e.input.name }))];
    for (const e of edits) {
      const problem = validateAccount(e.input, today, names, e.id);
      if (problem) { setError(e.input.name.trim() && edits.length > 1 ? `${e.input.name.trim()}: ${problem}` : problem); return; }
    }
    busy.current = true; setSaving(true); setError(null);
    try { await onSave(edits); }
    catch (e) { setError(whyNotSaved(e)); }
    finally { busy.current = false; setSaving(false); }
  };

  const foot = (
    <>
      {error && <p className="mn-error" role="alert" data-test="start-error"><CircleAlert size={17} strokeWidth={2.3} aria-hidden="true" /><span>{error}</span></p>}
      <p className="mn-sum" data-test="start-total"><span>Total</span><b className="mn-num" style={fitVars(emsOf(formatMoney(together)))}><Rupees value={together} /></b></p>
      <button type="submit" className="mn-btn is-big is-solid" disabled={saving} data-test="save-start">
        {saving && <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />}{saving ? "Saving…" : starting ? "Start counting" : "Save"}
      </button>
    </>
  );
  const late = overtaken ? "Somebody else has typed the balances just now. Type one again only where it is wrong." : undefined;
  const list = (
    <>
      <div className="mn-block mn-group">
        {rows.map((r, i) => (
          <div key={r.id} className="mn-open" data-extra={r.extra || undefined}>
            <AccountBadge kind={r.kind} skin={skins.get(r.id)} />
            <div>
              {r.existing ? <b className="mn-cut">{r.name}</b>
                : <input value={r.name} onChange={(e) => change(r.id, { name: e.target.value })} maxLength={40} placeholder="Name" aria-label={`Name of account ${i + 1}`} autoComplete="off" data-test={`start-name-${i}`} autoFocus={r.extra} />}
              <small>{r.existing ? `The app says ${formatMoney(balances.get(r.id) ?? 0)}` : r.id === salesId ? "Sales come here" : r.kind === "cash" ? "Cash in hand" : r.kind === "bank" ? "Bank" : "Personal account"}</small>
            </div>
            <AmountField row value={r.amount} onChange={(amount) => change(r.id, { amount })} label={`What ${r.name.trim() || "this account"} holds, in rupees`} inputRef={i === 0 ? first : undefined} test={`start-amount-${i}`} allowMinus={r.kind !== "cash"} />
            {r.extra && <Segmented label="Type" value={r.kind} onChange={(kind) => change(r.id, { kind })} options={ACCOUNT_KINDS} />}
          </div>
        ))}
        <button type="button" className="mn-acct is-add" data-test="start-more"
          onClick={() => { setRows((all) => [...all, { id: newId(), name: "", kind: "bank", amount: "", extra: true }]); setError(null); }}>
          <Plus size={20} strokeWidth={2.3} aria-hidden="true" /> Another account
        </button>
      </div>
      <p className="mn-tip">{starting ? "Leave empty what you do not use. Old payments are not counted." : "The count goes on from what you type. The entries stay in the list."}</p>
    </>
  );

  if (frame) {
    return shut ? null : createPortal(
      <form noValidate onSubmit={submit}>
        {frame({
          title: "Start with what you have", text: late, children: list, foot,
          row: <button type="button" className="mn-link" onClick={onClose} disabled={saving} data-test="start-later">Not now</button>,
        })}
      </form>, document.body);
  }
  return (
    <MoneySheet title={starting ? "Start with what you have" : "Type the balances"} onClose={onClose} locked={saving} onSubmit={submit} focusRef={first} footer={foot}>
      <p className="mn-tip is-lead" data-test={overtaken ? "overtaken" : undefined}>{late ?? (starting ? "Type how much is in the bank and in your hand now. After that the app counts by itself."
        : "Type how much each one has now. Leave a row empty to keep it as it is.")}</p>
      {list}
    </MoneySheet>
  );
}
