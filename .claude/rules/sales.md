---
paths:
  - "src/pages/sales-admin/**"
  - "src/pages/sales-member/**"
  - "src/components/sales/**"
  - "src/pages/shared/{Clients,FeedbackUpsell,Leaderboard}.tsx"
  - "src/pages/*/Training*.tsx"
  - "src/services/{numberLock,scheduleRelease,duplicateLeads,teamLeads,clients,saleFeedback,upsell,reviews,sales,whatsappOffers,enquiryBook}.ts"
  - "api/whatsapp.ts"
  - "src/utils/{bulkDiscount,saleDiscount,salePayments,saleDecision,saleStatus,salesMessage,salesClients,salesScriptDocx,serviceCatalog,upsellLadder,clientValue,leadActivity,pricing,phone,promiseSla,saleIdentity,saleEdit,waOffers,waChats,waLeads}.ts"
  - "src/store/{salesLeadsStore,salesOrdersStore}.ts"
  - "src/hooks/{useMyLeads,useMyOrders}.ts"
---

# Sales: leads & number locks, sale recording & approvals, clients, feedback & upsell, training & scripts — DTS-OS module context

> Part of the project context (CLAUDE.md → Context map). Claude Code loads this file automatically when a
> file matching the `paths:` above is read or edited. Section numbers are CLAUDE.md's originals, so a
> reference such as "§17.2" still points here. Keep it current per CLAUDE.md §30 step 8; the source code wins.

## 9. APPLICATION MODULES (the entries for this module)

**9.3 Leads & number locking** ✅. `pages/sales-admin/LeadsManagement.tsx`, `MemberLeadsDetail.tsx`,
`ScheduleNumbers.tsx`, `pages/sales-member/MyLeads.tsx`; `services/numberLock.ts` (transactions),
`services/scheduleRelease.ts`, `services/duplicateLeads.ts`, `services/teamLeads.ts`. Collections
`leads`, `numberLocks`, `schedulePools`. Rules: a claimed number is reserved to its claimer for
**24h**, then another member may take it over (the previous lead is frozen). A sold number can be
**sale-frozen 1–7 days**. Admins can override or release. Pools release `dailyLimit` numbers per day
if yesterday's completion ≥ `minCompletionPercent`. The release runs only when the sales admin
opens their Dashboard. Since 2027-01-02 it reads only that admin's active pools (`createdBy` +
`isActive`), reads no lead when no pool is due, reads only the due members' leads (`assignedTo`),
and writes with `writeBatch` (≤500, the pool update in the last batch). `subscribeTeamLeads` keeps
ONE ref-counted listener per ordered member-id list for all sales-admin pages (lingers 2 min after
the last page leaves, keeps unchanged lead objects through `docChanges`; the list is read-only:
never sort or mutate it in place). Long lists (My Clients, Clients, tech-admin Orders) draw 20 at a
time (`hooks/useShowMore`, `components/common/ShowMoreButton`) with counts over all matches.
The duplicate scan remembers the day per device (`utils/duplicateScanMemory`, `dts_dup_scan_<uid>`):
a full scan once a day or on Recheck, otherwise only new numbers and numbers with another holder.
For a sales member the orders listener waits for the leads (or 4 s, or a screen that reads orders).
**My Leads speed and search (owner, 2026-10-19, Kusuma: 2,173 leads, 1,739 sales).** (1) A SEARCH covers every day
(and a picked date): the day window is skipped while the box has text ("Searching all days"); same on the Sales tab.
(2) One filter layout on every tab (`FilterBar` / `StatusSelect` / `DaySelect`, `data-test` `leads-filter-bar` /
`sales-filter-bar` / `dup-filter-bar`): on a phone the search has its OWN full row (44px, 16px text) and the two
dropdowns share the row below, half each; from `sm` all three are one row; an ✕ clears it. (Squeezed into one row with
the dropdowns on a 390px phone the box was 96px — measured in the harness.) Tab labels never wrap. (3) The **Duplicates** tab has the same row (its own search / status / day, opening on All Days) and
shows 10 at a time; Sales shows 20 at a time (it rendered all 1,739). (4) The lists follow the search through
`useDeferredValue` and are memoized; the sort and the day window compute each lead's day once per snapshot. (5) The
**duplicate scan** runs once per SESSION (`salesLeadsStore.duplicateScan`; Recheck runs it again), starts 1.5 s after
the page is on screen, and keeps 6 `in` queries in flight (`DUPLICATE_SCAN_CONCURRENCY`) — it fired ~218 at once on
every visit and took 51 s live, starving "Create Lead"'s transaction. (6) **"Already yours" that showed nothing:**
resolving a duplicate freezes the loser's lead but not the number's lock, so the lock kept naming a member whose list
hides the lead (Kusuma, +919885719740, `duplicate_resolved`). Now: Add Custom Lead first checks the member's own
loaded leads (an active one → "Already in your leads", the modal closes and the list is searched to it, no server
call); `claimNumber`'s own-lock branch reads the lock's lead — frozen → `held_elsewhere` ("<name> has this number
now"), gone → added fresh (timeline note), no `ownerLeadId` → `already_yours` as before; a searched number that is a
hidden (frozen) lead is said under the list (`hidden-search-match`); Upsell to a frozen lead says who has it
(`startUpsell` + My Leads' upsell arrival).
**Festival list (owner, 2027-01-02, My Leads > Sales).** Filter "Festival" and "Copy list" (`FestivalListBar`, `utils/saleFestivals`). Every spelling of a
festival is one key (`festivalsIn`; a new spelling goes into `SPELLINGS`; "Christmas and New Year" is in both); a wishes sale without one is "No festival".
The copied text is grouped by the price-list price of the package (a discount changes nothing, a custom price is "Other", the older name "15 Seconds" is 499),
one client once per package, newest first; rejected sales and numbers another member holds are left out and said. "Leave out clients who already bought"
counts this season only (`SEASON_DAYS` 240): last year's Sankranti is not this year's.
**Not converted (owner, 2027-01-02, My Leads tab).** No second lead system: her own leads without a sale that are Not Answered, Call Later or Not
Interested, or that have a campaign (`utils/notConverted`, `NotConverted.tsx`). `Lead.campaigns` ("Sankranti 2027", the latest last) is the only new field and
stays after a sale; the row leaves because the number has a sale. "Add many" reads "number, name, what happened" (`services/notConverted`): a number with a
sale, hers or a colleague's, is skipped and shown; a colleague's number is never taken over; her own lead gets the campaign and the note, and its status only
when it had no answer yet. Naming a campaign does not move `lastUpdated` (the last contact).
**A sale from My Clients shows in My Leads, latest sale first (owner, 2027-01-02).** `startUpsell`'s quick path used
the lock's `ownerLeadId` without reading the lead: a closed (frozen) or moved lead took the sale out of My Leads. Now
`numberLock.isWorkingLeadOf` (exists, `assignedTo` = the member, not frozen) gates it; otherwise `claimNumber` decides
(gone -> fresh lead, closed -> who has it), and an `already_yours` lock on a lead that is not theirs says "Ask your
sales admin". My Leads order: sold TODAY first (latest sale first), then custom entries, then earlier sales, then the
queue oldest first; "worked" compares whole seconds (a Firestore time's milliseconds made EVERY lead "worked", so the
queue was never oldest-first). Sales tab (and the admin's member Sales tab): latest sale first. `index.css` sets
`color-scheme` per theme (Safari drew dark-theme select boxes white). Test: `latestSaleOnTopJan02.test.tsx`.
**Number requests (owner, 2026-10-19).** Wherever a colleague blocks a number — the hidden-number line in My Leads'
search, and Add Custom Lead's reserved / sold / closed answers (now said inside the box, `add-lead-blocked`, instead of
a toast) — `components/sales/NumberRequests.NumberRequestAction` names the member holding it (`services/numberRequests.
findNumberHolder`: the live lead on the phone, a sold one first; one query + one `users` read, cached a minute) and
offers **Request this number** (→ "Requested — waiting for Ravi or the sales admin"; "Ask again" after a decline;
"Take it back" when nobody holds it any more — her lead reopens at once). The holder sees **Number requests** at the top
of My Leads and the sales admin at the top of Leads Management (`NumberRequestsPanel`, Give with a confirm / Decline);
notifications `number_request` to the holder + their sales admin on asking, to the requester on the decision, to the
holder when an admin gave it. A SOLD number (any sale on the holder's lead, re-read at approval): only the sales admin
(or main admin) may give it; the holder's lead is closed with its sales on it. Approval (`decideNumberRequest`, one
transaction): the requester's hidden lead reopens (notes, history) or a new lead is made, the holder's lead closes
(`frozenReason: "transferred"`, `takenOverBy` = the requester), the lock moves to her (fresh 24 h, sale-freeze cleared,
timeline `transferred`). A number that moved since the request closes it ("No longer with the member").
**Members who have LEFT hold nothing (2026-10-19, found live).** Deleting a member keeps their leads, and such a lead
still blocked the number with no name ("another member") and no sales admin to see the request — Kusuma's 9885719740
was held by a deleted member's lead "C39", and her request reached nobody. Now `findNumberHolding` splits the live leads
into the ACTIVE holder and `leftLeadIds` (no `users` doc, or `isActive === false`; an unreadable profile counts as
present): with no active holder the button reads **Take it back / Take this number** (also on a request already
waiting) and `requestNumber` gives it at once — her lead reopens or a new one is made, the departed lead closes
(`frozenReason: "member_left"`), her waiting request closes. The duplicate resolver closes a departed member's unsold
lead instead of letting it keep the number. Every request also carries `requesterAdminId` (the requester's
`createdBy`): Leads Management lists requests where the holder OR the requester is in the admin's team (two scoped
listeners, merged), and both admins are notified.

**9.4 Sales recording & approvals** ✅. `components/sales/SaleForm.tsx` (the only sale form, also
used for upsells), `SmmSaleFields`, `SaleSection`, `SaleStatusChip`;
`pages/sales-admin/SalesApprovals.tsx`. Sales live **inside the lead document** as
`leads.saleItems[]` (`SaleDetail`; legacy single `saleDetails`). Includes packages from
`utils/serviceCatalog.ts`, bulk quantity and discount ladder (`utils/bulkDiscount.ts`), earned
discount (review/referral 10%, `utils/saleDiscount.ts`), the 10% member authority, partial
payments (`payments[]`, `utils/salePayments.ts`), delivery promise (`utils/promiseSla.ts`), the
client brief (`AdRequirement`, incl. `customCharacter` — required when the Custom Character
category is sold), edit log, dispute proof. `verificationStatus: pending | verified | rejected`.
**One permanent `saleId` per sale (2026-10-08, owner).** `SaleDetail.saleId` = `<leadId>_<ms recorded>`;
its order is `orders/o_<saleId>` — the id `orders.orderDocId` always gave, so no migration
(`utils/saleIdentity`: `saleIdOf` derives it for older sales, `withSaleIds` stamps it on the next write;
`timestampMs` reads a JSON'd `{seconds, nanoseconds}` exactly). **Every sale write goes through
`services/sales.ts`, in a Firestore transaction, finding the sale by id in the lead as it is now:**
`recordSale` (the sale + its order together; a retry with identical content writes nothing; a different
sale in the same millisecond takes the next free id), `updateSale` (`utils/saleEdit.mergeSaleEdit` lays
only what the form changed onto the current sale — an approval, a payment or a penalty saved meanwhile
survives; same order, its status/job untouched; the job's changed fields via `jobPatchForSaleEdit`;
`sale_edited` popups when the tech side has started), `deleteSale` (sale + order + order chat + SMM month
in one transaction, then the `order_new` / `smm_new` bells; refused with `SaleWriteError("sale_has_work")`
once there is work), `deleteLeadWithSales` (My Leads' custom lead, the sales admin's Leads pages),
`mutateSaleItems` (Sales Approvals' verify / reject / revoke / bulk / duplicate resolution, the payment
panel). `SaleForm` has an in-flight guard, keeps the delivery promise's start on an edit, shows "The tech
team is already working on this sale (Ravi)" and locks the service for a started sale; My Leads keys rows,
the edit form, the log and the note composer by `saleId`.
**Real Owner Duo (2026-10-14, `ai-ads.md` §17.2):** the Special Category group "Real Owner Face — Duo" sells three
configurations — Male + Male, Female + Female, Male + Female (`owner_duo_*`). The salesperson picks the configuration
only; the two owners' photos are uploaded on the tech side (the studio's two slots). Picking one shows, in the sale form,
"Also collect a clear photo of EACH owner's face — two photos, one per owner" with who stands where
(`data-test="sale-owner-duo-note"`, from `characterPacks.ownerPhotoSlots`); the client's WhatsApp confirmation
(`utils/salesMessage`) asks for "a clear photo of EACH owner's face — two photos, one of the gentleman and the lady
(both gentlemen / both ladies), each person on their own" and says "Both owners speak in every clip"; the job's Special
Category note (`components/work/SpecialCategoryFields`, `data-test="job-owner-duo-note"`) says both photos are required;
the attire line reads "👨👩 man & woman" for the mixed owners (`adRequirement.castLabelFor`; the Human Duo keeps "woman &
man"). The pack line says "Both owners speak in every clip" (sale form, job form, studio, client message), and the tech
member's WhatsApp requirements message (`adRequirement.buildAssignmentRequirementsMessage`) says who is who — "Owner 1 =
the man (LEFT), Owner 2 = the woman (RIGHT); upload one clear photo of EACH owner". The single Real Owner Face keeps its
one-photo notes.
**A client's next SMM sale opens as a renewal by itself (owner, 2026-12-22).** With the SMM category picked, `SaleForm` looks up the
number's last month (same business name) and opens as its renewal even without Renew; **"Not a renewal — this is a different business
on the same number"** saves `SmmSaleSpec.separateBusiness`. When that last month had nothing posted, the note says to ask the tech
admin for Restart month instead of recording a sale (`smm.md` §9.9). My Leads no longer prefills a month already renewed.
**Bank or cash (owner, 2026-12-22: "a sale paid in cash must go to the Cash account").** Where an amount is typed as received the form asks **Paid
by: Bank / UPI · Cash** (`components/sales/PaidByChoice`): `SaleDetail.paidBy` for the money taken at the sale, `SalePayment.paidBy` for a balance
collected later (My Leads → Collect); `"cash"` or absent = bank. It decides only which account of Income & Expenses the money lands in (`money.md`
§9.26), never the revenue or the commission. SalesApprovals shows "Cash" beside the amount, and Edit can correct it later.
**Sale dates, payments and commission (owner, 2026-10-15).** (1) **"Month starts on"** — an SMM sale asks the day its month
starts (`SmmSaleSpec.startDate`, `data-test="sale-smm-start"`): a renewal opens on the renewed month's end date
(`renewal.previousEnd` — always, even recorded late), refuses an earlier day ("The last month runs until 5 Oct — the next
month can't start before 6 Oct.") and says a later one in days ("3 days after the last month ended (6 Oct)."); a new client
opens on the sale day. The renewal note shows the value that is saved. On an edit the field is hidden and the saved start
kept (a read-only line; never added to an older sale). The month is made on it (`smm.md` §9.9). (2) **"Collected on"** —
My Leads → Pending payments → Collect asks the day the money came (`collect-day`; today by default, not before the sale
day nor in the future — `salePayments.collectedOnProblem`; stamped `collectedAtFor(day)`: the moment when today, else
midday of that day) and says which pay period it counts in. (3) **The advance is the first payment** — the form used to
seed "advance" with the total collected and save it as the advance again, so later balances counted twice; now it holds
the first payment only, later balances are listed "Also collected after the sale: ₹3,000 (09 Oct) — kept as recorded"
(`advance-later-payments`) and counted in Pending payment; ticking "Advance collected" on an edit dates it to the sale
(id `pay_opening`); unticking it with a recorded balance is refused in the form and by `services/sales.updateSale`
(`SaleWriteError("payments_locked")`, `utils/saleEdit.paymentEditRefusal`). (4) **First approval** —
`SaleDetail.firstVerifiedAt` is set at the first approval and kept by every revoke, rejection and re-approval
(`utils/saleDecision.keepFirstApproval`, in all five decision writes of `SalesApprovals`); a re-approval used to re-date
`verifiedAt`, so an old settlement paid the sale again (`people.md` §9.14). (5) **Commission as sales see it** — ONE rule
(`utils/salesPay`, `people.md` §9.14): it counts in the pay period the money was COLLECTED, at the rate (5% / 10%) that
applied in that period (`users.payHistory`), only when the period reached 75% of its target; Settlements never pays what
Sales Payroll paid, nor the reverse. My Salary and the sales Dashboard (`useSalesEarnings`) leave out collections
Settlements paid (`incentive-settled-note`); the member's **Settlements** lists periods
(`components/sales/CommissionPeriodList`: in payroll / running / due / withheld / settled / none) and requests ENDED
periods only; **My Performance**'s settlement panel is `commissionByPeriod`, and its "My Earnings This Period · estimate"
is `salesPay.runningPlanEstimate` — the plan and target of the running period, each option's incentive ₹0 under 75% with
"· ₹X at 75% of target" and a gate line (`earnings-gate`); Option 1's salary part (≤ ₹5,000) is never gated. The
**Leaderboard**'s Day / Month / Career incentive columns: **plan rate (5% / 10%) × the VERIFIED money collected in the
window, with NO 75% target check** (owner, 2026-10-19 — the board as before 2026-10-15). `calcCommission` calls
`commissionInWindow` with `dailyTarget: 0` (= no target) and the rate that applied in each period (`payTerms`). From
2026-10-15 to 10-19 it was gated, so members with a target read ₹0 mid-month. The gate still decides what is PAID
(Sales Payroll, Settlements, My Salary); the revenue ranking is unchanged.

**Forever Invitations (owner, 2026-11-19).** A service in the sale form (`forever_invitations`, no packages: the member types the amount paid + payment screenshot; no video brief). Only for it the form asks Client name, Client number, Invitation type (`utils/foreverInvitations.INVITATION_TYPES`, Custom → typed) and Template name (`data-test="sale-invitation"`, all required); saved as `SaleDetail.invitation`. The client's WhatsApp confirmation (`salesMessage`) is its own: name, template, occasion, delivery within 24 hours, then a framed **price block** (`💰 *PRICE: ₹X*`, Paid, Balance only when owed) that always prints — the price falls back to the money collected (`salePayments.collectedOf`) when `amount` is missing (2026-11-19). The client number is saved as digits only (`/\D/g`; it was `/D/g`).

**9.11 Clients, feedback & upsell, reviews** ✅. `pages/shared/Clients.tsx`,
`pages/shared/FeedbackUpsell.tsx`, `pages/sales-admin/ClientLookup.tsx`,
`pages/sales-member/MyClients.tsx`, `MyReviews.tsx`; `services/clients.ts`, `saleFeedback.ts`,
`upsell.ts`, `reviews.ts`; `utils/upsellLadder.ts`, `salesClients.ts`, `clientValue.ts`.
Collections `clients` (doc id = digits-only phone), `review_tasks`, `app_settings/clients_backfill`.
Rules: the client record is upserted on work completion and on verification. Feedback lives on
`orders.feedback`; both work and service ratings are required before the upsell button appears
(`feedbackComplete`). Review task: sales admin assigns → member uploads a 5★ screenshot → admin
verifies (10% loyalty discount) → member uploads a feedback video.

**9.18 Training & sales scripts** ✅. `pages/*/TrainingModules.tsx` (admin CRUD),
`pages/*/Training.tsx` (members; filtered by department in `["tech"|"sales","all"]`),
`pages/sales-member/SalesScripts.tsx` (≈2.2k lines, .docx export, active festival from
`settings/salesConfig`). Collection `training_modules`.

**9.28 WhatsApp offers** 🟡 (owner, 2026-12-26; sending is ON since 16:19 that day). `pages/sales-member/WhatsAppOffers.tsx` (`/sales/whatsapp`, looks like WhatsApp Web), `pages/sales-admin/WhatsAppSettings.tsx` (`/sales-admin/whatsapp`: each member's WhatsApp number, video link, messages),
`components/sales/whatsapp/` (`WaChatList`, `WaChatPane`, `WaComposer`, `WaBookPhoto`, `WaParts`, `wa.css`), `services/whatsappOffers`, `utils/waOffers` (rules), `utils/waChats` (the chat list), `utils/waLeads` + `services/enquiryBook` (leads, the photo of the book), server `api/whatsapp` (`backend-security.md` §12). Collections `wa_members`, `wa_messages`, `wa_replies`, `wa_seen`, `wa_stops` (`data-model.md`).
- **The screen (owner, 2026-12-26: "same WhatsApp interface, ditto"):** the chat list (search, All / Unread / Replied), the chat with bubbles, ticks and wallpaper, light and dark from the app's switch; on a phone the list, then the chat, and
  Back closes the chat. One client: + brings the ready messages, the rest of the bar is "Type a message". Many: the green + (New offer) ticks clients, shows the message, asks once. Styles only in `.wa` (`wa.css`). Not there on purpose: calls, status,
  channels, media.
- **Own words (owner, 2026-12-26):** WhatsApp takes them from the company's number only within 24 hours of the client's last answer (`waOffers.waMayType`, checked by the page and the server). Outside that time the typed words go with one tap to the
  salesperson's own WhatsApp. Never to many clients at once.
- **While sending is locked (owner, 2026-12-26):** the ready messages (New Year, Sankranti, promotional video: `waOffers.WA_SAMPLES`) go one client at a time from her own WhatsApp, words filled in; she adds the video there. The app does not know whether it was sent.
- **An offer to many goes on without the page (owner, 2026-12-29):** the page hands the list over (`start`), the server sends in runs of 35 s (`work`, `waitUntil`), each run calls the next one, and the page reads the count every 3 s (`job`). A lost run is
  picked up by the next look at the count or the next event from Meta; after 30 minutes standing still it is closed, never sent late. One offer at a time per member. The small line above the chats shows it on every device.
- **Whose clients:** the list is the member's own sold clients (`buildSalesClients` over their orders); the server reads the orders again, skips everybody else's, and takes the client's name from the sale (a name with a link or a phone number becomes "Sir/Madam").
- **Clients | Leads (owner, 2026-12-26; built 2026-12-28):** the second tab is her own leads without a sale (`waLeadPeople`: not frozen, not sold, not a client). The server looks up only the picked numbers (`ownLeads`: `assignedTo` her, not frozen, the number's lock not a colleague's).
  Leads handed out as "C12" are greeted "Sir/Madam" (`waLeadName`). Ticks stay while she changes tab.
- **Photo of the enquiry book:** Gemini reads the numbers (`readBookPhoto`; the photo is kept nowhere), she compares each with the photo, then they become her leads through `claimNumber`. A number that is not a whole mobile number cannot be ticked, a doubted one starts unticked,
  and a colleague's number is never taken over from here, not even after 24 hours.
- **No more offers:** ⋮ in a chat, or the client's whole answer "stop" (`isWaStop`; works once answers come here). It holds for the whole team until the one who holds it (for a client's own stop: their salesperson) allows offers again; `takeStop` keeps a client's stop first of all, however old our message is.
- **Select all** ticks at most what may still go out today and says so.
- **Once:** one template goes to one number once, whoever sends it (the document id is template + number, claimed before sending). Only a clear refusal by WhatsApp may be tried again.
- **What a member sends with (owner, 2026-12-26: "my team starts at 5"):** until the sales admin has saved anything for her, the Business WhatsApp number of her own profile and every approved `dts_` message that needs no video link (`kitOf` in `api/whatsapp`).
  Whatever the admin saves wins, an empty number or no message too: that stops her. At most 500 messages a day for the whole team (`DAILY_CAP`, `WHATSAPP_DAILY_CAP`; owner, 2027-01-02, was 200).
- **Test phone (owner, 2026-12-26):** `WHATSAPP_TEST_PHONES` ("login email:number", server only) puts the owner's own phone ("Dream Team Test") beside the clients of that one login, so a message can be seen as a client sees it without a made-up sale.
- **The lock:** nothing is sent and no event is kept unless the server variable `WHATSAPP_LIVE` is exactly `on` (it is). Taking it away and deploying again brings back "Practice mode". No button in the app opens or closes it.
- **Reaching her:** the approved messages (`dts_new_year_video`, `dts_sankranti_video`, `dts_promotional_video`) are words only and name the salesperson and her WhatsApp number ({{3}}), because answers do not come here yet.
- **Copy numbers** (owner, 2026-12-31; `WaNumbers`, `utils/waRange`): copy icon above the chats (and in a new offer while nobody is ticked) → From – To by serial number, no daily limit. 1 = the oldest, by FIRST purchase (leads: when they asked), so numbers do not move when a client buys again; "Old to new" follows the same order and shows them. What was copied is kept in `wa_copies/{uid}` (server only; `log`, `phones`), read with `overview`: history, "copied before", and From starts at the first number never copied. It does not block ticking for an offer.
- **Client chat number** (owner, 2026-12-30): ⋮ above the chats, and in an open chat, opens a popup with the number the button of her offers leads to, and "Open as a client" (`WaNumber`). She cannot change it; the sales admin does.
- **"I'm interested"** (built, in no message yet): the client gets a button that opens the salesperson's own WhatsApp (message or WhatsApp call); a phone-call icon stands at the top of an open chat since 2026-12-30 (the team asked, the owner agreed; it needs a SIM).
- **The number is shared** with Rebuild (live client) and School OS until the owner removes them: never change a setting of the number or the account, never change the webhook of the two apps joined to it ("Rebuild Fitness"; "Dream Team Posting", whose key we use and whose webhook goes to the Rebuild product).
  Meta tells every joined app about replies, so our clients' answers and the delivery reports reach that product, not us: ticks stay at "sent" and own words cannot go from the company's number. The owner switched sending on knowing this (2026-12-26).
- **Our templates** are named `dts_…`; every other name on the account belongs to another product and is never shown or sent.

## 24. BUSINESS RULES (IMPLEMENTED; verified in code)

- **Numbers:** a claim reserves for 24h; takeover is allowed after that and freezes the old lead;
  a sale-freeze lasts 1–7 days; lock writes are transactions capped at 2 attempts. A lock whose lead is frozen tells
  its owner who has the number; a lock whose lead was deleted lets its owner add the number fresh (2026-10-19).
- **Search finds a number on any day** (owner, 2026-10-19): typing in My Leads' search ignores the day filter.
- **Discount authority:** a member may give up to **10%** alone. Beyond that the sales admin approves
  the discount (verifying the sale approves it). **Since 2026-10-05 (owner) the sale reaches the tech side
  at once anyway** — its order is made at sale time with `saleVerified:false` ("Pending approval" on the
  Orders queue); a rejected sale is cancelled as before. Sales held under the old rule get their order when a
  sales admin opens Sales Approvals (`orders.releaseHeldSales`). An earned discount
  (Google review and/or referral) is worth **10%** and does not stack to 20%.
- **A sale's identity, edits and deletes (owner, 2026-10-08):** every sale has one immutable `saleId`;
  creating makes one sale and one order; an EDIT updates that same sale and order and never makes a new
  one. A sale the tech team has started (an order assigned / handed in / delivered, or any job pointing at
  it) **can still be edited** — the assignment is kept, the job takes the changed fields, and the tech
  admin(s), the team leaders and the member holding the job get a `sale_edited` popup with what changed
  (members and leaders never see price lines) — but its **service cannot change** (category, kind of
  video, number of videos, a Custom sale's base service): the tech admin takes the work back first. A sale
  nobody has started is **deleted everywhere at once** (sale, order, client chat, its SMM month, its "new
  order" bells); a started one is **never deleted** — by the salesperson or the sales admin — and the row
  says "Can't delete — work started (Ravi)". Deleting a lead deletes its sales the same way and is refused
  while one has work. Revoking an approval keeps the order on the tech side ("Pending approval"); only a
  rejection takes it out. (Before: edits were locked after assignment with update notes instead, and a
  delete left the job with a `saleDeleted` banner — jobs flagged that way earlier keep their banner.)
- **Bank or cash (owner, 2026-12-22):** every payment of a sale says whether it came by bank / UPI (the usual) or in cash; cash goes to the Cash
  account of Income & Expenses.
- **Sale dates and payments (owner, 2026-10-15):** an SMM sale says when its month starts (a renewal on the old end
  date or later, never earlier; a new client on the sale day unless changed). A balance is dated the day the money came —
  never before the sale, never in the future. Editing a sale never drops or re-dates a recorded payment; the advance is
  only the first payment.
- **Commission (owner, 2026-10-15, "Payroll's rule everywhere"):** the 5% / 10% counts in the pay period the money is
  collected, at the rate of that period, and only when the period reaches 75% of its target. A period or a collection is
  paid once — by Sales Payroll or by Settlements, never both. A member asks Settlements only for periods that have ended.
- **Feedback gate:** upsell only after **both** work and service feedback; tech admin and leader
  can read but not enter feedback.
- **Upsell ladder:** ad → social → website → software, measured from the highest rung owned.

## 25. CURRENT IMPLEMENTATION STATUS

**PARTIALLY IMPLEMENTED 🟡:**
- WhatsApp offers (2026-12-26): sending works (first message to one client, accepted by WhatsApp). Still open: answers and delivery ticks (needs a Meta app of our own, joined to the account, with `https://dreamteamos.vercel.app/api/whatsapp` as its webhook,
  `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`); a video inside the message (a new template with a video header).
  Known: a member may add any number as a lead and write to it (that is what the enquiry book is for); bounded by the number's lock, once per message, "No more offers" and the daily limit. Not tried: a real handwritten page.
- My Leads speed (2026-10-19): the member's whole lead history still loads (one session listener, ~2,000 docs for a
  long-serving member; the persistent cache makes later opens fast). Duplicates added by an admin during the session
  show from the next session or Recheck. The resolver still freezes the lead of a member who ADDED the number
  themselves when the other member's lead is older (a business-rule question, unchanged).
- Sale identity (2026-10-08): `smmSetup` (Add SMM sale's set-up of an existing sale) still passes the
  sale's position (`itemIndex`) from a fresh read; the risk window is a delete in the same second.
  `cancelOrderForSale` (rejections) still deletes a waiting order without its chat (a re-approval reopens
  both). An edit is saved (and told) only when `saleChangeList` names a change — an edit whose only change
  is something it does not name (an SMM sale's price-mode toggle, an earned-discount proof re-uploaded) is
  treated as "nothing changed", as before. Waiting orders whose sale was deleted before this fix leave the queue only when a tech admin /
  team leader opens Orders or Work Assign (`healOrphanOrdersOnOpen`, once a session).
- Sale dates and commission (2026-10-15): a sale revoked and re-approved BEFORE 2026-10-15 has no `firstVerifiedAt`, so
  for settlements made before then a balance collected between two old settlements could be paid once more (the old data
  cannot tell). A settlement stays paid if its sale is rejected later (no claw-back, as before). The renewals card's "+₹"
  is an estimate per renewal, not gated (`smm.md`). Checked by jsdom and in-memory-Firestore tests (`commissionRuleOct15`,
  `collectedOnOct15`, `smmSaleForm`, `smmStartDatesOct15`, `payLeftoversOct15`) — not against live Firebase.
- Special-category catalogue: `SaleForm` keeps its own copy of the picker instead of
  `SpecialCategoryFields` (both now carry the Custom Character description field). The Custom
  Character description and the Real Owner Face image are enforced (2026-09-22); the Real Owner Duo's two photos
  (2026-10-14) are enforced in the studio and the generator, not at sale time (the sale form only reminds the
  salesperson to collect them).
