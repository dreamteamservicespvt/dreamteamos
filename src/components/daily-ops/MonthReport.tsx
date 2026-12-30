import { useEffect, useMemo, useState } from "react";
import { format } from "date-fns";
import { CalendarHeart, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Circle, Download, Loader2, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { loadTeamReport, type TeamReport } from "@/services/dailyStreak";
import { watchHolidayRecordsInRange } from "@/services/techAttendance";
import { buildMonthReport, holidaysUntil, KIND_WORDS, monthGrid, nextHolidays, remarkWords, shiftMonth, statusWords, type ReportDay } from "@/utils/monthReport";
import { downloadMonthReport, monthWords } from "@/utils/monthReportArt";

const at = (d: string) => new Date(`${d}T00:00:00`);

/**
 * The month of one tech person (2026-12-30): every day's works and how they ended, holidays marked, and the same as a PDF.
 * For the tech lead, the tech admin, the sales admin and the CEO only (owner). They are not all in the tech team, so the server
 * checks who asks and sends the days (`api/daily-streak`, `report`).
 */
export default function MonthReport({ firstMonth }: { firstMonth?: string }) {
  const { toast } = useToast();
  const today = format(new Date(), "yyyy-MM-dd");
  const [month, setMonth] = useState(firstMonth || today.slice(0, 7));
  const [picked, setPicked] = useState<string | null>(null);
  const [got, setGot] = useState<TeamReport | null | string>(null);
  const [people, setPeople] = useState<TeamReport["people"]>([]);
  const [holidays, setHolidays] = useState<Map<string, string>>(new Map());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    setGot(null);
    loadTeamReport(month, picked).then((r) => { if (live) { setPeople(r.people); setGot(r); } }, (e: Error) => live && setGot(e.message));
    return () => { live = false; };
  }, [month, picked]);
  const data = got && typeof got !== "string" ? got : null;
  const row = data?.row ?? null;
  const uid = picked ?? row?.uid ?? null;
  const from = `${month}-01` < today ? `${month}-01` : today;
  const until = holidaysUntil(today);
  useEffect(() => watchHolidayRecordsInRange(from, until, (m) => setHolidays(new Map([...m].map(([d, h]) => [d, h.label || "Holiday"])))), [from, until]);

  const report = useMemo(() => buildMonthReport(month, data?.days || [], today, holidays, row), [month, data, today, holidays, row]);
  const coming = useMemo(() => nextHolidays(holidays, today), [holidays, today]);
  const name = people.find((p) => p.uid === uid)?.name || "";
  const byDate = new Map(report.days.map((d) => [d.date, d]));
  const shown = report.days.filter((d) => d.kind !== "ahead" && d.kind !== "before" && d.kind !== "sunday").reverse();

  const download = async () => {
    setSaving(true);
    try { await downloadMonthReport(report, name, coming); } catch { toast({ title: "Not downloaded", description: "Please try again.", variant: "destructive" }); } finally { setSaving(false); }
  };
  const step = "flex h-10 w-10 items-center justify-center rounded-lg border border-border hover:bg-muted disabled:opacity-30";

  return (
    <div className="space-y-4" data-test="month-report">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <button type="button" aria-label="Previous month" className={step} onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft size={16} /></button>
          <span className="min-w-[9rem] text-center font-display font-semibold text-foreground" aria-live="polite">{monthWords(month)}</span>
          <button type="button" aria-label="Next month" className={step} disabled={month >= shiftMonth(today.slice(0, 7), 1)} onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight size={16} /></button>
        </div>
        {people.length > 1 && (
          <span className="relative min-w-0 flex-1 basis-[180px]">
            {/* appearance-none: Safari otherwise paints its own light box in dark mode. */}
            <select aria-label="Person" value={uid || ""} onChange={(e) => setPicked(e.target.value)} className="h-10 w-full appearance-none truncate rounded-lg border border-border bg-card pl-3 pr-9 text-base text-foreground sm:text-sm">
              {people.map((p) => <option key={p.uid} value={p.uid} className="bg-card text-foreground">{p.name}</option>)}
            </select>
            <ChevronDown size={16} className="pointer-events-none absolute right-3 top-3 text-muted-foreground" aria-hidden />
          </span>
        )}
        <button type="button" onClick={download} disabled={saving || !data || !report.planned} data-test="report-pdf"
          className="ml-auto flex h-10 items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
          {saving ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />} PDF
        </button>
      </div>

      {typeof got === "string" ? <p className="text-sm text-muted-foreground" role="alert">{got}</p>
        : data && !row ? <p className="text-sm text-muted-foreground">Names appear here after the first streak count, tonight.</p>
        : !data ? <div className="flex justify-center p-8"><Loader2 className="animate-spin text-muted-foreground" /></div> : (
          <>
            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {([["Days planned", report.planned], ["Works completed", `${report.completed}/${report.works}`], ["Of all works", `${report.percent}%`], ["Streak days", report.kept]] as const).map(([label, n]) => (
                <div key={label} className="flex flex-col-reverse rounded-2xl border border-border bg-card p-3">
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="font-display text-2xl font-bold tabular-nums text-foreground">{n}</dd>
                </div>
              ))}
            </dl>

            <section className="rounded-2xl border border-border bg-card p-3 sm:p-4">
              <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
                {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <span key={d} className="pb-1 text-center text-xs text-muted-foreground">{d}</span>)}
                {monthGrid(month).map((date, i) => { const d = date && byDate.get(date); return d ? <DayCell key={d.date} d={d} today={d.date === today} /> : <span key={`x${i}`} />; })}
              </div>
              <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <li className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-primary" /> All completed</li>
                <li className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-primary/25" /> Some left</li>
                <li className="flex items-center gap-1.5"><span className="h-3 w-3 rounded border-2 border-violet-500" /> Holiday</li>
              </ul>
            </section>

            <section className="rounded-2xl border border-border bg-card p-4" data-test="next-holidays">
              <h2 className="flex items-center gap-2 font-display font-semibold text-foreground"><CalendarHeart size={18} className="text-violet-500" aria-hidden /> Next holidays</h2>
              {!coming.length && <p className="mt-1 text-sm text-muted-foreground">No holidays are announced yet. Sundays are always off.</p>}
              <ul className="mt-2 space-y-1.5">
                {coming.map((h) => (
                  <li key={h.date} className="flex flex-wrap gap-x-3 text-sm"><span className="w-32 shrink-0 font-medium tabular-nums text-foreground">{format(at(h.date), "EEE, d MMM yyyy")}</span><span className="min-w-0 flex-1 text-muted-foreground">{h.label}</span></li>
                ))}
              </ul>
            </section>

            {shown.length > 0 && (
              <section className="rounded-2xl border border-border bg-card px-4 py-1" aria-label="Day by day">
                <ul className="divide-y divide-border">{shown.map((d) => <DayRow key={d.date} d={d} />)}</ul>
              </section>
            )}
          </>
        )}
    </div>
  );
}

function DayCell({ d, today }: { d: ReportDay; today: boolean }) {
  const worked = d.kind === "worked";
  const full = worked && d.done === d.total;
  const said = worked ? `${d.done} of ${d.total} works completed` : KIND_WORDS[d.kind as Exclude<typeof d.kind, "worked">];
  const body = (
    <>
      <span className="text-sm font-semibold tabular-nums">{Number(d.date.slice(8))}</span>
      <span className="w-full truncate text-center text-[11px] leading-tight">{worked ? `${d.done}/${d.total}` : d.kind === "holiday" ? d.holiday : d.kind === "leave" ? "Leave" : d.kind === "none" ? "No plan" : ""}</span>
    </>
  );
  const look = cn("flex h-14 min-w-0 flex-col items-center justify-center rounded-lg px-0.5",
    full ? "bg-primary text-primary-foreground" : worked ? "bg-primary/25 text-foreground" : d.kind === "none" ? "bg-muted text-foreground" : "text-muted-foreground",
    d.holiday !== null && "border-2 border-violet-500", d.kind === "holiday" && "text-foreground", today && "ring-2 ring-foreground ring-offset-2 ring-offset-card");
  const label = `${format(at(d.date), "d MMMM")}: ${said}${d.holiday !== null ? `, ${d.holiday}` : ""}`;
  return worked
    ? <button type="button" className={look} aria-label={label} onClick={() => document.getElementById(`day-${d.date}`)?.scrollIntoView({ behavior: "smooth", block: "center" })}>{body}</button>
    : <div className={look} role="img" aria-label={label} title={label}>{body}</div>;
}

function DayRow({ d }: { d: ReportDay }) {
  return (
    <li id={`day-${d.date}`} className="py-3" data-test="report-day">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="text-sm font-semibold text-foreground">{format(at(d.date), "EEE, d MMM")}</h3>
        <p className={cn("text-xs", d.kind === "holiday" ? "text-foreground" : "text-muted-foreground")}>
          {d.kind === "worked" ? `${d.done} of ${d.total} completed${d.reported ? "" : ", report not sent"}` : d.kind === "holiday" ? `Holiday: ${d.holiday}` : KIND_WORDS[d.kind]}
        </p>
      </div>
      {d.items.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {d.items.map((i) => (
            <li key={i.id} className="flex items-start gap-2 text-sm">
              {i.status === "done" ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-success" aria-label={statusWords(i)} />
                : i.status === "not_done" ? <XCircle size={16} className="mt-0.5 shrink-0 text-destructive" aria-label={statusWords(i)} />
                  : <Circle size={16} className="mt-0.5 shrink-0 text-muted-foreground" aria-label={statusWords(i)} />}
              <span className="min-w-0 flex-1 break-words text-foreground">{i.text}{i.remark && <span className="block text-xs text-muted-foreground">{remarkWords(i)}</span>}</span>
            </li>
          ))}
        </ul>
      )}
      {d.removed.length > 0 && <p className="mt-2 text-xs text-muted-foreground">Taken off the plan: {d.removed.join(", ")}</p>}
    </li>
  );
}
