import { useMemo } from "react";
import { Download, Loader2 } from "lucide-react";
import { useMonthPayroll } from "@/hooks/useMonthPayroll";
import { isLinePaid } from "@/services/payrollRun";
import { EMPLOYMENT_LABELS, employmentOf } from "@/services/employment";
import { formatDayCount, payPeriodLabel, payableDays } from "@/utils/payrollEngine";
import { downloadText, toCsv } from "@/utils/salaryPayout";
import { formatCurrency } from "@/utils/formatters";
import type { AppUser } from "@/types";

/**
 * Work Done → "Videos, attendance and salary" (owner, 2026-12-10): for the pay period shown, every member
 * on screen (the Full-time / Part-time filter above it applies) with the videos they finished, their
 * attendance (present / half / leave / absent, days paid of working days) and the salary it gives —
 * Payroll's own figure (`useMonthPayroll`: attendance → `computeSalary` → `netPayable`; the amount paid once
 * Payroll / Pay Salary paid it). Download gives the same table as a CSV for Excel.
 */
export default function WorkPayTable({ members, month, videosByUid }: {
  members: AppUser[];
  month: string;
  videosByUid: Map<string, number>;
}) {
  const { loading, error, rows } = useMonthPayroll(members, month);
  const label = payPeriodLabel(month);

  const table = useMemo(() => rows.map(r => {
    const c = r.computation;
    return {
      name: r.member.name ?? "",
      type: EMPLOYMENT_LABELS[employmentOf(r.member.employmentType)],
      videos: videosByUid.get(r.member.uid) ?? 0,
      present: c.fullDays,
      half: c.halfDays,
      leave: c.paidLeaveDays + c.unpaidLeaveDays,
      absent: c.absentDays,
      paidDays: payableDays(c),
      workingDays: c.workingDays,
      salary: r.netSalary,
      status: isLinePaid(r.line) ? "Paid" : "Not paid",
    };
  }).sort((a, b) => b.videos - a.videos || a.name.localeCompare(b.name)), [rows, videosByUid]);

  const download = () => {
    const head = ["Name", "Type", "Videos", "Present", "Half days", "Leave", "Absent", "Days paid", "Working days", "Salary (₹)", "Status"];
    const body = table.map(t => [t.name, t.type, t.videos, t.present, t.half, t.leave, t.absent, t.paidDays, t.workingDays, Math.round(t.salary), t.status]);
    const total = ["Total", "", table.reduce((s, t) => s + t.videos, 0), "", "", "", "", "", "", Math.round(table.reduce((s, t) => s + t.salary, 0)), ""];
    downloadText(`work-salary-${month}.csv`, toCsv([[`Work done & salary — ${label}`], head, ...body, total]));
  };

  return (
    <div className="rounded-xl border border-border bg-card p-4 mt-4" data-test="work-pay-table">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h3 className="font-semibold text-foreground">Videos, attendance & salary</h3>
          <p className="text-xs text-muted-foreground">Pay period {label} · salary from attendance, as in Payroll</p>
        </div>
        <button type="button" onClick={download} disabled={loading || !!error || table.length === 0} data-test="work-pay-download"
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm border border-border hover:bg-accent disabled:opacity-50">
          <Download className="w-4 h-4" /> Download (Excel)
        </button>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">{error}</p>
      ) : loading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground py-4"><Loader2 className="w-4 h-4 animate-spin" /> Loading attendance…</div>
      ) : table.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nobody here.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground border-b border-border">
                <th className="py-2 pr-3">Member</th><th className="pr-3 text-right">Videos</th>
                <th className="pr-3 text-right">Present</th><th className="pr-3 text-right">Half</th>
                <th className="pr-3 text-right">Leave</th><th className="pr-3 text-right">Absent</th>
                <th className="pr-3 text-right">Days paid</th><th className="pr-3 text-right">Salary</th><th>Status</th>
              </tr>
            </thead>
            <tbody>
              {table.map(t => (
                <tr key={t.name + t.type} className="border-b border-border/50" data-test="work-pay-row">
                  <td className="py-2 pr-3"><div className="font-medium text-foreground">{t.name}</div><div className="text-[10px] text-muted-foreground">{t.type}</div></td>
                  <td className="pr-3 text-right tabular-nums font-semibold">{t.videos}</td>
                  <td className="pr-3 text-right tabular-nums">{t.present}</td>
                  <td className="pr-3 text-right tabular-nums">{t.half}</td>
                  <td className="pr-3 text-right tabular-nums">{formatDayCount(t.leave)}</td>
                  <td className="pr-3 text-right tabular-nums">{t.absent}</td>
                  <td className="pr-3 text-right tabular-nums whitespace-nowrap">{formatDayCount(t.paidDays)} / {t.workingDays}</td>
                  <td className="pr-3 text-right tabular-nums whitespace-nowrap font-semibold">{formatCurrency(t.salary)}</td>
                  <td className={t.status === "Paid" ? "text-emerald-600 text-xs" : "text-muted-foreground text-xs"}>{t.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
