/**
 * Reasons for works not completed (owner, 2026-12-30; `orders-work.md` §9.29): the Tech Lead marks each one Genuine or
 * Not genuine, the Tech Admin only looks on, and the member sees where theirs stands. Marks go through the server.
 */
import { useEffect, useState } from "react";
import { format } from "date-fns";
import { CheckCircle2, Clock, Loader2, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import MemberAvatar from "@/components/MemberAvatar";
import { useToast } from "@/hooks/use-toast";
import { markReason, watchReason, watchReasons, type SavedReason } from "@/services/dailyStreak";
import { verifierOf, type ReasonDay, type ReasonMark, type ReasonState, type ReasonTask } from "@/utils/dailyStreak";

const TABS: [ReasonState, string][] = [["waiting", "Waiting"], ["genuine", "Genuine"], ["not_genuine", "Not genuine"]];
const EMPTY: Record<ReasonState, string> = {
  waiting: "No reasons are waiting. When a member sends a report with a work not completed, the reason comes here.",
  genuine: "No reasons marked genuine this month or last month.",
  not_genuine: "No reasons marked not genuine this month or last month.",
};
const dayWords = (date: string) => format(new Date(`${date}T00:00:00`), "EEE, d MMM");

/** The team's reasons in this state, live. */
export function useReasons(teamAdminUid: string | null, state: ReasonState): SavedReason[] | null | undefined {
  const [list, setList] = useState<SavedReason[] | null | undefined>(undefined);
  useEffect(() => { setList(undefined); return teamAdminUid ? watchReasons(teamAdminUid, state, setList) : undefined; }, [teamAdminUid, state]);
  return list;
}

export function ReasonsInbox({ teamAdminUid, admin }: { teamAdminUid: string; admin: boolean }) {
  const [state, setState] = useState<ReasonState>("waiting");
  const list = useReasons(teamAdminUid, state);
  return (
    <div className="space-y-3" data-test="reasons">
      <section className="rounded-2xl border border-border bg-card p-4">
        <h2 className="font-display font-semibold text-foreground">Reasons</h2>
        <p className="text-xs text-muted-foreground">Works not completed, and why.{admin && " The Tech Lead marks them; here you see each one."} When every reason of a day is genuine, the day counts in the member's streak. When one is not, it does not.</p>
        <div className="mt-3 flex gap-1 rounded-lg border border-border p-0.5">
          {TABS.map(([s, label]) => (
            <button key={s} type="button" aria-pressed={state === s} onClick={() => setState(s)}
              className={cn("h-9 flex-1 whitespace-nowrap rounded-md text-sm font-medium", state === s ? "bg-primary/15 text-primary" : "text-muted-foreground hover:text-foreground")}>{label}</button>
          ))}
        </div>
      </section>
      {list === undefined && <div className="flex justify-center p-8"><Loader2 className="animate-spin text-muted-foreground" /></div>}
      {list === null && <p className="px-1 text-sm text-muted-foreground" role="alert">The reasons could not be read. Check the connection and open this again.</p>}
      {list?.length === 0 && <p className="px-1 py-4 text-sm text-muted-foreground">{EMPTY[state]}</p>}
      {list?.map((r) => <ReasonCard key={r.id} r={r} canMark={!admin || r.forAdmin} />)}
    </div>
  );
}

function ReasonCard({ r, canMark }: { r: SavedReason; canMark: boolean }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-4" data-test="reason-card">
      <div className="flex items-center gap-3">
        <MemberAvatar name={r.name} avatar={r.avatar} size={40} />
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-display font-semibold text-foreground">{r.name}</h3>
          <p className="text-xs text-muted-foreground">{dayWords(r.date)}, sent {format(new Date(r.sentMs), "h:mm a")}</p>
        </div>
        <p className="shrink-0 text-right text-xs text-muted-foreground"><span className="block font-display text-lg font-bold tabular-nums leading-tight text-foreground">{r.done} of {r.total}</span>completed</p>
      </div>
      <ul className="mt-3 divide-y divide-border border-t border-border">
        {r.tasks.map((t) => <ReasonRow key={t.id} id={r.id} t={t} name={r.name} canMark={canMark} />)}
      </ul>
      {r.markedBy && r.state !== "waiting" && <p className="mt-1 text-xs text-muted-foreground">Marked by {r.markedBy}.{canMark && " You can change it."}</p>}
    </section>
  );
}

function ReasonRow({ id, t, name, canMark }: { id: string; t: ReasonTask; name: string; canMark: boolean }) {
  const { toast } = useToast();
  const [saving, setSaving] = useState<ReasonMark | null>(null);
  const mark = async (m: ReasonMark) => {
    if (saving) return;
    setSaving(m);
    try {
      await markReason(id, t, m);
      toast({ title: m === "genuine" ? "Marked genuine" : "Marked not genuine", description: `${name}'s streak is updated.` });
    } catch (e) {
      toast({ title: "Not saved", description: (e as Error).message, variant: "destructive" });
    } finally {
      setSaving(null);
    }
  };
  const button = (m: ReasonMark, label: string, Icon: typeof CheckCircle2, on: string, off: string) => (
    <button type="button" onClick={() => mark(m)} disabled={!!saving} aria-pressed={t.mark === m} data-test={`mark-${m}`}
      className={cn("flex h-11 items-center justify-center gap-2 rounded-xl border text-sm font-semibold transition-colors disabled:opacity-60", t.mark === m ? on : off)}>
      {saving === m ? <Loader2 size={16} className="animate-spin" /> : <Icon size={16} aria-hidden />} {label}
    </button>
  );
  return (
    <li className="py-3">
      <p className="break-words text-sm font-semibold text-foreground">{t.text}</p>
      <p className="mt-1 text-xs text-muted-foreground">Reason</p>
      <p className="break-words text-sm text-foreground">{t.reason}</p>
      {canMark ? <div className="mt-3 grid grid-cols-2 gap-2">
        {button("genuine", "Genuine", CheckCircle2, "border-success bg-success text-success-foreground", "border-border text-foreground hover:border-success hover:bg-success/10")}
        {button("not_genuine", "Not genuine", XCircle, "border-destructive bg-destructive text-destructive-foreground", "border-border text-foreground hover:border-destructive hover:bg-destructive/10")}
      </div> : <p data-test="reason-mark" className={cn("mt-2 text-xs font-semibold", STANDS[t.mark ?? "waiting"].look)}>{t.mark ? MARKED[t.mark] : "Waiting for the Tech Lead"}</p>}
    </li>
  );
}

const MARKED: Record<ReasonMark, string> = { genuine: "Genuine", not_genuine: "Not genuine" };
const STANDS: Record<ReasonState, { title: (by: string) => string; body: string; Icon: typeof Clock; look: string }> = {
  waiting: { title: (by) => `Verifying by ${by}`, body: "Your streak is safe while your reason is being verified.", Icon: Clock, look: "text-primary" },
  genuine: { title: () => "Reason accepted", body: "This day is counted in your streak.", Icon: CheckCircle2, look: "text-success" },
  not_genuine: { title: () => "Reason not accepted", body: "This day is not counted in your streak.", Icon: XCircle, look: "text-destructive" },
};

/** On the member's own day: where their reasons stand. Nothing when there are none. */
export function ReasonStatus({ uid, date }: { uid: string; date: string }) {
  const [r, setR] = useState<ReasonDay | null>(null);
  useEffect(() => { setR(null); return watchReason(uid, date, setR); }, [uid, date]);
  if (!r) return null;
  const s = STANDS[r.state];
  return (
    <section className="rounded-xl border border-border bg-card p-4" data-test="reason-status" role="status">
      <div className="flex items-start gap-3">
        <s.Icon size={22} className={cn("mt-0.5 shrink-0", s.look)} aria-hidden />
        <div className="min-w-0">
          <h2 className="font-display font-semibold text-foreground">{s.title(verifierOf(r))}</h2>
          <p className="text-sm text-muted-foreground">{s.body}</p>
        </div>
      </div>
      <ul className="mt-3 space-y-2 border-t border-border pt-3">
        {r.tasks.map((t) => (
          <li key={t.id} className="flex items-start justify-between gap-3 text-sm">
            <span className="min-w-0 break-words text-foreground">{t.text}<span className="block text-xs text-muted-foreground">{t.reason}</span></span>
            <span className={cn("shrink-0 text-xs font-semibold", STANDS[t.mark ?? "waiting"].look)}>{t.mark ? MARKED[t.mark] : "Verifying"}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
