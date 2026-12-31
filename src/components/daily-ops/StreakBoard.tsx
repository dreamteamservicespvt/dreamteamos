import { useEffect, useMemo, useState } from "react";
import { format } from "date-fns";
import { Award, Eye, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import MemberAvatar from "@/components/MemberAvatar";
import { openBoard, watchBoard, watchMyCertificates, watchRecentCertificates, type SavedCertificate } from "@/services/dailyStreak";
import { weekWords } from "@/utils/certificateArt";
import { addDay, mondayOf, RANK_NOTE, RANK_NOTE_MONTH, rankBoard, type Certificate, type StreakRow } from "@/utils/dailyStreak";
import CertificateDialog from "./CertificateDialog";
import StreakFire from "./StreakFire";
import { WeekDots } from "./StreakParts";

/**
 * The streak board (2026-12-30): every member of the tech team, longest running streak first, for the whole team to see;
 * and the certificates. `uid` = the person this login keeps a day for (null for the tech admin).
 */
export default function StreakBoard({ teamAdminUid, uid, name, avatar }: { teamAdminUid: string; uid: string | null; name: string; avatar?: string | null }) {
  const [rows, setRows] = useState<StreakRow[] | null | undefined>(undefined);
  const [mine, setMine] = useState<SavedCertificate[]>([]);
  const [team, setTeam] = useState<SavedCertificate[]>([]);
  const [open, setOpen] = useState<SavedCertificate | null>(null);
  const [preview, setPreview] = useState<Certificate | null>(null);
  const today = format(new Date(), "yyyy-MM-dd");
  useEffect(() => watchBoard(teamAdminUid, setRows), [teamAdminUid]);
  useEffect(() => watchRecentCertificates(teamAdminUid, today, setTeam), [teamAdminUid, today]);
  useEffect(() => (uid ? watchMyCertificates(uid, teamAdminUid, setMine) : undefined), [uid, teamAdminUid]);
  // The nightly run fills the board; this does it when that run was missed. The board shows what is there meanwhile.
  useEffect(() => { openBoard().catch(() => undefined); }, []);

  const [view, setView] = useState<"streak" | "month">("streak");
  const month = today.slice(0, 7);
  const monthly = view === "month";
  // Every place its own number (owner, 2026-12-31). The month's board starts at 0 on the 1st: its figure is the counted working days since then.
  const board = useMemo(() => rankBoard(rows || [], month, view).map((r) => ({ ...r, figure: monthly ? r.month.days : r.current })), [rows, month, view, monthly]);
  const monthEnd = addDay(`${addDay(`${month}-01`, 31).slice(0, 7)}-01`, -1);
  const others = team.filter((c) => c.uid !== uid);

  const showPreview = () => {
    if (monthly) return setPreview({ kind: "month", uid: uid || "", name, teamAdminUid, from: `${month}-01`, to: monthEnd, days: 26, tasks: 78, streak: 26, number: "PREVIEW", createdMs: Date.now() });
    const from = mondayOf(today);
    setPreview({ uid: uid || "", name, teamAdminUid, from, to: addDay(from, 5), days: 6, tasks: 18, streak: 6, number: "PREVIEW", createdMs: Date.now() });
  };

  return (
    <div className="space-y-4" data-test="streak-board">
      <section className="rounded-2xl border border-border bg-card p-4">
        <h2 className="font-display font-semibold text-foreground">Streak board</h2>
        <p className="text-xs text-muted-foreground">Plan by 1 PM, complete every work, send the report: that is one day. A work left counts too when the Tech Lead finds your reason genuine. Sundays, holidays and leave you applied for do not break it, unless the leave is rejected.</p>
        <div className="mt-3 flex gap-1 rounded-lg border border-border p-0.5">
          {([["streak", "Streak"], ["month", "This month"]] as const).map(([v, label]) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} data-test={`board-${v}`}
              className={cn("h-9 flex-1 rounded-md text-sm font-medium", view === v ? "bg-primary/15 text-primary" : "text-muted-foreground hover:text-foreground")}>{label}</button>
          ))}
        </div>
        {monthly && <p className="mt-2 text-xs text-muted-foreground">Days counted, {weekWords(`${month}-01`, monthEnd)}. First place receives the monthly certificate; equal days share it.</p>}
        <p className="mt-2 rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground" data-test="rank-note"><span className="font-semibold text-foreground">How places are decided: </span>{monthly ? RANK_NOTE_MONTH : RANK_NOTE}</p>
        {rows === undefined && <div className="flex justify-center p-8"><Loader2 className="animate-spin text-muted-foreground" /></div>}
        {rows === null && <p className="mt-4 text-sm text-muted-foreground">The board could not be read. Check the connection and open it again.</p>}
        {rows && !board.length && <p className="mt-4 text-sm text-muted-foreground">Names appear here after the first count, tonight.</p>}
        <ol className="mt-3 divide-y divide-border">
          {board.map((r) => (
            <li key={r.uid} data-test="streak-row" className={cn("flex items-center gap-3 py-3", r.uid === uid && "-mx-2 rounded-xl bg-primary/10 px-2")}>
              <span className={cn("w-6 shrink-0 text-center font-display text-lg font-bold tabular-nums", r.place <= 3 && r.figure ? "text-primary" : "text-muted-foreground")}>{r.place}</span>
              <MemberAvatar name={r.name} avatar={r.avatar} size={38} />
              <div className="min-w-0 flex-1">
                <p className="flex gap-1 text-sm font-semibold text-foreground"><span className="truncate">{r.name}</span>{r.uid === uid && <span className="shrink-0 font-normal text-muted-foreground">(you)</span>}</p>
                <p className="text-xs text-muted-foreground">{monthly ? `${r.figure} ${r.figure === 1 ? "day" : "days"}, ${r.month.tasks} ${r.month.tasks === 1 ? "work" : "works"} this month` : `Best ${r.best}, total ${r.total}, ${r.month.days} this month`}{r.certificates > 0 && `, ${r.certificates} ${r.certificates === 1 ? "certificate" : "certificates"}`}</p>
              </div>
              <div className="hidden sm:block"><WeekDots row={r} today={today} /></div>
              <span className={cn("flex shrink-0 items-center gap-1 font-display text-lg font-bold tabular-nums", r.figure ? "text-foreground" : "text-muted-foreground")}
                aria-label={`${r.figure} days ${monthly ? "this month" : "in a row"}`}>
                <StreakFire streak={r.figure} size={r.place === 1 && r.figure ? 48 : 34} still={!(r.place === 1 && r.figure)} /> <span className="min-w-[1.25rem] text-right">{r.figure}</span>
              </span>
            </li>
          ))}
        </ol>
      </section>

      <button type="button" onClick={showPreview} data-test="preview-certificate"
        className="flex min-h-[56px] w-full items-center gap-3 rounded-2xl border border-border bg-card p-4 text-left hover:border-primary/50">
        <Eye size={20} className="shrink-0 text-primary" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block font-display font-semibold text-foreground">See your certificate</span>
          <span className="block text-xs text-muted-foreground">A preview with your name and profile photo. {monthly ? "First place of the month receives it." : "Complete a full week to receive it."}</span>
        </span>
      </button>

      {uid && (
        <CertificateList title="My certificates" list={mine} onOpen={setOpen} empty="Complete all 6 working days, Monday to Saturday, to receive your certificate. Only a company holiday makes it fewer." />
      )}
      {others.length > 0 && <CertificateList title="Team certificates, this week and last" list={others} onOpen={setOpen} names />}
      {preview && <CertificateDialog cert={preview} photo={avatar} preview onClose={() => setPreview(null)} />}
      {open && <CertificateDialog cert={open} photo={open.uid === uid ? avatar : rows?.find((r) => r.uid === open.uid)?.avatar} onClose={() => setOpen(null)} />}
    </div>
  );
}

function CertificateList({ title, list, onOpen, empty, names }: { title: string; list: SavedCertificate[]; onOpen: (c: SavedCertificate) => void; empty?: string; names?: boolean }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <h2 className="font-display font-semibold text-foreground">{title}</h2>
      {!list.length && <p className="mt-1 text-sm text-muted-foreground">{empty}</p>}
      <ul className="mt-2 space-y-1">
        {list.map((c) => (
          <li key={c.id}>
            <button type="button" onClick={() => onOpen(c)} data-test="open-certificate" className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-2 text-left hover:bg-muted">
              <Award size={20} className="shrink-0 text-primary" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-foreground">{names ? c.name : weekWords(c.from, c.to)}</span>
                <span className="block text-xs text-muted-foreground">{names ? `${c.kind === "month" ? "First place, " : ""}${weekWords(c.from, c.to)}` : `${c.days} working days, ${c.planned ? `${c.tasks} of ${c.planned}` : c.tasks} tasks completed`}</span>
              </span>
              <span className="text-xs font-semibold text-primary">Open</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
