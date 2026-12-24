/**
 * Stop a job's clock while the client is the reason it waits, and start it again (`utils/clientHold`).
 *
 * Sits beside the delivery-time chip wherever that shows on open work. The person doing the job and the
 * people who hand work out see it. While it waits: how long, the message for the client (leaders and
 * admins, who talk to them), and "Client replied", which moves the delivery time by the time they took.
 */
import { useState } from "react";
import { Hourglass, Loader2, MessageSquareText, Play } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useAuthStore } from "@/store/authStore";
import { useToast } from "@/hooks/use-toast";
import { useNow } from "@/hooks/useNow";
import { endClientHold, startClientHold } from "@/services/clientHold";
import {
  canHoldForClient, canRefuseHold, clientHoldMessage, CLIENT_HOLD_REASONS, heldFor, holdReasonLabel, isHeld,
} from "@/utils/clientHold";
import { promiseDueMs } from "@/utils/promiseSla";
import { getCategoryMeta } from "@/utils/serviceCatalog";
import ClientMessageDialog from "@/components/work/ClientMessageDialog";
import type { ClientHold, ClientHoldReason, PromiseDeadline } from "@/types";

export interface HoldableWork {
  orderId?: string | null;
  assignmentId?: string | null;
  businessName?: string | null;
  clientName?: string | null;
  category?: string | null;
  assignedTo?: string | null;
  promise?: PromiseDeadline | null;
  clientHold?: ClientHold | null;
}

const chip = "inline-flex min-h-6 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] md:text-xs font-medium transition-colors";

export default function ClientHoldControls({ work }: { work: HoldableWork }) {
  const user = useAuthStore((s) => s.user);
  const { toast } = useToast();
  const now = useNow(60000);
  const [asking, setAsking] = useState(false);
  const [messaging, setMessaging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [waitingFor, setWaitingFor] = useState<ClientHoldReason>("approval");
  const [note, setNote] = useState("");

  if (!user || !canHoldForClient(user, work.assignedTo)) return null;
  const target = { orderId: work.orderId, assignmentId: work.assignmentId };
  if (!target.orderId && !target.assignmentId) return null;
  const actor = { uid: user.uid, name: user.name, role: user.role, createdBy: user.createdBy };
  const leads = canRefuseHold(user.role);
  const hold = work.clientHold;

  const say = (r: { ok: boolean; message: string }, title: string) =>
    toast({ title: r.ok ? title : "Could not save", description: r.message, ...(r.ok ? {} : { variant: "destructive" as const }) });

  const start = async () => {
    setBusy(true);
    const r = await startClientHold(target, { waitingFor, note }, actor);
    setBusy(false);
    say(r, "Waiting for the client");
    if (r.ok) { setAsking(false); setNote(""); if (leads) setMessaging(true); }
  };

  const end = async (giveBack: boolean) => {
    setBusy(true);
    const r = await endClientHold(target, { giveBack }, actor);
    setBusy(false);
    say(r, giveBack ? "Client replied" : "Not the client");
    if (r.ok) setMessaging(false);
  };

  const message = clientHoldMessage({
    clientName: work.clientName, business: work.businessName,
    service: getCategoryMeta(work.category || "")?.label || "work",
    dueMs: promiseDueMs(work.promise), sinceMs: hold?.since ?? now, waitingFor: hold?.waitingFor ?? waitingFor,
  });

  return (
    <>
      {isHeld(work) ? (
        <span className="inline-flex flex-wrap items-center gap-1.5" data-test="client-hold-on">
          <span className={`${chip} border-sky-500/30 bg-sky-500/15 text-sky-600 dark:text-sky-400`}
            title={`Waiting for the client's ${holdReasonLabel(hold!.waitingFor).toLowerCase()}${hold!.note ? `: ${hold!.note}` : ""}. Marked by ${hold!.byName}. The clock is stopped.`}>
            <Hourglass size={11} /> Waiting for client · {heldFor(now - hold!.since)}
          </span>
          {leads && (
            <button type="button" data-test="client-hold-message" onClick={() => setMessaging(true)}
              className={`${chip} border-border bg-card text-foreground hover:bg-accent`}>
              <MessageSquareText size={11} /> Message
            </button>
          )}
          <button type="button" data-test="client-hold-end" disabled={busy} onClick={() => end(true)}
            className={`${chip} border-primary/40 bg-primary/10 text-primary hover:bg-primary/20 disabled:opacity-50`}>
            {busy ? <Loader2 size={11} className="animate-spin" /> : <Play size={11} />} Client replied
          </button>
        </span>
      ) : (
        <button type="button" data-test="client-hold-open" onClick={() => setAsking(true)}
          className={`${chip} border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground`}
          title="Stop the clock while the client is the one we are waiting for">
          <Hourglass size={11} /> Waiting for client
        </button>
      )}

      <Dialog open={asking} onOpenChange={(o) => !busy && setAsking(o)}>
        <DialogContent className="max-h-[90dvh] max-w-sm overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Waiting for the client</DialogTitle>
            <DialogDescription>
              {work.businessName || "This work"}: the clock stops now and starts again when the client replies. Your Team Lead is told.
            </DialogDescription>
          </DialogHeader>
          <fieldset className="grid grid-cols-2 gap-2">
            <legend className="mb-2 text-sm font-medium">What are we waiting for?</legend>
            {CLIENT_HOLD_REASONS.map((r) => (
              <button key={r.key} type="button" aria-pressed={waitingFor === r.key} onClick={() => setWaitingFor(r.key)}
                className={`min-h-10 rounded-lg border px-2 text-sm transition-colors ${waitingFor === r.key ? "border-primary bg-primary/10 font-medium text-primary" : "border-border hover:bg-accent"}`}>
                {r.label}
              </button>
            ))}
          </fieldset>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} rows={2}
            aria-label="Note" placeholder="Note (optional): sent the script on WhatsApp at 11 am" />
          <Button onClick={start} disabled={busy} data-test="client-hold-start">
            {busy && <Loader2 size={16} className="mr-2 animate-spin" />} Stop the clock
          </Button>
        </DialogContent>
      </Dialog>

      <ClientMessageDialog open={messaging} onOpenChange={setMessaging} title={work.businessName || "Client work"} message={message}>
        {isHeld(work) && leads && (
          <button type="button" disabled={busy} onClick={() => end(false)} data-test="client-hold-refuse"
            className="min-h-8 text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground disabled:opacity-50">
            The client was not the reason: start the clock, give no time back
          </button>
        )}
      </ClientMessageDialog>
    </>
  );
}
