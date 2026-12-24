/**
 * Late Work (owner, 2026-12-24) — `/late-work`. The one page of the late-work rules (`utils/lateWork`).
 *
 * A member sees their own counts and gives a reason. A Team Lead and the Tech Admin see the team, take a count away
 * or put it back, and find the work that waits for a client with the message ready to send. The Tech Admin has the
 * switch for the whole thing.
 */
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CheckCircle2, ChevronLeft, ChevronRight, Hourglass, Loader2, MessageSquareText, TimerReset, Undo2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import ClientHoldControls from "@/components/work/ClientHoldControls";
import ClientMessageDialog from "@/components/work/ClientMessageDialog";
import DeadlineChip from "@/components/work/DeadlineChip";
import { useSmmCampaigns } from "@/hooks/useSmmCampaigns";
import { useToast } from "@/hooks/use-toast";
import {
  canDecideCount, giveReason, putCountBack, removeCount, setLateWorkEnabled, watchCountsOf, watchHeld, watchLateSettings, watchTeamCounts,
  type LateSettings,
} from "@/services/lateWork";
import { useAuthStore } from "@/store/authStore";
import type { AppUser, Order, WorkAssignment } from "@/types";
import { clientHoldMessage, heldFor } from "@/utils/clientHold";
import {
  dayText, istDayOf, LATE_CYCLE_START_DAY, LATE_TRIAL_LAST_DAY, LATE_TYPE_LABEL, latePeriodOf, levelText, msOf, plusDays, strikeLevels,
  WARNINGS_BEFORE_ABSENT, type LateStrike, type LateType, type StrikeLevel,
} from "@/utils/lateWork";

type View = "mine" | "team" | "client";
const TYPES: LateType[] = ["ad", "website", "social", "other", "handout"];
const TONE: Record<StrikeLevel["kind"], string> = {
  warning: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  absent: "bg-rose-500/15 text-rose-700 dark:text-rose-400",
  trial: "bg-sky-500/15 text-sky-700 dark:text-sky-400",
  removed: "bg-muted text-muted-foreground",
};
const card = "rounded-xl border border-border bg-card p-4";
const small = "inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-medium hover:bg-accent disabled:opacity-50";

const periodStart = (period: string) => `${period}-${String(LATE_CYCLE_START_DAY).padStart(2, "0")}`;
const movePeriod = (period: string, by: 1 | -1) => latePeriodOf(plusDays(periodStart(period), by === 1 ? 35 : -5));
const periodText = (period: string) => `${dayText(periodStart(period))} to ${dayText(plusDays(periodStart(movePeriod(period, 1)), -1))}`;

export default function LateWork() {
  const user = useAuthStore((s) => s.user);
  const [params, setParams] = useSearchParams();
  const [settings, setSettings] = useState<LateSettings>({ enabled: true });
  useEffect(() => watchLateSettings(setSettings), []);
  const today = istDayOf(Date.now());
  const [period, setPeriod] = useState(latePeriodOf(today));
  if (!user) return null;

  const views: View[] = user.role === "tech_member" ? ["mine"] : user.role === "tech_team_leader" ? ["team", "client", "mine"] : ["team", "client"];
  const asked = params.get("view") as View | null;
  const view = asked && views.includes(asked) ? asked : views[0];

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <TimerReset className="text-primary" />
          <h1 className="font-display text-xl font-bold text-foreground">Late Work</h1>
        </div>
        {user.role === "tech_admin" && <OnOff settings={settings} user={user} />}
      </div>

      {!settings.enabled
        ? <p className="rounded-xl border border-border bg-muted p-3 text-sm text-foreground" data-test="late-off">Counting is off. Nothing new is counted until the Tech Admin turns it on.</p>
        : today <= LATE_TRIAL_LAST_DAY && (
          <p className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-3 text-sm text-foreground" data-test="late-trial">
            Trial until {dayText(LATE_TRIAL_LAST_DAY)}: late work is shown here but gives no warning and no absent. Real counting starts {dayText(plusDays(LATE_TRIAL_LAST_DAY, 1))}.
          </p>
        )}

      {views.length > 1 && (
        <div className="flex rounded-lg border border-border p-0.5 sm:inline-flex" role="tablist">
          {views.map((v) => (
            <button key={v} type="button" role="tab" aria-selected={view === v} data-test={`late-view-${v}`}
              onClick={() => setParams({ view: v }, { replace: true })}
              className={`h-9 flex-1 whitespace-nowrap rounded-md px-3 text-sm font-medium sm:flex-none ${view === v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}>
              {v === "team" ? "Team" : v === "mine" ? "My own" : "Waiting for client"}
            </button>
          ))}
        </div>
      )}

      {view !== "client" && (
        <div className="flex items-center justify-between gap-2">
          <button type="button" aria-label="Earlier month" onClick={() => setPeriod((p) => movePeriod(p, -1))} className="flex h-9 w-9 items-center justify-center rounded-lg border border-border hover:bg-muted"><ChevronLeft size={16} /></button>
          <p className="text-sm font-medium text-foreground" data-test="late-period">{periodText(period)}</p>
          <button type="button" aria-label="Later month" disabled={period >= latePeriodOf(today)} onClick={() => setPeriod((p) => movePeriod(p, 1))} className="flex h-9 w-9 items-center justify-center rounded-lg border border-border hover:bg-muted disabled:opacity-30"><ChevronRight size={16} /></button>
        </div>
      )}

      {view === "mine" && <Mine uid={(user.role === "tech_team_leader" && user.personalUid) || user.uid} period={period} />}
      {view === "team" && <Team user={user} period={period} />}
      {view === "client" && <WaitingForClient user={user} />}
      <HowItWorks />
    </div>
  );
}

function OnOff({ settings, user }: { settings: LateSettings; user: AppUser }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const turn = async (on: boolean) => {
    setBusy(true);
    try {
      await setLateWorkEnabled(on, { uid: user.uid, name: user.name });
    } catch {
      toast({ title: "Could not save", description: "Try again.", variant: "destructive" });
    } finally { setBusy(false); }
  };
  return (
    <label className="flex min-h-9 items-center gap-2 text-sm text-muted-foreground">
      Counting {settings.enabled ? "on" : "off"}
      <Switch checked={settings.enabled} disabled={busy} onCheckedChange={turn} aria-label="Count late work" data-test="late-switch" />
    </label>
  );
}

/** Three dots per type of work, filled by warnings; then how many absents. */
function Tally({ strikes, levels }: { strikes: LateStrike[]; levels: Map<string, StrikeLevel> }) {
  return (
    <div className="flex flex-wrap gap-2">
      {TYPES.map((type) => {
        const kinds = strikes.filter((s) => s.type === type).map((s) => levels.get(s.id)?.kind);
        const warnings = kinds.filter((k) => k === "warning").length;
        const absents = kinds.filter((k) => k === "absent").length;
        const trial = kinds.filter((k) => k === "trial").length;
        if (!warnings && !absents && !trial) return null;
        return (
          <span key={type} data-test={`late-tally-${type}`} className="inline-flex items-center gap-2 rounded-lg border border-border px-2.5 py-1.5 text-xs text-foreground">
            {LATE_TYPE_LABEL[type]}
            {warnings > 0 && (
              <span className="flex gap-1" role="img" aria-label={`${warnings} of ${WARNINGS_BEFORE_ABSENT} warnings`}>
                {Array.from({ length: WARNINGS_BEFORE_ABSENT }, (_, i) => (
                  <span key={i} className={`h-2 w-2 rounded-full ${i < warnings ? "bg-amber-500" : "bg-muted-foreground/25"}`} />
                ))}
              </span>
            )}
            {absents > 0 && <b className="font-semibold text-rose-600 dark:text-rose-400">{absents} absent</b>}
            {!warnings && !absents && <span className="text-sky-700 dark:text-sky-400">{trial} in the trial</span>}
          </span>
        );
      })}
    </div>
  );
}

function Count({ strike, level, children }: { strike: LateStrike; level: StrikeLevel | undefined; children?: React.ReactNode }) {
  return (
    <li className="space-y-1.5 border-t border-border py-3 first:border-t-0" data-test="late-count">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-foreground">{dayText(strike.date)}</span>
        <span className="text-xs text-muted-foreground">{LATE_TYPE_LABEL[strike.type]}</span>
        {level && <span data-test="late-level" className={`rounded-full px-2 py-0.5 text-xs font-medium ${TONE[level.kind]}`}>{levelText(level)}</span>}
      </div>
      <ul className="space-y-0.5 text-sm text-muted-foreground">
        {strike.works.map((w, i) => <li key={`${w.id}-${i}`} className="break-words"><span className="text-foreground">{w.title}</span>: {w.text}</li>)}
      </ul>
      {strike.reason && <p className="break-words text-sm text-foreground">Reason given: {strike.reason}</p>}
      {strike.removed && <p className="break-words text-xs text-muted-foreground">Removed by {strike.removed.byName}: {strike.removed.why}</p>}
      {children}
    </li>
  );
}

/** One small box for a sentence: why it was late, or why it is forgiven. */
function SentenceDialog({ title, about, label, action, optional, onSave, onClose }: {
  title: string; about: string; label: string; action: string; optional?: boolean; onSave: (text: string) => Promise<void>; onClose: () => void;
}) {
  const { toast } = useToast();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await onSave(text);
      onClose();
    } catch (e) {
      toast({ title: "Could not save", description: (e as Error)?.name === "NotYoursToDecide" ? (e as Error).message : "Try again.", variant: "destructive" });
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{about}</DialogDescription>
        </DialogHeader>
        <Textarea aria-label={label} placeholder={label} rows={3} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
        <Button onClick={save} disabled={busy || (!optional && !text.trim())} data-test="late-sentence-save">
          {busy && <Loader2 size={16} className="mr-2 animate-spin" />} {action}
        </Button>
      </DialogContent>
    </Dialog>
  );
}

const Loading = () => <div className="flex justify-center p-8"><Loader2 className="animate-spin text-muted-foreground" /></div>;
const Problem = () => <p className={`${card} text-sm text-foreground`}>Could not load this. Check the internet and open the page again.</p>;
const Nothing = ({ children }: { children: React.ReactNode }) => (
  <p className={`${card} flex items-center gap-2 text-sm text-foreground`} data-test="late-none"><CheckCircle2 size={18} className="shrink-0 text-emerald-600" /> {children}</p>
);

function Mine({ uid, period }: { uid: string; period: string }) {
  const [all, setAll] = useState<LateStrike[] | null | undefined>(undefined);
  const [explain, setExplain] = useState<LateStrike | null>(null);
  useEffect(() => { setAll(undefined); return watchCountsOf(uid, setAll, () => setAll(null)); }, [uid]);
  const mine = useMemo(() => (all || []).filter((s) => latePeriodOf(s.date) === period), [all, period]);
  const levels = useMemo(() => strikeLevels(mine), [mine]);
  if (all === undefined) return <Loading />;
  if (all === null) return <Problem />;
  if (!mine.length) return <Nothing>No late work in this period.</Nothing>;
  return (
    <div className={card}>
      <Tally strikes={mine} levels={levels} />
      <ul className="mt-2">
        {mine.map((s) => (
          <Count key={s.id} strike={s} level={levels.get(s.id)}>
            {!s.removed && (
              <button type="button" className={small} data-test="late-reason" onClick={() => setExplain(s)}>{s.reason ? "Change the reason" : "Give a reason"}</button>
            )}
          </Count>
        ))}
      </ul>
      {explain && (
        <SentenceDialog title="Why was it late?" about={`${dayText(explain.date)}. Your Team Lead or Tech Admin reads this and decides.`} label="The reason" action="Save"
          onSave={(t) => giveReason(explain, t)} onClose={() => setExplain(null)} />
      )}
    </div>
  );
}

function Team({ user, period }: { user: AppUser; period: string }) {
  const { toast } = useToast();
  const teamAdminUid = user.role === "tech_admin" ? user.uid : user.createdBy;
  const [all, setAll] = useState<LateStrike[] | null | undefined>(undefined);
  const [removing, setRemoving] = useState<LateStrike | null>(null);
  const [busy, setBusy] = useState("");
  useEffect(() => { setAll(undefined); return watchTeamCounts(teamAdminUid, period, setAll, () => setAll(null)); }, [teamAdminUid, period]);
  const levels = useMemo(() => strikeLevels(all || []), [all]);
  const people = useMemo(() => {
    const by = new Map<string, LateStrike[]>();
    for (const s of all || []) by.set(s.uid, [...(by.get(s.uid) || []), s]);
    const weight = (l: LateStrike[]) => l.reduce((n, s) => n + ({ absent: 100, warning: 10, trial: 1, removed: 0 }[levels.get(s.id)?.kind || "removed"]), 0);
    return [...by.values()].sort((a, b) => weight(b) - weight(a) || a[0].name.localeCompare(b[0].name));
  }, [all, levels]);

  if (all === undefined) return <Loading />;
  if (all === null) return <Problem />;
  if (!people.length) return <Nothing>Nobody has late work in this period.</Nothing>;

  const back = async (s: LateStrike) => {
    setBusy(s.id);
    try { await putCountBack(s); } catch { toast({ title: "Could not save", description: "Try again.", variant: "destructive" }); }
    setBusy("");
  };

  return (
    <div className="space-y-3">
      {people.map((list) => {
        const mayDecide = canDecideCount(list[0].uid);
        return (
          <details key={list[0].uid} className={card} data-test="late-person" open={people.length <= 3}>
            <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-foreground">{list[0].name}</span>
              <Tally strikes={list} levels={levels} />
            </summary>
            <ul className="mt-2">
              {list.map((s) => (
                <Count key={s.id} strike={s} level={levels.get(s.id)}>
                  {!mayDecide ? <p className="text-xs text-muted-foreground">Only the Tech Admin can decide this one.</p>
                    : s.removed
                      ? <button type="button" className={small} disabled={busy === s.id} data-test="late-put-back" onClick={() => back(s)}><Undo2 size={13} /> Put it back</button>
                      : <button type="button" className={small} data-test="late-remove" onClick={() => setRemoving(s)}>
                          {levels.get(s.id)?.kind === "absent" ? "Remove, make present" : "Remove"}
                        </button>}
                </Count>
              ))}
            </ul>
          </details>
        );
      })}
      {removing && (
        <SentenceDialog title="Remove this count?" optional label="Why (optional)" action="Remove"
          about={`${removing.name}, ${dayText(removing.date)}. If the day was marked absent for it, the earlier attendance comes back. Your name is kept with it.`}
          onSave={(why) => removeCount(removing, why, { uid: user.uid, name: user.name })} onClose={() => setRemoving(null)} />
      )}
    </div>
  );
}

function WaitingForClient({ user }: { user: AppUser }) {
  const [orders, setOrders] = useState<Order[] | null | undefined>(undefined);
  const [jobs, setJobs] = useState<WorkAssignment[]>([]);
  const { campaigns } = useSmmCampaigns(user);
  useEffect(() => watchHeld<Order>("orders", setOrders, () => setOrders(null)), []);
  // A job with an order is shown by its order; only work made without a sale is listed here on its own.
  useEffect(() => watchHeld<WorkAssignment>("work_assignments", (l) => setJobs(l.filter((j) => !j.orderId)), () => setJobs([])), []);

  const months = useMemo(() => (campaigns || [])
    .filter((c) => c.status === "active" && !c.history)
    .map((c) => ({ c, items: (c.items || []).filter((i) => i.status !== "posted" && i.approval?.state === "waiting") }))
    .filter((x) => x.items.length > 0), [campaigns]);

  if (orders === undefined) return <Loading />;
  if (orders === null) return <Problem />;
  const held = orders.filter((o) => ["unassigned", "assigned"].includes(o.status));
  const alone = jobs.filter((j) => ["assigned", "in_progress", "editing"].includes(j.status));
  if (!held.length && !alone.length && !months.length) return <Nothing>No work is waiting for a client.</Nothing>;

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">Send each client the message. When they answer, press Client replied.</p>
      {held.map((o) => (
        <div key={o.id} className={card} data-test="late-held">
          <p className="font-medium text-foreground">{o.businessName || "Client work"}</p>
          <p className="mb-2 text-xs text-muted-foreground">{o.assignedToName || "Not given to anyone yet"}{o.clientHold?.note ? ` · ${o.clientHold.note}` : ""}</p>
          <span className="flex flex-wrap items-center gap-1.5">
            <DeadlineChip promise={o.promise} hold={o.clientHold} />
            <ClientHoldControls work={{ ...o, orderId: o.id }} />
          </span>
        </div>
      ))}
      {alone.map((j) => (
        <div key={j.id} className={card} data-test="late-held">
          <p className="mb-2 font-medium text-foreground">{j.businessName || j.displayTitle}</p>
          <span className="flex flex-wrap items-center gap-1.5">
            <DeadlineChip promise={j.promise} hold={j.clientHold} />
            <ClientHoldControls work={{ ...j, assignmentId: j.id }} />
          </span>
        </div>
      ))}
      {months.map(({ c, items }) => (
        <WaitingMonth key={c.id} business={c.businessName} client={c.clientName} titles={items.map((i) => i.title || "Post")}
          sinceMs={Math.min(...items.map((i) => msOf(i.approval?.askedAt) || Date.now()))} />
      ))}
    </div>
  );
}

function WaitingMonth({ business, client, titles, sinceMs }: { business: string; client: string; titles: string[]; sinceMs: number }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={card} data-test="late-held-month">
      <p className="font-medium text-foreground">{business}</p>
      <p className="mb-2 break-words text-xs text-muted-foreground">Social media, waiting for approval: {titles.join(", ")}</p>
      <span className="flex flex-wrap items-center gap-2">
        <span className="inline-flex min-h-6 items-center gap-1 rounded-full bg-sky-500/15 px-2 text-xs font-medium text-sky-700 dark:text-sky-400"><Hourglass size={11} /> {heldFor(Date.now() - sinceMs)}</span>
        <button type="button" className={small} onClick={() => setOpen(true)}><MessageSquareText size={13} /> Message</button>
      </span>
      <ClientMessageDialog open={open} onOpenChange={setOpen} title={business}
        message={clientHoldMessage({ clientName: client, business, service: "Social media", sinceMs, waitingFor: "approval" })} />
    </div>
  );
}

function HowItWorks() {
  return (
    <details className={card}>
      <summary className="cursor-pointer text-sm font-medium text-foreground">How it works</summary>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
        <li>Work is late when it is not delivered by the time promised on the sale. Every late day is one count.</li>
        <li>The first 3 counts of one kind of work are warnings. After that each late day is marked absent (PA), one a day at most.</li>
        <li>Client not replying? Press "Waiting for client" on the work. The clock stops until they reply.</li>
        <li>Social media: each week one ad and one poster posted, and the ad's daily report filled in.</li>
        <li>Sundays, holidays and approved leave are never counted. Counts start again on the {LATE_CYCLE_START_DAY}th.</li>
        <li>The Team Lead or the Tech Admin can remove a count. A Team Lead's own is decided by the Tech Admin.</li>
      </ul>
    </details>
  );
}
