import SalaryCreditedBanner from "@/components/payroll/SalaryCreditedBanner";
import { useState, useEffect, useMemo, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useAuthStore } from "@/store/authStore";
import { useToast } from "@/hooks/use-toast";
import { formatCurrency } from "@/utils/formatters";
import { format } from "date-fns";
import type { Lead } from "@/types";
import { motion } from "framer-motion";
import { Phone, CheckCircle, Clock, TrendingUp, AlertCircle, LogIn, LogOut, Loader2, Send } from "lucide-react";
import DashboardDayPicker from "@/components/dashboard/DayPicker";
import SalesEarningsCard from "@/components/sales/SalesEarningsCard";
import SmmRenewalsCard from "@/components/smm/SmmRenewalsCard";
import { useSalesEarnings } from "@/hooks/useSalesEarnings";
import { useMyLeads } from "@/hooks/useMyLeads";
import { useToday } from "@/hooks/useToday";
import { payPeriodForDate, payPeriodLabel, currentPayMonth } from "@/utils/payrollEngine";
import { dailyTargetOf, monthlyTargetOf } from "@/utils/salesTargets";
import { collectedInRange } from "@/utils/salePayments";
import {
  recordCheckIn, recordCheckOut, watchTodayCheckin, buildCheckInMessage, buildCheckOutReport,
  reportWhatsAppUrl, type SalesCheckin,
} from "@/services/salesCheckin";

const statVariant = (i: number) => ({
  initial: { opacity: 0, y: 16 },
  animate: { opacity: 1, y: 0, transition: { delay: i * 0.08 } },
});

/**
 * A figure made from the member's leads, or — until the leads have arrived — a small grey bar in its
 * place (2027-01-02). The bar is 1em tall and sits on the text's own line, so the card keeps its size
 * and nothing jumps when the number lands. Everything else on the page shows at once. `bg-foreground/10`,
 * not `bg-muted`: in the dark theme `--muted` equals `--card`, so the bar was invisible.
 */
function LeadFigure({ loading, width = "w-10", children }: { loading: boolean; width?: string; children: ReactNode }) {
  if (!loading) return <>{children}</>;
  return <span aria-hidden data-test="lead-figure-loading" className={`inline-block h-[1em] ${width} rounded bg-foreground/10 align-middle animate-pulse`} />;
}

export default function SalesMemberDashboard() {
  const user = useAuthStore((s) => s.user);
  const navigate = useNavigate();
  // Shared session-wide listener (see hooks/useMyLeads.ts) — not a page-local subscription.
  const { leads, loading } = useMyLeads();
  const [selectedDate, setSelectedDate] = useState<Date | undefined>(undefined);

  // Total pay this cycle — salary + incentives on verified sales, the same figure as My Salary.
  // Shown here as day-to-day motivation, independent of the date filter above.
  const earnings = useSalesEarnings({
    memberId: user?.uid,
    monthlySalary: user?.salary || 0,
    earningsOption: user?.earningsOption,
    // The 75% gate, so this figure is the one the member is actually owed.
    dailyTarget: dailyTargetOf(user),
    // The salary, plan and target that applied in the period (utils/payTerms, 2026-10-15).
    payHistory: user?.payHistory,
  });

  /*
    ── Every figure below, computed once per snapshot (2027-01-02, performance audit) ────────────
    About twelve filter / reduce passes over the member's whole lead list (~3,000 for a long-serving
    member) ran on EVERY render — a toast, the check-in card ticking, the earnings card arriving — and
    each pass formatted each lead's date again. They are now memoized on the leads, the picked day and
    today's date (all primitives or the store's own array, which keeps its identity between snapshots
    that did not touch a lead, see utils/snapshotList), and each lead's / sale's day is formatted once.
    The rules are unchanged: the same filters, the same sums, the same order.
  */
  const dateStr = selectedDate ? format(selectedDate, "yyyy-MM-dd") : null;
  const todayStr = format(new Date(), "yyyy-MM-dd");
  // Monthly target runs on the business pay cycle — 10th → 9th of next month (the same cycle the
  // leaderboard and every salary screen use), NOT all-time and NOT the calendar month. Taken from
  // the one pay-period function rather than rebuilt here, so it cannot drift from the rest.
  const { start: cycleStart, end: cycleEnd } = payPeriodForDate(new Date());

  /**
   * Each lead's day and each sale with its day — formatted once per snapshot, not once per pass.
   *
   * A lead's day for the date filter is `lastUpdated`, else `createdAt` (unchanged). A sale belongs to
   * the day the MEMBER SUBMITTED it — never lead.lastUpdated, which the admin's approve/reject bumps
   * (that made a yesterday sale show up as today's sale once verified today). Same submittedAt-first
   * rule the leaderboard and settlements use.
   *
   * Rejected sales are failed sales — excluded from every revenue/target figure (matches the sales
   * admin dashboard, so both sides always show the same numbers).
   */
  const { leadDays, allSaleItems } = useMemo(() => {
    const dayOf = (seconds?: number) => (seconds ? format(new Date(seconds * 1000), "yyyy-MM-dd") : null);
    return {
      leadDays: leads.map((l) => ({ lead: l, day: dayOf(l.lastUpdated?.seconds || l.createdAt?.seconds) })),
      allSaleItems: leads.flatMap((l) =>
        (l.saleItems || (l.saleDetails ? [l.saleDetails] : []))
          .filter((item) => item.verificationStatus !== "rejected")
          .map((item) => ({ item, lead: l, day: dayOf(item.submittedAt?.seconds ?? l.createdAt?.seconds) })),
      ),
    };
  }, [leads]);

  /** The picked day's leads and sales (everything when no day is picked). */
  const dayFigures = useMemo(() => {
    const filtered = dateStr ? leadDays.filter((r) => r.day === dateStr).map((r) => r.lead) : leads;
    const countStatus = (status: Lead["status"]) => filtered.filter((l) => l.status === status).length;
    // Revenue for the selected day = items SUBMITTED that day (all items when no date picked).
    const revenueItems = dateStr ? allSaleItems.filter((r) => r.day === dateStr) : allSaleItems;
    return {
      total: filtered.length,
      called: filtered.filter((l) => l.status !== "not_called").length,
      answered: countStatus("answered"),
      buyers: filtered.filter((l) => l.saleDone).length,
      notCalled: countStatus("not_called"),
      notAnswered: countStatus("not_answered"),
      callLater: countStatus("call_later"),
      notInterested: countStatus("not_interested"),
      // Sales, not customers who bought: the number the sales admin's dashboard shows for this member.
      salesDone: revenueItems.length,
      pendingVerification: revenueItems.filter(({ item }) => item.verificationStatus === "pending").length,
      totalRevenue: revenueItems.reduce((sum, { item }) => sum + (item.amount || 0), 0),
    };
  }, [leads, leadDays, allSaleItems, dateStr]);
  const { total, called, answered, buyers, salesDone, pendingVerification, totalRevenue } = dayFigures;
  const conversionRate = total > 0 ? ((buyers / total) * 100).toFixed(1) : "0";
  // Both derived from the one stored figure — see utils/salesTargets.
  const dailyTarget = dailyTargetOf(user);
  const monthlyTarget = monthlyTargetOf(user);

  /**
   * Target progress counts VERIFIED sales, with anything still waiting shown beside it.
   *
   * ── The contradiction this removes ────────────────────────────────────────────────────────
   * These cards used to count every non-rejected sale while the incentive gate on the earnings
   * card counted only verified ones, so the same cycle appeared twice on one screen with two
   * different answers — "17% achieved" above, "you are at 10%" below. A member cannot act on a
   * screen that disagrees with itself, and the half that decides their money is the verified one.
   *
   * The pending figure is not hidden: it is what turns "why is my progress lower than my sales?"
   * into a reason to chase the admin, so it is shown as its own number rather than folded in.
   *
   * Today's number, counted exactly as the leaderboard counts it.
   *
   * Two things had to change to make the two screens agree, and both were wrong here rather than
   * there:
   *
   *  1. **Money collected, not price agreed.** The leaderboard sums PAYMENTS in the window, so a
   *     sale taken with an advance counts the advance today and the balance on the day it is
   *     collected. Summing the whole sale price on the day it was recorded put ₹19,615 next to the
   *     board's ₹14,615 for the same member on the same day.
   *  2. **Not verified-only.** A daily target is the answer to "did I hit my number today", and a
   *     sale made today has not been approved yet — it usually cannot be until tomorrow. Measuring
   *     it on verified sales made the card read ₹0 every afternoon however much somebody sold,
   *     which is worse than no card at all. The verified basis belongs to the incentive gate,
   *     where the money is decided; it does not belong here.
   */
  const { cycleVerified, cyclePending, todayRevenue, todayPending } = useMemo(() => {
    let cycleVerified = 0, cyclePending = 0, todayRevenue = 0, todayPending = 0;
    for (const { item, lead } of allSaleItems) {
      const inCycle = collectedInRange(item, lead, cycleStart, cycleEnd);
      const today = collectedInRange(item, lead, todayStr, todayStr);
      if (item.verificationStatus === "verified") cycleVerified += inCycle;
      else { cyclePending += inCycle; todayPending += today; }
      todayRevenue += today;
    }
    return { cycleVerified, cyclePending, todayRevenue, todayPending };
  }, [allSaleItems, cycleStart, cycleEnd, todayStr]);
  const monthlyProgress = monthlyTarget > 0 ? Math.min((cycleVerified / monthlyTarget) * 100, 100) : 0;
  const dailyProgress = dailyTarget > 0 ? Math.min((todayRevenue / dailyTarget) * 100, 100) : 0;

  const stats = [
    { label: selectedDate ? "Active Leads" : "Total Leads", value: total, icon: Phone, color: "text-info" },
    { label: "Called", value: called, icon: Clock, color: "text-warning" },
    { label: "Answered", value: answered, icon: CheckCircle, color: "text-success" },
    { label: "Sales Done", value: salesDone, icon: TrendingUp, color: "text-primary" },
    { label: "Pending Verify", value: pendingVerification, icon: AlertCircle, color: "text-role-sales-admin" },
    /*
      All-time unless a day is picked, and it says so.

      Unlabelled, this sat directly above two cycle-based target cards showing far smaller figures,
      and read as "revenue this period" — which made the targets underneath look broken rather than
      the label look vague.
    */
    {
      label: selectedDate ? "Revenue (this day)" : "Revenue (all time)",
      value: formatCurrency(totalRevenue),
      icon: TrendingUp,
      color: "text-success",
    },
  ];

  const statusBreakdown = [
    { label: "Not Called", count: dayFigures.notCalled, color: "bg-muted-foreground" },
    { label: "Answered", count: answered, color: "bg-info" },
    { label: "Not Answered", count: dayFigures.notAnswered, color: "bg-warning" },
    { label: "Call Later", count: dayFigures.callLater, color: "bg-role-main-admin" },
    { label: "Not Interested", count: dayFigures.notInterested, color: "bg-destructive" },
  ];

  /*
    No whole-page skeleton any more (2027-01-02). The page used to show only grey boxes until EVERY
    lead had arrived — hiding the check-in button, the SMM renewals and the earnings card, none of
    which read the leads. Now the page is there at once and only the figures made from the leads wait,
    each as a small grey bar in its own place and size (`<LeadFigure>`), so nothing moves when they
    land. Check Out waits for the leads too: its WhatsApp report is built from them.
  */

  return (
    <div className="space-y-6">
      <SalaryCreditedBanner />
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-foreground">Dashboard</h1>
          <p className="text-muted-foreground text-sm mt-1">
            {selectedDate ? `Activity on ${format(selectedDate, "dd/MM/yyyy")}` : `Welcome back, ${user?.name}`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <DashboardDayPicker selectedDate={selectedDate} onSelect={setSelectedDate} />
          {selectedDate && (
            <button onClick={() => setSelectedDate(undefined)} className="text-xs text-muted-foreground hover:text-foreground transition-colors">
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Daily check-in / check-out — drives monthly attendance */}
      {user && <CheckinCard user={{ uid: user.uid, name: user.name }} leads={leads} leadsLoading={loading} />}

      {/* Their social media clients and the money in renewing them — renewing is the salesperson's job. */}
      {user && <SmmRenewalsCard user={user} />}

      {/* Total earnings this cycle — salary + incentives, the same figure as My Salary. Tap to
          open the full breakdown. */}
      <SalesEarningsCard
        loading={earnings.loading}
        totalEarnings={earnings.totalEarnings}
        salaryPayable={earnings.salaryPayable}
        commission={earnings.commission}
        incentiveWithheld={earnings.incentiveWithheld}
        commissionBeforeTarget={earnings.commissionBeforeTarget}
        achievement={earnings.achievement}
        incentiveShortfall={earnings.incentiveShortfall}
        salesSoFar={earnings.salesBase}
        subtitle={earnings.salary.period
          ? `Cycle ${format(new Date(`${earnings.salary.period.start}T00:00:00`), "dd MMM")} – ${format(new Date(`${earnings.salary.period.end}T00:00:00`), "dd MMM")}`
          : undefined}
        onClick={() => navigate("/sales/salary")}
      />

      {(dailyTarget > 0 || monthlyTarget > 0) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {dailyTarget > 0 && (
            <div className="bg-card border border-border rounded-xl p-4">
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                <h2 className="font-display font-semibold text-foreground text-sm">Daily Target</h2>
                <span className="font-mono text-xs text-muted-foreground">
                  <LeadFigure loading={loading} width="w-14">{formatCurrency(todayRevenue)}</LeadFigure> / {formatCurrency(dailyTarget)}
                </span>
              </div>
              <div className="h-2 bg-border rounded-full overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${dailyProgress}%` }}
                  transition={{ duration: 1, ease: "easeOut" }}
                  className={`h-full rounded-full ${dailyProgress >= 100 ? "bg-success" : "bg-primary"}`}
                />
              </div>
              <p className="mt-1.5 text-[10px] text-muted-foreground">
                <LeadFigure loading={loading} width="w-6">{dailyProgress.toFixed(0)}%</LeadFigure> achieved
                {todayPending > 0 && (
                  <span className="text-warning"> · {formatCurrency(todayPending)} still to be approved</span>
                )}
              </p>
            </div>
          )}
          {monthlyTarget > 0 && (
            <div className="bg-card border border-border rounded-xl p-4">
              {/*
                Stacked, not a two-column row.

                The heading names the pay period — "Monthly Target · August 2026 (10 Aug – 09 Sep)"
                — which on a phone ran straight into the figure beside it and printed
                "…(10₹78,160 /". A wrapping flex row keeps them apart at every width, and the
                figure is given its own line to sit on rather than fighting for the same one.
              */}
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                {/* The period is context, not the heading — set smaller and in muted type so
                    "Monthly Target" reads as the title rather than competing with a date range
                    the same size as itself. */}
                <h2 data-test="monthly-target-heading" className="min-w-0 font-display text-sm font-semibold text-foreground">
                  Monthly Target{" "}
                  <span className="text-[11px] font-normal text-muted-foreground">
                    · {payPeriodLabel(currentPayMonth())}
                  </span>
                </h2>
                <span className="shrink-0 font-mono text-xs text-muted-foreground">
                  <LeadFigure loading={loading} width="w-14">{formatCurrency(cycleVerified)}</LeadFigure> / {formatCurrency(monthlyTarget)}
                </span>
              </div>
              <div className="h-2 bg-border rounded-full overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${monthlyProgress}%` }}
                  transition={{ duration: 1, ease: "easeOut" }}
                  className={`h-full rounded-full ${monthlyProgress >= 100 ? "bg-success" : "bg-primary"}`}
                />
              </div>
              <p className="mt-1.5 text-[10px] leading-relaxed text-muted-foreground">
                <LeadFigure loading={loading} width="w-6">{monthlyProgress.toFixed(0)}%</LeadFigure> achieved · cycle {format(new Date(cycleStart), "dd MMM")} → {format(new Date(cycleEnd), "dd MMM")}
                {cyclePending > 0 && (
                  <span className="text-warning"> · {formatCurrency(cyclePending)} awaiting approval, not counted yet</span>
                )}
              </p>
            </div>
          )}
        </div>
      )}


      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        {stats.map((s, i) => (
          <motion.div key={s.label} {...statVariant(i)} className="bg-card border border-border rounded-xl p-4">
            <div className="flex items-center gap-2 mb-2">
              <s.icon size={16} className={s.color} />
              <span className="text-xs text-muted-foreground">{s.label}</span>
            </div>
            <p className="font-display font-bold text-xl text-foreground"><LeadFigure loading={loading} width="w-12">{s.value}</LeadFigure></p>
          </motion.div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-card border border-border rounded-xl p-5">
          <h2 className="font-display font-semibold text-foreground mb-4">Lead Status Breakdown</h2>
          <div className="space-y-3">
            {statusBreakdown.map((s) => (
              <div key={s.label} className="flex items-center gap-3">
                <div className={`w-3 h-3 rounded-full ${s.color}`} />
                <span className="text-sm text-foreground flex-1">{s.label}</span>
                <span className="text-sm font-mono text-muted-foreground"><LeadFigure loading={loading} width="w-6">{s.count}</LeadFigure></span>
                <div className="w-24 h-2 bg-border rounded-full overflow-hidden">
                  <div className={`h-full rounded-full ${s.color}`} style={{ width: `${total > 0 ? (s.count / total) * 100 : 0}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl p-5">
          <h2 className="font-display font-semibold text-foreground mb-4">Performance</h2>
          <div className="space-y-4">
            <div className="flex justify-between items-center">
              <span className="text-sm text-muted-foreground">Conversion Rate</span>
              <span className="font-display font-bold text-foreground text-lg"><LeadFigure loading={loading} width="w-12">{conversionRate}%</LeadFigure></span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-sm text-muted-foreground">Avg Sale Value</span>
              <span className="font-display font-bold text-foreground text-lg">
                <LeadFigure loading={loading} width="w-16">{salesDone > 0 ? formatCurrency(totalRevenue / salesDone) : "—"}</LeadFigure>
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-sm text-muted-foreground">Call Rate</span>
              <span className="font-display font-bold text-foreground text-lg">
                <LeadFigure loading={loading} width="w-10">{total > 0 ? ((called / total) * 100).toFixed(0) : 0}%</LeadFigure>
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ─── Daily Check-In / Check-Out ─── */

function fmtTs(ts: any): string {
  const s = ts?.seconds;
  return s ? format(new Date(s * 1000), "hh:mm a") : "—";
}

/**
 * `leadsLoading`: the page no longer waits for the leads before drawing this card (2027-01-02), but
 * the check-out report IS built from them — so Check Out (and a Resend that has no saved report to
 * send) waits until they are in, rather than sending "0 sales today" to the group.
 */
function CheckinCard({ user, leads, leadsLoading }: { user: { uid: string; name: string }; leads: Lead[]; leadsLoading: boolean }) {
  const { toast } = useToast();
  const [checkin, setCheckin] = useState<SalesCheckin | null>(null);
  const [busy, setBusy] = useState<"in" | "out" | null>(null);

  // Follows the date: a dashboard left open overnight showed yesterday's "Day complete" in the
  // morning, with no Check In button — and a day with no check-in is Absent.
  const today = useToday();
  useEffect(() => watchTodayCheckin(user.uid, setCheckin, today), [user.uid, today]);

  const checkedIn = !!checkin?.checkInAt;
  const checkedOut = !!checkin?.checkOutAt;

  const handleCheckIn = async () => {
    setBusy("in");
    try {
      await recordCheckIn(user);
      window.open(reportWhatsAppUrl(buildCheckInMessage(user.name)), "_blank");
      toast({ title: "Checked in", description: "Check-in recorded — send the WhatsApp message that just opened." });
    } catch (e: any) {
      toast({ title: "Error", description: e?.message || "Check-in failed.", variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const handleCheckOut = async () => {
    setBusy("out");
    try {
      const report = buildCheckOutReport(user.name, leads);
      // Onto the day that was checked in, so a check-out after midnight cannot create the next day's record.
      await recordCheckOut(user, report, checkin?.date);
      window.open(reportWhatsAppUrl(report.reportText), "_blank");
      toast({ title: "Checked out", description: "Progress report ready — send the WhatsApp message that just opened." });
    } catch (e: any) {
      toast({ title: "Error", description: e?.message || "Check-out failed.", variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const resendReport = () => {
    const text = checkin?.reportText || buildCheckOutReport(user.name, leads).reportText;
    window.open(reportWhatsAppUrl(text), "_blank");
  };

  return (
    <div className="bg-card border border-border rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-center gap-3 min-w-0">
        <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
          checkedOut ? "bg-success/15 text-success" : checkedIn ? "bg-info/15 text-info" : "bg-warning/15 text-warning"
        }`}>
          {checkedOut ? <CheckCircle size={18} /> : checkedIn ? <Clock size={18} /> : <LogIn size={18} />}
        </div>
        <div className="min-w-0">
          <p className="font-display font-semibold text-foreground text-sm">
            {checkedOut ? "Day complete" : checkedIn ? "Checked in — working" : "Start your day"}
          </p>
          <p className="text-xs text-muted-foreground">
            {checkedIn ? `In: ${fmtTs(checkin?.checkInAt)}` : "Check in to mark today's attendance"}
            {checkedOut ? ` · Out: ${fmtTs(checkin?.checkOutAt)} · Sales ₹${(checkin?.totalSalesAmount || 0).toLocaleString("en-IN")}` : ""}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {!checkedIn && (
          <button
            onClick={handleCheckIn}
            disabled={busy !== null}
            className="h-9 px-4 rounded-lg bg-success text-white font-display font-semibold text-xs flex items-center gap-1.5 hover:bg-success/90 disabled:opacity-50 transition-colors"
          >
            {busy === "in" ? <Loader2 size={14} className="animate-spin" /> : <LogIn size={14} />} Check In
          </button>
        )}
        {checkedIn && !checkedOut && (
          <button
            onClick={handleCheckOut}
            disabled={busy !== null || leadsLoading}
            className="h-9 px-4 rounded-lg bg-primary text-primary-foreground font-display font-semibold text-xs flex items-center gap-1.5 hover:bg-primary/90 disabled:opacity-50 transition-colors"
          >
            {busy === "out" ? <Loader2 size={14} className="animate-spin" /> : <LogOut size={14} />} Check Out
          </button>
        )}
        {checkedOut && (
          <button
            onClick={resendReport}
            disabled={!checkin?.reportText && leadsLoading}
            className="h-9 px-4 rounded-lg bg-accent border border-border text-foreground font-medium text-xs flex items-center gap-1.5 hover:bg-accent/80 disabled:opacity-50 transition-colors"
          >
            <Send size={13} /> Resend report
          </button>
        )}
      </div>
    </div>
  );
}
