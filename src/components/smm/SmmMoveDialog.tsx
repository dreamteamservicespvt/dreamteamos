/**
 * "Move to another tab" — put one client's month in Ongoing, Paused, Expired, Off or Old clients by hand
 * (owner, 2026-12-21). Rules: `utils/smmPile`; the writes: `services/smmPile`.
 *
 * ── The three ways a month is not answering ───────────────────────────────────────────────────────
 *   • Off      — the client is not continuing: the reason is required and the renewal decision follows it.
 *   • Paused   — either WITH DATES (opens the Pause dialog: the days the client was quiet are not paid days,
 *                the renewal day moves by them, and the start day may be in the past) or just parked in the tab.
 *   • Going on — moving a month out of Off takes the "not continuing" decision back.
 * A month placed here stays there until it is put "back to automatic" (its tab follows its dates again).
 */
import { useMemo, useState } from "react";
import { ArrowRightLeft, CalendarClock, Loader2, Undo2, X } from "lucide-react";
import { moveMonthToPile, putPileBackToAutomatic } from "@/services/smmPile";
import { useToast } from "@/hooks/use-toast";
import { lifecycleOf, SMM_LIFECYCLES } from "@/utils/smmLifecycle";
import { isHandPlaced, pileLabel, pileMoveProblem } from "@/utils/smmPile";
import { SMM_CLIENT_NOTE_MAX } from "@/utils/smmClientWord";
import type { SmmCampaign, SmmPile } from "@/types/smm";

export function SmmMoveDialog({ campaign, user, today, canPauseWithDates, onPauseWithDates, onClose }: {
  campaign: SmmCampaign;
  user: { uid: string; name: string; role?: string | null };
  today: string;
  /** The Pause dialog can take this month (its rules say so) — Paused then offers "with dates". */
  canPauseWithDates: boolean;
  onPauseWithDates: () => void;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const here = lifecycleOf(campaign, today);
  const [target, setTarget] = useState<SmmPile | "">("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<"" | "move" | "auto">("");
  const placed = isHandPlaced(campaign);
  const problem = useMemo(() => (target ? pileMoveProblem(campaign, target, text, today) : "Pick a tab."), [campaign, target, text, today]);
  const name = campaign.businessName || campaign.clientName;

  const move = async () => {
    if (!target || problem || busy) return;
    setBusy("move");
    try {
      await moveMonthToPile(campaign.id, target, text, user);
      toast({ title: `Moved to ${pileLabel(target)}`, description: name });
      onClose();
    } catch (err) {
      toast({ title: "Not moved", description: err instanceof Error ? err.message : "Try again.", variant: "destructive" });
    } finally {
      setBusy("");
    }
  };

  const automatic = async () => {
    if (busy) return;
    setBusy("auto");
    try {
      await putPileBackToAutomatic(campaign.id, user);
      toast({ title: "Back to automatic", description: `${name} follows its dates again.` });
      onClose();
    } catch (err) {
      toast({ title: "Not changed", description: err instanceof Error ? err.message : "Try again.", variant: "destructive" });
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4" onClick={() => !busy && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="smm-move-title" data-test="smm-move-dialog"
        className="max-h-[92vh] w-full overflow-y-auto rounded-t-2xl border border-border bg-card p-4 shadow-2xl sm:max-w-md sm:rounded-xl"
        onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 id="smm-move-title" className="flex items-center gap-1.5 text-base font-semibold text-foreground">
              <ArrowRightLeft size={16} className="text-primary" /> Move to another tab
            </h3>
            <p className="truncate text-xs text-muted-foreground">
              {name} · now in <b className="text-foreground">{here ? pileLabel(here) : "—"}</b>{placed ? " (placed by hand)" : ""}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" disabled={!!busy}
            className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"><X size={18} /></button>
        </div>

        <div role="radiogroup" aria-label="Tab" className="grid gap-1.5">
          {SMM_LIFECYCLES.map((l) => {
            const on = target === l.key;
            const isHere = here === l.key;
            return (
              <button key={l.key} type="button" role="radio" aria-checked={on} disabled={isHere || !!busy}
                data-test={`smm-move-${l.key}`} onClick={() => setTarget(l.key)}
                className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition-colors disabled:opacity-45 ${on
                  ? "border-primary bg-primary/10" : "border-border hover:bg-accent"}`}>
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-foreground">{l.label}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">{l.hint}</span>
                </span>
                {isHere && <span className="shrink-0 text-[10px] font-semibold uppercase text-muted-foreground">Here now</span>}
              </button>
            );
          })}
        </div>

        <label htmlFor="smm-move-text" className="mt-3 block text-[11px] font-medium text-muted-foreground">
          {target === "off" ? "Why is the client not continuing? (needed)" : "Note (optional) — what the client said"}
        </label>
        <textarea id="smm-move-text" data-test="smm-move-text" value={text} onChange={(e) => setText(e.target.value)} rows={2}
          maxLength={SMM_CLIENT_NOTE_MAX} placeholder="e.g. not answering calls since 3 Dec"
          className="mt-1 w-full rounded-lg border border-border bg-background p-2.5 text-sm text-foreground outline-none focus:border-primary" />

        {target === "paused" && canPauseWithDates && (
          <div data-test="smm-move-pause-hint" className="mt-2 rounded-lg border border-border bg-muted/40 p-2.5 text-xs text-foreground">
            <b>Pause with dates</b> counts the days the client did not answer: they are not paid days, so the renewal day moves
            forward by the same days (the first day may be one that has already passed).
            <button type="button" data-test="smm-move-pause-dates" disabled={!!busy}
              onClick={() => { onClose(); onPauseWithDates(); }}
              className="mt-2 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground hover:bg-primary/90">
              <CalendarClock size={14} /> Pause with dates…
            </button>
          </div>
        )}

        {target && problem && (
          <p data-test="smm-move-problem" role="alert" className="mt-2 text-xs font-medium text-destructive">{problem}</p>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          {placed ? (
            <button type="button" data-test="smm-move-auto" onClick={automatic} disabled={!!busy}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border px-3 text-sm font-medium text-foreground hover:bg-accent">
              {busy === "auto" ? <Loader2 size={14} className="animate-spin" /> : <Undo2 size={14} />} Back to automatic
            </button>
          ) : <span />}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} disabled={!!busy}
              className="h-10 rounded-lg border border-border px-4 text-sm font-medium text-foreground hover:bg-accent">Close</button>
            <button type="button" data-test="smm-move-save" onClick={move} disabled={!!problem || !!busy}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
              {busy === "move" ? <Loader2 size={14} className="animate-spin" /> : <ArrowRightLeft size={14} />}
              {target === "paused" && canPauseWithDates ? "Just move it" : "Move"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
