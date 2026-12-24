import { useCallback, useRef, useState } from "react";
import { deleteField, doc, serverTimestamp, updateDoc } from "firebase/firestore";
import { format } from "date-fns";
import { db } from "@/services/firebase";
import { sendNotification, notifyTechTeamLeaders } from "@/services/notifications";
import { markOrderCompleted } from "@/services/orders";
import { lockOrderChat } from "@/services/orderChat";
import { endClientHold } from "@/services/clientHold";
import { orderChatIdOf } from "@/utils/orderChatId";
import { upsertClientOnWorkComplete } from "@/services/clients";
import { useAuthStore } from "@/store/authStore";
import { useToast } from "@/hooks/use-toast";
import type { WorkAssignment } from "@/types";

/**
 * Submitting a finished ad.
 *
 * Shared because there is more than one place a member can be working when they finish. Recent Ads
 * opens the very same generator as My Work — and even flips the job to "in progress" when you open
 * it — but it had no way to submit, so a member who started a job from there had to go and find it
 * again on the other page to hand it in.
 *
 * Duplicating the handler was the obvious fix and the wrong one: it does five ordered writes with a
 * notification contract on top (one alert per event, per recipient), and two copies of that drift.
 * One implementation, two callers.
 *
 * ── Why the in-flight guard is a ref ──────────────────────────────────────────────────────────
 * Two taps in the same tick would both read a stale `false` from state and both proceed, which is
 * where the bursts of identical notifications came from. The ref is set synchronously, so the
 * second tap sees it immediately. State exists only to drive the button's busy look.
 */
export function useCompleteWork() {
  const user = useAuthStore((s) => s.user);
  const { toast } = useToast();
  const completingRef = useRef(false);
  const [completing, setCompleting] = useState(false);

  /**
   * Marks the assignment complete and tells everyone who needs to know.
   * Resolves true when it landed, so the caller knows whether to close the generator.
   */
  const complete = useCallback(async (
    assignment: WorkAssignment | null,
    options: {
      sessionStart?: Date | null;
      /**
       * Called the moment the job itself is saved as completed — before the follow-ups below
       * (notifications, the order, the chat, the client record), which take several more round
       * trips. The Drive step shows "submitted" on this, not on the last of them (2026-10-04).
       */
      onSaved?: () => void;
    } = {},
  ): Promise<boolean> => {
    if (!assignment) return false;
    if (completingRef.current) return false;
    // Already submitted — a stale render or a back-navigation must not send the whole round again.
    if (assignment.status === "completed" || assignment.status === "verified") return true;

    completingRef.current = true;
    setCompleting(true);
    /** The job is saved as completed; anything failing after this is a follow-up, not the submit. */
    let saved = false;
    try {
      const { sessionStart, onSaved } = options;
      const base = {
        status: "completed" as const,
        completedAt: serverTimestamp(),
        completedDate: format(new Date(), "yyyy-MM-dd"),
        // Each hand-in is a new file. A job sent back for edits and finished again must go up to the
        // Drive again, so the previous upload mark is cleared (components/work/DriveUploadSheet).
        driveUploadedAt: deleteField(),
        driveUploadPath: deleteField(),
        driveFileName: deleteField(),
      };

      if (sessionStart) {
        const durationSeconds = Math.round((Date.now() - sessionStart.getTime()) / 1000);
        await updateDoc(doc(db, "work_assignments", assignment.id), {
          ...base,
          sessions: [
            ...(assignment.sessions || []),
            { openedAt: sessionStart.toISOString(), closedAt: new Date().toISOString(), durationSeconds },
          ],
          totalDurationSeconds: (assignment.totalDurationSeconds || 0) + durationSeconds,
        });
      } else {
        await updateDoc(doc(db, "work_assignments", assignment.id), base);
      }
      saved = true;
      onSaved?.();

      // Handed in while it was waiting for the client: the wait is over, and its time is given back.
      if (assignment.clientHold?.since && user) {
        await endClientHold(
          { orderId: assignment.orderId, assignmentId: assignment.id },
          { giveBack: true, quiet: true, jobId: assignment.id },
          { uid: user.uid, name: user.name, role: user.role },
        );
      }

      const title = assignment.businessName || assignment.displayTitle;

      // Notify whoever assigned the work (admin or team leader). Keyed on the job and the
      // recipient, so "this work was completed" is one notification no matter how it is re-sent.
      if (assignment.assignedBy) {
        await sendNotification({
          userId: assignment.assignedBy,
          type: "work_completed",
          title: "Work Completed",
          message: `${user?.name || "A member"} has completed work: ${title}`,
          link: `/tech-admin/work-assign/${user?.uid}?verify=${assignment.id}`,
          dedupeKey: `work_completed_${assignment.id}_${assignment.assignedBy}`,
        });
      }

      // Keep the member's tech team leader(s) in the loop on completions, even when the admin
      // assigned the work directly. Skip the assigner so a team leader who assigned it isn't
      // notified twice.
      if (user?.createdBy) {
        await notifyTechTeamLeaders({
          teamAdminUid: user.createdBy,
          excludeUserId: assignment.assignedBy,
          type: "work_completed",
          title: "Team Work Completed",
          message: `${user?.name || "A team member"} completed work: ${title}`,
          link: `/team-leader/work-assign/${user?.uid}?verify=${assignment.id}`,
          dedupeKey: `work_completed_${assignment.id}`,
        });
      }

      // Order-driven work → reflect completion on the order (queue shows "Awaiting verify").
      if (assignment.orderId) await markOrderCompleted(assignment.orderId);

      // The client chat goes read-only. Delivered work should not leave a live channel open for
      // "one more small change" — but the customer keeps every file that was sent through it.
      //
      // `delivered` is what invites the review: work handed back to the queue also locks a chat,
      // and only one of those two is a finished ad worth asking the customer about.
      await lockOrderChat(orderChatIdOf(assignment), undefined, { delivered: true });

      // The customer now has something delivered, so they become an upsell target immediately —
      // including for work assigned directly (no order), which never reached Clients before.
      await upsertClientOnWorkComplete({ assignment, deliveredByName: user?.name });

      return true;
    } catch (error) {
      console.error("Failed to mark complete:", error);
      /*
        The job is already saved as completed — telling the member "your work was not submitted"
        would be false, and a retry would find it completed and send nothing anyway. Say what is true.
      */
      if (saved) {
        toast({
          title: "Submitted",
          description: "Your work is submitted. One follow-up (a team alert or the order) did not finish — tell your admin if they don't see it.",
        });
        return true;
      }
      toast({
        title: "Couldn't submit",
        description: "Your work was not submitted. Check your connection and try again.",
        variant: "destructive",
      });
      return false;
    } finally {
      completingRef.current = false;
      setCompleting(false);
    }
  }, [user?.uid, user?.name, user?.createdBy, toast]);

  return { completing, complete };
}
