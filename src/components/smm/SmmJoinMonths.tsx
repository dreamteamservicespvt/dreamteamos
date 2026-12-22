/**
 * "Is this a renewal?" — two months on the board that may be one client's run (2026-12-22, `utils/smmRun`).
 *
 * One number with two business names, or one name on two numbers: the app cannot know whether the client took a
 * second month or runs a second shop, so it asks the people who set months up, once. Joined, the two read as
 * Month 1 → Month 2 on one card; "Different business" is remembered and never asked again.
 */
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Loader2, RefreshCcw } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { joinAsRenewal, markSeparateBusiness } from "@/services/smm";
import { splitMonths } from "@/utils/smmRun";
import { cycleRangeLabel } from "@/utils/smmPackage";
import type { SmmCampaign } from "@/types/smm";

export default function SmmJoinMonths({ months, byName }: { months: SmmCampaign[]; byName: string }) {
  const pairs = useMemo(() => splitMonths(months).ask, [months]);
  const [busy, setBusy] = useState("");
  const { toast } = useToast();
  if (pairs.length === 0) return null;

  const run = async (id: string, work: () => Promise<unknown>, done: string) => {
    setBusy(id);
    try {
      const ok = await work();
      toast(ok === false ? { title: "Nothing to change", description: "One of the two months has changed since." } : { title: done });
    } catch (err) {
      toast({ title: "Not saved", description: err instanceof Error ? err.message : "Try again.", variant: "destructive" });
    } finally {
      setBusy("");
    }
  };

  return (
    <section data-test="smm-join-months" className="rounded-xl border border-border bg-card p-3 text-foreground">
      <h2 className="flex items-center gap-2 text-sm font-bold"><RefreshCcw size={15} aria-hidden /> Same client, or two? ({pairs.length})</h2>
      <ul className="mt-2 space-y-2">
        {pairs.map(({ prev, next }) => (
          <li key={next.id} data-test="smm-join-pair" className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-2.5 text-xs">
            <div className="min-w-[12rem] flex-1 space-y-0.5">
              {[prev, next].map((m) => (
                <Link key={m.id} to={`/smm/${m.id}`} className="block break-words hover:underline">
                  <b className="text-sm">{m.businessName || m.clientName}</b>
                  <span className="text-muted-foreground"> · {cycleRangeLabel(m.cycle)} · {m.clientPhone}</span>
                </Link>
              ))}
            </div>
            <button type="button" disabled={!!busy} data-test="smm-join-yes"
              onClick={() => run(next.id, () => joinAsRenewal(prev.id, next.id, byName), "Joined — the second month is now the renewal")}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
              {busy === next.id && <Loader2 size={13} className="animate-spin" />} Same client — renewal
            </button>
            <button type="button" disabled={!!busy} data-test="smm-join-no"
              onClick={() => run(next.id, () => markSeparateBusiness(next.id), "Kept as two clients")}
              className="inline-flex h-9 items-center rounded-lg border border-border px-3 font-medium hover:bg-accent disabled:opacity-50">
              Different business
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
