import { isServiceJob } from "@/utils/serviceJob";
import { useEffect, useMemo, useRef, useState } from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { CheckCircle2, ClipboardCheck } from "lucide-react";
import { db } from "@/services/firebase";
import { useAuthStore } from "@/store/authStore";
import { tryOpenPopup } from "@/store/popupStore";
import { useToday } from "@/hooks/useToday";
import { useCompleteWork } from "@/hooks/useCompleteWork";
import { useCreditGate } from "@/components/ai-accounts/useCreditGate";
import { useDriveUploadStep } from "./useDriveUploadStep";
import { assignedDayLabel, forgottenAds } from "@/utils/assignmentDays";
import { workCountsOn } from "@/utils/workDates";
import type { WorkAssignment } from "@/types";

/**
 * "You did not mark this video complete" (owner, 2026-12-23).
 *
 * Members finish an ad, send it, and forget Mark Complete, so the ad stays pending on every board for days.
 * After the day's check-in, a member with ads from an EARLIER day still open is shown them, each with its own
 * Mark complete. Today's ads are never listed: they are simply today's work. Once a day until none is left.
 *
 * It waits its turn (`store/popupStore`): never over a call, the studio, Daily Operations or a window the
 * member opened. Marking complete goes the same way as My Work: the Flow credits, the Drive step, then
 * `useCompleteWork`, so an ad handed in from here is no different from any other.
 */
const SEEN_KEY = (uid: string) => `unfinishedAdsSeen_${uid}`;
/** The check-in opens WhatsApp and Daily Operations may follow it; give both a moment before asking. */
const FIRST_LOOK_MS = 4_000;
const RETRY_MS = 5_000;

const seenOn = (uid: string): string | null => {
  try { return localStorage.getItem(SEEN_KEY(uid)); } catch { return null; }
};
const markSeen = (uid: string, day: string) => {
  try { localStorage.setItem(SEEN_KEY(uid), day); } catch { /* private mode: it asks again on the next open */ }
};

export default function UnfinishedAdsPrompt() {
  const uid = useAuthStore((s) => s.user?.uid);
  const today = useToday();
  const [checkedIn, setCheckedIn] = useState(false);
  const [assignments, setAssignments] = useState<WorkAssignment[]>([]);
  const [open, setOpen] = useState(false);
  /** Gives the screen back to the popup coordinator. */
  const releaseRef = useRef<(() => void) | null>(null);

  // The same two queries the check-in prompt listens to, so Firestore shares them: no extra reads.
  useEffect(() => {
    if (!uid) return;
    setCheckedIn(false);
    const stopCheckin = onSnapshot(
      query(collection(db, "daily_checkins"), where("memberId", "==", uid), where("date", "==", today)),
      (snap) => setCheckedIn(!snap.empty), () => setCheckedIn(false),
    );
    const stopWork = onSnapshot(
      query(collection(db, "work_assignments"), where("assignedTo", "==", uid)),
      (snap) => setAssignments(snap.docs.map((d) => ({ id: d.id, ...d.data() } as WorkAssignment))), () => undefined,
    );
    return () => { stopCheckin(); stopWork(); };
  }, [uid, today]);

  const ads = useMemo(() => forgottenAds(assignments, today), [assignments, today]);
  const wanted = !!uid && checkedIn && ads.length > 0;

  useEffect(() => {
    if (!uid || !wanted || open || seenOn(uid) === today) return;
    let timer: ReturnType<typeof setTimeout>;
    const look = () => {
      if (seenOn(uid) === today) return;
      const release = tryOpenPopup("unfinished_ads", { gapMs: 0 });
      if (!release) { timer = setTimeout(look, RETRY_MS); return; }
      releaseRef.current = release;
      markSeen(uid, today);
      setOpen(true);
    };
    timer = setTimeout(look, FIRST_LOOK_MS);
    return () => clearTimeout(timer);
  }, [uid, wanted, open, today]);

  const close = () => {
    releaseRef.current?.();
    releaseRef.current = null;
    setOpen(false);
  };
  useEffect(() => () => releaseRef.current?.(), []);

  return open ? <UnfinishedAds ads={ads} today={today} onClose={close} /> : null;
}

/** The popup itself: mounted only while it is open, so the credit and Drive listeners cost nothing before. */
function UnfinishedAds({ ads, today, onClose }: { ads: WorkAssignment[]; today: string; onClose: () => void }) {
  const { completing, complete } = useCompleteWork();
  const creditGate = useCreditGate();
  const driveStep = useDriveUploadStep();
  const busy = completing || !!driveStep.sheet;

  // The last one is handed in and its Drive step is closed: nothing left to ask.
  useEffect(() => {
    if (ads.length === 0 && !busy) onClose();
  }, [ads.length, busy]); // eslint-disable-line react-hooks/exhaustive-deps

  // A website or a logo has no Flow credits and no Drive step (utils/serviceJob).
  const finish = (ad: WorkAssignment) => isServiceJob(ad) ? complete(ad) :
    creditGate.request(ad, () => driveStep.submit(ad, (onSaved) => complete(ad, { onSaved })));

  return (
    <>
      {ads.length > 0 && !driveStep.sheet && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" data-test="unfinished-ads">
          <div role="dialog" aria-modal="true" aria-labelledby="unfinished-ads-title"
            className="flex max-h-[85vh] w-full max-w-md flex-col rounded-xl border border-border bg-card">
            <div className="flex items-center gap-3 p-5 pb-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-warning/15 text-warning"><ClipboardCheck size={20} /></div>
              <div className="min-w-0">
                <h3 id="unfinished-ads-title" className="font-display font-bold text-foreground">
                  {ads.length === 1 ? "1 ad is not marked complete" : `${ads.length} ads are not marked complete`}
                </h3>
                <p className="text-xs text-muted-foreground">Finished it? Mark it complete here. Still working on it? Choose Later.</p>
              </div>
            </div>
            <ul className="min-h-0 flex-1 divide-y divide-border/60 overflow-y-auto border-y border-border/60 px-5">
              {ads.map((ad) => (
                <li key={ad.id} className="flex items-center gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">{ad.businessName || ad.clientName || ad.displayTitle || ad.uniqueId}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {assignedDayLabel(workCountsOn(ad), today)}{ad.uniqueId ? ` · ${ad.uniqueId}` : ""}{ad.status === "editing" ? " · Edits asked" : ""}
                    </p>
                  </div>
                  <button type="button" disabled={busy} onClick={() => finish(ad)}
                    className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-success px-3 text-xs font-semibold text-success-foreground transition-colors hover:bg-success/90 disabled:opacity-50">
                    <CheckCircle2 size={14} /> Mark complete
                  </button>
                </li>
              ))}
            </ul>
            <div className="p-5 pt-3">
              <button type="button" onClick={onClose} disabled={busy}
                className="h-10 w-full rounded-lg border border-border text-sm font-semibold text-foreground transition-colors hover:bg-muted disabled:opacity-50">Later</button>
            </div>
          </div>
        </div>
      )}
      {creditGate.dialog}
      {driveStep.sheet}
    </>
  );
}
