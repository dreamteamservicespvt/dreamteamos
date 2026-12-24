/**
 * A website, a logo, any job that is not made in the ad studio, opened by the member who has it
 * (2026-12-24, `utils/serviceJob`): what the client asked for, when it is due, and "Mark complete".
 * No clips, no Flow credits, no Drive step.
 */
import { ArrowLeft, CheckCircle2, Loader2, MessagesSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import ClientHoldControls from "@/components/work/ClientHoldControls";
import DeadlineChip from "@/components/work/DeadlineChip";
import SaleDeletedBanner from "@/components/work/SaleDeletedBanner";
import { useConfirm } from "@/hooks/useConfirm";
import { categoryLabel } from "@/utils/serviceCatalog";
import type { Order, WorkAssignment } from "@/types";

export default function ServiceJobView({ job, order, completing, onComplete, onClose, onChat }: {
  job: WorkAssignment;
  order?: Order | null;
  completing: boolean;
  onComplete: () => void;
  onClose: () => void;
  onChat: () => void;
}) {
  const { confirm, ConfirmDialog } = useConfirm();
  const done = job.status === "completed" || job.status === "verified";
  const brief: [string, string | undefined][] = [
    ["What the client asked for", job.requirementNotes || order?.requirement?.notes],
    ["About the business", job.businessInfo || order?.requirement?.businessInfo],
    ["Address", job.businessAddress || order?.requirement?.businessAddress],
    ["Phone", job.businessWhatsapp],
  ];
  const shown = brief.filter(([, text]) => text?.trim());

  const submit = async () => {
    const { confirmed } = await confirm({
      title: "Is the work finished?",
      description: "It goes to your Team Lead for checking, and the clock stops.",
      confirmText: "Mark complete",
    });
    if (confirmed) onComplete();
  };

  return (
    <div className="mx-auto max-w-2xl space-y-5" data-test="service-job">
      {ConfirmDialog}
      <button type="button" onClick={onClose} disabled={completing}
        className="inline-flex min-h-10 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft size={16} /> Back
      </button>
      <header className="space-y-2">
        <h1 className="break-words text-2xl font-bold text-foreground">{job.businessName || job.displayTitle}</h1>
        <p className="text-sm text-muted-foreground">{categoryLabel(job.category)} · <span className="font-mono">{job.uniqueId}</span></p>
        <div className="flex flex-wrap items-center gap-2">
          {!done && <DeadlineChip promise={job.promise} hold={job.clientHold} />}
          {!done && <ClientHoldControls work={{ ...job, assignmentId: job.id }} />}
        </div>
      </header>
      <SaleDeletedBanner assignment={job} />

      {shown.length > 0 ? (
        <dl className="space-y-4 rounded-xl border border-border bg-card p-4">
          {shown.map(([label, text]) => (
            <div key={label}>
              <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
              <dd className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground">{text!.trim()}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
          Nothing was written at the sale. Ask your Team Lead or the client in the chat.
        </p>
      )}

      <div className="flex flex-col gap-2 sm:flex-row">
        <Button onClick={submit} disabled={completing || done} data-test="service-job-complete" className="h-11 flex-1">
          {completing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
          {done ? "Completed" : completing ? "Submitting…" : "Mark complete"}
        </Button>
        <Button variant="outline" onClick={onChat} disabled={completing} className="h-11">
          <MessagesSquare className="mr-2 h-4 w-4" /> Client chat
        </Button>
      </div>
    </div>
  );
}
