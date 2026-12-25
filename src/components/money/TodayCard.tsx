import "@/components/money/days.css";
import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { CalendarDays, ChevronRight, X } from "lucide-react";
import { CategoryTile, Rupees, Waiting } from "@/components/money/parts";
import { lineTile, lineTitle, lineWhat, type NameOf } from "@/components/money/lineWords";
import { useCover } from "@/components/money/cover";
import { formatMoney } from "@/utils/formatters";
import { signOf, type LedgerLine } from "@/utils/moneyAccounts";
import { daySums, type FromOther } from "@/utils/moneyDays";
import { writtenStreak, type WrittenDay } from "@/utils/moneyStreak";

/**
 * Today, near the top of the page (2026-12-25): what went out, the last entries, what another admin has added since this phone last looked, and the last
 * seven days. On a phone the list itself lies four screens down, and what somebody opens the app for is mostly this.
 *
 * The week is also the row of days in which something was written down (`moneyStreak`). It never scolds: a gap is grey and not spoken of.
 */

const FIRST = 3;
const SAID: Record<WrittenDay["state"], string> = { written: "written down", open: "still open", rest: "a Sunday off", none: "nothing written down" };
const initialsOf = (name: string) => name.split(/\s+/).slice(0, 2).map((w) => [...w][0]).join("").toUpperCase();
const times = (n: number) => (n === 1 ? "1 entry" : `${n} entries`);

export default function TodayCard({ lines, today, loading, short, news, freshKey, nameOfAccount, nameOfUser, onOpen, onAll, onNews, onSeen, onCalendar, foot }: {
  /** The whole book, whatever the page is filtered to. */
  lines: LedgerLine[];
  today: string;
  loading: boolean;
  /** Beside the open list the entries are not said twice: only the sum and the week. */
  short: boolean;
  news: FromOther[];
  freshKey: string | null;
  nameOfAccount: NameOf;
  nameOfUser: (uid: string | undefined) => string;
  onOpen: (l: LedgerLine) => void;
  onAll: () => void;
  onNews: (n: FromOther) => void;
  onSeen: () => void;
  onCalendar: (day: string) => void;
  /** What is paid every few days, one tap each (`AddAgain`): it becomes a line of this card. */
  foot?: ReactNode;
}) {
  const cover = useCover();
  const now = useMemo(() => lines.filter((l) => l.date === today), [lines, today]);
  const sum = useMemo(() => daySums(now).get(today) ?? { out: 0, in: 0, count: 0 }, [now, today]);
  const { days, week } = useMemo(() => writtenStreak(lines, today), [lines, today]);
  const open = week[6].state === "open";
  /** The line that was just added comes out from behind the phone's buttons and the message over them. Only when it is near: nobody is taken away from where they read. */
  const rows = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const line = freshKey ? rows.current?.querySelector<HTMLElement>("[data-fresh]") : null, at = line?.getBoundingClientRect();
    if (!line || !at || at.bottom < 0 || at.top > window.innerHeight + 200) return;
    line.scrollIntoView?.({ block: "nearest", behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [freshKey]);
  return (
    <section className="mn-panel dy-today" aria-label="Today" aria-busy={loading || undefined} data-test="today">
      <div className="dy-head">
        <div>
          <h2 className="mn-h2">Today</h2>
          <p>{loading ? <Waiting /> : days > 1 ? <><b className="mn-num" key={days}>{days}</b> days in a row</> : sum.count > 0 ? times(sum.count) : "Nothing yet"}</p>
        </div>
        {!loading && sum.count > 0 && (sum.out > 0 || sum.in > 0) && (
          <p className="dy-sum mn-num" key={`${sum.out}/${sum.in}`} data-test="today-sum">
            {sum.out > 0 && <b>{"\u2212"}<Rupees value={sum.out} /></b>}
            {sum.in > 0 && <b className="mn-in">+<Rupees value={sum.in} /></b>}
          </p>
        )}
        <button type="button" className="mn-round" onClick={() => onCalendar(today)} disabled={loading} aria-label="Calendar" title="Calendar" data-test="calendar"><CalendarDays size={18} strokeWidth={2.2} /></button>
      </div>

      <div className="dy-week" role="group" aria-label="The last seven days">
        {week.map((d) => {
          const day = new Date(`${d.date}T12:00:00`), name = day.toLocaleDateString("en-GB", { weekday: "long" });
          return (
            <button type="button" key={d.date} data-day={loading ? "none" : d.state} data-today={d.date === today || undefined} disabled={loading} onClick={() => onCalendar(d.date)} aria-label={`${name}: ${SAID[d.state]}`}>
              <small aria-hidden="true">{name[0]}</small><i className="mn-num" aria-hidden="true">{day.getDate()}</i>
            </button>
          );
        })}
      </div>

      {!loading && news.map((n) => {
        const who = nameOfUser(n.uid) || "Another admin";
        return (
          <div className="dy-news" key={n.uid} data-test="today-news">
            <button type="button" onClick={() => onNews(n)}>
              <span className="mn-initial" aria-hidden="true">{initialsOf(who)}</span>
              <span className="dy-text"><b>{who} added {times(n.keys.length)}</b><small className="mn-num">{[n.out > 0 && cover(`Out ${formatMoney(n.out)}`), n.in > 0 && cover(`In ${formatMoney(n.in)}`)].filter(Boolean).join(" · ") || "Moved between accounts"}</small></span>
              <ChevronRight size={16} strokeWidth={2.4} aria-hidden="true" />
            </button>
          </div>
        );
      })}
      {!loading && news.length > 0 && <button type="button" className="dy-seen" onClick={onSeen} data-test="today-seen"><X size={13} strokeWidth={2.8} aria-hidden="true" />Seen</button>}

      {!short && !loading && now.length > 0 && (
        <ul className="dy-rows" ref={rows}>
          {now.slice(0, FIRST).map((l) => {
            const sign = signOf(l), who = l.addedBy ? nameOfUser(l.addedBy) : "";
            return (
              <li key={l.key} data-fresh={l.key === freshKey || undefined}>
                <button type="button" onClick={() => onOpen(l)} data-test="today-line">
                  <CategoryTile category={lineTile(l)} size="small" />
                  <span className="dy-text"><b>{lineTitle(l, nameOfAccount)}</b><small>{[l.kind === "transfer" ? "" : nameOfAccount(l.accountId), lineWhat(l, nameOfAccount), who && `by ${who}`].filter(Boolean).join(" · ")}</small></span>
                  <span className={`dy-amt mn-num${sign > 0 ? " mn-in" : ""}`}>{sign < 0 ? "\u2212" : sign > 0 ? "+" : ""}<Rupees value={l.amount} /></span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {!short && !loading && now.length > FIRST && <button type="button" className="dy-all" onClick={onAll} data-test="today-all">All {now.length} of today<ChevronRight size={15} strokeWidth={2.6} aria-hidden="true" /></button>}
      {!short && !loading && now.length === 0 && <p className="dy-none">{open && days > 1 ? "Today is still open. Write down the first one." : "What you add today shows here."}</p>}
      {foot}
    </section>
  );
}
