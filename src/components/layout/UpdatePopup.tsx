import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Timestamp, collection, doc, onSnapshot, orderBy, query, updateDoc, where } from "firebase/firestore";
import { format } from "date-fns";
import { db } from "@/services/firebase";
import { useAuthStore } from "@/store/authStore";
import { usePopupClaim } from "@/hooks/usePopupClaim";
import { ClipboardList, CalendarCheck2, ExternalLink, BellRing, CheckCircle2, HelpCircle, FilePenLine } from "lucide-react";
import { ATTENDANCE_META, AttendanceStatus } from "@/services/techAttendance";
import { isPopupNotification, POPUP_ROLES } from "@/utils/notificationRouting";

const MEMBER_ROLES = new Set<string>(POPUP_ROLES);

/**
 * How each popup-worthy notification is dressed. WHICH types pop up at all is decided in
 * utils/notificationRouting — see the note there on why a team-wide FYI must never be one.
 */
const POPUP_TYPES: Record<string, { icon: typeof ClipboardList; accent: string }> = {
  work_assigned: { icon: ClipboardList, accent: "text-primary bg-primary/15" },
  work_editing: { icon: ClipboardList, accent: "text-amber-500 bg-amber-500/15" },
  attendance_update: { icon: CalendarCheck2, accent: "text-emerald-500 bg-emerald-500/15" },
  // A sale already being worked on was edited (2026-10-08) — what changed is listed under the message.
  sale_edited: { icon: FilePenLine, accent: "text-sky-500 bg-sky-500/15" },
};

interface PopupNotification {
  id: string;
  type: string;
  title: string;
  message: string;
  link?: string;
  meta?: { status?: AttendanceStatus; date?: string; changes?: string[]; uniqueId?: string | null };
  createdAt?: { seconds?: number };
  /** The person marked it unread in the bell (2026-10-13) — seen already; the bell's dot is the reminder. */
  markedUnreadAt?: unknown;
}

const DISMISS_KEY = "dts_update_popup_dismissed";
const readDismissed = (): Set<string> => {
  try { return new Set(JSON.parse(sessionStorage.getItem(DISMISS_KEY) || "[]")); } catch { return new Set(); }
};
const addDismissed = (id: string) => {
  const set = readDismissed();
  set.add(id);
  sessionStorage.setItem(DISMISS_KEY, JSON.stringify([...set]));
};

/**
 * Center-screen popup for members: fires when an admin / team lead assigns work or
 * updates their attendance. "Open" jumps straight to the relevant page (and marks the
 * notification read); "Later" hides it for this session but keeps the bell unread.
 * Attendance updates get a dedicated, richer card (status badge, no admin name) with
 * "Done" (acknowledge — nothing further to do, everything needed is already on screen)
 * and "Close" (dismiss for now, bell stays unread as a reminder).
 */
export default function UpdatePopup() {
  const user = useAuthStore((s) => s.user);
  const navigate = useNavigate();
  const [unread, setUnread] = useState<PopupNotification[]>([]);
  const [dismissedTick, setDismissedTick] = useState(0);

  /**
   * The person's unread rows of the last day — the only ones that can pop up (the cutoff below).
   *
   * ── Why the query is bounded by time, not by "unread" alone (2027-01-02) ─────────────────────
   * `read == false` by itself read EVERY unread row the person ever had, on every app open, for a
   * popup that only ever shows one from the last 24 hours — a member who never opens the bell
   * carries hundreds. The bound uses the bell's own composite index (userId, createdAt desc, in
   * `firestore.indexes.json`), so no new index is needed; "unread" is then checked here, because
   * userId + read + a createdAt range would need an index that does not exist. A row without a
   * Timestamp `createdAt` could never pass the cutoff anyway. The bound is fixed when the listener
   * starts; the cutoff in `current` keeps ageing rows out while the app stays open.
   *
   * Where the ordered query is refused (the index not deployed), the old unbounded query takes
   * over, like the bell's own fallback (services/notificationInbox), and is torn down with it.
   */
  useEffect(() => {
    if (!user || !MEMBER_ROLES.has(user.role)) return;
    const uid = user.uid;
    const unreadOf = (snap: { docs: { id: string; data: () => Record<string, unknown> }[] }) =>
      snap.docs
        .filter((d) => d.data().read === false)
        .map((d) => ({ id: d.id, ...d.data() } as unknown as PopupNotification));
    let stopped = false;
    let stopFallback: (() => void) | null = null;
    const since = Timestamp.fromMillis(Date.now() - 24 * 3600 * 1000);
    const recent = query(collection(db, "notifications"), where("userId", "==", uid), where("createdAt", ">", since), orderBy("createdAt", "desc"));
    const stopRecent = onSnapshot(recent, (snap) => setUnread(unreadOf(snap)), () => {
      if (stopped || stopFallback) return;
      stopFallback = onSnapshot(
        query(collection(db, "notifications"), where("userId", "==", uid), where("read", "==", false)),
        (snap) => setUnread(unreadOf(snap)),
        () => setUnread([]),
      );
    });
    return () => {
      stopped = true;
      stopRecent();
      stopFallback?.();
    };
  }, [user?.uid, user?.role]);

  const current = useMemo(() => {
    void dismissedTick; // recompute after a "Later"
    const dismissed = readDismissed();
    const cutoff = Date.now() / 1000 - 24 * 3600; // only recent updates pop up
    return unread
      .filter((n) => isPopupNotification(n.type) && POPUP_TYPES[n.type] && !dismissed.has(n.id) && !n.markedUnreadAt && (n.createdAt?.seconds || 0) > cutoff)
      .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))[0];
  }, [unread, dismissedTick]);

  const shown = !!user && MEMBER_ROLES.has(user.role) && !!current;
  // Told to the popup coordinator, so a popup that waits its turn stays away while this is up.
  usePopupClaim("update", shown);

  if (!shown || !user || !current) return null;

  const meta = POPUP_TYPES[current.type];
  const Icon = meta.icon;
  const isAttendance = current.type === "attendance_update" && current.meta?.status;

  const markRead = async () => {
    try { await updateDoc(doc(db, "notifications", current.id), { read: true }); } catch { /* ignore */ }
  };

  const handleOpen = async () => {
    addDismissed(current.id);
    setDismissedTick((t) => t + 1);
    await markRead();
    if (current.link && current.link !== "/") navigate(current.link);
  };

  const handleLater = () => {
    addDismissed(current.id);
    setDismissedTick((t) => t + 1);
  };

  const handleDone = async () => {
    addDismissed(current.id);
    setDismissedTick((t) => t + 1);
    await markRead();
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4">
      {isAttendance ? (
        <AttendanceCard current={current} onDone={handleDone} onClose={handleLater} />
      ) : (
        <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-5 shadow-2xl animate-in fade-in zoom-in-95">
          <div className="flex items-start gap-3">
            <div className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 ${meta.accent}`}>
              <Icon size={20} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <BellRing className="w-3.5 h-3.5 text-primary" />
                <h3 className="font-display font-bold text-foreground">{current.title}</h3>
              </div>
              <p className="text-sm text-muted-foreground mt-1">{current.message}</p>
              {/* A sale edit lists every change, one per line — the message only has room for four. */}
              {current.type === "sale_edited" && !!current.meta?.changes?.length && (
                <ul data-test="sale-edited-changes" className="mt-2 max-h-40 space-y-0.5 overflow-y-auto rounded-md border border-border bg-background/60 p-2 text-xs text-foreground">
                  {current.meta.changes.map((c, i) => (
                    <li key={i} className="flex gap-1.5"><span className="text-sky-500">•</span><span className="min-w-0 break-words">{c}</span></li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          <div className="flex gap-2 mt-4">
            <button onClick={handleLater}
              className="flex-1 h-10 rounded-lg bg-accent text-foreground text-sm font-medium border border-border">
              Later
            </button>
            <button onClick={handleOpen}
              className="flex-[2] h-10 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:opacity-90 inline-flex items-center justify-center gap-1.5">
              <ExternalLink size={14} /> Open
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Rich attendance-status card: a status badge front and center, no names, and a clear
 *  "nothing more to do" affordance (Done) alongside a plain dismiss (Close). */
function AttendanceCard({ current, onDone, onClose }: {
  current: PopupNotification;
  onDone: () => void;
  onClose: () => void;
}) {
  const status = current.meta!.status as AttendanceStatus;
  const dateStr = current.meta?.date;
  const info = ATTENDANCE_META[status];

  return (
    <div className="w-full max-w-sm rounded-2xl border border-border bg-card shadow-2xl overflow-hidden animate-in fade-in zoom-in-95">
      <div className={`px-5 pt-6 pb-5 text-center bg-gradient-to-b ${
        status === "full" ? "from-emerald-500/15" : status === "half" ? "from-amber-500/15" : status === "absent" || status === "penalty_absent" ? "from-rose-500/15" : status === "leave" ? "from-sky-500/15" : status === "half_leave" ? "from-indigo-500/15" : status === "work_from_home" ? "from-pink-500/15" : "from-slate-400/15"
      } to-transparent`}>
        <div className={`mx-auto w-14 h-14 rounded-full flex items-center justify-center mb-3 border ${info.tone}`}>
          <CalendarCheck2 className="w-7 h-7" />
        </div>
        <h3 className="font-display font-bold text-foreground text-base">Attendance Updated</h3>
        {dateStr && (
          <p className="text-xs text-muted-foreground mt-0.5">{format(new Date(dateStr), "EEEE, dd MMMM yyyy")}</p>
        )}
      </div>

      <div className="p-5 space-y-4">
        <div className={`flex items-center justify-between rounded-lg border px-4 py-3 ${info.tone}`}>
          <span className="text-xs font-medium inline-flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5" /> Status</span>
          <span className="text-base font-bold">{info.label}</span>
        </div>

        <p className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
          <HelpCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          Any doubts about this update? Please contact your admin.
        </p>

        <div className="flex gap-2">
          <button onClick={onClose}
            className="flex-1 h-10 rounded-lg bg-accent text-foreground text-sm font-medium border border-border">
            Close
          </button>
          <button onClick={onDone}
            className="flex-[2] h-10 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:opacity-90 inline-flex items-center justify-center gap-1.5">
            <CheckCircle2 size={14} /> Done
          </button>
        </div>
      </div>
    </div>
  );
}
