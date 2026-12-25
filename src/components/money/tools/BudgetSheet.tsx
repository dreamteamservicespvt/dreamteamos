import { Fragment, useRef, useState } from "react";
import { ChevronRight, CircleAlert, Plus } from "lucide-react";
import MoneySheet from "@/components/money/MoneySheet";
import { shortCategory } from "@/components/money/categoryStyle";
import { AmountField, CategoryTile } from "@/components/money/parts";
import { emsOf, fitVars } from "@/components/money/screen";
import { formatMoney } from "@/utils/formatters";
import { whyNotSaved } from "@/utils/moneyBook";
import { budgetWords, whyNoLimit, type BudgetRow } from "@/utils/moneyLimits";

/** What each kind of expense may cost in one pay month, and how much of it is gone. It stops nobody; at 80 % and at the end the phones say so. */
export default function BudgetSheet({ rows, period, categories, before, canEdit, onSave, onClose }: {
  rows: BudgetRow[];
  /** "10 Dec – 09 Jan 2027". */
  period: string;
  categories: string[];
  /** What went out for it in the pay month before: something to go by. */
  before: (category: string) => number;
  canEdit: boolean;
  onSave: (category: string, limit: number | null) => Promise<void>;
  onClose: () => void;
}) {
  const [step, setStep] = useState<"list" | "choose" | "edit">("list");
  const [category, setCategory] = useState(""), [typed, setTyped] = useState("");
  const [error, setError] = useState(""), [saving, setSaving] = useState(false);
  const stepped = useRef(false), field = useRef<HTMLInputElement>(null);
  const go = (to: typeof step) => { stepped.current = true; setError(""); setStep(to); };
  const edit = (name: string, limit?: number) => { setCategory(name); setTyped(limit ? String(limit) : ""); go("edit"); };
  const has = rows.find((r) => r.category === category);
  const free = categories.filter((c) => !rows.some((r) => r.category === c));
  const all = rows.reduce((n, r) => n + r.limit * 100, 0) / 100, spent = rows.reduce((n, r) => n + r.spent * 100, 0) / 100, left = Math.round((all - spent) * 100) / 100;
  const put = async (limit: number | null) => {
    const problem = limit === null ? null : whyNoLimit(limit);
    if (problem) { setError(problem); return; }
    setSaving(true); setError("");
    try { await onSave(category, limit); go("list"); } catch (e) { setError(whyNotSaved(e)); } finally { setSaving(false); }
  };
  const last = category ? before(category) : 0;
  const figure = formatMoney(Math.abs(left));

  return (
    <MoneySheet title={step === "list" ? "Budget" : step === "choose" ? "Budget for what?" : shortCategory(category)} onClose={onClose} onBack={step === "list" ? undefined : () => go(step === "edit" && !has ? "choose" : "list")} locked={saving} focusRef={field}
      onSubmit={step === "edit" ? (e) => { e.preventDefault(); if (!saving) void put(Number(typed)); } : undefined}
      footer={step === "edit" ? <>
        {error && <p className="mn-error" role="alert" data-test="budget-error"><CircleAlert size={17} strokeWidth={2.3} aria-hidden="true" /><span>{error}</span></p>}
        <button type="submit" className="mn-btn is-big is-solid" disabled={saving} data-test="budget-save">{saving ? "Saving…" : "Save"}</button>
      </> : undefined}>
      <div className="mn-step" key={step} data-from={!stepped.current ? undefined : step === "list" ? "left" : "right"}>
        {step === "list" && <>
          {rows.length > 0 ? <>
            <div className="mt-top" style={fitVars(emsOf(figure))}>
              <small>{left < 0 ? "Over the budgets" : "Left to spend"} · {period}</small>
              <b className="mn-num" data-warn={left < 0 || undefined}>{figure}</b>
              <dl><div><dt>Spent</dt><dd className="mn-num">{formatMoney(spent)}</dd></div><div><dt>All budgets</dt><dd className="mn-num">{formatMoney(all)}</dd></div></dl>
            </div>
            <ul className="mt-rows mn-block">
              {rows.map((r) => {
                const inside = <>
                  <CategoryTile category={r.category} size="small" />
                  <span className="mt-row-text"><b>{shortCategory(r.category)}</b>
                    <span className="mt-bar" data-mark={r.mark} aria-hidden="true"><i style={{ "--part": Math.min(1, Math.max(0, r.spent / r.limit)) } as React.CSSProperties} /></span>
                    <small className="mn-num">{formatMoney(r.spent)} of {formatMoney(r.limit)} · <span data-warn={r.mark === 100 || undefined}>{budgetWords(r)}</span></small></span>
                </>;
                return <li key={r.category} data-test="budget-row">{canEdit ? <button type="button" className="mt-row" onClick={() => edit(r.category, r.limit)}>{inside}<ChevronRight size={16} strokeWidth={2.4} aria-hidden="true" /></button> : <div className="mt-row">{inside}</div>}</li>;
              })}
            </ul>
          </> : <div className="mt-none"><b>Decide what a month may cost</b><p>Food, travel, ads: set a limit for each. You are told when 80% of it is used, and when all of it is.</p></div>}
          {canEdit && free.length > 0 && <div className="mn-block mn-group"><button type="button" className="mn-acct is-add" onClick={() => go("choose")} data-test="budget-add"><Plus size={20} strokeWidth={2.3} aria-hidden="true" /> Add a budget</button></div>}
          <p className="mn-tip">For one pay month, from the 10th to the 9th. The same for all admins.</p>
        </>}
        {step === "choose" && <div className="mt-choose">{free.map((c) => <button type="button" key={c} onClick={() => edit(c)} data-test="budget-category"><CategoryTile category={c} size="small" /><span>{shortCategory(c).split("/").map((w, i) => <Fragment key={w}>{i > 0 && <>/<wbr /></>}{w}</Fragment>)}</span></button>)}</div>}
        {step === "edit" && <>
          <div className="mn-group"><div className="mn-field"><span>For one month</span><AmountField row value={typed} onChange={(v) => { setTyped(v); setError(""); }} label="Budget in rupees" inputRef={field} test="budget-amount" /></div></div>
          {last > 0 && <p className="mn-tip">The month before: {formatMoney(last)}. {Number(typed) !== last && <button type="button" className="mn-link" onClick={() => setTyped(String(last))}>Use that</button>}</p>}
          {has && <div className="mn-block mn-group"><button type="button" className="mn-acct is-add is-danger" disabled={saving} onClick={() => void put(null)} data-test="budget-remove">Remove this budget</button></div>}
        </>}
      </div>
    </MoneySheet>
  );
}
