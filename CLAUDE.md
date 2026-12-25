# DTS-OS — PROJECT CONTEXT (CORE) & DEVELOPMENT RULES

> **This core is loaded into every session.** Module detail lives in `.claude/rules/*.md`, which Claude
> Code loads automatically when you read or edit a matching file. The history lives in
> `docs/DEVELOPMENT-HISTORY.md`.  Together the three are the project context: in the rules below,
> "CLAUDE.md" or "this file" means all three. The section numbers §1–§34 never change, and the Context 
> map below says where each section lives. For cross-module orientation, read the repository-wide 
> system-navigation section in `.claude/rules/architecture.md`, then read the relevant module guide(s)
> and verify details against current code. The **source code wins** over the context; when they disagree,
> fix the context in the same task. 
> 
> **Quick start:** at start-up the hook `.claude/hooks/session-start.cjs` prints the repo state and
> **`HANDOFF.md`** (an unfinished task; continue it first). **Every development request follows §30
> Change Protocol and §29 Rules:** fix the root cause, break nothing else, done = 100% with no errors
> and verified in a real browser. The owner may start a task with **`/dev <task>`**. Then read §33
> (what the app is) and §34 (session & usage protocol).
>
> **Last full audit:** 2026-09-22 against `main` @ `a1623ac`. Split into core + module files on 2026-10-04.
> Legend: ✅ implemented · 🟡 partial · ❌ not implemented · **[NOT CONFIRMED]** = could not be
> verified from code (e.g. live console/deployment state).
> Secrets are never written here. Where code contains one, this file only says *where*.

---

## CONTEXT MAP (where each section lives)

| File | Sections (original numbers) | Loads automatically when you read or edit |
|---|---|---|
| `CLAUDE.md` (this core) | §1 identity, §28 conventions, §29 rules, §30 change protocol, §32 state, §33 AI context, §34 session protocol | every session, always |
| `.claude/rules/architecture.md` | §2–§6 (purpose, overview, stack, architecture, structure), §9 intro, §9.17, §9.20, §11 frontend, §19 search/filters/analytics, §22 components, §23 data flows, §25 status, repository-wide system navigation | app shell and layout, `App.tsx`, build/config files, UI kit, dashboards, PWA / Android |
| `.claude/rules/backend-security.md` | §9.1 auth, §9.19, §12 backend & API, §14 auth & security, §18 notifications, §20 integrations, §21 env vars, §26 confirmed issues, security risks | `api/**`, Firebase / notifications / FCM / upload services, login, `docs/firestore-rules*.md` |
| `.claude/rules/data-model.md` | §13 database (every collection, field, relationship, status) | `src/types/**`, `src/services/**`, `src/hooks/**`, `docs/firestore-rules*.md` |
| `.claude/rules/roles-routes.md` | §7 roles, §8 permissions, §9.2 team management module, §10 pages & routes, §15 team management | `App.tsx`, `roleHelpers`, layout, team / member pages, onboarding |
| `.claude/rules/sales.md` | §9.3 leads, §9.4 sales, §9.11 clients / feedback / upsell, §9.18 training & scripts | sales pages, `components/sales`, leads / clients / upsell services |
| `.claude/rules/orders-work.md` | §9.5 orders, §9.6 work assignment + Drive step, §16 task management | orders / work services, `components/work`, Orders, Work Assign, My Work, Recent Ads |
| `.claude/rules/smm.md` | §9.9 Social Media Management | any file named `*smm*` / `*Smm*`, `components/smm`, the Social Media pages |
| `.claude/rules/late-work.md` | §9.27 Late Work (counts, 3 warnings → penalty absent, waiting for client, service jobs; `api/late-work`) | the late-work / client-hold / service-job files, `api/late-work.ts` |
| `.claude/rules/ai-ads.md` | §9.7 AI Ads Platform, §9.8 Cinematic Ads, §17 advertisement generation | `components/ai-platform`, `components/cinematic-ads`, Gemini / prompt services, ad utils |
| `.claude/rules/ai-accounts.md` | §9.21 AI Accounts (Flow credits, paid logins) | `components/ai-accounts`, AI Accounts pages, `aiAccounts` / `flowCredits` |
| `.claude/rules/invoices.md` | §9.22 Invoice Builder (GST invoices, `DTS/26-27/0001` numbers, live A4 preview, PDF) | `components/invoice`, Invoices pages, `invoice*` utils / services, `utils/gst`, `useLeaveGuard` |
| `.claude/rules/devos.md` | §9.23 DREAM TEAM AI Development OS (ten skills, daily quests, evidence-gated ranks, Control Center; `api/devos` + its cron) | `src/devos/**`, `api/devos.ts`, `components/devos`, `pages/shared/DevOs.tsx`, `useDevOs`, `devosApi` / `devosLocal`, `devos*` tests |
| `.claude/rules/chat.md` | §9.10 client order chat + calls, §9.12 team chat / calls / meetings | chat, order-chat and call files, `api/order-chat.ts` |
| `.claude/rules/people.md` | §9.13 attendance & leave, §9.14 payroll & commission, §9.15 HR & documents, §9.16 finance (accounts admin, the revenue rule) | HR, agreements, payroll, attendance, onboarding, accounts-admin, salary pages |
| `.claude/rules/money.md` | §9.26 Money: Income & Expenses, Nidhi (its AI), the DTS Money phone app, Profit & Loss | `components/money`, `components/profit`, `src/money`, `services/nidhi`, `IncomeExpenses` / `Profit`, `money*` / `nidhi*` / `picture*` utils / services / tests, `api/money.ts`, `api/money-ai.ts`, `money.html` |
| `docs/DEVELOPMENT-HISTORY.md` | §31 development history (newest first) | never; read it on demand |

- Each module file also carries its own share of **§24 business rules**, **§25 status** and **§27 risks**.
  The full `paths:` globs are at the top of each file.
- A module file loads only through the Read, Edit and Write tools. If you are about to change a module
  and its file is not in your context yet (for example because you have only searched with Grep or
  Bash), **Read it first**. One task often loads several module files (an SMM job card: `smm.md` +
  `orders-work.md` + `data-model.md`).

---

## 1. PROJECT IDENTITY

| Item | Value |
|---|---|
| Repo / folder | `DTS-OS` (package.json `name` is still the template's `vite_react_shadcn_ts`) |
| Product name in UI | **DTS Manager — Dream Team Services** ("Command Center"); Android app name **Dream Team** (`com.dreamteam.app`) |
| Company | Dream Team Services (DTS), Kakinada, Andhra Pradesh, India (see `utils/employmentDefaults.ts`, `utils/company.ts`) |
| Production web | `https://dreamteamos.vercel.app` (from CORS allow-lists and `API_BASE` in `services/notifications.ts`) |
| Backend project | Firebase project `dts-manager` (Auth + Firestore + FCM) |
| Git remote | GitHub `dreamteamservicespvt/dreamteamos` (from a merge commit); default branch `main` |
| History | 276 commits, 2026-03-01 → 2026-09-20. Many commit messages are one or two letters ("af", "S"); `docs/AI-MEMORY.md` and §31 hold the meaningful history. |
| Ad language default | Telugu (ads also support English, Hindi, Kannada, Tamil, Malayalam, custom) |
| Currency / locale | INR (₹), India; dates stored as `yyyy-MM-dd` strings plus Firestore Timestamps |

---

## 28. DEVELOPMENT CONVENTIONS

- **Commands:** `npm run dev` (port 8080) · `npm run build` (Vite; the build-truth check) ·
  `npx vitest run` (full suite ≈2 min) · `npx tsc -p tsconfig.check.json --noEmit` (typecheck;
  expect 0 errors since `5ca75b0`) · `npm run lint`. `vite dev` does not run `/api`; use
  `vercel dev` or the DEV fallbacks.
- **Imports:** `@/` alias → `src/`. Types from `@/types` / `@/types/<domain>`.
- **Layering:** pure rules in `src/utils/` (no React, no Firestore, unit-tested) →
  Firestore-aware operations in `src/services/` → hooks → components/pages. Put new business rules
  in utils with tests.
- **Comment style:** long "why" comments (`── Why … ──` banners, JSDoc on fields explaining the
  business reason and past bugs). Match that density when editing nearby code; keep the reasons
  when refactoring.
- **Backward compatibility:** new fields are optional; absent means legacy behaviour (e.g.
  `payments` absent = paid in full; `origin` absent = sale). Deprecated fields stay typed with
  `@deprecated`. Avoid data migrations; read old shapes through helpers.
- **Idempotency:** deterministic doc ids (orders, campaigns, chats), `dedupeKey` on
  event notifications, in-flight refs for submit buttons, transactions for contended arrays
  (SMM, number locks).
- **Read quota:** scope every new query (`where` on team or owner), prefer one session-level
  listener, key effects on primitives (`user?.uid`) not the `user` object (a new object arrives
  on every snapshot), avoid cross-member scans, and prefer on-demand reads for history.
- **Routing:** add routes in `App.tsx` under the right `AppLayout allowedRoles` and nav items in
  `roleHelpers.NAV`. Notification links must be routes the recipient's role can open (or `/` +
  query).
- **Language (owner, 2026-12-24):** every screen of the app is in simple English: labels, buttons, help, errors, ready-made messages to clients. Telugu in English letters
  is how the owner and Claude talk, never the app's language (kept: sales scripts, ad scripts, and what Nidhi herself answers in a talk).
- **UI:** shadcn + Tailwind; `useToast` for feedback; `useConfirm` for confirms; check phone widths
  (390/412px), 24px minimum tap targets, `min-w-0` on truncating grid/flex children.
- **Documents:** never reintroduce fixed running headers for print; keep the paginator
  comparison strict (`scrollHeight > clientHeight`); verify exported PDFs from the **dark** theme
  (ink-colour bug).
- **Gemini calls** in the ad pipeline state their effort (`callWithFallback(fn, { effort })`, §17.3); a new
  call that only reads, formats or splits is `fast`. Run independent steps together, not in turn.
- **Scripted edits** to source must assert the target text exists before replacing (a silent
  no-op happened once).
- **Two traps of 2026-12-23:** never two files whose names differ only in casing (`Tour.tsx` / `tour.ts`: Windows opens one for the other); a
  function given as `ref` to the child of a Radix `asChild` must stay the same one (`useCallback`), or the page draws without end.
- **Unicode escapes in regexes:** write `\u{2000}` (braced, with the `u` flag) rather than a literal
  special space or a 4-digit escape typed through an AI tool — a U+2000 in `withoutQuotedSpeech` was
  silently turned into a plain space once, which disabled the check. ESLint's
  `no-misleading-character-class` false-positives on Indic ranges.
- **India day:** never derive a day with `toISOString().slice(0, 10)` (the UTC day — yesterday 00:00–05:30 IST). In the
  browser use the local-day helpers (`format(d, "yyyy-MM-dd")`, `useToday`, `workDates.localDayOfInstant`); on the server
  (Vercel runs in UTC) format in `Asia/Kolkata` (2026-10-15).
- **Testing:** Vitest + Testing Library in `src/test/`; mock Firestore modules or seed zustand
  stores. A test that needs Firestore to behave (writes land, listeners re-fire, batches and
  transactions are all-or-nothing, `increment` / `arrayUnion` / `FieldPath` applied) mocks
  `firebase/firestore` with `src/test/memoryFirestore.ts`; a browser harness can alias it too. Real-browser checks use a throwaway harness (a temporary root `.html` + `src/__verify__/`
  mounting real components with `firebase/*` aliased to an in-memory fake, driven over CDP or
  Playwright) because real pages need a Firebase login. **It must refuse every address outside this computer** (`context.route`): on
  2026-12-22 a test really uploaded three made-up pictures to the company's Cloudinary. Delete the harness afterwards.
- **Never edit** `aiadsdts/`, `dist/`, or generated `services/characterCatalogue.ts` by hand for
  large changes (edit the JSON source).
- **`api/` is outside the build and the typecheck** — a syntax error there ships unnoticed (it
  happened in `eb2c3ff`). Parse it after touching it:
  `npx esbuild api/<file>.ts --platform=node --log-level=error > /dev/null`. Vercel runs `api/` as **Node ESM**
  (`"type": "module"`): an import from `api/` into `src/` must reach only alias-free files, and every runtime relative
  import on that chain ends in `.js` (`../src/utils/x.js`) — extensionless fails only on Vercel (2026-10-15). `import type` too:
  Vercel type-checks `api/` as nodenext and prints TS2835 for an extensionless one (2026-10-23).
- **Shell-scripted edits** (Windows + Git Bash): `node -e '…'` and heredocs mangle backslashes,
  backticks and apostrophes (a `\b` once landed in source as a backspace character). Write the script
  to a `.cjs` file with the editor tool, use `String.raw` for text with backslashes, assert every
  anchor, and scan for control characters afterwards.
- **Before pulling, check for parallel work:** the owner runs local and cloud sessions on the same
  request. `git fetch` and read `git log HEAD..origin/main` first; git can auto-merge two
  implementations of one feature into a file without a conflict (see §31, 2026-10-02).

---

## 29. DEVELOPMENT RULES (permanent, for every future Claude session)

1. Read this CLAUDE.md before any significant change.
2. Inspect the relevant source code before editing; never rely on this file alone when code can
   verify it.
3. Understand the existing architecture before introducing new architecture.
4. Reuse existing services, utils and components (see §12 service list, §22).
5. Do not duplicate functionality (one sale form, one `createWorkAssignment`, one
   `callWithFallback`, one notification path).
6. Preserve existing behaviour unless the user explicitly asks to change it.
7. Never expose secrets: no keys, passwords, tokens or credentialed URLs in code comments, docs,
   commits or this file.
8. Never invent APIs.
9. Never invent database structures or relationships; new collections and fields must be
   documented here and in `docs/firestore-rules.md` when they need a rule.
10. Never assume a UI element works without reading its handler.
11. Never assume documentation (including this file, `docs/AI-MEMORY.md` and specs) is more
    accurate than the source.
12. Update CLAUDE.md after successful development (§30 step 8).
13. Remove outdated information from CLAUDE.md.
14. Keep CLAUDE.md synchronised with the actual project.
15. Clearly identify incomplete functionality (§25).
16. Avoid unnecessary large-scale refactoring.
17. Explain significant architectural changes (in the report and in §31).
18. Check for regressions after changes: build, vitest, typecheck, and the related flows.
19. Maintain existing coding conventions (§28).
20. Ask for clarification when requirements conflict with existing business logic and cannot
    safely be inferred.
21. The project context is exactly three things: this core, the module files in
    `.claude/rules/*.md` and `docs/DEVELOPMENT-HISTORY.md` (the Context map at the top lists them).
    Do not create any other project-context or documentation file (no ARCHITECTURE.md, API.md,
    etc.). Do not add new entries to `docs/AI-MEMORY.md`; history goes in
    `docs/DEVELOPMENT-HISTORY.md` (§31). **Keep this core short** (about 350 lines at most): new
    detail goes into the module file it belongs to. A new module gets its own rules file, with a
    `paths:` list and a row in the Context map. Never let one module file grow into a second copy of
    another. The one exception is **`HANDOFF.md`** at the repo root: a temporary note for an
    UNFINISHED task (§34), deleted when that task is done and the context has been updated. The rest
    of `.claude/` (the `/dev` command and the session-start hook) is tooling, not context: it points
    here and must not grow its own rules.
22. Treat TODOs, placeholders and specs as intent, not implementation.

---

## 30. CHANGE PROTOCOL (every development request)

This applies to every request that changes the project, whether it comes as `/dev <task>`
(`.claude/skills/dev/SKILL.md`, which only adds the task) or as plain text. It is the owner's
standing workflow, merged here on 2026-10-04 from the former `claude-agent-prompt.md`.

**Non-negotiable.** (a) **Permanent fixes only:** find and fix the root cause, with no patch work,
temporary hacks or workarounds. (b) **Break nothing else:** every other page, module, feature and UI
element keeps working exactly as before unless the task says otherwise. (c) **100% completion, zero
errors:** done means every listed item is fully resolved with no build, console or runtime errors.

0. **Confirm understanding.** Before touching code, restate each item in your own words (intention,
   goal, expected outcome). If anything is unclear or ambiguous, or conflicts with existing business
   logic, ask first (§29.20).
1. **Read context.** Read `HANDOFF.md` if it exists (the session-start hook prints it), then §33.
   Identify the affected modules and their module files from the Context map (module entries are in
   §9, routes in §10 and components in §22). A module file loads by itself once you Read or Edit a
   matching file; if it has not appeared, Read it before changing that module.
2. **Investigate.** Inspect the current implementation. Confirm that each reported issue really exists,
   and pin down the exact files, components and lines. Scan the whole codebase only when genuinely
   needed. Compare what you find with the context and correct it where it is outdated.
3. **Plan, then check the plan.** Write a concise plan, then check it: does it fix the root cause,
   could it cause side effects in other modules, does it handle the edge cases?
4. **Implement** in the project's existing style, patterns and structure (§28).
5. **Verify.** Unit tests for the rules. For UI, run it in a real browser (the throwaway harness, §28)
   and exercise every fix. If something fails or a new error appears, debug, fix and test again. State
   plainly what could not be driven (e.g. live Firebase or Gemini).
6. **Check for regressions:** `npm run build`, `npx vitest run`,
   `npx tsc -p tsconfig.check.json --noEmit` (0 errors).
7. **Loop** through steps 2–6 until every item is 100% resolved.
8. **Update the context** so it describes the new actual state:
   - **the module file** for each changed module: its sections plus its own §24 rules and §25 / §27
     status and risk bullets;
   - **`data-model.md`** for new collections or fields, and **`roles-routes.md`** for new routes or
     permissions;
   - **§32** in this core when the project state changes;
   - **a dated entry at the TOP of `docs/DEVELOPMENT-HISTORY.md`**: what changed and why, files
     touched, how it was tested.

   Nothing module-specific goes into this core (§29.21). Never write history to `docs/AI-MEMORY.md`.
9. **Report:** (1) each item, how it was fixed and the files changed; (2) what was tested in the
   browser and the results; (3) the exact steps the owner can follow to test and verify it
   themselves; (4) database/API and business-rule changes, known limitations, and which context
   files were updated; (5) suggested improvements, each with a short reason, **none implemented
   without the owner's approval**; (6) the §34 closing line (start a new chat, or continue here).

---

## 32. CURRENT PROJECT STATE (as of 2026-12-24)

Newest first and short; the whole story of each is under its date in `docs/DEVELOPMENT-HISTORY.md`. Everything listed is on `main`.

- 2026-12-25 (night, 6) — **DTS Money: eight faults repaired** (Telugu names, a card in a shop read as cash, loans of an archived account, the report's sums, offline entries) (`money.md` §9.26). Owner to try on the phone: + Expense → 120 → +; Activity → Report.

- 2026-12-25 (night, 5) — **DTS Money: less to look at** (form, Settings, header, the "Hey" bubble once) and **Undo for a typed entry** (`money.md` §9.26). Owner to try on the phone: + Expense → Save → Undo.

- 2026-12-25 (night, 4) — **DTS Money: a calmer Home** (Today, one "To do" list, the tools in one row), a **calendar** and an **eye** that covers the amounts (`money.md` §9.26). Owner's rule: only features that are really used. Owner to try on the phone: tap the eye; Today → the calendar → a day.

- 2026-12-25 (night, 3) — **DTS Money quicker with a full book**: a form opens and closes about twice as fast, the list grows by itself while scrolling (`money.md` §9.26). Owner to try on the phone: + Expense, close, scroll the list.

- 2026-12-25 (night, 2) — **Given and owed** (money lent or borrowed, by person, outside income and expense; Nidhi knows it) and **"Nidhi noticed"** (`money.md` §9.26). Owner to try on the phone: Home → Given and owed → I gave money; to Nidhi: "Ravi ki 2000 appu ichanu".

- 2026-12-25 (late night) — **DTS Money: adding in one look** (own number pad with sums, earlier entries offered) **and finding** (Money in / out open their list, search on top, a sheet for each name) (`money.md` §9.26). Owner to try on the phone: + Expense → 120+45; tap a name in an entry.

- 2026-12-25 (night) — **Nidhi answers with her face** (no talking mouth; 40 of 78 expressions filmed), **a photo fills in My details by itself**, **new soft sounds and touch** (`money.md` §9.26, rule 15, My details, Sounds). Owner to try on the phone: Nidhi → "tea ki 20, auto ki 150";
  Home → My details → Take a photo; add an expense with the sound on.

- 2026-12-25 (evening) — **Budget, Coming up, Collect, a one-page report, whole-book search, and notices that can be answered** in the money pages (`money.md` §9.26, Tools and limits). Owner to try on the phone: Home → Budget → Add a budget; Collect → a client → Copy; Activity → the page icon → Save PDF.

- 2026-12-25 — **Sounds, touch and small rewards in DTS Money** (`money.md` §9.26). Owner to try on the phone: add an expense with the sound on; Settings → Sounds and touch.

- 2026-12-25 — **A bank's message becomes an entry with one tap, and Nidhi on the phone's home screen** (Android app 2.0) (`money.md` §9.26). Owner to try on the phone: a bank message → Share → DTS Money → tap what it was for;
  Settings → Nidhi on your home screen.

- 2026-12-25 (afternoon) — **My details in DTS Money**: a photo of a passbook, cheque, card or PAN is read on the phone, kept sealed with its photo, and given out with one tap (`money.md` §9.26). Owner to try on the phone: Home → My details → Take a photo → Save → tap a line.

- 2026-12-25 — **DTS Money is light by default**, also on a dark phone; Settings → Look → Automatic goes with the phone (`money.md` §9.26).

- 2026-12-24 (evening) — **The accounts as tiles with 3D objects**, in place of the wallet of cards the owner did not like (`money.md` §9.26). Owner to try on the phone: Home → tap Cash → Show all accounts.

- 2026-12-24 (evening) — **DTS Money after the owner's try: the unlock and the cards** (`money.md` §9.26): thumb place under the numbers, the finger is asked for by itself, the face opens without a blink for a day after a
  stronger way; the cards move like real ones. Owner to try on the phone: open with the thumb once, close, open with the face; tap the cards.

- 2026-12-24 (afternoon) — **Late Work** (`late-work.md` §9.27): every late day is one count, 3 warnings, then a Penalty Absent; "Waiting for client" stops the clock and gives the Team Lead
  the message; Team Lead / Tech Admin can forgive; websites and logos have a job card of their own. Trial to 31 Dec, real from 1 Jan. Owner to try: Orders → "Waiting for client" on one order
  → copy the message → Client replied; then the Late Work page.

- 2026-12-24 (midday) — **The wallet of accounts, smooth on the phone**: nothing follows the phone's movement, a tap moves the cards at once (`money.md` §9.26). Owner to try on the phone: tap the cards, scroll.

- 2026-12-24 (midday) — **Blank pages with "App Update Available" that Reload never cured**: a missing part of the app was kept by the browser as a web page for a year; the server says 404 now and the app
  repairs itself (`architecture.md`, Self-updating PWA). Owner to try: open the linked Team Lead login again; every page should open.

- 2026-12-24 (afternoon) — **"Hey Nidhi" outside the app**: an Android app of its own, built by GitHub, tried on a made phone, offered in Nidhi's menu (`money.md` §9.26). Owner to try on the phone:
  Nidhi's room → ⋯ → "App close lo unnappudu kuda" → Download → install → the same row in the new app → On cheyyi; close it and say "Hey Nidhi".

- 2026-12-24 (noon) — **Nidhi speaks with her whole face**: 423 real pictures of her speaking, chosen by her voice, in place of lips drawn on a still face; five holes in the lock closed (`money.md` rule 15, Lock).
  Owner to try on the phone: open Nidhi, talk to her, watch her face (the first time it needs some seconds of internet: 12 MB).

- 2026-12-24 (late morning) — **The app's lock made easy**: PIN, finger and face on one screen, whichever is first opens it; the face in about 2 s instead of 11–22 (`money.md` Lock).
  Owner to try on the phone: open the app → "Set it up" → PIN, finger, face; a face learned before has to be learned once more.

- 2026-12-24 (morning) — **Accounts on the phone as 3D cards**, "Hey" that starts again by itself, and fifteen faults of the money app repaired (`money.md` §9.26).
  Still open from the owner's try: "Hey" outside the app.

- 2026-12-24 — **"Hey <name>" rewritten** (measured with 36 real voices; words after the name are kept) and three holes in **face unlock** closed (`money.md` §9.26, rule 17 and Lock).
  Owner to try on the phone: "Nerpinchu" on Nidhi's bar (teach it anew) → "Hey Nidhi, petrol ki 500 cash" in one breath; Settings → Lock → Face unlock.

- 2026-12-23 (23:05) — **Nidhi after the owner's first try**: her lips follow her voice (talk, welcome, recorded lines), a used-up key no longer ends in a voice note, charts in her
  answers, face unlock in DTS Money, a name of one's own and "Hey <name>", accounts on the phone as one panel (`money.md` §9.26). Owner to try on the phone: talk to her; Settings → Lock →
  Face unlock; her room → ⋯ → "Hey"; "pie chart chupinchu".

- 2026-12-23 (late night) — **Nidhi, the AI of the money book** (`money.md` §9.26): say it, show a bill or type it to her; she answers in Telugu, with feeling, and the
  recording stays with the entry; she saves nothing without a yes. DTS Money's **first-time welcome**, led by her, up to the first balances. The form chooses no
  category by itself any more. Owner to try on the phone: DTS Money → Start → … → type the balances → the mic: "petrol ki 500 cash" → "save chey" → open the entry and
  play the recording.

- 2026-12-23 (night) — **Check in or leave** in the morning popup, and a **Team Lead login linked to the personal account** (My Team → link icon): attendance, leave
  and the day's plan from either login, one tap between them (`people.md` §9.13). Rules published 2026-12-23. Owner to try: link one lead, open
  that login in the morning, Check In Now; look at the member's day in Attendance.

- 2026-12-23 (evening) — **Work Assign**: a chosen date shows only that day's ads; the arrow on a member card opens date → ad names ✓ / ✗;
  pending = not completed by the member ("to verify" apart); a once-a-day popup for old ads not marked complete (`orders-work.md`).
  **Leave**: impossible dates are refused and Leave history has Undo (`people.md` §9.13). The one member's attendance
  such an approval overwrote was put back on the live site the same evening.

- 2026-12-19 to 23 — **Money** (`money.md` §9.26): Income & Expenses as one book with accounts, transfers, usual bills and a monthly check against the bank;
  the look of an Apple app, light / dark of its own; **DTS Money** on the phone (`dtsmoney.vercel.app`); cash sales go to Cash; Profit & Loss in the same design.

- 2026-12-22, **on `main`** — **Social Media: one client = one run of months** (a second sale is linked as the renewal by itself,
  one card per client, split months joined or asked) and **Restart month** (an ended month still owing posts gets new dates on the
  same sale) (`smm.md` §9.9, `sales.md`; history 2026-12-22). Owner to try: Mee Developers → Restart month → Start from today.

- 2026-12-21 (late night) — **Social Media: Move a client to a tab by hand** (`pileOverride`, Move on
  every card / Move to tab on the month page, Back to automatic) and **a pause may start in the past** (the days a client was
  silent are not paid days; renewal day moves) (`smm.md` §9.9; history 2026-12-21 late night). Owner to try: Move → Paused →
  Pause with dates (first day last week); Move another client to Off, then back to Ongoing.

- 2026-12-19, **on `main`** — **Social Media: five piles** (Ongoing opens; Paused, Expired, Off, Old clients), **Client's word**
  (note / Off / Going on / Pass on every card and month), tidier sales card, and **SMM Delivery Control removed** (`smm.md` §9.9;
  history 2026-12-19). Owner to try: as a salesperson mark one client Off with a note, pause another, and see each in its tab.

- 2026-12-19, **on `main`** — **"Ask for personal details" switch**: the sales / tech admin's Quick add form (and Edit
  member) has an ON / OFF switch; OFF = that member never gets the profile-details popup and is never blocked after 3
  put-offs (`users.profilePromptEnabled`, `utils/profileCompletion.needsProfilePrompt`; `data-model.md`; history
  2026-12-19). Owner to try: add a member with it OFF, log in as them — no popup; switch it ON in Edit member — popup returns.

- 2026-12-16, **rules LIVE** — payment records private and team-leader switches locked in Firestore. Still open: salary
  fields on `users` / HR records are readable by any staff (stored passwords are now admins only) (`docs/firestore-rules.md` Status).

- 2026-12-16, **on `main`** — **Work from home From – To** (2 per pay period, each day counted) and **My Team filters**
  (Active by default; Status / Type / Works from) (`people.md` §9.13, `roles-routes.md` §15; history 2026-12-16).

- 2026-12-16, **on `main`** — **Team leader Attendance: Only attendance / Full, with salary** in My Team → Menu; a
  junior lead on Only attendance sees no salary (`roles-routes.md` §7; history 2026-12-16).

- **Earlier (all on `main`):** *December* 11: no bindi on a Professional ad model · 10: Tech Team Leader menu switches, Pay Salary, Work Done by
  Full / Part-time · 5: Daily Operations, AI Influencers & Products. *November* 30: Work from home · 9: salaries and 🎉 holidays on Team
  Attendance · 5: AdGen (B-roll and overlays by themselves, only the main address spoken, one ratio on every image, refine rebuilt), SMM pause a month.
  *October* 30: AdGen failures · 23: Pro proof, the AI-ads audit and speed, the owner's three AI-ads decisions · 22: AI ads six fixes, no phone /
  pincode spoken, Paste Flow accounts · 19: whole-app audit (revenue = approved sales), number requests, My Leads for big lists, Leaderboard
  incentives, Development OS fixes · 18: Development OS, Firestore rules published · 16: AdGen speed · 15: dates and periods, the voice-over word
  contract, the Real Owner Duo · 13: the bell, poster refine, contact numbers, half-day leave, Team Lead view-only · 10: attendance → pay salary on
  one source, comp-off, Gemini keys on the Flow accounts, the Gemini model list · 8: the ad's cast kept to the last prompt, Invoice Builder,
  one permanent `saleId`, Real Owner Face.
- `npm run build` ✅ (2026-12-23, 2 min 45 s on a busy laptop: `index` 219 KB, `money` 49 KB, IncomeExpenses 226 KB (85 KB zipped: it understands a plain line without internet), Nidhi's engine 83 KB, fetched afterwards; geminiService 957 KB, over Vite's 900 KB warning).
- `npx vitest run` ✅ 384 files (2026-12-25 late night, in three shards beside a build: 6176 passed, 23 skipped; two AI-ads tests and one AI-ads file failed on the busy laptop and pass alone). Under heavy parallel load a few UI tests can time out; they pass alone.
- `npx tsc -p tsconfig.check.json --noEmit` → 0 errors (2026-12-24).
- `npx eslint .` → 599 problems (measured 2026-09-22, pre-existing).
- Open follow-ups the owner must act on: **AI ads six fixes (2026-10-22)** — make one real Telugu festival ad with a
  logo / card attached and check in ChatGPT / Gemini and Flow: is the business name the one on the files, are the frames,
  label and poster in the festival's look (a client photo decorated but unchanged), does the presenter stay facing the
  camera without turning, walk only where the words say so, and join palms exactly on the wish? Is a clip in place too
  static?; repair Dhana lakshmi (Social Media → Months to check → Open → Edit setup back to
  6 Sep → 6 Oct, then fix its posts' dates); publish the `invoice_numbers` rule (`docs/firestore-rules.md`); check one
  Payroll month and one Settlement; confirm the behaviour changes — the Accounts Dashboard's revenue is now one pay period
  with no tech delivered value, Settlements pays only ended periods, and recording Flow credits, editing a Flow account,
  changing an issued invoice's date and moving a post between months need a connection; generate a few real ads (a Telugu duo, a Motu & Patlu, a deity festival ad) and
  listen to the voice-overs in Flow — does a duo clip's second line now fit its half at 17–20 words, and is the slower run
  (up to ~2–4 min while the script is improved) acceptable?; make one Real Owner Duo (Male + Female) ad from two real photos — attach owner
  photo 1 then 2 with each frame prompt in ChatGPT / Gemini, then one Flow clip: are both faces their own, on their own
  sides, and does only the speaker's mouth move?;
  on a phone dismiss one notification by swiping, mark one unread, and watch a toast appear at the bottom;
  in the live bell press Mark all read, then Clear all (and Undo), then reopen
  the app on another device. Does it stay read / empty?; refine one poster ("red and gold colours, headline …", "leave out the
  address") and make its image in Gemini — does the image follow the Changes line?; make one label and one poster image from new prompts with 1 and 2 numbers
  (one a WhatsApp) — is each number printed once, and none invented on a no-number poster?;
  make one poster in Gemini from a new poster prompt (does the one ad type read?);
  apply for, approve and pay one half-day leave; sign in as the Social Media Team Lead and check a month she is not on is
  View only; make one Motu & Patlu ad in Flow from the new prompts (standing clips: do
  heights and clothes hold?); check one real Payroll month against Team Attendance (any paid row now flagged "Now ₹X" was paid a different amount than attendance gives); make one Male & Female Duo ad in Flow from the new prompts; decide the
  two open Cinematic Ads questions (a format changed mid-project resets nothing; a clip's animation prompt has no
  line-by-line speaker — `ai-ads.md` §17.4); replace the 11 dead Gemini keys in Vercel (2026-10-10: `API_KEY_1`, 12,
  18 invalid; 13, 16, 23–28 leaked — §26.3) with working ones from AI Accounts → API keys → Download .env;
  run the ten checks in `docs/firestore-rules.md` with real logins (published 2026-10-18; G2–G11 still open); check the invoice defaults and make one real invoice + PDF;
  move secrets out of source; revoke the Gemini key that was hard-coded in the deleted `src/services/gemini.ts` (still in
  git history); generate a few clips in Flow (Frames to Video)
  from the dynamic-pass prompts — a single presenter, a human duo, Motu & Patlu (watch Patlu's height), a client
  photo — no Veo video has been made from them yet; check a duo ad's styled outfits stay identical in every clip;
  make a Real Owner Face frame (a man and a woman, Traditional attire) and check no bindi or tilak appears, then one
  Flow clip from the template.

---

## 33. AI DEVELOPMENT CONTEXT (read this first)

**What it is.** DTS-OS ("DTS Manager") is the internal operating system of Dream Team Services, an
Indian ad agency. Sales calls leads and sells ads, posters, SMM months and websites. Tech produces
the ads with Gemini-written prompts (visuals made in external tools). The app also runs HR,
attendance, payroll, commission and finance.

**Stack.** React 18 + TS (non-strict) + Vite 5 + Tailwind/shadcn + zustand; Firebase
Auth/Firestore/FCM called **directly from the browser**; 9 Vercel functions in `api/`
(`send-notification`, `order-chat`, `onboarding`, `devos`, `staff-account`, `money`, `money-ai`, `gone`, `late-work`); Gemini via `@google/genai` from the browser
with key/model rotation (Nidhi, the money book's AI, through `api/money-ai`); Cloudinary uploads; WebRTC; Capacitor Android; PWA with self-update. One build, two addresses: `dreamteamos.vercel.app`
and `dtsmoney.vercel.app` (`money.html`, the DTS Money phone app; `money.md`).

**Architecture.** Thick client with no CRUD backend. Rules live in `src/utils` (pure, tested) and
`src/services` (Firestore ops with side-effects: notifications, activity logs, mirrors). Realtime
`onSnapshot` everywhere. Free-tier read quota shapes everything: scope queries, keep listeners
session-long, key effects on `uid`. Crons: `api/devos` (seven a day), `api/money` (two) and `api/late-work` (three), all without `CRON_SECRET`; other
sweeps run when pages open. The **Development OS** is the exception to the thick client: all its writes are the
server's (`api/devos` + the isomorphic engine `src/devos/`; `devos.md`).

**Roles.** `main_admin`, `tech_admin`, `sales_admin`, `accounts_admin`, `tech_team_leader`,
`tech_member`, `sales_member`, plus flags `externalCreator` (ad tool only) and `smmLeader`. Team =
users with the same `createdBy`. Guard is `AppLayout allowedRoles` in `App.tsx`; navigation is in
`utils/roleHelpers.ts`.

**Permissions.** Enforced in the UI plus a few server checks. Firestore rules are coarse; published
2026-10-18 (anonymous access refused; any staff member still writes most collections, G2–G4). Key rules: >10% discount needs sales admin approval (the sale still reaches tech at once); only
tech admin purges orders; members never assign; one promise extension; feedback before upsell;
SMM posting needs client approval; a sale the tech team started can be edited (not its service) but never deleted.

**Entities.** `users`, `leads` (sales embedded in `saleItems[]`, each with a `saleId`), `numberLocks`, `orders` (id
`o_<saleId>` = `o_<leadId>_<ms>`), `work_assignments`, `order_chats`, `clients` (id = phone digits),
`smm_campaigns` (id = order id), `ai_generations`, `cinematic_projects`, `notifications`, HR
(`employee_profiles`, `hr_documents`, `agreements`, `company_settings`, `onboarding_invites`,
`member_credentials`, `public_badges`), pay (`payroll_*`, `salary_*`, `commission_settlements`,
`leave_requests`, `daily_checkins`, `attendance`, `holidays`, `salesCheckins`), AI accounts
(`flow_accounts`, `flow_usage`, `paid_accounts`, and their `*_secrets`, `gemini_api_keys`), invoices (`invoices` with embedded
lines, `invoice_counters`, `invoice_numbers`, `invoice_settings` — §9.22; one engine, `utils/invoiceMath`), money (`expenses`,
`other_income`, `money_accounts`, `money_transfers`, the sealed `money_details` / `money_detail_photos` — §9.26; one ledger, `utils/moneyAccounts`), the
Development OS (`devos_users/{uid}` + subcollections, `devos_questions` (sealed keys), `devos_config/policy`, boards,
leagues, missions, queue, health — §9.23, server-written only).

**Core pipeline.** `SaleForm` → `services/sales.recordSale` (the sale with its permanent `saleId` + order
`o_<saleId>` in one transaction; then team-only chat + SMM campaign; edits / deletes by `saleId` too) →
`SalesApprovals` verify → `createWorkAssignment` → member `MyWork` → `AIPlatformApp` →
the credit step (`useCreditGate`: the Flow credits the ad used) → `useCompleteWork` (completed) →
`verifyAssignments` (verified → client record). Statuses: order
`unassigned` / `assigned` / `completed` / `verified` / `cancelled` / `deleted`; work `assigned` /
`in_progress` / `completed` / `editing` / `verified`.

**Ad generation.** `AIPlatformApp` → `geminiService.generateAdAssets` (voice note → extract →
verified contact facts (`utils/businessFacts`) → core message → voice-over with repair, quality review
and the scored quality gate (best of three drafts), or a custom script word for word → numbers
as words / `mariyu` in Latin → scene plan → motion plan → frames / VIDEO BOTTOM LABEL / poster → Veo prompts
from the same plan) → `ai_generations`. The cast is the configuration's (2026-10-08): a cast's script gives every
speaker their own line in every clip or the run stops (`dialogueFormat.castIntegrityIssues`), the Veo prompts voice
that structured dialogue, and every step after the run uses the kit's `spec` (`utils/adSpec`), never the live form.
Motion (2026-10-05, dynamic pass): every clip is a real commercial
shot — an action that travels or turns plus ONE camera move that follows it (push-in, side track, lateral
dolly, arc; **never backward** — no walk-back, no pull-out), inside what its frame shows, in a short
five-part Veo prompt that never describes the frame; most clips walk; every pair (Motu & Patlu included)
walks only together, side by side, filmed sideways at one distance; deities never walk; a client photo
gets only a push-in or a still camera; frames are caught mid-movement; never a goodbye wave. Client photos are background
plates, invented people get a cast sheet — dressed by a wardrobe stylist that sees the logo, inside the ordered
attire, never two alike — and the last clip says the verified address (§17.2). A Real Owner Face ad keeps the client's
photographed face (a FACE LOCK in every frame) and its video is only the owner's template, by gender. "Input Final Script" on row 4 rewrites 5 · 6 · 7 from a pasted script (`FinalScriptPanel`). Poster mode → `generatePosterConcepts`. Cinematic Ads (tech admin) is a separate
7-step, project-persisted pipeline. All prompts are in `services/prompts.ts` +
`services/prompts/*`. **`aiadsdts/` is dead; never edit it.**

**AI Accounts.** Flow accounts (1000 credits a month from the creation day, 18 months, 7 / 10 / 12 /
15 credits per 4 / 6 / 8 / 10-second clip, 30 per member by 29 October), the paid ChatGPT / Grok
logins, and the credit entry every video job needs before Mark Complete (§9.21). Members see their
own; the tech admin and team leaders manage all. Each Flow account also carries the Gemini API key made
in it (2026-10-10); only the tech admin sees every key (API keys tab: copy, `.env`, check, in use).

**Conventions.** The AI platform is styled with its own scoped system (`.adgen`,
`components/ai-platform/adgen.css`, dark-only) — use `ag-*` classes there; the money pages too (`.mn`,
`components/money/money.css`, light and dark by their own switch, `<html data-mn>`) — `mn-*` there; Tailwind/shadcn everywhere else. `@/` alias; heavy "why" comments; optional fields for back-compat, no
migrations; deterministic ids + `dedupeKey`; transactions for shared arrays; edit both
duplicated WorkAssign/MemberAssignments pages; verify with `npm run build` + `npx vitest run` +
`npx tsc -p tsconfig.check.json --noEmit` (0 errors); browser checks via a throwaway
harness with a faked Firebase.

**Known limitations.** Secrets in source (TURN) and the Gemini keys in the bundle (the push API takes only staff
tokens since 2026-10-18); plaintext stored passwords; member delete keeps the Auth account; unscoped listeners on admin
pages; lint debt; no priority, comments or scheduler; accounts module basic.

**Rules.** Follow §29 and §30. The context is this core + `.claude/rules/*.md` +
`docs/DEVELOPMENT-HISTORY.md` (§29.21). Update it after every meaningful change (§30 step 8). The code
wins over it.

---

## 34. SESSION & USAGE PROTOCOL (owner's standing rules, 2026-10-03)

Why: on 2026-10-03 the usage panel showed **98% of usage was spent at >150k context** — one long
conversation re-sends everything on every step. The fix is short sessions that hand over in a file.
- **Start:** the SessionStart hook (`.claude/settings.json` → `.claude/hooks/session-start.cjs`) prints
  the repo state and, when it exists, `HANDOFF.md` into the session at startup, resume, `/clear` and
  after compaction. Continue that task first. Read only the files the next step needs (it lists them);
  do not re-read the whole module.
- **A new task:** the owner may type `/dev <numbered list>` (`.claude/skills/dev/SKILL.md`), which puts
  the task under §30. A task typed as plain text follows §30 just the same.
- **Long task:** at a clean stopping point (it builds), when the conversation is getting large or the
  task will clearly outlast it, write/update `HANDOFF.md` (goal + confirmed answers, done, remaining
  in order, gotchas) and tell the owner to start a new chat with: *"Continue the task in HANDOFF.md."*
- **End of every task**, say one of: **"Start a new chat for the next task"** (the default), or
  **"Continue in this chat"** — only when the next step is small and needs what is already loaded.
  When the task is finished: update this file per §30 and delete `HANDOFF.md`.
- **Effort level** (Opus 5.5 default is `medium`, which matches Opus 5 at `high` on coding — source:
  code.claude.com/docs/en/model-config). Use `medium` for small fixes and copy changes, `high` for
  normal features and debugging in this repo, `xhigh` for large cross-module features or a bug `high`
  could not crack, `max` only for the hardest design/debug problems. At the start of a task, say if it
  needs a level different from `high`; the owner switches with `/effort <level>`.
- **Ultracode** (`/effort ultracode`) makes Claude run multi-agent workflows on its own and costs much
  more. Only for big jobs that split into independent parts (whole-codebase audit, a migration across
  many modules). Claude **asks the owner to turn it on**, saying why — never assumes it.
- **Workflows:** the owner allows Claude to start one on its own when it is genuinely needed
  (independent parallel work) — say so in one line first, with a rough size; keep it small.
- `/compact` mid-task when the context grows; `/clear` between unrelated tasks; `/usage` to watch.
- This core is loaded into EVERY session, so keep it short (§29.21). Module detail loads only when
  the module's files are opened (`.claude/rules/`), and history only when it is read. That is why the
  2026-10-04 split cut the context every session starts with from ~50k tokens to ~7k.
