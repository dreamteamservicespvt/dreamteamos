/**
 * Social Media Management — every month this person is allowed to see (redrawn 2026-10-04).
 *
 * ── Why one page for six roles ────────────────────────────────────────────────────────────────
 * A sales member, the members delivering a month, the two admins, the team leader and the Social
 * Media Team Lead are all looking at the same object and asking the same first question: which
 * clients are behind. What differs between them is only WHICH months they can see, and that is
 * answered once in `useSmmCampaigns` rather than by six pages drifting apart.
 *
 * ── One clear card per client (2026-10-04) ────────────────────────────────────────────────────
 * The owner found the charts hard to read and asked for each month to be clear in a single card. So
 * the page is the cards (SmmCampaignCard): each says in everyday words whether the month is On track,
 * At risk or Off track and why, shows every promised post in one ring, each kind's count, the days
 * left and the next post. Above them, the same statuses as a row of counts that filter the cards —
 * All, Off track, At risk, On track, On hold (ended without a renewal, 2026-10-05), Needs setup,
 * Renewals due, Finished — worst first. The charts
 * (components/smm/SmmDashboard) are still one switch away, as Insights, for whoever wants them; the
 * choice is remembered per browser, and the member and salesperson filters scope both.
 *
 * The tech side starts from "Add SMM sale"; a salesperson renews from the card. Every month is
 * somebody's sale (2026-10-03), so the salesperson sees it and is paid for it.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import type { LucideIcon } from "lucide-react";
import {
  AlertTriangle, Archive, BarChart3, CalendarCheck, CalendarDays, CheckCircle2, Hourglass, IndianRupee, LayoutGrid, Loader2, Megaphone, Pause, PhoneOff, Play, Plus, RefreshCcw,
  Search, TrendingDown, UserPlus,
} from "lucide-react";
import { useAuthStore } from "@/store/authStore";
import { useSmmCampaigns } from "@/hooks/useSmmCampaigns";
import { useToast } from "@/hooks/use-toast";
import {
  closeEndedMonthsOnOpen, createRenewalMonth, fetchFinishedCampaigns, healRenewalLinksOnOpen, holdUnrenewedHistoryOnOpen, joinSplitMonthsOnOpen, notifyRenewalsDueOnOpen,
} from "@/services/smm";
import { canSeeSmmMoney, isSmmOverseer, isoDay } from "@/utils/smmPlan";
import { canAdminRenewSmm, canRenewSmm, canSetUpSmm, isOnHold, needsSetup, renewalDue } from "@/utils/smmPackage";
import { SMM_LIFECYCLES, lifecycleOf, oldClientMonths, type SmmLifecycle } from "@/utils/smmLifecycle";
import { activePause, canPauseMonth, monthPauseBlock, upcomingPause } from "@/utils/smmPause";
import { byGlanceUrgency, monthGlance, type SmmGlance } from "@/utils/smmGlance";
import { overdueItemsFor } from "@/utils/smmReminders";
import SmmCampaignCard from "@/components/smm/SmmCampaignCard";
import SmmCalendarBoard from "@/components/smm/SmmCalendarBoard";
import SmmAddSaleDialog from "@/components/smm/SmmAddSaleDialog";
import SmmMonthsToCheck from "@/components/smm/SmmMonthsToCheck";
import SmmJoinMonths from "@/components/smm/SmmJoinMonths";
import { comingMonths } from "@/utils/smmRun";
import SmmTeamLeadPanel from "@/components/smm/SmmTeamLeadPanel";
import SmmRenewalsCard from "@/components/smm/SmmRenewalsCard";
import SmmMoneyView from "@/components/smm/money/SmmMoneyView";
import SmmAttendanceView from "@/components/smm/SmmAttendanceView";
import { canSeeSmmAttendance } from "@/utils/smmAttendance";
import SmmDashboard, { type SmmBoardFilter } from "@/components/smm/SmmDashboard";
import { SmmSetupDialog } from "@/components/smm/SmmSetupForm";
import { useSmmRenewal } from "@/components/smm/useSmmRenewal";
import { SmmClientWordDialog } from "@/components/smm/SmmClientWordDialog";
import { SmmPauseDialog } from "@/components/smm/SmmPauseDialog";
import { SmmMoveDialog } from "@/components/smm/SmmMoveDialog";
import { canMovePile } from "@/utils/smmPile";
import type { SmmCampaign } from "@/types/smm";

/**
 * The five piles (owner, 2026-12-19): every month is in exactly one, Ongoing is what opens. Each tab is a count
 * and a filter; the icon carries the colour, the words never do.
 */
const TABS: { key: SmmLifecycle; Icon: LucideIcon; icon: string }[] = [
  { key: "ongoing", Icon: Play, icon: "text-viz-done" },
  { key: "paused", Icon: Pause, icon: "text-info" },
  { key: "expired", Icon: Hourglass, icon: "text-viz-wait" },
  { key: "off", Icon: PhoneOff, icon: "text-muted-foreground" },
  { key: "old", Icon: Archive, icon: "text-muted-foreground" },
];
const TAB_KEYS = TABS.map((t) => t.key);

/** Inside Ongoing only: how the running months are doing. */
type Health = "all" | "off" | "risk" | "ok" | "setup" | "renewals";
const HEALTH: { key: Health; label: string; Icon: LucideIcon; icon: string }[] = [
  { key: "all", label: "All ongoing", Icon: Play, icon: "text-muted-foreground" },
  { key: "off", label: "Off track", Icon: AlertTriangle, icon: "text-viz-late" },
  { key: "risk", label: "At risk", Icon: TrendingDown, icon: "text-viz-wait" },
  { key: "ok", label: "On track", Icon: CheckCircle2, icon: "text-viz-done" },
  { key: "setup", label: "Needs setup", Icon: UserPlus, icon: "text-viz-wait" },
  { key: "renewals", label: "Renewals due", Icon: RefreshCcw, icon: "text-viz-ready" },
];

const onTeam = (c: SmmCampaign, uid: string) =>
  [c.team?.creator?.uid, c.team?.publisher?.uid, c.team?.marketer?.uid, ...(c.team?.assistants || []).map((a) => a.uid)]
    .includes(uid);

type View = "cards" | "insights" | "calendar" | "money" | "attendance";
const VIEWS: View[] = ["cards", "insights", "calendar", "money", "attendance"];
/** Which view this browser last used — a convenience, so it may be missing or unreadable. */
const VIEW_KEY = "dts_smm_view";
function readView(): View {
  try {
    const v = localStorage.getItem(VIEW_KEY) as View | null;
    return v && VIEWS.includes(v) ? v : "cards";
  } catch {
    return "cards";
  }
}

export default function SocialMedia() {
  const user = useAuthStore((s) => s.user);
  const { campaigns, loading } = useSmmCampaigns(user);
  const today = isoDay(new Date());
  const navigate = useNavigate();
  const overseer = isSmmOverseer(user);
  const canSetUp = canSetUpSmm(user);
  const isSeller = user?.role === "sales_member";
  // The Money view is the admins' only (2026-10-05); anybody else asking for it gets the cards.
  const canMoney = canSeeSmmMoney(user);
  // Attendance (2026-10-08): the Social Media Team Lead's view of their team's days — and the tech / main admin.
  const canAttendance = canSeeSmmAttendance(user);
  // A link may name the view, or a client for the calendar (`?view=calendar&client=`); else the last one used.
  const [params] = useSearchParams();
  const [picked, setView] = useState<View>(() => {
    const asked = params.get("view") as View | null;
    if (asked && VIEWS.includes(asked)) return asked;
    return params.get("client") ? "calendar" : readView();
  });
  const view: View = (picked === "money" && !canMoney) || (picked === "attendance" && !canAttendance) ? "cards" : picked;
  // Ongoing opens, for everybody (owner, 2026-12-19). A link may name a pile: `/smm?tab=paused`.
  const [tab, setTab] = useState<SmmLifecycle>(() => {
    const asked = params.get("tab") as SmmLifecycle | null;
    return asked && TAB_KEYS.includes(asked) ? asked : "ongoing";
  });
  const [health, setHealth] = useState<Health>("all");
  const [wording, setWording] = useState<SmmCampaign | null>(null);
  const [pausing, setPausing] = useState<SmmCampaign | null>(null);
  const [moving, setMoving] = useState<SmmCampaign | null>(null);
  const [search, setSearch] = useState("");
  const [memberFilter, setMemberFilter] = useState("");
  const [sellerFilter, setSellerFilter] = useState("");
  const [adding, setAdding] = useState(false);
  const [settingUp, setSettingUp] = useState<SmmCampaign | null>(null);
  const [finished, setFinished] = useState<SmmCampaign[] | null>(null);
  const [finishedLoading, setFinishedLoading] = useState(false);
  const { renew, renewingId } = useSmmRenewal(user);
  const [adminRenewingId, setAdminRenewingId] = useState<string | null>(null);
  const { toast } = useToast();

  const handleAdminRenew = async (campaign: SmmCampaign) => {
    if (!user) return;
    setAdminRenewingId(campaign.id);
    try {
      const res = await createRenewalMonth({
        previousCampaignId: campaign.id,
        actor: { uid: user.uid, name: user.name, role: user.role },
      });
      toast({ title: "Next renewal month created", description: "Preserved completed month and started Month N+1." });
      navigate(`/smm/${res.newCampaignId}`);
    } catch (err) {
      toast({ title: "Could not create renewal", description: err instanceof Error ? err.message : "Try again.", variant: "destructive" });
    } finally {
      setAdminRenewingId(null);
    }
  };

  /*
    Months past their last day that have a decision behind them — renewed, or not renewing — are filed
    away when an overseer opens the board. There is no scheduler; this is the same on-open sweep the
    order deadlines use. Once per visit.
  */
  const swept = useRef(false);
  useEffect(() => {
    if (loading || swept.current || campaigns.length === 0) return;
    swept.current = true;
    /*
      First, any month still marked renewed by a month that no longer exists (a renewal sale deleted
      before 2026-10-05) is put back to "no decision" — for every viewer, since a salesperson's list
      holds their filed months too. Then the overseer's filing, which re-checks each month inside its
      transaction, so a month repaired a moment ago is never filed as renewed.
    */
    healRenewalLinksOnOpen(campaigns)
      .catch(() => 0)
      // Months of one client recorded as two are joined into one run (2026-12-22), before anything is filed.
      .then(() => joinSplitMonthsOnOpen(campaigns))
      .then(() => (overseer ? closeEndedMonthsOnOpen(campaigns, today) : 0))
      .catch(() => undefined);
  }, [overseer, loading, campaigns, today]);

  /*
    Once for the whole company (2026-10-05): the history months filed under Finished before "On hold"
    existed, with nothing after them, come back on the board on hold — they arrive through the live
    listener. A no-op read in every later session (services/smm.holdUnrenewedHistoryOnOpen).
  */
  const myUid = user?.uid;
  const myName = user?.name;
  useEffect(() => {
    if (!overseer || !myUid) return;
    holdUnrenewedHistoryOnOpen({ uid: myUid, name: myName || "" }).catch(() => 0);
  }, [overseer, myUid, myName]);

  // The salesperson's renewal bells — once per month per day, however often they open the board.
  const rang = useRef(false);
  useEffect(() => {
    if (!isSeller || !user || loading || rang.current) return;
    rang.current = true;
    notifyRenewalsDueOnOpen(campaigns, user, today).catch(() => undefined);
  }, [isSeller, user, loading, campaigns, today]);

  // Overseers read only the running months live; the finished ones are read when asked for — the
  // Finished tab, or the calendar's "Show clients whose months have all ended". Once per visit.
  const loadFinished = useCallback(() => {
    if (!overseer || finished || finishedLoading) return;
    setFinishedLoading(true);
    fetchFinishedCampaigns().then(setFinished).finally(() => setFinishedLoading(false));
  }, [overseer, finished, finishedLoading]);
  useEffect(() => {
    if (view === "cards" && (tab === "off" || tab === "old")) loadFinished();
  }, [view, tab, loadFinished]);

  const pickView = (v: View) => {
    setView(v);
    try { localStorage.setItem(VIEW_KEY, v); } catch { /* private window — the default is fine */ }
  };
  // A tile on Insights opens the cards it counts.
  const openFilter = (f: SmmBoardFilter) => {
    if (f === "hold") setTab("expired");
    else if (f === "paused") setTab("paused");
    else if (f === "done") setTab("old");
    else { setTab("ongoing"); setHealth(f); }
    pickView("cards");
  };

  const scope = useCallback((c: SmmCampaign) =>
    (!memberFilter || onTeam(c, memberFilter)) && (!sellerFilter || c.soldBy === sellerFilter), [memberFilter, sellerFilter]);

  // The calendar's clients: everything in memory — an overseer's running months plus the finished ones
  // once read; a member's or salesperson's own months, which already include their finished ones.
  const calendarPool = useMemo(() => (overseer ? [...campaigns, ...(finished || [])] : campaigns), [overseer, campaigns, finished]);
  const uid = user?.uid;
  const role = user?.role;
  const smmLeader = (user as { smmLeader?: boolean } | null)?.smmLeader;
  const viewer = useMemo(() => ({ uid: uid || "", role, smmLeader }), [uid, role, smmLeader]);

  /*
    The board's months: everything still running, and every month on hold — ended with no renewal decision
    (2026-10-05). A history month on hold is on the board too: it is the old client's last month, and the
    salesperson's Renew is still to come. Before, a history month was filed under Finished the moment it
    was added, and the board had nothing for the client at all.
  */
  const onBoard = useCallback((c: SmmCampaign) => c.status === "active" && (!c.history || isOnHold(c, today)), [today]);
  const live = useMemo(() => campaigns.filter(onBoard), [campaigns, onBoard]);
  // Every card's status, worked out once — the counts, the filters and the order all read it.
  const withGlance = useMemo(
    () => live.map((c) => ({ c, glance: monthGlance(c, today) })),
    [live, today],
  );

  /*
    The five piles (owner, 2026-12-19). A month is in exactly one (`utils/smmLifecycle`). Ongoing, Paused and
    Expired are the running side — an overseer reads those live. Off and Old clients are finished months, one
    per client with nothing running: an overseer reads them on demand (the first visit to either tab), a member
    or salesperson already holds theirs.
  */
  const everything = useMemo(() => {
    const map = new Map<string, SmmCampaign>();
    for (const c of campaigns) map.set(c.id, c);
    for (const c of finished || []) map.set(c.id, c);
    return [...map.values()];
  }, [campaigns, finished]);
  const piles = useMemo(() => {
    const running: Record<"ongoing" | "paused" | "expired", SmmCampaign[]> = { ongoing: [], paused: [], expired: [] };
    // `everything`, not only the live months: a filed month somebody placed in Ongoing / Paused / Expired by hand
    // belongs to that tab too (a month not placed by hand is never filed AND running, so nothing doubles).
    for (const c of everything) {
      const life = lifecycleOf(c, today);
      if (life === "ongoing" || life === "paused" || life === "expired") running[life].push(c);
    }
    /* One card per client (2026-12-22): a month renewed early waits as a line on the running month's card. */
    const coming = comingMonths(everything, new Set([...running.ongoing, ...running.paused].map((c) => c.id)), today);
    const folded = new Set([...coming.values()].map((c) => c.id));
    running.ongoing = running.ongoing.filter((c) => !folded.has(c.id));
    running.paused = running.paused.filter((c) => !folded.has(c.id));
    return { ...running, ...oldClientMonths(everything, today), coming };
  }, [everything, today]);
  const withGlanceById = useMemo(() => new Map(withGlance.map((x) => [x.c.id, x.glance])), [withGlance]);

  const inHealth = (x: { c: SmmCampaign; glance: SmmGlance }, key: Health): boolean => {
    switch (key) {
      case "off": return x.glance.status === "off_track";
      case "risk": return x.glance.status === "at_risk";
      case "ok": return x.glance.status === "on_track" || x.glance.status === "done";
      case "setup": return needsSetup(x.c, today) || (piles.coming.has(x.c.id) && needsSetup(piles.coming.get(x.c.id)!, today));
      case "renewals": return renewalDue(x.c, today);
      default: return true;
    }
  };
  const withG = (list: SmmCampaign[]) => list.map((c) => ({ c, glance: withGlanceById.get(c.id) ?? monthGlance(c, today) }));

  // The overseer's Off and Old are unknown until the finished months are read (a tile shows "View").
  const unknown = (k: SmmLifecycle) => overseer && !finished && (k === "off" || k === "old");
  const counts = useMemo(() => Object.fromEntries(TABS.map(({ key }) => [
    key, unknown(key) ? null : piles[key].filter(scope).length,
  ])) as Record<SmmLifecycle, number | null>, [piles, overseer, finished, scope]); // eslint-disable-line react-hooks/exhaustive-deps
  const healthCounts = useMemo(() => Object.fromEntries(HEALTH.map(({ key }) => [
    key, withG(piles.ongoing.filter(scope)).filter((x) => inHealth(x, key)).length,
  ])) as Record<Health, number>, [piles.ongoing, scope, today, withGlanceById]); // eslint-disable-line react-hooks/exhaustive-deps

  // The people to filter by, from the months of the pile on screen.
  const pool = piles[tab];
  const members = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of pool) {
      for (const p of [c.team?.creator, c.team?.publisher, c.team?.marketer, ...(c.team?.assistants || [])]) {
        if (p?.uid) map.set(p.uid, p.name);
      }
    }
    return [...map.entries()].map(([uid, name]) => ({ uid, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [pool]);
  const sellers = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of pool) if (c.soldBy) map.set(c.soldBy, c.soldByName);
    return [...map.entries()].map(([uid, name]) => ({ uid, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [pool]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    const match = (c: SmmCampaign) => !q || `${c.businessName} ${c.clientName} ${c.soldByName} ${c.clientPhone}`.toLowerCase().includes(q);
    const mine = piles[tab].filter(scope).filter(match);
    if (tab === "off" || tab === "old") return withG(mine); // already newest first, one month per client
    const list = withG(mine);
    return byGlanceUrgency(tab === "ongoing" ? list.filter((x) => inHealth(x, health)) : list);
  }, [piles, tab, health, search, today, memberFilter, sellerFilter, withGlanceById]); // eslint-disable-line react-hooks/exhaustive-deps

  const myLate = user ? overdueItemsFor(campaigns, user.uid, today).length : 0;

  const empty: Record<SmmLifecycle, string> = {
    ongoing: health !== "all"
      ? { all: "", off: "No client is off track. Nothing is late.", risk: "No client is behind schedule.", ok: "No client is on track right now — see Off track and At risk.", setup: "Every month has a team on it.", renewals: "No renewals due in the next five days." }[health]
      : canSetUp
        ? "No social media months running. A month appears the moment a sale is recorded — or add a salesperson's sale with Add SMM sale."
        : "No social media months running. They appear here the moment one is sold.",
    paused: "No month is paused right now.",
    expired: "No month is waiting for a renewal decision — every month that ended was renewed or closed.",
    off: "No client has said they are not continuing.",
    old: "No old clients yet.",
  };

  /** Who may note the client's word on a month: its salesperson and the SMM admins (the pause rule), on a live or Off month. */
  const wordFor = (c: SmmCampaign) =>
    user && (c.status === "active" || c.status === "lapsed") && canPauseMonth(user, c) ? () => setWording(c) : undefined;

  /** Who may put a month in another tab by hand (2026-12-21): the same people as the client's word, on any month still on file. */
  const moveFor = (c: SmmCampaign) =>
    user && c.status !== "removed" && c.status !== "deleted" && canMovePile(user, c) ? () => setMoving(c) : undefined;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-xl font-bold text-foreground sm:text-2xl">
            <Megaphone className="text-primary" size={22} /> Social Media Management
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {myLate > 0
              ? `${myLate} of your posts ${myLate === 1 ? "is" : "are"} past its date.`
              : "Every monthly client — how much is done, whether it is on track, and what is next."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canSetUp && (
            <button data-test="smm-add-sale-open" onClick={() => setAdding(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90">
              <Plus size={15} /> Add SMM sale
            </button>
          )}
        </div>
      </div>

      {/* Who runs the whole side — appointed here by the tech admin (SmmTeamLeadPanel). */}
      {user && overseer && <SmmTeamLeadPanel user={user} />}

      {/* The salesperson's renewals and their money, first thing (2026-10-05). The page rings the bells. */}
      {user && isSeller && <SmmRenewalsCard user={user} ring={false} />}

      {/* Months whose dates need a person's eye (2026-10-15) — from the live months, no read; the people who can fix them. */}
      {view === "cards" && !loading && overseer && canSetUp && <SmmMonthsToCheck months={campaigns} today={today} />}
      {view === "cards" && !loading && canSetUp && <SmmJoinMonths months={campaigns} byName={user?.name || ""} />}

      {view === "cards" && !loading && (
        /* The five piles (2026-12-19), each a count and a tab — Ongoing is what opens. A phone scrolls them sideways;
           from 640px they share the row. */
        <div data-test="smm-status-filters" role="tablist" aria-label="Show clients"
          className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-5 sm:overflow-visible sm:px-0 sm:pb-0">
          {TABS.map(({ key, Icon, icon }) => {
            const on = tab === key;
            const n = counts[key];
            const meta = SMM_LIFECYCLES.find((l) => l.key === key)!;
            return (
              <button key={key} type="button" role="tab" aria-selected={on} data-test={`smm-tab-${key}`} title={meta.hint}
                onClick={() => setTab(key)}
                className={`flex min-w-[8.5rem] shrink-0 flex-col items-start rounded-2xl border px-3.5 py-3 text-left transition-all sm:min-w-0 ${
                  on ? "border-foreground/30 bg-card shadow-sm ring-1 ring-foreground/15" : "border-border bg-card/60 hover:border-foreground/20 hover:bg-card"
                }`}>
                <span className="flex items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground">
                  <Icon size={14} className={icon} /> {meta.label}
                </span>
                <span data-test={`smm-count-${key}`} className="mt-1.5 text-2xl font-semibold leading-none tracking-tight text-foreground">
                  {n === null ? <span className="text-sm font-medium text-muted-foreground">View</span> : n}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* How the running months are doing — only inside Ongoing, and only worth showing when there is something to sort. */}
      {view === "cards" && !loading && tab === "ongoing" && healthCounts.all > 0 && (
        <div data-test="smm-health-filters" role="group" aria-label="Ongoing clients by health" className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
          {HEALTH.filter((h) => h.key === "all" || healthCounts[h.key] > 0 || health === h.key).map(({ key, label, Icon, icon }) => (
            <button key={key} type="button" aria-pressed={health === key} data-test={`smm-health-${key}`} onClick={() => setHealth(key)}
              className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors ${
                health === key ? "border-foreground/40 bg-card text-foreground ring-1 ring-foreground/15" : "border-border text-muted-foreground hover:bg-accent hover:text-foreground"}`}>
              <Icon size={13} className={icon} /> {label} <span className="font-semibold text-foreground">{healthCounts[key]}</span>
            </button>
          ))}
        </div>
      )}

      {/* Search, the people filters, and the view — one row, above the content they scope. */}
      <div className="flex flex-wrap items-center gap-2">
        {view === "cards" && (
          <div className="relative min-w-[200px] flex-1">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input value={search} data-test="smm-search" onChange={(e) => setSearch(e.target.value)}
              placeholder="Search client, business or number"
              className="h-10 w-full rounded-xl border border-border bg-card pl-9 pr-3 text-sm text-foreground outline-none focus:border-primary" />
          </div>
        )}
        {/* The member / salesperson filters scope the months; Attendance lists the running months' people itself. */}
        <div className={`flex flex-wrap items-center gap-2 ${view === "cards" ? "" : "flex-1"}`}>
          {view !== "attendance" && members.length > 1 && (
            <select value={memberFilter} data-test="smm-filter-member" onChange={(e) => setMemberFilter(e.target.value)}
              aria-label="Filter by member"
              className="h-10 rounded-xl border border-border bg-card px-3 text-sm text-foreground outline-none focus:border-primary">
              <option value="">Every member</option>
              {members.map((m) => <option key={m.uid} value={m.uid}>{m.name}</option>)}
            </select>
          )}
          {view !== "attendance" && !isSeller && sellers.length > 1 && (
            <select value={sellerFilter} data-test="smm-filter-seller" onChange={(e) => setSellerFilter(e.target.value)}
              aria-label="Filter by salesperson"
              className="h-10 rounded-xl border border-border bg-card px-3 text-sm text-foreground outline-none focus:border-primary">
              <option value="">Every salesperson</option>
              {sellers.map((s) => <option key={s.uid} value={s.uid}>{s.name}</option>)}
            </select>
          )}
        </div>
        {/* On a phone: a full-width row of equal tabs, words only — four (the admins' Money) did not fit
            360px with their icons (2026-10-05); five (the admins' Money AND Attendance, 2026-10-08) do not fit
            it even as words, so they sit three and two. From 640px: as before, icon and word. */}
        <div role="tablist" aria-label="View"
          className={`ml-auto grid w-full rounded-xl border border-border bg-muted/60 p-1 sm:inline-flex sm:w-auto ${
            canMoney && canAttendance ? "grid-cols-3 gap-y-1" : "auto-cols-fr grid-flow-col"
          }`}>
          {([
            { key: "cards" as const, label: "Cards", Icon: LayoutGrid },
            { key: "insights" as const, label: "Insights", Icon: BarChart3 },
            { key: "calendar" as const, label: "Calendar", Icon: CalendarDays },
            ...(canMoney ? [{ key: "money" as const, label: "Money", Icon: IndianRupee }] : []),
            ...(canAttendance ? [{ key: "attendance" as const, label: "Attendance", Icon: CalendarCheck }] : []),
          ]).map(({ key, label, Icon }) => (
            <button key={key} type="button" role="tab" aria-selected={view === key} data-test={`smm-view-${key}`}
              onClick={() => pickView(key)}
              className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-all sm:px-3 ${
                view === key ? "bg-card text-foreground shadow-sm ring-1 ring-border" : "text-muted-foreground hover:text-foreground"
              }`}>
              <Icon size={14} className="hidden shrink-0 sm:block" /> {label}
            </button>
          ))}
        </div>
      </div>

      {view === "attendance" ? (
        loading || !user ? (
          <div className="flex justify-center py-16"><Loader2 className="animate-spin text-primary" size={26} /></div>
        ) : (
          /* TODAY's attendance of the Social Media team, for the lead's daily meeting (2026-10-08) — who to call, who
             is not coming, who is in. utils/smmAttendance, components/smm/SmmAttendanceView. */
          <SmmAttendanceView campaigns={campaigns} user={user} />
        )
      ) : view === "money" ? (
        loading || !user ? (
          <div className="flex justify-center py-16"><Loader2 className="animate-spin text-primary" size={26} /></div>
        ) : (
          /* The company's renewals and their rupees — tech admin, sales admin, main admin (2026-10-05). */
          <SmmMoneyView campaigns={campaigns} scope={scope} today={today} user={user} />
        )
      ) : view === "calendar" ? (
        loading ? (
          <div className="flex justify-center py-16"><Loader2 className="animate-spin text-primary" size={26} /></div>
        ) : (
          /* Pick a client, see every month we ran for them, day by day (2026-10-05). */
          <SmmCalendarBoard
            campaigns={calendarPool}
            scope={scope}
            viewer={viewer}
            overseer={overseer}
            today={today}
            finishedState={overseer ? (finished ? "loaded" : finishedLoading ? "loading" : "not_loaded") : undefined}
            onLoadFinished={overseer ? loadFinished : undefined}
          />
        )
      ) : view === "insights" ? (
        loading ? (
          <div className="flex justify-center py-16"><Loader2 className="animate-spin text-primary" size={26} /></div>
        ) : (
          <SmmDashboard
            campaigns={live.filter(scope)}
            today={today}
            showMoney={overseer || isSeller}
            showTeam={overseer}
            onPick={openFilter}
            onAddSale={canSetUp ? () => setAdding(true) : undefined}
          />
        )
      ) : loading || (unknown(tab) && !finished) ? (
        <div className="flex justify-center py-16"><Loader2 className="animate-spin text-primary" size={26} /></div>
      ) : shown.length === 0 ? (
        <p data-test="smm-empty" className="rounded-2xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
          {search.trim() ? "No client matches that search." : empty[tab]}
        </p>
      ) : (
        /* As many columns as fit cards of at least 340px — the card is built for that width. */
        <div data-test="smm-cards" className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr))]">
          {shown.map(({ c, glance }) => (
            <SmmCampaignCard
              key={c.id}
              campaign={c}
              glance={glance}
              nextMonth={piles.coming.get(c.id)}
              viewerUid={user?.uid}
              onSetUp={canSetUp ? setSettingUp : undefined}
              onRenew={user && canRenewSmm(c, user) ? renew : undefined}
              onAdminRenew={user && canAdminRenewSmm(user) && tab !== "off" && tab !== "old" ? handleAdminRenew : undefined}
              onClientWord={tab === "old" ? undefined : wordFor(c)}
              onMove={moveFor(c)}
              renewing={renewingId === c.id || adminRenewingId === c.id}
            />
          ))}
        </div>
      )}

      {adding && user && (
        <SmmAddSaleDialog user={user} onClose={() => setAdding(false)}
          onCreated={(id) => { setAdding(false); navigate(`/smm/${id}`); }} />
      )}
      {settingUp && user && (
        <SmmSetupDialog campaign={settingUp} user={user} onClose={() => setSettingUp(null)} />
      )}
      {wording && user && (
        <SmmClientWordDialog campaign={wording} user={user} onClose={() => setWording(null)}
          canPause={!monthPauseBlock(wording, today) && !activePause(wording, today) && !upcomingPause(wording, today)}
          onPause={() => setPausing(wording)} />
      )}
      {pausing && user && (
        <SmmPauseDialog campaign={pausing} user={user} today={today} mode="new" onClose={() => setPausing(null)} />
      )}
      {moving && user && (
        <SmmMoveDialog campaign={moving} user={user} today={today} onClose={() => setMoving(null)}
          canPauseWithDates={!monthPauseBlock(moving, today) && !activePause(moving, today) && !upcomingPause(moving, today)}
          onPauseWithDates={() => setPausing(moving)} />
      )}
    </div>
  );
}
