---
paths:
  - "src/App.tsx"
  - "src/utils/roleHelpers.ts"
  - "src/components/layout/**"
  - "src/components/team/**"
  - "src/components/onboarding/**"
  - "src/components/{EditMemberModal,MemberPasswordModal,MemberAvatar,ProfilePhotoUpload}.tsx"
  - "src/pages/*/MyTeam.tsx"
  - "src/pages/main-admin/TeamManagement.tsx"
  - "src/pages/shared/MemberProfileDetail.tsx"
  - "src/pages/tech-admin/MemberHistory.tsx"
  - "src/pages/sales-admin/MemberSalesHistory.tsx"
  - "src/pages/*/Settings.tsx"
  - "src/pages/Index.tsx"
  - "src/pages/PlaceholderPage.tsx"
  - "src/pages/NotFound.tsx"
  - "docs/firestore-rules*.md"
---

# Roles, permissions, pages & routes, team management — DTS-OS module context

> Part of the project context (CLAUDE.md → Context map). Claude Code loads this file automatically when a
> file matching the `paths:` above is read or edited. Section numbers are CLAUDE.md's originals, so a
> reference such as "§17.2" still points here. Keep it current per CLAUDE.md §30 step 8; the source code wins.

## 7. USER ROLES

`UserRole` (`src/types/index.ts`): `main_admin | tech_admin | sales_admin | accounts_admin |
tech_member | sales_member | tech_team_leader`. Stored as `users/{uid}.role`. The route guard
(`AppLayout`) and navigation (`roleHelpers.NAV`) are keyed on it.

**Teams are implicit.** There is no `teams` collection. A team is "all users whose `createdBy`
equals the admin's uid". A team leader finds their team through their own `createdBy` (their
tech admin). Filters like `u.createdBy === teamAdminUid` recur across pages.

| Role (label) | Purpose | Created by | Lands on | Can do (implemented) | Cannot / restricted |
|---|---|---|---|---|---|
| `main_admin` (Main Admin) | Company owner / overview | Seed account auto-created on first login (hard-coded email in `Login.tsx`) | `/main-admin/dashboard` | Create tech/sales/accounts **admins**; activate, deactivate, delete any user; reset password email; view stored credentials; company-wide dashboards (revenue, tech, sales, accounts, P&L, sessions); clients (manage profiles, import); SMM overseer | No access to `/tech-admin/*`, `/sales-admin/*`, etc. (route guard). Several helpers grant main_admin powers (feedback, bulk slots, promise extension) that are only reachable where main_admin has a route |
| `tech_admin` (Tech Admin, "CTO" signatory) | Runs the tech department | main_admin | `/tech-admin/dashboard` | Create tech_member / tech_team_leader (quick add or hiring invite); toggle `externalCreator`, `smmLeader`, employment type; Orders queue incl. **purge**; assign, unassign, reassign, verify work, send back for edits; work reports; attendance overrides, holidays, leave approvals; tech payroll; HR centre (issue/delete documents); Drive folder URLs; training; Tools (AI platform, script checker, generation history); **Cinematic Ads**; **AI Accounts** (every Flow and paid account, credits, settings); chat monitor; clients import; SMM overseer | Cannot record client feedback (read-only by design) |
| `sales_admin` (Sales Admin, "CEO" signatory) | Runs the sales department | main_admin | `/sales-admin/leaderboard` | Create sales_member; distribute numbers (Leads Management, per-member assign, schedule pools); **verify or reject sales and approve over-10% discounts**; resolve duplicate-sale disputes and frozen numbers; client lookup; settlements (commission payouts); sales payroll; attendance; analytics; training and scripts; HR centre; record client feedback; manage client profiles; assign review tasks; chat monitor; SMM overseer | No access to the tech Orders queue or Work Assign |
| `accounts_admin` (Accounts Admin) | Finance bookkeeping | main_admin | `/accounts/dashboard` | Accounts dashboard; revenue summary; Income & Expenses (2026-12-19: expenses + other income CRUD); salary management (edit `users.salary`, `salary_receipts`) | No `/smm`, no chat, no profile page (`getProfileRoute` → "") |
| `tech_team_leader` (Tech Team Leader) | Supervises a tech team under a tech admin | tech_admin | `/team-leader/work-assign` | Orders queue (remove/restore, **not purge**); Work Assign; unassign/reassign; verify / send back; work reports; attendance and leave; HR centre (send agreements, **cannot delete** documents); activity history; Tools; **AI Accounts** (same as the tech admin); own profile/HR docs; SMM overseer; extend promises | No pricing UI on their Work Assign page; no payroll route; no dashboard |
| `tech_member` (Tech Member) | Produces ads | tech_admin (or hiring link) | `/tech/dashboard` | Daily check-in/out (mandatory prompt); My Work (open job with access code, AI platform, submit, undo completion); Recent Ads; analytics; salary dashboard; SMM months they are on (worked from Social Media — their month job opens from the month's page, not My Work); bulk video slots assigned to them; extend promise on own job; team chat and meetings; profile, KYC, documents; **My AI Accounts** (own Flow accounts and credits; a video job asks for its Flow credits before it is marked complete) | Cannot assign work, including to themselves |
| `sales_member` (Sales Executive) | Calls leads and sells | sales_admin (or hiring link) | `/sales/dashboard` | My Leads (claim numbers, call statuses, record/edit/delete sales, freeze sold numbers 1–7 days, dispute proof); client chats for own orders; My Clients (feedback, upsell); review tasks; performance; salary and settlements (request payout); leaderboard (**month view only**); scripts, training; activity history; SMM months they sold, and their renewals and renewal money ("My Social Media" card) | Discounts over 10% need sales admin approval (the sale still reaches the tech side at once, since 2026-10-05); a sale the tech team has started can be edited (not its service; the job follows and the tech side gets a popup) but never deleted (2026-10-08) |

**Flags (additive, not roles):**
- `externalCreator: true` on a `tech_member`: navigation is only **Create Ad** + **My Profile**.
  `AppLayout` redirects any other path to `/tech/create`. Excluded from team lists, attendance,
  payroll and reports. Their `ai_generations` are visible to the tech admin (`AdsHistoryModal`).
  Set by tech admin in My Team.
- `smmLeader: true` — shown as **Social Media Team Lead** (2026-10-01). **A hybrid role since 2026-10-12
  (owner):** SEES every SMM month and everyone's work on it (`utils/smmPlan.isSmmOverseer`) but is **view-only**
  on a month somebody else works, and on a month she is personally on (a seat / `watchers`) has exactly a
  member's working rights — one answer, `smmPlan.canEditCampaign`; `isViewOnlySmmLead` = the flag on a role that
  is not an SMM admin (a Tech Team Leader or admin with the flag keeps their role's full rights). She sets up,
  assigns, renames, moves pieces in and deletes NO month (she could set up / assign / delete 2026-10-01 → 10-12)
  and adds no month that had no sale (`canAddNoSaleMonth`, hers 2026-10-05 → 10-12); she never records a sale
  (`canRecordSmmSaleForSeller`). Enforced in the screens, in the services (`services/smm.assertMayChangeMonth` /
  `assertMayManageMonths`, reading the signed-in user) and in the `smm_campaigns` Firestore rule (once
  published) — see `smm.md` §9.9 "The Team Lead, view-only". Is notified when a month is sold (`smm_new_month`,
  informational since 2026-10-12), and since 2026-10-08 sees **Social Media → Attendance** — TODAY's attendance
  of the Social Media team for her daily meeting (who to call, who is not coming, who is in), view only for the
  days, and may correct who is on the team with **Edit team** (`utils/smmAttendance.canSeeSmmAttendance` /
  `canEditSmmTeam`; kept by the owner on 2026-10-12; no new route). Keeps their normal role. Appointed by the tech admin
  or main admin in the Team Lead panel at the top of `/smm` (`SmmTeamLeadPanel`, `canAppointSmmLead`)
  or the megaphone toggle in My Team; both go through `services/smm.setSmmTeamLead` (notifies them).
- **Team leader menu switches** (2026-12-10, owner) — `users.menuAccess` on a `tech_team_leader`: the menu paths
  that are ON. A new leader (Quick add in My Team, or a hiring invite — `api/onboarding` + its dev twin) starts with
  **Orders, Work Assign, Daily Operations** (+ My Profile, never switchable); absent = the whole menu (leaders made
  before). The tech admin switches items on / off in My Team → **Menu** (grid icon, `components/team/LeaderMenuModal`).
  `roleHelpers.getNavItems` hides switched-off items; `AppLayout` sends a switched-off URL (sub-pages too, e.g.
  `/smm/control`, `/dev-os/*`) to `defaultRouteForUser`, which falls back to the first allowed page when Work Assign is
  off. Rules in `utils/leaderMenu`. UI-only (the `users` doc is staff-writable, §8.1). Daily Ops still needs full-time
  on site; Invoices still needs the company switch. **In the rules since 2026-12-16:** only the tech admin
  writes `menuAccess`, and a leader without the pay token reads no `payroll_lines` but their own (the salary fields on
  `users` / `employee_profiles` are still readable). **Attendance view (owner, 2026-12-16):** with Attendance on, the
  Menu window asks **Only attendance** / **Full, with salary**; Full stores the token `LEADER_PAY_TOKEN`
  ("pay:attendance-salary", never a page) in `menuAccess`; `leaderMenu.leaderSeesPay` gates Team Attendance's salary
  line (and its `payroll_lines` listener). No list (old leaders) = Full; new / reset = Only attendance.
- **Team Lead login linked to a personal account** (2026-12-23, owner) — My Team → the lead's card or row → the link icon
  (`components/team/LinkAccountModal`): the tech admin picks which tech member is the same person (same phone / name first), or unlinks. One to one, same
  team. The lead login gets **My Attendance** (`/team-leader/my-day`, `requiresLinkedAccount`, never switchable; without a link it goes home) and both logins
  get **Open my account** / **Open Team Lead login** (`OpenLinkedAccountButton`, sidebar and My Attendance): one tap, no password. What it does: `people.md` §9.13.
- **Invoice Builder switch** (2026-10-08) — not a per-user flag: ONE company-wide setting,
  `invoice_settings/access.teamLeadersEnabled`, decides whether Tech Team Leaders may use `/invoices`. Set by
  the tech admin or main admin in Settings → Invoice Builder (`InvoiceAccessCard`). See `invoices.md` §9.22.

**Non-account actors:**
- **Client (guest)**: opens `/c/:chatId`. `api/order-chat` mints a custom token with an
  `orderChat` claim scoped to that one room, and only after the room is `clientReady`
  (i.e. assigned).
- **Candidate**: opens `/join/:inviteId`, enters a 4-digit code, signs the offer then the joining
  letter, and receives a login. All steps go through `api/onboarding`.
- **Public verifier**: opens `/verify/:uid` and reads `public_badges/{uid}` (card-face data only); since 2026-12-30 also `/id/<EMPLOYEE_ID>-<CODE>`,
  the new 3D ID card (`public_id_cards/{EMPLOYEE_ID}-{CODE}`: one card by its whole address, never the list; `people.md` §9.15).

**Deactivation:** `users.isActive === false` blocks login (`Login.tsx`) and signs out a live
session (`useAuth` onSnapshot, confirmed against the server). A strict `=== false` check keeps
legacy users without the field active.

## 8. PERMISSIONS

### 8.1 Where permissions are enforced
1. **Route guard (frontend only).** `AppLayout allowedRoles` in `App.tsx`. A wrong role is sent to
   their OWN home, `defaultRouteForUser(user)` (since 2026-10-19, audit D-08; it was `/login`, which read as signed out). External creators are confined to
   `EXTERNAL_CREATOR_ROUTES`.
2. **In-page and helper checks (frontend only).** For example `canPurgeOrders`,
   `canAssignBulkVideos`, `canCompleteBulkVideo`, `canEditProgress`, `canExtendPromise`,
   `canRecordFeedback`, `isSmmOverseer`/`canEditCampaign`, `Clients.canManage`/`canImport`,
   `Payroll.canManage`, `HrCenter.isAdmin → canDelete`, `Leaderboard.isAdmin` (career view).
3. **Server-side checks.** `api/order-chat.ts` (guest token claim, staff must be a room
   participant, CORS allow-list), `api/onboarding.ts` (4-digit code, 5 tries / 15 min lockout),
   `api/devos.ts` (2026-10-18: the Development OS — ID token → `users/{uid}`; every Dev OS write and role check is
   here; switched-off accounts and external creators refused in `engine/router.dispatch`).
   `api/send-notification.ts` takes only an active staff member's ID token (2026-10-18); `api/staff-account.ts`
   (2026-10-18) creates logins for admins only (`CAN_CREATE`).
4. **Firestore rules**, documented in `docs/firestore-rules.md`: helpers `isStaff` (signed-in and
   no `orderChat` claim), `isAdmin` (main/tech/sales admin), `isManager` (+ team leader). Special
   rules cover `employee_profiles`, `public_badges`, `public_id_cards`, `member_credentials`, `hr_documents`,
   `company_settings`, `hr_counters`, `onboarding_invites`, `cinematic_projects`, `order_chats`
   (+messages), `calls`, the AI-account collections, (2026-10-08) `invoices`, `invoice_counters`,
   `invoice_numbers`, `invoice_settings` (`canUseInvoices`, `invoiceAdmin`; kept out of the catch-all), and
   (2026-10-12) `smm_campaigns` (`isViewOnlySmmLead`: the Social Media Team Lead updates only months she is on and
   creates / deletes none; every other role as under the catch-all), and (2026-10-18) every `devos_*` collection
   (browsers write none; a person reads only their own `devos_users/{uid}` record; boards, leagues, missions and the
   policy are staff-readable; the rest is server-only — kept out of the catch-all by its prefix).
   Everything else falls to a catch-all: **any staff may read and write**.
   **Published 2026-10-18** (anonymous access refused; checked from outside). Since 2026-12-16 `users` and
   `payroll_lines` have their own rules (role / `menuAccess` changes locked, payment records private).

> Consequence: almost every "who can do what" below is a UI rule. A signed-in staff account can
> technically write most collections directly. Do not describe a UI rule as a security boundary.

### 8.2 Permission matrix (UI-enforced unless noted)

| Action | main | tech_admin | team_leader | tech_member | sales_admin | sales_member | accounts |
|---|---|---|---|---|---|---|---|
| Create admin accounts | ✅ | | | | | | |
| Create tech members / leaders | | ✅ | | | | | |
| Create sales members | | | | | ✅ | | |
| Send hiring invite (`OnboardInviteModal`) | | ✅ | | | ✅ | | |
| Deactivate / delete users | ✅ all | ✅ own team | | | ✅ own team | | |
| View stored passwords (`member_credentials`) | ✅ | ✅ | | | ✅ | | |
| Distribute numbers / schedule pools | | | | | ✅ | claim own | |
| Request a number a colleague holds (2026-10-19, My Leads) | | | | | | ✅ | |
| Give / decline a requested number — unsold (`mayDecideNumberRequest`) | ✅ (no screen) | | | | ✅ team (Leads Management) | ✅ as the holder | |
| Give a SOLD number on request (holder's sales stay on their lead) | ✅ (no screen) | | | | ✅ | | |
| Record / edit own sale (also after work starts, 2026-10-08 — not its service) | | | | | | ✅ | |
| Delete a sale — only while nobody on the tech side has started it (2026-10-08) | | | | | ✅ | ✅ own | |
| `sale_edited` popup when a started sale is edited | | ✅ | ✅ | ✅ job holder | | | |
| Verify / reject sale, approve >10% discount | | | | | ✅ | | |
| See Orders queue | | ✅ | ✅ | | | own sold orders | |
| Remove / restore orders | | ✅ | ✅ | | | | |
| Purge removed orders | | ✅ (`canPurgeOrders`) | | | | | |
| Assign / unassign / reassign work | | ✅ | ✅ | | | | |
| Open job + AI generator for a job | | | | ✅ assignee | | | |
| Use AI generator freely | | ✅ (Tools) | ✅ (Tools) | ext. creator only | | | |
| Complete (submit) work | | | | ✅ assignee | | | |
| Verify / send back for edits | | ✅ | ✅ | | | | |
| Extend delivery promise (once) | ✅ | ✅ | ✅ | own job | | own sale | |
| Record client feedback | ✅ | read-only | read-only | | ✅ | ✅ own sale | |
| Assign bulk video slots | ✅ | ✅ | ✅ | | | | |
| Tick bulk slot done | ✅ | ✅ | ✅ | own slot | | | |
| Edit order progress counters (non-derived) | ✅ | ✅ | ✅ | track holder | | | |
| See all SMM months | ✅ | ✅ | ✅ | smmLeader (view only on others' months, 2026-10-12) | ✅ | | |
| Add SMM sale for a salesperson (`canRecordSmmSaleForSeller`) | ✅ | ✅ | ✅ | | | | |
| Add an SMM month that had no sale — not counted (`canAddNoSaleMonth`) | ✅ | ✅ | ✅ | (smmLeader 2026-10-05 → 10-12 only) | | sees it, renews it | |
| Set up / assign / edit an SMM month (`canSetUpSmm`) | ✅ | ✅ | ✅ | (smmLeader until 2026-10-12) | | | |
| Renew an SMM month — as a sale (`canRenewSmm`) | | | | | | ✅ own month | |
| "Create next renewal" — Month N+1 directly, no sale (`canAdminRenewSmm`; also refused in `createRenewalMonth`) | ✅ | ✅ | (2026-10-12 only; Remind instead since 10-13) | | | Renew (the sale) instead | |
| Social Media → Money: company renewals in ₹ (`canSeeSmmMoney`, 2026-10-05) | ✅ | ✅ | | | ✅ | own card only | |
| Social Media → Attendance: today's board of the Social Media team (days view only) + Edit team (`canSeeSmmAttendance` / `canEditSmmTeam`, 2026-10-08) | ✅ | ✅ | smmLeader | smmLeader | | | |
| 11 AM / 5 PM "update your posts" popup (`SmmStatusCheckPopup`, 2026-10-05; waits its turn through the popup coordinator since 2026-10-15) | | if on a month's team | if on a month's team | if on a month's team | | | |
| SMM Delivery Control: switch Off / Preview / Live (off needs a reason; the other main admins are told) and its numbers (`canManageSmmDelivery`, 2026-10-15 — service + `app_settings` rule; Delivery Control → Settings) | ✅ | ✅ | see only (`canViewSmmDeliverySettings`) | | | | |
| SMM Delivery Control: the ✨ button + `/smm/control` (`smmControlAccess.canSeeControlButton`, 2026-10-15) — Off: the two admins; Preview: + team leaders + the Social Media Team Lead; Live: all six | ✅ | ✅ | Preview / Live | smmLeader Preview / Live; member Live | Live | Live | |
| SMM Delivery Control: switch a month on, re-plan, move out of a month, move a late piece, reassign, decide the Starting line (`isDeliveryManager`; 3rd reassign tech / main admin only) | ✅ | ✅ | ✅ (not the 3rd reassign) | | | | |
| SMM Delivery Control: answer for a piece (Do it now / Need more time / Blocked / Why late / move within the month / approval / posted links) — Live, on the month (`mayAnswerForPiece`) | ✅ | ✅ | ✅ | if on the month (the lead too) | ✅ (client's side) | own months | |
| SMM Delivery Control: on-time % on the Team tab (owner's decision 13) | ✅ | ✅ | | | | | |
| SMM full-screen alerts + check-out reasons (Live, pilot group if any — `coveredByDelivery`; replaces the 11 AM / 5 PM check and the due card for them) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | |
| Delete an SMM month | ✅ | ✅ | ✅ (2026-10-03) | (smmLeader until 2026-10-12) | | | |
| Appoint / remove the Social Media Team Lead | ✅ | ✅ | | | | | |
| Work an SMM month — posts, approvals, ads, money, client messages (`canEditCampaign`; also in the services and the `smm_campaigns` rule since 2026-10-12) | ✅ | ✅ | ✅ | if on the month (watcher / seat) — the Team Lead too, view-only elsewhere | ✅ | if seller/watcher | |
| Manage client profiles | ✅ | | | | ✅ | | |
| Import/backfill clients | ✅ | ✅ | | | | | |
| Issue HR documents / delete from register | ✅ | ✅ | send agreements, no delete | | ✅ | | |
| Attendance overrides, holidays, leave approval | | ✅ | ✅ | | ✅ (sales side) | | |
| Manage tech payroll | ✅ (no route) | ✅ | | | | | |
| Sales payroll / settlements | | | | | ✅ | request | |
| Income & Expenses — add / edit / delete expenses and other income, accounts, transfers, the balance check (UI and, since 2026-12-21, the Firestore rules); the DTS Money phone app is for the same four (`moneyApp.MONEY_ROLES`) | ✅ (`/main-admin/money`) | ✅ (`/tech-admin/money`) | | | ✅ (`/sales-admin/money`) | | ✅ (`/accounts/money`) |
| Cinematic Ads | | ✅ | | | | | |
| Manage AI Accounts (any Flow/paid account: add, assign, disable, delete; settings) | ✅ (no route) | ✅ | ✅ | | | | |
| Add own Flow accounts, "using now", record / correct own credits | | ✅ | ✅ | ✅ | | | |
| Add / replace the Gemini API key on a Flow account they are shown (2026-10-10) | | ✅ (any) | own | own | | | |
| AI Accounts → API keys tab: see every key, copy, .env, check, mark in use, remove (2026-10-10, owner: tech admin only) | rule only (no route) | ✅ | | | | | |
| Chat monitor | | ✅ | | | ✅ | | |
| Invoice Builder: make, generate, edit, PDF (2026-10-08; also enforced in the rules) | ✅ | ✅ | only while the switch is on | | ✅ | ✅ | ✅ |
| See every invoice (others see their own) · Invoices → Settings (logo, business, bank, QR, tax, terms) | ✅ | ✅ | | | ✅ | | ✅ |
| Team-leader Invoice Builder switch | ✅ | ✅ | | | | | |
| Delete an invoice (draft or generated; the number stays used — 2026-10-08) | ✅ | ✅ | own, while the switch is on | | ✅ | ✅ own | ✅ |
| Development OS as a learner — baseline, daily quests, practice, practicals, league, boards, coach, appeals (2026-10-18; checked on the SERVER, `api/devos`; enrolled by `policy.enrollRoles`) | opts in (off by default) | ✅ | ✅ | ✅ (not an external creator) | ✅ | ✅ | ✅ |
| Development OS Control Center — every learner, the policy (versioned), void / regrade / quarantine, run the tick, AI generation, export, integrity (server-checked, `isPlatformAdmin`) | ✅ | ✅ | | | Sales track only, read-only (`adminScopeTracks`) | | |

## 9. APPLICATION MODULES (the entries for this module)

**9.2 Team / user management** ✅. Create accounts without signing the admin out
(`services/secondaryAuth.ts` uses a second Firebase app), edit, activate, delete, share
credentials, store readable passwords (`services/memberCredentials.ts`), flags. Pages
`main-admin/TeamManagement.tsx`, `tech-admin/MyTeam.tsx`, `sales-admin/MyTeam.tsx`,
`shared/MemberProfileDetail.tsx`; components `EditMemberModal`, `MemberPasswordModal`,
`onboarding/*`. Collections `users`, `member_credentials`. See §15.

## 10. PAGES & ROUTES

All routes are defined in `src/App.tsx`. The guard is `AppLayout allowedRoles`: no user →
`/login`; wrong role → their own home (`defaultRouteForUser`, 2026-10-19); external creator on a non-allowed path → `/tech/create`. Every page
is lazy. Chunk loading shows `PageFallback` inside the shell (app pages) or `RouteFallback`
(standalone pages). Auth loading shows "Loading workspace...".

### Public / standalone
| Route | Page | Purpose |
|---|---|---|
| `/` | `RootRedirect` (App.tsx) | → `defaultRouteForUser(user)` **keeping the query string** (e.g. `?call=<id>` from a notification), else `/login` |
| `/login` | `auth/Login.tsx` | Email/password sign-in; cache-repair option when the profile fails to load |
| `/c/:chatId` | `client/ClientChat.tsx` | Client's order chat (no login, notification permission step, calls, review) |
| `/c`, `/c/` | `ClientChatResume` | Start URL of the installed chat PWA → last opened chat |
| `/verify/:uid` | `public/VerifyEmployee.tsx` | ID-card QR target, reads `public_badges` |
| `/id/:employeeId` (`/ID/…` too; the parameter is `<EMPLOYEE_ID>-<CODE>`) | `public/IdCardPage.tsx` | the new ID card in 3D, the QR on its back; no login, noindex; the ID without its code = "No ID card found" |
| `/join/:inviteId` | `onboarding/JoinOnboarding.tsx` | Hiring link: code gate → offer → joining letter → credentials |
| `*` | `NotFound.tsx` | 404 |

### Shared by six roles (all except `accounts_admin`)
| `/smm` | `shared/SocialMedia.tsx` | One card per client month the viewer can see (`useSmmCampaigns`): status in words, a ring of every post, worst first, status counts that filter; Insights (charts) one switch away; **Calendar** (2026-10-05) — pick a client, see every month we ran for them day by day (`?view=calendar&client=<phone digits>` deep-links it; `?view=` also takes `cards` / `insights`); Add SMM sale for the tech side |
|---|---|---|
| `/smm/control` (2026-10-15) | `shared/SmmDeliveryControl.tsx` | SMM Delivery Control — the client months as WEEKLY tasks: Today (one card per client-week), Weeks, Client plan, Team, Starting line, Alerts log, Settings (tabs per role, `utils/smmDeliveryView.tabsFor`; `?tab=`); who may open it: `smmControlAccess.canOpenControl` (the button's audience); a static segment, so it wins over `/smm/:campaignId`. The server checker's notifications link here (every SMM role can open it) |
| `/smm/control/:monthId` (2026-10-15) | `shared/SmmDeliveryControl.tsx` | The same page on one month's Client plan (links from the piece moves, reassigns, reminders, client-chat approvals) |
| `/smm/:campaignId` | `shared/SmmCampaignPage.tsx` | One month: content table (List, or Calendar = the client's whole run as a normal calendar, ‹ month › + Today, opened on this month), item dialog, ads, money, reports (with the same calendar), messages; `?tab=report` (or `ads` / `money`) opens on that tab |

### Invoice Builder — main, tech, sales and accounts admin, sales member; team leader while the switch is on (2026-10-08)
| Route | Page | Purpose |
|---|---|---|
| `/invoices` | `shared/Invoices.tsx` | The register: search, status filters with counts, amount waiting to be paid, Open / Duplicate / Delete draft |
| `/invoices/settings` | `shared/InvoiceSettings.tsx` | What every new invoice starts with — logo, business, bank, QR, tax, terms, notes (+ live sample preview); the four admins, others see a lock |
| `/invoices/:invoiceId` | `shared/InvoiceBuilder.tsx` | The workspace (editor + live A4 preview); `/invoices/new` swaps itself for a fresh id |
Both sit under `AppLayout allowedRoles={INVOICE_ROUTE_ROLES}` → `InvoiceAccessGate` (the team-leader switch). A
tech member is sent to `/login` by the guard. Nav: one "Invoices" item per allowed role (`INVOICES_NAV`); see `invoices.md`.

### Development OS — all seven roles (2026-10-18)
| Route | Page | Purpose |
|---|---|---|
| `/dev-os` | `shared/DevOs.tsx` → `components/devos/HomeView` | The learner's day: today's quest, the weekly challenge, other tasks, practice by skill; first-run "Get started" |
| `/dev-os/start` · `/dev-os/play/:taskId` | `StartView` · `PlayView` | Onboarding (consent, work questions, track) → baseline · one item at a time, hints, no result until the end (2026-10-19), then every answer revealed with coach and appeal; practicals |
| `/dev-os/skills` · `/path` · `/rank` · `/arena` · `/history` · `/history/:attemptId` | `SkillsView` · `PathView` · `CareerView` · `ArenaView` · `HistoryView` · `AttemptView` | Ten skill cards · the plan · rank gates + badges + the rank assessment · boards, league, team mission, privacy · every answer · one answer's full record |
| `/dev-os/profile` | `ProfileView` | (2026-10-19) the person's track (category) and onboarding answers (work, tools, coding), editable (`profile.update`); focus skills; track history |
| `/dev-os/admin/*` | `components/devos/admin/AdminView` (+ `PersonView`, `PolicyView`) | Control Center: Overview, People (→ a person), Questions, Automation, Reports, Audit, Exceptions, Policy — the main and tech admin; the sales admin's view is the Sales track, read-only; others never see the tab |
One `AppLayout allowedRoles` group with the seven roles (`App.tsx`), lazy nested routes; unknown sub-paths go to
`/dev-os`. External creators stay confined to `EXTERNAL_CREATOR_ROUTES` and are refused by the server too. Every Dev OS
notification links to `/dev-os…`, which every role can open. Nav: `DEV_OS_NAV` per role (`devos.md`).

**Late Work (2026-12-24):** `/late-work` (`tech_admin`, `tech_member`, `tech_team_leader`; always on for a leader; `late-work.md`).

**Daily Operations / AI Influencers & Products (2026-12-05):** `/daily-ops` and `/ai-influencers` in one `AppLayout`
group for `tech_admin`, `tech_member`, `tech_team_leader`; nav `DAILY_OPS_NAV` / `AI_INFLUENCERS_NAV`
(`requiresDailyOps`, shown only when `useDailyOpsAccess` is true — full-time, not remote); each page re-checks and
redirects to `/` (`orders-work.md` §9.24, `ai-accounts.md` §9.25).

### main_admin — `/main-admin/*`
`dashboard` (Dashboard) · `team` (TeamManagement: all users, create admins) · `team/:memberId` (shared/MemberStatsPage, 2026-12-29) · `revenue`
(RevenueOverview) · `tech` (TechDepartment) · `sales` (SalesDepartment) · `sessions`
(SessionHistory) · `accounts` (Accounts: finance overview; its button opens Income & Expenses) · `money` (shared/IncomeExpenses,
2026-12-19; `?do=check|bills`, `?add=expense|income|transfer`, `?entry=<line key>` open that part) · `profit` (shared/Profit) ·
`settings` (Settings) · `salary` (shared/MySalary) · `clients` (shared/Clients).

### tech_admin — `/tech-admin/*`
`dashboard` · `team` (MyTeam) · `team/:memberId/profile` (shared/MemberProfileDetail: account,
employment, KYC, documents, probation, assets, exit) · `team/:memberId` (MemberHistory) ·
`team/:memberId/analytics` (MemberAnalytics) · `attendance` (shared/TeamAttendance) · `hr` and
legacy `agreements` (shared/HrCenter) · `drive` (DriveManagement: member Drive folder URLs) ·
`training` (TrainingModules) · `sessions` · `activity` (ActivityHistory) · `settings` · `salary`
(shared/MySalary) · `work-assign` (WorkAssign) · `work-assign/:memberId` (MemberAssignments;
`?verify=<id>` deep link) · `work-reports` (shared/WorkReports) · `payroll` (shared/Payroll) ·
`profit` · `money` (shared/IncomeExpenses, 2026-12-21) · `orders` (Orders) · `clients` · `feedback-upsell` (shared/FeedbackUpsell, read-only
ratings) · `tools` (shared/Tools: AI platform, script duration checker, generation history) ·
`ai-accounts` (shared/AiAccounts) · `cinematic-ads` (CinematicAds) · `chat` (shared/Chat) · `meeting` (shared/Meeting) ·
`chat-monitor` (shared/AdminChatMonitor).

### sales_admin — `/sales-admin/*`
`leaderboard` (**landing**, shared/Leaderboard) · `dashboard` (also runs schedule-pool release) ·
`team` (MyTeam) · `team/:memberId/profile` · `team/:memberId` (MemberSalesHistory) · `leads`
(LeadsManagement) · `leads/:memberId` (MemberLeadsDetail) · `schedule-numbers` · `approvals`
(SalesApprovals: pending/verified/rejected, date filters, disputes, frozen numbers) ·
`client-lookup` · `whatsapp` (WhatsAppSettings, 2026-12-26) · `settlements` (`?member=<uid>` deep link) · `payroll` (sales-admin/Payroll) ·
`attendance` · `profit` · `money` (shared/IncomeExpenses, 2026-12-21) · `analytics` · `training` · `scripts` (sales-member/SalesScripts) ·
`sessions` · `settings` · `hr` and `agreements` · `history` (ActivityHistory) · `clients` ·
`feedback-upsell` · `chat` · `meeting` · `chat-monitor` · `salary`.

### accounts_admin — `/accounts/*`
`dashboard` · `revenue` (RevenueSummary) · `money` (shared/IncomeExpenses, 2026-12-19; `expenses` redirects here) · `salary` (SalaryManagement).

### tech_member — `/tech/*`
`create` (CreateAd: standalone AIPlatformApp; the external-creator home, not in the normal
nav) · `dashboard` (check-in hero + MyDayCalendar; still fetches assignments for check-in counts,
not dead code) · `my-work` (MyWork; `?open=` / `?chat=<jobId>` with `back=/smm/<id>`; lists no social-media month) · `recent-ads` · `analytics` · `training` · `profile`
(MyProfile: account, HR/KYC, documents, agreements, leave, bank) · `chat` · `meeting` · `salary`
(MySalaryDashboard) · `salary/receipts` (shared/MySalary) · `ai-accounts` (MyAiAccounts).

### sales_member — `/sales/*`
`dashboard` · `leads` (MyLeads; `?lead=` / upsell deep links) · `client-chats` · `clients`
(MyClients) · `reviews` (MyReviews) · `performance` · `training` · `scripts` · `profile` ·
`leaderboard` · `settlements` · `history` · `chat` · `meeting` · `salary` (sales-member/MySalary) ·
`salary/receipts`.

### tech_team_leader — `/team-leader/*`
`work-assign` (**landing**) · `work-assign/:memberId` · `team/:memberId` (shared/MemberStatsPage, 2026-12-29) · `work-reports` · `orders`
(tech-admin/Orders) · `feedback-upsell` · `activity` (tech-admin/ActivityHistory) · `attendance` ·
`hr` and `agreements` · `profile` (tech-member/MyProfile) · `tools` · `ai-accounts` (shared/AiAccounts).

Unrouted leftovers: `pages/Index.tsx` (template "Blank App") and `pages/PlaceholderPage.tsx`
(lazy-declared in App.tsx, used by no route). `pages/sales-member/SalesScripts.tsx.bak` is a
stray committed backup.

Notification deep links must use `/` + query or a route the **recipient's** role can open. The
`/smm` routes are deliberately un-prefixed for this reason (see the App.tsx comments).

## 15. TEAM MANAGEMENT

There is no "team" entity: **team = users sharing `createdBy`** (§7).
- **Create member:** tech admin My Team → *Add Member* menu → **Onboard new employee** (hiring
  link, `OnboardInviteModal`, `PendingInvites` shown above the grid and excluded from counts) or
  **Quick add, no paperwork** (form → `createUserWithoutSignOut` → `users/{uid}` with
  `createdBy` = admin → `saveMemberPassword`). The tech admin chooses `tech_member` or
  `tech_team_leader`. Sales admin: the same, always `sales_member`, plus `dailyTarget`. Main admin:
  creates admins only.
- **Filters (owner, 2026-12-16, tech admin My Team):** Status Active (default) / Inactive / All, Type All / Full-time /
  Part-time, Works from Anywhere / Office / Hybrid / Remote (HR `workArrangement`, absent = Office); they combine, each
  chip counts what it leaves, kept in the URL (`?status=&type=&place=`), Clear filters. Rules in `utils/teamFilters`.
- **Edit:** `EditMemberModal` (name, phone, salary/package, earnings option, Drive URL,
  `businessWhatsapp`, …), photo (`ProfilePhotoUpload`, Cloudinary, mirrored to the HR profile),
  employment type toggle (TeamAttendance), `externalCreator` / `smmLeader` toggles (tech admin).
- **Deactivate:** `isActive` toggle. Instantly signs the user out. **Owner, 2026-10-10: an inactive person is shown
  ONLY in the tech / sales admin's My Team and the main admin's Team Management** (where people are switched on and
  off) — every other list, card, picker, staff count, leaderboard, Payroll, Sales Payroll and Salary Management uses
  `roleHelpers.isActiveUser` (`isActive !== false`). Only the PERSON is hidden: their past sales still count in team and
  company totals (the sales admin's Dashboard / Analytics count leads of the whole team and list active people), a
  sale of theirs awaiting approval stays in Sales Approvals, and Leads Management's number lookup still names them as
  the holder (its Reassign picker offers active people only).
- **Delete:** deletes `users/{uid}` and `member_credentials/{uid}` only. The **Firebase Auth
  account remains** (no admin SDK on the client), so the email stays taken. Their leads,
  assignments and HR data are not cleaned up.
- **Team leader scope:** sees the tech team of `user.createdBy`; receives
  `notifyTechTeamLeaders` fan-outs (new assignment, completion, new order).
- **Member profile page:** `/tech-admin|sales-admin/team/:memberId/profile` covers account,
  employment terms (`EmploymentTermsCard`, role ladder in `utils/roleLadder.ts`), KYC, documents,
  probation reviews, assets, separation, ID card.
- **Joined date and statistics (owner, 2026-12-29):** `components/team/JoinedLine` on every member card, row and profile (HR `joiningDate`, else "Login made" = `users.createdAt`; `utils/memberTenure`). `components/team/MemberStatistics` = days worked / leaves applied / absent since joining, work (tech) or sales, attendance, leaves applied (`leaveStats`, `leave_requests`), late counts and a
  month-by-month list for any period (`utils/memberStats`, `hooks/useMemberRecords`): the first tab of `MemberProfileDetail`, and `shared/MemberStatsPage` for the main admin and a team leader (only tech members with the same `createdBy`; `showMoney` off = no ₹; a switched-off Attendance or Work Assign is neither read nor shown). Attendance counts from the first record; a failed read shows no figures.
- **Team dashboards:** tech admin Dashboard / MyTeam (revenue by member, period filter, today's
  check-ins, HR stage chips), sales admin Dashboard / Leaderboard / Analytics, main admin
  department pages.

## 24. BUSINESS RULES (IMPLEMENTED; verified in code)

- **Accounts:** only main admin creates admins; tech admin creates tech members and leaders; sales
  admin creates sales members; hiring-link accounts get `createdBy` = the inviting admin.
