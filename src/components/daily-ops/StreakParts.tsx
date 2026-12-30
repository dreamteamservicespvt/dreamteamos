/** The daily streak on screen (2026-12-30, `orders-work.md` §9.29): the strip with the week, and what a sent report earned. */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { format } from "date-fns";
import { Award, ChevronRight, Flame } from "lucide-react";
import { cn } from "@/lib/utils";
import { watchStreak, type CloseResult } from "@/services/dailyStreak";
import { addDay, mondayOf, type StreakRow } from "@/utils/dailyStreak";

const LETTERS = ["M", "T", "W", "T", "F", "S"];
const NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/** Monday to Saturday: kept, today, still to come, leave, or missed. */
export function WeekDots({ row, today }: { row: Pick<StreakRow, "days" | "off"> | null; today: string }) {
  const monday = mondayOf(today);
  return (
    <ul className="flex gap-1.5" aria-label="This week">
      {LETTERS.map((l, i) => {
        const d = addDay(monday, i);
        const kept = !!row && d in row.days;
        const off = !!row?.off.includes(d);
        const state = kept ? "kept" : off ? "leave" : d === today ? "today" : d > today ? "to come" : "not kept";
        return (
          <li key={d} title={`${NAMES[i]}: ${state}`} aria-label={`${NAMES[i]}: ${state}`}
            className={cn("flex h-7 w-7 items-center justify-center rounded-full border text-[11px] font-semibold",
              kept ? "border-primary bg-primary text-primary-foreground"
                : d === today ? "border-primary text-primary"
                  : "border-border text-muted-foreground", off && !kept && "border-dashed")}>
            {l}
          </li>
        );
      })}
    </ul>
  );
}

/** One person's streak. With `to` the whole strip is a link (the attendance page). */
export function StreakStrip({ uid, to }: { uid: string; to?: string }) {
  const [row, setRow] = useState<StreakRow | null | undefined>(undefined);
  useEffect(() => watchStreak(uid, setRow), [uid]);
  const today = format(new Date(), "yyyy-MM-dd");
  if (row === undefined) return <div className="h-[84px] animate-pulse rounded-2xl bg-muted" />;
  const n = row?.current || 0;
  const safe = !!row && today in row.days;
  const body = (
    <>
      <span className={cn("flex h-12 w-12 shrink-0 items-center justify-center rounded-full", n ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground")}>
        <Flame size={26} fill={safe ? "currentColor" : "none"} aria-hidden />
      </span>
      <span className="min-w-0 flex-1 basis-[200px]">
        <span className="block font-display text-lg font-bold leading-tight text-foreground" data-test="streak-count">{n ? `${days(n)} in a row` : "Start your streak today"}</span>
        <span className="block text-xs text-muted-foreground">
          {safe ? "Today is counted." : "Complete every work and send the report to count today."}{row && row.best > n ? ` Best: ${days(row.best)}.` : ""}
        </span>
      </span>
      <WeekDots row={row} today={today} />
      {to && <ChevronRight size={18} className="hidden shrink-0 text-muted-foreground sm:block" aria-hidden />}
    </>
  );
  const box = "flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-4";
  return to ? <Link to={to} className={cn(box, "transition-colors hover:border-primary/50")} data-test="streak-strip">{body}</Link> : <section className={box} data-test="streak-strip">{body}</section>;
}

const WHY: Record<Exclude<CloseResult["verdict"], "kept">, string> = {
  no_plan: "The plan was not written today, so today is not counted.",
  late_plan: "The plan was written after 1 PM, so today is not counted. Write it in the morning tomorrow.",
  not_all_done: "Some works are not completed, so today is not counted yet. Finish them today and update the report.",
  no_report: "The report is not in yet, so today is not counted.",
};

/** Under a sent report: `null` while counting, "later" when the server could not be reached. */
export function StreakResult({ result }: { result: CloseResult | "later" | null }) {
  if (!result) return <p className="text-center text-xs text-muted-foreground" role="status">Counting your streak…</p>;
  if (result === "later") return <p className="rounded-xl bg-muted p-3 text-xs text-muted-foreground" role="status">The report is saved. Your streak will be counted tonight.</p>;
  if (result.verdict !== "kept") return <p className="rounded-xl bg-muted p-3 text-xs text-foreground" role="status">{WHY[result.verdict]}</p>;
  return (
    <div className="space-y-2 rounded-xl border border-primary/40 bg-primary/10 p-3" role="status" data-test="streak-result">
      <p className="flex items-center gap-2 font-display font-bold text-foreground"><Flame size={20} fill="currentColor" className="text-primary" aria-hidden /> {days(result.current)} in a row</p>
      {result.certificate && (
        <Link to="/daily-ops?tab=board" className="flex min-h-[32px] items-center gap-2 text-sm font-semibold text-primary hover:underline"><Award size={16} aria-hidden /> Full week kept. Open your certificate</Link>
      )}
    </div>
  );
}
