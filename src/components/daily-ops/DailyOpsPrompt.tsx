import { useEffect, useMemo, useState } from "react";
import { collection, doc, onSnapshot, query, where } from "firebase/firestore";
import { format } from "date-fns";
import { ListChecks, Loader2 } from "lucide-react";
import { db } from "@/services/firebase";
import { useAttendancePerson } from "@/hooks/useAttendancePerson";
import { useAuthStore } from "@/store/authStore";
import { useToast } from "@/hooks/use-toast";
import { usePopupClaim } from "@/hooks/usePopupClaim";
import { useDailyOpsAccess } from "@/hooks/useDailyOpsAccess";
import { PlanExistsError, saveDailyPlan, syncJobItems, watchDailyOpsDay, type DailyOpsDay } from "@/services/dailyOps";
import { buildPlanMessage, jobDone, jobText, longDate, todaysJobs, usableItems, type DailyOpsItem, type JobLike } from "@/utils/dailyOps";
import { MessageCopy, PlanEditor, blankItems } from "./DailyOpsParts";
import type { AppUser, WorkAssignment } from "@/types";

/**
 * The morning Daily Operations popup (2026-12-05, owner): "check-in avvagane popup raavali".
 *
 * Who: full-time, on-site tech members and team leaders (`useDailyOpsAccess`). When: a working day (not a
 * Sunday or an announced holiday), no plan written yet — for a member only AFTER the check-in (the check-in
 * gate comes first), for a team leader (who has no check-in) on the first open of the day. "Later" hides it
 * for this browser session; the plan can always be written from Daily Operations.
 *
 * After Submit it shows the WhatsApp message with Copy.
 *
 * One person, one plan (2026-12-23): a Team Lead linked to their personal account writes the personal account's plan,
 * after its check-in, so neither login asks again.
 */
const LATER_KEY = (uid: string, date: string) => `dailyOpsLater_${uid}_${date}`;

export function assignmentSuggestions(assignments: WorkAssignment[]): string[] {
  return assignments
    .filter((a) => a.status === "assigned" || a.status === "in_progress" || a.status === "editing")
    .map((a) => [a.businessName || a.uniqueId, a.uniqueId && a.businessName ? `(${a.uniqueId})` : ""].filter(Boolean).join(" "))
    .slice(0, 8);
}

/** A job as the Daily Operations rules read it. */
export function jobOf(a: WorkAssignment): JobLike {
  const t = a.assignedAt?.toMillis?.() ?? (a.assignedAtIso ? Date.parse(a.assignedAtIso) : NaN);
  return { id: a.id, assignedTo: a.assignedTo, assignedBy: a.assignedBy, status: a.status, businessName: a.businessName, uniqueId: a.uniqueId, displayTitle: a.displayTitle, assignedMs: Number.isFinite(t) ? t : null };
}

export default function DailyOpsPrompt() {
  const signedIn = useAuthStore((s) => s.user);
  const { person, linked, loading } = useAttendancePerson();
  // Keyed by the person: the linked account arrives a moment after the login, and nothing of one may stay for the other.
  if (loading || !signedIn) return null;
  const user = (linked && person) || signedIn;
  return <PlanPrompt key={user.uid} user={user} />;
}

function PlanPrompt({ user }: { user: AppUser }) {
  const access = useDailyOpsAccess(user);
  const { toast } = useToast();
  const today = format(new Date(), "yyyy-MM-dd");
  const isSunday = new Date(`${today}T00:00:00`).getDay() === 0;
  const isMember = user.role === "tech_member";
  const writer = access === true && (user?.role === "tech_member" || user?.role === "tech_team_leader");

  const [day, setDay] = useState<DailyOpsDay | null | undefined>(undefined);
  const [isHoliday, setIsHoliday] = useState<boolean | null>(null);
  const [checkedIn, setCheckedIn] = useState<boolean | null>(isMember ? null : true);
  const [assignments, setAssignments] = useState<WorkAssignment[]>([]);
  const [later, setLater] = useState(() => !!user && sessionStorage.getItem(LATER_KEY(user.uid, today)) === "1");
  const [items, setItems] = useState<DailyOpsItem[]>(() => blankItems());
  const [saving, setSaving] = useState(false);
  const [sent, setSent] = useState<string | null>(null);

  useEffect(() => {
    if (!writer || !user || isSunday) return;
    const unsubs = [
      watchDailyOpsDay(user.uid, today, setDay),
      onSnapshot(doc(db, "holidays", today), (s) => setIsHoliday(s.exists()), () => setIsHoliday(false)),
    ];
    if (isMember) {
      unsubs.push(onSnapshot(
        query(collection(db, "daily_checkins"), where("memberId", "==", user.uid), where("date", "==", today)),
        (s) => setCheckedIn(!s.empty), () => setCheckedIn(false),
      ));
    }
    // A Team Lead can be given jobs too: today's come into their plan the same way (2026-12-31).
    unsubs.push(onSnapshot(
      query(collection(db, "work_assignments"), where("assignedTo", "==", user.uid)),
      (s) => setAssignments(s.docs.map((d) => ({ id: d.id, ...d.data() } as WorkAssignment))), () => undefined,
    ));
    return () => unsubs.forEach((u) => u());
  }, [writer, user?.uid, today, isSunday, isMember]); // eslint-disable-line react-hooks/exhaustive-deps

  const suggestions = useMemo(() => assignmentSuggestions(assignments), [assignments]);
  // Jobs the Tech Lead or the tech admin assigned today from 10 AM: in the plan by themselves, completed with the job (owner, 2026-12-31).
  const jobs = useMemo(() => todaysJobs(assignments.map(jobOf), user.uid, today), [assignments, user.uid, today]);
  const jobKey = jobs.map((j) => `${j.id}:${jobDone(j.status) ? 1 : 0}`).join("|");
  const dayKey = day ? `${day.id}:${day.reportSubmittedAt ? 1 : 0}:${usableItems(day.items).map((i) => `${i.id}${i.jobId || ""}${i.status || ""}`).join(",")}` : "";
  useEffect(() => {
    if (!day || day.reportSubmittedAt || !jobs.length || !usableItems(day.items).length) return;
    syncJobItems(day.id, jobs).catch(() => undefined);
  }, [jobKey, dayKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // No plan yet: today's jobs are already in the editor; the person adds the rest.
  useEffect(() => {
    if (day !== null || !jobs.length) return;
    setItems((now) => {
      const fresh = jobs.filter((j) => !now.some((i) => i.jobId === j.id)).map((j) => ({ id: `job_${j.id}`, text: jobText(j), jobId: j.id, status: jobDone(j.status) ? ("done" as const) : null }));
      if (!fresh.length) return now;
      const typed = now.filter((i) => i.text.trim());
      return [...typed, ...fresh, { id: Math.random().toString(36).slice(2, 10), text: "" }];
    });
  }, [jobKey, day === null]); // eslint-disable-line react-hooks/exhaustive-deps
  const needed = writer && !isSunday && isHoliday === false && checkedIn === true && day === null && !later;
  const show = needed || !!sent;
  usePopupClaim("daily_ops", show);

  if (!show || !user) return null;

  const submit = async () => {
    if (!usableItems(items).length || saving) return;
    setSaving(true);
    try {
      await saveDailyPlan(user, today, items);
      setSent(buildPlanMessage(user.name, today, items));
    } catch (e) {
      // Written on another device a moment ago: that plan stays, this popup goes.
      if (e instanceof PlanExistsError) { toast({ title: "Plan already saved", description: e.message }); close(); return; }
      toast({ title: "Not saved", description: "Check the connection and try again.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };
  const close = () => {
    sessionStorage.setItem(LATER_KEY(user.uid, today), "1");
    setLater(true);
    setSent(null);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" data-test="daily-ops-prompt">
      <div role="dialog" aria-label="Daily Operations" className="max-h-[90vh] w-full max-w-md space-y-4 overflow-y-auto rounded-xl border border-border bg-card p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary"><ListChecks size={20} /></div>
          <div className="min-w-0">
            <h3 className="font-display font-bold text-foreground">{sent ? "Plan saved — send it on WhatsApp" : "Today's Daily Operations"}</h3>
            <p className="text-xs text-muted-foreground">{longDate(today)} · {sent ? "Copy and paste it in the group" : "List your works, most important first"}</p>
          </div>
        </div>

        {sent ? (
          <>
            <MessageCopy text={sent} />
            <button type="button" onClick={close} className="h-10 w-full rounded-lg border border-border text-sm font-semibold text-foreground hover:bg-muted">Done</button>
          </>
        ) : (
          <>
            <PlanEditor items={items} onChange={setItems} suggestions={suggestions} />
            <div className="flex gap-2">
              <button type="button" onClick={close} className="h-10 flex-1 rounded-lg border border-border text-sm text-muted-foreground hover:bg-muted">Later</button>
              <button type="button" onClick={submit} disabled={saving || !usableItems(items).length}
                className="flex h-10 flex-[2] items-center justify-center gap-2 rounded-lg bg-primary text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
                {saving && <Loader2 size={14} className="animate-spin" />} Submit
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
