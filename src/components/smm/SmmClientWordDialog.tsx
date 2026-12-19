/**
 * "What did the client say?" — the salesperson's way to put the client's word on a month (owner, 2026-12-19).
 *
 * One box and four plain answers, so a call ends with one tap:
 *   • Save note   — only writes it down ("will decide after Diwali").
 *   • Going on    — only when the month is marked Off: the client changed their mind.
 *   • Pass (pause) — hands over to the Pause dialog (dates are needed: the renewal day moves with them).
 *   • Off         — the client is not continuing. A month with days left runs them out, then moves to Off.
 * The record under the box lists what was said before, who wrote it and when. Rules: `utils/smmClientWord`.
 */
import { useMemo, useState } from "react";
import { Loader2, MessageSquareText, Pause, PhoneOff, Play, StickyNote, X } from "lucide-react";
import { recordClientWord } from "@/services/smmClientWord";
import { useToast } from "@/hooks/use-toast";
import { clientWordProblem, isMarkedOff, SMM_CLIENT_NOTE_MAX } from "@/utils/smmClientWord";
import type { SmmCampaign, SmmClientNoteKind } from "@/types/smm";

const KIND_LABEL: Record<SmmClientNoteKind, string> = { note: "Note", going_on: "Going on", off: "Off" };
const dayLabel = (ms: number) => new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

export function SmmClientWordDialog({ campaign, user, canPause, onPause, onClose }: {
  campaign: SmmCampaign;
  user: { uid: string; name: string };
  /** The Pause dialog is available for this month (its rules say so); false hides "Pass". */
  canPause: boolean;
  onPause: () => void;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<SmmClientNoteKind | "">("");
  const off = isMarkedOff(campaign);
  const notes = useMemo(() => [...(campaign.clientNotes || [])].reverse().slice(0, 6), [campaign.clientNotes]);

  const problem = (kind: SmmClientNoteKind) => clientWordProblem(campaign, kind, text);

  const save = async (kind: SmmClientNoteKind) => {
    setBusy(kind);
    try {
      // Going on may be saved without words; the record still gets a line.
      const words = kind === "going_on" && !text.trim() ? "Client is going on" : text;
      await recordClientWord(campaign.id, kind, words, user);
      toast({
        title: kind === "off" ? "Marked Off" : kind === "going_on" ? "Marked going on" : "Note saved",
        description: kind === "off" ? "The month runs to its last day, then moves to the Off tab." : undefined,
      });
      onClose();
    } catch (err) {
      toast({ title: "Not saved", description: err instanceof Error ? err.message : "Try again.", variant: "destructive" });
    } finally {
      setBusy("");
    }
  };

  const btn = "inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-medium transition-colors disabled:opacity-40";

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4" onClick={() => !busy && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="smm-word-title" data-test="smm-word-dialog"
        className="max-h-[92vh] w-full overflow-y-auto rounded-t-2xl border border-border bg-card p-4 shadow-2xl sm:max-w-md sm:rounded-xl"
        onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 id="smm-word-title" className="flex items-center gap-1.5 text-base font-semibold text-foreground">
              <MessageSquareText size={16} className="text-primary" /> What did the client say?
            </h3>
            <p className="truncate text-xs text-muted-foreground">
              {campaign.businessName || campaign.clientName}{off ? " · marked Off" : ""}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" disabled={!!busy}
            className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"><X size={18} /></button>
        </div>

        <textarea data-test="smm-word-text" value={text} onChange={(e) => setText(e.target.value)} rows={3}
          maxLength={SMM_CLIENT_NOTE_MAX} placeholder="Write the client's words — e.g. “will restart after Diwali”, “shop closed”, “not happy with reach”"
          className="w-full rounded-lg border border-border bg-background p-2.5 text-sm text-foreground outline-none focus:border-primary" />

        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <button type="button" data-test="smm-word-note" disabled={!!busy || !!problem("note")} onClick={() => save("note")}
            className={`${btn} border border-border text-foreground hover:bg-accent`}>
            {busy === "note" ? <Loader2 size={14} className="animate-spin" /> : <StickyNote size={14} />} Save note
          </button>
          {off ? (
            <button type="button" data-test="smm-word-going-on" disabled={!!busy} onClick={() => save("going_on")}
              className={`${btn} bg-primary text-primary-foreground hover:bg-primary/90`}>
              {busy === "going_on" ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />} Going on
            </button>
          ) : (
            <button type="button" data-test="smm-word-off" disabled={!!busy || !!problem("off")} onClick={() => save("off")}
              className={`${btn} bg-foreground text-background hover:bg-foreground/90`}>
              {busy === "off" ? <Loader2 size={14} className="animate-spin" /> : <PhoneOff size={14} />} Off — not continuing
            </button>
          )}
          {canPause && (
            <button type="button" data-test="smm-word-pass" disabled={!!busy}
              onClick={async () => {
                // Keep what was said, then hand over to the dates.
                if (text.trim().length >= 2) await recordClientWord(campaign.id, "note", text, user).catch(() => undefined);
                onClose();
                onPause();
              }}
              className={`${btn} border border-border text-foreground hover:bg-accent sm:col-span-2`}>
              <Pause size={14} /> Pass — pause the work for some days
            </button>
          )}
        </div>
        {!off && text.trim().length > 0 && text.trim().length < 3 && (
          <p className="mt-1.5 text-[11px] text-muted-foreground">Off needs a few words — why the client is not continuing.</p>
        )}

        {notes.length > 0 && (
          <div className="mt-4 border-t border-border pt-3" data-test="smm-word-history">
            <h4 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Earlier</h4>
            <ul className="mt-1.5 space-y-1.5">
              {notes.map((n) => (
                <li key={`${n.at}-${n.byUid}`} className="rounded-lg bg-muted/50 px-2.5 py-1.5 text-xs text-foreground">
                  <span className="font-semibold">{KIND_LABEL[n.kind]}</span> · {n.text}
                  <span className="block text-[10px] text-muted-foreground">{n.byName} · {dayLabel(n.at)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
