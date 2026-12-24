/**
 * Orders service — the sales → tech delivery pipeline.
 *
 * An Order is created when a sales admin VERIFIES a sale (replacing the manual WhatsApp "sale"
 * label). The tech team picks orders from the queue and assigns them as `work_assignments`,
 * carrying the business info + delivery promise forward so nothing is re-typed.
 *
 * Quota notes: orders are a small, bounded working set (one per verified-sale-needing-delivery,
 * resolved when delivered). The queue subscribes to ACTIVE orders only via a scoped `in` query.
 */
import {
  collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, query, where, writeBatch,
  orderBy, limit, serverTimestamp, Timestamp, arrayUnion, runTransaction, type Query, type DocumentData,
} from "firebase/firestore";
import { db } from "@/services/firebase";
import { sendNotification } from "@/services/notifications";
import { logTechActivity, type ActivityActor } from "@/services/activityLog";
import { ensureSaleOrderChat, deleteOrderChat } from "@/services/orderChat";
import {
  ensureCampaignForOrder, campaignInputFromSale, setCampaignRemovedForOrders,
  deleteCampaignsForOrders,
} from "@/services/smm";
import { normalizePhone, phoneLockId } from "@/utils/phone";
import { isAdCategory, productionCategory, categoryLabel as serviceCategoryLabel } from "@/utils/serviceCatalog";
import { discountAwaitingApproval } from "@/utils/saleDiscount";
import { promiseDueMs, deadlineState, canExtendPromise, extendPromise } from "@/utils/promiseSla";
import { initialProgress, isProgressComplete, isTrackComplete, TRACK_FIELDS } from "@/utils/orderProgress";
import { penaltyAmount, totalPenalties } from "@/utils/penalty";
import { localDayOfInstant } from "@/utils/workDates";
import {
  timestampMs, orderIdOfSale, saleIdOf, saleIdOfOrderId, findSaleIndex, leadSaleItems, withSaleIds,
} from "@/utils/saleIdentity";
import type {
  AppUser, Lead, Order, OrderProgress, OrderProgressField, OrderTrack, OrderUpdateNote,
  PenaltyClipType, PenaltyEntry, PromiseDeadline, SaleDetail, UserRole, WorkAssignment,
} from "@/types";

const ACTIVE_ORDER_STATUSES = ["unassigned", "assigned", "completed"] as const;

/** Epoch ms of a timestamp, exactly — see utils/saleIdentity.timestampMs. */
const tsToMs = timestampMs;

/**
 * Deterministic order doc id: `o_<saleId>` — one sale, one order (utils/saleIdentity).
 *
 * The same id this function has always produced (`o_<leadId>_<submittedAtMs>`, or the position key
 * `o_<leadId>__<index>` for the oldest sales), now read from the sale's stored `saleId` when it has
 * one, so it no longer depends on the sale's position or on how its timestamp was read back.
 */
export function orderDocId(leadId: string, item: SaleDetail, itemIndex: number): string {
  return orderIdOfSale(leadId, item, itemIndex);
}

/** Sequential, readable work id (W001 / P002 / C003 / O004) — mirrors the WorkAssign convention. */
export function nextWorkUniqueId(category: string, existing: WorkAssignment[]): string {
  // Posters get "PS" — two letters, because P is promotional. A promotional id is `P` + digits, so
  // a PS id read as promotional parses as NaN and is skipped, and the two sequences never collide.
  const prefix = category === "poster" ? "PS"
    : category === "wishes" ? "W" : category === "promotional" ? "P" : category === "cinematic" ? "C" : "O";
  const same = existing.filter((a) => a.uniqueId?.startsWith(prefix));
  const max = same.reduce((m, a) => {
    const n = parseInt(a.uniqueId?.slice(prefix.length) || "0", 10);
    return isNaN(n) ? m : Math.max(m, n);
  }, 0);
  return `${prefix}${String(max + 1).padStart(3, "0")}`;
}

/**
 * Tell the tech side a new job has arrived.
 *
 * ── Why both roles, and why a notification at all ────────────────────────────────────────────
 * A new order used to appear in the queue and say nothing. That is fine for a queue somebody is
 * already looking at and useless for the 24-hour promise attached to it: the clock starts at the
 * SALE, so an ad sold at six in the evening had already spent the night before anyone knew it
 * existed. The team leader does most of the assigning, but not all of it and not always today —
 * so both they and the tech admin are told, which is what makes "it went to the team leader" true
 * without making it the only route.
 *
 * One query for both roles rather than two, and only on CREATION — `upsertOrderForSale` runs again
 * on every edit of the sale, and re-announcing a job somebody is already making is how a team
 * learns to ignore the bell.
 *
 * One row per person (2026-10-08). The key was `order_new_<orderId>` for EVERYBODY, and a keyed
 * notification is one document — so each recipient's write replaced the last one's, and only the
 * last tech admin or team leader in the list was left with the bell. The recipient is now part of
 * the key, as `notifyTechTeamLeaders` has always done (`orderNotificationIds` finds them again).
 */
export async function notifyTechSideOfNewOrder(order: {
  id: string; businessName?: string; category: string; soldByName?: string;
  promise?: PromiseDeadline | null;
}): Promise<void> {
  try {
    const snap = await getDocs(query(
      collection(db, "users"),
      where("role", "in", ["tech_admin", "tech_team_leader"]),
    ));
    const promise = order.promise?.label ? ` · due in ${order.promise.label}` : "";
    await Promise.all(snap.docs.map((d) => {
      const role = (d.data() as AppUser).role;
      return sendNotification({
        userId: d.id,
        type: "order_new",
        title: "New order in the queue",
        message: `${serviceCategoryLabel(order.category)} for "${order.businessName || "a client"}"${order.soldByName ? `, sold by ${order.soldByName}` : ""}${promise}.`,
        // The queue the recipient can open — a team leader's lives under /team-leader.
        link: role === "tech_team_leader" ? "/team-leader/orders" : "/tech-admin/orders",
        // The order is the event. Without this, a sale saved twice in the same minute would ring
        // everyone twice for one job.
        dedupeKey: `order_new_${order.id}_${d.id}`,
      });
    }));
  } catch (err) {
    console.error("[orders] new-order notify failed:", err);
  }
}

/** The document id `sendNotification` writes a keyed notification under. */
const notificationDocId = (key: string) => key.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 1500);

/**
 * The notification documents that announced an order: the "new order" bell of each tech admin and
 * team leader (plus the single shared row written before 2026-10-08), and — for a social-media month —
 * each Social Media Team Lead's "new month" bell.
 */
export function orderNotificationIds(orderId: string, techSideUids: string[], smmLeadUids: string[] = []): string[] {
  return [
    notificationDocId(`order_new_${orderId}`),
    ...techSideUids.map((uid) => notificationDocId(`order_new_${orderId}_${uid}`)),
    ...smmLeadUids.map((uid) => notificationDocId(`smm_new_${orderId}_${uid}`)),
  ];
}

/**
 * Take a removed sale's bells off the tech side: "New order in the queue" for an order that no longer
 * exists sends people looking for a job that is not there. Never throws.
 */
export async function removeOrderNotifications(orderId: string, opts: { smm?: boolean } = {}): Promise<void> {
  try {
    const [tech, leads] = await Promise.all([
      getDocs(query(collection(db, "users"), where("role", "in", ["tech_admin", "tech_team_leader"]))),
      opts.smm ? getDocs(query(collection(db, "users"), where("smmLeader", "==", true))) : Promise.resolve(null),
    ]);
    const ids = orderNotificationIds(orderId, tech.docs.map((d) => d.id), leads ? leads.docs.map((d) => d.id) : []);
    await Promise.all(ids.map(async (id) => {
      try { await deleteDoc(doc(db, "notifications", id)); } catch { /* one bell left behind is not worth failing for */ }
    }));
  } catch (err) {
    console.warn("[orders] could not clear the removed order's notifications:", err);
  }
}

/**
 * What an order copies from its sale — written when the order is created and refreshed on every
 * save of the sale. One definition for `upsertOrderForSale` and the sale transactions in
 * `services/sales`, so the order a sale makes cannot depend on which screen saved it.
 */
export function orderSaleFields(
  lead: Pick<Lead, "id" | "phone" | "realName" | "displayName" | "assignedTo">,
  item: SaleDetail,
  itemIndex: number,
  soldByName: string,
  salesAdminId: string | null,
) {
  const phone = normalizePhone(lead.phone);
  return {
    /** The sale this order is for — its one permanent id (utils/saleIdentity). */
    saleId: saleIdOf(lead.id, item, itemIndex),
    clientPhone: phone,
    clientPhoneId: phoneLockId(lead.phone),
    // The business this ad is FOR — taken from what the sales member typed on this sale, not
    // from the lead. The lead name is the *client*, and one client can order ads for several
    // different businesses, so only the per-sale business name is meaningful to the tech team.
    businessName: item.requirement?.businessName?.trim() || lead.realName || lead.displayName || "",
    // The client behind the sale, kept alongside so the queue can show both when they differ.
    clientName: lead.realName || lead.displayName || "",
    category: item.category,
    packageKey: item.packageKey || "custom",
    customDescription: item.customDescription ?? null,
    amount: item.amount || 0,
    // Bulk videos — which kind, how many, at what unit price, and whether the member moved the
    // discount. The tech side needs the kind and the count to know what the job actually is;
    // the two admins need the rest.
    quantity: item.quantity ?? null,
    bulkAdType: item.bulkAdType ?? null,
    unitAmount: item.unitAmount ?? null,
    suggestedDiscountPercent: item.suggestedDiscountPercent ?? null,
    discountMode: item.discountMode ?? null,
    discountAmount: item.discountAmount ?? null,
    discountPercent: item.discountPercent ?? null,
    discountEdited: item.discountEdited ?? false,
    // What the client earned, and the real service behind a Custom order — the two things that
    // let the tech side derive a duration, a clip count, a price and a deadline for a sale the
    // price list has no row for. See utils/serviceCatalog.productionCategory.
    earnedDiscount: item.earnedDiscount ?? null,
    earnedDiscountAmount: item.earnedDiscountAmount ?? null,
    customBaseCategory: item.customBaseCategory ?? null,
    customDurationSeconds: item.customDurationSeconds ?? null,
    leadId: lead.id,
    // Where the sale sat in its lead's list when this was written. A position moves when an
    // earlier sale is deleted — `saleId` is the link; these two are kept for older readers.
    saleItemIndex: itemIndex,
    saleItemKey: `${lead.id}__${itemIndex}`,
    saleSubmittedAtMs: tsToMs(item.submittedAt),
    soldBy: lead.assignedTo,
    soldByName,
    fromAd: isAdCategory(item.category),
    salesAdminId,
    promise: item.promise ?? null,
    // The client's ad brief, captured at sale time — pre-fills New Assignment for the tech team.
    requirement: item.requirement ?? null,
    updatedAt: serverTimestamp(),
  };
}

export type OrderSaleFields = ReturnType<typeof orderSaleFields>;

/** What a sale's order still owes, for the two kinds that owe more than a single ad. */
export function orderProgressForSale(item: SaleDetail): OrderProgress | null {
  return initialProgress({
    category: productionCategory(item),
    packageKey: item.packageKey,
    quantity: item.quantity,
    bulkAdType: item.bulkAdType,
  });
}

/** A brand-new order for a sale: in the queue, nobody on it yet. */
export function newOrderForSale(saleFields: OrderSaleFields, progress: OrderProgress | null, saleVerified: boolean): Record<string, unknown> {
  return {
    ...saleFields,
    status: "unassigned",
    saleVerified,
    progress,
    penalties: [],
    penaltyTotal: 0,
    penaltyClips: 0,
    workAssignmentId: null,
    assignedTo: null,
    assignedToName: null,
    techAdminId: null,
    lastDeadlineNotifiedAt: null,
    createdAt: serverTimestamp(),
    completedAt: null,
    verifiedAt: null,
    deliveredAmount: null,
  };
}

/**
 * What an existing order takes when its sale is saved again — every edit and every approval — or null
 * when the order must not be touched. Its lifecycle (status, the job, who has it) is never part of it:
 * an edit keeps the assignment.
 */
export function orderUpdateForSale(
  existing: Order,
  saleFields: OrderSaleFields,
  progress: OrderProgress | null,
  saleVerified?: boolean,
): Record<string, unknown> | null {
  // An order an admin permanently deleted stays deleted — never resurrect it from the sale.
  if (existing.deleted || existing.status === "deleted") return null;
  // Reactivate a previously-cancelled order (reject → re-verify); keep any active/assigned state.
  const statusPatch = existing.status === "cancelled" ? { status: "unassigned" as const } : {};
  // saleVerified only ever moves false → true — a later sale-time refresh must not un-verify it.
  const verifiedPatch = saleVerified || existing.saleVerified ? { saleVerified: true } : {};
  /**
   * Progress is seeded, never re-seeded. This runs again on every sale edit, and rewriting it
   * would reset counters the tech team had spent a fortnight filling in — so an order that
   * already has progress keeps exactly what it has, and only one that has none (a sale edited
   * INTO a bulk or monthly category) gets it now.
   */
  const progressPatch = !existing.progress && progress ? { progress } : {};
  /**
   * The deadline the order already carries wins over the sale's when the tech side gave it one
   * (2026-10-03): a social-media month's own last day (`monthPromise`, "smm_month") or the one
   * extension somebody used. This runs again on every edit and on the sales admin's approval, and
   * writing the sale's few-day promise back undid both — a set-up month went "overdue" the morning
   * after its sale was verified, and an extended job lost the time it had been given. The time given
   * back for a client who kept us waiting (`heldMs`, 2026-12-24) is kept the same way.
   */
  const promisePatch = existing.promise && (existing.promise.presetKey === "smm_month" || existing.promise.extension || existing.promise.heldMs)
    ? { promise: existing.promise } : {};
  return { ...saleFields, ...statusPatch, ...verifiedPatch, ...progressPatch, ...promisePatch };
}

/**
 * What follows an order being written for a sale: the client's chat and, for a social-media month,
 * its plan. Idempotent and never fatal — each is safe on every save.
 */
export async function afterOrderWrite(params: {
  orderId: string;
  lead: Pick<Lead, "id" | "phone" | "assignedTo">;
  item: SaleDetail;
  saleFields: OrderSaleFields;
  soldByName: string;
  salesAdminId: string | null;
  /**
   * Make the social-media month when it does not exist yet (default). False when the tech side rebuilds
   * an older sale's order to set its month up (`upsertOrderForSale` with `announce: false`, 2026-10-15):
   * the setup makes the month itself, on the dates typed there — made here first, a renewal sale's month
   * linked itself, handed out jobs and rang "renewed" bells before those dates were applied.
   */
  createMonth?: boolean;
}): Promise<void> {
  const { orderId: id, lead, item, saleFields, soldByName, salesAdminId } = params;
  /**
   * The client's chat, opened with the sale rather than with the assignment.
   *
   * This is the window the seller actually needs it in: the client sends their logo, their
   * tagline and their change of mind to the person who sold to them, in pieces, over the days
   * before anyone is given the job. All of it now lands in the room the tech team inherits.
   *
   * Team-only until somebody is assigned — see `clientReady`. Safe to call on every edit; it
   * creates once and patches the descriptive fields thereafter. Awaited but never fatal: a sale
   * must not fail because its chat could not be opened.
   *
   * Opened BEFORE the social-media month below (2026-10-03): a renewal's month gives its team
   * their jobs straight away, and each job joins this room — it has to exist first.
   */
  await ensureSaleOrderChat({
    orderId: id,
    category: item.category,
    businessName: saleFields.businessName,
    clientName: saleFields.clientName,
    clientPhone: saleFields.clientPhone,
    soldByUid: lead.assignedTo,
    soldByName,
    salesAdminUid: salesAdminId,
  });

  /**
   * A social-media month gets its plan the moment it is sold.
   *
   * Not at assignment time, which is where it would be more convenient to put it: the plan is
   * what was PROMISED, and the person who knows that is the one who just got off the phone. By
   * the time the month reaches the tech team it is a checklist of eight posters and eight ads on
   * the right accounts, waiting for titles and dates, rather than a package name somebody has to
   * interpret. Idempotent, and never fatal — see `ensureCampaignForOrder`.
   */
  if (item.category === "social_media_management") {
    await ensureCampaignForOrder(campaignInputFromSale({
      order: {
        id,
        leadId: lead.id,
        saleItemKey: saleFields.saleItemKey,
        clientPhone: saleFields.clientPhone,
        clientPhoneId: saleFields.clientPhoneId,
        clientName: saleFields.clientName,
        businessName: saleFields.businessName,
        soldBy: lead.assignedTo,
        salesAdminId,
      },
      item,
      soldByName,
    }), { create: params.createMonth !== false });
  }
}

/**
 * Create (or refresh) the Order for a just-verified sale item. Idempotent: re-verifying the same
 * sale never duplicates, and an order that progressed past "unassigned" keeps its lifecycle.
 * Never throws — the sales-approval flow must not break if this fails.
 *
 * A sale RECORDED or EDITED from the sale form no longer comes here (2026-10-08): it goes through
 * `services/sales`, which writes the sale and its order in one transaction. This remains for the
 * approvals, the held-sale release and an older sale's month being set up again.
 */
export async function upsertOrderForSale(params: {
  lead: Lead;
  item: SaleDetail;
  itemIndex: number;
  soldByName: string;
  /** The sales admin who owns this order for client-visibility. Defaults to `verifierUid`. */
  salesAdminId?: string | null;
  /** The verifying sales admin, when this fires on approval. Absent when it fires at sale time. */
  verifierUid?: string | null;
  /** True when a sales admin has approved the sale. Sale-time creation passes false. */
  saleVerified?: boolean;
  /**
   * Ring the tech side's "new order" bell when the order is created (default). The tech side setting
   * an older sale's month up again (services/smmSetup) passes false — they are the tech side, and an
   * order rebuilt for a sale made weeks ago is not news to anybody. Since 2026-10-15 false also leaves a
   * missing social-media month to that setup (`afterOrderWrite` `createMonth`), which makes it on its
   * own dates without a renewal's live side effects (links, jobs, "renewed" bells).
   */
  announce?: boolean;
}): Promise<void> {
  const { lead, item, itemIndex, soldByName } = params;
  const salesAdminId = params.salesAdminId ?? params.verifierUid ?? null;
  // A renewal announces itself — "renewed, same team on it" — from `ensureCampaignForOrder`.
  const announce = params.announce !== false
    && !(item.category === "social_media_management" && item.smm?.renewalOf);

  /*
    ── A discount over the member's 10% no longer holds the order back (2026-10-05, owner) ──────
    Until today a sale with more than 10% off had NO order until the sales admin approved the price,
    so the client waited on an approval queue before anybody could start. The owner's rule now: every
    sale reaches the tech side the moment it is recorded, discount or not. The approval itself is
    unchanged — the sale stays pending in Sales Approvals with its "over the limit" badge, commission
    still counts only verified sales, and a sale the sales admin rejects is pulled from the queue as
    any rejected sale is (`cancelOrderForSale`, which flags work already out with a member).
  */
  try {
    const saleFields = orderSaleFields(lead, item, itemIndex, soldByName, salesAdminId);
    const id = orderDocId(lead.id, item, itemIndex);
    const ref = doc(db, "orders", id);
    const progress = orderProgressForSale(item);

    const snap = await getDoc(ref);
    if (snap.exists()) {
      const patch = orderUpdateForSale(snap.data() as Order, saleFields, progress, params.saleVerified);
      // An order an admin permanently deleted stays deleted — never resurrect it from the sale.
      if (!patch) return;
      await updateDoc(ref, patch);
    } else {
      await setDoc(ref, newOrderForSale(saleFields, progress, !!params.saleVerified));

      /*
        Only here, in the create branch. The update branch above runs on every edit of the sale,
        and a re-announcement of a job already in production is noise the team learns to ignore.
        Awaited but never fatal: a sale must not fail because a bell could not be rung.
      */
      if (announce) {
        await notifyTechSideOfNewOrder({
          id,
          businessName: saleFields.businessName,
          category: item.category,
          soldByName,
          promise: item.promise ?? null,
        }).catch(() => { /* the order exists either way */ });
      }
    }

    // The client's chat and, for a social-media month, its plan (see `afterOrderWrite`) — not the plan when
    // the tech side is rebuilding this order to set the month up on its own dates (`announce: false`).
    await afterOrderWrite({ orderId: id, lead, item, saleFields, soldByName, salesAdminId, createMonth: params.announce !== false });
  } catch (err) {
    console.error("[orders] upsertOrderForSale failed:", err);
  }
}

/**
 * Hand the tech side the sales an older rule held back (2026-10-05).
 *
 * Until today a sale with more than the member's 10% off got no order until the sales admin approved
 * it. The rule changed (see `upsertOrderForSale`), but the sales recorded under the old one still have
 * no order and would only get one when somebody approves them — which is exactly the wait the owner
 * removed. So when a sales admin opens Sales Approvals, each pending sale whose discount still awaits
 * approval and has no order yet gets one now, as at sale time (`saleVerified: false`, the tech side's
 * "Pending approval" chip). One read per such sale; a sale that already has an order is left alone.
 * Never throws. Returns how many orders it made.
 */
export async function releaseHeldSales(
  leads: Lead[],
  soldByNameOf: (uid: string) => string,
): Promise<number> {
  let released = 0;
  for (const lead of leads) {
    const items = lead.saleItems || (lead.saleDetails ? [lead.saleDetails] : []);
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (item.verificationStatus !== "pending" || !discountAwaitingApproval(item)) continue;
      try {
        const snap = await getDoc(doc(db, "orders", orderDocId(lead.id, item, i)));
        if (snap.exists()) continue;
        await upsertOrderForSale({ lead, item, itemIndex: i, soldByName: soldByNameOf(lead.assignedTo), saleVerified: false });
        released += 1;
      } catch (err) {
        console.warn("[orders] releaseHeldSales:", err);
      }
    }
  }
  return released;
}

/**
 * A sales admin took an approval back: the sale is pending again (2026-10-08).
 *
 * Since 2026-10-05 a pending sale is one the tech side already has, so its order stays where it is —
 * only marked "Pending approval" again. Revoking used to run `cancelOrderForSale`: a waiting order was
 * DELETED (and the pending sale then had no order, with nothing to ever make one again) and work already
 * out with a member was stopped. Only a REJECTED sale leaves the queue. An order that went missing is
 * made again, as at sale time. Never throws.
 */
export async function markOrderSaleUnverified(params: {
  lead: Lead;
  item: SaleDetail;
  itemIndex: number;
  soldByName: string;
  salesAdminId?: string | null;
}): Promise<void> {
  const { lead, item, itemIndex, soldByName } = params;
  try {
    const ref = doc(db, "orders", orderDocId(lead.id, item, itemIndex));
    const snap = await getDoc(ref);
    const order = snap.exists() ? (snap.data() as Order) : null;
    if (order && (order.deleted || order.status === "deleted")) return;
    // Missing, or cancelled by a rejection being taken back: back in the queue exactly as a
    // re-approval brings it back (the order, its chat and its month), then marked unapproved.
    if (!order || order.status === "cancelled") {
      await upsertOrderForSale({ lead, item, itemIndex, soldByName, salesAdminId: params.salesAdminId ?? null, saleVerified: false });
    }
    if ((await getDoc(ref)).exists()) {
      await updateDoc(ref, { saleVerified: false, updatedAt: serverTimestamp() });
    }
  } catch (err) {
    console.error("[orders] markOrderSaleUnverified failed:", err);
  }
}

/**
 * Append a sales member's update note to an assigned order and tell the people doing the work.
 *
 * A free-text note for the people doing the work. Since 2026-10-08 the sale itself can be edited
 * after assignment too (services/sales.updateSale changes the job and tells the tech side); a note is
 * for what the form has no field for. Never throws.
 */
export async function addOrderUpdateNote(params: {
  order: Order;
  text: string;
  byName: string;
}): Promise<void> {
  const { order, text, byName } = params;
  const trimmed = text.trim();
  if (!trimmed) return;
  try {
    const note: OrderUpdateNote = { at: Timestamp.now(), byName, text: trimmed };
    await updateDoc(doc(db, "orders", order.id), {
      updateNotes: arrayUnion(note),
      updatedAt: serverTimestamp(),
    });
    const recipients = [order.assignedTo, order.techAdminId].filter((u): u is string => !!u);
    for (const userId of Array.from(new Set(recipients))) {
      await sendNotification({
        userId,
        type: "order_update_note",
        title: "Client update on an order",
        message: `${byName} added a note for "${order.businessName || "an order"}": ${trimmed}`,
        link: "/tech/my-work",
      });
    }
  } catch (err) {
    console.error("[orders] addOrderUpdateNote failed:", err);
  }
}

/**
 * An order's source sale left "verified" (rejected / revoked / deleted). Remove it from the tech
 * queue: delete if still unassigned, otherwise mark cancelled and notify the tech admin.
 * Never throws.
 */
export async function cancelOrderForSale(params: {
  leadId: string;
  item: SaleDetail;
  itemIndex: number;
  /**
   * Set when a sales member deleted the sale outright (rather than an admin rejecting it). Work
   * already assigned is flagged instead of disappearing, so the tech side finds out.
   *
   * No screen passes it since 2026-10-08: a sale with work can no longer be deleted, and one without is
   * deleted by services/sales.deleteSale. Jobs flagged before keep their `saleDeleted` banner.
   */
  deletedByName?: string | null;
}): Promise<void> {
  const { leadId, item, itemIndex, deletedByName } = params;
  try {
    const id = orderDocId(leadId, item, itemIndex);
    const ref = doc(db, "orders", id);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const order = { id: snap.id, ...snap.data() } as Order;
    // A permanently-deleted order stays deleted — the sale going away doesn't revive it.
    if (order.deleted || order.status === "deleted" || order.status === "cancelled") return;

    // Nothing has started yet: the order can simply go.
    // `saleWithdrawn`: a renewal month going with its sale un-renews the month before it (2026-10-05).
    if (order.status === "unassigned") {
      await deleteDoc(ref);
      await deleteCampaignsForOrders([id], { saleWithdrawn: true });
      return;
    }

    // Work is already out with a member. Cancel the order, but make the reason loud: flag the
    // work assignment itself and tell the people holding it, so nobody keeps building a dead ad.
    await updateDoc(ref, {
      status: "cancelled",
      ...(deletedByName ? { saleDeleted: true, saleDeletedByName: deletedByName, saleDeletedAt: Timestamp.now() } : {}),
      updatedAt: serverTimestamp(),
    });

    // A cancelled order is a dead job, so its month comes off everybody's board too. Reversible:
    // re-approving the sale runs `upsertOrderForSale`, which revives both (and re-links a renewal).
    await setCampaignRemovedForOrders([id], true, { saleWithdrawn: true });

    if (order.workAssignmentId && deletedByName) {
      try {
        await updateDoc(doc(db, "work_assignments", order.workAssignmentId), {
          saleDeleted: true,
          saleDeletedByName: deletedByName,
          saleDeletedAt: Timestamp.now(),
        });
      } catch { /* the order is already flagged; a missing work doc is not fatal */ }
    }

    const business = order.businessName || "a client";
    const recipients = [order.assignedTo, order.techAdminId].filter((u): u is string => !!u);
    for (const userId of Array.from(new Set(recipients))) {
      await sendNotification({
        userId,
        type: "order_cancelled",
        title: deletedByName ? "Sale deleted — stop this work" : "Order Cancelled",
        message: deletedByName
          ? `${deletedByName} deleted the sale for "${business}". The work assigned for it is no longer needed — check before continuing.`
          : `The sale for "${business}" was reverted — its order/work was cancelled.`,
        link: "/tech/my-work",
      });
    }
  } catch (err) {
    console.error("[orders] cancelOrderForSale failed:", err);
  }
}

/** Mark an order's work as completed by the member (before tech verification). Never throws. */
export async function markOrderCompleted(orderId: string): Promise<void> {
  try {
    const ref = doc(db, "orders", orderId);
    const snap = await getDoc(ref);
    // A deleted order stays deleted — completing its (orphaned) work must not resurrect it.
    if (snap.exists() && ((snap.data() as Order).deleted || (snap.data() as Order).status === "deleted")) return;
    await updateDoc(ref, {
      status: "completed",
      completedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    console.error("[orders] markOrderCompleted failed:", err);
  }
}

/**
 * Send an order's work back to "in progress" (member undid completion, or admin sent it back for
 * edits). Only affects already-delivered states so the order re-enters the active queue and its
 * deadline alerts resume. Re-verification is idempotent, so reverting a verified order is safe.
 * Never throws.
 */
export async function revertOrderToAssigned(orderId: string): Promise<void> {
  try {
    const ref = doc(db, "orders", orderId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const status = (snap.data() as Order).status;
    if (status !== "completed" && status !== "verified") return;
    await updateDoc(ref, { status: "assigned", completedAt: null, updatedAt: serverTimestamp() });
  } catch (err) {
    console.error("[orders] revertOrderToAssigned failed:", err);
  }
}

/**
 * The unassigned order for a client's number, if one is waiting.
 *
 * The tech team often assigns work straight from Work Assign instead of picking the order out of
 * the queue. Without this, the sale's order sat in "unassigned" forever while the work was already
 * being done. Matching on the client's phone number lets a manual assignment adopt its order, so
 * both sides stay in step. Prefers an order of the same category; otherwise takes the oldest one.
 * Never throws.
 */
export async function findUnassignedOrderForPhone(phone: string, category?: string): Promise<Order | null> {
  const phoneId = phoneLockId(phone);
  if (!phoneId) return null;
  try {
    const snap = await getDocs(query(
      collection(db, "orders"),
      where("clientPhoneId", "==", phoneId),
      where("status", "==", "unassigned"),
    ));
    const candidates = snap.docs
      .map((d) => ({ id: d.id, ...d.data() } as Order))
      .filter((o) => !o.deleted && !o.workAssignmentId)
      .sort((a, b) => (a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0));
    if (candidates.length === 0) return null;
    return candidates.find((o) => o.category === category) ?? candidates[0];
  } catch (err) {
    console.error("[orders] findUnassignedOrderForPhone failed:", err);
    return null;
  }
}

/** One-off fetch of a single order — used when Work Assign opens from the Orders queue. */
export async function fetchOrder(orderId: string): Promise<Order | null> {
  try {
    const snap = await getDoc(doc(db, "orders", orderId));
    return snap.exists() ? ({ id: snap.id, ...snap.data() } as Order) : null;
  } catch (err) {
    console.error("[orders] fetchOrder failed:", err);
    return null;
  }
}

/**
 * Send an assigned order back to the unassigned queue — the tech team deleted its work assignment,
 * so the sale is un-delivered but not lost. Clears the assignment links; the order can be picked
 * up again (or, once back in "unassigned", deleted by the sales member). Never throws.
 */
export async function revertOrderToUnassigned(orderId: string): Promise<void> {
  try {
    const ref = doc(db, "orders", orderId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const status = (snap.data() as Order).status;
    // "deleted" included: a purged order must never be flipped back into the queue.
    if (status === "unassigned" || status === "cancelled" || status === "verified" || status === "deleted") return;
    await updateDoc(ref, {
      status: "unassigned",
      workAssignmentId: null,
      assignedTo: null,
      assignedToName: null,
      techAdminId: null,
      completedAt: null,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    console.error("[orders] revertOrderToUnassigned failed:", err);
  }
}

/**
 * The unassigned orders that are really duplicates of work the tech team already did by hand.
 *
 * Before the sales→orders pipeline existed, tech members were assigned ad work directly in Work
 * Assign. Those sales still generate an order, so the queue fills with entries for jobs that are
 * already being handled outside it. An order is "already handled" when a work assignment exists
 * for the same client number and category that this order didn't create. Pure, so it can be
 * previewed and tested before anything is written.
 */
export function findReconcilableOrders(orders: Order[], assignments: WorkAssignment[]): Order[] {
  const digits = (v?: string | null) => (v ? normalizePhone(v).replace(/\D/g, "") : "");
  const DAY_MS = 24 * 60 * 60 * 1000;
  /** Work can predate its order slightly (the sale was recorded after the job went out). */
  const GRACE_MS = 7 * DAY_MS;

  const assignedMs = (a: WorkAssignment): number => {
    const stamp = (a.assignedAt as { seconds?: number } | undefined)?.seconds;
    if (stamp) return stamp * 1000;
    // The local day of the UTC `assignedAtIso` (its first ten characters are the UTC day).
    const day = a.date || localDayOfInstant(a.assignedAtIso);
    const parsed = day ? Date.parse(`${day}T12:00:00`) : NaN;
    return Number.isFinite(parsed) ? parsed : 0;
  };

  // Candidate work, grouped by "phone|category" and oldest first, each usable only once.
  const pool = new Map<string, { ms: number; used: boolean }[]>();
  for (const a of assignments) {
    const d = digits(a.businessWhatsapp);
    if (!d) continue;
    const key = `${d}|${a.category}`;
    const list = pool.get(key);
    const entry = { ms: assignedMs(a), used: false };
    if (list) list.push(entry);
    else pool.set(key, [entry]);
  }
  for (const list of pool.values()) list.sort((x, y) => x.ms - y.ms);

  return orders
    // An order somebody deliberately put back is never swept again — otherwise "restore" and
    // "clean up already-done" fight each other and the sweep always wins.
    .filter((o) => o.status === "unassigned" && !o.workAssignmentId && !o.deleted && !o.restoredAt)
    // Oldest order first, so the oldest matching job is claimed by the oldest order.
    .sort((a, b) => (a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0))
    .filter((o) => {
      const d = digits(o.clientPhone);
      if (!d) return false;
      const list = pool.get(`${d}|${o.category}`);
      if (!list) return false;

      // The job must plausibly BE this sale's job: not one from long before the sale existed.
      // Without this, a repeat client's brand-new order matched the ad we did for them months
      // ago and was swept out of the queue as "already done".
      const orderMs = (o.createdAt?.seconds || 0) * 1000;
      const earliest = orderMs ? orderMs - GRACE_MS : Number.NEGATIVE_INFINITY;

      // One job can only account for one order — two sales need two jobs.
      const match = list.find((w) => !w.used && w.ms >= earliest);
      if (!match) return false;
      match.used = true;
      return true;
    });
}

/**
 * Retire the reconcilable orders in one batched write — they leave the active queue (status
 * "verified" drops out of `activeOrdersQuery`) and are flagged so a later re-verify won't revive
 * them. Returns how many were retired.
 */
export async function reconcileManualOrders(orders: Order[], actor?: ActivityActor | null): Promise<number> {
  const BATCH_LIMIT = 400;
  let batch = writeBatch(db);
  let n = 0;
  let total = 0;
  for (const o of orders) {
    batch.update(doc(db, "orders", o.id), {
      status: "verified",
      reconciledManually: true,
      // Who swept it, so "why is this order not in the queue?" has an answer on the order itself.
      ...(actor ? { retiredBy: actor.uid, retiredByName: actor.name } : {}),
      retiredAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    n += 1;
    total += 1;
    if (n >= BATCH_LIMIT) { await batch.commit(); batch = writeBatch(db); n = 0; }
  }
  if (n > 0) await batch.commit();
  await logTechActivity({
    actor, action: "cleaned_up_orders",
    details: { count: total, orders: summariseOrders(orders) },
  });
  return total;
}

/** The few fields that make a log line readable a month later, without copying the whole doc. */
function summariseOrders(orders: Order[]): { id: string; businessName: string; category: string; amount: number }[] {
  return orders.slice(0, 25).map((o) => ({
    id: o.id,
    businessName: o.businessName || o.clientName || "",
    category: o.category,
    amount: o.amount || 0,
  }));
}

/**
 * Permanently delete orders by id, in batches. Returns how many were deleted.
 *
 * This is a *tombstone*, not a hard delete. A hard-deleted order left no trace, so the next time
 * the sale was touched (a re-verify, an edit) `upsertOrderForSale` saw "no doc" and recreated it —
 * the "ghost" orders that kept coming back. Marking the doc `deleted` instead means the order drops
 * out of the active queue AND the recreation paths recognise it and leave it dead.
 *
 * The actor is recorded because this is destructive and silent: the SALE survives a deleted order,
 * so a client who has paid can end up with nothing to deliver and no trace of who decided that.
 */
export async function deleteOrders(orders: Order[], actor?: ActivityActor | null): Promise<number> {
  const BATCH_LIMIT = 400;
  let batch = writeBatch(db);
  let n = 0;
  let total = 0;
  for (const o of orders) {
    batch.update(doc(db, "orders", o.id), {
      status: "deleted",
      deleted: true,
      deletedAt: serverTimestamp(),
      ...(actor ? { deletedBy: actor.uid, deletedByName: actor.name || "" } : {}),
      // Cut the link so a deleted order's work can't later flip it back to a live status.
      workAssignmentId: null,
      updatedAt: serverTimestamp(),
    });
    n += 1;
    total += 1;
    if (n >= BATCH_LIMIT) { await batch.commit(); batch = writeBatch(db); n = 0; }
  }
  if (n > 0) await batch.commit();

  /*
    A social-media month belongs to its order. Removing the order without it left the assigned
    member still looking at the client on their Social Media list, still being reminded about its
    posts, and still able to record work against a job that no longer exists.
  */
  await setCampaignRemovedForOrders(orders.map((o) => o.id), true);

  await logTechActivity({
    actor, action: "deleted_orders",
    details: { count: total, orders: summariseOrders(orders) },
  });
  return total;
}

/**
 * Put removed orders back in the queue — the undo for a delete or a "clean up already-done" sweep.
 *
 * Both of those are one click and neither could be taken back, which is how three paid-for sales
 * became one deliverable job with nobody able to say what happened to the other two. Restoring
 * clears every flag that keeps an order out of the queue AND out of `upsertOrderForSale`'s
 * recreation path, so the order behaves exactly like a fresh unassigned one.
 *
 * Deliberately NOT offered for an order that was genuinely delivered: that work is done, and
 * pushing it back into "not assigned" would ask the team to build the same ad twice.
 */
export async function restoreOrders(orders: Order[], actor?: ActivityActor | null): Promise<number> {
  const BATCH_LIMIT = 400;
  let batch = writeBatch(db);
  let n = 0;
  let total = 0;
  for (const o of orders) {
    batch.update(doc(db, "orders", o.id), {
      status: "unassigned",
      deleted: false,
      deletedAt: null,
      deletedBy: null,
      deletedByName: null,
      reconciledManually: false,
      retiredAt: null,
      retiredBy: null,
      retiredByName: null,
      // A restored order is nobody's yet — it goes back to the front of the queue, not to whoever
      // happened to hold it before it was removed.
      workAssignmentId: null,
      assignedTo: null,
      assignedToName: null,
      techAdminId: null,
      completedAt: null,
      ...(actor ? { restoredBy: actor.uid, restoredByName: actor.name || "" } : {}),
      restoredAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    n += 1;
    total += 1;
    if (n >= BATCH_LIMIT) { await batch.commit(); batch = writeBatch(db); n = 0; }
  }
  if (n > 0) await batch.commit();

  // The month comes back with the order. Only one this took away, though — a month that had
  // genuinely finished or renewed keeps the status it earned.
  await setCampaignRemovedForOrders(orders.map((o) => o.id), false);

  await logTechActivity({
    actor, action: "restored_orders",
    details: { count: total, orders: summariseOrders(orders) },
  });
  return total;
}

/**
 * Purge orders for good — the doc is removed from Firestore, not tombstoned.
 *
 * Deliberately the ONLY hard delete in the pipeline, and the only one behind a role check
 * (`canPurgeOrders`). Everything else that "deletes" an order writes a tombstone, because a
 * hard-deleted order used to be silently recreated the next time its sale was touched. That risk is
 * still real, so this is the last step of a two-stage bin rather than an alternative to it: an order
 * reaches Removed first, someone looks at it there, and only then can the tech admin clear it out.
 *
 * The activity log entry is written BEFORE the delete and is all that survives — which is the point.
 * Once the doc is gone the only record that this sale ever had an order is that log line, so it
 * carries the business name, category and amount rather than just an id.
 */
export async function purgeOrders(orders: Order[], actor?: ActivityActor | null): Promise<number> {
  await logTechActivity({
    actor,
    action: "purged_orders",
    details: { count: orders.length, orders: summariseOrders(orders) },
  });

  const BATCH_LIMIT = 400;
  let batch = writeBatch(db);
  let n = 0;
  let total = 0;
  for (const o of orders) {
    batch.delete(doc(db, "orders", o.id));
    n += 1;
    total += 1;
    if (n >= BATCH_LIMIT) { await batch.commit(); batch = writeBatch(db); n = 0; }
  }
  if (n > 0) await batch.commit();

  /**
   * The conversation goes with the order it was about.
   *
   * A room now opens with the sale and is keyed on the order, so erasing the order without it
   * would leave an orphaned chat — reachable by anyone still holding the link, about a job that
   * officially never happened. This is the one deletion in the pipeline that leaves nothing
   * behind, and the chat is part of "nothing".
   */
  await Promise.all(orders.map((o) => deleteOrderChat(o.id)));

  // And the month's plan, for the same reason: this deletion leaves nothing behind, and a campaign
  // keyed on an order id that no longer resolves is exactly the kind of nothing it must not leave.
  await deleteCampaignsForOrders(orders.map((o) => o.id));

  return total;
}

/**
 * Who may clear an order out of Removed for good.
 *
 * A team leader can take a job out of the queue — that is delivery management, and it is reversible
 * because the order only moves to Removed. Erasing the record is not reversible and not theirs: the
 * sale behind it is money, and the only remaining trace afterwards is a log line. So the bin has two
 * different keys, and this is the second one.
 */
export function canPurgeOrders(role?: string | null): boolean {
  return role === "tech_admin";
}

/** Scoped query for the tech Orders queue — ACTIVE orders only (verified/cancelled drop out). */
export function activeOrdersQuery(): Query<DocumentData> {
  return query(collection(db, "orders"), where("status", "in", [...ACTIVE_ORDER_STATUSES]));
}

/** How many past orders one page of history pulls. */
export const ORDER_HISTORY_PAGE = 300;

/**
 * The orders that have LEFT the queue — delivered, swept as already-done, or deleted.
 *
 * Ordered by `updatedAt` rather than filtered by status, for two reasons. Firestore would need a
 * composite index for `status == x` + `orderBy(createdAt)`, which is a deploy nobody can do from
 * inside the app; and "most recently changed" is the right window anyway — the question this
 * answers is "what happened to the order I was just looking for", not "list everything ever sold".
 *
 * Not a live subscription and not loaded with the page: history is only fetched when someone opens
 * a history tab, so the daily read budget still goes on the ~40 orders that are actually in play.
 */
export async function fetchOrderHistory(
  max: number = ORDER_HISTORY_PAGE,
): Promise<{ rows: Order[]; scanned: number }> {
  try {
    const snap = await getDocs(query(
      collection(db, "orders"),
      orderBy("updatedAt", "desc"),
      limit(max),
    ));
    const rows = snap.docs
      .map((d) => ({ id: d.id, ...d.data() } as Order))
      .filter((o) => !(ACTIVE_ORDER_STATUSES as readonly string[]).includes(o.status));
    // `scanned` is orders read, not rows returned — the caller needs it to know whether asking for
    // more would find anything, which the filtered count cannot tell it.
    return { rows, scanned: snap.size };
  } catch (err) {
    console.error("[orders] fetchOrderHistory failed:", err);
    return { rows: [], scanned: 0 };
  }
}

/**
 * Why an order is no longer in the queue — the one thing the queue could never tell anyone.
 *
 * "verified" covers both work that was delivered and verified AND the backlog that the "clean up
 * already-done" button retired, which are very different facts about a sale. They are separated
 * here by the flag that sweep leaves behind.
 */
export type OrderExitReason = "delivered" | "swept" | "deleted" | "cancelled";

export function orderExitReason(order: Order): OrderExitReason | null {
  if (order.deleted || order.status === "deleted") return "deleted";
  if (order.status === "cancelled") return "cancelled";
  if (order.status === "verified") return order.reconciledManually ? "swept" : "delivered";
  return null;
}

/** A swept or deleted order can come back; delivered work cannot be un-delivered. */
export function isRestorableOrder(order: Order): boolean {
  const reason = orderExitReason(order);
  return reason === "deleted" || reason === "swept" || reason === "cancelled";
}

/**
 * On-open deadline sweep (no Blaze cron in Phase 1): from the already-loaded orders, notify whoever
 * is CURRENTLY doing each still-outstanding order that is near/overdue. Throttled via
 * `lastDeadlineNotifiedAt`. Fire-and-forget.
 *
 * ── Why this needs the work assignments, not just the orders ──────────────────────────────────
 * An order carries its own copy of who it went to and whether it is done, and both copies go stale:
 *
 *   • `assignedTo` is written once when the order is handed out and is NOT rewritten when an admin
 *     moves the job to someone else. Reading it sent "your delivery is overdue" to a member who had
 *     not had that job for days, while the person actually doing it heard nothing. (utils/orderQueue
 *     already knew this — `orderAssignee` prefers the assignment for exactly this reason.)
 *   • `status` stays "assigned" whenever `markOrderCompleted` could not run — the work had no order
 *     linked to it when it was completed, or the write failed. The work is finished; the order does
 *     not know, and keeps chasing it.
 *
 * The work assignment is the truth on both counts, so the sweep now joins to it: no alert is ever
 * sent for work that is already delivered, and the one that is sent goes to the person holding it.
 */
export async function notifyDueOrdersOnOpen(
  orders: Order[],
  assignments: WorkAssignment[] = [],
  now: number = Date.now(),
): Promise<void> {
  const THROTTLE_MS = 6 * 60 * 60 * 1000;
  const byOrderId = new Map<string, WorkAssignment>();
  for (const a of assignments) if (a.orderId) byOrderId.set(a.orderId, a);

  /**
   * The team leaders over one tech admin, read at most once per sweep.
   *
   * A sweep can find a dozen late orders at once, and every one of them belongs to the same admin
   * in practice — so resolving the leaders per order would be a dozen identical `users` queries on
   * a free-tier read budget. Cached by admin uid, and a failed lookup caches its empty answer too:
   * retrying it once per late order is the same waste in a different shape.
   */
  const leaderCache = new Map<string, string[]>();
  const leadersOf = async (techAdminId: string | null | undefined): Promise<string[]> => {
    if (!techAdminId) return [];
    const cached = leaderCache.get(techAdminId);
    if (cached) return cached;
    let uids: string[] = [];
    try {
      const snap = await getDocs(query(
        collection(db, "users"),
        where("role", "==", "tech_team_leader"),
        where("createdBy", "==", techAdminId),
      ));
      uids = snap.docs.map((d) => d.id);
    } catch (err) {
      console.error("[orders] team-leader lookup failed:", err);
    }
    leaderCache.set(techAdminId, uids);
    return uids;
  };

  for (const order of orders) {
    // Waiting for the client: the clock stands still, so nobody is chased (2026-12-24).
    if (order.status !== "assigned" || !order.promise || order.clientHold?.since) continue;

    const work = byOrderId.get(order.id);
    // Delivered work is never late, whatever the order still says.
    if (work && (work.status === "completed" || work.status === "verified")) continue;

    // The member holding it now. The assignment wins; the order's copy is only a fallback for
    // orders whose work record hasn't loaded (or predates the link).
    const assignee = work?.assignedTo || order.assignedTo;
    if (!assignee) continue;

    const state = deadlineState(promiseDueMs(order.promise), now);
    if (state === "ok") continue;
    const lastMs = tsToMs(order.lastDeadlineNotifiedAt);
    if (lastMs && now - lastMs < THROTTLE_MS) continue;

    /**
     * Everyone who has to act on a late delivery — not only the person making it.
     *
     * The alert used to go to the assignee alone, which is the one person who already knows. The
     * client rings the SALES MEMBER, who had no idea their 24-hour promise had gone; and the job
     * of moving work around belongs to the TEAM LEADER and the tech admin, neither of whom heard
     * until somebody complained. All four now hear once, on the same throttle.
     *
     * Deduped because these overlap constantly: a team leader assigning work to themselves is both
     * the assignee and a leader, and would otherwise be told twice about their own job.
     */
    const audience = Array.from(new Set([
      assignee,
      order.soldBy,
      order.techAdminId,
      ...(await leadersOf(order.techAdminId)),
    ].filter((uid): uid is string => !!uid)));

    const business = order.businessName || "Client work";
    const nearOrPast = state === "overdue" ? "past its" : "near its";
    // The seller is told what to do about it, which is not the same instruction the maker gets:
    // they are the one who can find out whether the client is the reason and move the deadline.
    const messageFor = (uid: string) => uid === assignee
      ? `"${business}" is ${nearOrPast} ${order.promise!.label} promise. Please deliver.`
      : uid === order.soldBy
        ? `"${business}" you sold is ${nearOrPast} ${order.promise!.label} promise. If the client held it up, you can extend the delivery time once.`
        : `"${business}" is ${nearOrPast} ${order.promise!.label} promise${order.assignedToName ? ` with ${order.assignedToName}` : ""}.`;

    try {
      await Promise.all(audience.map((uid) => sendNotification({
        userId: uid,
        type: "work_deadline",
        title: state === "overdue" ? "Delivery overdue" : "Delivery due soon",
        message: messageFor(uid),
        /*
          One alert per order, per state, per deadline, per recipient — written ONCE (2026-10-19).
          Without `once` the key was rewritten whole every 6 hours that anybody opened Orders: back as
          unread, a fresh push on the phone. A salesperson with many late jobs (Kusuma) got deadline
          alerts all day, for the same orders. The key is the one already in use, so every alert sent
          before this counts as delivered (no burst on release); an EXTENDED promise is a new deadline
          and gets its own key, so it is told once more.
        */
        dedupeKey: `work_deadline_${order.id}_${state}${order.promise.extension ? "_ext" : ""}${order.promise.heldMs ? `_h${promiseDueMs(order.promise)}` : ""}_${uid}`,
        once: true,
      })));
      await updateDoc(doc(db, "orders", order.id), { lastDeadlineNotifiedAt: serverTimestamp() });
    } catch (err) {
      console.error("[orders] deadline notify failed:", err);
    }
  }
}

/**
 * Move a delivery promise out by its one allowed extension.
 *
 * Written on the ORDER, which is the document both sides can write, and mirrored onto the work
 * assignment so the member's own deadline chip and the tech-side sort agree with it. The sale's
 * copy of the promise is deliberately left alone: it records what was PROMISED at the sale, and
 * rewriting it would erase the fact that an extension ever happened.
 *
 * Refuses a second extension at the point of writing as well as in the UI — two people can be
 * looking at the same overdue job, and the check that matters is the one next to the write.
 */
export async function extendOrderPromise(params: {
  order: Order;
  hours?: number;
  reason?: string | null;
  actor: { uid: string; name: string; role: UserRole };
  /** The work assignment fulfilling this order, when one is loaded — its promise is mirrored too. */
  assignment?: WorkAssignment | null;
}): Promise<{ ok: boolean; message: string }> {
  const { order, hours, reason, actor, assignment } = params;

  const verdict = canExtendPromise({
    promise: order.promise,
    role: actor.role,
    uid: actor.uid,
    assigneeUid: assignment?.assignedTo || order.assignedTo,
    soldBy: order.soldBy,
  });
  if (!verdict.allowed) return { ok: false, message: verdict.reason };

  const next = extendPromise(order.promise!, {
    hours, uid: actor.uid, name: actor.name, role: actor.role, reason,
  });

  try {
    await updateDoc(doc(db, "orders", order.id), {
      promise: next,
      // The throttle is cleared so the next sweep can speak about the NEW deadline. Left in place,
      // an order extended an hour after its overdue alert would stay silent through the whole
      // extension and then be told nothing when that one ran out too.
      lastDeadlineNotifiedAt: null,
      updatedAt: serverTimestamp(),
    });
    if (assignment?.id) {
      await updateDoc(doc(db, "work_assignments", assignment.id), { promise: next }).catch(() => {});
    }

    /**
     * Everyone who was going to be told this job was late.
     *
     * An extension is the good news half of the same event, and it has to travel the same way: the
     * member is no longer late, and the seller and the leader need to know the deadline they are
     * about to chase has moved.
     */
    const audience = Array.from(new Set([
      assignment?.assignedTo || order.assignedTo,
      order.soldBy,
      order.techAdminId,
    ].filter((uid): uid is string => !!uid && uid !== actor.uid)));

    await Promise.all(audience.map((uid) => sendNotification({
      userId: uid,
      type: "work_deadline",
      title: "Delivery time extended",
      message: `"${order.businessName || "Client work"}" now has ${next.label} — extended by ${actor.name}${reason?.trim() ? `: ${reason.trim()}` : ""}.`,
      dedupeKey: `promise_extended_${order.id}_${uid}`,
    })));

    return { ok: true, message: `Delivery time is now ${next.label}.` };
  } catch (err) {
    console.error("[orders] extend promise failed:", err);
    return { ok: false, message: "Could not change the delivery time. Try again." };
  }
}

// ─── Multi-deliverable progress (social media month / bulk ads) ───────────────────────────────

/** Everyone who should hear about a change on this order, deduped, minus whoever made it. */
function progressAudience(order: Order, actorUid: string): string[] {
  const tracked = Object.values(order.progress?.tracks || {}).map((a) => a?.uid);
  return Array.from(new Set([...tracked, order.assignedTo, order.techAdminId]))
    .filter((u): u is string => !!u && u !== actorUid);
}

/**
 * Move one counter on an order.
 *
 * Written as an absolute value rather than an increment because two people can be looking at the
 * same month at once, and "set it to 5" from a screen showing 4 is a mistake that corrects itself
 * on the next render — whereas two "+1"s from the same stale 4 silently becomes 6.
 *
 * The whole progress object is rewritten in one update so `done`, the log and the completion stamp
 * can never disagree with each other.
 */
export async function updateOrderProgress(params: {
  order: Order;
  field: OrderProgressField;
  value: number;
  actor: Pick<AppUser, "uid" | "name">;
}): Promise<void> {
  const { order, field, value, actor } = params;
  const progress = order.progress;
  if (!progress) return;

  const target = progress.targets[field] || 0;
  // Clamped to the quota: a month owes eight ads, and "12 of 8 delivered" is a typo, not news.
  const next = Math.max(0, Math.min(target, Math.floor(Number(value) || 0)));
  const from = progress.done[field] || 0;
  if (next === from) return;

  const done = { ...progress.done, [field]: next };
  const updated: OrderProgress = {
    ...progress,
    done,
    log: [...(progress.log || []), { at: Timestamp.now(), byName: actor.name, field, from, to: next }].slice(-100),
  };
  const nowComplete = isProgressComplete(updated);
  updated.completedAt = nowComplete ? (progress.completedAt ?? Timestamp.now()) : null;

  await updateDoc(doc(db, "orders", order.id), { progress: updated, updatedAt: serverTimestamp() });

  // Tell the rest of the team, so a split job's other members see the shared count move.
  const label = order.businessName || "an order";
  for (const userId of progressAudience(order, actor.uid)) {
    await sendNotification({
      userId,
      type: nowComplete ? "order_progress_complete" : "order_progress",
      title: nowComplete ? "Order fully delivered" : "Progress updated",
      message: nowComplete
        ? `Everything on "${label}" is now delivered.`
        : `${actor.name} updated "${label}": ${next} of ${target} ${field}.`,
      link: "/tech/my-work",
      // One notification per order per counter per value — re-saving the same number is not news.
      dedupeKey: `order_progress_${order.id}_${field}_${next}_${userId}`,
    });
  }
}

/**
 * Mark one of the three jobs finished (or re-open it).
 *
 * Marking done also fills that job's counters to their target: a member saying "uploading is
 * finished" while the posted count sits at 3 of 8 leaves the order in a state nobody can read.
 * The two statements mean the same thing, so they are written together.
 */
export async function setOrderTrackComplete(params: {
  order: Order;
  track: OrderTrack;
  complete: boolean;
  actor: Pick<AppUser, "uid" | "name">;
}): Promise<void> {
  const { order, track, complete, actor } = params;
  const progress = order.progress;
  if (!progress) return;

  const completedTracks = complete
    ? Array.from(new Set([...(progress.completedTracks || []), track]))
    : (progress.completedTracks || []).filter((t) => t !== track);

  const done = { ...progress.done };
  if (complete) {
    for (const f of TRACK_FIELDS[track]) {
      if ((progress.targets[f] || 0) > 0) done[f] = progress.targets[f];
    }
  }

  const updated: OrderProgress = {
    ...progress,
    done,
    completedTracks,
    log: [
      ...(progress.log || []),
      { at: Timestamp.now(), byName: actor.name, field: track, from: null, to: complete ? 1 : 0 },
    ].slice(-100),
  };
  const nowComplete = isProgressComplete(updated);
  updated.completedAt = nowComplete ? (progress.completedAt ?? Timestamp.now()) : null;

  await updateDoc(doc(db, "orders", order.id), { progress: updated, updatedAt: serverTimestamp() });

  const label = order.businessName || "an order";
  const jobName = track.replace(/_/g, " ");
  for (const userId of progressAudience(order, actor.uid)) {
    await sendNotification({
      userId,
      type: "order_track_complete",
      title: complete ? "A job is finished" : "A job was re-opened",
      message: complete
        ? `${actor.name} marked ${jobName} complete on "${label}".`
        : `${actor.name} re-opened ${jobName} on "${label}".`,
      link: "/tech/my-work",
      dedupeKey: `order_track_${order.id}_${track}_${complete ? "done" : "open"}_${userId}`,
    });
  }
}

/** Put each job on a member. Recorded on the order; the work assignments are created separately. */
export async function setOrderTracks(params: {
  order: Order;
  tracks: Partial<Record<OrderTrack, { uid: string; name: string }>>;
}): Promise<void> {
  const { order, tracks } = params;
  if (!order.progress) return;
  await updateDoc(doc(db, "orders", order.id), {
    progress: { ...order.progress, tracks },
    updatedAt: serverTimestamp(),
  });

  /**
   * A social-media month's plan follows the same assignment.
   *
   * Assignment stays one action on the Orders queue rather than becoming two — one here and one on
   * the campaign — because two ways to say who is on a month is two ways for them to disagree, and
   * the member whose name is on only one of them is the one who never gets reminded.
   */
  if (order.progress.kind === "smm") {
    await mirrorTracksToCampaign(order.id, tracks).catch(() => { /* the order is assigned either way */ });
  }
}

/** The order's three tracks, as the campaign's three seats. Assistants are left alone. */
async function mirrorTracksToCampaign(
  orderId: string,
  tracks: Partial<Record<OrderTrack, { uid: string; name: string }>>,
): Promise<void> {
  const { fetchCampaign, setCampaignTeam } = await import("@/services/smm");
  const campaign = await fetchCampaign(orderId);
  if (!campaign) return;
  await setCampaignTeam(orderId, {
    ...campaign.team,
    creator: tracks.ad_creation ?? campaign.team.creator ?? null,
    publisher: tracks.social_upload ?? campaign.team.publisher ?? null,
    marketer: tracks.digital_marketing ?? campaign.team.marketer ?? null,
    assistants: campaign.team.assistants || [],
  });
}

// ─── Penalties ───────────────────────────────────────────────────────────────────────────────

/**
 * Charge a penalty for changes beyond what was committed.
 *
 * Recorded on the ORDER because both sides can add one — the sales member from the sale and the
 * tech admin from the queue — and the order is the document both roles already read and write.
 * A compact total is mirrored back onto the lead's sale item so the sales member's own screens
 * show it without paying for a second read.
 *
 * The penalty is never added to `order.amount` or the sale's `amount`. That is the whole point:
 * every revenue reader sums `amount`, so none of them can accidentally pay commission on a fine.
 */
export async function addOrderPenalty(params: {
  order: Order;
  clips: number;
  ratePerClip: number;
  clipType: PenaltyClipType;
  reason?: string | null;
  actor: Pick<AppUser, "uid" | "name" | "role"> & { createdBy?: string };
}): Promise<PenaltyEntry> {
  const { order, clips, ratePerClip, clipType, reason, actor } = params;

  const entry: PenaltyEntry = {
    id: `pen_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    clips: Math.max(1, Math.floor(Number(clips) || 0)),
    ratePerClip: Math.max(0, Number(ratePerClip) || 0),
    amount: penaltyAmount(clips, ratePerClip),
    clipType,
    reason: reason?.trim() || null,
    byId: actor.uid,
    byName: actor.name,
    byRole: actor.role,
    at: Timestamp.now(),
  };

  const totals = totalPenalties([...(order.penalties || []), entry]);
  await updateDoc(doc(db, "orders", order.id), {
    penalties: arrayUnion(entry),
    penaltyTotal: totals.total,
    penaltyClips: totals.clips,
    updatedAt: serverTimestamp(),
  });

  await mirrorPenaltyToSale(order, totals.total, totals.clips);

  // The tech admin decides what happens to the job; the sales member owns the client conversation.
  // Both need to know a charge was raised, whichever of them raised it.
  const recipients = Array.from(new Set([order.techAdminId, order.soldBy, order.assignedTo]))
    .filter((u): u is string => !!u && u !== actor.uid);
  for (const userId of recipients) {
    await sendNotification({
      userId,
      type: "order_penalty",
      title: "Penalty added",
      message: `${actor.name} added a penalty of ${entry.clips} clip${entry.clips === 1 ? "" : "s"} on "${order.businessName || "an order"}".`,
      link: "/tech-admin/orders",
      dedupeKey: `order_penalty_${entry.id}_${userId}`,
    });
  }

  // Money charged to a client on the tech side's say-so, so it belongs in the tech feed too.
  if (actor.role === "tech_admin" || actor.role === "tech_team_leader") {
    await logTechActivity({
      actor,
      action: "added_penalty",
      details: {
        orderId: order.id,
        businessName: order.businessName || order.clientName || "",
        clips: entry.clips,
        amount: entry.amount,
        clipType: entry.clipType,
        reason: entry.reason,
      },
    });
  }

  return entry;
}

/** Remove a penalty raised in error. Totals are recomputed from what is left. */
export async function removeOrderPenalty(params: {
  order: Order;
  penaltyId: string;
  actor?: ActivityActor | null;
}): Promise<void> {
  const { order, penaltyId, actor } = params;
  const existing = order.penalties || [];
  const removed = existing.find((p) => p.id === penaltyId);
  const remaining = existing.filter((p) => p.id !== penaltyId);
  if (remaining.length === existing.length) return;

  const totals = totalPenalties(remaining);
  await updateDoc(doc(db, "orders", order.id), {
    penalties: remaining,
    penaltyTotal: totals.total,
    penaltyClips: totals.clips,
    updatedAt: serverTimestamp(),
  });
  await mirrorPenaltyToSale(order, totals.total, totals.clips);

  if (actor && (actor.role === "tech_admin" || actor.role === "tech_team_leader")) {
    await logTechActivity({
      actor,
      action: "removed_penalty",
      details: {
        orderId: order.id,
        businessName: order.businessName || order.clientName || "",
        clips: removed?.clips ?? 0,
        amount: removed?.amount ?? 0,
      },
    });
  }
}

/**
 * Copy the penalty total onto the originating sale line.
 *
 * Best-effort and deliberately non-fatal: the order is the record that matters, and a sale whose
 * lead has since been deleted must not stop a tech admin from charging for wasted work.
 */
async function mirrorPenaltyToSale(order: Order, penaltyTotal: number, penaltyClips: number): Promise<void> {
  if (!order.leadId) return;
  /*
    Found by the sale's id, in a transaction (2026-10-08). It used `order.saleItemIndex` — where the
    sale sat when its order was made — so after an earlier sale on the lead was deleted, the penalty
    was written onto a DIFFERENT sale; and it wrote the whole list back from one read, over anything
    saved in between.
  */
  const saleId = order.saleId || saleIdOfOrderId(order.id);
  if (!saleId) return;
  try {
    const leadRef = doc(db, "leads", order.leadId);
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(leadRef);
      if (!snap.exists()) return;
      const items = withSaleIds(order.leadId, leadSaleItems(snap.data() as Lead));
      const index = findSaleIndex(order.leadId, items, saleId);
      if (index < 0) return;
      const updated = items.map((it, i) => (i === index ? { ...it, penaltyTotal, penaltyClips } : it));
      tx.update(leadRef, { saleItems: updated, saleDetails: updated[updated.length - 1] });
    });
  } catch (err) {
    console.error("[orders] mirrorPenaltyToSale failed:", err);
  }
}
