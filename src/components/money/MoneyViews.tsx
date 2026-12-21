import { useMemo } from "react";
import { ArrowLeftRight, ArrowDownCircle, ArrowUpCircle, Paperclip, Pencil, Receipt, Search, Trash2, Users, Wallet, X, Zap } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatCurrency, formatRupeeAxis } from "@/utils/formatters";
import { categoryBreakdown, monthSeries, type MoneyEntry } from "@/utils/moneyBook";
import {
  asEntries, byPerson, dayHeading, ledgerTotals, type AccountFigures, type LedgerLine, type MoneyAccount,
} from "@/utils/moneyAccounts";
import { accountIcon, accountTint } from "@/components/money/accountStyle";
import type { MonthBasis } from "@/utils/periodFilter";

/** The presentational parts of Income & Expenses: the account cards, the day-by-day activity and the insights. */

const BAR_COLOURS = ["bg-primary", "bg-info", "bg-warning", "bg-success", "bg-destructive", "bg-role-sales-admin", "bg-role-tech-admin", "bg-role-main-admin"];

export type AccountFilter = "all" | "none" | string;

export function AccountStrip({ accounts, figures, selected, onSelect, hasUnassigned, total, loading, flagged }: {
  /** Accounts whose balance leaves some history out (before the opening date): a dot on the card. */
  flagged?: Set<string>;
  accounts: MoneyAccount[];
  figures: Map<string, AccountFigures>;
  selected: AccountFilter;
  onSelect: (id: AccountFilter) => void;
  hasUnassigned: boolean;
  total: number;
  loading: boolean;
}) {
  const card = (active: boolean) =>
    `snap-start shrink-0 w-[9.5rem] sm:w-auto rounded-2xl border p-3 text-left transition-all ${active ? "border-primary bg-primary/5 ring-1 ring-primary/40" : "border-border bg-card hover:bg-accent/40"}`;
  return (
    <div className="flex gap-2 overflow-x-auto snap-x -mx-4 px-4 pb-1 sm:mx-0 sm:px-0 sm:grid sm:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] sm:overflow-visible" role="group" aria-label="Accounts">
      <button onClick={() => onSelect("all")} aria-pressed={selected === "all"} className={card(selected === "all")} data-test="account-all">
        <span className="w-8 h-8 rounded-lg bg-foreground/10 text-foreground flex items-center justify-center"><Wallet size={16} /></span>
        <p className="mt-2 text-xs text-muted-foreground">All accounts</p>
        <p className="font-mono text-base font-bold text-foreground tabular-nums">{loading ? "…" : formatCurrency(total)}</p>
      </button>
      {accounts.map((a) => {
        const Icon = accountIcon(a.kind);
        const f = figures.get(a.id);
        return (
          <button key={a.id} onClick={() => onSelect(a.id)} aria-pressed={selected === a.id} className={card(selected === a.id)} data-test={`account-${a.name}`}>
            <span className={`w-8 h-8 rounded-lg flex items-center justify-center ${accountTint(a.kind)}`}><Icon size={16} /></span>
            <p className="mt-2 text-xs text-muted-foreground truncate">{a.name}{flagged?.has(a.id) && <span className="ml-1 inline-block w-1.5 h-1.5 rounded-full bg-warning align-middle" title="Some earlier entries are not in this balance" />}</p>
            <p className={`font-mono text-base font-bold tabular-nums ${(f?.balance ?? 0) < 0 ? "text-destructive" : "text-foreground"}`}>{loading ? "…" : formatCurrency(f?.balance ?? 0)}</p>
          </button>
        );
      })}
      {hasUnassigned && (
        <button onClick={() => onSelect("none")} aria-pressed={selected === "none"} className={card(selected === "none")}>
          <span className="w-8 h-8 rounded-lg bg-muted text-muted-foreground flex items-center justify-center"><Receipt size={16} /></span>
          <p className="mt-2 text-xs text-muted-foreground">No account</p>
          <p className="text-xs text-muted-foreground">older entries</p>
        </button>
      )}
    </div>
  );
}

const KIND_FILTERS: { key: "all" | "income" | "expense" | "transfer"; label: string }[] = [
  { key: "all", label: "All" }, { key: "income", label: "In" }, { key: "expense", label: "Out" }, { key: "transfer", label: "Transfers" },
];

export type KindFilter = (typeof KIND_FILTERS)[number]["key"];

export function ActivityList({ lines, loading, today, nameOfAccount, nameOfUser, isUncounted, canEdit, kind, onKind, search, onSearch, onEdit, onDelete, emptyNote }: {
  lines: LedgerLine[];
  loading: boolean;
  today: string;
  nameOfAccount: (id: string | null | undefined) => string;
  nameOfUser: (uid: string | undefined) => string;
  /** Dated before its account's opening date: shown, but not in the balance. */
  isUncounted: (line: LedgerLine) => boolean;
  canEdit: boolean;
  kind: KindFilter;
  onKind: (k: KindFilter) => void;
  search: string;
  onSearch: (s: string) => void;
  onEdit: (line: LedgerLine) => void;
  onDelete: (line: LedgerLine) => void;
  emptyNote: string;
}) {
  const days = useMemo(() => {
    const map = new Map<string, LedgerLine[]>();
    for (const l of lines) map.set(l.date, [...(map.get(l.date) ?? []), l]);
    return [...map.entries()];
  }, [lines]);

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="flex rounded-xl border border-border overflow-hidden shrink-0" role="group" aria-label="Type">
          {KIND_FILTERS.map((t) => (
            <button key={t.key} onClick={() => onKind(t.key)} aria-pressed={kind === t.key}
              className={`h-10 px-3.5 text-sm font-medium transition-colors ${kind === t.key ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:bg-accent"}`}>{t.label}</button>
          ))}
        </div>
        <div className="relative flex-1">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          <input value={search} onChange={(e) => onSearch(e.target.value)} placeholder="Search name, note, amount" aria-label="Search"
            className="w-full h-10 pl-9 pr-9 rounded-xl bg-card border border-border text-sm text-foreground placeholder:text-muted-foreground" />
          {search && <button onClick={() => onSearch("")} aria-label="Clear search" className="absolute right-1 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-muted-foreground hover:text-foreground"><X size={14} /></button>}
        </div>
      </div>

      {loading ? (
        <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="h-16 rounded-xl bg-muted animate-pulse" />)}</div>
      ) : days.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border p-10 text-center">
          <Wallet size={32} className="mx-auto text-muted-foreground/30 mb-2" />
          <p className="text-sm text-muted-foreground">{emptyNote}</p>
        </div>
      ) : (
        <div className="space-y-4" data-test="money-list">
          {days.map(([date, items]) => {
            const t = ledgerTotals(items);
            return (
              <section key={date}>
                <div className="flex items-baseline justify-between px-1 mb-1.5">
                  <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{dayHeading(date, today)}</h3>
                  <span className={`font-mono text-xs ${t.net >= 0 ? "text-success" : "text-destructive"}`}>{t.net >= 0 ? "+" : "−"}{formatCurrency(Math.abs(t.net))}</span>
                </div>
                <ul className="rounded-2xl border border-border bg-card divide-y divide-border/60 overflow-hidden">
                  {items.map((l) => <Row key={l.key} l={l} uncounted={isUncounted(l)} nameOfAccount={nameOfAccount} nameOfUser={nameOfUser} canEdit={canEdit} onEdit={onEdit} onDelete={onDelete} />)}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Row({ l, uncounted, nameOfAccount, nameOfUser, canEdit, onEdit, onDelete }: {
  l: LedgerLine; uncounted: boolean; nameOfAccount: (id: string | null | undefined) => string; nameOfUser: (uid: string | undefined) => string;
  canEdit: boolean; onEdit: (l: LedgerLine) => void; onDelete: (l: LedgerLine) => void;
}) {
  const income = l.kind === "income", transfer = l.kind === "transfer";
  const Icon = transfer ? ArrowLeftRight : l.source === "salary" ? Users : l.source === "sale" ? Zap : income ? ArrowDownCircle : ArrowUpCircle;
  const tint = transfer ? "bg-info/15 text-info" : income ? "bg-success/15 text-success" : "bg-destructive/15 text-destructive";
  const receipt = l.entry?.receiptUrl;
  const who = l.addedBy ? nameOfUser(l.addedBy) : "";
  return (
    <li className="px-3 py-3 flex items-start gap-3 hover:bg-accent/30">
      <span className={`mt-0.5 shrink-0 w-9 h-9 rounded-full flex items-center justify-center ${tint}`}><Icon size={16} /></span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-foreground break-words">{l.description || l.category}</p>
        <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
          <span className="px-2 py-0.5 rounded-full bg-accent text-foreground">{transfer ? `${nameOfAccount(l.accountId)} → ${nameOfAccount(l.toAccountId)}` : l.category}</span>
          {!transfer && <span className="px-2 py-0.5 rounded-full border border-border">{nameOfAccount(l.accountId)}</span>}
          {l.auto && <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary">Auto</span>}
          {uncounted && <span className="px-2 py-0.5 rounded-full bg-warning/20 border border-warning/50 text-foreground" title="Dated before the account's opening date, so its balance leaves it out" data-test="uncounted-chip">Not in balance</span>}
          {l.party && <span className="break-words">· {income ? "from" : "to"} {l.party}</span>}
          {who && <span>· by {who}</span>}
          {receipt && <a href={receipt} target="_blank" rel="noreferrer" aria-label="Open the attached screenshot" className="inline-flex items-center gap-0.5 text-primary hover:underline"><Paperclip size={12} /> proof</a>}
        </div>
      </div>
      <div className="shrink-0 flex flex-col items-end -mr-1">
        <p className={`pr-1 font-mono text-[15px] font-bold tabular-nums whitespace-nowrap ${uncounted ? "opacity-60" : ""} ${transfer ? "text-info" : income ? "text-success" : "text-destructive"}`}>
          {transfer ? "" : income ? "+" : "−"}{formatCurrency(l.amount)}
        </p>
        {canEdit && !l.auto && (
          <div className="flex">
            <button onClick={() => onEdit(l)} aria-label="Edit" className="w-9 h-9 rounded-md flex items-center justify-center text-muted-foreground hover:text-primary hover:bg-primary/10"><Pencil size={14} /></button>
            <button onClick={() => onDelete(l)} aria-label="Delete" className="w-9 h-9 rounded-md flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-destructive/10"><Trash2 size={14} /></button>
          </div>
        )}
      </div>
    </li>
  );
}

export function Insights({ accounts, figures, periodLines, allLines, basis, chartEnd, nameOfUser }: {
  accounts: MoneyAccount[];
  figures: Map<string, AccountFigures>;
  periodLines: LedgerLine[];
  allLines: LedgerLine[];
  basis: MonthBasis;
  chartEnd: string;
  nameOfUser: (uid: string | undefined) => string;
}) {
  const entries = useMemo(() => asEntries(periodLines), [periodLines]);
  const totals = useMemo(() => ledgerTotals(periodLines), [periodLines]);
  const expenseCats = useMemo(() => categoryBreakdown(entries, "expense"), [entries]);
  const incomeCats = useMemo(() => categoryBreakdown(entries, "income"), [entries]);
  const series = useMemo(() => monthSeries(asEntries(allLines), chartEnd, 6, basis), [allLines, chartEnd, basis]);
  const people = useMemo(() => byPerson(periodLines), [periodLines]);
  const hasData = series.some((p) => p.income > 0 || p.expense > 0);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2">
        <Stat label="Money in" value={totals.income} tone="text-success" note={`${totals.incomeCount} entries`} />
        <Stat label="Money out" value={totals.expense} tone="text-destructive" note={`${totals.expenseCount} entries`} />
        <Stat label="Net" value={totals.net} tone={totals.net >= 0 ? "text-success" : "text-destructive"} note="in − out" signed />
      </div>

      {accounts.length > 0 && (
        <div className="bg-card border border-border rounded-2xl p-4">
          <h2 className="font-display font-semibold text-foreground text-sm mb-3">By account</h2>
          <ul className="divide-y divide-border/60">
            {accounts.map((a) => {
              const f = figures.get(a.id);
              const Icon = accountIcon(a.kind);
              return (
                <li key={a.id} className="py-2.5 flex items-center gap-3">
                  <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${accountTint(a.kind)}`}><Icon size={15} /></span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-foreground truncate">{a.name}</p>
                    <p className="text-xs text-muted-foreground"><span className="text-success">+{formatCurrency(f?.inflow ?? 0)}</span> · <span className="text-destructive">−{formatCurrency(f?.outflow ?? 0)}</span> this period</p>
                  </div>
                  <p className="font-mono text-sm font-semibold text-foreground tabular-nums">{formatCurrency(f?.balance ?? 0)}</p>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="bg-card border border-border rounded-2xl p-4">
        <h2 className="font-display font-semibold text-foreground text-sm">Last 6 {basis === "cycle" ? "pay periods" : "months"}</h2>
        <p className="text-xs text-muted-foreground mb-3">All accounts together, sales and salaries included</p>
        {hasData ? (
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={series} margin={{ left: -12, right: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
              <XAxis dataKey="label" stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} />
              <YAxis stroke="hsl(var(--muted-foreground))" fontSize={10} tickFormatter={formatRupeeAxis} tickLine={false} width={56} />
              <Tooltip cursor={{ fill: "hsl(var(--accent))", opacity: 0.4 }}
                contentStyle={{ backgroundColor: "hsl(var(--chart-tooltip-bg))", border: "1px solid hsl(var(--chart-tooltip-border))", borderRadius: 8, fontSize: 12, color: "hsl(var(--foreground))" }}
                labelFormatter={(_, p) => (p?.[0]?.payload as { fullLabel?: string } | undefined)?.fullLabel ?? ""}
                formatter={(v: number, name: string) => [formatCurrency(v), name]} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="income" name="Money in" fill="hsl(var(--success))" radius={[4, 4, 0, 0]} />
              <Bar dataKey="expense" name="Money out" fill="hsl(var(--destructive))" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        ) : <div className="h-[220px] flex items-center justify-center text-sm text-muted-foreground">Nothing recorded in these periods yet</div>}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="bg-card border border-border rounded-2xl p-4"><Breakdown title="Where the money went" rows={expenseCats} total={totals.expense} empty="No expenses in this period" /></div>
        <div className="bg-card border border-border rounded-2xl p-4"><Breakdown title="Where the money came from" rows={incomeCats} total={totals.income} empty="No income in this period" /></div>
      </div>

      {people.length > 0 && (
        <div className="bg-card border border-border rounded-2xl p-4">
          <h2 className="font-display font-semibold text-foreground text-sm mb-3">Who recorded it</h2>
          <ul className="divide-y divide-border/60">
            {people.map((p) => (
              <li key={p.uid} className="py-2 flex items-center justify-between gap-3 text-sm">
                <span className="text-foreground truncate">{nameOfUser(p.uid)} <span className="text-xs text-muted-foreground">· {p.count}</span></span>
                <span className="font-mono text-xs shrink-0"><span className="text-success">+{formatCurrency(p.income)}</span> <span className="text-destructive">−{formatCurrency(p.expense)}</span></span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, tone, note, signed }: { label: string; value: number; tone: string; note: string; signed?: boolean }) {
  return (
    <div className="bg-card border border-border rounded-2xl p-3 min-w-0">
      <p className="text-[11px] text-muted-foreground truncate">{label}</p>
      <p className={`mt-1 font-mono text-base sm:text-xl font-bold tabular-nums break-all ${tone}`}>{signed && value < 0 ? "−" : ""}{formatCurrency(Math.abs(value))}</p>
      <p className="text-[11px] text-muted-foreground">{note}</p>
    </div>
  );
}

function Breakdown({ title, rows, total, empty }: { title: string; rows: ReturnType<typeof categoryBreakdown>; total: number; empty: string }) {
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

export type { MoneyEntry };
