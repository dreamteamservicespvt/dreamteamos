/**
 * Giving a website, a logo or any other service to a member (2026-12-24).
 *
 * The ad form asked for clips, a presenter and a language, none of which a website has
 * (`utils/serviceJob`). Everything the job needs was already typed at the sale, so the only question
 * left is who does it.
 */
import { useMemo, useState } from "react";
import { Loader2, UserPlus } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import DeadlineChip from "@/components/work/DeadlineChip";
import { createWorkAssignment, nextWorkUniqueId } from "@/services/workAssign";
import { notifyTechTeamLeaders } from "@/services/notifications";
import { useToast } from "@/hooks/use-toast";
import { isPendingWork } from "@/utils/assignmentDays";
import { categoryLabel } from "@/utils/serviceCatalog";
import { serviceJobFromOrder, serviceOrderTitle } from "@/utils/serviceJob";
import type { AppUser, Order, WorkAssignment } from "@/types";

export default function AssignServiceDialog({ order, members, assignments, assigner, onClose, onAsAd }: {
  order: Order;
  members: AppUser[];
  /** Existing work: the next job number, and how much each member already holds. */
  assignments: WorkAssignment[];
  assigner: AppUser;
  onClose: () => void;
  /** The sale turned out to be a video after all: open the ad form instead. */
  onAsAd?: () => void;
}) {
  const { toast } = useToast();
  const [uid, setUid] = useState("");
  const [saving, setSaving] = useState(false);
  const job = useMemo(() => serviceJobFromOrder(order), [order]);
  const openWorks = useMemo(() => {
    const count = new Map<string, number>();
    for (const a of assignments) if (isPendingWork(a)) count.set(a.assignedTo, (count.get(a.assignedTo) || 0) + 1);
    return count;
  }, [assignments]);

  const save = async () => {
    const member = members.find((m) => m.uid === uid);
    if (!member || saving) return;
    setSaving(true);
    try {
      const uniqueId = nextWorkUniqueId(job.category, assignments);
      await createWorkAssignment({
        ...job,
        assignedTo: member.uid,
        assignedToName: member.name,
        assignerUid: assigner.uid,
        assignerName: assigner.name,
        techAdminUid: assigner.role === "tech_team_leader" ? assigner.createdBy : assigner.uid,
        actor: assigner,
        uniqueId,
        order,
      });
      toast({ title: "Assigned", description: `${job.businessName || "The work"} is with ${member.name}.` });
      if (assigner.role === "tech_admin") {
        // An FYI in the bell, like every other job the admin hands out (Work Assign does the same).
        await notifyTechTeamLeaders({
          teamAdminUid: assigner.uid,
          excludeUserId: member.uid,
          type: "team_work_assigned",
          title: "New Team Work Assigned",
          message: `${member.name} was assigned a new ${categoryLabel(job.category)}: ${job.businessName || uniqueId}.`,
          link: `/team-leader/work-assign/${member.uid}`,
          dedupeKey: `team_work_assigned_${uniqueId}`,
        }).catch((err) => console.warn("Leaders not told of the new job:", err));
      }
      onClose();
    } catch (err) {
      // A refusal says why (the sale was deleted, somebody else has it) — services/workAssign.
      const refused = (err as { name?: string })?.name === "AssignmentRefusedError";
      toast({
        title: refused ? "Not assigned" : "Could not assign",
        description: refused ? (err as Error).message : "Check your connection and try again.",
        variant: "destructive",
      });
      if (refused) onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="max-h-[90dvh] max-w-md overflow-y-auto" data-test="assign-service">
        <DialogHeader>
          <DialogTitle>{order.businessName || "This order"}</DialogTitle>
          <DialogDescription>{serviceOrderTitle(order)}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {order.promise ? <>Promised in {order.promise.label} <DeadlineChip promise={order.promise} hold={order.clientHold} /></>
            : "No delivery time was promised on this sale."}
        </div>
        {(job.requirementNotes || job.businessInfo) && (
          <p className="max-h-32 overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-muted/60 p-3 text-sm text-foreground">
            {[job.requirementNotes, job.businessInfo].filter(Boolean).join("\n\n")}
          </p>
        )}

        <label className="space-y-1.5 text-sm font-medium text-foreground">
          <span>Who will do it?</span>
          <select value={uid} onChange={(e) => setUid(e.target.value)} data-test="assign-service-member"
            className="h-11 w-full rounded-lg border border-border bg-background px-3 text-base font-normal text-foreground outline-none focus:border-primary">
            <option value="">Choose a member</option>
            {members.map((m) => (
              <option key={m.uid} value={m.uid}>{m.name} ({openWorks.get(m.uid) || 0} open)</option>
            ))}
          </select>
        </label>

        <Button onClick={save} disabled={!uid || saving} data-test="assign-service-save">
          {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <UserPlus className="mr-2 h-4 w-4" />}
          {saving ? "Assigning…" : "Assign"}
        </Button>
        {onAsAd && (
          <button type="button" onClick={onAsAd} disabled={saving} data-test="assign-service-as-ad"
            className="min-h-8 text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground">
            This sale is a video: open the ad form
          </button>
        )}
      </DialogContent>
    </Dialog>
  );
}
