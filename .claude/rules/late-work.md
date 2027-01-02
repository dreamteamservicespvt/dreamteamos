---
paths:
  - "api/late-work.ts"
  - "src/utils/{lateWork,lateWorkDay,clientHold,serviceJob}.ts"
  - "src/services/{lateWork,clientHold}.ts"
  - "src/pages/shared/LateWork.tsx"
  - "src/components/work/{ClientHoldControls,ClientMessageDialog,AssignServiceDialog,ServiceJobView,DeadlineChip,ExtendPromiseButton}.tsx"
  - "src/test/lateWork*"
---

# Late work: counts, warnings, penalty absents, waiting for a client — DTS-OS module context

> Part of the project context (CLAUDE.md → Context map). Keep it current per CLAUDE.md §30 step 8; the source code wins.

## 9.27 Late Work (2026-12-24) ✅

**Why (owner):** ads past 24 hours, websites past the promised days, social media months not posted week by week. The system
counts, the same for everyone, so nobody has to scold anybody.

**The rules** (`utils/lateWork`, pure and free of imports: the server and the browser both run it):
- Late = not handed in by the time **promised on the sale** (`order.promise` / `job.promise`). No default of its own.
- **Every late India day is one count** per person and kind of work: `ad` (ads and posters), `website`, `social`, `other`, `handout`
  (work given out late). **3 warnings, then each count is an absent**, at most one absent a day. Counts start again with the pay period
  (10th → 9th). Never stored as "warning" / "absent": `strikeLevels` works it out from the counts that stand.
- Not counted: Sundays, holidays, days marked leave / half leave / comp off, work due before `LATE_START_DAY` (2026-12-25).
  **Trial until `LATE_TRIAL_LAST_DAY` (2026-12-31)**: counts show, nothing is marked.
- **Fairness** (`memberDueMs`): a job given out late leaves at least half the promised time (that late day is the giver's); a job sent back
  leaves 24 h. A member's OWN "extend once" does not move their count (`countedDueMs`); anyone else's does.
- An unassigned order past its time counts for the only Team Lead; with several, the tech admin is told and nobody is counted.
- **Social media** (`smmLateOn`): the month is four weeks (days 29–31 in week 4, paused days not lived); by each week's end that
  week's share of posters and ads must be posted, and every day an ad could run needs its report the next day (not once the recorded ad
  money is spent). A piece waiting for the client's yes is nobody's. Weeks over before the start are forgiven. A month's job card is judged
  only by its month.
- A Team Lead login linked to a personal account is counted on the personal account.

**The daily check** `api/late-work.ts` (GET; crons 03:00, 09:00, 13:00 UTC = 08:30, 14:30, 18:30 IST, within the hour). Counts the days
since `app_settings/late_work.doneDay` (at most 7 back), creates `late_strikes/{uid}_{type}_{day}` (`create`: a second run changes nothing), brings
attendance in line (`planPenaltyMarks` → `penalty_absent`, `before` = what the day said), bells and pushes the person, one line a day to
the tech admin and leaders, "due soon" (9 h; 24 h for work promised in days), and a morning reminder of clients who hold work. A leave
or holiday entered later takes that day's count away. `runLateWork(db, now)` is what the tests drive.

**The upload reminder** (2027-01-02, `utils/driveReminder`, `api/_uploadReminder`, run by the same clock at 08:30 and 18:30, apart from the
late-work switch): one `drive_upload` bell and push per active member with finished jobs of the last 45 days that are not marked "It's
uploaded" (`needsDriveUpload`; a test holds the two rules together), until they are. The portfolio's admin page sends the same by hand
(`drive_remind_<uid>_<day>_admin`).

**Waiting for client** (`utils/clientHold`, `services/clientHold`, `ClientHoldControls` beside the `DeadlineChip`): the person doing the
work, a leader or an admin stops the clock (`clientHold` on the order and a copy on its open jobs). Leaders are told and have the client's
message (`clientHoldMessage`, in English) with Copy / WhatsApp. "Client replied" moves `promise.dueAt` by exactly the
wait (`heldMs`, `clientHolds[]`); a leader may say the client was not the reason (no time back). Handing in ends the wait.

**The page** `/late-work` (`pages/shared/LateWork`; tech member, team leader, tech admin; never switched off for a leader): My own (give a
reason), Team (Remove / Put it back), Waiting for client (orders, jobs without a sale, months waiting for approval). The tech admin has
the switch; off = days pass uncounted and are never looked back at. **Who forgives:** Team Lead and Tech Admin, never oneself nor the linked
account (`canDecideCount` + the Firestore rule). Changing a PA by hand on Team Attendance forgives that day's counts (`removeCountsOfDay`).

**Attendance:** `penalty_absent`, "PA", paid like an absent (`payrollEngine` tally `penaltyAbsent`; `people.md` §9.13).

**Service jobs** (`utils/serviceJob`): a website, a logo or any catalogue service that is not an ad, poster or month used to be handed out
as a "promotional" ad job. Orders → Assign now opens `AssignServiceDialog` (choose a member; "This sale is a video" opens the ad form), the
job keeps its real category, and My Work opens `ServiceJobView` (brief, deadline, Mark complete): no clips, Flow credits or Drive step,
and not in Recent Ads.

## 24. BUSINESS RULES
Everything above is the owner's (2026-12-24): one count per late day, three warnings, then absent; the client's delay is never the team's; Team Lead
and Tech Admin may forgive.

## 27. RISKS
- Not tried with real logins. Tested by `lateWork*Dec24` tests and the real app in a browser on made-up data.
- The check trusts the times on the records: "Waiting for client" is the member's word until a leader refuses it, and an ad day counts as run
  only when its report is filled in.
- From the security review of 2026-12-24, known and accepted for now: `canHoldForClient` / `canRefuseHold` are checked by the screens, not by the service or the Firestore rules, so a staff login
  that writes to Firestore directly could move a promise or mark its own day a leave (the coarse rules, G2–G4); `api/late-work` runs without `CRON_SECRET` like the other crons (a second run changes nothing).
- A penalty that cuts pay has legal limits in India; the owner was told to ask their CA.
- For services with no preset the sale form opens on "custom", 1 day: sales must type the days really promised.
