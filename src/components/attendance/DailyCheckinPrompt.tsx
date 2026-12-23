import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { collection, doc, onSnapshot, query, where } from "firebase/firestore";
import { format } from "date-fns";
import { motion, AnimatePresence } from "framer-motion";
import { db } from "@/services/firebase";
import { useToast } from "@/hooks/use-toast";
import { usePopupClaim } from "@/hooks/usePopupClaim";
import { useAttendancePerson } from "@/hooks/useAttendancePerson";
import { useLeaveToday } from "@/hooks/useLeaveToday";
import { getTodayWorkStats, performCheckIn } from "@/utils/attendance";
import SmmDueCard from "@/components/smm/SmmDueCard";
import type { WorkAssignment } from "@/types";
import { CalendarOff, LogIn, Loader2, Sun } from "lucide-react";

// Only for the day somebody is on leave: the form brings the pay engine with it.
const LeaveTodayStep = lazy(() => import("@/components/attendance/LeaveTodayStep"));

/**
 * Shown automatically to tech members on the first website open of each day.
 * MANDATORY: there is no close / "later" — the member must check in, or say they are on leave, to continue.
 * Checking in records attendance and opens WhatsApp with the prefilled
 * attendance + work-status message for the admin.
 *
 * ── Not on a day off ──────────────────────────────────────────────────────────────────────────
 * A member who opens the platform on a Sunday or an announced holiday is not reporting for work —
 * they are finishing a job, answering a client or just looking something up. Blocking the whole app
 * behind a check-in that day recorded attendance nobody owed and taught people to avoid opening it.
 * So on those days the prompt stays away and the platform opens directly. The same two days are the
 * holidays attendance itself resolves (services/techAttendance.resolveStatus): Sundays, and the
 * `holidays/{date}` an admin announced. Checking in by choice from the Dashboard still works.
 *
 * ── Check in, or leave (owner, 2026-12-23) ────────────────────────────────────────────────────
 * Somebody absent today opens the app to apply for leave, and the only button was "Check In Now": to reach the leave
 * form they had to be marked present first. So the popup asks which of the two it is. "I'm on leave today" opens the
 * leave form right here and holds until the request is sent; nothing is written as a check-in. While a full-day request
 * covering today is waiting or approved (`hooks/useLeaveToday`) the popup stays away; rejected or withdrawn, it asks
 * again. A half day or a work-from-home day is a worked day, so after sending it the person still checks in.
 *
 * ── For a Team Lead too (2026-12-23) ──────────────────────────────────────────────────────────
 * A Team Lead login linked to a personal account asks here for THAT account (`hooks/useAttendancePerson`), so nobody
 * signs in twice a day. One check-in per person per day: done in either login, neither asks again.
 */
export default function DailyCheckinPrompt() {
  const { person: user, linked, loading: findingPerson } = useAttendancePerson();
  const { toast } = useToast();
  const todayStr = format(new Date(), "yyyy-MM-dd");
  const isSunday = new Date(`${todayStr}T00:00:00`).getDay() === 0;

  const [hasCheckin, setHasCheckin] = useState<boolean | null>(null);
  const [assignments, setAssignments] = useState<WorkAssignment[] | null>(null);
  const [checkingIn, setCheckingIn] = useState(false);
  const [step, setStep] = useState<"ask" | "leave">("ask");
  /** Null until the holiday document has been read — the prompt waits rather than flashing. */
  const [isHoliday, setIsHoliday] = useState<boolean | null>(null);

  useEffect(() => {
    // A Sunday needs no lookup; any other day asks one document whether it was announced as a holiday.
    if (!user || isSunday) { setIsHoliday(false); return; }
    return onSnapshot(
      doc(db, "holidays", todayStr),
      (snap) => setIsHoliday(snap.exists()),
      // Unreadable: treat it as a working day, which is the prompt's ordinary behaviour.
      () => setIsHoliday(false),
    );
  }, [user?.uid, todayStr, isSunday]);

  useEffect(() => {
    if (!user || isSunday) return;
    const unsubs: (() => void)[] = [];
    unsubs.push(onSnapshot(
      query(collection(db, "daily_checkins"), where("memberId", "==", user.uid), where("date", "==", todayStr)),
      (snap) => setHasCheckin(!snap.empty)
    ));
    unsubs.push(onSnapshot(
      query(collection(db, "work_assignments"), where("assignedTo", "==", user.uid)),
      (snap) => setAssignments(snap.docs.map((d) => ({ id: d.id, ...d.data() } as WorkAssignment)))
    ));
    return () => unsubs.forEach((u) => u());
  }, [user?.uid, todayStr, isSunday]);

  const stats = useMemo(() => getTodayWorkStats(assignments || [], todayStr), [assignments, todayStr]);

  // A day off keeps the platform open — see the note at the top of this file.
  const dayOff = isSunday || isHoliday === true;
  const leave = useLeaveToday(user?.uid, todayStr, !isSunday);
  const show = !dayOff && isHoliday === false && hasCheckin === false && assignments !== null && leave.loaded && !leave.onLeave;
  // On a working day the check-in comes first: until the member has checked in, the popup coordinator
  // keeps every popup that waits its turn away — "pending" while the reads are still coming in, so the
  // 11 AM check cannot slip in ahead of a gate that is about to appear (store/popupStore).
  usePopupClaim("checkin", (!!user || findingPerson) && !dayOff && hasCheckin !== true && !leave.onLeave, !show);

  if (!user) return null;

  const handleCheckIn = async () => {
    if (!user || checkingIn) return;
    setCheckingIn(true);
    try {
      const waUrl = await performCheckIn(user, assignments || []);
      toast({ title: "Checked In!", description: "Attendance recorded. Opening WhatsApp..." });
      await new Promise((r) => setTimeout(r, 1500));
      window.open(waUrl, "_blank");
    } catch {
      toast({ title: "Error", description: "Failed to check in.", variant: "destructive" });
    } finally {
      setCheckingIn(false);
    }
  };

  /** Sent. A full day off closes the popup by itself (useLeaveToday); anything else still needs the check-in. */
  const handleLeaveSent = (dayOff: boolean) => {
    setStep("ask");
    if (!dayOff) toast({ title: "Request sent", description: "You are not off for the full day today, so please check in." });
  };

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4"
          data-test="daily-checkin-prompt"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 12 }}
            role="dialog"
            aria-modal="true"
            aria-label={step === "leave" ? "Apply for today's leave" : "Mark your attendance"}
            className={`bg-card border border-border rounded-xl w-full p-5 relative max-h-[92dvh] overflow-y-auto ${step === "leave" ? "max-w-md" : "max-w-sm"}`}
          >
            {step === "leave" ? (
              <Suspense fallback={<div className="flex h-40 items-center justify-center"><Loader2 className="animate-spin text-muted-foreground" /></div>}>
                <LeaveTodayStep person={user} date={todayStr} onBack={() => setStep("ask")} onSent={handleLeaveSent} />
              </Suspense>
            ) : (
            <div className="space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-full bg-success/15 text-success flex items-center justify-center shrink-0">
                <Sun size={20} />
              </div>
              <div>
                <h3 className="font-display font-bold text-foreground">Good day, {user.name}!</h3>
                <p className="text-xs text-muted-foreground">{format(new Date(), "EEEE, dd MMM yyyy")} · Mark your attendance</p>
                {linked && <p className="mt-0.5 text-[11px] text-muted-foreground">Saved to your personal account.</p>}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="bg-warning/10 rounded-lg p-2 text-center">
                <p className="font-display font-bold text-warning text-lg">{stats.inProgress}</p>
                <p className="text-[10px] text-muted-foreground">In Progress</p>
              </div>
              <div className="bg-info/10 rounded-lg p-2 text-center">
                <p className="font-display font-bold text-info text-lg">{stats.pending}</p>
                <p className="text-[10px] text-muted-foreground">Pending</p>
              </div>
              <div className="bg-success/10 rounded-lg p-2 text-center">
                <p className="font-display font-bold text-success text-lg">{stats.completedToday}</p>
                <p className="text-[10px] text-muted-foreground">Done Today</p>
              </div>
            </div>

            {/* What this member's monthly clients need in the next three days. There is no
                scheduler on this stack, so the reminder is attached to the one screen a tech member
                cannot get past — see components/smm/SmmDueCard. */}
            <SmmDueCard person={user} />

            <p className="text-[11px] text-muted-foreground">
              Working today? Check in: it records your attendance and sends your work status to the admin on WhatsApp. Not
              working today? Apply for leave here, without checking in.
            </p>

            <div className="space-y-2">
              <button
                onClick={handleCheckIn}
                disabled={checkingIn}
                className="w-full h-11 rounded-lg bg-success text-success-foreground text-sm font-semibold hover:bg-success/90 disabled:opacity-50 transition-colors flex items-center justify-center gap-2"
              >
                {checkingIn ? <Loader2 size={14} className="animate-spin" /> : <LogIn size={14} />}
                {checkingIn ? "Checking In..." : "Check In Now"}
              </button>
              <button
                onClick={() => setStep("leave")}
                disabled={checkingIn}
                data-test="on-leave-today"
                className="w-full h-11 rounded-lg border border-border text-sm font-semibold text-foreground hover:bg-accent disabled:opacity-50 transition-colors flex items-center justify-center gap-2"
              >
                <CalendarOff size={14} /> I'm on leave today
              </button>
            </div>
            </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
