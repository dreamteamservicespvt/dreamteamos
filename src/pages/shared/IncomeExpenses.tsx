import { useCallback, useEffect, useMemo, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { AlertTriangle, ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Download, Landmark, Plus } from "lucide-react";
import PeriodFilterBar from "@/components/dashboard/PeriodFilterBar";
import AddMoneySheet, { type SheetMode, type SheetSave } from "@/components/money/AddMoneySheet";
import AccountsSheet from "@/components/money/AccountsSheet";
import { AccountStrip, ActivityList, Insights, type AccountFilter, type KindFilter } from "@/components/money/MoneyViews";
import { useAuthStore } from "@/store/authStore";
import { useToast } from "@/hooks/use-toast";
import { useConfirm } from "@/hooks/useConfirm";
import { useToday } from "@/hooks/useToday";
import { useFirestoreCollection } from "@/hooks/useFirestore";
import { db } from "@/services/firebase";
import { addMoneyEntry, deleteMoneyEntry, listenMoneyBook, updateMoneyEntry } from "@/services/moneyBook";
import {
  addAccount, addTransfer, deleteTransfer, listenMoneyAccounts, listenTransfers, setAccountArchived, updateAccount, updateTransfer,
} from "@/services/moneyAccounts";
import { formatCurrency } from "@/utils/formatters";
import { currentCycleMonth, currentMonth, defaultPeriodFilter, periodLabel, withinPeriod, periodBounds, type PeriodFilter } from "@/utils/periodFilter";
import { knownCategories, type MoneyEntry } from "@/utils/moneyBook";
import {
  accountFigures, beforeOpening, buildLedger, isBeforeOpening, ledgerCsv, ledgerTotals, salesAccountOf, sortAccounts, totalBalance, touchesAccount,
  type LedgerLine, type MoneyAccount, type Transfer,
} from "@/utils/moneyAccounts";
import type { AppUser, Lead } from "@/types";
import type { PayrollLine } from "@/types/payroll";

/**
 * Income & Expenses (2026-12-21 redesign): the company's money, account by account.
 *
 * Top: what is in the accounts now (DTS bank, Cash, a personal account … the team's own list) and what moved this
 * period. Below: the day-by-day activity — hand-made entries, transfers, and the sales and salaries that come in and go
 * out by themselves — or the insights. Everything is added through ONE sheet. The four admins write; anyone else who
 * reaches the page would only read.
 */

const LAST_KEY = "dts.money.lastAccount.";
const lastAccount = (mode: string): string => { try { return localStorage.getItem(LAST_KEY + mode) ?? ""; } catch { return ""; } };
const rememberAccount = (mode: string, id: string) => { try { if (id) localStorage.setItem(LAST_KEY + mode, id); } catch { /* private mode */ } };

type Sheet = { mode: SheetMode; entry?: MoneyEntry; transfer?: Transfer } | null;

export default function IncomeExpenses() {
  const uid = useAuthStore((s) => s.user?.uid ?? "");
  // The four admins read and write the book (2026-12-21); the Firestore rules say the same, so a hidden button is never
  // the only guard. Anyone else would be view only.
  const canEdit = useAuthStore((s) => ["main_admin", "tech_admin", "sales_admin", "accounts_admin"].includes(s.user?.role ?? ""));
  const { toast } = useToast();
  const { confirm, ConfirmDialog } = useConfirm();
  const today = useToday();

  const [entries, setEntries] = useState<MoneyEntry[]>([]);
  const [accounts, setAccounts] = useState<MoneyAccount[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [payroll, setPayroll] = useState<PayrollLine[]>([]);
  const [loaded, setLoaded] = useState({ book: false, accounts: false, transfers: false });
  const { data: leads, loading: leadsLoading } = useFirestoreCollection<Lead>("leads");
  const { data: users } = useFirestoreCollection<AppUser>("users");

  const [period, setPeriod] = useState<PeriodFilter>(() => defaultPeriodFilter("cycle"));
  const [tab, setTab] = useState<"activity" | "insights">("activity");
  const [selected, setSelected] = useState<AccountFilter>("all");
  const [kind, setKind] = useState<KindFilter>("all");
  const [search, setSearch] = useState("");
  const [sheet, setSheet] = useState<Sheet>(null);
  const [managing, setManaging] = useState<false | { editId?: string }>(false);

  useEffect(() => {
    if (!uid) return;
    const fail = () => toast({ title: "Could not load part of the book", description: "Check the connection and open the page again.", variant: "destructive" });
    const unsubs = [
      listenMoneyBook((all, done) => { setEntries(all); if (done) setLoaded((l) => ({ ...l, book: true })); }, fail),
      listenMoneyAccounts((all, done) => { setAccounts(all); if (done) setLoaded((l) => ({ ...l, accounts: true })); }, fail),
      listenTransfers((all, done) => { setTransfers(all); if (done) setLoaded((l) => ({ ...l, transfers: true })); }, fail),
      // Salaries Payroll paid leave the sales account by themselves. A refused read just means no automatic salary lines.
      onSnapshot(collection(db, "payroll_lines"), (snap) => setPayroll(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as PayrollLine)), () => setPayroll([])),
    ];
    return () => unsubs.forEach((u) => u());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);

  const loading = !loaded.book || !loaded.accounts || !loaded.transfers || leadsLoading;
  const live = useMemo(() => sortAccounts(accounts.filter((a) => !a.archived)), [accounts]);
  const accountName = useCallback((id: string | null | undefined) => (id ? accounts.find((a) => a.id === id)?.name ?? "Old account" : "No account"), [accounts]);
  const userName = useCallback((id: string | undefined) => (id ? users.find((u) => u.uid === id)?.name || "Team member" : ""), [users]);

  const ledger = useMemo(() => buildLedger({ entries, transfers, leads, payroll, accounts }), [entries, transfers, leads, payroll, accounts]);
  const bounds = useMemo(() => periodBounds(period), [period]);
  const figures = useMemo(() => accountFigures(live, ledger, { window: bounds }), [live, ledger, bounds]);
  const total = useMemo(() => totalBalance(live, figures), [live, figures]);

  const scope = useCallback((l: LedgerLine) => (selected === "all" ? true : selected === "none" ? l.accountId === null && l.kind !== "transfer" : touchesAccount(l, selected)), [selected]);
  const scopedAll = useMemo(() => ledger.filter(scope), [ledger, scope]);
  const scopedPeriod = useMemo(() => scopedAll.filter((l) => withinPeriod(l.date, period)), [scopedAll, period]);
  const periodTotals = useMemo(() => ledgerTotals(scopedPeriod), [scopedPeriod]);
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedPeriod.filter((l) => {
      if (kind !== "all" && l.kind !== kind) return false;
      if (!q) return true;
      return `${l.description} ${l.category} ${l.party ?? ""} ${l.amount} ${accountName(l.accountId)}`.toLowerCase().includes(q);
    });
  }, [scopedPeriod, kind, search, accountName]);
  const before = useMemo(() => beforeOpening(live, ledger), [live, ledger]);
  const isUncounted = useCallback((l: LedgerLine) => isBeforeOpening(l, live), [live]);
  const hint = useMemo(() => {
    const pool = selected !== "all" && selected !== "none" ? live.filter((a) => a.id === selected) : live;
    let best: { account: MoneyAccount; count: number; income: number; expense: number } | null = null;
    for (const a of pool) {
      const b = before.get(a.id);
      if (b && b.count > 0 && (!best || b.count > best.count)) best = { account: a, count: b.count, income: b.income, expense: b.expense };
    }
    return best;
  }, [live, selected, before]);
  const hasUnassigned = useMemo(() => ledger.some((l) => l.accountId === null && l.kind !== "transfer"), [ledger]);

  const selectedAccount = live.find((a) => a.id === selected);
  const heroValue = selectedAccount ? figures.get(selectedAccount.id)?.balance ?? 0 : selected === "none" ? periodTotals.net : total;
  const heroLabel = selectedAccount ? selectedAccount.name : selected === "none" ? "Older entries (no account)" : "Total money";
  const basis = period.monthBasis ?? "calendar";
  const chartEnd = period.mode === "month" ? period.month : basis === "cycle" ? currentCycleMonth() : currentMonth();

  const sales = salesAccountOf(accounts);
  const defaultAccountId = useCallback((mode: SheetMode): string => {
    const last = lastAccount(mode);
    const ok = (id: string) => live.some((a) => a.id === id);
    if (mode === "income") return sales?.id ?? (ok(last) ? last : live[0]?.id ?? "");
    if (selectedAccount && mode !== "transfer") return selectedAccount.id;
    return ok(last) ? last : sales?.id ?? live[0]?.id ?? "";
  }, [live, sales, selectedAccount]);

  const exportCsv = () => {
    const blob = new Blob([`\uFEFF${ledgerCsv(shown, accountName)}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `dts-money-${periodLabel(period).replace(/[^\w]+/g, "-").toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const remove = async (l: LedgerLine) => {
    const what = l.kind === "transfer" ? "transfer" : l.kind === "income" ? "income" : "expense";
    const { confirmed } = await confirm({
      title: `Delete this ${what}?`,
      description: `${formatCurrency(l.amount)} · ${l.description || l.category} · ${l.date}. The balances change with it.`,
      confirmText: "Delete",
      variant: "destructive",
    });
    if (!confirmed) return;
    try {
      if (l.transfer) await deleteTransfer(l.transfer);
      else if (l.entry) await deleteMoneyEntry(l.entry);
      toast({ title: "Deleted" });
    } catch {
      toast({ title: "Could not delete", description: "Check the connection and try again.", variant: "destructive" });
    }
  };

  const save = async (payload: SheetSave) => {
    if (payload.type === "transfer") {
      if (sheet?.transfer) await updateTransfer(sheet.transfer, payload.input, uid, today);
      else await addTransfer(payload.input, uid, today);
      rememberAccount("transfer", payload.input.fromId);
      toast({ title: sheet?.transfer ? "Saved" : "Money moved", description: `${formatCurrency(payload.input.amount)} · ${accountName(payload.input.fromId)} → ${accountName(payload.input.toId)}` });
    } else {
      if (sheet?.entry) await updateMoneyEntry(sheet.entry, payload.input, uid, today);
      else await addMoneyEntry(payload.input, uid, today);
      rememberAccount(payload.input.kind, payload.input.accountId ?? "");
      toast({
        title: sheet?.entry ? "Saved" : payload.input.kind === "income" ? "Income added" : "Expense added",
        description: `${formatCurrency(payload.input.amount)} · ${payload.input.category}${payload.input.accountId ? ` · ${accountName(payload.input.accountId)}` : ""}`,
      });
    }
    setSheet(null);
  };

  const accountBalances = useMemo(() => new Map([...accountFigures(accounts, ledger)].map(([id, f]) => [id, f.balance])), [accounts, ledger]);

  return (
    <div className="space-y-4 pb-28 sm:pb-6">
      {ConfirmDialog}

      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-xl md:text-2xl font-bold text-foreground">Income &amp; Expenses</h1>
          <p className="text-muted-foreground text-xs md:text-sm mt-0.5">
            Where the money is, and where it went{!canEdit && " · view only"}
          </p>
        </div>
        <div className="flex gap-2 shrink-0">
          {canEdit && (
            <button onClick={() => setManaging({})} data-test="manage-accounts" aria-label="Accounts"
              className="h-11 px-3 rounded-xl border border-border bg-card text-foreground text-sm font-medium flex items-center gap-2 hover:bg-accent">
              <Landmark size={16} /> <span className="hidden sm:inline">Accounts</span>
            </button>
          )}
          <button onClick={exportCsv} disabled={shown.length === 0} aria-label="Download CSV"
            className="h-11 px-3 rounded-xl border border-border bg-card text-foreground text-sm font-medium flex items-center gap-2 hover:bg-accent disabled:opacity-40">
            <Download size={16} /> <span className="hidden sm:inline">CSV</span>
          </button>
        </div>
      </div>

      {/* The hero: money now, and what moved this period. */}
      <div className="rounded-3xl border border-border bg-gradient-to-br from-card to-accent/30 p-5 sm:p-6" data-test="hero">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{heroLabel}{selected === "none" ? "" : " · now"}</p>
        {loading ? <div className="h-10 mt-2 w-48 rounded bg-muted animate-pulse" /> : (
          <p className={`mt-1 font-mono text-4xl sm:text-5xl font-bold tabular-nums tracking-tight break-all ${heroValue < 0 ? "text-destructive" : "text-foreground"}`} data-test="hero-total">
            {heroValue < 0 ? "−" : ""}{formatCurrency(Math.abs(heroValue))}
          </p>
        )}
        <p className="mt-3 text-xs text-muted-foreground">{periodLabel(period)}</p>
        <div className="mt-1.5 grid grid-cols-2 gap-2">
          <div className="rounded-2xl bg-success/10 px-3 py-2.5 min-w-0">
            <p className="flex items-center gap-1 text-[11px] font-medium text-success"><ArrowDownLeft size={13} /> Money in</p>
            <p className="font-mono text-base sm:text-lg font-bold text-success tabular-nums break-all" data-test="total-income">{formatCurrency(periodTotals.income)}</p>
          </div>
          <div className="rounded-2xl bg-destructive/10 px-3 py-2.5 min-w-0">
            <p className="flex items-center gap-1 text-[11px] font-medium text-destructive"><ArrowUpRight size={13} /> Money out</p>
            <p className="font-mono text-base sm:text-lg font-bold text-destructive tabular-nums break-all" data-test="total-expense">{formatCurrency(periodTotals.expense)}</p>
          </div>
        </div>
      </div>

      {!loading && hint && (
        <div className="rounded-2xl border border-warning/40 bg-warning/10 px-4 py-3 flex items-center gap-3" data-test="before-opening-hint" role="status">
          <AlertTriangle size={18} className="shrink-0 text-warning" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-foreground">{hint.account.name} balance skips {hint.count} earlier {hint.count === 1 ? "entry" : "entries"}</p>
            <p className="text-xs text-muted-foreground">Dated before {hint.account.openingDate || "its opening date"} · {formatCurrency(hint.income)} in, {formatCurrency(hint.expense)} out</p>
          </div>
          {canEdit && (
            <button onClick={() => setManaging({ editId: hint.account.id })} data-test="fix-balance"
              className="shrink-0 h-10 px-4 rounded-xl bg-primary text-primary-foreground text-sm font-semibold">Fix</button>
          )}
        </div>
      )}

      {live.length === 0 && !loading ? (
        <button onClick={() => canEdit && setManaging({})} disabled={!canEdit}
          className="w-full rounded-2xl border border-dashed border-primary/50 bg-primary/5 p-5 text-left">
          <p className="font-medium text-foreground">{canEdit ? "Set up your accounts" : "No accounts yet"}</p>
          <p className="text-sm text-muted-foreground mt-1">DTS bank, Cash, a personal account … type what each holds today, and every sale, salary and entry moves it from then on.</p>
        </button>
      ) : (
        <AccountStrip accounts={live} figures={figures} selected={selected} onSelect={setSelected} hasUnassigned={hasUnassigned} total={total} loading={loading} flagged={new Set([...before].filter(([, b]) => b.count > 0).map(([id]) => id))} />
      )}

      <PeriodFilterBar value={period} onChange={setPeriod} />

      <div className="flex border-b border-border" role="tablist" aria-label="View">
        {([["activity", "Activity"], ["insights", "Insights"]] as const).map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`h-11 px-5 text-sm font-medium border-b-2 -mb-px transition-colors ${tab === k ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}>{label}</button>
        ))}
      </div>

      {tab === "activity" ? (
        <ActivityList lines={shown} loading={loading} today={today} nameOfAccount={accountName} nameOfUser={userName} isUncounted={isUncounted} canEdit={canEdit}
          kind={kind} onKind={setKind} search={search} onSearch={setSearch}
          onEdit={(l) => setSheet(l.transfer ? { mode: "transfer", transfer: l.transfer } : l.entry ? { mode: l.entry.kind, entry: l.entry } : null)}
          onDelete={remove}
          emptyNote={ledger.length === 0 ? "Nothing recorded yet. Tap + to add the first income or expense." : `Nothing for ${periodLabel(period)}`} />
      ) : (
        <Insights accounts={selectedAccount ? [selectedAccount] : live} figures={figures} periodLines={scopedPeriod} allLines={scopedAll} basis={basis} chartEnd={chartEnd} nameOfUser={userName} />
      )}

      {canEdit && (
        <>
          {/* Phone: one round button, always under the thumb. Desktop: the three actions in the open. */}
          <div className="hidden sm:flex fixed bottom-6 right-6 z-40 gap-2">
            <button onClick={() => setSheet({ mode: "transfer" })} className="h-12 px-4 rounded-full border border-border bg-card shadow-lg text-sm font-medium text-foreground flex items-center gap-2 hover:bg-accent" data-test="add-transfer">
              <ArrowLeftRight size={16} /> Move money
            </button>
            <button onClick={() => setSheet({ mode: "income" })} className="h-12 px-5 rounded-full bg-success text-white shadow-lg text-sm font-semibold flex items-center gap-2 hover:bg-success/90" data-test="add-income" aria-label="Add income">
              <Plus size={16} /> Income
            </button>
            <button onClick={() => setSheet({ mode: "expense" })} className="h-12 px-5 rounded-full bg-primary text-primary-foreground shadow-lg text-sm font-semibold flex items-center gap-2 hover:bg-primary/90" data-test="add-expense" aria-label="Add expense">
              <Plus size={16} /> Expense
            </button>
          </div>
          {/* Phone: a bar of three named buttons. A lone "+" hid the income button and sat on top of the amounts. */}
          <div className="sm:hidden fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 backdrop-blur px-3 pt-2 pb-[calc(0.75rem+env(safe-area-inset-bottom))] flex gap-2" data-test="add-bar">
            <button onClick={() => setSheet({ mode: "income" })} data-test="add-income-bar" className="flex-1 h-12 rounded-xl bg-success text-white text-sm font-semibold flex items-center justify-center gap-1.5 active:scale-95 transition-transform"><Plus size={16} /> Income</button>
            <button onClick={() => setSheet({ mode: "expense" })} data-test="add-expense-bar" className="flex-1 h-12 rounded-xl bg-primary text-primary-foreground text-sm font-semibold flex items-center justify-center gap-1.5 active:scale-95 transition-transform"><Plus size={16} /> Expense</button>
            <button onClick={() => setSheet({ mode: "transfer" })} data-test="add-transfer-bar" aria-label="Move money between accounts" className="h-12 px-4 rounded-xl border border-border bg-card text-foreground text-sm font-medium flex items-center justify-center gap-1.5 active:scale-95 transition-transform"><ArrowLeftRight size={16} /> Move</button>
          </div>
        </>
      )}

      {canEdit && sheet && (
        <AddMoneySheet
          mode={sheet.mode} entry={sheet.entry} transfer={sheet.transfer} accounts={live} today={today}
          usedCategories={knownCategories(entries, sheet.mode === "transfer" ? "all" : sheet.mode)}
          defaultAccountId={defaultAccountId}
          onManageAccounts={() => { setSheet(null); setManaging({}); }}
          onClose={() => setSheet(null)} onSave={save}
        />
      )}

      {canEdit && managing && (
        <AccountsSheet
          accounts={sortAccounts(accounts)} balances={accountBalances} before={before} startEditId={managing.editId} today={today} onClose={() => setManaging(false)}
          onSave={async (input, existing) => {
            if (existing) await updateAccount(existing, input, uid, today, accounts);
            else await addAccount(input, uid, today, accounts);
            toast({ title: existing ? "Account saved" : "Account added", description: input.name });
          }}
          onArchive={async (a, archived) => {
            try { await setAccountArchived(a, archived); toast({ title: archived ? "Archived" : "Restored", description: a.name }); }
            catch { toast({ title: "Could not change the account", variant: "destructive" }); }
          }}
        />
      )}
    </div>
  );
}
