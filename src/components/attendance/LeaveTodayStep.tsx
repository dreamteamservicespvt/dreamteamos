/**
 * "I'm on leave today", inside the check-in popup (owner, 2026-12-23).
 *
 * The same form as My Salary (one leave form in the app), already open on today's date. The popup stays until the
 * request is sent; "Back" only returns to the first question, because a mis-tap must not record anything.
 */
import { ArrowLeft, Loader2 } from "lucide-react";
import LeavePanel from "@/components/payroll/LeavePanel";
import { useSalaryMonth } from "@/hooks/useSalaryMonth";
import type { AppUser } from "@/types";

export default function LeaveTodayStep({ person, date, onBack, onSent }: {
  person: AppUser;
  date: string;
  onBack: () => void;
  onSent: (dayOff: boolean) => void;
}) {
  // The balance and the paid / unpaid sentence come from the same figures as My Salary.
  const salary = useSalaryMonth({ memberId: person.uid, monthlySalary: person.salary || 0, payHistory: person.payHistory });

  return (
    <div className="space-y-4" data-test="leave-today-step">
      <div className="flex items-start gap-2">
        <button type="button" onClick={onBack} aria-label="Back" data-test="leave-today-back"
          className="-ml-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
          <ArrowLeft size={18} />
        </button>
        <div className="min-w-0">
          <h3 className="font-display font-bold text-foreground">Apply for today's leave</h3>
          <p className="text-xs text-muted-foreground">Send the request to finish. You are not checked in.</p>
        </div>
      </div>
      {/* A read that failed must not hold somebody here with a spinner: the form opens without it (a Team Lead who may
          not see salaries is refused the payment record, which the form does not need). */}
      {salary.loading && !salary.error ? (
        <div className="flex h-40 items-center justify-center"><Loader2 className="animate-spin text-muted-foreground" /></div>
      ) : (
        <LeavePanel member={person} month={salary.month} config={salary.config}
          computation={salary.liveComputation} today={{ date, onSent }} />
      )}
    </div>
  );
}
