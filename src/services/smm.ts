/**
 * Reading and writing a social-media month.
 *
 * ── Why every item change is a transaction ────────────────────────────────────────────────────
 * A campaign's plan is an array inside one document, which is the right shape for reading (one
 * document gets the whole month, which matters on the free tier) and the wrong shape for writing
 * naively: two members editing two different posts at the same time would each write the whole
 * array from their own stale copy, and one of them would lose their work with no error. So every
 * mutation reads, merges by id and writes inside `runTransaction`. Nobody has to remember that;
 * `mutateCampaign` is the only way in.
 *
 * ── Why the order's counters are written from here ────────────────────────────────────────────
 * `OrderProgress.done` is read by the balance-collect gate, by tech payroll and by the Orders
 * queue's pinning. Leaving it as a second, hand-typed copy of what this document already knows
 * would guarantee the two disagree — so every mutation ends by writing the derived counts through
 * to the order, and the order's own editor is switched off for months that have a campaign
 * (`progress.derived`).
 */

import {
  collection, deleteDoc, doc, getDoc, getDocs, onSnapshot, query, runTransaction, serverTimestamp, setDoc,
  where, Timestamp, updateDoc,
} from "firebase/firestore";
import { db } from "@/services/firebase";
import { sendNotification } from "@/services/notifications";
import {
  SMM_VIEW_ONLY_MESSAGE, blankItem, buildInitialItems, canEditCampaign, canPublish, cycleFromStart, dayToDate, derivedProgressCounts,
  extraWorkTitle, extraWorkTypeInfo, isoDay, isPosted, isViewOnlySmmLead, newItemId, normaliseDuration, smmWatchers,
  targetsFromCommitments,
} from "@/utils/smmPlan";
import { useAuthStore } from "@/store/authStore";
import {
  canAdminRenewSmm, canSetUpSmm, cleanPlatforms, closingStatus, cyclePhase, hasTeam, historyFiling, historyMonthsFollowed, isOnHold,
  itemsForAccounts, lastOwnDay, monthCycle, monthLabel, nextCycleAfter, normaliseClipsPerVideo, renewalStartDate,
  renewalWhenLabel, saleDay, shortDayLabel, videosLine,
} from "@/utils/smmPackage";
import { dueItemsFor, dueLabel, dueNotificationKey, renewalsDueFor } from "@/utils/smmReminders";
import { continuesInto, isUntouchedRow, monthDatesCheck, moveTargetFor, type MonthDatesVerdict } from "@/utils/smmMonthDates";
import { openMonthOf, sameBusinessName, splitMonths } from "@/utils/smmRun";
import { isGoneMonth, leadIdOfOrderId, renewalLinksToCheck, renewalRelinkPatch, renewalUnlinkPatch } from "@/utils/smmRenewalLink";
import { commitmentsForPackage, platformsForPackage } from "@/utils/smmPricing";
import { POSTABLE_STATUSES } from "@/types/smm";
import type {
  SmmAdDayReport, SmmAdRun, SmmBudgetPayment, SmmCampaign, SmmCarriedPiece, SmmContentItem, SmmContentKind,
  SmmCycle, SmmExtraWorkType, SmmItemStatus, SmmPaymentRoute, SmmPlatform, SmmRenewalState, SmmTeam,
} from "@/types/smm";
import type { AppUser, Order, OrderProgress, PromiseDeadline, SaleDetail } from "@/types";

export const SMM_CAMPAIGNS = "smm_campaigns";

/** The signed-in person, reduced to what a write needs to record about them. */
export interface SmmActor {
  uid: string;
  name: string;
  role?: string;
}

export function campaignRef(id: string) {
  return doc(db, SMM_CAMPAIGNS, id);
}

/**
 * Firestore refuses `undefined`; a plan built in a form is full of optional fields.
 *
 * A JSON round trip, so it must never be handed a `serverTimestamp()` — the sentinel would come out
 * the other side as a plain map and be stored as one. Stamp those on AFTER cleaning.
 */
function clean<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, (_k, v) => (v === undefined ? null : v)));
}

/** The team a renewal carries over: the same people in the same seats. */
function carriedTeam(team: SmmTeam | null | undefined): SmmTeam {
  return {
    creator: team?.creator ?? null,
    publisher: team?.publisher ?? null,
    marketer: team?.marketer ?? null,
    assistants: team?.assistants || [],
  };
}

/** Rows made by / posted by the seat holders, for a plan built with a team already on it. */
function withSeatHolders(items: SmmContentItem[], team: SmmTeam): SmmContentItem[] {
  return items.map((it) => ({
    ...it,
    makerUid: it.makerUid || team.creator?.uid || null,
    makerName: it.makerName || team.creator?.name || null,
    publisherUid: it.publisherUid || team.publisher?.uid || null,
    publisherName: it.publisherName || team.publisher?.name || null,
  }));
}

/* ── Creating the month ─────────────────────────────────────────────────────────────────────── */

export interface CreateCampaignInput {
  orderId: string;
  leadId: string;
  saleItemKey: string;
  clientPhone: string;
  clientPhoneId: string;
  clientName: string;
  businessName: string;
  packageKey: string;
  packageLabel: string;
  amount: number;
  platforms: SmmPlatform[];
  commitments: Record<SmmContentKind, number>;
  soldBy: string;
  soldByName: string;
  salesAdminId?: string | null;
  /**
   * `yyyy-MM-dd` the month runs from — the sale's "Month starts on" (`SmmSaleSpec.startDate`, 2026-10-15).
   * Absent: a renewal starts on the end date of the month it renews (its renewal day), anything else on
   * the day it was sold (`soldOn`). Never "today" for a renewal recorded late (owner, 2026-10-15).
   */
  startDate?: string;
  /** `yyyy-MM-dd` the sale was made — a first month's start when the sale names none. */
  soldOn?: string;
  /** Clips in each AI video, as agreed on the sale. Absent reads as 4 (see utils/smmPackage). */
  clipsPerVideo?: number | null;
  /** The month this sale renews — Renew was pressed on it, or the sale form found it. Absent: looked for (`monthBefore`). */
  renewalOf?: string | null;
  /** The salesperson said this is another business on the same number — a first month, never linked. */
  separateBusiness?: boolean;
}

/**
 * The month a sale opens, before anybody has worked on it.
 *
 * One builder for both ways a sold month comes into being — the sale itself (`ensureCampaignForOrder`)
 * and the tech side setting an older sale up again (services/smmSetup) — so the two can never build
 * a different shape. `team` is non-empty only for a renewal, which carries the last month's people.
 */
export function buildSoldCampaign(
  input: CreateCampaignInput,
  options: {
    startDate: string;
    endDate?: string | null;
    /** The client's billing day (`SmmCycle.anchorDay`), when the caller worked the cycle out itself. */
    anchorDay?: number | null;
    team?: SmmTeam;
    renewalOf?: SmmCampaign | null;
    clipsPerVideo?: number | null;
    pageLinks?: SmmCampaign["pageLinks"];
  },
): Omit<SmmCampaign, "createdAt" | "updatedAt"> {
  const team = options.team || { creator: null, publisher: null, marketer: null, assistants: [] };
  const prev = options.renewalOf || null;
  const clips = options.clipsPerVideo ?? input.clipsPerVideo ?? prev?.clipsPerVideo ?? null;
  /*
    A renewal with no end given ends on the client's billing day (2026-10-15, `nextCycleAfter`): a month
    sold on 31 Jan ends 28 Feb, and its renewal runs 28 Feb → 31 Mar, not 28 Mar.
  */
  const cycle = !options.endDate && prev?.cycle
    ? nextCycleAfter(prev.cycle, options.startDate)
    : monthCycle(options.startDate, options.endDate, options.anchorDay);
  return {
    id: input.orderId,
    orderId: input.orderId,
    leadId: input.leadId,
    saleItemKey: input.saleItemKey,
    origin: "sale",
    clientPhone: input.clientPhone,
    clientPhoneId: input.clientPhoneId,
    clientName: input.clientName,
    businessName: input.businessName,
    packageKey: input.packageKey,
    packageLabel: input.packageLabel,
    amount: input.amount,
    cycle,
    platforms: input.platforms,
    commitments: input.commitments,
    items: withSeatHolders(buildInitialItems(input.commitments, input.platforms), team),
    ads: [],
    budgetPayments: [],
    team,
    soldBy: input.soldBy,
    soldByName: input.soldByName,
    salesAdminId: input.salesAdminId ?? null,
    watchers: smmWatchers(team, input.soldBy),
    status: "active",
    renewal: { state: "none", at: null, byName: null, note: null, nextCampaignId: null },
    clipsPerVideo: clips ? normaliseClipsPerVideo(clips) : null,
    pageLinks: options.pageLinks ?? prev?.pageLinks ?? null,
    renewalOf: prev?.id ?? null,
    ...(input.separateBusiness ? { separateBusiness: true } : {}),
    monthNumber: prev ? (prev.monthNumber || 1) + 1 : 1,
  };
}

/**
 * A no-sale month (2026-10-03): a client served before sales were recorded in the app.
 *
 * Built by `buildSoldCampaign` so its plan, dates, team and renewal fields cannot drift from a sold
 * month's, then stripped of everything a sale would have given it — no order, no lead, no sale item
 * and no amount. Its salesperson is `soldBy`, which is what puts it in their login.
 */
export function buildNoSaleCampaign(
  id: string,
  input: Omit<CreateCampaignInput, "orderId" | "leadId" | "saleItemKey" | "amount">,
  options: Parameters<typeof buildSoldCampaign>[1],
  actor: SmmActor,
): Omit<SmmCampaign, "createdAt" | "updatedAt"> {
  return {
    ...buildSoldCampaign({ ...input, orderId: id, leadId: "", saleItemKey: "", amount: 0 }, options),
    id,
    orderId: "",
    origin: "no_sale",
    createdBy: actor.uid,
    createdByName: actor.name,
  };
}

/**
 * A social-media month's deadline is the end of the month.
 *
 * The sale form gives every sale a delivery promise in days, which suits an ad and not a retainer:
 * an SMM order was "overdue" a day after it was sold. Promising the month's own last day makes the
 * queue's deadline alerts mean something — the month's work is due when the month ends. Set when the
 * tech side sets a month up (services/smmSetup) and when a renewal sets itself up (`linkRenewal`).
 *
 * ── Due at the end of the LAST OWN DAY (2026-10-15) ───────────────────────────────────────────
 * The end date is the renewal day — the next month's first day — so "6 Sep → 6 Oct" owes its work by
 * 5 Oct, 23:59:59 ("by 5 Oct"), not by the end of 6 Oct, when the next month's work is already running.
 */
export function monthPromise(cycle: SmmCycle): PromiseDeadline {
  const start = dayToDate(cycle.startDate) ?? new Date();
  const end = dayToDate(lastOwnDay(cycle)) ?? new Date();
  const due = new Date(end.getFullYear(), end.getMonth(), end.getDate(), 23, 59, 59);
  const hours = Math.max(24, Math.round((due.getTime() - start.getTime()) / 3_600_000));
  return {
    presetKey: "smm_month",
    label: `by ${shortDayLabel(lastOwnDay(cycle))}`,
    hours,
    source: "custom",
    startAt: Timestamp.fromMillis(start.getTime()),
    dueAt: Timestamp.fromMillis(due.getTime()),
  };
}

/**
 * The month a sale renews (2026-12-22). The one the sale names — unless that month is gone or was already renewed
 * by another month still standing (Renew pressed twice made two "Month 2" cards): then the last month of the run.
 * A sale that names none still finds the client's last month when it is the same business, so a renewal sold
 * through the ordinary Add Sale is never a new client. Null: a first month. Never throws.
 */
async function monthBefore(input: CreateCampaignInput, start: string): Promise<{ prev: SmmCampaign; named: boolean } | null> {
  const named = input.renewalOf ? await fetchCampaign(input.renewalOf).catch(() => null) : null;
  const namedStands = !!named && !isGoneMonth(named);
  if (named && namedStands) {
    const nextId = named.renewal?.nextCampaignId;
    if (!nextId || nextId === input.orderId) return { prev: named, named: true };
    if (isGoneMonth(await fetchCampaign(nextId).catch(() => null))) return { prev: named, named: true };
  }
  if (input.separateBusiness || !input.clientPhoneId) return null;
  const last = openMonthOf(await fetchClientMonths(input.clientPhoneId).catch(() => []), input.orderId);
  if (!last) return null;
  if (namedStands) return { prev: last, named: true };
  const same = sameBusinessName(last.businessName || last.clientName, input.businessName || input.clientName);
  return same && last.cycle.startDate < start ? { prev: last, named: false } : null;
}

/**
 * Open the month, once.
 *
 * Idempotent on purpose: `upsertOrderForSale` runs again on every edit of the sale, and the plan
 * must not be rebuilt under a team that has already been filling it in for a fortnight. An existing
 * campaign only has its descriptive fields refreshed — the client's name, the business, the price —
 * and the plan itself is left alone. Never throws: a sale must not fail because a plan could not be
 * opened.
 *
 * ── A renewal continues the month before it (2026-10-03) ──────────────────────────────────────
 * When the salesperson pressed Renew, the sale names the month it renews. The new month then starts
 * where that one ends (or today, if the client had a gap), carries its team, its video length and the
 * client's page links, and is counted as month N+1 — and the old month is marked renewed, linked
 * forward, and closed once its own last day passes. The same people are given their jobs straight
 * away (services/smmAssign), because the whole point of a renewal is that nothing stops.
 *
 * ── Where it starts (owner, 2026-10-15: "the sale form asks when the month starts") ─────────────
 * On the sale's "Month starts on" (`input.startDate`). A sale without one (recorded before the field):
 * a renewal starts on the old month's END DATE — its renewal day, even when the renewal is recorded
 * late — and a first month on the day it was sold. A renewal never starts before the month it renews
 * has ended (the two would share days): such a start is moved to the old end date.
 *
 * `create: false` (the tech side rebuilding an older sale's order, `upsertOrderForSale` with
 * `announce: false`): an existing month is refreshed as always, but a missing one is NOT made here —
 * `smmSetup.setupSaleMonth` makes it with the dates typed in its setup. Made here, a renewal sale's month
 * linked itself, gave out jobs and rang "renewed" bells before the setup's dates were even applied.
 */
export async function ensureCampaignForOrder(input: CreateCampaignInput, opts: { create?: boolean } = {}): Promise<void> {
  try {
    const ref = campaignRef(input.orderId);
    const snap = await getDoc(ref);

    if (snap.exists()) {
      const existing = snap.data() as SmmCampaign;
      // Deleted on purpose (deleteCampaign): editing or re-approving the sale must not bring it back.
      if (existing.status === "deleted") return;
      await updateDoc(ref, {
        /*
          A month taken off the board with its order comes back with it.

          `cancelOrderForSale` marks the campaign `removed` when a sale is deleted or over-discounted
          past the member's authority; re-approving the sale calls this again, so this is where it
          has to be revived. Only `removed` is reversed — a month that genuinely finished or renewed
          keeps the status it earned.
        */
        ...(existing.status === "removed" ? { status: "active" as const } : {}),
        // The sale is where the video length is agreed; the month takes it once and is then the
        // tech side's to change, so a later edit of the sale never undoes their setup.
        ...(!existing.clipsPerVideo && input.clipsPerVideo
          ? { clipsPerVideo: normaliseClipsPerVideo(input.clipsPerVideo) } : {}),
        clientName: input.clientName,
        // A month the tech side renamed keeps its name through every later edit of the sale.
        ...(existing.businessNameEdited ? {} : { businessName: input.businessName }),
        clientPhone: input.clientPhone,
        clientPhoneId: input.clientPhoneId,
        packageKey: input.packageKey,
        packageLabel: input.packageLabel,
        amount: input.amount,
        soldByName: input.soldByName,
        salesAdminId: input.salesAdminId ?? null,
        updatedAt: serverTimestamp(),
      });
      // A renewal month coming back with its sale renews the month before it again (2026-10-05).
      if (existing.status === "removed" && existing.renewalOf) {
        await relinkRenewal({ id: input.orderId, renewalOf: existing.renewalOf, soldByName: input.soldByName });
      }
      return;
    }
    if (opts.create === false) return;

    const today = isoDay(new Date());
    const asked = input.startDate && dayToDate(input.startDate) ? input.startDate : "";
    const firstStart = asked || input.soldOn || today;
    const before = await monthBefore(input, firstStart);
    const prev = before?.prev ?? null;
    // A client found again after a real gap (not named by Renew) starts when sold, not back at the old end date.
    const wanted = asked || (before && !before.named && firstStart > before.prev.cycle.endDate
      && !continuesInto(before.prev.cycle.endDate, firstStart) ? firstStart : "");
    const startDate = prev
      // Never before the month it renews has ended; the old end date when the sale names no start.
      ? (wanted > prev.cycle.endDate ? wanted : renewalStartDate(prev.cycle))
      : firstStart;
    const team = prev ? carriedTeam(prev.team) : undefined;
    const campaign = buildSoldCampaign(input, { startDate, team, renewalOf: prev });

    await setDoc(ref, {
      ...clean({
        ...campaign,
        // A renewal is set up from the month before it; a first month waits for the tech side.
        ...(prev && hasTeam(team) ? { setupAt: Timestamp.now(), setupByName: "Renewal — same team as before" } : {}),
      }),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (prev) {
      await linkRenewal(prev, campaign as SmmCampaign, input.soldByName).catch((err) => {
        console.warn("[smm] could not link the renewal:", err);
      });
      return;
    }
    await notifySmmLeadsOfNewMonth(input.orderId, input.businessName || input.clientName, input.soldByName);
  } catch (err) {
    console.error("[smm] ensureCampaignForOrder failed:", err);
  }
}

/**
 * The second half of a renewal: the old month points forward, the team gets its new jobs, and the
 * tech side is told.
 *
 * The old month stays `active` until its own last day — renewing early must not hide the posts it
 * still owes — and `closeEndedMonthsOnOpen` files it as renewed once that day has passed.
 */
async function linkRenewal(prev: SmmCampaign, next: SmmCampaign, soldByName: string): Promise<void> {
  const today = isoDay(new Date());
  await mutateCampaign(prev.id, (c) => ({
    renewal: {
      ...(c.renewal || { state: "none" }),
      state: "won",
      at: Timestamp.now(),
      byName: soldByName,
      nextCampaignId: next.id,
    },
    ...(cyclePhase(c.cycle, today) === "ended" ? { status: "renewed" as const } : {}),
  }));

  // The renewal is set up by itself, so it takes a set-up month's deadline — its own last day — on
  // its order before any job is made, and every job copies it. Left with the sale form's promise of
  // a day or two, a renewed month's jobs read "23h 59m left" and were flagged overdue the next day.
  if (next.orderId) {
    await updateDoc(doc(db, "orders", next.orderId), { promise: monthPromise(next.cycle), updatedAt: serverTimestamp() })
      .catch((err) => console.warn("[smm] renewal deadline not set:", err));
  }

  // The same people, straight away. Whoever set the last month up is recorded as the assigner, so
  // completion still reports to the tech side and not to the salesperson who sold the renewal.
  let assigned: string[] = [];
  if (hasTeam(next.team)) {
    try {
      const { assignSmmMonth } = await import("@/services/smmAssign");
      const assignerUid = prev.setupByUid || (await fetchOrderTechAdmin(prev.orderId)) || next.soldBy;
      const result = await assignSmmMonth({
        campaignId: next.id,
        team: next.team,
        assigner: { uid: assignerUid, name: prev.setupByName && !prev.setupByName.startsWith("Renewal") ? prev.setupByName : "Renewal" },
        actor: null,
      });
      assigned = result.created.map((c) => c.name);
    } catch (err) {
      console.warn("[smm] renewal jobs not created:", err);
    }
  }

  const who = assigned.length > 0
    ? `Same team on it: ${assigned.join(", ")}.`
    : "It needs a team — open it and set it up.";
  const length = videosLine(next);
  for (const uid of await techSideUids()) {
    await sendNotification({
      userId: uid,
      type: "smm_renewed",
      title: "Social media month renewed",
      message: `${next.businessName || next.clientName} renewed for ${monthLabel(next.cycle.startDate)} (${next.packageLabel}${length ? ` · ${length}` : ""}) — sold by ${soldByName}. ${who}`,
      link: `/smm/${next.id}`,
      dedupeKey: `smm_renewed_${next.id}_${uid}`,
    }).catch(() => undefined);
  }
}

/**
 * Create a brand new month record for the next renewal period (2026-10-12).
 *
 * ── Architecture & Locking Guarantee ────────────────────────────────────────────────────────
 * Completed / historical months are LOCKED to preserve their complete history, dates,
 * assignments, content items, and work. When a client renews, we NEVER edit or overwrite
 * the completed month. Instead, this function creates a NEW month document for the next period,
 * carrying forward only the required configuration (business name, client details, package,
 * platforms, page links, clips per video, commitments, and team), and linking it to the previous
 * month as Month N+1.
 *
 * No sale stands behind it, so it is the main admin's and the tech admin's alone (owner, 2026-10-13 —
 * `assertMayCreateRenewalMonth`); the salesperson renews through the renewal sale.
 */
export async function createRenewalMonth(params: {
  previousCampaignId: string;
  actor: SmmActor;
  startDate?: string;
  endDate?: string;
}): Promise<{ newCampaignId: string }> {
  assertMayManageMonths();
  assertMayCreateRenewalMonth();
  const prev = await fetchCampaign(params.previousCampaignId);
  if (!prev || prev.status === "deleted" || prev.status === "removed") {
    throw new Error("This month no longer exists.");
  }

  // If already renewed with a live next campaign, return it instead of duplicating
  if (prev.renewal?.nextCampaignId) {
    const existingNext = await fetchCampaign(prev.renewal.nextCampaignId).catch(() => null);
    if (existingNext && existingNext.status !== "deleted" && existingNext.status !== "removed") {
      return { newCampaignId: existingNext.id };
    }
  }

  /*
    Starts on the old month's end date (its renewal day) — always, also when it is made late (owner,
    2026-10-15: nothing uses "today" as a month's start); the next month never shares a day with it. A
    later start is the caller's to give (`params.startDate`), never an earlier one.
  */
  const startDate = params.startDate || renewalStartDate(prev.cycle);
  if (startDate < prev.cycle.endDate) {
    throw new Error(`The next month can't start before ${shortDayLabel(prev.cycle.endDate)} — the month it renews runs until the day before.`);
  }
  // No end given: the client's billing day carries over a short month (2026-10-15, `nextCycleAfter`).
  const cycle = params.endDate ? monthCycle(startDate, params.endDate) : nextCycleAfter(prev.cycle, startDate);
  const team = carriedTeam(prev.team);
  const newRef = doc(collection(db, SMM_CAMPAIGNS));
  const newId = newRef.id;

  const commitments: Record<SmmContentKind, number> = {
    poster: Math.max(0, prev.commitments?.poster || 0),
    ai_ad: Math.max(0, prev.commitments?.ai_ad || 0),
    real_video: Math.max(0, prev.commitments?.real_video || 0),
  };

  const input: CreateCampaignInput = {
    orderId: newId,
    leadId: prev.leadId || "",
    saleItemKey: prev.saleItemKey || "",
    clientPhone: prev.clientPhone,
    clientPhoneId: prev.clientPhoneId,
    clientName: prev.clientName,
    businessName: prev.businessName || prev.clientName,
    packageKey: prev.packageKey,
    packageLabel: prev.packageLabel,
    amount: prev.amount || 0,
    soldBy: prev.soldBy || params.actor.uid,
    soldByName: prev.soldByName || params.actor.name,
    salesAdminId: prev.salesAdminId ?? null,
    platforms: cleanPlatforms(prev.platforms),
    commitments,
  };

  const newCampaign = prev.origin === "no_sale"
    ? buildNoSaleCampaign(newId, input, {
        startDate: cycle.startDate,
        endDate: cycle.endDate,
        anchorDay: cycle.anchorDay,
        clipsPerVideo: prev.clipsPerVideo,
        pageLinks: prev.pageLinks,
        team,
        renewalOf: prev,
      }, params.actor)
    : {
        ...buildSoldCampaign(input, {
          startDate: cycle.startDate,
          endDate: cycle.endDate,
          anchorDay: cycle.anchorDay,
          clipsPerVideo: prev.clipsPerVideo,
          pageLinks: prev.pageLinks,
          team,
          renewalOf: prev,
        }),
        id: newId,
        orderId: "",
        origin: prev.origin || "sale",
      };

  await setDoc(newRef, {
    ...clean({
      ...newCampaign,
      ...(hasTeam(team) ? { setupAt: Timestamp.now(), setupByName: `Renewal by ${params.actor.name}` } : {}),
    }),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  await linkRenewal(prev, { ...newCampaign, id: newId } as SmmCampaign, params.actor.name).catch((err) => {
    console.warn("[smm] could not link renewal:", err);
  });

  return { newCampaignId: newId };
}

/**
 * The sale that renewed `prev` was withdrawn — deleted by the salesperson, rejected or taken back by the
 * sales admin — and its month `goneId` went with it, so `prev` is no longer renewed (2026-10-05, owner:
 * a deleted renewal sale left the tech side reading "Renewed by Govardhan — the next month is set").
 * Called from `cancelOrderForSale` (through `setCampaignRemovedForOrders` / `deleteCampaignsForOrders`
 * with `saleWithdrawn`) and by the repair below — never for the tech side removing an order or deleting a
 * month while the sale stands: the client did renew, and un-renewing would invite a second renewal sale.
 * Rules in `utils/smmRenewalLink`. Inside a transaction, and only when `prev` still points at that
 * month, so a renewal recorded again since is never undone.
 *
 * The tech side was told "Social media month renewed" when the link was made, so they are told when it
 * is undone — except when an old link is only being repaired (`notify: false`). Never throws.
 */
export async function unlinkRenewal(prevId: string, goneId: string, opts: { notify?: boolean } = {}): Promise<boolean> {
  if (!prevId || !goneId) return false;
  try {
    const after = await mutateCampaign(prevId, (c) => {
      const patch = renewalUnlinkPatch(c, goneId);
      return patch ? { ...patch, renewal: { ...patch.renewal, at: Timestamp.now() } } : null;
    });
    if (!after) return false;
    if (opts.notify !== false) {
      const business = after.businessName || after.clientName || "A client";
      for (const uid of await techSideUids()) {
        await sendNotification({
          userId: uid,
          type: "smm_renewal_cancelled",
          title: "Social media renewal cancelled",
          message: `${business}'s next month was removed (its renewal sale was deleted or cancelled), so ${monthLabel(after.cycle.startDate)} is no longer renewed. ${after.soldByName || "The salesperson"} can renew it again.`,
          link: `/smm/${after.id}`,
          dedupeKey: `smm_unrenewed_${goneId}_${uid}`,
        }).catch(() => undefined);
      }
    }
    return true;
  } catch (err) {
    console.warn("[smm] could not unlink the renewal:", err);
    return false;
  }
}

/**
 * The month that renewed another has come back with its sale (re-approved, or its order restored), so
 * the month before is renewed again — quietly: the team still has its jobs, and the tech side was told
 * about this renewal the first time. A no-op when the link was never undone. Never throws.
 */
export async function relinkRenewal(month: Pick<SmmCampaign, "id" | "renewalOf" | "soldByName">): Promise<void> {
  if (!month.renewalOf) return;
  const today = isoDay(new Date());
  try {
    await mutateCampaign(month.renewalOf, (c) => {
      const patch = renewalRelinkPatch(c, month, today);
      return patch ? { ...patch, renewal: { ...patch.renewal, at: Timestamp.now() } } : null;
    });
  } catch (err) {
    console.warn("[smm] could not relink the renewal:", err);
  }
}

/** Links already checked this session — each dangling link costs one read, once. */
const checkedRenewalLinks = new Set<string>();

/** Tests only: forget the links checked so far, as a new session would. */
export function __resetRenewalLinkChecksForTests(): void {
  checkedRenewalLinks.clear();
}

/**
 * Was the sale behind a gone renewal month withdrawn — rather than the month or its order tidied off
 * the board by the tech side while the sale stands? Read from what `cancelOrderForSale` leaves behind:
 * an order it cancelled (the sale was deleted, rejected or taken back after work went out), or no order
 * at all and no such sale on the lead (deleted before anybody was on it). An order the tech side removed
 * is a `deleted` tombstone and a purged one's sale is still on the lead — both mean the client renewed.
 * A month with nothing sold behind it (no order, no lead) has nothing standing. Throws on a failed read.
 */
async function renewalSaleWithdrawn(nextId: string, next: SmmCampaign | null): Promise<boolean> {
  const orderId = next ? next.orderId : nextId;
  if (!orderId) return true;
  const orderSnap = await getDoc(doc(db, "orders", orderId));
  if (orderSnap.exists()) return (orderSnap.data() as Order).status === "cancelled";
  const leadId = next?.leadId || leadIdOfOrderId(orderId);
  if (!leadId) return true;
  const leadSnap = await getDoc(doc(db, "leads", leadId));
  if (!leadSnap.exists()) return true;
  const lead = leadSnap.data() as { saleItems?: SaleDetail[]; saleDetails?: SaleDetail | null };
  const items = lead.saleItems || (lead.saleDetails ? [lead.saleDetails] : []);
  const { orderDocId } = await import("@/services/orders");
  return !items.some((it, i) => orderDocId(leadId, it, i) === orderId && it.verificationStatus !== "rejected");
}

/**
 * Repair months still marked renewed although their renewal sale was withdrawn — links broken before
 * 2026-10-05, when deleting a renewal sale did not undo them. Runs when a list or a month page opens (no
 * scheduler on this stack). Only a link to a month `list` does not hold alive is checked: the next month
 * (one read) and, when it is gone, what is left of its sale (`renewalSaleWithdrawn`, one or two reads) —
 * once per link per session. A next month taken off the board while its sale stands keeps the month
 * renewed. Returns how many it repaired. Never throws.
 */
export async function healRenewalLinksOnOpen(list: SmmCampaign[]): Promise<number> {
  const alive = new Set(list.filter((c) => !isGoneMonth(c)).map((c) => c.id));
  // Only months the viewer may change: the view-only Social Media Team Lead's board holds every month,
  // and a repair is still a write (2026-10-12). Everybody else's list is theirs to repair, as before.
  const mine = list.filter(mayChangeMonth);
  let healed = 0;
  for (const { monthId, nextId } of renewalLinksToCheck(mine, alive)) {
    const key = `${monthId}>${nextId}`;
    if (checkedRenewalLinks.has(key)) continue;
    checkedRenewalLinks.add(key);
    try {
      const next = await fetchCampaign(nextId);
      if (!isGoneMonth(next)) continue;
      if (!(await renewalSaleWithdrawn(nextId, next))) continue;
      if (await unlinkRenewal(monthId, nextId, { notify: false })) healed += 1;
    } catch {
      // A failed read proves nothing about the link — leave it, and try again next session.
      checkedRenewalLinks.delete(key);
    }
  }
  return healed;
}

/**
 * Join two of a client's months that were recorded apart: `next` becomes the renewal of `prev` (2026-12-22).
 * Links only — no dates, posts, team, jobs or money are touched. Both are re-read in one transaction and nothing is
 * written when either is gone or already linked. The months after `next` are numbered on. Returns whether it joined.
 */
export async function joinAsRenewal(prevId: string, nextId: string, byName: string): Promise<boolean> {
  const today = isoDay(new Date());
  const joined = await runTransaction(db, async (tx) => {
    const [a, b] = [await tx.get(campaignRef(prevId)), await tx.get(campaignRef(nextId))];
    if (!a.exists() || !b.exists()) return null;
    const prev = { ...(a.data() as SmmCampaign), id: a.id };
    const next = { ...(b.data() as SmmCampaign), id: b.id };
    if (isGoneMonth(prev) || isGoneMonth(next) || next.renewalOf || prev.renewal?.nextCampaignId) return null;
    if (prev.cycle.startDate >= next.cycle.startDate) return null;
    assertMayChangeMonth(prev);
    assertMayChangeMonth(next);
    const monthNumber = (prev.monthNumber || 1) + 1;
    tx.update(campaignRef(prevId), {
      renewal: { state: "won", at: Timestamp.now(), byName: next.soldByName || byName, note: null, nextCampaignId: nextId },
      ...(prev.status === "active" && cyclePhase(prev.cycle, today) === "ended" ? { status: "renewed" } : {}),
      updatedAt: serverTimestamp(),
    });
    tx.update(campaignRef(nextId), {
      renewalOf: prevId, monthNumber, separateBusiness: false,
      ...(!next.pageLinks && prev.pageLinks ? { pageLinks: prev.pageLinks } : {}),
      updatedAt: serverTimestamp(),
    });
    return { after: next.renewal?.nextCampaignId || "", monthNumber };
  });
  if (!joined) return false;
  const seen = new Set([prevId, nextId]);
  let id = joined.after;
  for (let n = joined.monthNumber + 1; id && !seen.has(id); n += 1) {
    seen.add(id);
    const month = await fetchCampaign(id).catch(() => null);
    if (!month || isGoneMonth(month)) break;
    if (month.monthNumber !== n) await updateDoc(campaignRef(id), { monthNumber: n, updatedAt: serverTimestamp() }).catch(() => undefined);
    id = month.renewal?.nextCampaignId || "";
  }
  return true;
}

/**
 * Join the months already split into two cards (2026-12-22) — on board open, from the months in hand (no read when
 * there is none to join). Only the certain ones (`smmRun.splitMonths().join`); the rest are asked on the board.
 * Never throws; returns how many it joined.
 */
export async function joinSplitMonthsOnOpen(list: SmmCampaign[]): Promise<number> {
  let joined = 0;
  for (const { prev, next } of splitMonths(list.filter(mayChangeMonth)).join) {
    try {
      if (await joinAsRenewal(prev.id, next.id, next.soldByName)) joined += 1;
    } catch (err) {
      console.warn("[smm] could not join", prev.id, next.id, err);
    }
  }
  return joined;
}

/** "Different business" on the board: this month is not a renewal of the number's other one. */
export async function markSeparateBusiness(campaignId: string): Promise<void> {
  await mutateCampaign(campaignId, () => ({ separateBusiness: true }));
}

/** Who set the last month up, read off its order when the month itself predates `setupByUid`. */
async function fetchOrderTechAdmin(orderId: string | null | undefined): Promise<string | null> {
  if (!orderId) return null;
  try {
    const snap = await getDoc(doc(db, "orders", orderId));
    return snap.exists() ? ((snap.data() as Order).techAdminId || null) : null;
  } catch {
    return null;
  }
}

/** Every active tech admin and tech team leader — the people a renewal or a new month is announced to. */
async function techSideUids(): Promise<string[]> {
  try {
    const snap = await getDocs(query(collection(db, "users"), where("role", "in", ["tech_admin", "tech_team_leader"])));
    return snap.docs.filter((d) => (d.data() as AppUser).isActive !== false).map((d) => d.id);
  } catch (err) {
    console.warn("[smm] tech side lookup failed:", err);
    return [];
  }
}

/**
 * The campaign a sold month should have, built from the sale itself.
 *
 * Lives here rather than in `services/orders` so the shape of a campaign is decided in one file.
 * The sale carries the add-on count and the committed accounts under `smm`; a sale recorded before
 * that section existed falls back to the package's own quota and platforms, which is exactly what
 * those months were sold as. The month starts on the sale's "Month starts on" (2026-10-15); a sale
 * recorded before that field carries the day it was made (`soldOn`) for a first month, and a renewal
 * follows on from the month it renews (`ensureCampaignForOrder`).
 */
export function campaignInputFromSale(params: {
  order: { id: string; leadId: string; saleItemKey: string; clientPhone: string; clientPhoneId: string; clientName?: string; businessName: string; soldBy: string; salesAdminId?: string | null };
  item: SaleDetail;
  soldByName: string;
}): CreateCampaignInput {
  const { order, item, soldByName } = params;
  const sold = item.smm;
  const addOns = sold?.addOns ?? { realVideos: 0 };
  return {
    orderId: order.id,
    leadId: order.leadId,
    saleItemKey: order.saleItemKey,
    clientPhone: order.clientPhone,
    clientPhoneId: order.clientPhoneId,
    clientName: order.clientName || order.businessName,
    businessName: order.businessName,
    packageKey: item.packageKey || "",
    packageLabel: item.packageKey || "Custom month",
    amount: item.amount || 0,
    platforms: sold?.platforms?.length ? sold.platforms : platformsForPackage(item.packageKey),
    commitments: sold?.commitments ?? commitmentsForPackage(item.packageKey, addOns),
    soldBy: order.soldBy,
    soldByName,
    salesAdminId: order.salesAdminId ?? null,
    // The sale's "Month starts on" (2026-10-15); a sale without one starts by the rules in
    // `ensureCampaignForOrder` — a renewal on the old end date, a first month on the day it was sold.
    ...(sold?.startDate && dayToDate(sold.startDate) ? { startDate: sold.startDate } : {}),
    soldOn: saleDay(item, isoDay(new Date())),
    clipsPerVideo: sold?.clipsPerVideo ?? null,
    renewalOf: sold?.renewalOf ?? null,
    ...(sold?.separateBusiness ? { separateBusiness: true } : {}),
  };
}

/* ── Reading ────────────────────────────────────────────────────────────────────────────────── */

/** A Firestore snapshot of a campaign, whichever flavour of snapshot it is. */
type CampaignSnap = { id: string; data: () => unknown };

const fromSnap = (d: CampaignSnap): SmmCampaign => ({ ...(d.data() as SmmCampaign), id: d.id });

/** The campaigns one person is on — their own sales, and the months they were given. */
export function watchMyCampaigns(uid: string, cb: (list: SmmCampaign[]) => void): () => void {
  return onSnapshot(
    query(collection(db, SMM_CAMPAIGNS), where("watchers", "array-contains", uid)),
    (snap) => cb(snap.docs.map(fromSnap)),
    (err) => { console.error("[smm] watchMyCampaigns:", err); cb([]); },
  );
}

/**
 * The months one person is on, read once — for the twice-a-day status check (2026-10-05), which only
 * needs to know whether there is anything to ask about before it opens (and listens live only while
 * open). The same scoped query as `watchMyCampaigns`.
 */
export async function fetchMyCampaigns(uid: string): Promise<SmmCampaign[]> {
  if (!uid) return [];
  const snap = await getDocs(query(collection(db, SMM_CAMPAIGNS), where("watchers", "array-contains", uid)));
  return snap.docs.map((d) => fromSnap(d as CampaignSnap));
}

/**
 * Every month still running, for the people who oversee them.
 *
 * Filtered to `active` rather than read whole: a finished month is history and belongs on the
 * campaign's own page, not in a live listener that grows for ever on a free-tier quota.
 */
export function watchActiveCampaigns(cb: (list: SmmCampaign[]) => void): () => void {
  return onSnapshot(
    query(collection(db, SMM_CAMPAIGNS), where("status", "==", "active")),
    (snap) => cb(snap.docs.map(fromSnap)),
    (err) => { console.error("[smm] watchActiveCampaigns:", err); cb([]); },
  );
}

export function watchCampaign(id: string, cb: (c: SmmCampaign | null) => void): () => void {
  return onSnapshot(
    campaignRef(id),
    (snap) => cb(snap.exists() ? fromSnap(snap as CampaignSnap) : null),
    (err) => { console.error("[smm] watchCampaign:", err); cb(null); },
  );
}

export async function fetchCampaign(id: string): Promise<SmmCampaign | null> {
  const snap = await getDoc(campaignRef(id));
  return snap.exists() ? fromSnap(snap as CampaignSnap) : null;
}

/* ── Who may write: the view-only Social Media Team Lead (2026-10-12) ────────────────────────── */

/** A write the signed-in Social Media Team Lead may not make — said in a sentence the screen can show. */
export class SmmViewOnlyError extends Error {
  constructor(message: string = SMM_VIEW_ONLY_MESSAGE) {
    super(message);
    this.name = "SmmViewOnlyError";
  }
}

/**
 * The signed-in person when they are the view-only Social Media Team Lead (`isViewOnlySmmLead`), else
 * null — and null for every other role, so nothing below changes anything for anybody else.
 *
 * ── Why the services ask who is signed in ───────────────────────────────────────────────────────
 * The owner made the lead view-only on every month she is not on (2026-10-12: "at both UI and backend /
 * security level"). The screens hide what she may not press, but a screen is the thing most likely to
 * change in a hurry (see setItemStatus), and before this only one write — a post's stage — asked at
 * all. So every write to a month asks here too: `mutateCampaign` against the month AS THE DATABASE
 * HOLDS IT inside its transaction (a screen that missed her being put on or taken off cannot decide
 * it), and the few writers that go round it (delete, undo, a new month, setup, assigning, moving
 * pieces, renaming). It is the same question as the Firestore rule in docs/firestore-rules.md — the
 * real boundary once published — and reads the person the same way the rule reads `request.auth`:
 * the live `users/{uid}` document useAuth keeps in the auth store. Nobody signed in (a script, a
 * test) has nothing to check.
 */
function signedInViewOnlyLead() {
  const user = useAuthStore.getState().user;
  return user && isViewOnlySmmLead(user) ? user : null;
}

/** Whether the signed-in person may change this month — the sweeps use it to leave alone what they may not touch. */
export function mayChangeMonth(month: Pick<SmmCampaign, "watchers" | "soldBy" | "team">): boolean {
  const lead = signedInViewOnlyLead();
  return !lead || canEditCampaign(month, lead);
}

/** Throws `SmmViewOnlyError` when the signed-in lead reaches for a month somebody else works. */
export function assertMayChangeMonth(month: Pick<SmmCampaign, "watchers" | "soldBy" | "team">): void {
  if (!mayChangeMonth(month)) throw new SmmViewOnlyError();
}

/**
 * Throws `SmmViewOnlyError` for the signed-in lead on any MANAGING write — adding, deleting or
 * restoring a month, setting one up, putting people on it, renaming it, moving its pieces — even on a
 * month she is on: a member on a month does none of these either, and each one hands out or takes
 * away other people's work.
 */
export function assertMayManageMonths(): void {
  if (signedInViewOnlyLead()) {
    throw new SmmViewOnlyError("View only — the Social Media Team Lead can't add, set up, assign or delete months. The tech admin or a team leader does that.");
  }
}

/** What anyone but the main admin and the tech admin is told when they reach for "Create next renewal". */
export const SMM_CREATE_RENEWAL_ADMIN_ONLY =
  "Only the main admin or the tech admin can create the next month directly. The salesperson renews it by recording the renewal sale.";

/**
 * "Create next renewal" is the main admin's and the tech admin's alone (owner, 2026-10-13 —
 * `canAdminRenewSmm`; the team leader had it from 2026-10-12). Asked of whoever is signed in, as
 * `assertMayManageMonths` is, so a screen that still offered the button cannot make the month. The
 * view-only lead is refused by `assertMayManageMonths` first, with her own sentence. Nobody signed in (a
 * script, a test) has nothing to check.
 */
function assertMayCreateRenewalMonth(): void {
  const user = useAuthStore.getState().user;
  if (user && !canAdminRenewSmm(user)) throw new Error(SMM_CREATE_RENEWAL_ADMIN_ONLY);
}

/* ── The one way in ─────────────────────────────────────────────────────────────────────────── */

/*
  Two small stamps the board's own buttons leave on a piece (kept from the removed Delivery Control, 2026-12-19:
  `startedAt` / `madeAt` / `revisions` are read by the month's report and older data already carries them).
*/
const STAGE_RANK: Record<string, number> = { planned: 0, in_progress: 1, awaiting_approval: 2, changes_requested: 2, approved: 3, scheduled: 4, posted: 5 };

/** `startedAt` the first time a piece leaves "Planned", `madeAt` the first time it is sent to the client (ms, never overwritten). */
function statusStamps(item: object, status: string, now: number): { startedAt?: number; madeAt?: number } {
  const it = item as { startedAt?: number | null; madeAt?: number | null };
  const out: { startedAt?: number; madeAt?: number } = {};
  const rank = STAGE_RANK[status] ?? 0;
  if (rank >= 1 && it.startedAt == null) out.startedAt = now;
  if (rank >= 2 && it.madeAt == null) out.madeAt = now;
  return out;
}

/** A client asking for changes is one more revision. */
function revisionStamp(item: object, approved: boolean): { revisions?: number } {
  return approved ? {} : { revisions: (Number((item as { revisions?: number }).revisions) || 0) + 1 };
}

/**
 * Read, change, write — atomically, and then make the order agree.
 *
 * `apply` receives the campaign as it is in the database at this instant, not as the screen last
 * saw it, which is what makes two people editing two different posts safe. Returning `null` aborts
 * without a write, so a no-op (ticking a box that is already ticked) costs nothing. The view-only
 * Social Media Team Lead is refused here on a month she is not on (2026-10-12, `assertMayChangeMonth`).
 * Exported for SMM Delivery Control (2026-10-15, `services/smmDelivery`): its answers are item changes
 * like any other, so they go through this one transaction rather than a second copy of it.
 */
export async function mutateCampaign(
  id: string,
  apply: (current: SmmCampaign) => Partial<SmmCampaign> | null,
): Promise<SmmCampaign | null> {
  const ref = campaignRef(id);
  const next = await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error("This campaign no longer exists.");
    const current = { ...(snap.data() as SmmCampaign), id: snap.id };
    assertMayChangeMonth(current);
    const patch = apply(current);
    if (!patch) return null;
    tx.update(ref, { ...clean(patch), updatedAt: serverTimestamp() });
    return { ...current, ...patch } as SmmCampaign;
  });

  if (next) await syncOrderProgress(next).catch(() => { /* the plan is saved either way */ });
  return next;
}

/** Replace one item by id, leaving every other item exactly as the database had it. */
function withItem(campaign: SmmCampaign, itemId: string, change: (item: SmmContentItem) => SmmContentItem) {
  let found = false;
  const items = campaign.items.map((it) => {
    if (it.id !== itemId) return it;
    found = true;
    return { ...change(it), updatedAt: Timestamp.now() };
  });
  return found ? items : null;
}

/* ── The order's counters ───────────────────────────────────────────────────────────────────── */

/**
 * Write the month's real state onto the order everybody else reads.
 *
 * `derived: true` is what tells `OrderProgressPanel` to stop offering its number boxes: two places
 * to type the same count is two places for it to be wrong, and this one is computed from the plan
 * rather than remembered.
 */
export async function syncOrderProgress(campaign: SmmCampaign): Promise<void> {
  // A directly-added month has no order behind it, so there is nothing to write back to. Not an
  // error — see `SmmOrigin`.
  if (!campaign.orderId) return;
  const ref = doc(db, "orders", campaign.orderId);
  const snap = await getDoc(ref);
  if (!snap.exists()) return;
  const order = snap.data() as Order;

  const progress: OrderProgress = {
    kind: "smm",
    targets: targetsFromCommitments(campaign.commitments),
    done: derivedProgressCounts(campaign),
    tracks: order.progress?.tracks || {},
    completedTracks: order.progress?.completedTracks || [],
    log: order.progress?.log || [],
    completedAt: order.progress?.completedAt ?? null,
    derived: true,
  };

  await updateDoc(ref, { progress: clean(progress), updatedAt: serverTimestamp() });
}

/* ── Content ────────────────────────────────────────────────────────────────────────────────── */

export async function updateItem(
  campaignId: string,
  itemId: string,
  patch: Partial<SmmContentItem>,
): Promise<void> {
  await mutateCampaign(campaignId, (c) => {
    const items = withItem(c, itemId, (it) => ({ ...it, ...patch }));
    return items ? { items } : null;
  });
}

/**
 * Move one piece of content along.
 *
 * ── The rule this enforces ────────────────────────────────────────────────────────────────────
 * *We do not post anything the client has not approved.* That is a business rule, so it is a
 * guard, not a convention: scheduling or posting without a recorded approval throws, and the caller
 * gets a sentence it can show. The UI does not offer those buttons either — but the UI is the thing
 * most likely to be changed by somebody in a hurry, which is exactly why the rule does not live
 * only there.
 */
export async function setItemStatus(
  campaignId: string,
  itemId: string,
  status: SmmItemStatus,
  actor: SmmActor,
): Promise<void> {
  await mutateCampaign(campaignId, (c) => {
    const item = c.items.find((i) => i.id === itemId);
    if (!item) return null;
    if (item.status === status) return null;
    // The view-only Social Media Team Lead on a month she is not on is refused by mutateCampaign itself
    // (2026-10-12), for this write and every other one.

    if (POSTABLE_STATUSES.includes(status) && !canPublish(item, c)) {
      throw new Error("The client has not approved this yet. Record their approval first.");
    }
    /*
      A history month's post is past work being written down (canPublish). Its upload date is the only
      record of WHEN it went up — `postedAt` below is today, the day somebody filled it in — so without
      one the calendar would put a post from August on today's page.
    */
    if (status === "posted" && c.history && !item.uploadDate) {
      throw new Error("Give it the day it went up first — the calendar shows it on that day.");
    }

    const items = withItem(c, itemId, (it) => ({
      ...it,
      // SMM Delivery Control (2026-10-15): the first time a piece is started / sent, stamped once (ms).
      ...statusStamps(it, status, Date.now()),
      status,
      postedAt: status === "posted" ? Timestamp.now() : it.postedAt ?? null,
      publisherUid: status === "posted" ? it.publisherUid || actor.uid : it.publisherUid ?? null,
      publisherName: status === "posted" ? it.publisherName || actor.name : it.publisherName ?? null,
    }));
    return items ? { items } : null;
  });
}

/**
 * Add a piece of content to the plan.
 *
 * `extra` is the one that matters. Work done beyond the package used to happen, get delivered, and
 * be forgotten by the time anybody could charge for it — so the moment one is recorded, the sales
 * member who sold the month is told by name what was made and for whom. They then either collect
 * for it or decide out loud to give it away, and either way it appears in the monthly report.
 */
export async function addItem(
  campaignId: string,
  input: {
    kind: SmmContentKind; title?: string; uploadDate?: string | null; uploadTime?: string | null; platforms?: SmmPlatform[];
    extra?: boolean; notes?: string | null;
    /** What the extra work is, and a video's length (2026-10-01) — the kind and title follow from it. */
    extraType?: SmmExtraWorkType | null; extraDuration?: string | null;
  },
  actor: SmmActor,
): Promise<void> {
  const typeInfo = input.extra && input.extraType ? extraWorkTypeInfo(input.extraType) : null;
  const duration = typeInfo?.video ? normaliseDuration(input.extraDuration) : "";
  const kind = typeInfo ? typeInfo.kind : input.kind;
  const created = await mutateCampaign(campaignId, (c) => {
    const item: SmmContentItem = {
      ...blankItem(kind, input.platforms?.length ? input.platforms : c.platforms, !!input.extra),
      ...(typeInfo ? { extraType: input.extraType, extraDuration: duration || null } : {}),
      title: input.title?.trim() || (typeInfo ? extraWorkTitle(input.extraType!, duration) : ""),
      uploadDate: input.uploadDate ?? null,
      uploadTime: input.uploadTime ?? null,
      notes: input.notes ?? null,
      makerUid: c.team.creator?.uid ?? null,
      makerName: c.team.creator?.name ?? null,
      publisherUid: c.team.publisher?.uid ?? null,
      publisherName: c.team.publisher?.name ?? null,
      createdAt: Timestamp.now(),
    };
    return { items: [...c.items, item] };
  });

  if (created && input.extra) {
    const item = created.items[created.items.length - 1];
    await notifySellerOfExtraWork(created, item, actor).catch(() => { /* the work is recorded either way */ });
  }
}

export async function removeItem(campaignId: string, itemId: string): Promise<void> {
  await mutateCampaign(campaignId, (c) => {
    const items = c.items.filter((i) => i.id !== itemId);
    return items.length === c.items.length ? null : { items };
  });
}

/** Add several blank rows at once — a leader planning next week does not want a dialog per post. */
export async function addItems(
  campaignId: string,
  kind: SmmContentKind,
  count: number,
  extra: boolean,
): Promise<void> {
  const n = Math.max(1, Math.min(30, Math.floor(count) || 1));
  await mutateCampaign(campaignId, (c) => ({
    items: [
      ...c.items,
      ...Array.from({ length: n }, () => ({
        ...blankItem(kind, c.platforms, extra),
        makerUid: c.team.creator?.uid ?? null,
        makerName: c.team.creator?.name ?? null,
        publisherUid: c.team.publisher?.uid ?? null,
        publisherName: c.team.publisher?.name ?? null,
        createdAt: Timestamp.now(),
      })),
    ],
  }));
}

/* ── Approvals ──────────────────────────────────────────────────────────────────────────────── */

/** Sent to the client. The clock on their answer starts here, and it is what the report counts. */
export async function requestApproval(campaignId: string, itemId: string): Promise<void> {
  await mutateCampaign(campaignId, (c) => {
    const items = withItem(c, itemId, (it) => ({
      ...it,
      ...statusStamps(it, "awaiting_approval", Date.now()),
      status: "awaiting_approval" as SmmItemStatus,
      approval: {
        ...it.approval,
        state: "waiting",
        askedAt: it.approval?.askedAt || Timestamp.now(),
        respondedAt: null,
      },
    }));
    return items ? { items } : null;
  });
}

/** They answered. Recorded against a name, because an approval nobody signed for is hearsay. */
export async function recordApproval(
  campaignId: string,
  itemId: string,
  outcome: { approved: boolean; note?: string | null },
  actor: SmmActor,
): Promise<void> {
  const next = await mutateCampaign(campaignId, (c) => {
    const items = withItem(c, itemId, (it) => ({
      ...it,
      // SMM Delivery Control (2026-10-15): changes asked = one more revision (the 3rd warns the salesperson).
      ...revisionStamp(it, outcome.approved),
      status: (outcome.approved ? "approved" : "changes_requested") as SmmItemStatus,
      approval: {
        ...it.approval,
        state: outcome.approved ? "approved" : "changes",
        askedAt: it.approval?.askedAt || Timestamp.now(),
        respondedAt: Timestamp.now(),
        note: outcome.note ?? null,
        byName: actor.name,
      },
    }));
    return items ? { items } : null;
  });

  // Whoever has to act on it next — the maker on a change, the publisher on a yes.
  if (!next) return;
  const item = next.items.find((i) => i.id === itemId);
  if (!item) return;
  const target = outcome.approved ? item.publisherUid : item.makerUid;
  if (!target || target === actor.uid) return;
  await sendNotification({
    userId: target,
    type: outcome.approved ? "smm_approved" : "smm_changes",
    title: outcome.approved ? "Client approved" : "Client asked for changes",
    message: `${next.businessName} — ${item.title?.trim() || "untitled"}${outcome.note ? `: ${outcome.note}` : ""}`,
    link: `/smm/${campaignId}`,
    dedupeKey: `smm_approval_${itemId}_${outcome.approved ? "yes" : "no"}_${target}`,
  }).catch(() => { /* the decision is recorded either way */ });
}

/** One more follow-up on a client who has gone quiet. Each is a day the month did not move. */
export async function addApprovalChase(
  campaignId: string,
  itemId: string,
  actor: SmmActor,
  via?: string,
): Promise<void> {
  await mutateCampaign(campaignId, (c) => {
    const items = withItem(c, itemId, (it) => ({
      ...it,
      approval: {
        ...it.approval,
        state: it.approval?.state === "not_sent" ? "waiting" : it.approval.state,
        askedAt: it.approval?.askedAt || Timestamp.now(),
        chases: [...(it.approval?.chases || []), { at: Timestamp.now(), byName: actor.name, via: via ?? null }],
      },
    }));
    return items ? { items } : null;
  });
}

/* ── Team ───────────────────────────────────────────────────────────────────────────────────── */

/**
 * Who is on the month.
 *
 * Existing items keep whoever they already had — a leader adding a junior halfway through the month
 * must not silently reassign the six posts somebody else has already half-built. Only items with
 * nobody on them inherit the new seat holder.
 */
export async function setCampaignTeam(campaignId: string, team: SmmTeam): Promise<void> {
  assertMayManageMonths();
  await mutateCampaign(campaignId, (c) => ({
    team,
    watchers: smmWatchers(team, c.soldBy),
    items: c.items.map((it) => ({
      ...it,
      makerUid: it.makerUid || team.creator?.uid || null,
      makerName: it.makerName || team.creator?.name || null,
      publisherUid: it.publisherUid || team.publisher?.uid || null,
      publisherName: it.publisherName || team.publisher?.name || null,
    })),
  }));
}

/** Put one post on one person — the split that a table row actually needs. */
export async function assignItem(
  campaignId: string,
  itemId: string,
  seat: "maker" | "publisher",
  member: { uid: string; name: string } | null,
): Promise<void> {
  await mutateCampaign(campaignId, (c) => {
    const items = withItem(c, itemId, (it) => (seat === "maker"
      ? { ...it, makerUid: member?.uid ?? null, makerName: member?.name ?? null }
      : { ...it, publisherUid: member?.uid ?? null, publisherName: member?.name ?? null }));
    return items ? { items } : null;
  });
}

/* ── Ads ────────────────────────────────────────────────────────────────────────────────────── */

export async function addAdRun(
  campaignId: string,
  input: { name: string; scope: SmmAdRun["scope"]; startDate: string; days: number; dailyBudget: number },
): Promise<void> {
  await mutateCampaign(campaignId, (c) => ({
    ads: [...c.ads, {
      id: newItemId("ad"),
      name: input.name,
      scope: input.scope,
      startDate: input.startDate,
      days: Math.max(1, Math.floor(input.days) || 1),
      dailyBudget: Math.max(0, Math.round(input.dailyBudget) || 0),
      budgetByDay: {},
      status: "planned" as const,
      reports: [],
      createdAt: Timestamp.now(),
    }],
  }));
}

export async function updateAdRun(campaignId: string, runId: string, patch: Partial<SmmAdRun>): Promise<void> {
  await mutateCampaign(campaignId, (c) => {
    let found = false;
    const ads = c.ads.map((r) => {
      if (r.id !== runId) return r;
      found = true;
      return { ...r, ...patch, updatedAt: Timestamp.now() };
    });
    return found ? { ads } : null;
  });
}

export async function removeAdRun(campaignId: string, runId: string): Promise<void> {
  await mutateCampaign(campaignId, (c) => {
    const ads = c.ads.filter((r) => r.id !== runId);
    return ads.length === c.ads.length ? null : { ads };
  });
}

/**
 * Change what one day is budgeted at, leaving the agreed daily figure alone.
 *
 * Clients raise it on a Saturday and drop it on a Monday, and the agreed number is still the agreed
 * number — that is why the override is a separate map rather than an edit to `dailyBudget`. Setting
 * a day back to the agreed figure removes its override rather than storing a duplicate.
 */
export async function setDayBudget(campaignId: string, runId: string, day: string, amount: number | null): Promise<void> {
  await mutateCampaign(campaignId, (c) => {
    const run = c.ads.find((r) => r.id === runId);
    if (!run) return null;
    const next = { ...(run.budgetByDay || {}) };
    if (amount === null || amount === run.dailyBudget) delete next[day];
    else next[day] = Math.max(0, Math.round(amount));
    return { ads: c.ads.map((r) => (r.id === runId ? { ...r, budgetByDay: next, updatedAt: Timestamp.now() } : r)) };
  });
}

/**
 * One day's results, entered or corrected.
 *
 * Keyed on the date, so re-entering a day fixes it rather than double-counting it — which matters,
 * because the commonest reason to open this dialog twice is that the first reading of a dashboard
 * screenshot was wrong.
 */
export async function saveAdDayReport(
  campaignId: string,
  runId: string,
  report: Omit<SmmAdDayReport, "at"> & { at?: unknown },
): Promise<void> {
  await mutateCampaign(campaignId, (c) => {
    const run = c.ads.find((r) => r.id === runId);
    if (!run) return null;
    const entry: SmmAdDayReport = { ...report, at: Timestamp.now() } as SmmAdDayReport;
    const reports = [...(run.reports || []).filter((r) => r.date !== report.date), entry]
      .sort((a, b) => (a.date < b.date ? -1 : 1));
    return { ads: c.ads.map((r) => (r.id === runId ? { ...r, reports, updatedAt: Timestamp.now() } : r)) };
  });
}

export async function removeAdDayReport(campaignId: string, runId: string, date: string): Promise<void> {
  await mutateCampaign(campaignId, (c) => {
    const run = c.ads.find((r) => r.id === runId);
    if (!run) return null;
    const reports = (run.reports || []).filter((r) => r.date !== date);
    return { ads: c.ads.map((r) => (r.id === runId ? { ...r, reports } : r)) };
  });
}

/* ── The client's ad money ──────────────────────────────────────────────────────────────────── */

/**
 * Record ad money the client has put behind the campaign.
 *
 * `atMs` is passed rather than assumed, because clients pay on a Sunday and it gets written down on
 * a Monday — and the day the money moved is the day the report has to agree with. It defaults to
 * now, which is the common case.
 */
export async function addBudgetPayment(
  campaignId: string,
  input: {
    amount: number;
    route?: SmmPaymentRoute;
    method?: string | null;
    note?: string | null;
    clientProofUrl?: string | null;
    metaProofUrl?: string | null;
    /** Epoch ms the money actually moved. Defaults to now. */
    atMs?: number | null;
  },
  actor: SmmActor,
): Promise<void> {
  const route: SmmPaymentRoute = input.route === "via_us" ? "via_us" : "direct";
  await mutateCampaign(campaignId, (c) => ({
    budgetPayments: [...c.budgetPayments, {
      id: newItemId("pay"),
      amount: Math.max(0, Math.round(input.amount) || 0),
      at: input.atMs ? Timestamp.fromMillis(input.atMs) : Timestamp.now(),
      method: input.method ?? null,
      note: input.note ?? null,
      route,
      clientProofUrl: input.clientProofUrl ?? null,
      // A direct payment never has a second leg: the client paid Meta, we were not involved.
      metaProofUrl: route === "via_us" ? (input.metaProofUrl ?? null) : null,
      byName: actor.name,
    } as SmmBudgetPayment],
  }));
}

/**
 * Prove that money the client paid US actually reached the ad account.
 *
 * Separate from recording the payment because the two legs genuinely happen at different times —
 * the client pays in the evening, somebody funds the account the next morning — and the gap between
 * them is exactly what `budgetLedger.heldByUs` is counting.
 */
export async function attachMetaProof(
  campaignId: string,
  paymentId: string,
  metaProofUrl: string | null,
): Promise<void> {
  await mutateCampaign(campaignId, (c) => {
    let found = false;
    const budgetPayments = c.budgetPayments.map((p) => {
      if (p.id !== paymentId) return p;
      found = true;
      return { ...p, metaProofUrl: metaProofUrl || null };
    });
    return found ? { budgetPayments } : null;
  });
}

export async function removeBudgetPayment(campaignId: string, paymentId: string): Promise<void> {
  await mutateCampaign(campaignId, (c) => {
    const budgetPayments = c.budgetPayments.filter((p) => p.id !== paymentId);
    return budgetPayments.length === c.budgetPayments.length ? null : { budgetPayments };
  });
}

/* ── Extra work, settled ────────────────────────────────────────────────────────────────────── */

export async function setExtraCharge(
  campaignId: string,
  itemId: string,
  charge: "billed" | "free" | "unbilled",
  amount?: number | null,
): Promise<void> {
  await mutateCampaign(campaignId, (c) => {
    const items = withItem(c, itemId, (it) => ({
      ...it,
      extraCharge: charge,
      extraAmount: charge === "billed" ? Math.max(0, Math.round(Number(amount) || 0)) : null,
    }));
    return items ? { items } : null;
  });
}

async function notifySellerOfExtraWork(campaign: SmmCampaign, item: SmmContentItem, actor: SmmActor): Promise<void> {
  if (!campaign.soldBy || campaign.soldBy === actor.uid) return;
  await sendNotification({
    userId: campaign.soldBy,
    type: "smm_extra_work",
    title: "Extra work done for your client",
    message: `${campaign.businessName}: ${item.title?.trim() || "an extra item"} — beyond the committed package. Collect for it, or mark it free.`,
    link: `/smm/${campaign.id}`,
    dedupeKey: `smm_extra_${item.id}_${campaign.soldBy}`,
  });
}

/* ── Cycle, renewal, closing the month ──────────────────────────────────────────────────────── */

/* ── A month's dates: one guarded way to change them (2026-10-15) ─────────────────────────────── */

/**
 * A change of a month's dates refused by the dates check (`utils/smmMonthDates.monthDatesCheck`) — it
 * overlaps another month of the client, the month is locked, or posts would fall outside the new dates
 * without the person having said so. Carries the verdict, so a screen can list those posts and ask.
 */
export class SmmMonthDatesError extends Error {
  constructor(readonly verdict: MonthDatesVerdict) {
    super(verdict.problem);
    this.name = "SmmMonthDatesError";
  }
}

/** What a date change carries past the check. */
export interface MonthDatesGuard {
  /**
   * The pieces the person agreed to leave outside the new dates — by id, exactly the list the screen
   * showed, so a piece dated outside since then is asked about again rather than slipping through.
   */
  confirmedOutside?: readonly string[] | null;
  /** The client's months when the caller has just read them (`fetchClientMonths`) — else read here. */
  clientMonths?: SmmCampaign[];
}

/**
 * The one service guard on a month's dates: `monthDatesCheck` against the month as given (as stored —
 * inside the write's transaction where there is one) and the client's other months. Throws
 * `SmmMonthDatesError`; returns the verdict when the dates may be saved.
 *
 * ── Why the client's months are read before the transaction ───────────────────────────────────────
 * A Firestore transaction in the browser reads documents, not queries, so the client's months (one
 * equality query, `fetchClientMonths`) are read just before it. The month itself — its dates and its
 * posts — is read inside it, which is what changes under a person's hands.
 */
export function assertMonthDates(
  month: Parameters<typeof monthDatesCheck>[0]["month"],
  next: Pick<SmmCycle, "startDate" | "endDate">,
  others: SmmCampaign[],
  today: string,
  confirmedOutside?: readonly string[] | null,
): MonthDatesVerdict {
  const verdict = monthDatesCheck({ month, next, others, today, confirmedOutside });
  if (verdict.problem) throw new SmmMonthDatesError(verdict);
  return verdict;
}

/** The client's months for the dates check — the ones given, else one read by the month's number. */
async function clientMonthsOf(month: Pick<SmmCampaign, "clientPhoneId"> | null, given?: SmmCampaign[]): Promise<SmmCampaign[]> {
  if (given) return given;
  return month?.clientPhoneId ? fetchClientMonths(month.clientPhoneId) : [];
}

/**
 * The dates check before anything is written (a setup also renames, recounts and moves accounts, and a
 * refused date must not leave those half done). The same check runs again inside the write.
 */
export async function checkMonthDates(
  campaignId: string,
  next: Pick<SmmCycle, "startDate" | "endDate">,
  guard: MonthDatesGuard = {},
): Promise<{ verdict: MonthDatesVerdict; clientMonths: SmmCampaign[] }> {
  const month = await fetchCampaign(campaignId);
  if (!month) throw new Error("This month no longer exists.");
  const clientMonths = await clientMonthsOf(month, guard.clientMonths);
  return { verdict: assertMonthDates(month, next, clientMonths, isoDay(new Date()), guard.confirmedOutside), clientMonths };
}

/**
 * Legacy (no caller): a month's dates from a start and a number of days. Through the same dates check as
 * every other change of a month's dates (2026-10-15).
 */
export async function setCycle(campaignId: string, startDate: string, days: number, guard: MonthDatesGuard = {}): Promise<void> {
  assertMayManageMonths();
  const cycle = cycleFromStart(startDate, days);
  const clientMonths = await clientMonthsOf(await fetchCampaign(campaignId), guard.clientMonths);
  const today = isoDay(new Date());
  await mutateCampaign(campaignId, (c) => {
    assertMonthDates(c, cycle, clientMonths, today, guard.confirmedOutside);
    return { cycle };
  });
}

/**
 * The tech side's setup of a month — its dates, its video length and the client's page links —
 * stamped with who did it. The team is written separately by services/smmAssign, together with the
 * jobs it implies. Returns the month as saved.
 *
 * ── THE write of a month's dates (2026-10-15) ───────────────────────────────────────────────────
 * Every path that changes a month's dates writes them here — Set up / Edit setup (`applyMonthSetup`),
 * Manage historical record (`applyHistorySetup`), and Add SMM sale on a sale whose month already exists
 * (`setupSaleMonth`, which used to write `cycle` straight onto the document) — and here the dates pass
 * `assertMonthDates` inside the transaction, against the month as the database holds it: no overlap with
 * the client's other months, no post left outside the new dates unless `guard.confirmedOutside` names it,
 * and a locked month only within the past — on its first setup too (it was skipped while `setupAt` was
 * missing). The owner's Dhana lakshmi month (posts 13 Aug – 9 Sep) was moved to 6 Oct → 6 Nov with
 * none of these asked.
 */
export async function saveMonthSetup(
  campaignId: string,
  setup: {
    cycle: SmmCampaign["cycle"];
    clipsPerVideo: number;
    pageLinks: SmmCampaign["pageLinks"];
    setupByName: string;
    setupByUid: string;
  },
  guard: MonthDatesGuard = {},
): Promise<SmmCampaign | null> {
  assertMayManageMonths();
  const today = isoDay(new Date());
  const clientMonths = guard.clientMonths ?? await clientMonthsOf(await fetchCampaign(campaignId));
  return mutateCampaign(campaignId, (c) => {
    if (setup.cycle) assertMonthDates(c, setup.cycle, clientMonths, today, guard.confirmedOutside);
    return {
      cycle: setup.cycle,
      clipsPerVideo: normaliseClipsPerVideo(setup.clipsPerVideo),
      pageLinks: setup.pageLinks ?? null,
      setupAt: Timestamp.now(),
      setupByName: setup.setupByName,
      setupByUid: setup.setupByUid,
    };
  });
}

export async function setCommitments(
  campaignId: string,
  commitments: Record<SmmContentKind, number>,
  platforms?: SmmPlatform[],
): Promise<void> {
  assertMayManageMonths();
  await mutateCampaign(campaignId, () => ({ commitments, ...(platforms ? { platforms } : {}) }));
}

/** A row nobody has touched: no title, no date, not started, never sent to the client, not carried in. */
const untouchedRow = isUntouchedRow;

/**
 * Change how many videos, posters and real videos the month owes (2026-10-03) — the tech side's call
 * at setup, when the client asked for more or less than the package.
 *
 * The plan follows in the same transaction: a higher count gets new blank rows (already on the seat
 * holders), a lower count loses rows only where nobody has touched them, from the end. A row with a
 * title, a date, a status or an approval on it is never removed — the month then simply shows more
 * rows than it owes, which is honest. The order's counters follow through `syncOrderProgress`.
 */
export async function setMonthCommitments(
  campaignId: string,
  commitments: Record<SmmContentKind, number>,
): Promise<void> {
  assertMayManageMonths();
  await mutateCampaign(campaignId, (c) => {
    const next: Record<SmmContentKind, number> = {
      poster: Math.max(0, Math.floor(commitments.poster || 0)),
      ai_ad: Math.max(0, Math.floor(commitments.ai_ad || 0)),
      real_video: Math.max(0, Math.floor(commitments.real_video || 0)),
    };
    let items = [...c.items];
    for (const kind of Object.keys(next) as SmmContentKind[]) {
      const rows = items.filter((i) => i.kind === kind && !i.extra);
      if (rows.length < next[kind]) {
        const add = Array.from({ length: next[kind] - rows.length }, () => ({
          ...blankItem(kind, c.platforms),
          makerUid: c.team?.creator?.uid ?? null,
          makerName: c.team?.creator?.name ?? null,
          publisherUid: c.team?.publisher?.uid ?? null,
          publisherName: c.team?.publisher?.name ?? null,
          createdAt: Timestamp.now(),
        }));
        items = [...items, ...add];
      } else if (rows.length > next[kind]) {
        let spare = rows.length - next[kind];
        const drop = new Set<string>();
        for (const row of [...rows].reverse()) {
          if (spare === 0) break;
          if (untouchedRow(row)) { drop.add(row.id); spare -= 1; }
        }
        items = items.filter((i) => !drop.has(i.id));
      }
    }
    const same = (Object.keys(next) as SmmContentKind[]).every((k) => (c.commitments?.[k] || 0) === next[k])
      && items.length === c.items.length;
    return same ? null : { commitments: next, items };
  });
}

/**
 * Change the accounts the month covers (2026-10-05) — "Accounts it covers" in setup, for a client who
 * added or dropped a page after the sale.
 *
 * The pieces still to post follow in the same transaction (`smmPackage.itemsForAccounts`: posted ones
 * keep where they went, a piece given its own accounts keeps them). The sale keeps the accounts it was
 * sold with — that is the salesperson's record, as with the month's name — and a later edit of the sale
 * never copies them back (`ensureCampaignForOrder` does not touch `platforms`).
 */
export async function setMonthPlatforms(campaignId: string, platforms: SmmPlatform[]): Promise<void> {
  assertMayManageMonths();
  const next = cleanPlatforms(platforms);
  if (next.length === 0) throw new Error("Tick at least one account the month covers.");
  await mutateCampaign(campaignId, (c) => {
    if (cleanPlatforms(c.platforms).join() === next.join()) return null;
    return { platforms: next, items: itemsForAccounts(c.items, c.platforms, next) };
  });
}

/**
 * Record where the renewal conversation stands — pitched, or not renewing.
 *
 * "Renewed" is no longer typed here (2026-10-03): a renewal is a sale the salesperson records, and
 * that sale marks this month won and links it forward (`ensureCampaignForOrder`). A month whose
 * client is not renewing closes as lapsed — now if its last day has passed, otherwise when it does.
 */
export async function setRenewal(
  campaignId: string,
  state: SmmRenewalState,
  actor: SmmActor,
  note?: string | null,
): Promise<void> {
  const today = isoDay(new Date());
  await mutateCampaign(campaignId, (c) => ({
    renewal: {
      state,
      at: Timestamp.now(),
      byName: actor.name,
      note: note ?? null,
      nextCampaignId: c.renewal?.nextCampaignId ?? null,
    },
    ...(state === "won" ? { status: "renewed" as const } : {}),
    ...(state === "lost" && c.status === "active" && cyclePhase(c.cycle, today) === "ended"
      ? { status: "lapsed" as const } : {}),
  }));
}

export async function setCampaignStatus(campaignId: string, status: SmmCampaign["status"]): Promise<void> {
  await mutateCampaign(campaignId, () => ({ status }));
}

/**
 * File every month that has run out of days and has a decision behind it — renewed or lapsed.
 *
 * There is no scheduler on this stack, so it runs when an overseer opens the board, exactly like the
 * order deadline sweep. A month past its end with NO decision is left running on purpose: it shows
 * On hold (and under Renewals) until the salesperson renews it or says the client is not renewing,
 * because a renewal nobody decided is the one that silently lapses. A history month on hold that a later
 * month of the same client on the board has followed is filed as completed (2026-10-05,
 * `fileFollowedHistoryMonths`). Never throws.
 */
export async function closeEndedMonthsOnOpen(campaigns: SmmCampaign[], today: string): Promise<number> {
  let closed = 0;
  for (const c of campaigns) {
    // The view-only Social Media Team Lead files only her own months (2026-10-12); the admins file the rest.
    if (!mayChangeMonth(c)) continue;
    const status = closingStatus(c, today);
    if (!status) continue;
    try {
      await mutateCampaign(c.id, (cur) => (closingStatus(cur, today) === status ? { status } : null));
      closed += 1;
    } catch (err) {
      console.warn("[smm] could not close", c.id, err);
    }
  }
  return closed + await fileFollowedHistoryMonths(campaigns, today);
}

/**
 * File the history months on hold that a later month of the same client has followed (2026-10-05) —
 * `smmPackage.historyMonthsFollowed` over `months` (any clients). The client's run went on, so such a
 * month is no renewal still to make: `completed`, under Finished, as history months were before. Each is
 * re-checked inside its transaction. Called by the board's sweep and by the setup paths once they have
 * read the client's months. Never throws; returns how many it filed.
 */
export async function fileFollowedHistoryMonths(months: SmmCampaign[], today: string): Promise<number> {
  let filed = 0;
  for (const c of historyMonthsFollowed(months, today)) {
    if (!mayChangeMonth(c)) continue; // the view-only Social Media Team Lead (2026-10-12)
    try {
      const after = await mutateCampaign(c.id, (cur) => (cur.history && isOnHold(cur, today) ? { status: "completed" } : null));
      if (after) filed += 1;
    } catch (err) {
      console.warn("[smm] could not file", c.id, err);
    }
  }
  return filed;
}

/** The one-time record that history months filed before "On hold" existed were looked at (2026-10-05). */
const HISTORY_HOLD_DOC = () => doc(db, "app_settings", "smm_history_hold");
/** Asked once per session — the record is read once, then never again in this tab. */
let historyHoldChecked = false;

/** Tests only: forget that this session already looked, as a new session would. */
export function __resetHistoryHoldCheckForTests(): void {
  historyHoldChecked = false;
}

/**
 * Put back on the board the history months filed before 2026-10-05 that nothing followed — once, for the
 * whole company (owner, 2026-10-05: "if the social is not renewal then keep it as hold").
 *
 * Until then every month recorded after it ended was saved `completed` (Finished) the moment it was
 * added, so an old client's last month — a renewal still to make — was nowhere on the board. Those
 * months are now on hold (`active`; `smmPackage.historyFiling`). Run when an overseer opens the board,
 * before the sweep: one read of `app_settings/smm_history_hold`; while it is missing, one read of the
 * `completed` months (only history months are ever filed as completed) and one of each such client's
 * months, so a month the client's later month followed — after a gap too — stays filed. The record is
 * written only when every month was handled, so a failure is simply tried again the next time the board
 * opens. Never throws.
 */
export async function holdUnrenewedHistoryOnOpen(by: { uid: string; name: string }): Promise<number> {
  // A company-wide job that writes other people's months — never from the view-only Social Media Team
  // Lead's browser (2026-10-12); the first admin to open the board does it.
  if (historyHoldChecked || signedInViewOnlyLead()) return 0;
  historyHoldChecked = true;
  try {
    if ((await getDoc(HISTORY_HOLD_DOC())).exists()) return 0;
    const snap = await getDocs(query(collection(db, SMM_CAMPAIGNS), where("status", "==", "completed")));
    const candidates = snap.docs.map((d) => fromSnap(d as CampaignSnap))
      .filter((c) => c.history && !!c.cycle && historyFiling(c.renewal, false) === "active");
    let moved = 0;
    let failed = 0;
    // One read per client. A month with no number (very old) has no other months to be followed by.
    const byClient = new Map<string, SmmCampaign[]>();
    for (const c of candidates) {
      const key = c.clientPhoneId || `#${c.id}`;
      byClient.set(key, [...(byClient.get(key) || []), c]);
    }
    for (const [phoneId, held] of byClient) {
      let months: SmmCampaign[] = held;
      try {
        if (!phoneId.startsWith("#")) months = await fetchClientMonths(phoneId);
      } catch {
        failed += held.length;
        continue;
      }
      for (const c of held) {
        const followed = months.some((m) => m.id !== c.id && m.cycle?.startDate > c.cycle.startDate);
        if (followed) continue;
        try {
          const after = await mutateCampaign(c.id, (cur) =>
            (cur.status === "completed" && cur.history && historyFiling(cur.renewal, false) === "active" ? { status: "active" } : null));
          if (after) moved += 1;
        } catch {
          failed += 1;
        }
      }
    }
    if (failed === 0) {
      await setDoc(HISTORY_HOLD_DOC(), { doneAt: serverTimestamp(), checked: candidates.length, moved, byUid: by.uid, byName: by.name });
    } else {
      historyHoldChecked = false;
    }
    return moved;
  } catch (err) {
    console.warn("[smm] history months not put on hold:", err);
    historyHoldChecked = false;
    return 0;
  }
}

/**
 * The finished months, read once when somebody opens the Finished tab.
 *
 * Overseers read only the active set live (a listener on every month ever run would grow for ever
 * on a free-tier quota), which is why this tab used to be empty for them. One query, on demand.
 */
export async function fetchFinishedCampaigns(): Promise<SmmCampaign[]> {
  try {
    const snap = await getDocs(query(collection(db, SMM_CAMPAIGNS), where("status", "in", ["completed", "renewed", "lapsed"])));
    return snap.docs.map((d) => fromSnap(d as CampaignSnap))
      .sort((a, b) => (b.cycle?.startDate || "").localeCompare(a.cycle?.startDate || ""));
  } catch (err) {
    console.error("[smm] fetchFinishedCampaigns:", err);
    return [];
  }
}

/**
 * Every month whose last day falls between `from` and `to` (`yyyy-MM-dd`, inclusive) — read once when
 * an admin opens a calendar month on the Money tab (2026-10-05). The overseers' live listener holds only
 * the running months; a month already filed as renewed or lapsed is not in it, and the renewals of a
 * month are exactly those. One range on one field (a single-field index), on demand. Removed and deleted
 * months are gone. Throws, so the tab can say it could not load instead of showing a short count.
 */
export async function fetchMonthsEndingBetween(from: string, to: string): Promise<SmmCampaign[]> {
  const snap = await getDocs(query(
    collection(db, SMM_CAMPAIGNS),
    where("cycle.endDate", ">=", from),
    where("cycle.endDate", "<=", to),
  ));
  return snap.docs.map((d) => fromSnap(d as CampaignSnap)).filter((c) => !isGoneMonth(c));
}

/**
 * Every month of one client (2026-10-05) — read once when somebody opens the client's calendar.
 *
 * One equality query on the number every month of theirs carries (a single-field index, no composite
 * needed), on demand rather than live: past months do not change, and the month being worked on is
 * already live on the page that asks. Removed and deleted months are gone. Throws, so the calendar can
 * say it could not load the history instead of quietly showing one month as if it were all of it.
 */
export async function fetchClientMonths(clientPhoneId: string): Promise<SmmCampaign[]> {
  if (!clientPhoneId) return [];
  const snap = await getDocs(query(collection(db, SMM_CAMPAIGNS), where("clientPhoneId", "==", clientPhoneId)));
  return snap.docs.map((d) => fromSnap(d as CampaignSnap))
    .filter((c) => c.status !== "removed" && c.status !== "deleted")
    .sort((a, b) => (a.cycle?.startDate || "").localeCompare(b.cycle?.startDate || ""));
}

/**
 * A piece carried into the next month (2026-10-15): it keeps where it came from (`carriedFrom`) and every
 * other field, but NOT its old upload date and time — dated in the month it left, it was "late" and
 * "Outside this month" on the new month's first day. The old date is kept in its notes, so nobody loses
 * what was planned; the team gives it a new date in the new month.
 */
function carriedIntoNextMonth(p: SmmContentItem, fromId: string, label: string): SmmContentItem {
  const was = p.uploadDate ? `Moved from ${label} — it was dated ${shortDayLabel(p.uploadDate)}${p.uploadTime ? `, ${p.uploadTime}` : ""}.` : "";
  return {
    ...p,
    carriedFrom: { campaignId: fromId, label },
    uploadDate: null,
    uploadTime: null,
    notes: was ? [p.notes?.trim(), was].filter(Boolean).join("\n") : (p.notes ?? null),
    updatedAt: Timestamp.now(),
  };
}

/**
 * Move pieces a month owed and never posted into the next month.
 *
 * ── Why move, and why they count ──────────────────────────────────────────────────────────────
 * The client paid for them, so they are still owed — dropping them when the month closes is how a
 * client ends up two posts short with nobody able to say where they went. Moving (not copying)
 * keeps each piece in exactly one place. They are added to the next month's commitments, because
 * that month now owes them, and each carries where it came from. The old month keeps its own
 * commitments untouched and records what left it, so its report still says honestly that those
 * pieces were not posted in its own dates.
 *
 * One transaction across both documents: a piece is never in both months, nor in neither.
 */
export async function moveUnpostedToMonth(
  fromId: string,
  toId: string,
  itemIds: string[],
  actor: SmmActor,
): Promise<number> {
  assertMayManageMonths();
  const fromRef = campaignRef(fromId);
  const toRef = campaignRef(toId);
  const moved = await runTransaction(db, async (tx) => {
    const [fromSnap, toSnap] = await Promise.all([tx.get(fromRef), tx.get(toRef)]);
    if (!fromSnap.exists() || !toSnap.exists()) throw new Error("One of the two months no longer exists.");
    const from = { ...(fromSnap.data() as SmmCampaign), id: fromSnap.id };
    const to = { ...(toSnap.data() as SmmCampaign), id: toSnap.id };

    const wanted = new Set(itemIds);
    const pieces = from.items.filter((i) => wanted.has(i.id) && !i.extra && !isPosted(i));
    if (pieces.length === 0) return 0;

    const label = monthLabel(from.cycle.startDate);
    const commitments = { ...to.commitments };
    for (const p of pieces) commitments[p.kind] = (commitments[p.kind] || 0) + 1;
    const carriedOut: SmmCarriedPiece[] = [
      ...(from.carriedOut || []),
      ...pieces.map((p) => ({
        itemId: p.id, title: p.title?.trim() || "", kind: p.kind, toCampaignId: to.id, at: Timestamp.now(), byName: actor.name,
      })),
    ];

    tx.update(fromRef, {
      ...clean({ items: from.items.filter((i) => !pieces.some((p) => p.id === i.id)), carriedOut }),
      updatedAt: serverTimestamp(),
    });
    tx.update(toRef, {
      ...clean({
        commitments,
        items: [
          ...to.items,
          ...pieces.map((p) => carriedIntoNextMonth(p, from.id, label)),
        ],
      }),
      updatedAt: serverTimestamp(),
    });
    return pieces.length;
  });

  if (moved > 0) {
    // Both orders' counters follow their plans.
    const [from, to] = await Promise.all([fetchCampaign(fromId), fetchCampaign(toId)]);
    if (from) await syncOrderProgress(from).catch(() => undefined);
    if (to) await syncOrderProgress(to).catch(() => undefined);
  }
  return moved;
}

/**
 * Moving a piece between a client's months is a managing write: the tech admin, a team leader or the main
 * admin (`canSetUpSmm`) — not a member, not the salesperson, not the view-only Social Media Team Lead
 * (who `assertMayManageMonths` refuses in her own words). Nobody signed in (a script, a test) passes.
 */
function assertMayMovePieces(): void {
  assertMayManageMonths();
  const user = useAuthStore.getState().user;
  if (user && !canSetUpSmm(user)) {
    throw new Error("Only the tech admin, a team leader or the main admin can move a post to another month.");
  }
}

/**
 * Put a post dated in ANOTHER month of the same client into that month (2026-10-15) — "Move to Month 3
 * (6 Oct – 5 Nov)" in the post dialog.
 *
 * ── Why it exists ────────────────────────────────────────────────────────────────────────────────
 * The owner's Dhana lakshmi month held a "Dussehra offers" post dated 9 Oct — October's work typed into
 * September's plan. Changing its date would make the record false; leaving it counts it nowhere (it is
 * outside September's days, and October never sees it). It belongs to the month whose days hold its date.
 *
 * ── What moves, and what each month owes after ───────────────────────────────────────────────────
 * The piece moves WHOLE — posted or not, with its stage, links, approval and history; only a line in its
 * notes says where it came from. In the target it takes the place of an untouched blank row of its kind
 * when there is one (that month's promise now has this piece in it), else it is added (the month shows
 * one row more than it owes — as `setMonthCommitments` allows, never hidden). The month it left gets a
 * blank row of that kind back (not for extra work): it still owes that piece — the post it had was not
 * its own. Both documents in one transaction, then both orders' counters (`syncOrderProgress`).
 */
export async function movePieceToMonth(
  fromId: string,
  toId: string,
  itemId: string,
  actor: SmmActor,
): Promise<{ replacedBlank: boolean; toLabel: string }> {
  assertMayMovePieces();
  if (fromId === toId) throw new Error("The post is already on this month.");
  const fromRef = campaignRef(fromId);
  const toRef = campaignRef(toId);
  const result = await runTransaction(db, async (tx) => {
    const [fromSnap, toSnap] = await Promise.all([tx.get(fromRef), tx.get(toRef)]);
    if (!fromSnap.exists() || !toSnap.exists()) throw new Error("One of the two months no longer exists.");
    const from = { ...(fromSnap.data() as SmmCampaign), id: fromSnap.id };
    const to = { ...(toSnap.data() as SmmCampaign), id: toSnap.id };
    if (isGoneMonth(from) || isGoneMonth(to)) throw new Error("One of the two months no longer exists.");
    if (!from.clientPhoneId || from.clientPhoneId !== to.clientPhoneId) {
      throw new Error("A post can only move to another month of the same client.");
    }
    assertMayChangeMonth(from);
    assertMayChangeMonth(to);
    const piece = from.items.find((i) => i.id === itemId);
    if (!piece) throw new Error("This post is no longer on this month.");
    // Its day must be one of the target's own days — the reason it is moving at all.
    if (moveTargetFor(piece, from, [to])?.id !== to.id) {
      throw new Error(`Its date is not inside ${monthLabel(to.cycle.startDate)}'s days — fix the date, or pick the month that covers it.`);
    }

    const fromLabel = monthLabel(from.cycle.startDate);
    const moved: SmmContentItem = {
      ...piece,
      notes: [piece.notes?.trim(), `Moved from ${fromLabel} by ${actor.name} — its date is in this month.`].filter(Boolean).join("\n"),
      updatedAt: Timestamp.now(),
    };
    const blank = piece.extra ? undefined : to.items.find((i) => i.kind === piece.kind && untouchedRow(i));
    const toItems = blank ? to.items.map((i) => (i.id === blank.id ? moved : i)) : [...to.items, moved];
    const fromItems = from.items.filter((i) => i.id !== piece.id);
    if (!piece.extra) {
      fromItems.push({
        ...blankItem(piece.kind, from.platforms),
        makerUid: from.team?.creator?.uid ?? null,
        makerName: from.team?.creator?.name ?? null,
        publisherUid: from.team?.publisher?.uid ?? null,
        publisherName: from.team?.publisher?.name ?? null,
        createdAt: Timestamp.now(),
      });
    }
    tx.update(fromRef, { ...clean({ items: fromItems }), updatedAt: serverTimestamp() });
    tx.update(toRef, { ...clean({ items: toItems }), updatedAt: serverTimestamp() });
    return { replacedBlank: !!blank, toLabel: monthLabel(to.cycle.startDate) };
  });

  // Both orders' counters follow their plans.
  const [fromAfter, toAfter] = await Promise.all([fetchCampaign(fromId), fetchCampaign(toId)]);
  if (fromAfter) await syncOrderProgress(fromAfter).catch(() => undefined);
  if (toAfter) await syncOrderProgress(toAfter).catch(() => undefined);
  return result;
}

/** An overseer nudging the salesperson about a renewal that is due — once a day, however many clicks. */
export async function remindSellerToRenew(campaign: SmmCampaign, actor: SmmActor): Promise<void> {
  if (!campaign.soldBy || campaign.soldBy === actor.uid) return;
  await sendNotification({
    userId: campaign.soldBy,
    type: "smm_renewal_reminder",
    title: "Renewal due — your client",
    message: `${actor.name || "The tech side"} asks you to renew ${campaign.businessName || campaign.clientName}'s social media month (ends ${campaign.cycle.endDate}). Open it and press Renew.`,
    link: `/smm/${campaign.id}`,
    dedupeKey: `smm_renew_remind_${campaign.id}_${isoDay(new Date())}`,
    once: true,
  });
}

/**
 * Tell a salesperson which of their months are due for renewal — once per month per day.
 *
 * Called when they open their dashboard or the board; the dedupe key carries the day, so opening
 * the app six times is one bell and the next day is a new one.
 */
export async function notifyRenewalsDueOnOpen(
  campaigns: SmmCampaign[],
  user: Pick<AppUser, "uid">,
  today: string,
): Promise<void> {
  for (const r of renewalsDueFor(campaigns, user.uid, today).slice(0, 5)) {
    /*
      Worded from the same count as the card's "Last day" and its "Renewal tomorrow" chip (2026-10-15 —
      `daysLeft` is days to the renewal day): on the month's last day the bell no longer says "1 day
      left" while the chip says the renewal is today, and on the renewal day the month has ended.
    */
    const when = renewalWhenLabel(r.daysLeft).toLowerCase();
    await sendNotification({
      userId: user.uid,
      type: "smm_renewal_due",
      title: r.daysLeft > 0 ? "Social media renewal due" : "Social media month has ended",
      message: r.daysLeft > 0
        ? `${r.businessName} — ${r.daysLeft === 1 ? `last day of the month, ${when}` : when} (${r.postedOfCommitted} posted). Press Renew to continue next month.`
        : `${r.businessName} — the month has ended, ${when} (${r.postedOfCommitted} posted). Renew it, or mark that they are not renewing.`,
      link: `/smm/${r.campaignId}`,
      dedupeKey: `smm_renewal_due_${r.campaignId}_${user.uid}_${today}`,
      once: true,
    }).catch(() => { /* a missed bell must not stop the next one */ });
  }
}

/**
 * Delete a month (2026-10-01) — main admin, tech admin, tech team leader or the Social Media Team
 * Lead (smmPlan.canDeleteSmmCampaign).
 *
 * A month added directly has nothing behind it, so its document is simply deleted. A SOLD month is
 * keyed on its order, and `ensureCampaignForOrder` runs again whenever the sale is edited or
 * re-approved — a deleted document would come straight back as a fresh, empty month. So a sold month
 * is kept as a tombstone, `status: "deleted"`, which every list and page treats as gone and which
 * `ensureCampaignForOrder` never revives (unlike `removed`, which follows its order back).
 */
export async function deleteCampaign(campaign: Pick<SmmCampaign, "id" | "orderId">, actor: SmmActor): Promise<void> {
  assertMayManageMonths();
  // A deleted renewal month leaves the month before it renewed (2026-10-05): its sale stands, so the
  // client did renew. Only the sale being withdrawn un-renews it (`unlinkRenewal`).
  if (!campaign.orderId) {
    await deleteDoc(campaignRef(campaign.id));
    return;
  }
  await updateDoc(campaignRef(campaign.id), {
    status: "deleted",
    deletedAt: serverTimestamp(),
    deletedByName: actor.name || "",
    updatedAt: serverTimestamp(),
  });
}

/**
 * Put back a month deleted a moment ago — the Undo on the delete toast (2026-10-03).
 *
 * Given the month exactly as it was before the delete. A sold month was only tombstoned, so its
 * status comes back and the delete stamps go; a month started directly was erased, so it is written
 * back whole. Either way the plan, ads, money and team are what they were.
 */
export async function undoDeleteCampaign(before: SmmCampaign): Promise<void> {
  assertMayManageMonths();
  if (before.orderId) {
    await updateDoc(campaignRef(before.id), {
      status: before.status === "deleted" ? "active" : before.status,
      deletedAt: null,
      deletedByName: null,
      updatedAt: serverTimestamp(),
    });
    return;
  }
  const { createdAt: _created, updatedAt: _updated, ...rest } = before;
  await setDoc(campaignRef(before.id), { ...clean(rest), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
}

/* ── The Social Media Team Lead ─────────────────────────────────────────────────────────────── */

/**
 * The Social Media Team Lead(s) (`users.smmLeader`, 2026-10-01 naming). A tech member keeps their own
 * role and screens and SEES every month in the company; since 2026-10-12 (owner) they work only the
 * months they are on, like any member — view-only on the rest (`isViewOnlySmmLead`). Live, and one
 * equality filter.
 */
export function watchSmmTeamLeads(cb: (leads: { uid: string; name: string; role?: string }[]) => void): () => void {
  return onSnapshot(
    query(collection(db, "users"), where("smmLeader", "==", true)),
    (snap) => cb(snap.docs
      .map((d) => ({ uid: d.id, ...(d.data() as AppUser) }))
      .filter((u) => u.isActive !== false)
      .map((u) => ({ uid: u.uid, name: u.name, role: u.role }))
      .sort((a, b) => (a.name || "").localeCompare(b.name || ""))),
    (err) => { console.error("[smm] watchSmmTeamLeads:", err); cb([]); },
  );
}

/** Make someone the Social Media Team Lead, or stand them down — and tell them either way. */
export async function setSmmTeamLead(member: { uid: string; name: string }, lead: boolean, actor: SmmActor): Promise<void> {
  await updateDoc(doc(db, "users", member.uid), { smmLeader: lead, updatedAt: serverTimestamp() });
  await sendNotification({
    userId: member.uid,
    type: "smm_lead",
    title: lead ? "You are the Social Media Team Lead" : "Social Media Team Lead role removed",
    message: lead
      ? `${actor.name || "Your admin"} made you the Social Media Team Lead: you now see every social media month and everyone's work on it (view only), and you work on the months you are on, like any member.`
      : `${actor.name || "Your admin"} removed your Social Media Team Lead role. You keep the months you are on.`,
    link: "/smm",
  }).catch(() => { /* the role is changed either way */ });
}

/**
 * Tell the Social Media Team Lead(s) a new month has been sold. Since 2026-10-12 the lead no longer puts
 * the team on it (view-only — the tech admin and the team leaders do, told by their own "new order"
 * bell), so the bell says only that it is on the board. Never throws: a sale must not fail because a
 * bell could not ring.
 */
async function notifySmmLeadsOfNewMonth(campaignId: string, businessName: string, soldByName: string): Promise<void> {
  try {
    const snap = await getDocs(query(collection(db, "users"), where("smmLeader", "==", true)));
    for (const d of snap.docs) {
      if ((d.data() as AppUser).isActive === false) continue;
      await sendNotification({
        userId: d.id,
        type: "smm_new_month",
        title: "New social media month",
        message: `${businessName} — sold by ${soldByName}. It is on the Social Media board.`,
        link: `/smm/${campaignId}`,
        dedupeKey: `smm_new_${campaignId}_${d.id}`,
      }).catch(() => undefined);
    }
  } catch (err) {
    console.warn("[smm] notifySmmLeadsOfNewMonth:", err);
  }
}

/**
 * Take a month off the board with the order it belongs to — or put it back.
 *
 * ── Why this exists ──────────────────────────────────────────────────────────────────────────
 * Removing an order from the tech queue used to leave its month running: the campaign was keyed on
 * the order, but nothing told it the order had gone. The member who had been assigned kept seeing
 * the client on their Social Media list, kept being reminded about posts for it, and kept being
 * able to record work against a job that no longer existed.
 *
 * Never throws and never creates: a month that has no campaign (an ordinary ad order, a sale from
 * before this section existed) is simply not one of these, and removing its order must not fail
 * because of that.
 */
export async function setCampaignRemovedForOrders(
  orderIds: string[],
  removed: boolean,
  /**
   * The orders' sales were withdrawn — deleted, rejected or taken back (`cancelOrderForSale`), not the
   * tech side tidying the queue. Only then does a renewal month taken away un-renew the month before
   * it (2026-10-05).
   */
  opts: { saleWithdrawn?: boolean } = {},
): Promise<void> {
  await Promise.all(orderIds.map(async (orderId) => {
    try {
      const snap = await getDoc(campaignRef(orderId));
      if (!snap.exists()) return;
      const current = snap.data() as SmmCampaign;
      // Putting one back only ever revives a month this took away; a month that had genuinely
      // finished or renewed keeps the status it earned.
      if (!removed && current.status !== "removed") return;
      await updateDoc(campaignRef(orderId), {
        status: removed ? "removed" : "active",
        updatedAt: serverTimestamp(),
      });
      // A renewal whose sale was withdrawn un-renews the month before; put back, it renews it again.
      if (current.renewalOf) {
        if (removed && opts.saleWithdrawn) await unlinkRenewal(current.renewalOf, orderId);
        else if (!removed) await relinkRenewal({ id: orderId, renewalOf: current.renewalOf, soldByName: current.soldByName });
      }
    } catch (err) {
      console.error("[smm] setCampaignRemovedForOrders:", err);
    }
  }));
}

/**
 * Erase the months belonging to orders being purged.
 *
 * Purging is the one deletion in the pipeline that leaves nothing behind — the order goes, the
 * client chat goes, and the month's plan goes with them. Anything less would leave a campaign
 * pointing at an order id that resolves to nothing.
 */
export async function deleteCampaignsForOrders(
  orderIds: string[],
  /** As `setCampaignRemovedForOrders`: the sales were withdrawn, so a renewal month un-renews (2026-10-05). */
  opts: { saleWithdrawn?: boolean } = {},
): Promise<void> {
  await Promise.all(orderIds.map(async (orderId) => {
    try {
      if (!opts.saleWithdrawn) {
        await deleteDoc(campaignRef(orderId));
        return;
      }
      // Read first: once erased, nothing says which month this one had renewed.
      const snap = await getDoc(campaignRef(orderId));
      if (!snap.exists()) return;
      const renewalOf = (snap.data() as SmmCampaign).renewalOf;
      await deleteDoc(campaignRef(orderId));
      if (renewalOf) await unlinkRenewal(renewalOf, orderId);
    } catch (err) {
      console.error("[smm] deleteCampaignsForOrders:", err);
    }
  }));
}

/* ── Telling people what is due ─────────────────────────────────────────────────────────────── */

/**
 * Push whatever is due to the people who owe it, once per item per day.
 *
 * Called when somebody opens the app, exactly like `notifyDueOrdersOnOpen` — there is no scheduler
 * on this stack. `dedupeKey` carries the day, so six app opens on a Tuesday is one alert and the
 * same item genuinely becoming due tomorrow is a new one.
 */
export async function notifySmmDueOnOpen(
  campaigns: SmmCampaign[],
  user: Pick<AppUser, "uid" | "name">,
  today: string,
): Promise<void> {
  const due = dueItemsFor(campaigns, user.uid, today);
  for (const d of due.slice(0, 5)) {
    await sendNotification({
      userId: user.uid,
      type: "smm_due",
      title: d.overdue ? "Social media post is late" : "Social media post due soon",
      message: `${d.businessName} — ${dueLabel(d)}`,
      link: `/smm/${d.campaignId}`,
      dedupeKey: dueNotificationKey(d.item.id, user.uid, today),
      once: true,
    }).catch(() => { /* a missed bell must not stop the next one */ });
  }
}

/**
 * The tech people a month can be put on.
 *
 * A one-time `getDocs` rather than a listener, and scoped by role: staff records change once a
 * month, and this is only read when somebody opens a campaign they are allowed to assign. The
 * whole-collection `onSnapshot(users)` pattern is what blew the free-tier read quota twice before —
 * see the header of services/teamLeads.
 */
export async function fetchAssignableMembers(): Promise<{ uid: string; name: string }[]> {
  try {
    const { getDocs, collection: coll, query: q, where: w } = await import("firebase/firestore");
    const snap = await getDocs(
      q(coll(db, "users"), w("role", "in", ["tech_member", "tech_team_leader"])),
    );
    return snap.docs
      .map((d) => ({ uid: d.id, ...(d.data() as AppUser) }))
      .filter((u) => u.isActive !== false && !u.externalCreator)
      .map((u) => ({ uid: u.uid, name: u.name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (err) {
    console.error("[smm] fetchAssignableMembers:", err);
    return [];
  }
}
