---
paths:
  - "src/components/{money,profit}/**"
  - "src/money/**"
  - "src/pages/shared/{IncomeExpenses,Profit}.tsx"
  - "src/utils/{moneyBook,moneyAccounts,moneyCheck,moneyNews,moneyRepeat,moneyHabits,moneyReminders,moneyApp,moneyDetails,moneySeal,textInPicture,pictureDetails,papers,bankStatement,sheetFile,appLock,faceLock,profitView,profitAnalytics}.ts"
  - "src/utils/{nidhi*,tenglish,pcm,wakeWord}.ts"
  - "src/services/nidhi/**"
  - "src/services/{moneyBook,moneyAccounts,moneyAuto,moneyNews,moneyReceipt,geminiCall,moneyDetails,readPicture,statementFile,deploymentReload}.ts"
  - "src/hooks/{useMoneyRecords,useProfitRecords}.ts"
  - "src/test/{money*,nidhi*,incomeExpenses*,bankStatement*,statementFile*,cashSale*,appLock*,faceLock*,profit*}"
  - "api/{money,money-ai}.ts"
  - "money.html"
  - "public/{money-sw.js,money.webmanifest}"
  - "public/dts-money/**"
  - "android-money/**"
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
| Rules (pure, tested) | `utils/moneyBook` (entries, categories, CSV) · `moneyAccounts` (accounts, the ONE ledger, balances) · `moneyCheck` (bank against app) · `bankStatement` + `sheetFile` (reading a statement) · `moneyRepeat` (usual bills) · `moneyHabits` (Add again) · `moneyDays` (the sums of days, the calendar, what is new from others) · `moneyReminders` · `moneyNews` (every notice's words) · `appLock`, `appPin`, `faceLock` · `moneyApp` (name, address, roles) · `profitAnalytics.computeProfit` + `profitView` |
| Firestore and devices | `services/moneyBook`, `moneyAccounts`, `moneyAuto` (sales / salaries / incentives), `moneyReceipt` (screenshot), `statementFile`, `moneyNews` (outbox) · `hooks/useMoneyRecords`, `useProfitRecords` |
| Screens | `components/money/*` with `money.css`; `components/profit/*` with `profit.css`; `src/money/*` with `app.css` (what only the app has) |
| Nidhi, the AI | rules `utils/nidhi` (who she is, her tools, what she is told), `nidhiAtHand`, `nidhiDrafts`, `nidhiLookup`, `nidhiWords`, `nidhiBrain` (the server's half), `tenglish`, `pcm`, `nidhiFeelings` (what her face shows), `wakeWord` ("Hey …") · device `services/nidhi/*` · screens `components/money/nidhi/*` (`bar.css`, `nidhi.css`, `charts.css`, `hey.css`: `nb-*`, `nd-*`, `nc-*`) |
| Tools and limits | rules `utils/moneyLimits`, `moneyCollect`, `moneyReport`, `moneyRepeat.billsAhead`, `moneyLent` (given and owed) · `services/moneySettings`, `hooks/useMoneySettings` · screens `components/money/tools/*` (`mt-*`) |
| My details | rules `utils/moneyDetails`, `textInPicture` (from the reader's numbers to rows), `pictureDetails`, `papers` (which paper it is), `moneySeal` · device `services/moneyDetails`, `readPicture`, `pageReader` · screens `src/money/details/*` (`md-*`) · `src/money/sure` |
| Bank message | rules `utils/bankMessage` · screens `components/money/MessageSheet` (`mm-*`), `tails` (which account ends in 1234, on this phone) |
| Server | `api/money.ts` (who is told; two daily notices; the key of "My details") · `api/money-ai.ts` (Nidhi's keys and answers) |

**The book.** An expense is an `expenses` doc, an income an `other_income` doc (the two P&L reads); optional `paymentMode`, `party`,
`accountId`, `receiptUrl`, `updatedAt` / `updatedBy`. Validation in `moneyBook` and again in `services/moneyBook`: date not in the
future, ₹0 < amount ≤ ₹10 crore, ≤ 2 decimals, a category, a description. **No "Salary" expense** (Payroll's payments are already a cost;
an older Salary entry can still be edited). Income presets leave out loans and owners' money. The kind of an entry never changes.
No category is chosen for anybody (2026-12-23; with the usual one standing ready, tea was saved as "Ads spend"): the team's usual ones come first, and the button says
what a tap will do ("Choose a category", "Add ₹40 · Cash"). An amount that filled itself in (screenshot, statement line, a check) opens on the category that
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
- `outside[]` = older cash sales that waited for approval when the box was counted: they move it once approved. A key stays there for good; approved before the balance is typed again, it goes into
  `inside` as well (that number held its cash). To know them the page reads the records 60 days back when a balance is typed (`WAITS_DAYS`, 2026-12-26).
- **What an account holds is counted from all its lines** (`everyLine`), never from the list on the page, which begins with the books in use: an archived account may be older. The account the sales come
  into is archived only after another has got them; the mark stays on an archived one (it takes nothing there) and is good again when it is restored.
- **An archived account older than the books in use shows no amount in the forms** (`knownBalances`, 2026-12-26): its lines are read only from the first day of the books. The reading is not made wider for it.
- `holds[]` = automatic lines kept in this account by hand, or by a change of the accounts (`linesToKeep`: another sales account, an account
  archived; the old money stays where it was). One account at most holds a key.
- `accountsChange` writes all four, never do it by hand; and only on the server's own word (`useMoneyRecords.bookSince`), since a line this phone had
  not heard of would be counted twice.

**Cash sales (2026-12-22, owner).** The sale form asks **Paid by: Bank / UPI or Cash** (`components/sales/PaidByChoice`; also for a balance
collected later): `paidBy: "cash"` on `SaleDetail` and `SalePayment`, absent = bank. Cash goes to the cash account, everything else to the
`salesLand` account; without a cash account it stays in the sales account. `sales.md` §9.4.

**How counting starts (2026-12-22, owner: "it begins by itself from the first balances we type").** With no counted account the page shows
one sheet, `StartSheet`: every account, what it holds now, **Start counting** (the first time in the app the same rows on Nidhi's screen, see below). That moment is the opening day; earlier entries are not
shown in the balances, and today's payments already in the bank go to `inside`. The first three accounts have the same ids on every phone (`bank`,
`cash`, `personal`): two people who start in the same minute make one set, and the second is told so. On a slow first opening the page waits, it
never asks for balances because the accounts have not come yet (`listenMoneyAccounts` ignores "empty" out of the browser's own store).

**The monthly balance check (2026-12-22, owner).** From the 1st, "November is over" asks for each account except personal ones
(`moneyCheck.checksDue`; "later" is kept per device). `CheckSheet`: type what the bank shows → agrees, or `whyApart` names at most three
reasons that are exact to the paisa; or give the bank's statement (PDF with a password, .xls, .xlsx, CSV) → `matchStatement` lists what the
bank has and the app has not (tap to add, filled in) and the other way round. A check is stored on the account (`checks[]`: date, balance,
app, at, who); whether it agrees is worked out each time. **The statement is read on the device only: never uploaded, never given to Gemini, its
password never kept.** The reader knows no bank by name; it trusts the running balance. A scanned PDF cannot be read and says so, and so does one of over 300 pages.
No Back while a file is read, and the result keeps its own account. Without a balance on the statement, "Everything matches" needs lines that were found.

**Usual bills (2026-12-22).** A second payment within 5 days before the next month's usual day is the next month's (`monthsPaid`: rent of the 1st paid on the 30th), also when that month itself was paid early (2026-12-26); never with a bill that comes twice in a month. `moneyRepeat.billsDue`: an expense typed by hand in two of the last three months (monthly categories: last month
alone) and not in the book yet this month is offered with everything filled in; "Not this month" counts for everybody (`billsAside` on an account, "2026-12|Rent|office rent": only the admins can read those; `api/money` reads it too) and for that month alone: the next month asks again (`everAside`, given to `billsDue` / `billsAhead`).

**Offline.** An entry saved without internet is on the phone at once and goes up later (`sendOrKeep`); the page says so. Its news is written into
`localStorage` `dts.money.outbox` BEFORE the entry is sent (`holdMoneyNews`; somebody who saves and closes the app has still told the others), goes out
when it is saved or kept (`sendMoneyNews`), is dropped when it was refused (`forgetMoneyNews`), and has its own id, so it is told once. A form says
why it was not saved through `moneyBook.whyNotSaved`: our own sentence, never the database's.

**The screen (2026-12-22; owner: "Apple graded, premium like an Apple app").** Its OWN scoped styles, light and dark: `money.css` (`.mn` tokens,
`mn-*` classes; everything in a portal carries `mn`). Use those, not Tailwind / shadcn. Pieces: `IncomeExpenses` (data, layout: two columns
from 980px of PAGE width, else a phone column with a bottom bar) · `BalanceHero` + `BalanceChart` (the balance day by day; drag or arrow keys) ·
`AccountTiles` (`accounts.css`, `ma-*`; 2026-12-24 evening): two columns of tiles in the phone and in the side column, the first one wide when their number is odd; each with
a 3D object in the account's colour (`accountObject`, `objects/*.webp`, one for every skin; the account form shows the same tile, `AccountPreview`). **Not to come back (owner): cards pushed sideways, a list one below the other,
cards lying behind one another.** No tile changes its place, only `transform` / `opacity` move, a tap marks the tile at once (`chosen`) and the page follows as a transition; no sensor and no scroll moves anything; on Android the head bar, the dock and Nidhi's bar are solid, a blur behind them is made again in every frame · `PeriodControl` · `ActivityList` (swipe on touch, buttons under the mouse) · `EntrySheet` (details) · `AddMoneySheet` (all
three kinds) · `AccountsSheet` · `StartSheet` · `CheckSheet` · `UsualBills` · `MoneyInsights` · `Breakdown` + `MonthBars` (shared with P&L) ·
`MoneySheet` (the one sheet) · `MoneyAlert` + `screen.useQuestion` · `parts` (small ones) · `screen.ts` / `chartMath.ts` / `lineWords.ts` (no
drawing) · `categoryStyle` / `accountStyle` (one colour each; white on it ≥ 3.5:1). **Keep:**
1. amounts by `formatMoney` (exact; paise only when there are any), never `formatCurrency`, which rounds;
2. a figure that can grow is fitted to its box (`fitVars(emsOf(text))`), tried with crores at 320px;
3. while records load, placeholders (`Waiting`, `InsightsWait`), never ₹0 or "nothing"; + Expense already works;
4. (a sheet on its way out sends its form no second time: `MoneySheet.submit`; listeners of the book begin again by themselves: `moneyListen.keepListening`; a correction writes only what was changed: `moneyBook.changedFields`)
   a sheet is rendered inside `AnimatePresence` with a new key per opening, and closes by `onEscape` (Radix gives Escape to an open toast
   first) and by the phone's Back (`useBackCloses`, `CloseWatcher` where there is one);
5. the page is a direct child of `main` (its title sticks inside main's padding);
6. `--toast-lift` raises the app's messages above the bottom bar (`ui/toast.tsx`; 0 on every other page);
7. the speed of a pull or a swipe is `screen.liftSpeed`, from the pointer events (Framer's is up to eight times too slow in Safari);
8. `balanceSeries` takes at most 800 steps (one mistyped opening year was 660,000 days and hung the page);
9. a day of another year says its year;
10. layers: head 30, dock 40, menu 45, sheets 50, alert 60, banner 90, messages 100, lock 200, alert over the lock 210.

**Light / dark of its own (2026-12-22, owner).** `ThemeSwitch` at the top of both web pages; in the app only Settings → Look (its header has three buttons since 2026-12-25): `components/money/theme.ts` →
`<html data-mn="light|dark">`, kept as `dts.money.theme` on the device; until somebody chooses, it follows DTS-OS; **the app is light, also on a dark phone** (owner, 2026-12-25), and goes with the phone only for `auto` (Settings → Look → Automatic). `money.html` decides the same before anything is drawn.
It never changes DTS-OS's own theme. Styles for dark are `:root[data-mn="dark"] …`, not Tailwind's `dark:`.

### DTS Money, the phone app (2026-12-22, owner)

Income & Expenses alone, installed on the phone: "only this one page", signed in with the DTS login, opened with the phone's face /
finger / PIN, news on top of the phone like Instagram's.
- **One build, two addresses.** A second Vite entry (`money.html` → `src/money/main.tsx`) on the same Vercel project. The host decides
  (`vercel.json`): on `dtsmoney.vercel.app` everything except `/api` is `money.html`; on `dreamteamos.vercel.app` `/money` leads there. An
  own address is needed: a phone treats every page inside an installed app's address as that app. `dts-money.vercel.app` is somebody else's.
- **Not in a store.** An Android phone can have an app of its own (below: "Hey" also while it is closed); everywhere else, and as before, it is installed from the browser (`Install.tsx`: Android's own question, or
  Safari's Share → Add to Home Screen, shown step by step). That screen has its own address, `/money/install`: a tapped notification looks for the
  app by its address and must not find this page left open in the browser.
- **A new version** (`MoneyApp.useUpdates` → `appUpdate.openNewVersion`, which empties nothing and keeps `?entry=…`) is taken in the background or
  behind the lock; never over a form, a half-typed password or the phone's own question; each version once. A part of the app that does not load
  never reloads the page over a form or without internet (`deploymentReload`): whoever asked for it says so. Its mark `?v=` leaves the address at once (`forgetUpdateMark`): with it each later start waited up to 15 s for the server.
- **Worker** `public/money-sw.js`, registered ONLY on the app's own address (never on DTS-OS's, where another worker lives): keeps the last
  page with its files, all of a version or nothing (Vercel answers a missing file with the page: never kept under the file's name), waits 2.5 s for a
  slow line and then opens what it has, draws the notifications, takes a shared picture (`/money/shared-picture`: share a payment screenshot to
  DTS Money → the expense form reads it).
- **Gate** (`MoneyApp` → `SignIn` → role check → `LockScreen` → `IncomeExpenses`). Another role is told that the app is not for them.
- **Lock** (`utils/appLock`, `src/money/lock.ts`, `useAppLock`; made easy 2026-12-24, owner: "face, thumb or PIN, whichever works opens it"). Asked at every opening, after being away (at once / 1 / 5 /
  15 / 60 min, usual 1) and after 10 idle minutes. It guards against somebody holding the phone; the data is guarded by the login and the rules. `leave.ts` clears everything on sign-out.
  - **One screen** (`LockScreen.Inside`): the camera on top when a face is known, the app's own PIN pad, and low in the middle **"Put your thumb here"** (`Thumb`: asks as the thumb comes DOWN, so one that stays is read by a
    sensor under the glass). The first that works opens it; any of them clears the misses of all (`faceTrusted`, `pinTrusted`).
  - **Nobody has to tap for the finger** (owner, 2026-12-24 evening: "not a separate step"): the face looks first; not opened after 1.8 s (4 s when only its blink is missing, 6 s whatever the camera does) the phone's own window comes by itself, once
    (`byItself`; typing or choosing a way ends that). Sent away, the face looks on. Three openings in a row with the finger (`dts.money.thumbs`): it is asked for at once, before the camera.
    **A web page can never read the finger itself, and Chrome on Android cannot take the phone's window back once it stands there: so the face pauses meanwhile**, or the app would open under it. "Forgot the PIN?" = the DTS password, always there.
  - **Set up** (`LockSetup` → `LockSteps`): PIN, then finger, then face, one screen each; all but the PIN can be left out. Who had a lock before is offered what is missing once, after unlocking (`LockMore`,
    `dts.money.askedMore`). Later in Settings (`PinRow`, `FaceRow`); there the lock is asked first who is there (`useProof`), or whoever holds the open app could teach it theirs.
  - **PIN** (`utils/appPin`, `money/pin`): four digits, no easy one, kept on this phone as a salted PBKDF2 hash; a try is counted before it is looked at, five misses close it until another way opened the app.
  - **Face** (`money/face`, `faceReader`, `FaceRun`, `utils/faceLock`): five looks (straight, one side, the other, straight; near, in light, eyes open) are learned as 128 numbers each, kept on this phone. It opens
    on a match (≤ 0.45), a blink or a turn of the head, and a match again. **For 24 h after the finger, the PIN or the password opened the app here (`strongAt`), and with no miss since, no blink**: two frames in a row ≤ 0.42 within the first eight, after them only the blink (`needsNoBlink`,
    `Look.quick`; a phone's own camera-only face does it the same way). The price, said in the settings: a good photo could pass in that time. The reader starts with the page (`warmAtStart`). The reader runs in a thread of its own on the processor: the graphics-chip way before it needed 11 to 22 s at every opening, this about
    2 s. **Keep:** the frames that prove life are compared with the known face too, a stranger or a second face starts it anew; a try is counted when a face was tried, not at its end; it begins by itself only when
    the camera was allowed before, never after "Lock it now". A film of the face could pass: the phone's own lock is the stronger one. Numbers learned before 2026-12-24 (`v` 1) count as not learned.
    Library and models: `public/dts-money/face/2` (27 MB, less on the way since the server compresses part of it; fetched once, when a face is first learned; worker cache `dts-money-face`); a changed file needs folder `3`.
  - **Closed on 2026-12-24** (`lockHolesDec24`): a pad that chooses a PIN hears no key while the lock lies over it; choosing or changing a lock proves nobody (`proved` comes from `open` alone); another way of
    locking is chosen in Settings only after the old one said who is there; a question left open at the phone holds the lock open for nobody: only its yes counts, the time away runs from that yes, and leaving again meanwhile starts nothing anew (`owed`).
  - One question to the phone at a time (`lock.put`); an iPhone can forget one, so it can be asked anew and never holds up the other ways. The app's own question to the phone does not lock it on the way back.
    What the PAGE was asking waits under the lock, with its figures; only the app's own question ("Sign out?") lies over it (`MoneyAlert overLock`).
- **Bell and phone** (`useNews`, `Bell`, `push.ts`; 2026-12-23): a person's news with its amounts, and the phones it rings, are in
  `notification_state/{uid}` (`moneyNews.BELL`), which only that person can open: `moneyNews.<event>` (the last 60) and `moneyPhones.<device>` (own
  list, apart from `fcmTokens`). **Never in `notifications`: the whole staff can read that.** An admin without the app gets a row there all the
  same, for DTS-OS's bell, without a figure or a word of the entry (`plainNews`). Who gets what: `users.moneyNotify` {entries, own, evening,
  week, limits, reminders, quiet}, absent = on. **Whose phone rings:** one goes on the list when its owner has opened the lock (`seenAt`), not when it is started; one
  not opened since the last change of the password is left out (`api/money.signedInSince`), and while nobody can say, it rings without a figure
  (`UNSAID`); with nobody signed in it stops listening (`stopRinging`). The offer to turn it on comes after the lock.
- **Server** `api/money.ts`: POST `tell` (an event of an admin's device → the bell of each of the four admins + a push to their phones with the app;
  the doer's own is quiet and already read; a phone clock that runs ahead counts as now), POST `test`, GET = the two crons of `vercel.json` (04:00 and 15:00 UTC ≈ 09:30 and 20:30
  IST): morning = a month not checked (1st, 3rd, 7th, 12th) and usual bills (their day, and three days later); evening = the day in one line (Sunday: the week),
  silent on a Sunday / holiday with nothing. Once a day each, by a claim in `app_settings/money_reminders`; only for people with the app on a phone.
  Without `CRON_SECRET` the GET is open but runs only in its hours.

### My details (2026-12-25, owner: "take a photo, take my bank details and cards out of it, keep them, copy them whenever I must give them")

Bank accounts, UPI, cards, PAN, GST, addresses, anything with a name: **only in DTS Money** (home page → My details, `?do=details`, or "bank details" said to Nidhi, who opens the screen and is told nothing of it).
- **In: a photo, and nothing else to do** (2026-12-25, owner: "no manual work for me after I gave the photo"). One or several (front and back are put together); the kind is found by itself: bank account (passbook, cheque), ATM / credit card, UPI, PAN, Aadhaar,
  passport, driving licence, voter card, GST, address. What is **certain** (`isSettled`: its number passes its own check, or two places agree) is **saved at once** and shown as "Saved", with Undo, Only me / Company, "Add the other side", and "Check" beside a line that was
  hard to read. Only what has no certain number opens the form ("Check and save"). Also a paste (a bank text's bare first line becomes the holder's name, with "Check this": `nameOnTop`), typing, and the **mic** beside the search ("give me the HDFC account number"): it finds, and what is said there goes to the phone's own speech typing, never to Nidhi.
- **The reader is on the phone** (`services/pageReader`: PP-OCRv5 mobile, Apache-2.0, with `onnxruntime-web`, in a worker; `public/dts-money/read/2`, fetched at the first photo, worker cache `dts-money-read`). **Never sent to Google or Cloudinary**; the free Gemini keys let Google
  use what they get. A UPI QR in the photo is read as such (where the browser can). `/assets/ort-wasm*` (12 MB) is left to the browser's own store, so a new version of the app does not fetch it again.
- **The photo is kept with it** (at most 4, made small), a CVV in it covered first; `RubOut`: anything can be rubbed out by finger, and that picture is the one kept. A card's back (or an American Express) on which nothing is surely the CVV (`secretsIn`), or a photo that could not be read, is **not saved by itself**: the form opens and asks to look (`cvvMayShow`). After a change here LOOK at a kept photo of a card held sideways: "The CVV is covered" was once said and not true.
- **No regular expression with "(?<!" or "(?<=" in any file DTS Money can load** (2026-12-26): an iPhone before iOS 16.4 refuses it, and in a file of the start the app does not open. Write `(?:^|\D)` and take the group.
  `moneyStylesDec26.test`: every class name used here has a style (a clean-up once took one still in use). `moneyOldPhonesDec26.test` walks every file from `src/money/main.tsx` on. So nothing here imports `geminiService` or `spokenNumbers`: use `services/geminiCall` and `utils/numberWords`.
- **Never kept, whatever row it is typed in:** CVV, any PIN, OTP, passwords (`neverKept`; said as "left out"), also with the digits right behind the word ("cvv123"), before it ("482113 is your OTP") or alone on the next line (`withoutSecrets`: every raw text goes through it before it is shown or kept). Only a line that says so itself ("… is my PIN") lets the next line pass unlooked at; where it is not clear which side holds the secret, both go.
- **One account, not two people's (2026-12-26):** without a number on both photos another name or another IFSC is another account (`sameThing`); a number and an IFSC that come from different photos without a name that agrees are asked about.
- **Changed on another phone while its form was open:** Save says so first; the second Save is somebody's choice.
- **Out:** a tap copies a line, "Copy all" and Share give a ready text (never a card's number), a UPI QR with an amount (`upi://pay`). The most used stand first. A secret leaves the clipboard after 60 s only while the app stayed in front: a page may
  not touch it from the back. It cannot fill in another app's form.
- **A full number, its copy or its photo** needs a proof not older than a minute (`sure.ts`; `MoneyApp.sure` → `<Lock sure>`); a face must blink here, always (`checkLivingFace`).
  The search finds a masked number by its last four digits only. The app locked over an open photo or form (`shut`): the photo is closed, the form is covered until that proof is given, with nothing typed lost. "Saved" stands open for 30 s (what was there before the photo: never), then it is covered the same way, and it does not come back with the next detail.
- **Company or Only me** (`owner` = `company` or the uid). A PAN, Aadhaar, passport, licence or voter card is Only me, also when the kind is changed to one in the form, until Company is chosen for that very one; it is never the usual choice for the next. Moved from one to the other it is written anew under the other key: an owner never changes (rules).
- **Sealed on the device** (`moneySeal`, AES-GCM 256) before Firestore. The keys are the server's (`money_vault_keys`, no rule lets a browser in), handed out by `api/money` `{action:"key"}`; on the phone the key cannot be taken out again, works
  without internet, and goes at every way of being signed out, also from elsewhere (`MoneyApp.shutDetails`). A new phone: sign in. A lost one: change the DTS password. **Limit: somebody with the server's own access has key and data both.** Never delete or change a doc of `money_vault_keys`: everything sealed with it is lost.
- Measured on 40 hard made-up photos (shadow, tilt, blur): 120 lines, 117 right, 2 of them asked about all the same, none wrong without a word. 6 to 15 s in Chromium and 20 to 30 s in WebKit on a laptop that was busy. **Not tried:** real passbooks, cards with raised letters, a real phone.

### The bank's message becomes an entry (2026-12-25, owner's plan part 3)

"Rs.500 debited from A/c XX1234 to RAJU STORES" → the sheet `MessageSheet`: ₹500 to Raju Stores, today; **one tap on what it was for saves it** (what this name was last time stands first), with Undo.
- **Ways in:** shared from the messages app (Android: `money-sw.js` keeps the words in the phone's cache, never in the address → `/money?add=message`); marked words → "Add to DTS Money" (Android app 2.0); the pill "Bank message" in the
  form (reads the clipboard in that tap, and takes it only when it IS a bank's message); pasted into the form or to Nidhi. A plain "petrol 300 cash" sent the same way fills in the form.
- **Read on the phone, sent to nobody**, also when typed to Nidhi (`nidhi.openMessage`). A message with a one-time code is refused and not shown again.
- Which account ends in those digits is asked above the tiles until it was said once (`dts.money.tails`). Cash from a machine is a transfer to Cash. A balance typed that day or later: the form opens, which asks whether it held this.
- **In the book already** (`alreadyIn`: same amount, about the same day): shown first, added only by "Add it anyway". A line of the cash box is never taken for a bank's payment.
- **Never read by itself, on purpose:** in India Google's Play Protect blocks the install of an app from a browser that asks for SMS, notification-listener or accessibility rights. Never put `READ_SMS`, `RECEIVE_SMS`, `BIND_NOTIFICATION_LISTENER_SERVICE` or an
  accessibility service into `android-money/`: the whole app could no longer be installed. An iPhone cannot share into a web app: paste.

### Adding in one look, and finding (2026-12-25 night, owner: "better, more convenient")

- **The form's own number pad** (`NumberPad` + `pad.css`, `np-*`; only where the finger is the pointer, `usePad`): it stands open in the sheet's footer, so categories and accounts stay in sight and the phone's
  keyboard does not cover them. It adds up (`utils/amountSum`: "120+45", also × ), a held back key empties. A field for words puts it away, the amount brings it back; a sheet pulled down puts it away first (`MoneySheet.onPull`).
- **What was typed before is offered** under "What for" and "Paid to" (`utils/moneySuggest.suggestionsFor`, 120 days); one tap fills category, account, name, and the amount when none stands there. Still nothing without a tap. **"In the book today already"** (`sameToday`) is a hint, it stops nobody.
- **Money in / Money out** on the balance open that list (`BalanceHero.onFlow`); any filter or search says its sum above the list (`Sums`). **Search** is in the app's head.
- **A name's own sheet** (`utils/moneyNames`, `NameSheet`; key = `moneyBook.nameKey`): all paid to and got from them, six months, their entries. Opened from an entry's name, from the search (chips) and from Insights ("Paid the most to", "Got the most from").
  An automatic line's name is the part before its last " · "; the placeholder "Client" is nobody.
- **The app has a head on a phone, the web page has none:** what is scrolled to needs `scroll-margin-top` in `app.css` (it lay half behind the head until this night).

### Given and owed, and what Nidhi noticed (2026-12-25 night)

- **Money lent or borrowed is no expense and no income.** It is a `money_transfers` doc whose other end is a person: `"with:<Name>"` (`utils/moneyLent`, name ≤ 35 letters), so accounts move and Profit & Loss does not. The account end may be `"outside"` ("No account": lent
  before the book began, or from nobody's account): it stays out of the ledger and every sum and counts only in the person's standing. **Standings come from the raw transfers** (`standingsOf`), never from the ledger; one person = `nameKey`.
  Tile "Given and owed" → `LentSheet`: who owes, a person's own sheet, "All of it came back", a friendly reminder to copy or open in WhatsApp (the app sends nothing itself). A person's end is never shown as an account.
- **Told to Nidhi** ("Ravi ki 2000 appu ichanu"): draft types `gave` / `got` with a person, never an expense; without a name she asks for it. Her card opens the loan's own form. "Evaru naaku ivvali" = `look_up about: "lent"`: the names are on the card only, Google gets the sums.
- **"Nidhi noticed"** (`utils/moneyNotice`, `nidhi/Noticed`): one card, worked out on the phone (the same payment twice, an account below zero, cash that will not last, a bill that grew, a category that runs away or was held in), with the face that suits (`SmallFace`). Nothing goes to Google.
  Put away = gone for good on this phone, and nothing more that day. Every rule needs enough behind it: a card that cries wolf is not read. Her small face in the bar answers a saving.
- **"Done" on the phone's keyboard only closes the keyboard** (`MoneySheet`, touch only): it used to save half a form.

"Nidhi noticed" also speaks of a loan open for 30 days in which nothing moved for 14 (`lentLong`: the largest one only, again after 30 more days); its tap opens that person, where the reminder text is.

### Quick also with a full book (2026-12-25 night)

Measured with 2,500 entries on a processor slowed six times: the form opens in 0.5 s (was 0.8), closes in 0.2 (0.46), an account in 0.26 (0.46), a letter in the search 0.13 (0.34). **Keep:**
- **Nothing that a sheet writes on `<body>` may be handed down to the page:** `.mn-page { pointer-events: auto }` and `@property --removed-body-scroll-bar-size` (not inherited), both in `money.css`. Without them every element is styled anew at each opening and closing.
- **The list draws 40 rows and grows by itself** (`ActivityList`: 40 more when the end is within 1,200 px of the screen; the "Show more days" button is for a browser without `IntersectionObserver`). Nothing may stand under the list on a phone. A day not drawn yet keeps its place by its number of rows (`ROW`, 66 px).
- The two buttons under the pointer are not drawn where `money.css` hides them (`bare`: the same media words in both). The search follows the typing with `useDeferredValue`.

### Tools and limits (2026-12-25, owner's plan parts 6 and 7)

Tiles under the accounts, in both apps (My details only in DTS Money); each opens a sheet (`MoneyTools`).
- **Budget** (`BudgetSheet`): rupees for a category in one pay month (10th to 9th), the same for all four admins (`money_settings/book`). **Coming up** (`ComingSheet`): the usual bills and reminders of 30 days, and what is left after them; salaries and money still to come in are not in it, and it
  says so. **Collect** (`CollectSheet`): approved sales with a balance, one line for each client, with a friendly message to copy or open in WhatsApp; the app sends nothing itself. **Report** (button beside Download): the period on one A4 page (`reportPaper`, drawn on a canvas so ₹ is right), as PDF;
  no client, person or salary by name. **Search** looks through the whole book, not only the period on the screen.
- **Limits** stop nobody, they only tell: a budget at 80 % and at 100 %, an account below its `lowAt`, a large expense (`big`). The page that sees a limit crossed tells it (only between two states the server has confirmed: `useMoneyRecords.sure`); in the evening `api/money` tells what no open page
  saw. Same event id, so once.
- **Notices:** Sunday evening the week in place of the day; up to three usual bills have a notice each with "Paid, add it" and "Tomorrow" (Android; an iPhone shows no buttons). Which bill was paid waits in the phone's cache, never in the address: any page can write an address, and this one saves an entry. Several answered before the page asks: all wait there, all are added, with one Undo (`payBills`).
  Quiet hours: no sound; an iPhone is given no push then (it rings for every one), the news is in the bell. A web notice cannot have a sound of its own.

### Sounds, touch and small rewards (2026-12-25, owner: "sound effects and satisfying")

- **Sounds and trembles** (`components/money/feel.ts`, `sounds/*.mp3`, 2 to 14 KB each): spent, came in, moved, undone, went wrong, unlocked, the first entry that goes on with a row of days, and the big one when the bank and the app agree. Made anew on 2026-12-25 in the spirit of
  Duolingo (owner; the stamp, coins and bell before were not liked): soft notes of a real marimba and glockenspiel (VSCO 2 CE, CC0) with a drop of water, all in C major, none above about 4 kHz. Entries one after another climb a note each (`stepOf`, within 45 s). The hand feels the
  same notes ("du-dum"): `TREMBLE` follows them in time, so a new sound needs its new tremble. Never copy an app's own sounds. The recipe is outside the repo: `D:/all/nidhi-assets/sounds/make.py`. **Only in DTS Money** (`soundsHere`, called by `MoneyApp`), started by a tap,
  never over Nidhi's voice or an open microphone; Settings → "Sounds and touch" has a switch for each (kept on the phone). `screen.buzz` obeys the second one. An iPhone gives a web page no trembling: that switch is not shown there.
- **Home, from above (2026-12-25, night; owner: "add only what is really used, many features confuse"):** the total → **Today** (`TodayCard`: today's sum, "N days in a row" from `utils/moneyStreak`, the last seven days, what another admin added since this phone last looked (`utils/moneyDays.newFromOthers`, `useNewFromOthers`; put away with "Seen"), the last three entries, and Add again as its last line) → **To do** (one list: the month's check, reminders whose day has come, usual bills; gone when there is nothing) → Nidhi noticed → accounts → the tools as ONE row of signs (`MoneyTools`; how each stands is in its label, a red dot = over) → Activity. **A new thing gets no block of its own here:** it goes into one of these, or it is not built.
- **Read through with fresh eyes (2026-12-25, late night; test `moneyReadThroughDec25`):** a name's key keeps its **vowel signs** (`\p{M}`, in every `nameKey` / `flat`: without it two Telugu names were one person). An entry the
  server has not answered yet is `pending` and stands first in its day (`moneyBook.lastWritten`, the one order inside a day; `createdAtSec` stays 0, the "seen" clock counts with it). "Spent using ATM/Debit card" is an expense, not cash taken out
  (`bankMessage.isCash`). A loan of an **archived account** stays in it when it is corrected. The report says what was **lent or came back** (`MoneyReport.lent`) and what went through accounts archived now (`.archived`), or its accounts and boxes do not add up; a full page draws its lines closer. The eye covers Nidhi's bar too. The pad shows + − × at once.
- **The third reading (2026-12-26):** what is read once for a list or a balance (`moneyAuto.fetchSoldLeads`, `fetchAutoRecords`) comes from the server or not at all (`getDocsFromServer`): the phone's own copy is a part, and "Everybody has paid" was wrong.
  A bank message that is paid and names the next date too is paid (`bankMessage.NEXT_ONE`); a charge or a cash-back counts when it is the only figure (`NEVER_THIS`).
- **Less to look at (2026-12-25, night):** the form shows "+ Other" only behind "More", so "Paid from" stays in sight above the number pad; what is added in the form has **Undo** in its message (`takeBack`; a correction has none); Settings → Notifications is one row
  ("Everything" / "3 of 6") that unfolds the switches (`rings`); the "Hey <name>" bubble comes on one visit only (`herName.heyShown`; teaching stays in her menu); the line just added rolls clear of the message over the buttons (`TodayCard`, `scroll-margin` in `days.css`).
- **Calendar** (`CalendarSheet`, `days.css` `dy-*`): from the Today card, or a tap on one of its seven days. A month with each day's money out, darker = more, a green dot = money in; the chosen day's entries, and "+" to add for that day. Never a scolding for an empty day; a Sunday without an entry neither breaks nor counts in the row.
- **The eye beside the total** (`cover.ts`): every amount on the page is "₹••••", with its sign and "Below zero"; sheets opened on purpose still show theirs. Kept on the phone. A new figure on the page goes through `Rupees` or `useCover()` (`moneyCoverDec25` looks for one that does not).
- A tile's figure rolls when an entry changed it (`AccountTiles`, `data-moved`); a check that agrees to the paisa throws a little paper (`CheckSheet.Tick`). All of it `transform` / `opacity`, none with reduced motion.
- **Measured, not heard:** loudness and length were measured; nobody has listened to them on a phone.

### Nidhi, the AI of the book (2026-12-23, owner)

"Give a picture and a few words, or say it with the mic on; keep the recording with it; I want to talk and discuss with her; a lovely girl, with
feelings." She is a person in the app, not a form: a woman who does not exist (one photo, eight short silent films made from it that melt into each
other), a Telugu voice (three to choose from, `Voices`; or none: she can be read only), and a few tools. Her bar waits at the bottom of the page in both
apps (`NidhiBar`: type, camera, mic; reading down the list it folds into the mic, which goes down into the row of the three buttons (over the list it lay on the amounts), never while an entry waits); a tap opens her room (`NidhiRoom`, its menu
`RoomMenu`). **Without her everything works as before:** no key, no internet, no microphone, her part of the app not loaded: the page and the form do not notice.

**Three ways in, one conversation** (`services/nidhi/nidhi`, one object while the page is open; knows neither React nor Firestore):
- *talk*: the device asks `api/money-ai` for a ONE-TIME key and speaks with Google directly over a WebSocket (`live`, model `gemini-live-1`; her
  instructions and tools are locked into the key). Breaks of the line are picked up again; what is said meanwhile is kept and sent.
- *typed or a picture*: our server asks Google (`nidhiBrain.answer`; the fastest models first, a slow one gets company), she writes back.
- *voice note*: when the line cannot be opened (free talks used up, a poor connection), what is said goes to the server as one recording.
- and with nobody at Google to be reached, a plain sentence ("petrol 500 cash") is read by the app itself (`nidhiAtHand.draftOfWords`), also without internet. **What may be money in or money out ("Ramesh paid 500", "interest 300") is not guessed:** null, and she says how to go on. The same when only a part of an amount was understood (`UNREAD`: "laksha 50 velu", "500 each").
- Her room closed, or another app opened, in the middle of a voice note: `end()`, not `stop()`: it goes to her, and waits as a draft.

**Keep:**
1. **She never saves by saying so.** What she understood is a draft on the screen (`nidhiDrafts`: made safe, what nobody said is dotted). Only `write()`
   writes, and only what is on the screen, after a tap, or a yes said or typed after the drafts were seen (`saveByHer`, `plainly`, `guard`). Account, category and
   day are put right on the card, the rest in the page's form (`onForm`: what is open there is nobody else's to change). Taken off the screen, a row with Undo stays.
2. **Every figure is the book's.** She has to call `look_up` / `find_entries`; the app works it out with the page's own ledger (`nidhiLookup`), shows the card
   and gives her the words. A ₹ figure she writes that she was not given is taken out (`nidhiWords.strangeFigures`). What an account holds after a saving stands on
   the screen; she says it only when asked (others hear it too).
3. **Names stay on the phone.** What Google gets with every talk is `NidhiBrief`: the day, the person's first name, the names of accounts and categories, the
   usual small expenses (only everyday words: `onlyEveryday`). Never a client, a payee, a salary, a list of entries. What somebody says or shows goes to
   Google, of course, and with the free keys Google may use it to improve its products (the owner is told).
4. **A recording or photo belongs to the entry it became** (`source.ts`): each draft has its own sources, a correction adds one, what led to no entry is
   kept with none. The entry is saved at once; the file waits on the phone (IndexedDB `dts-money-nidhi`, `kept.ts`), goes up to Cloudinary when it can,
   also after the app was closed, and is then written on the entry (`voice` / `receiptUrl`). Undone within that time, it never goes up. A file the store refuses (4xx) is passed over, never in the way of the others.
5. She writes exactly as the form does (`useNidhiBook`): same rules, same news (several entries of one breath are one piece of news, `MoneyEvent.count`), same
   keeping without internet; several entries go in one batch, all or none (`moneyBook.addTogether`).
6. **The screens are in English** (owner, 2026-12-24): labels, examples, help, trouble, and the text beside her recorded lines (`lines.ts`: heard in Telugu, read in English). **Only her own answers are Tenglish** (`utils/tenglish`: "మూడు వందల యాభై రూపాయలు" → "₹350"); no Telugu script anywhere on the screen. The caption is what Google's
   ear wrote down and may differ from what she understood: the card and her voice count.
7. Sound starts only inside a tap (`sound.wakeSound`); her own voice coming back into the mic is not taken for the person's (`pcm`); she stops listening the
   moment the room closes, the app locks or goes to the back. While she listens the phone's screen stays on and the app's lock does not fall (`useNidhi.awake`
   sets `<html data-talk>`, `useAppLock` reads it).
8. The talk of today and entries not saved yet are kept on this phone, per person, and are there again after the app was closed; signing out forgets them
   (`forgetNidhi`), after asking when a recording has not gone up yet.
9. Her photo, hellos and recorded lines are `public/dts-money/nidhi/1/…`, her expressions `public/dts-money/feel/1/<id>.mp4`; phones keep them for ever (worker caches `dts-money-nidhi`, `dts-money-feel`), so changed ones get a new
   folder number. The words in `lines.ts` are the words of the recordings. With data saving or reduced motion she is a photo.
10. Her room, her talk and her films are parts of their own, fetched after the page is drawn (`useNidhi` → `engine`). What understands a plain line without internet
   (`nidhiDrafts`, `nidhiLookup`, `tenglish`) is in the page's own file, about 30 KB zipped; `nidhiAtHand` brings it in. Nothing more of hers may join it.
11. Everything saved and nothing more asked, her room closes by itself (`allDone` → `onOver`); the page then says what was saved there, with its Undo
   (`useAfterRoom`), and the line lights up. An entry left unsaved is on her bar ("Tea · ₹350 · Inka save cheyyaledu") until it is saved or dropped.
   **"Stop" is the app's own word, not only hers (2026-12-28, owner: "she says she will be quiet, and the mic stays on"):** `utils/nidhiStop` (`saysStop`, `saysBye`) reads what was heard; an utterance that is nothing but "stop / aapu / chalu / shut down" ends the
   talk 0.7 s later without a word from her ("Mic is off", drafts stay, the room stays open); said into her answer it is judged alone (`heardBefore`); "stop chesina subscription entha" goes on. A goodbye ends it after her answer, also when she forgets `end_talk`.
12. A line that is gone or dead is noticed (offline, or nothing has left the phone for 4 s: `LiveTalk.redial`), and what she had not answered is played or
   written to her again on the next one (`Nidhi.back`). What a finger did to the list wins over a list of hers from before it (`handNo`).
13. Put right after it was saved: she is told to take that saving back first (`putsRight` → `undo_last`), or it stands in the book twice. Without her only plain
   questions about the whole book are answered (`lookupOfWords`): one unknown word, and it is a question for her.

14. What a picture says is not what the person says: told of it aloud, she takes nothing back, drops nothing, notes no reminder and saves nothing until they speak
   (`Nidhi.unheard`). An entry made with one tap goes out by its category when its words may be a name (`SavedLine.heard`).

15. **Her face answers, her mouth does not go with her voice (2026-12-25, owner: "a mouth that just moves is not good to look at").** Two tries at lip-sync (23 and 24 December) were not natural enough; all of that code and its 17 MB are gone (the worker takes them off the phones too).
   **Do not bring a talking mouth back.** She shows one of `FEELINGS` (78 in ten families, `utils/nidhiFeelings`, and her moves, below): the `Director` chooses by what was said ("petrol 500" → nods, "tea 20, auto 150" → counts on her fingers, "poyindi" → ayyo, "client nunchi vachindi" → glad), by what happened
   (saved, a question, a mistake) and by what she does now (listens, thinks, tells), never the same one twice in a row. Each is a short silent film that begins and ends in the same rest pose, so any can follow any; two `<video>` melt into each other (`Face.tsx`).
   `films.ts` `FILMED` is the list of those that exist: a new film = its file + its id there (a test compares the two); one that is not filmed yet is simply not chosen. A browser that plays no film out of its memory gets them by address (`filmRefused`; seen in Playwright's WebKit).
   How they are made and cut to the rest pose: `D:/all/nidhi-assets/expressions` (`look.py`, `cut.py`). Every new one is looked at enlarged, eyes, mouth and hands, before it goes in. With data saving or reduced motion she is the photo.
   - **Her moves (2026-12-28, owner: "hand gestures, body language, walking, dance, fun; she has to be interactive"):** `utils/nidhiMoves` = names and when they suit: asked for ("dance cheyyi", "selfie", "hi-fi ivvu": `ASKED`, only without an amount and nothing sad; she waits up to 12 s for that film),
     beside an expression that says the same (`MORE`), or by herself while nothing goes on (`BETWEEN`). Same films, same folder, same rest pose, same rule: no film, never chosen.
   - **Asked for, she is SEEN (2026-12-28, owner: "she dances and I cannot see it"):** `Director.shows` / `asked` → `Face.onWhole` → `data-shows` on the room: her whole picture for that long, a second dance after the first (`encore`), the empty keyboard goes down; a card's buttons stay on the screen. A trouble note
     (`Cue.trouble`) never takes it away, and with nobody at Google "dance cheyyi" is done by the app itself (`nidhi.alone`). On a short phone she is the small round picture only while a card waits. The films reach from her head to her hips: there are no legs in any of them.
   - **Try every new word in Telugu script, not only typed in English letters:** Google writes "డాన్స్ చేయి", `tenglish` must make "dance" of it (`ENGLISH`), or `ASKED` never sees it. About half of 80 spoken wishes failed so until 2026-12-28 (`nidhiStopDec28`).
   - **They are not all fetched:** a visit brings the expressions and 40 moves, each time others; what is wanted comes first (`films.visitOrder`, `wish`). Over the phone's own internet 32 expressions and at most 12 wishes. A film is about half a megabyte.
16. **Charts** (`charts.tsx`, in the answer's card): pie, bars, days or months, an account's balance as a line; what suits stands first, a tap shows another way, a slice or a day says its own
   figure. `look_up` has `chart` for "show me a pie"; Google gets no more figures for it than before. "Pie chart chupinchu" is understood without her too.
17. **Her name and "Hey <name>"** (`herName`, `HeyRows` in the room's menu, `services/nidhi/wake`, `utils/wakeWord`; the hearing rewritten 2026-12-24): any name of 2 to 14 letters (cleaned again on
   the server, it goes into her instructions). Off until somebody says it three times; the phone keeps numbers of it, compares on the phone, sends nothing. What is compared is what Google's
   small open speech network hears (`Listener`: a row of 96 numbers every 80 ms; `Matcher`: the taught rows laid over the last ones, wherever the word begins), never the bare sound. Each person has
   a limit of their own (`learn`: from three takes, also with noise, against `ordinary.bin`). A quiet room costs nothing; speech about 55 ms of work a second on a busy laptop (WebAssembly).
   - It listens while the page is in front and nothing lies over it, and in her room while no talk is on. A web app gets no microphone in the background, so not from the home screen: that is what the Android app below is for.
   - **The words after the name are kept:** the open microphone itself is handed to the talk (`passMic` → `micFor`), and she says no hello when something was said (`Nidhi.talk(called)`).
   - One microphone at a time (`quietEar`). Numbers of the old way (`v` 1) count as not taught; the bar offers it once (`useHeyOffer`, "Nerpinchu" → the menu at its row).
   - Files `public/dts-money/hey/1` (1.5 MB, fetched when it is switched on; worker cache `dts-money-hey`): kept for ever, a changed one gets folder `2`. Licences in its README.
   - A change of the method or its limit is measured again with many real voices, beside a fan and in running speech, before it goes out (history 2026-12-24).

### "Hey <name>" outside the app: `android-money/` ✅ built and tried on a made phone (2026-12-24); 🟡 never on a real one

A small Android app (`app.vercel.dtsmoney`): the same page in the phone's Chrome (Trusted Web Activity, `/money?in=android`), and beside it a microphone service (`EarService`, with a notification that
stays) that hears her name while the app is closed. iPhones allow no such thing. `cpp/wake.cpp` is `utils/wakeWord` in C++ with the same network (`assets/ear.raw`); `test/check.cpp` must give the numbers of
the page (`golden.bin`). After a change of `wakeWord` or `hey/1`: `MAKE_EAR=1 npx vitest run src/test/androidEarDec24.test.ts`, and the C++ by hand.
- **Teaching stays in the page.** `HeyRows` shows "App close lo unnappudu kuda" only inside that app (`device.inAndroidApp`) and hands name, numbers and a secret word to `HeyActivity` (`heyScreen`). A call opens
  `?ask=call&word=…`; only with that word the microphone goes on by itself (`device.isCall`): any web page can write the address. A new voice that comes in is asked about, never taken silently.
- **A new version, in this order:** a higher `versionCode` (the phones refuse the same one) → push → `.github/workflows/dts-money-android.yml` builds it unsigned and tries it on a made phone (`test/phone.sh`, pictures in the
  artifact `shots`: LOOK at them, a crash was first seen there) → `gh run download <run> -n dts-money` → `python android-money/tools/sign.py <unsigned> <signed> D:/all/keys/dts-money` (own signer, v2 scheme; no Java here)
  → `public/dts-money/app/DTS-Money.apk` → push → `dts-money-android-file.yml` has Google's `apksigner` read that very file, compares its key with `assetlinks.json`, and tries it on a made phone.
  The key (`D:/all/keys/dts-money`) is in no git and on no server; lost = nobody can update the installed app. Pushing a workflow needs a GitHub login with the `workflow` permission (this computer's has it).
- **Nidhi in one tap (2.0, 2026-12-25):** a widget (mic, Expense, Bill photo) and a quick-settings tile; the row "Nidhi on your home screen" (Settings, her menu) opens the app's own screen that places it (`device.homeScreen`); an app older than 2.0, or none, gets the download. An iPhone has no such thing
  for a web app: open the app, one tap on the mic.
- **She comes back by herself (2.2, 2026-12-28; owner: "with the app closed she does not answer").** Cause: after the phone has closed the app, Android starts the service again from the background, where it hears only silence (Android 11 to 13, with "ON" still standing there) or may not
  start at all (14 and later). Now `Back`, a screen nobody sees, starts her from the front, which "Open over other apps" allows; an alarm looks every 15 minutes; ten seconds of nothing but zeros count as deaf (`EarService.DEAF`). **Never start `EarService` straight from a receiver or let a null intent listen.** Without that
  permission only the notification with a tap is left. `test/phone.sh` kills the app and waits for "listens": the app before 2.2 fails there, 2.2 was back after 5 s.
- **The next step stands on her bar (2.3, 2026-12-29; owner: "with the app closed, Hey Nidhi does not come").** It takes the newest Android app, her name taught, and the switch on; all three stood only in the menu and nobody was told which one was missing.
  `components/money/nidhi/outside.ts` says the next one with one button (Download / Teach / Turn on) until all are done; ✕ = quiet for 3 days. The page cannot see whether the switch is on: opened, with no call after a day, it is said once more. **A step the feature needs never stands only in a menu.**
  In the app: swiped away = `Back` looks after 4 s (`onTaskRemoved`), not after 15 min; a phone that silently refuses to open her screen (`CalledActivity.seen`) gets the notification; `HeyActivity` opens the maker's autostart list once by itself, and has a card for Xiaomi's "open while in the background".
- **She answers at once** (`Reply`, one of her recorded hellos per voice), before the page is open and also on a locked phone; the page gets `&said=1` and says no second hello (`Called = "answered"`). What she keeps after that needs the unlocked app, on purpose.
- "Turn on" asks for both permissions one after the other; a phone maker's own autostart list has a card. The app says its number in the address (`&app=5`); an older one gets "Update the Android app" (`device.oldAndroidApp`, `APP_LEAST`): raise it only when an old app does harm.
- **"Tap to turn it on again"** (after a restart) is one tap (2.1, 2026-12-26): `HeyAgain`, not exported, does what the button of `HeyActivity` does. Never put such a word on `HeyActivity`, which any page can open. Off takes only her own three notifications (`EarService.quiet`).
- **Download:** in the browser on Android, from Settings and the room's menu ("App close lo unnappudu kuda", `device.canHaveApp`). The worker never keeps that file. The old browser-installed app may be removed: both share Chrome's storage.
- **The library** (`androidbrowserhelper` 2.8.0) falls over at every opening when `ManageDataLauncherActivity` is not in the manifest. `BootReceiver` says nothing when she listens already: Android may bring "started" minutes late.

**Keys** (`api/money-ai`, `nidhiBrain.KeyRing`): the company's Gemini keys, on the server only. A key's free day holds about 20 spoken talks (per Google project), so
any key may be used up at any moment: the next is asked at once, what was learned is remembered while the server runs, the device names the keys a talk was
just refused with (`skip`), and keeps them for 45 minutes (`engine.refused`): without it a talk began with the day's used-up keys and fell into a voice note. All of them used up: she says so and takes voice notes. A question may be handed to another model in the middle, so tool
calls go out with a neutral thought signature (`sealedFor`).

**Around her.** `AddAgain` (tea, petrol, water: one tap, `moneyHabits`) · `Reminders` ("20th na GST gurthu cheyyi": `notification_state.moneyReminders`, told in the
morning by `api/money`, on the page until done or put off) · `VoicePlayer` (hear what was said, in an entry's details) · the phone's shortcuts Tell Nidhi and
Show Nidhi a bill (`?ask=talk|picture`; no finger has touched the page yet, so she points at the button) · a screenshot shared into the app goes to her.
Layers: the welcome 1 and 2, her room is a sheet (50); messages are raised by `--toast-lift: 140px` above her bar.

**The first time on this phone** (owner: "app lo first time onboarding pettu"): `src/money/tour.ts` (how far it is; loaded always, small) and `Welcome.tsx` (fetched only for
it). Nidhi receives the person, says the three ways to tell her something, then one screen with one button each (`Gate`; `row` = the one other way under it, its
place is always kept, so the button never moves): sign in, the phone's lock, notifications, her voice (the page is fetched behind it); for a book that has not
begun the first balances on her own screen (`StartSheet frame` through `shell.coach.ask`; what is typed there survives the app's lock, since people look it up in
the bank's app); then on the page she points at the mic for the first entry. What the phone has already is not asked again; "Not now" is the page; each line is
heard once; from Settings it can be seen again. Without internet the app opens as always.

### Profit & Loss (this look 2026-12-23, owner: "both pages the same")

Every figure is `computeProfit`'s (also behind the Accounts Dashboard; its salary rule: `people.md` §9.16). `utils/profitView` only asks it for other days or splits its totals:
`daysBefore` / `profitBefore` (a running month against as many FIRST days of the month before; nothing before the first day written down),
`profitMonths` (six pay months), `incomeRows` / `costRows` (they add up to the totals; a typed category that has a computed line's name is "…, typed by
hand"), `stillOpen` (waiting for approval: not counted; money to collect: counted in full), `teamMark` (≥ ₹2 per ₹1 of cost good, ≥ ₹1 just
enough, else low), `profitCsv`. `useProfitRecords` gives nothing until the SERVER answered for all six collections (the browser's own store holds only what other pages read),
and `trouble` when one was refused, after 25 s, or at once without internet: the
page then shows no profit at all rather than a wrong one. No person's salary is shown. The DTS Money app does not have this page.

## 24. BUSINESS RULES

- Counting starts with the first typed balances; nothing before that day is in any balance.
- A cash sale goes to Cash, any other to the sales account; salaries and incentives leave the sales account by themselves. An incentive also
  typed by hand would count twice.
- A sale counts in the accounts on the day the money came, once it is approved; in P&L in full on the day it was sold.
- Transfers are neither income nor expense. A salary is never typed as an expense.
- News of an entry goes to all four admins; it rings only phones with DTS Money. Its figures are never written where the rest of the staff can read.
- A budget or a limit stops no entry; it only tells the four admins. A large expense rings also for who switched off ordinary entries.
- Clients are reminded of approved sales only, and only by a person: the app sends nothing.
- A bank statement never leaves the device.
- A bank's message is read on the phone and saved only by a tap; the same payment is shown, not added twice.
- Bank details, cards and their photos are read on the phone, kept sealed, and never go to Google or Cloudinary. A CVV, PIN, OTP or password is never kept.
- Nidhi saves nothing without a yes, and says no figure that is not the book's. What is said or shown to her goes to Google; names out of the book do not.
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
- **Nidhi:** about 20 spoken talks a day for each Google project with a working key (then voice notes); not tried on a real phone (its echo, its microphone question,
  an iPhone's films); the caption now and then differs from the entry.
- **Not tried with a real person (2026-12-23):** face unlock with a living face and with somebody else's; "Hey <name>" on a real phone in a real room. Measured on recordings
  of 36 people saying other short phrases (2026-12-24): heard 98 of 100 times in quiet or beside a fan, 94 beside a loud one, the weakest voices about 7 of 10; about one false wake in three hours of others
  talking without a pause (English; Telugu not measured). A phrase that sounds much like the name, in the same voice, often wakes her.
- Payment screenshots and the recordings go to Cloudinary (`moneyReceipt`, `nidhi/kept`) as before; browser tests must block every outside address (CLAUDE.md §28).
- Tests: `moneyRandomBooksDec26` (200 made-up books, each entry and balance typed at random, late approvals too: every way of counting must agree; run it after any change of `moneyAccounts`), `moneyBook`, `moneyAccounts`, `moneyAccountChangesDec22`, `moneyStartFromBalanceDec21`, `cashSalesDec22`, `cashSaleFormDec22`, `moneyCheckDec22`,
  `moneyCheckSheetDec22`, `bankStatementDec22`, `statementFileDec22`, `moneyNewsDec22`, `moneyApiDec22`, `moneyOfflineDec22`, `moneyRecordsDec22`, `moneyAppDec22`,
  `moneyInstallDec22`, `appLockDec22`, `moneyThemeDec22`, `moneyAddDec25`, `moneyFindDec25`, `moneyNoticedDec25`, `moneyLentDec26`, `moneyLentPageDec26`, `nidhiLentDec26`, `bankMessageDec25`, `moneyMessageDec25`, `moneyFeelDec25`, `moneyStreakDec25`, `moneyLimitsDec25`, `moneyToolsDec25`, `moneyDetailsDec25`, `moneyDetailsScreenDec25`, `coverCvvDec25`, `nidhiDetailsDec25`, `moneyLinksDec22`, `moneyScreenDec22`, `moneyTypedBalanceDec23`, `moneySheetsDec23`,
  `moneyShellDec23`, `moneyWorkerDec23` (the worker in a sandbox), `moneyAccountTilesDec24`, `faceLockDec23`, `appPinDec24`, `moneyFixesDec24`, `incomeExpenses*`, `profitViewDec23`, `profitAnalytics`; Nidhi: `nidhi*` (`nidhiWorld` = the made-up book
  and line they share; `nidhiFeelingsDec25`, `nidhiMovesDec28`, `nidhiStopDec28`, `nidhiChartsDec23`, `nidhiWakeDec23`, `nidhiCalledDec24`, `nidhiOutsideDec24`, `androidEarDec24`), `moneyTourDec23`.
