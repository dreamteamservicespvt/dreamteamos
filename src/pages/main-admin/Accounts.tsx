import { useState, useEffect, useMemo } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { Link } from "react-router-dom";
import { db } from "@/services/firebase";
import { formatCurrency } from "@/utils/formatters";
import { computeProfit } from "@/utils/profitAnalytics";
import { defaultPeriodFilter, periodLabel, withinPeriod } from "@/utils/periodFilter";
import { awaitingApprovalLabel, revenueTotals } from "@/utils/salesRevenue";
import type { AppUser, Lead, WorkAssignment } from "@/types";
import type { PayrollLine } from "@/types/payroll";
import { Wallet, TrendingUp, TrendingDown, Scale } from "lucide-react";

interface Expense {
  id: string;
  addedBy: string;
  date: string;
  category: string;
  description: string;
  amount: number;
  createdAt: any;
}

export default function Accounts() {
  const [allUsers, setAllUsers] = useState<AppUser[]>([]);
  const [payrollLines, setPayrollLines] = useState<PayrollLine[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [leads, setLeads] = useState<any[]>([]);
  const [assignments, setAssignments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // ── Adding money moved to Income & Expenses (2026-12-19) ──
  // This page had its own Add Expense form, a copy of the accounts admin's Daily Expenses. Both became one
  // page, /main-admin/money (pages/shared/IncomeExpenses), which also records income (other_income).

  useEffect(() => {
    let loaded = 0;
    const checkDone = () => { loaded++; if (loaded >= 5) setLoading(false); };
    const unsubs: (() => void)[] = [];
    // Everyone, inactive included — a person paid in the period still cost money in it (as on the Accounts Dashboard).
    unsubs.push(onSnapshot(collection(db, "users"), (snap) => { setAllUsers(snap.docs.map((d) => ({ uid: d.id, ...d.data() } as AppUser))); checkDone(); }));
    unsubs.push(onSnapshot(collection(db, "payroll_lines"), (snap) => { setPayrollLines(snap.docs.map((d) => ({ id: d.id, ...d.data() } as PayrollLine))); checkDone(); }, () => checkDone()));
    unsubs.push(onSnapshot(collection(db, "expenses"), (snap) => {
      setExpenses(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Expense)).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0)));
      checkDone();
    }));
    unsubs.push(onSnapshot(collection(db, "leads"), (snap) => { setLeads(snap.docs.map((d) => ({ id: d.id, ...d.data() }))); checkDone(); }));
    unsubs.push(onSnapshot(collection(db, "work_assignments"), (snap) => { setAssignments(snap.docs.map((d) => ({ id: d.id, ...d.data() }))); checkDone(); }));
    return () => unsubs.forEach((u) => u());
  }, []);

  /*
    ── One period, the P&L's own engine (2026-10-18, whole-app audit D-03) ──
    The net profit here was ALL-TIME revenue (the LAST sale on each lead, pending included, plus the tech side's
    delivered value — the same work a second time) minus ALL-TIME expenses minus ONE month of every active
    person's salary today (an external creator included): -₹1,75,683 while Profit & Loss and the Accounts
    Dashboard said -₹24,099 for the same company and day. The Accounts Dashboard had exactly this fixed on
    2026-10-15; this page now reads the same engine (utils/profitAnalytics.computeProfit) for the same period —
    the pay period running now — so the three screens agree: revenue = approved sales (the one rule,
    utils/salesRevenue), expenses dated in the period, salaries paid where paid (else what applied then, for the
    days so far) and incentives by the payroll rule. The expense list below still shows every entry.
  */
  const period = useMemo(() => defaultPeriodFilter("cycle"), []);
  const profit = useMemo(() => computeProfit({
    filter: period,
    users: allUsers,
    leads: leads as Lead[],
    assignments: assignments as WorkAssignment[],
    expenses,
    payrollLines,
  }), [period, allUsers, leads, assignments, expenses, payrollLines]);
  const awaiting = useMemo(
    () => revenueTotals(leads as Lead[], { inDay: (day) => withinPeriod(day, period) }),
    [leads, period],
  );
  const totalRevenue = profit.totalIncome;
  const totalExpenses = profit.expenses;
  const totalSalaries = profit.techSalary + profit.salesSalary + profit.salesCommission;
  const netProfit = profit.netProfit;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-foreground">Accounts</h1>
          <p className="text-muted-foreground text-sm mt-1">Financial overview and expense tracking · figures for this pay period, <span data-test="main-accounts-period">{periodLabel(period)}</span></p>
        </div>
        <Link
          to="/main-admin/money"
          className="h-10 px-3 md:px-4 rounded-lg bg-primary text-primary-foreground font-display font-semibold text-sm flex items-center gap-2 hover:bg-primary/90 transition-colors"
        >
          <Scale size={14} /> <span className="hidden sm:inline">Income &amp; Expenses</span><span className="sm:hidden">Add</span>
        </Link>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
        <div className="bg-card border border-border rounded-xl p-3 md:p-5">
          <div className="flex items-center gap-2 mb-1"><TrendingUp size={14} className="text-success" /><span className="text-[10px] md:text-xs text-muted-foreground">Revenue (approved sales)</span></div>
          <p className="font-display text-lg md:text-2xl font-bold text-foreground" data-test="main-accounts-revenue">{formatCurrency(totalRevenue)}</p>
          {awaiting.awaitingCount > 0 && (
            <p className="text-[10px] md:text-xs text-muted-foreground mt-1" data-test="main-accounts-awaiting">{awaitingApprovalLabel(awaiting)}</p>
          )}
        </div>
        <div className="bg-card border border-border rounded-xl p-3 md:p-5">
          <div className="flex items-center gap-2 mb-1"><TrendingDown size={14} className="text-destructive" /><span className="text-[10px] md:text-xs text-muted-foreground">Expenses</span></div>
          <p className="font-display text-lg md:text-2xl font-bold text-foreground">{formatCurrency(totalExpenses)}</p>
        </div>
        <div className="bg-card border border-border rounded-xl p-3 md:p-5">
          <div className="flex items-center gap-2 mb-1"><Wallet size={14} className="text-warning" /><span className="text-[10px] md:text-xs text-muted-foreground">Salaries & incentives</span></div>
          <p className="font-display text-lg md:text-2xl font-bold text-foreground">{formatCurrency(totalSalaries)}</p>
        </div>
        <div className="bg-card border border-border rounded-xl p-3 md:p-5">
          <div className="flex items-center gap-2 mb-1"><TrendingUp size={14} className={netProfit >= 0 ? "text-success" : "text-destructive"} /><span className="text-[10px] md:text-xs text-muted-foreground">Net Profit</span></div>
          <p className={`font-display text-lg md:text-2xl font-bold ${netProfit >= 0 ? "text-success" : "text-destructive"}`} data-test="main-accounts-net">{formatCurrency(netProfit)}</p>
        </div>
      </div>

      {/* Expenses */}
      <div className="bg-card border border-border rounded-xl overflow-hidden">
        <div className="px-4 md:px-5 py-4 border-b border-border">
          <h3 className="font-display font-semibold text-foreground">Expenses</h3>
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-elevated/50">
                <th className="text-left px-4 py-3 font-medium text-muted-foreground">Date</th>
                <th className="text-left px-4 py-3 font-medium text-muted-foreground">Category</th>
                <th className="text-left px-4 py-3 font-medium text-muted-foreground">Description</th>
                <th className="text-right px-4 py-3 font-medium text-muted-foreground">Amount</th>
              </tr>
            </thead>
            <tbody>
              {expenses.length === 0 ? (
                <tr><td colSpan={4} className="px-4 py-8 text-center text-muted-foreground text-sm">No expenses recorded yet</td></tr>
              ) : (
                expenses.map((e, i) => (
                  <tr key={e.id} className={`border-b border-border/50 hover:bg-accent/30 transition-colors ${i % 2 === 1 ? "bg-elevated/20" : ""}`}>
                    <td className="px-4 py-3 text-xs font-mono text-muted-foreground">{e.date}</td>
                    <td className="px-4 py-3"><span className="text-xs px-2 py-0.5 rounded-full bg-accent text-foreground">{e.category}</span></td>
                    <td className="px-4 py-3 text-foreground">{e.description}</td>
                    <td className="px-4 py-3 text-right font-mono text-destructive">{formatCurrency(e.amount)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Cards */}
        <div className="md:hidden divide-y divide-border/50">
          {expenses.length === 0 ? (
            <p className="px-4 py-8 text-center text-muted-foreground text-sm">No expenses recorded yet</p>
          ) : (
            expenses.map((e) => (
              <div key={e.id} className="p-3 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs px-2 py-0.5 rounded-full bg-accent text-foreground">{e.category}</span>
                  <span className="font-mono text-sm text-destructive font-medium">{formatCurrency(e.amount)}</span>
                </div>
                <p className="text-sm text-foreground">{e.description}</p>
                <p className="text-[10px] font-mono text-muted-foreground">{e.date}</p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}