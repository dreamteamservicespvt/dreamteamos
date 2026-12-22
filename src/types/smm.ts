/**
 * Social Media Management — a sold month, as the people delivering it actually see it.
 *
 * ── Why this is not more counters on the order ────────────────────────────────────────────────
 * The order already carries `progress` for a social-media month: 8 ads, 8 posters, 16 posts, 8
 * campaigns. Those four numbers are the whole of what the app knew about a ₹20,000 retainer, and
 * they cannot answer a single question anybody actually asks — what are the eight posts, when do
 * they go up, on which account, has the client approved them, what did the ads cost, what were
 * they told, and why did a week go by.
 *
 * A retainer is not an order. An order is made once and handed over; a retainer is a promise kept
 * for thirty days in front of a client who is watching, and the renewal depends on being able to
 * show it. So a month gets a document of its own, holding the plan, the approvals, the ads, the
 * money and the trail — and the order's four counters are DERIVED from it (see
 * services/smm.syncOrderProgress), so every screen that already reads them keeps working.
 *
 * ── Why its own collection ────────────────────────────────────────────────────────────────────
 * The order document is streamed by the whole tech department on the Orders queue. A month's plan
 * is thirty content items, a day report per campaign, a budget ledger and an approval trail —
 * kilobytes that change several times a day. On the order, ticking one post would re-push the
 * entire orders snapshot to every screen in the company. This runs on the Firebase free tier; that
 * is a quota decision, not a taste one.
 */

/** The accounts a month can be sold for. Values are stable — they are written to Firestore. */
export type SmmPlatform = "instagram" | "facebook" | "youtube" | "linkedin" | "x";

export const SMM_PLATFORMS: { key: SmmPlatform; label: string; short: string }[] = [
  { key: "instagram", label: "Instagram", short: "IG" },
  { key: "facebook", label: "Facebook", short: "FB" },
  { key: "youtube", label: "YouTube", short: "YT" },
  { key: "linkedin", label: "LinkedIn", short: "IN" },
  { key: "x", label: "X", short: "X" },
];

/**
 * The three things a month is made of.
 *
 * `real_video` is the client's own footage, edited and posted — the add-on the sales member sells
 * at a per-video rate on top of the package. It is a content kind rather than a separate product
 * because once the month starts it is planned, approved, scheduled and reported exactly like the
 * other two, and splitting it out would mean two of everything.
 */
export type SmmContentKind = "poster" | "ai_ad" | "real_video";

export const SMM_CONTENT_KINDS: { key: SmmContentKind; label: string; singular: string }[] = [
  { key: "poster", label: "Posters", singular: "Poster" },
  { key: "ai_ad", label: "AI Ads", singular: "AI Ad" },
  { key: "real_video", label: "Real videos", singular: "Real video" },
];

/**
 * Where one piece of content has got to.
 *
 * `approved` sits between "made" and "up" on purpose: nothing may be scheduled or posted without
 * it, and that is enforced in services/smm rather than left as a habit — see `POSTABLE_STATUSES`.
 */
export type SmmItemStatus =
  | "planned"
  | "in_progress"
  | "awaiting_approval"
  | "changes_requested"
  | "approved"
  | "scheduled"
  | "posted";

export const SMM_ITEM_STATUSES: { key: SmmItemStatus; label: string; tone: "idle" | "work" | "wait" | "ready" | "done" }[] = [
  { key: "planned", label: "Planned", tone: "idle" },
  { key: "in_progress", label: "Being made", tone: "work" },
  { key: "awaiting_approval", label: "Waiting on client", tone: "wait" },
  { key: "changes_requested", label: "Changes asked", tone: "wait" },
  { key: "approved", label: "Approved", tone: "ready" },
  { key: "scheduled", label: "Scheduled", tone: "ready" },
  { key: "posted", label: "Posted", tone: "done" },
];

/** The two states an item may not reach without a recorded approval. */
export const POSTABLE_STATUSES: SmmItemStatus[] = ["scheduled", "posted"];

/** A member on a campaign, stored by value so a card needs no second read to show a name. */
export interface SmmAssignee {
  uid: string;
  name: string;
}

export type SmmApprovalState = "not_sent" | "waiting" | "approved" | "changes";

/** One follow-up on a client who has not answered. Each one is a day the month did not move. */
export interface SmmApprovalChase {
  at: any;
  byName: string;
  /** How we chased — a call, a WhatsApp, a visit. Free text. */
  via?: string | null;
}

/**
 * What the client has said about one piece of content.
 *
 * ── Why the asking is stamped and not just the answer ─────────────────────────────────────────
 * "You didn't do the work" arrives a fortnight after the week the client spent not answering their
 * phone. The only defence is a record made at the time, by the person waiting, of when they asked
 * and how often they followed up. `askedAt` → `respondedAt` is that record, and the gap between
 * them is what `smmPlan.clientWaitDays` adds up for the monthly report.
 */
export interface SmmApproval {
  state: SmmApprovalState;
  askedAt?: any | null;
  respondedAt?: any | null;
  /** What they said when they finally answered — the change they wanted, or their blessing. */
  note?: string | null;
  /** Who recorded the answer. A client's approval is hearsay unless somebody signs for it. */
  byName?: string | null;
  chases?: SmmApprovalChase[];
}

export function blankApproval(): SmmApproval {
  return { state: "not_sent", askedAt: null, respondedAt: null, note: null, byName: null, chases: [] };
}

/** Whether extra work has been settled with the client, and how. */
export type SmmExtraCharge = "unbilled" | "billed" | "free";

/**
 * What a piece of extra work IS (2026-10-01) — a poster, or a promotional, wishes or cinematic video
 * of a stated length. Chosen from a list when it is added, so the seller and the monthly report say
 * exactly what was made instead of "an extra item". See smmPlan.SMM_EXTRA_WORK_TYPES.
 */
export type SmmExtraWorkType = "poster" | "promotional" | "wishes" | "cinematic";

/** One piece of content in the month's plan. */
export interface SmmContentItem {
  id: string;
  kind: SmmContentKind;
  /** What it is, in the client's words — "Dussehra offer", "Founder story". Blank until planned. */
  title: string;
  /** yyyy-MM-dd. Null while the month is still only a quota. */
  uploadDate: string | null;
  /** HH:mm, 24-hour. Null means "that day, time not fixed". */
  uploadTime: string | null;
  /** Which of the committed accounts this one goes on. */
  platforms: SmmPlatform[];
  /**
   * @deprecated No longer asked for, and nothing reads it.
   *
   * Both of these were tick boxes in the item dialog and both were noise: the team schedules in
   * whatever way suits the account on the day, and a story is not a thing anybody was counting
   * separately. Kept on the type only because items written while they existed still carry them —
   * a new item leaves them alone. See `targetsFromCommitments` for the counter that came off with
   * `story`.
   */
  scheduled?: boolean;
  /** @deprecated See `scheduled`. */
  story?: boolean;
  status: SmmItemStatus;
  approval: SmmApproval;
  /** Who makes it. Defaults to whoever holds ad creation on the order. */
  makerUid?: string | null;
  makerName?: string | null;
  /** Who puts it up. Defaults to whoever holds social uploading. */
  publisherUid?: string | null;
  publisherName?: string | null;
  /**
   * Beyond what was sold. The seller is told the day one of these is created, so they can collect
   * for it or decide out loud to give it away — which is a far better sentence at renewal than
   * silence.
   */
  extra: boolean;
  extraCharge?: SmmExtraCharge | null;
  extraAmount?: number | null;
  /** What the extra work is (absent on items added before the type was asked for). */
  extraType?: SmmExtraWorkType | null;
  /** A video's length, "32s" — absent for a poster. */
  extraDuration?: string | null;
  postedAt?: any | null;
  /**
   * Where it went live, one link per account.
   *
   * ── Why a link per account rather than one ────────────────────────────────────────────────────
   * A single post goes up on Instagram AND Facebook, and those are two different URLs. One field
   * meant the second one was pasted after a comma, or lost. They are also the whole point of the
   * update we send the group once something is live — "it's up, here it is" is only useful if the
   * "here" covers every account the client is paying for.
   */
  postUrls?: Partial<Record<SmmPlatform, string>> | null;
  /**
   * The single link items carried before `postUrls` existed.
   *
   * Still read, never written: `smmPlan.postLinks` folds it in so an older item keeps showing the
   * link somebody pasted, without a migration.
   */
  postUrl?: string | null;
  notes?: string | null;
  /**
   * A piece the PREVIOUS month owed and did not post, moved into this one (2026-10-03).
   *
   * Set only by `services/smm.moveUnpostedToMonth`. The piece is still owed — the client paid for it
   * last month — so it is counted in this month's commitments, and the chip says where it came from
   * so nobody mistakes it for this month's own quota.
   */
  carriedFrom?: { campaignId: string; label: string } | null;
  createdAt?: any;
  updatedAt?: any;
}

/** One day of a Meta campaign, as read off the dashboard. */
export interface SmmAdDayReport {
  /** yyyy-MM-dd — one report per day per run, so re-entering a day corrects it. */
  date: string;
  leads: number;
  spend: number;
  /** Cost per result, as Meta reports it. Stored rather than divided, because Meta's own figure
   *  is what the client is shown and the two do not always agree to the rupee. */
  costPerResult: number;
  reach?: number | null;
  /** The dashboard screenshot this was read from — the proof behind the numbers. */
  screenshotUrl?: string | null;
  byName: string;
  at: any;
}

export type SmmAdRunStatus = "planned" | "running" | "paused" | "ended";

/**
 * One Meta campaign, run against some of the month's content.
 *
 * `scope` is either a whole kind ("run all the posters") or named items, because both are things
 * the team actually agrees with a client and picking only one of them would mean typing eight ids
 * to say "all of them".
 */
export interface SmmAdRun {
  id: string;
  name: string;
  scope: { kind: SmmContentKind | "all"; itemIds: string[] };
  /** yyyy-MM-dd */
  startDate: string;
  days: number;
  /**
   * What the client agreed to spend a day, settled once at the sale.
   *
   * Kept whole even when a single day is moved — "what did we agree" and "what did we actually
   * spend on the 12th" are different questions and a client asks both.
   */
  dailyBudget: number;
  /** yyyy-MM-dd → that day's budget, only for the days it moved. */
  budgetByDay?: Record<string, number>;
  status: SmmAdRunStatus;
  reports: SmmAdDayReport[];
  createdAt?: any;
  updatedAt?: any;
}

/** Money the client put in to fund the ad spend. Some pay weekly, some top up daily. */
/**
 * How the client's ad money reached Meta.
 *
 * `direct` is the ordinary case and the default: the client puts their own card on the ad account
 * and Meta bills them. Nothing passes through us, so there is one payment and one proof.
 *
 * `via_us` is the case that needs watching. The client pays US, and we are then holding their money
 * until somebody actually funds the ad account — so it needs TWO proofs, one for each leg, and the
 * gap between them is money of the client's sitting in our account. That gap is what
 * `budgetLedger.heldByUs` counts, and it is the number worth chasing.
 */
export type SmmPaymentRoute = "direct" | "via_us";

export interface SmmBudgetPayment {
  id: string;
  amount: number;
  /** When the money actually moved — typed in, not assumed to be now. Clients pay on a Sunday. */
  at: any;
  /** "GPay", "cash", "bank" — whatever they said. */
  method?: string | null;
  note?: string | null;
  /** Absent on payments recorded before the route was asked for; those all read as `direct`. */
  route?: SmmPaymentRoute;
  /**
   * The client's own payment — to Meta on a `direct` payment, to us on a `via_us` one.
   *
   * `screenshotUrl` is what this was called before there were two legs. `paymentProofs` reads both,
   * so nothing recorded earlier loses its evidence.
   */
  clientProofUrl?: string | null;
  /** Us funding the ad account. Only ever on a `via_us` payment, and absent until we have done it. */
  metaProofUrl?: string | null;
  /** @deprecated The single proof this carried before the two legs existed. Read, never written. */
  screenshotUrl?: string | null;
  byName: string;
}

/**
 * `removed` is the one that is not about the work.
 *
 * The other four describe how a month went. `removed` means its ORDER was taken out of the queue —
 * a mistaken sale, a client who pulled out, a duplicate — and the month went with it. A removed
 * campaign is hidden from everybody rather than filed under "Finished", because it was never
 * finished: it should not be there at all. Restoring the order brings it back to `active`, and
 * purging the order deletes the campaign outright.
 */
/**
 * `removed` follows the order (it comes back when the sale is re-approved); `deleted` is a person
 * deleting the month on purpose (2026-10-01) and is never revived — see services/smm deleteCampaign.
 */
export type SmmCampaignStatus = "active" | "completed" | "renewed" | "lapsed" | "removed" | "deleted";
export type SmmRenewalState = "none" | "pitched" | "won" | "lost";

export interface SmmRenewal {
  state: SmmRenewalState;
  at?: any | null;
  byName?: string | null;
  note?: string | null;
  /**
   * The month the renewal created (2026-10-03). Written when the salesperson's renewal sale opens
   * the next month, so this month can link forward to it and is closed as `renewed` once it ends.
   */
  nextCampaignId?: string | null;
}

/** One piece this month owed and moved into the next month instead (see `SmmContentItem.carriedFrom`). */
export interface SmmCarriedPiece {
  itemId: string;
  title: string;
  kind: SmmContentKind;
  toCampaignId: string;
  at: any;
  byName: string;
}

/**
 * The service month this campaign covers — shown "6 Sep → 6 Oct", the way the client is billed.
 *
 * ── The end date is the RENEWAL DAY (owner, 2026-10-15) ──────────────────────────────────────────
 * The month's own days are `startDate` … the day BEFORE `endDate` (6 Sep – 5 Oct). `endDate` is the
 * renewal day: the next month's first day, the day an undecided month goes On hold. Until 2026-10-15
 * the end date counted in both months — on 6 Oct "6 Sep → 6 Oct" and "6 Oct → 6 Nov" were both
 * running, Insights counted the client twice and a month ran 31–32 days. Every rule reads the dates
 * through `utils/smmPlan` (`lastOwnDay`, `isOwnDay`, `daysLeftInCycle`) and `utils/smmPackage`
 * (`cyclePhase`), never by comparing `endDate` itself.
 */
export interface SmmCycle {
  /** yyyy-MM — what the month is called in a report. */
  month: string;
  /** yyyy-MM-dd, the month's first own day. */
  startDate: string;
  /** yyyy-MM-dd, the renewal day — NOT one of the month's own days (see above). */
  endDate: string;
  /**
   * The day of the month the client's run is billed on (2026-10-15) — set only when it differs from
   * `startDate`'s day, i.e. after a short month clamped it: sold on 31 Jan → 28 Feb; the renewal
   * 28 Feb → 31 Mar carries `anchorDay: 31`, so the client is back on the 31st instead of drifting to
   * the 28th for ever. Absent = the start's own day (every month before 2026-10-15).
   * `smmPackage.monthCycle` / `nextCycleAfter` set it.
   */
  anchorDay?: number;
}

/**
 * Why a running month was paused (2026-11-05) — the reason chips of the Pause month dialog.
 * `utils/smmPause.SMM_PAUSE_REASONS` holds the words; `other` needs a note.
 */
export type SmmPauseReason = "client_asked" | "festival" | "payment_pending" | "shop_closed" | "other";

/**
 * A pause of a running month (2026-11-05): the client said "hold the work for some days".
 *
 * ── Why the renewal day moves and nothing else is stored ────────────────────────────────────────
 * Paused days are not the client's paid days, so `cycle.endDate` (the renewal day) moves forward by
 * exactly the paused days and the amount stays. "Paused now" is DERIVED (`from` ≤ today < `until`),
 * so the restart needs no write and no scheduler — which is why `until` (the "back on" day) is
 * required: an open-ended pause would need somebody to remember to end it. `endBefore` is the
 * renewal day before this pause, so resume early / change the restart day recompute from it.
 * Rules: `utils/smmPause`; writes: `services/smmPause.pauseMonth` / `changePauseRestart` / `cancelUpcomingPause`.
 */
export interface SmmPause {
  /** yyyy-MM-dd, the first paused day. */
  from: string;
  /** yyyy-MM-dd, the restart ("back on") day — NOT paused. Paused days = from … until − 1. */
  until: string;
  reasonKind: SmmPauseReason;
  note?: string | null;
  /** The client's message screenshot (Cloudinary), optional. */
  proofUrl?: string | null;
  /** `cycle.endDate` before this pause was applied. */
  endBefore: string;
  /** When it was set (ms). */
  at: number;
  byUid: string;
  byName: string;
}

/** What a note records: only a note, the client going on, the client not continuing (Off), or the client taking it back. */
export type SmmClientNoteKind = "note" | "going_on" | "off";

/** The five Social Media tabs (`utils/smmLifecycle`). */
export type SmmPile = "ongoing" | "paused" | "expired" | "off" | "old";

/** A month put in a tab by hand (2026-12-21). */
export interface SmmPileOverride {
  pile: SmmPile;
  /** ms. */
  at: number;
  byUid: string;
  byName: string;
}

/** One line of "what the client said" (2026-12-19). A pause keeps its own note on `pause`. */
export interface SmmClientNote {
  kind: SmmClientNoteKind;
  text: string;
  /** ms. */
  at: number;
  byUid: string;
  byName: string;
}

/** A pause that is over or was ended early — kept on the month for the record (at most 10). */
export interface SmmPauseRecord extends SmmPause {
  /** Paused days it really took (from … until − 1 after any resume early / extension). */
  days: number;
  /** The day work restarted. */
  endedOn: string;
  endedByName?: string | null;
}

/**
 * Who is on the month.
 *
 * The three named seats mirror the order's own tracks (`OrderTrack`), so assignment stays a single
 * flow on the Orders queue rather than a second one here that could disagree with it. `assistants`
 * is the part the tracks cannot express: a big month gets a junior alongside the main member, and
 * they need to see the plan and be reminded about it like anybody else doing the work.
 */
export interface SmmTeam {
  creator?: SmmAssignee | null;
  publisher?: SmmAssignee | null;
  marketer?: SmmAssignee | null;
  assistants: SmmAssignee[];
}

/**
 * Where a month came from.
 *
 * ── Why a directly-added month is a first-class thing ─────────────────────────────────────────
 * Most retainers arrive through a sales member and carry an order, a lead and a client chat. Some
 * do not: a client walks in, rings the tech admin, or is handed over by somebody who already knows
 * them, and the SMM leader simply starts running their accounts on Monday. Before this, that month
 * could only be tracked by inventing a fake sale — so it either got a wrong commission attached to
 * it or it lived on paper, which is exactly the state this whole section exists to end.
 *
 * A direct month behaves identically everywhere that matters: the same plan, the same approvals,
 * the same ads, the same reports. What it lacks is an order to write counters back to and a
 * client chat to post into, and both of those are simply absent rather than broken.
 *
 * ── No longer created (2026-10-03) ────────────────────────────────────────────────────────────
 * Every month now has a sale behind it: a salesperson records it, or the tech side records it on
 * their behalf ("Add SMM sale"), so the salesperson sees it and is paid for it by the usual formula.
 * Months started directly before that keep working exactly as described above, and since the same
 * day their team is given job cards like any other month (services/smmAssign).
 *
 * ── "no_sale": a month run before sales were recorded in the app (2026-10-03) ─────────────────
 * Some clients were already being served when the app arrived, and nobody ever recorded their sale
 * here. Recording one now would put money that changed hands months ago into a salesperson's
 * revenue and commission today. So the tech admin or team leader adds the month itself, naming the
 * salesperson who looks after the client: it has no order and no amount, it shows in that
 * salesperson's Social Media with its dates, and it counts in nobody's revenue or commission. The
 * client's next month is a real sale — the salesperson's Renew — and from there it is tracked like
 * every other client. See services/smmSetup.addNoSaleMonth.
 */
export type SmmOrigin = "sale" | "direct" | "no_sale";

export interface SmmCampaign {
  /** The order's id for a sold month — see the header of utils/orderChatId for why that is the
   *  right key. A directly-added month has an id of its own and no order behind it. */
  id: string;
  /** Empty on a direct month: there is no order, so there are no counters to write back to. */
  orderId: string;
  leadId: string;
  saleItemKey: string;
  /** Absent on months recorded before direct entry existed, every one of which came from a sale. */
  origin?: SmmOrigin;
  /** Who added a direct or no-sale month, for the record. The seller fields carry who OWNS the client. */
  createdBy?: string;
  createdByName?: string;
  clientPhone: string;
  clientPhoneId: string;
  clientName: string;
  businessName: string;
  packageKey: string;
  packageLabel: string;
  /**
   * What the client is paying for the month, after everything came off. Always 0 on a no-sale month:
   * it was paid for before sales were recorded here, and is in nobody's figures.
   */
  amount: number;
  cycle: SmmCycle;
  /** The current or upcoming pause (2026-11-05, `SmmPause`). Absent / null = not paused. */
  pause?: SmmPause | null;
  /** Earlier pauses of this month, oldest first. Absent = never paused. */
  pauses?: SmmPauseRecord[] | null;
  /**
   * What the client said, as the salesperson (or an SMM admin) wrote it down (2026-12-19) — newest last,
   * at most `SMM_CLIENT_NOTES_LIMIT`. Absent = nothing noted. Written by `services/smmClientWord`.
   */
  clientNotes?: SmmClientNote[] | null;
  /**
   * A pile chosen by hand (2026-12-21): the month sits in this Social Media tab whatever its dates and decisions say,
   * until somebody puts it "back to automatic". Absent / null = the pile is worked out (`utils/smmLifecycle`).
   * Written only by `services/smmPile`.
   */
  pileOverride?: SmmPileOverride | null;
  /** The accounts committed on the call. */
  platforms: SmmPlatform[];
  /** What was promised, per kind. The denominator of every "x of y" on every screen. */
  commitments: Record<SmmContentKind, number>;
  items: SmmContentItem[];
  ads: SmmAdRun[];
  budgetPayments: SmmBudgetPayment[];
  team: SmmTeam;
  /**
   * Who owns the client conversation — approvals chased, ad money asked for, renewal pitched.
   *
   * The sales member who sold it, or, on a direct month, whoever added it. It is never blank,
   * because every one of those jobs has to belong to a person: a month nobody owns is a month
   * where the client stops answering and nobody notices.
   */
  soldBy: string;
  soldByName: string;
  salesAdminId?: string | null;
  /**
   * Every uid allowed to read this campaign, for a one-index `array-contains` query.
   *
   * Recomputed on every team change (`smmWatchers`). Admins, team leaders and SMM leaders do not
   * appear in it — they read the active set instead, which is a handful of documents rather than
   * a name that has to be added to every campaign the day somebody is promoted.
   */
  watchers: string[];
  status: SmmCampaignStatus;
  /** Who deleted the month, and when — set with `status: "deleted"` on a sold month. */
  deletedAt?: any | null;
  deletedByName?: string | null;
  renewal: SmmRenewal;
  /**
   * Clips in each AI video this month — 8 seconds a clip, so 4 is a 32-second video (2026-10-03).
   *
   * ── Why per month and not per package ─────────────────────────────────────────────────────────
   * The package says HOW MANY videos; it never said how long each one is, so the length was guessed
   * downstream — and the guess was the number of videos in the month, which locked a Pro month's
   * every video to 8 clips. Most clients get 4 clips a video; some ask for 6. It is agreed with the
   * client, so it is set on the sale and in the tech side's setup, and every member's job hands the
   * AI studio exactly this. Absent on older months, which read as `DEFAULT_SMM_CLIPS_PER_VIDEO`.
   */
  clipsPerVideo?: number | null;
  /** The client's own page on each account — a handle or a link — so whoever posts knows where. */
  pageLinks?: Partial<Record<SmmPlatform, string>> | null;
  /** The month this one renews — absent on a client's first month. */
  renewalOf?: string | null;
  /** Another business on the same number (2026-12-22): never joined to the number's other months as a renewal. */
  separateBusiness?: boolean;
  /** 1 for the first month with this client, 2 for its first renewal, … Absent reads as 1. */
  monthNumber?: number | null;
  /**
   * When the tech side set the month up — its dates, its video length and its team — and who did.
   *
   * A sale opens the month the moment it is recorded, with a plan and nobody on it. Setting it up
   * is the tech side's half of the handover; renewals are set up automatically from the month before.
   */
  setupAt?: any | null;
  setupByName?: string | null;
  /** Who set it up — the assigner its renewal's jobs are recorded against. */
  setupByUid?: string | null;
  /**
   * The tech side renamed the month (2026-10-03) — its page or business name as the team calls it.
   * From then on an edit or approval of the sale no longer copies the sale's business name over it.
   */
  businessNameEdited?: boolean;
  /**
   * Set up after its dates had already passed — a sale recorded before this section had everything
   * it needs, re-created for the record. It is history: nobody gets a job for it, nothing on it is
   * late, and it files straight under Finished.
   */
  history?: boolean;
  /** The dates this month had before it was restarted (2026-12-22, `utils/smmRestart`), oldest first. */
  restarts?: { startDate: string; endDate: string; at: any; byName: string }[];
  /** Pieces this month owed and moved into the next month instead of posting. */
  carriedOut?: SmmCarriedPiece[];
  createdAt?: any;
  updatedAt?: any;
}

/**
 * What the sale form needs to open on a month being renewed (2026-10-03). Built from the month by
 * `utils/smmPackage.renewalPrefillOf` and carried to My Leads by the Renew button.
 */
export interface SmmRenewalPrefill {
  campaignId: string;
  businessName: string;
  packageKey: string;
  platforms: SmmPlatform[];
  clipsPerVideo?: number | null;
  /** The month being renewed, named — "October 2026". */
  monthLabel: string;
  /**
   * The day the next month starts by default, `yyyy-MM-dd` — the renewed month's end date (2026-10-15:
   * always, even for a renewal recorded late). The sale form's "Month starts on" opens on it.
   */
  nextStart: string;
  /**
   * The renewed month's end date (its renewal day) — the earliest the next month may start: the sale form
   * refuses an earlier "Month starts on" (the two months would share days). Absent on a prefill built
   * before 2026-10-15; `nextStart` is then read in its place.
   */
  previousEnd?: string;
  /** The month ended with nothing posted (2026-12-22) — probably to be restarted, not sold again; the form says so. */
  nothingPosted?: boolean;
}

/** What a saved message template is for. Drives which placeholders it is offered. */
export type SmmTemplateKind =
  | "approval_request"
  | "daily_report"
  | "monthly_report"
  | "renewal"
  | "extra_work"
  | "reminder"
  | "posting_update"
  | "custom";

export const SMM_TEMPLATE_KINDS: { key: SmmTemplateKind; label: string }[] = [
  { key: "approval_request", label: "Approval request" },
  { key: "daily_report", label: "Daily ad report" },
  { key: "monthly_report", label: "Monthly report" },
  { key: "renewal", label: "Renewal" },
  { key: "extra_work", label: "Extra work" },
  { key: "reminder", label: "Reminder" },
  { key: "posting_update", label: "Posted — update" },
  { key: "custom", label: "Other" },
];

/** A message the team wrote once and wants to keep. Company-wide by design. */
export interface SmmTemplate {
  id: string;
  kind: SmmTemplateKind;
  title: string;
  body: string;
  createdBy: string;
  createdByName: string;
  createdAt?: any;
  updatedAt?: any;
}
