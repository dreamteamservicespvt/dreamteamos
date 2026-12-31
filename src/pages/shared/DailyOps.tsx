import { useEffect, useMemo, useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { addDays, format } from "date-fns";
import { CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, Circle, ListChecks, Loader2, Pencil, Users, XCircle } from "lucide-react";
import { db } from "@/services/firebase";
import { useAttendancePerson } from "@/hooks/useAttendancePerson";
import { useAuthStore } from "@/store/authStore";
import { useToast } from "@/hooks/use-toast";
import { useDailyOpsAccess } from "@/hooks/useDailyOpsAccess";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { PlanExistsError, saveDailyPlan, watchDailyOpsDay, watchMyDailyOps, watchTeamDailyOps, type DailyOpsDay } from "@/services/dailyOps";
import {
  DAILY_OPS_WRITER_ROLES, buildPlanMessage, buildReportMessage, longDate, priorityBadge, reportCount, teamAdminUidOf,
  usableItems, type DailyOpsItem,
} from "@/utils/dailyOps";
import { MessageCopy, PlanEditor, blankItems } from "@/components/daily-ops/DailyOpsParts";
import { DailyOpsReportForm } from "@/components/daily-ops/DailyOpsReportStep";
import ProgressCard, { ProgressBar } from "@/components/daily-ops/ProgressCard";
import StreakBoard from "@/components/daily-ops/StreakBoard";
import { ReasonStatus, ReasonsInbox, useReasons } from "@/components/daily-ops/Reasons";
import { StreakStrip } from "@/components/daily-ops/StreakParts";
import { dayPercent } from "@/utils/dailyStreak";
import type { AppUser } from "@/types";

/**
 * Daily Operations (2026-12-05, `orders-work.md` §9.24) — `/daily-ops`.
 *
 * My day: write today's plan (priority order) → copy the WhatsApp message; in the evening mark each work
 * and copy the report. Any past date opens from the calendar (read only). Team (team leader, tech admin):
 * everyone's plan and result for the chosen date, and who has not written one. Streak board (2026-12-30, §9.29):
 * everybody's daily streak and the weekly certificates, for the whole team; during the day My day shows the progress.
 * Reasons: why works were not completed. The team leader marks each genuine or not, the tech admin sees them (`?tab=reasons`).
 * The monthly report is a page of its own for the admins (`/daily-reports`).
 */
export default function DailyOps() {
  const user = useAuthStore((s) => s.user);
  const access = useDailyOpsAccess();
  const today = format(new Date(), "yyyy-MM-dd");
  const [date, setDate] = useState(today);
  const writer = !!user && DAILY_OPS_WRITER_ROLES.includes(user.role);
  const overseer = user?.role === "tech_team_leader" || user?.role === "tech_admin";
  const [params, setParams] = useSearchParams();
  // A notification about an earlier day opens that day.
  const asked = params.get("date");
  useEffect(() => { if (asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked <= today) setDate(asked); }, [asked]); // eslint-disable-line react-hooks/exhaustive-deps
  const tabs = ([["mine", "My day", writer], ["board", "Streak board", true], ["team", "Team", overseer], ["reasons", "Reasons", overseer]] as const).filter((t) => t[2]);
  const tab = tabs.find((t) => t[0] === params.get("tab"))?.[0] ?? tabs.find((t) => t[0] !== "board")?.[0] ?? "board";
  const setTab = (t: string) => setParams({ tab: t }, { replace: true });

  // The number on the tab is work to do, so the tech admin, who only looks on, has none.
  const waiting = useReasons(user && overseer && access ? teamAdminUidOf(user) : null, "waiting")?.filter((r) => user?.role !== "tech_admin" || r.forAdmin).length || 0;

  // One person, one plan (2026-12-23): a linked Team Lead's day is the personal account's. The days written under the
  // Team Lead login before the link stay readable.
  const { person, linked, loading: findingPerson } = useAttendancePerson();
  const writesFor = (linked && person) || user;
  const [myDays, setMyDays] = useState<DailyOpsDay[]>([]);
  const [leadDays, setLeadDays] = useState<DailyOpsDay[]>([]);
  useEffect(() => (writesFor && writer && !findingPerson ? watchMyDailyOps(writesFor.uid, setMyDays) : undefined), [writesFor?.uid, writer, findingPerson]); // eslint-disable-line react-hooks/exhaustive-deps
  const alsoLead = !!user && !!writesFor && writesFor.uid !== user.uid;
  useEffect(() => {
    setLeadDays([]);
    return alsoLead && user ? watchMyDailyOps(user.uid, setLeadDays) : undefined;
  }, [alsoLead, user?.uid]); // eslint-disable-line react-hooks/exhaustive-deps
  const wroteAsLead = date !== today && leadDays.some((d) => d.date === date) && !myDays.some((d) => d.date === date);

  if (access === null || findingPerson) return <div className="flex justify-center p-10"><Loader2 className="animate-spin text-muted-foreground" /></div>;
  if (!user || !access) return <Navigate to="/" replace />;

  const daysWithPlan = [...myDays, ...leadDays].map((d) => new Date(`${d.date}T00:00:00`));
  const shift = (n: number) => setDate((d) => {
    const next = format(addDays(new Date(`${d}T00:00:00`), n), "yyyy-MM-dd");
    return next > today ? d : next;
  });

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <ListChecks className="text-primary" />
          <h1 className="font-display text-xl font-bold text-foreground">Daily Operations</h1>
        </div>
        {tab !== "board" && tab !== "reasons" && <div className="flex items-center gap-1">
          <button type="button" aria-label="Previous day" onClick={() => shift(-1)} className="flex h-9 w-9 items-center justify-center rounded-lg border border-border hover:bg-muted"><ChevronLeft size={16} /></button>
          <Popover>
            <PopoverTrigger asChild>
              <button type="button" data-test="daily-ops-date" className="flex h-9 items-center gap-2 rounded-lg border border-border px-3 text-sm font-medium text-foreground hover:bg-muted">
                <CalendarDays size={15} /> {date === today ? "Today" : format(new Date(`${date}T00:00:00`), "dd MMM yyyy")}
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="end">
              <Calendar
                mode="single"
                selected={new Date(`${date}T00:00:00`)}
                onSelect={(d) => d && setDate(format(d, "yyyy-MM-dd"))}
                disabled={(d) => format(d, "yyyy-MM-dd") > today}
                modifiers={{ planned: daysWithPlan }}
                modifiersClassNames={{ planned: "font-bold underline decoration-primary decoration-2 underline-offset-4" }}
              />
            </PopoverContent>
          </Popover>
          <button type="button" aria-label="Next day" disabled={date >= today} onClick={() => shift(1)} className="flex h-9 w-9 items-center justify-center rounded-lg border border-border hover:bg-muted disabled:opacity-30"><ChevronRight size={16} /></button>
        </div>}
      </div>

      {tabs.length > 1 && (
        <div className="inline-flex max-w-full overflow-x-auto rounded-lg border border-border p-0.5">
          {tabs.map(([t, label]) => (
            <button key={t} type="button" onClick={() => setTab(t)} aria-pressed={tab === t}
              className={`h-8 shrink-0 whitespace-nowrap rounded-md px-2 text-sm sm:px-3 font-medium ${tab === t ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}>
              {label}
              {t === "reasons" && waiting > 0 && <span className={`ml-1.5 rounded-full px-1.5 py-0.5 text-xs font-semibold tabular-nums ${tab === t ? "bg-primary-foreground text-primary" : "bg-primary text-primary-foreground"}`} aria-label={`${waiting} waiting`}>{waiting}</span>}
            </button>
          ))}
        </div>
      )}

      {tab === "board" ? <StreakBoard teamAdminUid={teamAdminUidOf(user)} uid={writer ? (writesFor || user).uid : null} name={(writesFor || user).name} avatar={(writesFor || user).avatar} />
        : tab === "reasons" ? <ReasonsInbox teamAdminUid={teamAdminUidOf(user)} admin={user.role === "tech_admin"} />
        : tab === "mine" && writer ? <MyDay user={wroteAsLead || !writesFor ? user : writesFor} date={date} today={today} /> : <TeamDay user={user} date={date} />}
    </div>
  );
}

function MyDay({ user, date, today }: { user: AppUser; date: string; today: string }) {
  const { toast } = useToast();
  const [day, setDay] = useState<DailyOpsDay | null | undefined>(undefined);
  const [editing, setEditing] = useState(false);
  const [items, setItems] = useState<DailyOpsItem[]>(blankItems());
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState<string | null>(null);
  /** The report form is open: at the end of the day, or again to finish what was left. */
  const [ending, setEnding] = useState(false);
  useEffect(() => { setDay(undefined); setEditing(false); setJustSaved(null); setEnding(false); return watchDailyOpsDay(user.uid, date, setDay); }, [user.uid, date]);

  if (day === undefined) return <div className="flex justify-center p-8"><Loader2 className="animate-spin text-muted-foreground" /></div>;
  const isToday = date === today;
  const list = day ? usableItems(day.items) : [];

  if (justSaved) {
    return (
      <Card title="Plan saved — send it on WhatsApp">
        <MessageCopy text={justSaved} />
        <button type="button" onClick={() => setJustSaved(null)} className="mt-3 h-10 w-full rounded-lg border border-border text-sm font-semibold hover:bg-muted">Done</button>
      </Card>
    );
  }

  if ((!day || !list.length || editing) && isToday) {
    const submit = async () => {
      if (!usableItems(items).length || saving) return;
      setSaving(true);
      try {
        await saveDailyPlan(user, date, items, day);
        setJustSaved(buildPlanMessage(user.name, date, items));
        setEditing(false);
      } catch (e) {
        if (e instanceof PlanExistsError) { setEditing(false); toast({ title: "Plan already saved", description: e.message }); return; }
        toast({ title: "Not saved", description: "Check the connection and try again.", variant: "destructive" });
      } finally {
        setSaving(false);
      }
    };
    return (
      <Card title={editing ? "Edit today's plan" : "Today's plan"} subtitle={`${longDate(date)} · most important work first`}>
        <PlanEditor items={items} onChange={setItems} />
        <div className="mt-3 flex gap-2">
          {editing && <button type="button" onClick={() => setEditing(false)} className="h-10 flex-1 rounded-lg border border-border text-sm text-muted-foreground hover:bg-muted">Cancel</button>}
          <button type="button" onClick={submit} disabled={saving || !usableItems(items).length}
            className="flex h-10 flex-[2] items-center justify-center gap-2 rounded-lg bg-primary text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
            {saving && <Loader2 size={14} className="animate-spin" />} Submit
          </button>
        </div>
      </Card>
    );
  }

  if (!day || !list.length) {
    return <Card title="Nothing written" subtitle={longDate(date)}><p className="text-sm text-muted-foreground">No Daily Operations were written on this day.</p></Card>;
  }

  const reported = !!day.reportSubmittedAt;
  const running = isToday && !reported;
  return (
    <div className="space-y-4">
      {isToday && <StreakStrip uid={user.uid} />}
      {reported && !ending && <ReasonStatus uid={user.uid} date={date} />}
      <Card title={running ? "Today" : "Plan"} subtitle={longDate(date)}
        action={running && !ending ? (
          <button type="button" onClick={() => { setItems(list); setEditing(true); }} className="flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-primary hover:bg-primary/10"><Pencil size={13} /> Edit</button>
        ) : null}>
        {running && !ending ? <ProgressCard day={day} onEnd={() => setEnding(true)} /> : <ItemList items={list} />}
        <details className="mt-3">
          <summary className="cursor-pointer text-xs font-medium text-primary">Morning message</summary>
          <div className="mt-2"><MessageCopy text={buildPlanMessage(user.name, date, list)} /></div>
        </details>
      </Card>
      {ending || (!reported && !isToday) ? (
        <Card title="End-of-day report" subtitle="Mark each work, then send it">
          <DailyOpsReportForm user={user} day={day} onDone={() => setEnding(false)} onSkip={isToday ? () => setEnding(false) : undefined} skipLabel="Back" />
        </Card>
      ) : reported ? (
        <Card title="End-of-day report" subtitle={`${reportCount(list).done} of ${list.length} completed`}>
          <MessageCopy text={buildReportMessage(user.name, date, list)} />
          {isToday && reportCount(list).done < list.length && (
            <button type="button" onClick={() => setEnding(true)} className="mt-3 h-10 w-full rounded-lg border border-primary/50 text-sm font-semibold text-primary hover:bg-primary/10">Finished the rest? Update the report</button>
          )}
        </Card>
      ) : null}
    </div>
  );
}

function TeamDay({ user, date }: { user: AppUser; date: string }) {
  const teamAdminUid = teamAdminUidOf(user);
  const [days, setDays] = useState<DailyOpsDay[] | null>(null);
  const [people, setPeople] = useState<AppUser[]>([]);
  useEffect(() => { setDays(null); return watchTeamDailyOps(teamAdminUid, date, setDays); }, [teamAdminUid, date]);
  useEffect(() => onSnapshot(
    query(collection(db, "users"), where("createdBy", "==", teamAdminUid)),
    (s) => setPeople(s.docs.map((d) => ({ uid: d.id, ...d.data() } as AppUser))),
    () => setPeople([]),
  ), [teamAdminUid]);

  const missing = useMemo(() => people.filter((p) =>
    (p.role === "tech_member" || p.role === "tech_team_leader") && p.isActive !== false && !p.externalCreator
    && p.employmentType !== "part_time" && !(days || []).some((d) => d.uid === p.uid)
    // Two linked logins are one person: listed once, under the personal account, and not when either wrote.
    && !(p.personalUid && people.some((q) => q.uid === p.personalUid && q.isActive !== false))
    && !(p.leadUid && (days || []).some((d) => d.uid === p.leadUid)),
  ), [people, days]);

  if (!days) return <div className="flex justify-center p-8"><Loader2 className="animate-spin text-muted-foreground" /></div>;
  /** Wrote it as a Team Lead, or for the personal account of one. */
  const isLead = (d: DailyOpsDay) => d.role === "tech_team_leader" || people.some((p) => p.personalUid === d.uid && p.isActive !== false);
  const sorted = [...days].sort((a, b) => Number(isLead(b)) - Number(isLead(a)) || a.name.localeCompare(b.name));

  return (
    <div className="space-y-3" data-test="daily-ops-team">
      <p className="flex items-center gap-1.5 text-sm text-muted-foreground"><Users size={15} /> {sorted.length} wrote a plan · {longDate(date)}</p>
      {sorted.map((d) => {
        const list = usableItems(d.items);
        const c = reportCount(list);
        return (
          <Card key={d.id} title={`${d.name}${isLead(d) ? " · Team Leader" : ""}`}
            subtitle={d.reportSubmittedAt ? `${c.done} of ${c.total} completed` : `${c.total} planned · report not sent yet`}>
            <div className="mb-3 flex items-center gap-3"><div className="flex-1"><ProgressBar percent={dayPercent(list, d.progress)} label={`${d.name}: progress`} /></div><span className="text-xs font-semibold tabular-nums text-foreground">{dayPercent(list, d.progress)}%</span></div>
            <ItemList items={list} />
            {!!d.removed?.length && <p className="mt-2 text-xs text-muted-foreground">Taken off the plan: {d.removed.join(", ")}</p>}
          </Card>
        );
      })}
      {missing.length > 0 && (
        <div className="rounded-xl border border-dashed border-warning/50 bg-warning/5 p-3">
          <p className="text-xs font-semibold text-warning">No plan written ({missing.length})</p>
          <p className="mt-1 text-sm text-foreground">{missing.map((p) => p.name).join(", ")}</p>
          <p className="mt-1 text-[11px] text-muted-foreground">Includes anyone on leave or off that day, and remote members (who do not use this section).</p>
        </div>
      )}
    </div>
  );
}

function ItemList({ items }: { items: DailyOpsItem[] }) {
  return (
    <ul className="space-y-1.5">
      {items.map((it, i) => (
        <li key={it.id} className="flex items-start gap-2 text-sm">
          <span className="shrink-0">{priorityBadge(i + 1)}</span>
          <span className="min-w-0 flex-1 break-words text-foreground">
            {it.text}
            {it.remark && <span className="block text-xs text-muted-foreground">💬 {it.remark}</span>}
          </span>
          {it.status === "done" ? <CheckCircle2 size={16} className="shrink-0 text-success" aria-label="Completed" />
            : it.status === "not_done" ? <XCircle size={16} className="shrink-0 text-destructive" aria-label="Not completed" />
              : <Circle size={16} className="shrink-0 text-muted-foreground/50" aria-label="Not reported" />}
        </li>
      ))}
    </ul>
  );
}

function Card({ title, subtitle, action, children }: { title: string; subtitle?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <div className="mb-3 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-display font-semibold text-foreground">{title}</h2>
          {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
