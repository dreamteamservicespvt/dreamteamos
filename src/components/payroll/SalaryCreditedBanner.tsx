import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { BadgeCheck } from "lucide-react";
import { useAuthStore } from "@/store/authStore";
import { isLinePaid, watchPayrollLine } from "@/services/payrollRun";
import { payPeriodLabel, salaryMonthDue } from "@/utils/payrollEngine";
import { getSalaryRoute } from "@/utils/roleHelpers";
import type { PayrollLine } from "@/types/payroll";

/**
 * "Salary credited" on the member's dashboard (owner, 2026-12-10: "when the admin clicks Paid it should
 * update on their dashboard — this month salary credited"). Reads the ONE payment record for the period
 * being paid now (`payroll_lines/{month}_{uid}` — written by Pay Salary and Payroll alike); shows nothing
 * until it is paid, and nothing on a read error.
 */
export default function SalaryCreditedBanner() {
  const user = useAuthStore(s => s.user);
  const uid = user?.uid;
  const [line, setLine] = useState<PayrollLine | null>(null);
  const month = salaryMonthDue();

  useEffect(() => {
    if (!uid) return;
    return watchPayrollLine(month, uid, setLine, () => setLine(null));
  }, [uid, month]);

  if (!user || !isLinePaid(line)) return null;
  return (
    <Link to={getSalaryRoute(user.role)} data-test="salary-credited"
      className="mb-4 flex items-center gap-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 hover:bg-emerald-500/15">
      <BadgeCheck className="w-6 h-6 text-emerald-600 shrink-0" />
      <div className="min-w-0">
        <div className="font-semibold text-foreground">Salary credited ✅</div>
        <div className="text-xs text-muted-foreground">
          ₹{Math.round(line!.netSalary).toLocaleString("en-IN")} for {payPeriodLabel(month)} has been paid. Tap to see details.
        </div>
      </div>
    </Link>
  );
}
