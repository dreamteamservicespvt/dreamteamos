/** What a linked Team Lead's My Attendance page adds: the personal account's open work, and its leave (2026-12-23). */
import { Loader2 } from "lucide-react";
import LeavePanel from "@/components/payroll/LeavePanel";
import OpenLinkedAccountButton from "@/components/team/OpenLinkedAccountButton";
import { useSalaryMonth } from "@/hooks/useSalaryMonth";
import type { AppUser, WorkAssignment } from "@/types";

/** My Work, the ad tool and the Flow credits all belong to the personal login, so the work is counted here and opened there. */
export function MyWorkCard({ assignments }: { assignments: WorkAssignment[] }) {
  const todo = assignments.filter((a) => a.status === "assigned" || a.status === "editing").length;
  const going = assignments.filter((a) => a.status === "in_progress").length;
  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3" data-test="my-work-card">
      <div className="min-w-0">
        <h2 className="text-sm font-semibold text-foreground">My work</h2>
        <p className="text-sm text-muted-foreground">{todo + going ? `${todo} to start · ${going} in progress` : "Nothing pending"}</p>
      </div>
      <OpenLinkedAccountButton className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60" />
    </section>
  );
}

export function LinkedLeave({ person }: { person: AppUser }) {
  const salary = useSalaryMonth({ memberId: person.uid, monthlySalary: person.salary || 0, payHistory: person.payHistory });
  // A lead who may not see salaries is refused the payment record; the leave form does not need it.
  if (salary.loading && !salary.error) return <div className="flex h-32 items-center justify-center"><Loader2 className="animate-spin text-muted-foreground" /></div>;
  return <LeavePanel member={person} month={salary.month} config={salary.config} computation={salary.liveComputation} />;
}
