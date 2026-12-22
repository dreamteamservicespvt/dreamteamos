---
paths:
  - "src/components/{money,profit}/**"
  - "src/money/**"
  - "src/pages/shared/{IncomeExpenses,Profit}.tsx"
  - "src/utils/{moneyBook,moneyAccounts,moneyCheck,moneyNews,moneyRepeat,moneyApp,bankStatement,sheetFile,appLock,profitView,profitAnalytics}.ts"
  - "src/services/{moneyBook,moneyAccounts,moneyAuto,moneyNews,moneyReceipt,statementFile,deploymentReload}.ts"
  - "src/hooks/{useMoneyRecords,useProfitRecords}.ts"
  - "src/test/{money*,incomeExpenses*,bankStatement*,statementFile*,cashSale*,appLock*,profit*}"
  - "api/money.ts"
  - "money.html"
  - "public/{money-sw.js,money.webmanifest}"
  - "public/dts-money/**"
---

# Money: Income & Expenses, the DTS Money app, Profit & Loss — DTS-OS module context

> Part of the project context (CLAUDE.md → Context map). Claude Code loads this file automatically when a
> file matching the `paths:` above is read or edited. Keep it current per CLAUDE.md §30 step 8; the source code wins.
> Split out of `people.md` §9.16 on 2026-12-23. The accounts-admin pages, the one revenue rule and how P&L costs a
> salary stay there.

## 9.26 MONEY ✅

One book of the company's money for the four admins (`MONEY_ROLES`: main, tech, sales, accounts), read in three places that show the
same figures: **Income & Expenses** inside DTS-OS (`/main-admin|tech-admin|sales-admin|accounts/money`), the phone app **DTS Money**
(`https://dtsmoney.vercel.app`, that one page alone), and **Profit & Loss** (`/main-admin|tech-admin|sales-admin/profit`).

| Layer | Files |
|---|---|
| Rules (pure, tested) | `utils/moneyBook` (entries, categories, CSV) · `moneyAccounts` (accounts, the ONE ledger, balances) · `moneyCheck` (bank against app) · `bankStatement` + `sheetFile` (reading a statement) · `moneyRepeat` (usual bills) · `moneyNews` (every notice's words) · `appLock` · `moneyApp` (name, address, roles) · `profitAnalytics.computeProfit` + `profitView` |
| Firestore and devices | `services/moneyBook`, `moneyAccounts`, `moneyAuto` (sales / salaries / incentives), `moneyReceipt` (screenshot), `statementFile`, `moneyNews` (outbox) · `hooks/useMoneyRecords`, `useProfitRecords` |
| Screens | `components/money/*` with `money.css`; `components/profit/*` with `profit.css`; `src/money/*` with `app.css` (what only the app has) |
| Server | `api/money.ts` (who is told; two daily notices) |

**The book.** An expense is an `expenses` doc, an income an `other_income` doc (the two P&L reads); optional `paymentMode`, `party`,
`accountId`, `receiptUrl`, `updatedAt` / `updatedBy`. Validation in `moneyBook` and again in `services/moneyBook`: date not in the
future, ₹0 < amount ≤ ₹10 crore, ≤ 2 decimals, a category, a description. **No "Salary" expense** (Payroll's payments are already a cost;
an older Salary entry can still be edited). Income presets leave out loans and owners' money. The kind of an entry never changes.
The usual category stands ready for a typed entry. An amount that filled itself in (screenshot, statement line, a check) opens on the category that
name had last time (`categoryOfParty`), else on what the bank's words suggest (`bankGuess`: charges and tax, interest, a refund), else on none.

**Accounts and the ledger.** `money_accounts` (bank / personal / cash; `openingBalance` on `openingDate`; `salesLand` = the one account
sales come into and salaries leave; archived, never deleted) and `money_transfers`. `moneyAccounts.buildLedger` makes ONE ledger; keys
`expense#<id>`, `income#<id>`, `transfer#<id>`, `salary#<id>`, `incentive#<id>`, and a sale payment's own key. **Automatic lines are computed,
never stored:** an approved sale's payments, a paid `payroll_lines` row (in whole rupees), and (since 2026-12-22) a paid `commission_settlements`
row. Balances in integer paise. **The typed balance is the truth (2026-12-23):** it held everything the app knew of its day, only what comes
after it moves it, and typing it again hides nothing:
- `openingBalance` was typed for `openingDate`; `since` = the day the FIRST balance was typed (absent = `openingDate`). A line is SHOWN from
  `since` on (`bookStart`, `partOf`, `isCounted`) and MOVES the balance from `openingDate` on (`effectOn`). A past day is worked back from now.
- `inside[]` = lines of `openingDate` the balance held already: every one the app knew, of whatever account, and what a client had paid and nobody
  had approved. They never move it, also not when corrected or deleted later. For one entry a person can say it: "Leave the balance" / "Count it"
  while adding, the switch "In the typed balance" in its details (`setInside`).
- `outside[]` = older cash sales that waited for approval when the box was counted: they move it once approved.
- `holds[]` = automatic lines kept in this account by hand, or by a change of the accounts (`linesToKeep`: another sales account, an account
  archived; the old money stays where it was). One account at most holds a key.
- `accountsChange` writes all four, never do it by hand; and only on the server's own word (`useMoneyRecords.bookSince`), since a line this phone had
  not heard of would be counted twice.

**Cash sales (2026-12-22, owner).** The sale form asks **Paid by: Bank / UPI or Cash** (`components/sales/PaidByChoice`; also for a balance
collected later): `paidBy: "cash"` on `SaleDetail` and `SalePayment`, absent = bank. Cash goes to the cash account, everything else to the
`salesLand` account; without a cash account it stays in the sales account. `sales.md` §9.4.

**How counting starts (2026-12-22, owner: "it begins by itself from the first balances we type").** With no counted account the page shows
one sheet, `StartSheet`: every account, what it holds now, **Start counting**. That moment is the opening day; earlier entries are not
shown in the balances, and today's payments already in the bank go to `inside`. The first three accounts have the same ids on every phone (`bank`,
`cash`, `personal`): two people who start in the same minute make one set, and the second is told so. On a slow first opening the page waits, it
never asks for balances because the accounts have not come yet (`listenMoneyAccounts` ignores "empty" out of the browser's own store).

**The monthly balance check (2026-12-22, owner).** From the 1st, "November is over" asks for each account except personal ones
(`moneyCheck.checksDue`; "later" is kept per device). `CheckSheet`: type what the bank shows → agrees, or `whyApart` names at most three
reasons that are exact to the paisa; or give the bank's statement (PDF with a password, .xls, .xlsx, CSV) → `matchStatement` lists what the
bank has and the app has not (tap to add, filled in) and the other way round. A check is stored on the account (`checks[]`: date, balance,
app, at, who); whether it agrees is worked out each time. **The statement is read on the device only: never uploaded, never given to Gemini, its
password never kept.** The reader knows no bank by name; it trusts the running balance. A scanned PDF cannot be read and says so.

**Usual bills (2026-12-22).** `moneyRepeat.billsDue`: an expense typed by hand in two of the last three months (monthly categories: last month
alone) and not in the book yet this month is offered with everything filled in; "Not this month" is kept per device.

**Offline.** An entry saved without internet is on the phone at once and goes up later (`sendOrKeep`); the page says so. Its news is written into
`localStorage` `dts.money.outbox` BEFORE the entry is sent (`holdMoneyNews`; somebody who saves and closes the app has still told the others), goes out
when it is saved or kept (`sendMoneyNews`), is dropped when it was refused (`forgetMoneyNews`), and has its own id, so it is told once. A form says
why it was not saved through `moneyBook.whyNotSaved`: our own sentence, never the database's.

**The screen (2026-12-22; owner: "Apple graded, premium like an Apple app").** Its OWN scoped styles, light and dark: `money.css` (`.mn` tokens,
`mn-*` classes; everything in a portal carries `mn`). Use those, not Tailwind / shadcn. Pieces: `IncomeExpenses` (data, layout: two columns
from 980px of PAGE width, else a phone column with a bottom bar) · `BalanceHero` + `BalanceChart` (the balance day by day; drag or arrow keys) ·
`AccountWallet` · `PeriodControl` · `ActivityList` (swipe on touch, buttons under the mouse) · `EntrySheet` (details) · `AddMoneySheet` (all
three kinds) · `AccountsSheet` · `StartSheet` · `CheckSheet` · `UsualBills` · `MoneyInsights` · `Breakdown` + `MonthBars` (shared with P&L) ·
`MoneySheet` (the one sheet) · `MoneyAlert` + `screen.useQuestion` · `parts` (small ones) · `screen.ts` / `chartMath.ts` / `lineWords.ts` (no
drawing) · `categoryStyle` / `accountStyle` (one colour each; white on it ≥ 3.5:1). **Keep:**
1. amounts by `formatMoney` (exact; paise only when there are any), never `formatCurrency`, which rounds;
2. a figure that can grow is fitted to its box (`fitVars(emsOf(text))`), tried with crores at 320px;
3. while records load, placeholders (`Waiting`, `InsightsWait`), never ₹0 or "nothing"; + Expense already works;
4. a sheet is rendered inside `AnimatePresence` with a new key per opening, and closes by `onEscape` (Radix gives Escape to an open toast
   first) and by the phone's Back (`useBackCloses`, `CloseWatcher` where there is one);
5. the page is a direct child of `main` (its title sticks inside main's padding);
6. `--toast-lift` raises the app's messages above the bottom bar (`ui/toast.tsx`; 0 on every other page);
7. the speed of a pull or a swipe is `screen.liftSpeed`, from the pointer events (Framer's is up to eight times too slow in Safari);
8. `balanceSeries` takes at most 800 steps (one mistyped opening year was 660,000 days and hung the page);
9. a day of another year says its year;
10. layers: head 30, dock 40, menu 45, sheets 50, alert 60, banner 90, messages 100, lock 200, alert over the lock 210.

**Light / dark of its own (2026-12-22, owner).** `ThemeSwitch` at the top of both pages and in the app: `components/money/theme.ts` →
`<html data-mn="light|dark">`, kept as `dts.money.theme` on the device; until somebody chooses, it follows DTS-OS (the app: the phone).
It never changes DTS-OS's own theme. Styles for dark are `:root[data-mn="dark"] …`, not Tailwind's `dark:`.

### DTS Money, the phone app (2026-12-22, owner)

Income & Expenses alone, installed on the phone: "only this one page", signed in with the DTS login, opened with the phone's face /
finger / PIN, news on top of the phone like Instagram's.
- **One build, two addresses.** A second Vite entry (`money.html` → `src/money/main.tsx`) on the same Vercel project. The host decides
  (`vercel.json`): on `dtsmoney.vercel.app` everything except `/api` is `money.html`; on `dreamteamos.vercel.app` `/money` leads there. An
  own address is needed: a phone treats every page inside an installed app's address as that app. `dts-money.vercel.app` is somebody else's.
- **Not in a store, no APK** (this computer has no Java / Android SDK): it is installed from the browser (`Install.tsx`: Android's own question, or
  Safari's Share → Add to Home Screen, shown step by step). That screen has its own address, `/money/install`: a tapped notification looks for the
  app by its address and must not find this page left open in the browser.
- **A new version** (`MoneyApp.useUpdates` → `appUpdate.openNewVersion`, which empties nothing and keeps `?entry=…`) is taken in the background or
  behind the lock; never over a form, a half-typed password or the phone's own question; each version once. A part of the app that does not load
  never reloads the page over a form or without internet (`deploymentReload`): whoever asked for it says so.
- **Worker** `public/money-sw.js`, registered ONLY on the app's own address (never on DTS-OS's, where another worker lives): keeps the last
  page with its files, all of a version or nothing (Vercel answers a missing file with the page: never kept under the file's name), waits 2.5 s for a
  slow line and then opens what it has, draws the notifications, takes a shared picture (`/money/shared-picture`: share a payment screenshot to
  DTS Money → the expense form reads it).
- **Gate** (`MoneyApp` → `SignIn` → role check → `LockScreen` → `IncomeExpenses`). Another role is told that the app is not for them.
- **Lock** (`utils/appLock`, `src/money/lock.ts`, `useAppLock`): WebAuthn of the phone itself (face, finger or PIN; the phone decides which it
  allows) or the DTS password. Asked at every opening, after being away (at once / 1 / 5 / 15 / 60 min, usual 1) and after 10 idle minutes.
  It guards against somebody holding the phone; the data is guarded by the login and the rules. `leave.ts` clears everything on sign-out.
  One question to the phone at a time (`lock.put`); an iPhone can forget one, so it can be asked anew and never holds up the password. Coming back
  from the phone's PIN screen does not lock again (3 s). What the PAGE was asking waits under the lock, with its figures; only the app's own
  question ("Sign out?") lies over it (`MoneyAlert overLock`).
- **Bell and phone** (`useNews`, `Bell`, `push.ts`; 2026-12-23): a person's news with its amounts, and the phones it rings, are in
  `notification_state/{uid}` (`moneyNews.BELL`), which only that person can open: `moneyNews.<event>` (the last 60) and `moneyPhones.<device>` (own
  list, apart from `fcmTokens`). **Never in `notifications`: the whole staff can read that.** An admin without the app gets a row there all the
  same, for DTS-OS's bell, without a figure or a word of the entry (`plainNews`). Who gets what: `users.moneyNotify` {entries, own, evening,
  reminders}, absent = on. **Whose phone rings:** one goes on the list when its owner has opened the lock (`seenAt`), not when it is started; one
  not opened since the last change of the password is left out (`api/money.signedInSince`), and while nobody can say, it rings without a figure
  (`UNSAID`); with nobody signed in it stops listening (`stopRinging`). The offer to turn it on comes after the lock.
- **Server** `api/money.ts`: POST `tell` (an event of an admin's device → the bell of each of the four admins + a push to their phones with the app;
  the doer's own is quiet and already read; a phone clock that runs ahead counts as now), POST `test`, GET = the two crons of `vercel.json` (04:00 and 15:00 UTC ≈ 09:30 and 20:30
  IST): morning = a month not checked (1st, 3rd, 7th, 12th) and usual bills (their day, and three days later); evening = the day in one line,
  silent on a Sunday / holiday with nothing. Once a day each, by a claim in `app_settings/money_reminders`; only for people with the app on a phone.
  Without `CRON_SECRET` the GET is open but runs only in its hours.

### Profit & Loss (this look 2026-12-23, owner: "both pages the same")

Every figure is `computeProfit`'s (unchanged; also behind the Accounts Dashboard). `utils/profitView` only asks it for other days or splits its totals:
`daysBefore` / `profitBefore` (a running month against as many FIRST days of the month before; nothing before the first day written down),
`profitMonths` (six pay months), `incomeRows` / `costRows` (they add up to the totals; a typed category that has a computed line's name is "…, typed by
hand"), `stillOpen` (waiting for approval: not counted; money to collect: counted in full), `teamMark` (≥ ₹2 per ₹1 of cost good, ≥ ₹1 just
enough, else low), `profitCsv`. `useProfitRecords` gives nothing until all six collections answered, and `trouble` when one was refused: the
page then shows no profit at all rather than a wrong one. No person's salary is shown. The DTS Money app does not have this page.

## 24. BUSINESS RULES

- Counting starts with the first typed balances; nothing before that day is in any balance.
- A cash sale goes to Cash, any other to the sales account; salaries and incentives leave the sales account by themselves. An incentive also
  typed by hand would count twice.
- A sale counts in the accounts on the day the money came, once it is approved; in P&L in full on the day it was sold.
- Transfers are neither income nor expense. A salary is never typed as an expense.
- News of an entry goes to all four admins; it rings only phones with DTS Money. Its figures are never written where the rest of the staff can read.
- A bank statement never leaves the device.
- Paid before the balance was typed, added after it: "Leave the balance", or it is taken off twice.
- A phone is lost: change the DTS password. It rings no more, and its sign-in ends within the hour; everybody signs in to DTS Money again.

## 25 / 27. STATUS AND RISKS

- Not possible to test here: real logins, a real phone's face / finger and notification bar. Drawn and driven in Chrome and the Safari engine with made-up data.
- The index `leads (saleDone, lastUpdated)` is live (read back 2026-12-23). Without it the page would read every lead with a sale: dearer, never wrong.
- The Android app of DTS-OS is its own copy: it shows the new pages only after a new APK.
- Old sales have no `paidBy` and stay in the sales account; put one right with the sale's Edit, or move its line by its account in the details.
- `expenses`, `other_income`, `money_accounts`, `money_transfers` are written by the four admins (rules of 2026-12-21); a
  person's news and phones are in their own `notification_state` document (rule of 2026-10-13). `notifications` falls under the catch-all rule.
- **Grows:** every opening reads every line since counting began. Cheap for the first months; with some thousand records (about spring 2027) it can use up
  the 50,000 free reads a day. Then: "Close a month" (the closing balance kept per account, older lines read when somebody asks for them).
- Payment screenshots go to Cloudinary (`moneyReceipt`) as before; browser tests must block every outside address (CLAUDE.md §28).
- Tests: `moneyBook`, `moneyAccounts`, `moneyAccountChangesDec22`, `moneyStartFromBalanceDec21`, `cashSalesDec22`, `cashSaleFormDec22`, `moneyCheckDec22`,
  `moneyCheckSheetDec22`, `bankStatementDec22`, `statementFileDec22`, `moneyNewsDec22`, `moneyApiDec22`, `moneyOfflineDec22`, `moneyRecordsDec22`, `moneyAppDec22`,
  `moneyInstallDec22`, `appLockDec22`, `moneyThemeDec22`, `moneyLinksDec22`, `moneyScreenDec22`, `moneyTypedBalanceDec23`, `moneySheetsDec23`,
  `moneyShellDec23`, `moneyWorkerDec23` (the worker in a sandbox), `incomeExpenses*`, `profitViewDec23`, `profitAnalytics`.
