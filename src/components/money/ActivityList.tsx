import { memo, startTransition, useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, Download, FileText, Mic, Paperclip, Pencil, Search, Trash2, WalletMinimal, X } from "lucide-react";
import { lineTile, lineTitle, lineWhat, type NameOf } from "@/components/money/lineWords";
import { CategoryTile, Rupees, Segmented, type SegmentOption } from "@/components/money/parts";
import { liftSpeed, paneOf, useMedia, type Trail } from "@/components/money/screen";
import { useCover } from "@/components/money/cover";
import { formatMoney } from "@/utils/formatters";
import { dayHeading, ledgerTotals, signOf, type LedgerLine } from "@/utils/moneyAccounts";

/**
 * Every movement, day by day. A row opens its details; Edit and Delete are one step nearer for the people who may use them:
 * under the pointer on a computer, behind a swipe on a phone. Sales and salaries say "Auto": they follow the sale and
 * Payroll, so there is nothing to edit here.
 */

const KINDS: readonly SegmentOption<KindFilter>[] = [
  { key: "all", label: "All" }, { key: "income", label: "In" }, { key: "expense", label: "Out" }, { key: "transfer", label: "Transfers" },
];
export type KindFilter = "all" | LedgerLine["kind"];

/**
 * "All time" can hold years of sales. The first screenfuls are drawn at once, and the next ones by themselves before the finger reaches the end; where a
 * browser cannot say that the end is near, a button asks. Few at a time: 120 rows at once held a slow phone for a third of a second (2026-12-25).
 */
const ASKS = typeof IntersectionObserver === "undefined";
const PAGE = ASKS ? 120 : 40;

/** About how high a row is. */
const ROW = 66;

/** The search looks inside the chosen type, so on a phone, where the field takes the type's place, it says which one. */
const WITHIN: Record<KindFilter, string> = { all: "Search", income: "Search money in", expense: "Search money out", transfer: "Search transfers" };

/** The type and the search: side by side where there is room; on a phone `SearchButton` swaps one for the other. */
export function ActivityTools({ kind, onKind, search, onSearch, searching, onSearching, wide }: {
  kind: KindFilter; onKind: (k: KindFilter) => void; search: string; onSearch: (s: string) => void; searching: boolean; onSearching: (on: boolean) => void; wide: boolean;
}) {
  const field = useRef<HTMLInputElement>(null);
  return (
    <div className={`mn-tools${wide ? " is-wide" : ""}`}>
      {(wide || !searching) && <Segmented label="Type" value={kind} onChange={onKind} options={KINDS} />}
      {(wide || searching) && (
        <div className="mn-search">
          <Search size={16} strokeWidth={2.4} aria-hidden="true" />
          <input ref={field} type="search" enterKeyHint="search" value={search} onChange={(e) => onSearch(e.target.value)} placeholder={wide ? WITHIN.all : WITHIN[kind]} aria-label="Search" autoFocus={!wide} />
          {search && <button type="button" onClick={() => { onSearch(""); field.current?.focus(); }} aria-label="Clear search"><X size={16} strokeWidth={2.6} /></button>}
        </div>
      )}
      {!wide && searching && <button type="button" className="mn-link" style={{ margin: 0 }} onClick={() => { onSearch(""); onSearching(false); }}>Cancel</button>}
    </div>
  );
}

export const SearchButton = ({ onClick }: { onClick: () => void }) => (
  <button type="button" className="mn-round" onClick={onClick} aria-label="Search"><Search size={18} strokeWidth={2.3} /></button>
);

export const ReportButton = ({ onClick, disabled }: { onClick: () => void; disabled: boolean }) => (
  <button type="button" className="mn-round" onClick={onClick} disabled={disabled} aria-label="Report on one page (PDF)" title="Report on one page (PDF)" data-test="report"><FileText size={18} strokeWidth={2.2} /></button>
);

export const DownloadButton = ({ onClick, disabled }: { onClick: () => void; disabled: boolean }) => (
  <button type="button" className="mn-round" onClick={onClick} disabled={disabled} aria-label="Download this list (CSV)" title="Download this list (CSV)"><Download size={18} strokeWidth={2.2} /></button>
);

export default function ActivityList({ lines, loading, today, accountId, freshKey, nameOfAccount, nameOfUser, canEdit, onOpen, onEdit, onDelete, empty }: {
  lines: LedgerLine[];
  loading: boolean;
  today: string;
  /** The account being looked at: its name is not repeated on every row, and a transfer reads as in or out of it. */
  accountId?: string;
  /** The line just saved: it lights up for a moment, so the eye finds where it went. */
  freshKey: string | null;
  nameOfAccount: (id: string | null | undefined) => string;
  nameOfUser: (uid: string | undefined) => string;
  canEdit: boolean;
  onOpen: (line: LedgerLine) => void;
  onEdit: (line: LedgerLine) => void;
  onDelete: (line: LedgerLine) => void;
  empty: { title: string; text: string };
}) {
  const cover = useCover();
  const [limit, setLimit] = useState(PAGE);
  // Another account is another list: it begins with its own first screenfuls.
  const [of, setOf] = useState(accountId);
  if (of !== accountId) { setOf(accountId); setLimit(PAGE); }
  const touch = useMedia("(pointer: coarse)");
  /** The two buttons under the pointer have no place on a phone (the same words as in `money.css`): not drawn there, a row is a quarter lighter. */
  const bare = useMedia("(hover: none), (max-width: 639px)");
  const list = useRef<HTMLDivElement>(null);
  useSwipe(list, touch && canEdit, loading || lines.length === 0);

  const days = useMemo(() => {
    const map = new Map<string, LedgerLine[]>();
    for (const l of lines) { const day = map.get(l.date); if (day) day.push(l); else map.set(l.date, [l]); }
    return [...map.entries()].map(([date, all]) => ({ date, all, net: ledgerTotals(all).net }));
  }, [lines]);

  // Whole days only: a day cut in half would show a total its rows do not add up to.
  const shown = useMemo(() => {
    let rows = 0;
    return days.filter((d) => { const fits = rows < limit; rows += d.all.length; return fits; });
  }, [days, limit]);
  const hidden = days.length - shown.length;
  const more = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const end = more.current;
    if (ASKS || !end) return;
    const pane = paneOf(end);
    // Watched anew after every step: an end that is still near (short days) must be told again.
    const watch = new IntersectionObserver((seen) => { if (seen.some((s) => s.isIntersecting)) startTransition(() => setLimit((n) => n + PAGE)); },
      { root: pane === document.scrollingElement ? null : pane, rootMargin: "0px 0px 1200px" });
    watch.observe(end);
    return () => watch.disconnect();
  }, [hidden]);

  if (loading) {
    return (
      <div className="mn-list" style={{ marginTop: 20 }} aria-label="Loading">
        {[62, 44, 54, 38].map((w) => (
          <div className="mn-row-main" key={w}><div className="mn-skel" style={{ width: 40, height: 40, borderRadius: 11 }} /><div className="mn-row-text"><div className="mn-skel" style={{ width: `${w}%`, height: 14 }} /><div className="mn-skel" style={{ width: `${w * 0.6}%`, height: 11, marginTop: 8 }} /></div></div>
        ))}
      </div>
    );
  }
  if (days.length === 0) {
    return <div className="mn-panel mn-empty"><WalletMinimal size={34} strokeWidth={1.6} aria-hidden="true" /><b>{empty.title}</b><p>{empty.text}</p></div>;
  }
  return (
    <div className="mn-days" data-test="money-list" ref={list}>
      {shown.map(({ date, all, net }) => (
        // Its height before it is drawn, by its rows: the scroll bar does not jump on the way down.
        <section className="mn-day" key={date} style={{ containIntrinsicSize: `auto ${29 + all.length * ROW}px` }}>
          <div className="mn-day-head">
            <h3>{dayHeading(date, today)}</h3>
            {/* Only transfers that day: the company is neither up nor down, so there is no total to give. */}
            {all.some((l) => l.kind !== "transfer") && <span className="mn-num">{cover(`${net > 0 ? "+" : ""}${formatMoney(net)}`)}</span>}
          </div>
          <ul className="mn-list">
            {all.map((l) => (
              <Row key={l.key} line={l} accountId={accountId} fresh={l.key === freshKey} nameOfAccount={nameOfAccount} nameOfUser={nameOfUser} canAct={canEdit && !l.auto} touch={touch} bare={bare} onOpen={onOpen} onEdit={onEdit} onDelete={onDelete} />
            ))}
          </ul>
        </section>
      ))}
      {hidden > 0 && <button type="button" ref={more} className="mn-btn mn-more" style={{ marginTop: 0 }} onClick={() => setLimit((n) => n + PAGE * 2)}>Show {hidden === 1 ? "1 more day" : `${hidden} more days`}</button>}
    </div>
  );
}

/** Memoised: a letter typed in the search, or a sheet opening, must not draw hundreds of unchanged rows again. */
const Row = memo(function Row({ line: l, accountId, fresh, nameOfAccount, nameOfUser, canAct, touch, bare, onOpen, onEdit, onDelete }: {
  line: LedgerLine; accountId?: string; fresh: boolean; nameOfAccount: NameOf; nameOfUser: (uid: string | undefined) => string;
  canAct: boolean; touch: boolean; bare: boolean; onOpen: (l: LedgerLine) => void; onEdit: (l: LedgerLine) => void; onDelete: (l: LedgerLine) => void;
}) {
  const transfer = l.kind === "transfer";
  const sign = signOf(l, accountId);
  const who = l.addedBy ? nameOfUser(l.addedBy) : "";
  // The account first: the tile already hints at the category, and on a phone the end of the line may be cut.
  const facts = [
    transfer || accountId ? "" : nameOfAccount(l.accountId),
    lineWhat(l, nameOfAccount),
    l.party ? `${l.kind === "income" ? "from" : "to"} ${l.party}` : "",
  ].filter(Boolean).join(" · ");
  return (
    <li className="mn-row-wrap" data-fresh={fresh || undefined}>
      {canAct && touch && (
        // The same two actions are inside the details, so this shortcut is left out for screen readers and the keyboard.
        <div className="mn-row-acts" aria-hidden="true">
          <button type="button" tabIndex={-1} onClick={() => onEdit(l)}><Pencil size={18} /></button>
          <button type="button" tabIndex={-1} onClick={() => onDelete(l)}><Trash2 size={18} /></button>
        </div>
      )}
      <div className="mn-row" data-swipe={canAct || undefined}>
        <button type="button" className="mn-row-main" onClick={() => onOpen(l)}>
          <CategoryTile category={lineTile(l)} />
          <span className="mn-row-text">
            <span className="mn-row-title"><span>{lineTitle(l, nameOfAccount)}</span>{(l.entry ?? l.transfer)?.receiptUrl && <Paperclip size={14} strokeWidth={2.2} aria-label="Has a picture" />}{(l.entry ?? l.transfer)?.voice && <Mic size={14} strokeWidth={2.2} aria-label="Has a recording" />}</span>
            {/* One line on a phone: the name of who added it is in the details, and "Auto" is never cut. */}
            <span className="mn-row-sub"><span>{facts}</span>{who && <span className="mn-row-by">{facts && " · "}by {who}</span>}{l.auto && <span className="mn-auto">Auto</span>}</span>
          </span>
        </button>
        {canAct && !bare && (
          <span className="mn-row-hold">
            <span className="mn-row-quick">
              <button type="button" className="mn-round is-small" onClick={() => onEdit(l)} aria-label="Edit" title="Edit"><Pencil size={14} strokeWidth={2.2} /></button>
              <button type="button" className="mn-round is-small" onClick={() => onDelete(l)} aria-label="Delete" title="Delete"><Trash2 size={14} strokeWidth={2.2} /></button>
            </span>
          </span>
        )}
        <span className="mn-amt mn-num" data-sign={sign}>{sign < 0 ? "\u2212" : sign > 0 ? "+" : ""}<Rupees value={l.amount} /></span>
        <ChevronRight className="mn-chev" size={16} strokeWidth={2.4} aria-hidden="true" />
      </div>
    </li>
  );
});

const REACH = 126; // how far a row opens: the two buttons and their margins

/**
 * Swipe a row left for Edit and Delete. One set of listeners for the whole list, moving the row directly: a list of hundreds
 * keeps up with the finger because nothing is re-rendered. The row follows 1:1, resists past its end, can be caught while it
 * is still moving, and where it settles depends on the flick, not only on how far it got.
 */
function useSwipe(ref: React.RefObject<HTMLElement>, enabled: boolean, emptyNow: boolean) {
  useEffect(() => {
    const list = ref.current;
    if (!list || !enabled) return;
    let row: HTMLElement | null = null, open: HTMLElement | null = null;
    let id = -1, startX = 0, startY = 0, base = 0, offset = 0, trail: Trail = [];
    let sideways = false, swallow = false;

    const soft = (over: number) => (over * REACH * 0.55) / (REACH + 0.55 * over);
    const place = (el: HTMLElement, x: number, glide: boolean) => {
      el.style.transition = glide ? "transform .4s cubic-bezier(.32,.72,0,1)" : "none";
      el.style.transform = x ? `translate3d(${x}px,0,0)` : "";
      el.parentElement?.style.setProperty("--p", String(Math.min(1, Math.max(0, -x / REACH))));
    };
    const liveX = (el: HTMLElement) => { const t = getComputedStyle(el).transform; return t && t !== "none" ? new DOMMatrixReadOnly(t).m41 : 0; };
    const shut = () => { if (open) place(open, 0, true); open = null; };

    const down = (e: PointerEvent) => {
      swallow = false;
      if (e.pointerType === "mouse") return;
      const target = e.target as Element;
      if (target.closest(".mn-row-acts")) return;
      const hit = target.closest<HTMLElement>("[data-swipe]");
      if (open && hit !== open) { shut(); swallow = true; }
      if (!hit) return;
      row = hit; id = e.pointerId; base = liveX(hit); offset = 0; sideways = false;
      startX = e.clientX; startY = e.clientY; trail = [{ at: e.timeStamp, pos: e.clientX }];
    };
    const move = (e: PointerEvent) => {
      if (!row || e.pointerId !== id) return;
      trail.push({ at: e.timeStamp, pos: e.clientX });
      if (!sideways) {
        const dx = Math.abs(e.clientX - startX), dy = Math.abs(e.clientY - startY);
        if (Math.max(dx, dy) < 9) return;
        if (dy >= dx) { row = null; return; }
        sideways = swallow = true;
        startX = e.clientX; // from here on, so the row does not jump by the distance it took to be sure
        row.setPointerCapture?.(id);
      }
      offset = e.clientX - startX;
      const x = base + offset;
      place(row, x > 0 ? soft(x) : x < -REACH ? -REACH - soft(-x - REACH) : x, false);
    };
    const up = (e: PointerEvent) => {
      if (!row || e.pointerId !== id) return;
      if (sideways) {
        const resting = base + offset + liftSpeed(trail, e.timeStamp) * 99;
        const stay = resting < -REACH / 2;
        place(row, stay ? -REACH : 0, true);
        open = stay ? row : open === row ? null : open;
      } else if (row === open) {
        shut(); swallow = true; // a tap on an open row only closes it
      }
      row = null;
    };
    // The click that follows a swipe, or the tap that closed a row, must not open the details.
    const click = (e: MouseEvent) => {
      if ((e.target as Element).closest(".mn-row-acts")) { shut(); return; }
      if (swallow) { e.preventDefault(); e.stopPropagation(); swallow = false; }
    };

    list.addEventListener("pointerdown", down);
    list.addEventListener("pointermove", move);
    list.addEventListener("pointerup", up);
    list.addEventListener("pointercancel", up);
    list.addEventListener("click", click, true);
    return () => {
      list.removeEventListener("pointerdown", down);
      list.removeEventListener("pointermove", move);
      list.removeEventListener("pointerup", up);
      list.removeEventListener("pointercancel", up);
      list.removeEventListener("click", click, true);
    };
  }, [ref, enabled, emptyNow]);
}
