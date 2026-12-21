import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownCircle, ArrowUpCircle, Download, Loader2, Pencil, Plus, Scale, Search, Trash2, Wallet, X } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import PeriodFilterBar from "@/components/dashboard/PeriodFilterBar";
import { useAuthStore } from "@/store/authStore";
import { useToast } from "@/hooks/use-toast";
import { useConfirm } from "@/hooks/useConfirm";
import { useToday } from "@/hooks/useToday";
import { formatCurrency, formatRupeeAxis } from "@/utils/formatters";
import { currentCycleMonth, currentMonth, defaultPeriodFilter, periodLabel, type PeriodFilter } from "@/utils/periodFilter";
import {
  PAYMENT_MODES, categoriesFor, categoryBreakdown, filterEntries, knownCategories, moneyCsv, moneyTotals, monthSeries,
  paymentModeLabel, sortEntries, validateMoneyEntry,
  type MoneyEntry, type MoneyEntryInput, type MoneyFilter, type MoneyKind, type PaymentMode,
} from "@/utils/moneyBook";
import { addMoneyEntry, deleteMoneyEntry, listenMoneyBook, updateMoneyEntry } from "@/services/moneyBook";

/**
 * ── Income & Expenses (2026-12-19) ──
 * The company's money book for everything that is not a sale or a salary: the main admin and the accounts admin
 * record what was spent (`expenses`) and what came in (`other_income`), see the period's totals, a six-period
 * chart, where the money went by category, and export it. Both collections are what Profit & Loss reads, so
 * every entry shows there too. Rules: `utils/moneyBook`; writes: `services/moneyBook`. It replaces the
 * accounts admin's Daily Expenses page (same `expenses` data, nothing moved).
 */

const KIND_TABS: { key: MoneyFilter["kind"]; label: string }[] = [
  { key: "all", label: "All" },
  { key: "income", label: "Income" },
  { key: "expense", label: "Expenses" },
];

const BAR_COLOURS = ["bg-primary", "bg-info", "bg-warning", "bg-success", "bg-destructive", "bg-role-sales-admin", "bg-role-tech-admin", "bg-role-main-admin"];

const inputCls = "w-full h-11 px-3 rounded-lg bg-background border border-border text-foreground text-base sm:text-sm outline-none focus:border-primary focus-visible:ring-2 focus-visible:ring-primary/40 placeholder:text-muted-foreground/50";

export default function IncomeExpenses() {
  const uid = useAuthStore((s) => s.user?.uid ?? "");
  // The tech and sales admins read the book (Profit & Loss already shows its totals); only the main and accounts
  // admin write it (the Firestore rules say the same, so a hidden button is never the only guard).
  const canEdit = useAuthStore((s) => s.user?.role === "main_admin" || s.user?.role === "accounts_admin");
  const { toast } = useToast();
  const { confirm, ConfirmDialog } = useConfirm();
  const today = useToday();

  const [entries, setEntries] = useState<MoneyEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState<PeriodFilter>(() => defaultPeriodFilter("cycle"));
  const [kind, setKind] = useState<MoneyFilter["kind"]>("all");
  const [category, setCategory] = useState("all");
  const [mode, setMode] = useState<MoneyFilter["paymentMode"]>("all");
  const [search, setSearch] = useState("");
  const [dialog, setDialog] = useState<{ kind: MoneyKind; entry?: MoneyEntry } | null>(null);

  useEffect(() => {
    if (!uid) return;
    return listenMoneyBook(
      (all, loaded) => { setEntries(all); if (loaded) setLoading(false); },
      () => toast({ title: "Could not load part of the book", description: "Check the connection and open the page again.", variant: "destructive" }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);

  // A category from the other kind makes no sense once the tab changes.
  useEffect(() => { setCategory("all"); }, [kind]);

  const inPeriod = useMemo(
    () => filterEntries(entries, { period, kind: "all", category: "all", paymentMode: "all", search: "" }),
    [entries, period],
  );
  const totals = useMemo(() => moneyTotals(inPeriod), [inPeriod]);
  const shown = useMemo(
    () => sortEntries(filterEntries(inPeriod, { period, kind, category, paymentMode: mode, search })),
    [inPeriod, period, kind, category, mode, search],
  );
  const shownTotals = useMemo(() => moneyTotals(shown), [shown]);
  const expenseCats = useMemo(() => categoryBreakdown(inPeriod, "expense"), [inPeriod]);
  const incomeCats = useMemo(() => categoryBreakdown(inPeriod, "income"), [inPeriod]);
  const basis = period.monthBasis ?? "calendar";
  const chartEnd = period.mode === "month" ? period.month : basis === "cycle" ? currentCycleMonth() : currentMonth();
  const series = useMemo(() => monthSeries(entries, chartEnd, 6, basis), [entries, chartEnd, basis]);
  const chartHasData = series.some((p) => p.income > 0 || p.expense > 0);
  const filterCats = useMemo(() => knownCategories(entries, kind), [entries, kind]);
  const filtersOn = kind !== "all" || category !== "all" || mode !== "all" || search.trim() !== "";

  const exportCsv = () => {
    const blob = new Blob([`\uFEFF${moneyCsv(shown)}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `dts-income-expenses-${periodLabel(period).replace(/[^\w]+/g, "-").toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const remove = async (e: MoneyEntry) => {
    const { confirmed } = await confirm({
      title: e.kind === "income" ? "Delete this income?" : "Delete this expense?",
      description: `${formatCurrency(e.amount)} · ${e.category} · ${e.date}. Profit & Loss changes with it.`,
      confirmText: "Delete",
      variant: "destructive",
    });
    if (!confirmed) return;
    try {
      await deleteMoneyEntry(e);
      toast({ title: "Deleted" });
    } catch {
      toast({ title: "Could not delete", description: "Check the connection and try again.", variant: "destructive" });
    }
  };

  return (
    <div className="space-y-5">
      {ConfirmDialog}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-display text-xl md:text-2xl font-bold text-foreground">Income &amp; Expenses</h1>
          <p className="text-muted-foreground text-xs md:text-sm mt-1">
            Money in and out that is not a sale or a salary · shows in Profit &amp; Loss too{!canEdit && " · view only"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={exportCsv} disabled={shown.length === 0}
            className="h-11 px-3 rounded-lg border border-border bg-card text-foreground text-sm font-medium flex items-center gap-2 hover:bg-accent disabled:opacity-40">
            <Download size={15} /> CSV
          </button>
          {canEdit && <button onClick={() => setDialog({ kind: "income" })} data-test="add-income" aria-label="Add income"
            className="h-11 px-4 rounded-lg bg-success text-white text-sm font-semibold flex items-center gap-2 hover:bg-success/90">
            <Plus size={15} /> Income
          </button>}
          {canEdit && <button onClick={() => setDialog({ kind: "expense" })} data-test="add-expense" aria-label="Add expense"
            className="h-11 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-semibold flex items-center gap-2 hover:bg-primary/90">
            <Plus size={15} /> Expense
          </button>}
        </div>
      </div>

      <PeriodFilterBar value={period} onChange={setPeriod} />

      {/* The period's three figures — income − expenses = net, always adding up. */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <SummaryCard icon={<ArrowDownCircle size={16} className="text-success" />} label="Money in" value={totals.income}
          note={`${totals.incomeCount} ${totals.incomeCount === 1 ? "entry" : "entries"}`} tone="text-success" test="total-income" loading={loading} />
        <SummaryCard icon={<ArrowUpCircle size={16} className="text-destructive" />} label="Money out" value={totals.expense}
          note={`${totals.expenseCount} ${totals.expenseCount === 1 ? "entry" : "entries"}`} tone="text-destructive" test="total-expense" loading={loading} />
        <SummaryCard icon={<Scale size={16} className={totals.net >= 0 ? "text-success" : "text-destructive"} />} label="Balance" value={totals.net}
          note={periodLabel(period)} tone={totals.net >= 0 ? "text-success" : "text-destructive"} test="total-net" loading={loading} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-3">
        <div className="lg:col-span-3 bg-card border border-border rounded-xl p-4">
          <h2 className="font-display font-semibold text-foreground text-sm">Last 6 {basis === "cycle" ? "pay periods" : "months"}</h2>
          <p className="text-xs text-muted-foreground mb-3">Money in and out, {basis === "cycle" ? "10th to 9th" : "by calendar month"}</p>
          {chartHasData ? (
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={series} margin={{ left: -12, right: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                <XAxis dataKey="label" stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} />
                <YAxis stroke="hsl(var(--muted-foreground))" fontSize={10} tickFormatter={formatRupeeAxis} tickLine={false} width={56} />
                <Tooltip
                  cursor={{ fill: "hsl(var(--accent))", opacity: 0.4 }}
                  contentStyle={{ backgroundColor: "hsl(var(--chart-tooltip-bg))", border: "1px solid hsl(var(--chart-tooltip-border))", borderRadius: 8, fontSize: 12, color: "hsl(var(--foreground))" }}
                  labelFormatter={(_, p) => (p?.[0]?.payload as { fullLabel?: string } | undefined)?.fullLabel ?? ""}
                  formatter={(v: number, name: string) => [formatCurrency(v), name]}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="income" name="Money in" fill="hsl(var(--success))" radius={[4, 4, 0, 0]} />
                <Bar dataKey="expense" name="Money out" fill="hsl(var(--destructive))" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-[220px] flex items-center justify-center text-sm text-muted-foreground">Nothing recorded in these periods yet</div>
          )}
        </div>
        <div className="lg:col-span-2 bg-card border border-border rounded-xl p-4 space-y-5">
          <Breakdown title="Where the money went" rows={expenseCats} total={totals.expense} empty="No expenses in this period" />
          <Breakdown title="Where the money came from" rows={incomeCats} total={totals.income} empty="No income in this period" />
        </div>
      </div>

      {/* The list and its filters */}
      <div className="bg-card border border-border rounded-xl overflow-hidden">
        <div className="p-3 border-b border-border flex flex-col gap-2 lg:flex-row lg:items-center">
          <div className="flex rounded-lg border border-border overflow-hidden shrink-0" role="group" aria-label="Type">
            {KIND_TABS.map((t) => (
              <button key={t.key} onClick={() => setKind(t.key)} aria-pressed={kind === t.key}
                className={`h-10 px-4 text-sm font-medium ${kind === t.key ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground hover:bg-accent hover:text-foreground"}`}>
                {t.label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2 lg:flex lg:flex-1">
            <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category"
              className="h-10 px-2 rounded-lg bg-background border border-border text-foreground text-sm outline-none focus:border-primary lg:w-48">
              <option value="all">All categories</option>
              {filterCats.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <select value={mode} onChange={(e) => setMode(e.target.value as MoneyFilter["paymentMode"])} aria-label="Payment mode"
              className="h-10 px-2 rounded-lg bg-background border border-border text-foreground text-sm outline-none focus:border-primary lg:w-40">
              <option value="all">Any payment mode</option>
              {PAYMENT_MODES.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
              <option value="none">Not given</option>
            </select>
            <label className="relative col-span-2 lg:flex-1">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search description, name, amount"
                className="w-full h-10 pl-8 pr-8 rounded-lg bg-background border border-border text-foreground text-base sm:text-sm outline-none focus:border-primary placeholder:text-muted-foreground/50" />
              {search && (
                <button onClick={() => setSearch("")} aria-label="Clear search" className="absolute right-1 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-muted-foreground hover:text-foreground">
                  <X size={14} />
                </button>
              )}
            </label>
          </div>
        </div>
        <div className="px-4 py-2 text-xs text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 border-b border-border/60" data-test="shown-summary">
          <span>{shown.length} shown</span>
          {shownTotals.incomeCount > 0 && <span className="text-success">In {formatCurrency(shownTotals.income)}</span>}
          {shownTotals.expenseCount > 0 && <span className="text-destructive">Out {formatCurrency(shownTotals.expense)}</span>}
          {filtersOn && (
            <button className="ml-auto underline hover:text-foreground" onClick={() => { setKind("all"); setCategory("all"); setMode("all"); setSearch(""); }}>
              Clear filters
            </button>
          )}
        </div>

        {loading ? (
          <div className="p-10 flex justify-center"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
        ) : shown.length === 0 ? (
          <div className="p-10 text-center">
            <Wallet size={32} className="mx-auto text-muted-foreground/30 mb-2" />
            <p className="text-sm text-muted-foreground">{inPeriod.length === 0 ? `Nothing recorded for ${periodLabel(period)}` : "No entry matches these filters"}</p>
          </div>
        ) : (
          <ul className="divide-y divide-border/60" data-test="money-list">
            {shown.map((e) => (
              <li key={`${e.kind}-${e.id}`} className="px-4 py-3 flex items-start gap-3 hover:bg-accent/30">
                <span className={`mt-0.5 shrink-0 w-8 h-8 rounded-full flex items-center justify-center ${e.kind === "income" ? "bg-success/15 text-success" : "bg-destructive/15 text-destructive"}`}>
                  {e.kind === "income" ? <ArrowDownCircle size={16} /> : <ArrowUpCircle size={16} />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-foreground break-words">{e.description || e.category}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                    <span className="font-mono">{e.date || "No date"}</span>
                    <span className="px-2 py-0.5 rounded-full bg-accent text-foreground">{e.category}</span>
                    {e.paymentMode && <span>{paymentModeLabel(e.paymentMode)}</span>}
                    {e.party && <span className="break-words">· {e.kind === "income" ? "from" : "to"} {e.party}</span>}
                  </div>
                </div>
                {/* Amount above its two buttons, so the description keeps the row's width on a phone. */}
                <div className="shrink-0 flex flex-col items-end -mr-2">
                  <p className={`pr-2 font-mono text-sm font-semibold whitespace-nowrap ${e.kind === "income" ? "text-success" : "text-destructive"}`}>
                    {e.kind === "income" ? "+" : "−"}{formatCurrency(e.amount)}
                  </p>
                  {canEdit && <div className="flex">
                    <button onClick={() => setDialog({ kind: e.kind, entry: e })} aria-label="Edit"
                      className="w-10 h-10 rounded-md flex items-center justify-center text-muted-foreground hover:text-primary hover:bg-primary/10">
                      <Pencil size={15} />
                    </button>
                    <button onClick={() => remove(e)} aria-label="Delete"
                      className="w-10 h-10 rounded-md flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-destructive/10">
                      <Trash2 size={15} />
                    </button>
                  </div>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {canEdit && dialog && (
        <EntryDialog
          kind={dialog.kind}
          entry={dialog.entry}
          today={today}
          usedCategories={knownCategories(entries, dialog.kind)}
          onClose={() => setDialog(null)}
          onSave={async (input) => {
            if (dialog.entry) await updateMoneyEntry(dialog.entry, input, uid, today);
            else await addMoneyEntry(input, uid, today);
            toast({
              title: dialog.entry ? "Saved" : input.kind === "income" ? "Income added" : "Expense added",
              description: `${formatCurrency(input.amount)} · ${input.category}`,
            });
            setDialog(null);
          }}
        />
      )}
    </div>
  );
}

function SummaryCard({ icon, label, value, note, tone, test, loading }: {
  icon: React.ReactNode; label: string; value: number; note: string; tone: string; test: string; loading: boolean;
}) {
  return (
    <div className="bg-card border border-border rounded-xl p-3 sm:p-4 min-w-0">
      <div className="flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs text-muted-foreground min-w-0">
        <span className="shrink-0">{icon}</span><span className="truncate">{label}</span>
      </div>
      {loading ? <div className="h-8 mt-2 w-32 rounded bg-muted animate-pulse" /> : (
        <p className={`mt-1 font-display text-base min-[400px]:text-lg sm:text-2xl font-bold tabular-nums break-all ${tone}`} data-test={test}>{formatCurrency(value)}</p>
      )}
      <p className="text-[11px] sm:text-xs text-muted-foreground mt-0.5">{note}</p>
    </div>
  );
}

function Breakdown({ title, rows, total, empty }: {
  title: string; rows: ReturnType<typeof categoryBreakdown>; total: number; empty: string;
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 mb-2">
        <h2 className="font-display font-semibold text-foreground text-sm">{title}</h2>
        {total > 0 && <span className="text-xs font-mono text-muted-foreground">{formatCurrency(total)}</span>}
      </div>
      {rows.length === 0 ? <p className="text-xs text-muted-foreground">{empty}</p> : (
        <ul className="space-y-2">
          {rows.slice(0, 6).map((r, i) => (
            <li key={r.category}>
              <div className="flex justify-between gap-2 text-xs">
                <span className="text-foreground truncate">{r.category}</span>
                <span className="font-mono text-muted-foreground shrink-0">{formatCurrency(r.total)} · {r.pct.toFixed(0)}%</span>
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-muted overflow-hidden">
                <div className={`h-full ${BAR_COLOURS[i % BAR_COLOURS.length]}`} style={{ width: `${Math.max(2, r.pct)}%` }} />
              </div>
            </li>
          ))}
          {rows.length > 6 && <li className="text-xs text-muted-foreground">+{rows.length - 6} more categories</li>}
        </ul>
      )}
    </div>
  );
}

function EntryDialog({ kind: startKind, entry, today, usedCategories, onClose, onSave }: {
  kind: MoneyKind;
  entry?: MoneyEntry;
  today: string;
  usedCategories: string[];
  onClose: () => void;
  onSave: (input: MoneyEntryInput) => Promise<void>;
}) {
  const editing = !!entry;
  const [kind, setKind] = useState<MoneyKind>(startKind);
  const presets = categoriesFor(kind);
  const options = useMemo(() => {
    const all = new Set<string>([...presets, ...(kind === startKind ? usedCategories : [])]);
    if (entry?.category) all.add(entry.category);
    return [...all];
  }, [presets, kind, startKind, usedCategories, entry]);
  const [date, setDate] = useState(entry?.date || today);
  const [category, setCategory] = useState(entry?.category ?? presets[0]);
  const [custom, setCustom] = useState("");
  const [description, setDescription] = useState(entry?.description ?? "");
  const [amount, setAmount] = useState(entry ? String(entry.amount) : "");
  const [paymentMode, setPaymentMode] = useState<PaymentMode | "">(entry?.paymentMode ?? "upi");
  const [party, setParty] = useState(entry?.party ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const amountRef = useRef<HTMLInputElement>(null);

  useEffect(() => { amountRef.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy.current) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const switchKind = (next: MoneyKind) => {
    setKind(next);
    setCategory(categoriesFor(next)[0]);
    setError(null);
  };

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (busy.current) return;
    const input: MoneyEntryInput = {
      kind,
      date,
      category: category === "__custom__" ? custom : category,
      description,
      amount: Number(amount),
      paymentMode: paymentMode || undefined,
      party,
    };
    const problem = validateMoneyEntry(input, today, entry?.category);
    if (problem) { setError(problem); return; }
    busy.current = true;
    setSaving(true);
    setError(null);
    try {
      await onSave(input);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "Could not save. Check the connection and try again.");
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  const isIncome = kind === "income";
  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4" onClick={() => !busy.current && onClose()}>
      <form onSubmit={submit} noValidate onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="money-dialog-title"
        className="bg-card border border-border w-full sm:max-w-md rounded-t-2xl sm:rounded-xl p-5 space-y-3 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h3 id="money-dialog-title" className="font-display font-bold text-foreground">
            {editing ? (isIncome ? "Edit income" : "Edit expense") : isIncome ? "Add income" : "Add expense"}
          </h3>
          <button type="button" onClick={onClose} aria-label="Close" className="w-10 h-10 -mr-2 flex items-center justify-center text-muted-foreground hover:text-foreground"><X size={18} /></button>
        </div>

        {!editing && (
          <div className="grid grid-cols-2 rounded-lg border border-border overflow-hidden" role="group" aria-label="Type">
            {(["expense", "income"] as MoneyKind[]).map((k) => (
              <button type="button" key={k} onClick={() => switchKind(k)} aria-pressed={kind === k}
                className={`h-10 text-sm font-medium ${kind === k ? (k === "income" ? "bg-success text-white" : "bg-destructive text-white") : "bg-background text-muted-foreground hover:bg-accent"}`}>
                {k === "income" ? "Money in" : "Money out"}
              </button>
            ))}
          </div>
        )}

        <Field label="Amount (₹)">
          <input ref={amountRef} id="money-amount" type="number" inputMode="decimal" min={0} step="0.01" value={amount}
            onChange={(e) => setAmount(e.target.value)} placeholder="0" className={`${inputCls} font-mono text-lg`} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date">
            <input id="money-date" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} className={`${inputCls} font-mono`} />
          </Field>
          <Field label="Paid by">
            <select id="money-mode" value={paymentMode} onChange={(e) => setPaymentMode(e.target.value as PaymentMode | "")} className={inputCls}>
              {PAYMENT_MODES.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
              <option value="">Not given</option>
            </select>
          </Field>
        </div>
        <Field label="Category">
          <select id="money-category" value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
            {options.map((c) => <option key={c} value={c}>{c}</option>)}
            <option value="__custom__">+ New category</option>
          </select>
          {category === "__custom__" && (
            <input id="money-custom-category" value={custom} onChange={(e) => setCustom(e.target.value)} maxLength={60}
              placeholder="Category name" className={`${inputCls} mt-2`} />
          )}
        </Field>
        <Field label="What was it for?">
          <input id="money-description" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200}
            placeholder={isIncome ? "e.g. Logo design for a walk-in client" : "e.g. Office rent, December"} className={inputCls} />
        </Field>
        <Field label={isIncome ? "Received from (optional)" : "Paid to (optional)"}>
          <input id="money-party" value={party} onChange={(e) => setParty(e.target.value)} maxLength={100}
            placeholder={isIncome ? "Name of the person or business" : "Shop, person or company"} className={inputCls} />
        </Field>
        {!isIncome && <p className="text-xs text-muted-foreground">Salaries are not added here: Payroll's payments are already in Profit &amp; Loss.</p>}
        {isIncome && <p className="text-xs text-muted-foreground">Sales made in the app are counted already; add only money that came in another way. Loans and owners' money are not income.</p>}

        {error && <p className="text-sm text-destructive" role="alert" data-test="money-error">{error}</p>}
        <button type="submit" disabled={saving} data-test="money-save"
          className={`w-full h-11 rounded-lg font-display font-semibold text-sm text-white flex items-center justify-center gap-2 disabled:opacity-50 ${isIncome ? "bg-success hover:bg-success/90" : "bg-primary hover:bg-primary/90"}`}>
          {saving && <Loader2 size={15} className="animate-spin" />}
          {saving ? "Saving…" : editing ? "Save changes" : isIncome ? "Add income" : "Add expense"}
        </button>
      </form>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    // A wrapping label: tapping the words focuses the field, and screen readers name it.
    <label className="block">
      <span className="text-xs font-medium text-muted-foreground mb-1 block">{label}</span>
      {children}
    </label>
  );
}
