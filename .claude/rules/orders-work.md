---
paths:
  - "src/services/{orders,workAssign,workReassign,workVerify,workDrive,bulkVideos}.ts"
  - "src/hooks/{useCompleteWork,useAssignmentBrief,useOrderCategory,useOrdersByIds}.ts"
  - "src/components/work/**"
  - "src/components/tech/**"
  - "src/pages/tech-admin/{Orders,WorkAssign,MemberAssignments,DriveManagement,MemberHistory}.tsx"
  - "src/pages/tech-team-leader/**"
  - "src/pages/tech-member/{MyWork,RecentAds,Dashboard}.tsx"
  - "src/pages/shared/{WorkReports,DailyOps}.tsx"
  - "src/components/daily-ops/**"
  - "src/services/{dailyOps,dailyStreak}.ts"
  - "src/utils/{dailyOps,dailyOpsAccess,dailyStreak,certificateArt}.ts"
  - "api/daily-streak.ts"
  - "src/utils/{orderSort,orderQueue,orderProgress,orderHours,orderCategoryFilter,assignmentEdit,assignmentSpecDiff,assignmentDuration,driveUpload,workUnlock,workDates,bulkVideos,penalty,promiseSla,memberWorkload,memberPicker}.ts"
---

# Orders queue, work assignments, task lifecycle, Drive step — DTS-OS module context

> Part of the project context (CLAUDE.md → Context map). Claude Code loads this file automatically when a
> file matching the `paths:` above is read or edited. Section numbers are CLAUDE.md's originals, so a
> reference such as "§17.2" still points here. Keep it current per CLAUDE.md §30 step 8; the source code wins.

## 9. APPLICATION MODULES (the entries for this module)

**9.5 Orders (sales → tech queue)** ✅. `services/orders.ts`, `pages/tech-admin/Orders.tsx` (shared
with team leader), `components/work/*` (`OrderProgressPanel`, `BulkVideoBoard`, `PenaltyDialog`,
`ExtendPromiseButton`, `DeadlineChip`, `SaleDeletedBanner`). Collection `orders`. See §16.

**9.6 Work assignment (task management)** ✅. `services/workAssign.ts`, `workReassign.ts`,
`workVerify.ts`, `hooks/useCompleteWork.ts`; pages `tech-admin/WorkAssign.tsx` and
`tech-team-leader/WorkAssign.tsx` (**near-duplicates, edit both**), `tech-admin/MemberAssignments.tsx`
and `tech-team-leader/MemberAssignments.tsx` (**near-duplicates**), `tech-member/MyWork.tsx`,
`tech-member/RecentAds.tsx`, `shared/WorkReports.tsx`. Collection `work_assignments`. See §16.
**Drive step (2026-10-03):** the moment a job is handed in (My Work, Recent Ads — `useDriveUploadStep`),
`components/work/DriveUploadSheet` opens: this job's folder (`Name › Month › Day N › 4 Clips`, or `Posters`;
`utils/driveUpload.jobDrivePath`, the day it was finished), a file name (`W123 - Business`, `driveFileName`),
the member's own `users.googleDriveBaseUrl`, and "It's uploaded" (`services/workDrive.markDriveUploaded` →
`driveUploadedAt` / `driveUploadPath` / `driveFileName` on the job; every new hand-in clears them). Folder
names and the file name copy in one tap; the loudest button is always the next step. "Upload later" leaves
`DrivePendingStrip` at the top of both pages and a `DriveUploadChip` on the job; no link set → "Ask my
admin" (`askAdminForDriveFolder`, `drive_folder_missing`, once a day).
**Opens at once (2026-10-04):** `useDriveUploadStep.submit` closes the studio and puts the card on screen the
moment the member submits (after the Flow credit step) — not after `useCompleteWork`'s six writes. The
card says "Submitting your video…" until the JOB is saved (`complete(…, { onSaved })`, the first write),
then "Video submitted" while the follow-ups (alerts, order, chat, client) finish behind it; a failed save
shows "Not submitted yet" + Try again, and "It's uploaded" stays disabled until the job is saved. A
follow-up failing after the save is reported as "Submitted — one follow-up did not finish", never as
"not submitted". The card is centred on every screen, fits a 360×640 phone without scrolling, has a green
top band, and does not close on a tap outside it (X, Escape, Upload later or It's uploaded).
**Social-media months are not in My Work or Recent Ads (2026-10-04):** a month's job card
(`utils/smmPackage.isSmmMonthJob`: SMM category + `smmCampaignId` or `orderId`) is kept out of both
lists, their tiles and counts, and the Drive strip. It is still loaded: the month page's
`SmmMyJobPanel` opens it through My Work's `?open=<jobId>` (studio, behind the code) or `?chat=<jobId>`
links with `back=/smm/<id>` (`monthJobLink`), and closing the studio, the chat, the code box or the
Drive step returns there (`safeMonthReturn`: only a month page).

**Late work, "Waiting for client" and service jobs (websites, logos: their own Assign dialog and job card) (2026-12-24):** `late-work.md` §9.27.

### 9.24 Daily Operations (2026-12-05) ✅
Route `/daily-ops` (`pages/shared/DailyOps.tsx`) for **full-time, on-site** tech members and team leaders, and the
tech admin (read). Access = `utils/dailyOps.hasDailyOpsAccess` via `hooks/useDailyOpsAccess`: `users.employmentType`
not `part_time` (unset = full time) and the person's own `employee_profiles.workArrangement` not `remote` (unset or
hybrid = on site); nav items carry `requiresDailyOps` (Sidebar passes `access.dailyOps`); the page sends anyone
else to `/`. **Morning:** `components/daily-ops/DailyOpsPrompt` (popup kind `daily_ops`, a gate that does not wait)
opens on a working day (not Sunday / `holidays/{date}`) when no plan exists — a member only after the check-in, a team
leader on the first open; "Later" hides it for the browser session. The works are typed in priority order (↑ ↓, paste
many lines, a member's open jobs offered as one-tap chips); Submit saves and shows the WhatsApp message
(`buildPlanMessage`: "Hi, I'm <name> / Today (<weekday, dd MMM yyyy>) / 1️⃣ …") with Copy and WhatsApp. **Evening:**
a member's check-out (`CheckoutModal`) opens first on `DailyOpsReportStep` when today's plan is not reported (Skip
allowed; the upload step shows until the plan is read); a team leader (no check-out) reports on the page. Each work is
Completed / Not completed; a not-completed one needs a remark; Submit saves and shows `buildReportMessage` (completed,
not completed with 💬 remark, "Completed X of Y"). The page: My day (today editable until reported; past days read only
from the calendar, days with a plan underlined) and Team (leader / admin: everyone's plan for the date — the leader
first — and who wrote none; part-time people left out). Storage `daily_ops/{uid}_{date}` (`services/dailyOps`).
**A Team Lead linked to a personal account (2026-12-23)** has ONE plan, the personal account's: the popup (after that account's check-in), the page and the
check-out report all use it in both logins; Team shows the pair once ("Name · Team Leader"); days the lead login wrote before the link still show.

### 9.29 Daily streak, progress and certificates (2026-12-30)
On top of Daily Operations, for the same people. Rules in `utils/dailyStreak` (pure, alias-free); only `api/daily-streak` writes `discipline_streaks` and `discipline_certificates`.
- **One day of streak** = plan first written by 1 PM (`plannedAt`; edits move only `planSubmittedAt`), every work completed (or left for a genuine reason), report the same day. A missed working day starts it at 0; Sundays, `holidays` and the person's own leave / half leave / comp-off marks are stepped over, and so is every day of a leave request still pending or approved (`onLeave`; owner: applying is enough). A rejected or cancelled one is not; work from home is a working day.
- **Reasons** (owner, same day; `Reasons.tsx`, `discipline_reasons/{uid}_{date}`, server-written): a report sent the same day with works left puts each reason before the Tech Lead (`?tab=reasons`), who marks it Genuine or Not genuine. Every reason genuine = the day counts (+1) and the works left go in `left`; one not genuine = not counted; until then the day is `held`: it neither adds, breaks nor lets a certificate out, however long it waits (whoever marks is reminded once a day). The Tech Lead marks every reason, their own too; the Tech Admin sees them all and marks none (owner, same night: "no admin approval, only to see"), except in a team without an active Tech Lead (`forAdmin`). A mark can be changed: streak, best and that week's certificate follow (`takenBack`). A plan after 1 PM or no report the same day cannot be excused. Reports before `REASONS_FROM` are not looked at.
- **During the day** (`ProgressCard`): tick a work, or write what moved; the AI (`action: update`, the shared Gemini keys, at most 20 a day each) gives each work a percent, one line and the next step, sees the person's own job records, and ticks what it reads as finished. Bar = average of the works (`dayPercent`). Works taken off a written plan stay visible to the leader (`removed`).
- **After the report** `closeDay` counts today at once; when the server cannot be reached the nightly run does. A report with works left can be updated the same day ("Finished the rest?").
- **Reminders**: `reminderFor` decides who gets one (no plan, behind pace, last work, report not sent, streak at risk); somebody on pace gets none. The AI only words it; ready words stand in. Seven looks a day (`slotOf`: 11:00, 12:30, 14:00, 15:30, 17:00, 18:30, 20:00), each once: started by the first open app of the tech team (`useStreakReminders`, `action: remind`) or by Vercel's clock, which alone was too few and up to an hour late (owner: "notifications are not coming"). More than 10 points behind a steady day = a reminder. Settles at about 0:30 India time. `app_settings/daily_streak` holds `doneDay` / `lastSlot`.
- **Board** (`StreakBoard`, `/daily-ops?tab=board`): every active person with Daily Operations, open to the whole tech team. A linked Team Lead is the personal account. **Places 1, 2, 3, 4, 5, never shared** (owner, 2026-12-31; `rankBoard`): equal streak → more days this month → more works completed this month → higher completion rate (`left` = works left for a genuine reason) → longer best → earlier plan (average `plan` minute of the month's counted days, written by `settle`) → name; "This month" puts the month's days first. A note on the board says so (`RANK_NOTE`). The monthly certificate still goes to every equal first score.
- **Writes are by id, on the server's copy** (2026-12-31, root cause of Anjali's 30 Dec: planned 3, report 2, no streak): `saveDailyPlan` / `toggleDailyTick` / `syncJobItems` / `saveDailyReport` are transactions. A new plan never replaces an existing one (`PlanExistsError`), `plannedAt` is set once, works added elsewhere stay, and a report missing a work on the plan is refused (`PlanChangedError`). The report form follows the live plan; the check-out follows it until reported. Before, each wrote back the whole list from the screen's copy (cache, the check-out's first snapshot, another device).
- **Today's jobs** (owner, 2026-12-31; `todaysJobs` / `withJobs`, run by `DailyOpsPrompt` in the person's own app): jobs others assigned TODAY from 10 AM (India) come into the plan as works (`jobId`), and are completed when the job is marked completed / verified. Not yesterday's, not before 10, not one the person took off (`removed`), not after the report. No plan yet: the popup's editor starts with them.
- **Review before sending** (owner, 2026-12-31): the report's Submit is "Review report": every work with its reason, the WhatsApp message, Edit or "Confirm and send".
- **Certificate**: all 6 working days of a Monday–Saturday week kept (owner, same day: a competition, no lower minimum). Only `holidays` make it fewer; a leave day keeps the streak but not the certificate. Drawn on a canvas (`utils/certificateArt`), the same drawing on screen, as PNG and as PDF. No signature: it is made by itself. **All black, wide letters, no light side and no serif** (owner turned the first one down); its two fonts are in `src/assets/fonts`. It is a formal award (owner, same day): the profile photo, "in recognition of" wording, that week's figures only (with a genuine reason in it: "17/18" and the true rate, never 100%), a seal; **no streak count, no fire, no "kept"** on it. "See your certificate" on the board shows a watermarked preview.
- **Month** (owner, same day): the board's "This month" counts working days from the 1st; `awardMonth` gives first place (equal scores share) a gold "Certificate of Excellence" (`kind: "month"`, id `{uid}_month_{yyyy-MM}`) on the 1st, or by the 3rd while reasons wait. Weekly rule and drawing unchanged. Every certificate is told to all active logins of any role (`congratulate`), with the certificate's picture: the server draws it with the same code (`utils/certificatePaint`, `api/_certificateImage`, `@napi-rs/canvas`, fonts and logo sent along by `vercel.json` `includeFiles`) at `GET /api/daily-streak?image=<id>&sig=…` (signed, no sign-in); `image` on the notification shows in the bell, the web push and Android's big picture (needs a new APK).
- **The fire** (`StreakFire`, `src/assets/streak`): real orange fire in a fire-symbol shape, always orange, bigger from day 1, 7 and 30 (`fireOf`). Rendered films, no 3D code in the app. A glossy 3D flame and blue or violet ones were turned down.
- **Time left** (`todayChance`) counts office time, 10 AM to 7 PM, never to midnight; a report sent later the same day still counts.
- **Monthly report** (`/daily-reports`, `MonthReport`, `utils/monthReport`, `monthReportArt`): one person's month, every work and how it ended, holidays marked, PDF. Tech Lead and tech admin (own team), sales admin and CEO, never a member; the page is always on for a leader (`LEADER_ALWAYS_ON`); read through `api/daily-streak` `report`, which checks the role. They get a notification in the first days of the next month.

## 16. TASK MANAGEMENT (work assignments + orders)

"Tasks" in this app are **work assignments** (`work_assignments`), normally created from
**orders**.

**Creation (`createWorkAssignment`, the only path).** Callers are both Work Assign pages and the
Orders queue. Inputs: assignee, category, duration, clip count, price per unit, uniqueId
(`nextWorkUniqueId`: W/P/C/PS/O + sequence), brief and ad spec (pre-filled from the order via
`assignmentFormFromOrder`), optional tracks (SMM split: `ad_creation` / `social_upload` /
`digital_marketing`); since 2026-10-15 an optional `promise` (the deadline of a job with no order — an orderless SMM
month's `monthPromise`; ignored when an order is linked, which carries its own) and `date` (the job's day; an SMM month's
jobs are dated `max(today, month start)`, else today). Side effects, in order:
1. adopt an unassigned order for the same phone if none was given;
2. **one transaction (2026-10-08):** re-read the order — refuse with `AssignmentRefusedError` when it is
   gone ("This sale was deleted by the salesperson…", `sale_gone`), removed or cancelled (`order_closed`),
   or, for a one-ad order (`takesOneJob`: no progress, not SMM / bulk / tracks), already has a live job
   (`already_assigned`); then write the job (4-digit access code, `orderId`, `saleId`) and the order's
   `assigned` / `workAssignmentId` TOGETHER. An order adopted by phone that is no longer free is simply not
   linked. (Before: `addDoc` the job, then update the order — a job for a sale deleted a moment earlier, or a
   second job for one ad.) Both Work Assign pages and `AssignTracksDialog` show the refusal as a toast; a gone
   or closed order closes the form;
3. attach to the order's chat (or create a chat on the assignment id);
4. notify the assignee (dedupe key, includes the client note);
5. `logTechActivity`.

The page also shows a WhatsApp-ready requirements message (`RequirementsShareModal`). Tech admin
assignment also notifies team leaders.

**Statuses (`WorkAssignmentStatus`):**
| Status | Set by | Meaning / side effects |
|---|---|---|
| `assigned` | `createWorkAssignment`, `reassignWork` | Waiting for the member |
| `in_progress` | Member opens the job (My Work / Recent Ads) from `assigned` or `editing`; also **Undo completion** | Being worked. Sessions (open→close, >5s) accumulate `totalDurationSeconds`. Chat status synced |
| `completed` | Member submits (`useCompleteWork`) — a video job first asks for the Flow credits it used (`useCreditGate`, §9.21) | Notifies the assigner + team leaders (dedupe keys), order → `completed`, chat **locked as delivered** (invites the client review), client record upserted; the job's previous Drive mark cleared. The Drive step is already on screen from the moment of the submit (§9.6) |
| `editing` | Tech admin / team leader "send back" (MemberAssignments, WorkReports) | Order → `assigned`, chat reopened, member notified `work_editing` |
| `verified` | Tech admin / team leader (`verifyAssignments`, bulk or single) | Member notified, chat shows Delivered, `upsertClientOnWorkVerify` (order → `verified`, client works/totals), activity logged |

**Other operations:** `unassignWork` (deletes the assignment; order → `unassigned`; chat kept and
detached; member told) · `reassignWork` (move to another member; resets sessions and completion)
· spec edits (`utils/assignmentEdit.ts`, `assignmentSpecDiff.ts`; the member sees a
`SpecUpdateDialog`). All three edit dialogs (both MemberAssignments pages and Work Reports) also edit
the occasion of a wishes ad and the brief — business info, address, client's notes
(`components/work/AssignmentBriefFields`, `briefPatch`, written whole so a cleared field stays cleared;
`useAssignmentBrief` reads the order only for a field the job never carried). On the member's side the
job's spec is applied by one util (`utils/assignmentFormSpec`) when the job opens, when it changes, and
ON TOP of a reopened kit, so a restored kit can never put an old value back into a locked field; a kit
made for an older spec shows a "made for an earlier version of the job" banner with the differences ·
**a sale edited after assignment (2026-10-08)** → `services/sales.updateSale` writes the job's changed
fields in the same transaction as the sale and order (`utils/saleEdit.jobPatchForSaleEdit`: the
`assignmentFormFromOrder` result before vs after, so the tech side's own edits to other fields stay; a new
package length re-derives clips and rate; SMM month jobs are left to the month) — the member's live
`SpecUpdateDialog` shows it — and a `sale_edited` popup goes to every tech admin, team leader and the job
holder · **a sale with work can no longer be deleted** (the `saleDeleted` banner remains for jobs flagged
before) · sales member **update notes** (`addOrderUpdateNote`) for anything the form has no field for ·
**orders whose sale is gone** (deleted before 2026-10-08 without reaching the tech side) are removed when
Orders or either Work Assign page opens (`services/sales.healOrphanOrdersOnOpen`: unassigned, no job, the
lead gone or provably without the sale — `utils/saleIdentity.leadHoldsSaleOf`; re-checked in a transaction;
once a session; Orders toasts "Queue tidied").

**Priority:** there is **no priority field**. Queue order comes from `utils/orderSort.ts` /
`orderQueue.ts` (deadline and state) and `isPinnedOrder`.

**Deadlines:** `PromiseDeadline` chosen at sale (`presetKey`, `hours`, `startAt` = sale time,
`dueAt`). **One extension** allowed (`canExtendPromise`, `extendOrderPromise` writes the order and
mirrors it onto the assignment, never the sale). `notifyDueOrdersOnOpen` (Orders page open) alerts
the assignee, seller, tech admin and team leaders when a job is near or overdue — each person ONCE per order per
state (due soon / overdue), and once more after an extension (`once` keys, 2026-10-19; it repeated every 6 h). **SMM months (2026-10-15):** an SMM
month's order and jobs carry `monthPromise` (due at the end of the month's last own day — the day before its renewal day,
`smm.md` §9.9); `assignSmmMonth` puts it on a sold month's order before making jobs when the order's promise is not
`smm_month` (so Orders → Assign jobs / `AssignTracksDialog` get it too) and on open jobs that lack it; a setup save keeps
a used extension (`promiseSla.keepUsedExtension`: the extension, `originalDueAt` = the new due date, whichever due date
is later); the extend box opens on `promiseSla.defaultExtensionHours` — 72 h (`SMM_MONTH_EXTENSION_HOURS`) for a month,
the promise's own hours (else 24) for anything else (`ExtendPromiseButton`, `extendPromise`'s default).

**Multi-deliverable orders:** `OrderProgress` (targets/done counters `ads`, `posters`, `posted`,
`stories`, `campaigns`; tracks and owners; log). Derived from the SMM plan when
`progress.derived`. Bulk orders carry `bulkVideos[]` slots (`n`, owner, status `pending` /
`assigned` / `completed`).

**Penalties:** `addOrderPenalty` (clips × rate, by sales member or tech admin), kept out of
`amount` and commission.

**Comments / attachments:** no per-task comments. Communication goes through the **order chat**
(files, voice, images). Admins attach nothing to the task itself.

**Search / filters:** day filters (Today / Yesterday / N days / date picker), member cards,
category filters (`useOrderCategory`), period filters (`utils/periodFilter.ts`, cycle 10th→9th),
Orders tabs (active / delivered history paged by `ORDER_HISTORY_PAGE = 300` / removed).

**Task dashboards:** tech admin Dashboard, Work Assign (member workload cards,
`MemberWorkloadCard`), Work Done & Reports, member analytics, `AdsStatusBoard`. The board's "created straight from Work
Assign with no sale behind it" count is `utils/adPipeline.standaloneCount` — only jobs with no `orderId`; a job whose order is
off the active queue (delivered / cancelled) is `orderOffQueue`, still a sold ad (2026-10-18, audit D-06).
**A chosen day is that day only; pending = not completed by the member (owner, 2026-12-23).** `utils/assignmentDays` answers
both. A date, Today or a range on a member's page (`MemberAssignments`, both copies), in `MemberHistory` (My Team → member → Work
history) and on `AdsStatusBoard` lists only the ads ASSIGNED then (`workCountsOn`); open ads of other days no longer ride along (the
board says "N ads from other days still pending" on a button that opens them). `memberWorkload.activeCount` is what the member has not
marked complete; a finished ad waiting for approval is `toVerifyCount`, shown apart as "to verify". SMM month job cards are in neither
the popup nor the pending count.
**The card's arrow** (`MemberWorkloadCard` on Work Assign: tech admin, team leader, junior lead) opens `AssignedDaysList` under the
card: newest day first, the ads given that day by name, ✓ completed / ✗ not. The name still opens the member's page.
**Old ads not marked complete:** `UnfinishedAdsPrompt` (tech members, mounted in `AppLayout`) lists the member's own open ads from
earlier days with a Mark complete button; it waits for the check-in, shows once a day, and opens through `tryOpenPopup("unfinished_ads")`.
**Days and ratios (2026-10-15):** a job counts on its assignment day (`workDates.workCountsOn`); a record with only an
`assignedAtIso` instant now reads its LOCAL (India) day through `workDates.localDayOfInstant` (it took the UTC day, the
day before for 00:00–05:30 IST) — also `performanceCycle.workDayOf` and `orders.findReconcilableOrders`. Work Done
(`components/work/WorkDoneReport`) and Member History set revenue against the salary of the period shown
(`payTerms.salaryFor(member, termsPeriodOn(last day shown))`; all time → the salary now), not today's `users.salary`
(`people.md` §9.14).

## 24. BUSINESS RULES (IMPLEMENTED; verified in code)

- **Orders** are created at **sale time** — approval is not a gate, not even for a discount over 10%
  (2026-10-05, owner); a rejected sale cancels its order; a revoked approval keeps it (marked unapproved).
  Re-verifying never duplicates (idempotent id). A deleted order is never recreated by its sale.
  Progress is seeded once and never re-seeded.
- **One sale, one order, one job (owner, 2026-10-08):** an order is `o_<saleId>`, written in the same
  transaction as its sale; an edit of the sale updates that order (and its job) and never makes another; a
  sale nobody has started is deleted with its order, chat, month and bells; a job is never created for a sale
  that no longer exists, and a one-ad order never gets a second job; a waiting order with no sale behind it
  leaves the queue. Editing a started sale tells the tech admins, the team leaders and the member (popup).
- **The "new order" bell** is one notification per tech admin / team leader (`order_new_<orderId>_<uid>`,
  linking to the queue their role opens) — it was one shared document each recipient's write replaced.
- **Delivery promise:** the countdown starts at the sale; exactly **one extension**, by team
  leader / tech admin / main admin, the assignee or the seller; recorded on the order and
  assignment, never on the sale. An SMM month's deadline is its last own day; its extension box opens on 3 days, and
  a used extension stays used through later setup saves (2026-10-15).
- **Work:** members cannot assign, including to themselves; a job needs its access code once
  per device; completing notifies the assigner and team leaders once per event; verifying
  records the client delivery.
- **Bulk videos:** only tech admin, main admin or team leader assign slots; the owner or those
  roles can tick them done; slot numbers are never renumbered.
- **Drive upload per job (2026-10-03):** every job handed in opens the Drive step at once — the file goes
  in `Name › Month › Day N › <clips> Clips` (posters: `Posters`) of the day it was finished, named
  `<job id> - <business>`. "It's uploaded" is the member's word (the app cannot see a Drive). A job handed
  in again after edits must be uploaded again. Jobs finished before 2026-10-03 are never shown as missing.
  The Drive card appears the instant the job is handed in and only says "submitted" once the job is saved.

## 25. CURRENT IMPLEMENTATION STATUS

**PARTIALLY IMPLEMENTED 🟡:**
- Drive step (2026-10-04): the studio closes as soon as the member submits. If the job's save then
  fails and the member closes the card without Try again, the job stays in progress (they hand it in
  again from My Work) and that studio session's time is not recorded.

**NOT IMPLEMENTED ❌** (referenced or planned, absent in code):
- Task priority field; per-task comments or attachments (chat is used instead).

## 27. POTENTIAL RISKS (need verification)

- The sale transactions (2026-10-08) write `leads`, `orders`, `order_chats`, `smm_campaigns`,
  `work_assignments` and delete other people's `notifications` from the salesperson's browser — fine under the
  catch-all rule; a rule restricting any of those to their owner would make sales fail to save (noted in
  `docs/firestore-rules.md`). Checked by unit tests, service tests on the in-memory Firestore
  (`saleSyncOct08`) and a browser harness on the real pages — not against live Firebase. The on-open orphan
  sweep costs one read per lead of the waiting orders, once a session per browser.

- The per-job Drive mark is a declaration: nothing checks that the file is really in the Drive, and the
  folder trail assumes the team's `Name › Month › Day N › <clips> Clips` layout. Checked by unit tests and
  a browser harness on fake data (1440 / 1280 / 390 px, dark and light) — not against live Firebase or a
  real Drive.
