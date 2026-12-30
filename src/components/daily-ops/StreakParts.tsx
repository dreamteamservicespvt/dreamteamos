/** The daily streak on screen (2026-12-30, `orders-work.md` §9.29): the strip with the week, and what a sent report earned. */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { format } from "date-fns";
import { Award, ChevronRight, Clock, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import { watchStreak, type CloseResult } from "@/services/dailyStreak";
import { watchDailyOpsDay, type DailyOpsDay } from "@/services/dailyOps";
import { addDay, BIG_FROM, HUGE_FROM, mondayOf, nextFire, todayChance, type StreakRow } from "@/utils/dailyStreak";
import StreakFire from "./StreakFire";

const LETTERS = ["M", "T", "W", "T", "F", "S"];
const NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/** Monday to Saturday: kept, today, still to come, leave, or missed. */
export function WeekDots({ row, today }: { row: Pick<StreakRow, "days" | "off" | "held"> | null; today: string }) {
  const monday = mondayOf(today);
  return (
    <ul className="flex gap-1.5" aria-label="This week">
      {LETTERS.map((l, i) => {
        const d = addDay(monday, i);
        const kept = !!row && d in row.days;
        const off = !!row?.off.includes(d);
        const held = !!row?.held?.includes(d);
        const state = kept ? "counted" : held ? "being verified" : off ? "leave" : d === today ? "today" : d > today ? "to come" : "not counted";
        return (
          <li key={d} title={`${NAMES[i]}: ${state}`} aria-label={`${NAMES[i]}: ${state}`}
            className={cn("flex h-7 w-7 items-center justify-center rounded-full border text-[11px] font-semibold",
              kept ? "border-primary bg-primary text-primary-foreground"
                : held || d === today ? "border-primary text-primary"
                  : "border-border text-muted-foreground", (off || held) && !kept && "border-dashed")}>
            {l}
          </li>
        );
      })}
    </ul>
  );
}

const msOf = (t: { toDate?: () => Date } | null | undefined) => t?.toDate?.().getTime() ?? null;

/** Today's record and a clock that moves, for the time left. `undefined` while the day is being read. */
function useTodayChance(uid: string, today: string) {
  const [day, setDay] = useState<DailyOpsDay | null | undefined>(undefined);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { setDay(undefined); return watchDailyOpsDay(uid, today, setDay); }, [uid, today]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 20_000); return () => clearInterval(t); }, []);
  if (day === undefined) return null;
  // A time just sent is empty until the server fills it; the plan is there, so it counts as now.
  const planned = day ? msOf(day.plannedAt) ?? msOf(day.planSubmittedAt) ?? now : null;
  return todayChance({ date: today, items: day?.items || [], plannedMs: planned, reportedMs: msOf(day?.reportSubmittedAt) }, now);
}

/** One person's streak. With `to` the whole strip is a link (the attendance page). */
export function StreakStrip({ uid, to }: { uid: string; to?: string }) {
  const [row, setRow] = useState<StreakRow | null | undefined>(undefined);
  useEffect(() => watchStreak(uid, setRow), [uid]);
  const today = format(new Date(), "yyyy-MM-dd");
  const chance = useTodayChance(uid, today);
  if (row === undefined) return <div className="h-[180px] animate-pulse rounded-2xl bg-muted" />;
  const n = row?.current || 0;
  const safe = !!row && today in row.days;
  const held = !safe && !!row?.held?.includes(today);
  const body = (
    <>
      <StreakFire streak={n} size={136} className="-mb-1 -mt-3" />
      <span className="min-w-0 flex-1 basis-[150px]">
        <span className="block font-display font-bold leading-tight text-foreground" data-test="streak-count">
          {n ? <><span className="text-4xl tabular-nums">{n}</span> <span className="text-lg">{n === 1 ? "day" : "days"} in a row</span></> : <span className="text-xl">Start your streak today</span>}
        </span>
        {(safe || held || chance) && (
          <span className={cn("mt-1 flex items-start gap-1.5 text-sm font-semibold", !safe && !held && chance?.urgent ? "text-destructive" : "text-foreground")} data-test="streak-chance">
            {!safe && <Clock size={15} className="mt-0.5 shrink-0" aria-hidden />}{safe ? "Today is counted" : held ? "Your reason is being verified" : chance?.text}
          </span>
        )}
        <span className="mt-0.5 block text-xs text-muted-foreground">
          {[nextFire(n), row && row.best > n ? `Best: ${days(row.best)}` : null].filter(Boolean).join(". ")}
        </span>
      </span>
      <WeekDots row={row} today={today} />
      {to && <ChevronRight size={18} className="hidden shrink-0 text-muted-foreground sm:block" aria-hidden />}
    </>
  );
  const box = "flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-4";
  return to ? <Link to={to} className={cn(box, "transition-colors hover:border-primary/50")} data-test="streak-strip">{body}</Link> : <section className={box} data-test="streak-strip">{body}</section>;
}

const WHY: Record<Exclude<CloseResult["verdict"], "kept" | "verifying">, string> = {
  no_plan: "The plan was not written today, so today is not counted.",
  late_plan: "The plan was written after 1 PM, so today is not counted. Write it in the morning tomorrow.",
  not_all_done: "Some works are not completed, so today is not counted yet. Finish them today and update the report.",
  not_accepted: "Your reason was not accepted, so today is not counted. Finish the work today and update the report to count it.",
  no_report: "The report is not in yet, so today is not counted.",
};

/** Under a sent report: `null` while counting, "later" when the server could not be reached. */
export function StreakResult({ result }: { result: CloseResult | "later" | null }) {
  if (!result) return <p className="text-center text-xs text-muted-foreground" role="status">Counting your streak…</p>;
  if (result === "later") return <p className="rounded-xl bg-muted p-3 text-xs text-muted-foreground" role="status">The report is saved. Your streak will be counted tonight.</p>;
  if (result.verdict === "verifying") return (
    <div className="flex items-start gap-3 rounded-2xl border border-primary/40 bg-primary/10 p-4" role="status" data-test="streak-verifying">
      <ShieldCheck size={22} className="mt-0.5 shrink-0 text-primary" aria-hidden />
      <p className="text-sm text-foreground"><span className="block font-display font-semibold">Verifying by {result.verifier || "Tech Lead"}</span>Your reason is sent. If it is genuine, today is counted. Your streak is safe until then.</p>
    </div>
  );
  if (result.verdict !== "kept") return <p className="rounded-xl bg-muted p-3 text-xs text-foreground" role="status">{WHY[result.verdict]}</p>;
  return (
    <div className="flex flex-col items-center gap-1 rounded-2xl border border-primary/40 bg-primary/10 p-4 text-center" role="status" data-test="streak-result">
      <StreakFire streak={result.current} size={150} className="motion-safe:animate-in motion-safe:zoom-in-50 motion-safe:duration-500" />
      <p className="font-display text-2xl font-bold text-foreground">{days(result.current)} in a row</p>
      <p className="text-sm text-muted-foreground">{result.current === BIG_FROM ? "Your fire just grew" : result.current === HUGE_FROM ? "You reached the biggest fire" : nextFire(result.current)}</p>
      {result.certificate && (
        <Link to="/daily-ops?tab=board" className="flex min-h-[32px] items-center gap-2 text-sm font-semibold text-primary hover:underline"><Award size={16} aria-hidden /> Full week completed. Open your certificate</Link>
      )}
    </div>
  );
}
