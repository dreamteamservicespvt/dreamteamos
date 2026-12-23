import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { format, subDays } from 'date-fns';
import { Activity, ClipboardList, Clock, CheckCircle2, ShieldCheck, Inbox, X, UserPlus } from 'lucide-react';
import PeriodFilterBar from '@/components/dashboard/PeriodFilterBar';
import { defaultPeriodFilter, periodLabel, withinPeriod, type PeriodFilter } from '@/utils/periodFilter';
import { workCountsOn, assignedAtMs } from '@/utils/workDates';
import { buildAdPipeline, standaloneCount } from '@/utils/adPipeline';
import { categoryLabel } from '@/utils/serviceCatalog';
import { formatCurrency } from '@/utils/formatters';
import type { AppUser, Order, WorkAssignment } from '@/types';

/**
 * "What came in, and where is it?" for any day, month or span.
 *
 * The Work Assign page answers "who is free"; this answers the other daily question — how many
 * ads landed in a period and how far each has got. Work is bucketed on the day it was ASSIGNED
 * (see utils/workDates.workCountsOn), matching every other report; orders still waiting are
 * counted on the day the sale came in, because that is the day they arrived to be done.
 *
 * Every tile opens the list behind it, so a number is never a dead end — you can always see
 * exactly which ads and which members it is made of.
 */

type StatusKey = 'unassigned' | 'assigned' | 'in_progress' | 'completed' | 'verified';
/**
 * `all` is the Total tile — every ad in the period, so a total can always be checked. `older` is the
 * work still open from outside the chosen date (the line under the tiles' explanation).
 */
type BucketKey = StatusKey | 'all' | 'older';

/**
 * Each tile answers one of two different questions, and which one is not a detail — it is the
 * whole meaning of the number.
 *
 *   'period' — the ads handed out in the selected span, by how far they got.
 *   'all'    — orders nobody is on yet, whatever date is showing: they were never handed out on any day.
 *
 * Assigned and In progress follow the date since 2026-12-23 (owner): choosing Today showed every open ad
 * of every earlier day, so "what did we give today?" had no answer. Outstanding work must still never
 * hide behind a date, so the open ads from other days are one tap away in the line above the tiles.
 */
type TileScope = 'period' | 'all';

const BUCKETS: { key: StatusKey; label: string; hint: string; icon: any; tone: string; scope: TileScope }[] = [
  { key: 'unassigned', label: 'Not assigned', scope: 'all', hint: 'Waiting in Orders — nobody is on them yet. Everything outstanding, whatever date is showing.', icon: Inbox, tone: 'text-amber-500 border-amber-500/30 bg-amber-500/10' },
  { key: 'assigned', label: 'Assigned', scope: 'period', hint: 'Handed out in this period, not started yet', icon: ClipboardList, tone: 'text-blue-500 border-blue-500/30 bg-blue-500/10' },
  { key: 'in_progress', label: 'In progress', scope: 'period', hint: 'Handed out in this period, being worked on', icon: Clock, tone: 'text-yellow-500 border-yellow-500/30 bg-yellow-500/10' },
  { key: 'completed', label: 'Completed', scope: 'period', hint: 'Delivered in this period, awaiting your approval', icon: CheckCircle2, tone: 'text-green-500 border-green-500/30 bg-green-500/10' },
  { key: 'verified', label: 'Verified', scope: 'period', hint: 'Approved and closed in this period', icon: ShieldCheck, tone: 'text-emerald-500 border-emerald-500/30 bg-emerald-500/10' },
];

const SCOPE_OF = new Map(BUCKETS.map(b => [b.key, b.scope]));

/** One row in the drill-down: an assignment, or an order that has no assignment yet. */
interface BucketItem {
  id: string;
  business: string;
  category: string;
  memberName: string | null;
  /** Set for assignments — the row opens this member's work page. */
  memberUid?: string | null;
  /** Set for waiting orders — the row offers an Assign shortcut instead. */
  orderId?: string;
  statusKey: StatusKey;
  uniqueId?: string;
  price?: number;
  when?: string;
  /** When it arrived, to the minute — shown in the drill-down so old work is obvious at a glance. */
  takenAtMs?: number;
  /** No sale behind it — the Orders queue cannot show this one. Marked so a tile can be reconciled. */
  standalone?: boolean;
}

interface AdsStatusBoardProps {
  assignments: WorkAssignment[];
  /** Live orders — supplies the "not assigned" count. */
  orders: Order[];
  members: AppUser[];
  /** Team leaders don't see money. */
  showPricing?: boolean;
  /** Open New Assignment pre-filled from a waiting order (same as the Orders queue's Assign). */
  onAssignOrder?: (orderId: string) => void;
  /** Open a member's own work page — the same destination as clicking them on the workload wall. */
  onOpenMember?: (uid: string) => void;
}

export default function AdsStatusBoard({
  assignments, orders, members, showPricing = true, onAssignOrder, onOpenMember,
}: AdsStatusBoardProps) {
  // Defaults to today — the question this board exists to answer is "what about today?".
  const [period, setPeriod] = useState<PeriodFilter>(() => ({ ...defaultPeriodFilter(), mode: 'day' }));
  const [openBucket, setOpenBucket] = useState<BucketKey | null>(null);

  const nameOf = useMemo(() => {
    const byUid = new Map(members.map(m => [m.uid, m.name]));
    return (uid?: string | null) => (uid ? byUid.get(uid) || 'Unknown' : null);
  }, [members]);

  /** Quick jumps — the spans a lead actually asks for, built on the same period filter. */
  const quick: { label: string; apply: () => PeriodFilter }[] = [
    { label: 'Today', apply: () => ({ ...period, mode: 'day', day: format(new Date(), 'yyyy-MM-dd') }) },
    { label: 'Yesterday', apply: () => ({ ...period, mode: 'day', day: format(subDays(new Date(), 1), 'yyyy-MM-dd') }) },
    {
      label: 'Last 5 days',
      apply: () => ({ ...period, mode: 'range', range: { from: subDays(new Date(), 4), to: new Date() } }),
    },
  ];

  /** Every ad, exactly once — the shared definition the Orders queue also counts from. */
  const pipeline = useMemo(() => buildAdPipeline(orders, assignments), [orders, assignments]);
  /** Work with no sale behind it: the one honest reason this board and Orders can differ. */
  const standalone = useMemo(() => standaloneCount(pipeline), [pipeline]);

  const { buckets, older } = useMemo(() => {
    /** Open work from outside the chosen date. */
    const older: BucketItem[] = [];
    const out: Record<StatusKey, BucketItem[]> = {
      unassigned: [], assigned: [], in_progress: [], completed: [], verified: [],
    };

    // Built from utils/adPipeline so every ad is counted exactly once and each stage means the
    // same thing here as it does on the Orders queue — the two used to count different
    // populations and label both "Assigned".
    for (const rec of pipeline) {
      const key = rec.stage as StatusKey;
      if (!(key in out)) continue;

      const a = rec.assignment;
      const o = rec.order;
      // An ad is dated by when the work went out; one nobody has picked up, by when the sale came.
      const orderMs = o?.createdAt?.seconds ? o.createdAt.seconds * 1000 : undefined;
      const day = a ? workCountsOn(a) : orderMs ? format(new Date(orderMs), 'yyyy-MM-dd') : undefined;

      const outside = SCOPE_OF.get(key) === 'period' && !withinPeriod(day, period);
      if (outside && key !== 'assigned' && key !== 'in_progress') continue;

      (outside ? older : out[key]).push({
        id: rec.id,
        business: a?.businessName || a?.clientName || a?.displayTitle || o?.businessName || 'Unnamed client',
        category: a?.category || o?.category || '',
        memberName: nameOf(rec.memberUid),
        memberUid: rec.memberUid,
        // Only a waiting order offers the Assign shortcut — everything else already has someone.
        orderId: key === 'unassigned' && o ? o.id : undefined,
        statusKey: key,
        uniqueId: a?.uniqueId,
        price: a?.totalPrice ?? o?.amount,
        when: day,
        takenAtMs: a
          ? assignedAtMs(a) ?? (day ? new Date(`${day}T00:00:00`).getTime() : undefined)
          : orderMs,
        standalone: rec.standalone,
      });
    }

    // Oldest first inside every bucket — the thing waiting longest is the thing to do next.
    for (const key of Object.keys(out) as StatusKey[]) {
      out[key].sort((x, y) => (x.takenAtMs ?? 0) - (y.takenAtMs ?? 0));
    }
    older.sort((x, y) => (x.takenAtMs ?? 0) - (y.takenAtMs ?? 0));

    return { buckets: out, older };
  }, [pipeline, period, nameOf]);

  const counts = useMemo(
    () => Object.fromEntries(BUCKETS.map(b => [b.key, buckets[b.key].length])) as Record<StatusKey, number>,
    [buckets],
  );

  /**
   * Total is "ads that landed in this period" — every status, but only inside the date.
   *
   * Deliberately NOT the sum of the tiles: Not assigned is all-time, so adding it up would mix today's
   * ads with every waiting order. It is recomputed from the same lists instead, so the number always
   * means one clear thing.
   */
  const allItems = useMemo(() => {
    const items = BUCKETS.flatMap(b => buckets[b.key]).filter(i => withinPeriod(i.when, period));
    return items.sort((x, y) => (x.takenAtMs ?? 0) - (y.takenAtMs ?? 0));
  }, [buckets, period]);
  const total = allItems.length;

  const open = openBucket === 'all'
    ? { key: 'all' as const, label: 'All ads', hint: 'Everything that landed in this period', icon: Activity }
    : openBucket === 'older'
      ? { key: 'older' as const, label: 'Pending from other days', hint: 'Assigned outside the selected date and not finished yet', icon: Clock }
      : openBucket ? BUCKETS.find(b => b.key === openBucket)! : null;
  const openItems = openBucket === 'all' ? allItems : openBucket === 'older' ? older : openBucket ? buckets[openBucket] : [];

  return (
    <div className="rounded-2xl border border-border/70 bg-card/80 p-3 md:p-4 shadow-sm space-y-3">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-2">
          <Activity className="w-5 h-5 text-primary" />
          <div>
            <h2 className="text-sm md:text-base font-semibold text-foreground">Ads status</h2>
            <p className="text-[11px] text-muted-foreground">
              {total} ad{total === 1 ? '' : 's'} · {periodLabel(period)}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {quick.map(q => (
            <button key={q.label} onClick={() => setPeriod(q.apply())}
              className="h-8 rounded-lg border border-border bg-background px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
              {q.label}
            </button>
          ))}
        </div>
      </div>

      {/* The same Career / Month / Day / Range control used everywhere else. */}
      <PeriodFilterBar value={period} onChange={setPeriod} />

      {/* Says once, plainly, which tiles follow the date and which do not — a number that ignores
          the filter above it looks like a bug until you know why. */}
      <p data-test="scope-note" className="text-[11px] leading-relaxed text-muted-foreground">
        The numbers are the ads assigned on the selected date.{' '}
        <span className="font-medium text-amber-600 dark:text-amber-400">Not assigned</span> shows every
        waiting order, whatever the date.
        {older.length > 0 && (
          <>
            {' '}
            <button type="button" data-test="older-pending" onClick={() => setOpenBucket('older')}
              className="font-medium text-amber-600 underline underline-offset-2 hover:no-underline dark:text-amber-400">
              {older.length} {older.length === 1 ? 'ad' : 'ads'} from other days still pending
            </button>
          </>
        )}
        {/* The only way these tiles can differ from the Orders queue, said out loud so the gap is
            never a mystery someone has to reverse-engineer. */}
        {standalone > 0 && (
          <>
            {' '}
            <span data-test="standalone-note" className="text-foreground">
              {standalone} {standalone === 1 ? 'ad was' : 'ads were'} created straight from Work Assign with no
              sale behind {standalone === 1 ? 'it' : 'them'}, so {standalone === 1 ? 'it does' : 'they do'} not
              appear in Orders.
            </span>
          </>
        )}
      </p>

      {/* Totals — every tile opens the list behind it. */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <button type="button" onClick={() => total > 0 && setOpenBucket('all')} disabled={total === 0}
          title="Open every ad in this period"
          className={`rounded-xl border border-border bg-background p-3 text-center transition-colors ${
            total > 0 ? 'hover:border-primary/50 hover:bg-accent/40 cursor-pointer' : 'opacity-50 cursor-default'
          }`}>
          <p className="text-xl md:text-2xl font-bold text-foreground tabular-nums">{total}</p>
          <p className="text-[10px] text-muted-foreground">Total ads</p>
        </button>
        {BUCKETS.map(({ key, label, hint, icon: Icon, tone }) => (
          <button key={key} type="button" title={hint}
            onClick={() => counts[key] > 0 && setOpenBucket(key)}
            disabled={counts[key] === 0}
            className={`rounded-xl border p-3 text-center transition-colors ${tone} ${
              counts[key] > 0 ? 'hover:brightness-125 cursor-pointer' : 'opacity-50 cursor-default'
            }`}>
            <p className="text-xl md:text-2xl font-bold tabular-nums">{counts[key]}</p>
            <p className="flex items-center justify-center gap-1 text-[10px] opacity-90">
              <Icon className="h-3 w-3" /> {label}
            </p>
          </button>
        ))}
      </div>

      {/* Drill-down — who has what. Portalled: this card is inside blurred/scrolling containers. */}
      {open && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setOpenBucket(null)}>
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xl"
            onClick={e => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
              <div className="min-w-0">
                <h3 className="flex items-center gap-2 text-base font-semibold text-foreground">
                  <open.icon className="h-4 w-4" /> {open.label} · {openItems.length}
                </h3>
                <p className="mt-0.5 text-xs text-muted-foreground">{open.hint} · {periodLabel(period)}</p>
              </div>
              <button onClick={() => setOpenBucket(null)} aria-label="Close"
                className="shrink-0 rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              <div className="space-y-2">
                {openItems.map(item => {
                  const meta = BUCKETS.find(b => b.key === item.statusKey)!;
                  // A waiting order offers Assign; anything else opens the member who has it.
                  const openMember = item.memberUid && onOpenMember
                    ? () => { onOpenMember(item.memberUid!); setOpenBucket(null); }
                    : undefined;
                  return (
                    <div key={item.id}
                      onClick={openMember}
                      role={openMember ? 'button' : undefined}
                      tabIndex={openMember ? 0 : undefined}
                      onKeyDown={openMember ? (e) => { if (e.key === 'Enter') openMember(); } : undefined}
                      className={`flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-2 text-xs ${
                        openMember ? 'cursor-pointer transition-colors hover:border-primary/40 hover:bg-accent/40' : ''
                      }`}>
                      <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">
                        {categoryLabel(item.category)}
                      </span>
                      {/* In the Total view the status is the whole point, so it's always shown. */}
                      {(openBucket === 'all' || openBucket === 'older') && (
                        <span className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[9px] font-medium ${meta.tone}`}>
                          {meta.label}
                        </span>
                      )}
                      <span className="min-w-0 flex-1 truncate font-medium text-foreground" title={item.business}>
                        {item.business}
                      </span>
                      {item.uniqueId && <span className="hidden shrink-0 font-mono text-[10px] text-muted-foreground sm:inline">{item.uniqueId}</span>}
                      {/* Exactly the rows the Orders queue cannot show. Marking them is what lets
                          any tile be reconciled against Orders line by line, rather than leaving
                          someone to work out a difference from two totals. */}
                      {item.standalone && (
                        <span
                          data-test="standalone-row"
                          title="Created straight from Work Assign — there is no sale behind it, so it is not in Orders"
                          className="shrink-0 rounded-full border border-border px-1.5 py-0.5 text-[9px] font-medium text-muted-foreground"
                        >
                          no order
                        </span>
                      )}
                      {/* When it arrived. Without this a list of outstanding work gives no clue
                          which entries have been sitting for days. */}
                      {item.takenAtMs && (
                        <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground" title={`Taken ${format(new Date(item.takenAtMs), 'dd MMM yyyy, hh:mm a')}`}>
                          {format(new Date(item.takenAtMs), 'dd MMM, hh:mm a')}
                        </span>
                      )}
                      <span className="shrink-0 text-[11px] text-muted-foreground">
                        {item.memberName ?? 'Not assigned'}
                      </span>
                      {showPricing && !!item.price && (
                        <span className="w-16 shrink-0 text-right font-medium tabular-nums text-primary">{formatCurrency(item.price)}</span>
                      )}
                      {item.orderId && onAssignOrder && (
                        <button type="button" title="Assign this order"
                          onClick={(e) => { e.stopPropagation(); onAssignOrder(item.orderId!); setOpenBucket(null); }}
                          className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-primary px-2 py-1 text-[10px] font-medium text-primary-foreground transition-colors hover:bg-primary/90">
                          <UserPlus className="h-3 w-3" /> Assign
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
