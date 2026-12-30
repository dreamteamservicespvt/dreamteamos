# Firestore rules — the whole block

Paste this into **Firebase console → Firestore Database → Rules → Publish**. It replaces whatever
is there now.

> **Read this first.** As of writing, this database answers **unauthenticated reads**: anyone with
> the web API key — which is public, and has to be, it ships in the browser bundle — can read
> `employee_profiles` and get every employee's PAN, Aadhaar, home address and salary. These rules
> are what close that. Nothing in the app depends on the database staying open; it has been built
> and tested against these rules.

## The four public surfaces, and why each is safe

Everything else requires a signed-in account.

| Surface | Reads | Why it can be public |
|---|---|---|
| `/c/{chatId}` — client chat | `order_chats/{id}`, `company_settings/main` | The link **is** the credential: `chatId` is a 20-character Firestore auto-id (of the *order* for sold work, of the assignment for jobs created directly — see `utils/orderChatId`), and `/api/order-chat` exchanges it for a token scoped by an `orderChat` claim to that one room. A room opens with the **sale**, before anyone is assigned; `/api/order-chat` refuses to mint a token for one until `clientReady` is set, so that early window stays the team's own. Same model as an unlisted document link, and the exposure is one customer's own conversation about their own order. There is deliberately no code to type — see the header of `api/order-chat.ts`. The guest token is a signed-in identity, so `company_settings` is readable too: it holds the company's public face — the address and phone number already printed on every invoice that customer has been sent — and the chat reads the phone number as the fallback for "ask about another ad". |
| `/verify/{uid}` — ID card QR | `public_badges/{uid}` | Holds only what is already printed on the card in the scanner's hand: name, employee ID, designation, department, photo, joining date, active. **Never** the HR record. |
| `/id/{EMPLOYEE_ID}-{CODE}` — the new ID card (2026-12-30) | `public_id_cards/{EMPLOYEE_ID}-{CODE}` | Everything printed on the card and nothing else, for the person an admin has published. **It includes the person's phone and emergency number, by the owner's decision.** The address in the QR **is** the credential: IDs run in order (DTS-TECH-001, 002 …), so ten random letters and numbers follow them (about 50 bits). The ID alone opens nothing and gives no hint, the list is closed to strangers, and the code stands in no field, log or page title. |
| `/join/{inviteId}` — hiring | via `/api/onboarding` | The candidate has no account yet; the serverless endpoint checks their code. The collection itself stays closed. |

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    // ── Helpers ────────────────────────────────────────────────────────────────────────────────
    function signedIn()  { return request.auth != null; }
    // A client-chat guest carries an `orderChat` claim; a real account never does.
    function isStaff()   { return signedIn() && !('orderChat' in request.auth.token); }
    function role()      { return get(/databases/$(database)/documents/users/$(request.auth.uid)).data.role; }
    function isAdmin()   { return isStaff() && role() in ['main_admin', 'tech_admin', 'sales_admin']; }
    function isManager() { return isStaff() && role() in ['main_admin', 'tech_admin', 'sales_admin', 'tech_team_leader']; }

    // ── The employment record: PAN, Aadhaar, address, salary ───────────────────────────────────
    // The single most sensitive collection here. The employee and their managers, nobody else.
    match /employee_profiles/{uid} {
      allow read:  if isStaff() && (request.auth.uid == uid || isManager());
      allow write: if isStaff() && (request.auth.uid == uid || isAdmin());
    }

    // ── What an ID card's QR resolves to ───────────────────────────────────────────────────────
    // World-readable ON PURPOSE, and the only reason employee_profiles above can be closed. It
    // holds a copy of the card's own face and nothing else — see services/publicBadge.ts, where
    // the field list is fixed and tested.
    match /public_badges/{uid} {
      allow read:  if true;
      allow write: if isStaff();
    }

    // ── The new ID card (2026-12-30), what the QR on its back opens ─────────────────────────
    // Everything printed on the card, the two phone numbers too: the owner's decision. The document's id is
    // <EMPLOYEE_ID>-<CODE>: whoever has the whole address may read that one card, and the ten random letters keep
    // everybody else from walking through the numbers. Admins may ask for the list; a member only for their own card
    // (their profile finds it by uid, since they do not know the code). Only the fields of utils/publicIdCard get in.
    // `public_id_cards` stands in the catch-all's list too, or any staff could write it.
    match /public_id_cards/{cardId} {
      function text(v, max) { return v is string && v.size() > 0 && v.size() <= max; }
      function validCard(d) {
        return d.keys().hasOnly(['uid', 'employeeId', 'name', 'role', 'photoUrl', 'joiningDate', 'phone', 'emergencyPhone',
                                 'city', 'active', 'lastWorkingDay', 'updatedAt'])
          && d.employeeId is string && d.employeeId.matches('^DTS-((TECH|BD)-)?[0-9]{3,5}$')
          && cardId.matches('^' + d.employeeId + '-[A-HJKMNP-Z2-9]{10}$')
          && text(d.uid, 128) && text(d.name, 60) && text(d.role, 60) && text(d.city, 40)
          && text(d.photoUrl, 500) && d.photoUrl.matches('https://.*')
          && d.joiningDate.matches('^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
          && d.phone.matches('^[0-9]{10}$') && d.emergencyPhone.matches('^[0-9]{10}$')
          && d.active is bool && (d.lastWorkingDay == null || d.lastWorkingDay.matches('^[0-9]{4}-[0-9]{2}-[0-9]{2}$'));
      }
      allow get:            if true;
      allow list:           if isAdmin() || (isStaff() && resource.data.uid == request.auth.uid);
      allow delete:         if isAdmin();
      allow create, update: if isAdmin() && validCard(request.resource.data);
    }

    // ── Readable passwords, HR letters, company marks ──────────────────────────────────────────
    // Admins read; a person also saves their own when they change it (services/memberCredentials). Kept out of the
    // catch-all since 2026-12-16, so this rule is real.
    match /member_credentials/{uid} {
      allow read:  if isAdmin();
      allow write: if isAdmin() || (isStaff() && request.auth.uid == uid);
    }

    match /hr_documents/{docId} {
      allow read:   if isStaff() && (resource.data.memberId == request.auth.uid || isManager());
      allow create: if isAdmin();
      // The employee signs their own copy; nobody edits a letter after it has been issued.
      allow update: if isStaff() && (resource.data.memberId == request.auth.uid || isAdmin());
      allow delete: if isAdmin();
    }

    // Company identity and the marks that sign its letters — address, GSTIN, MSME, logo, the CEO's
    // and CTO's signatures, the stamp. Everyone signed in reads them, because every letterhead,
    // ID card and payslip in the app renders from this one document. Only admins set them: a write
    // here changes the signature on every document the company issues from that moment on.
    match /company_settings/{docId} {
      allow read:  if signedIn();
      allow write: if isAdmin();
    }

    // The document reference series — DTS/OFR/2026/0007. One counter document per year.
    // Readable by staff so an admin can see where a series has got to; written only by admins,
    // because rewinding a counter makes two letters share a reference.
    match /hr_counters/{year} {
      allow read:  if isStaff();
      allow write: if isAdmin();
    }

    // Hiring invites are reached only through /api/onboarding, which checks the candidate's code.
    match /onboarding_invites/{id} { allow read, write: if isAdmin(); }

    // ── Cinematic ad projects ──────────────────────────────────────────────────────────────────
    // A project holds the client's brief, the story and every generated prompt. Staff only, and
    // a member reaches only their own projects; managers can open any of them to pick up work.
    match /cinematic_projects/{projectId} {
      allow read:   if isStaff() && (resource.data.createdBy == request.auth.uid || isManager());
      allow create: if isStaff() && request.resource.data.createdBy == request.auth.uid;
      allow update: if isStaff() && (resource.data.createdBy == request.auth.uid || isManager());
      allow delete: if isStaff() && (resource.data.createdBy == request.auth.uid || isAdmin());
    }

    // ── The client order chat ──────────────────────────────────────────────────────────────────
    match /order_chats/{chatId} {
      function isGuestOfThisChat() {
        return signedIn() && request.auth.token.orderChat == chatId;
      }

      allow read:   if isStaff() || isGuestOfThisChat();
      allow create: if isStaff();
      allow delete: if isStaff();
      // A guest may only touch presence, unread counters, the last-message preview and their own
      // review of the finished ad — never the access code, the status, or who is in the room.
      //
      // `clientReview` is the customer's own verdict on their own order, and it is here rather
      // than behind the API so the review lands even when the serverless function is unreachable.
      // The server mirrors it outward to the order and the client record (api/order-chat.ts):
      // a guest can write this one document and nothing else. `activeAt` (2026-10-18 audit): the client's presence
      // heartbeat (orderChat.setOrderChatPresence) writes it with activeUsers; without it every presence update was
      // refused, so the client was pushed every message while reading the chat.
      allow update: if isStaff() || (
        isGuestOfThisChat() &&
        request.resource.data.diff(resource.data).affectedKeys()
          .hasOnly(['activeUsers', 'activeAt', 'unreadCounts', 'lastMessage', 'lastMessageAt', 'lastMessageBy',
                    'clientReview'])
      );

      match /messages/{messageId} {
        function guest() { return signedIn() && request.auth.token.orderChat == chatId; }
        // One extra read, on guest writes only, so a delivered chat cannot be reopened from a
        // browser console. Staff writes skip it, so ordinary messaging costs nothing.
        function chatIsOpen() {
          return get(/databases/$(database)/documents/order_chats/$(chatId)).data.status == 'open';
        }

        allow read:   if isStaff() || guest();
        allow create: if isStaff() || (guest() && request.resource.data.senderId == 'client' && chatIsOpen());
        allow update: if isStaff() || (guest() && resource.data.senderId == 'client');
        allow delete: if false;
      }
    }

    // ── Calls ──────────────────────────────────────────────────────────────────────────────────
    // A client's call rings the assigned member through the same collection the team already uses.
    match /calls/{callId} {
      function isGuest()  { return signedIn() && 'orderChat' in request.auth.token; }
      function isParty()  {
        return signedIn() && (
          request.auth.uid == resource.data.callerId || request.auth.uid == resource.data.receiverId
        );
      }

      allow read:   if signedIn();
      allow create: if signedIn() && (!isGuest() || request.resource.data.callerId == request.auth.uid);
      allow update, delete: if signedIn() && (!isGuest() || isParty());

      match /{candidateCollection}/{candidateId} {
        allow read, write: if signedIn();
      }
    }

    // ── Social Media Management ────────────────────────────────────────────────────────────────
    // A sold month's plan, its ads and its money (`smm_campaigns/{orderId}`), and the message
    // wording the team keeps (`smm_templates`). Staff-only, deliberately: unlike a client chat,
    // NOTHING here is ever shown to the customer directly. They are sent a message that was built
    // from it — the monthly report, the day's ad figures — and the message is what they see. There
    // is no guest surface, so there is no guest rule, and the catch-all below is the whole of it.
    //
    // Scoping is done by the queries, not by the rules: a member reads
    // `where('watchers','array-contains',uid)` and an admin reads the active set. That is a quota
    // decision (see services/smm), not a security boundary — every one of these documents is
    // readable by any signed-in member of staff, the same as orders and work assignments.
    //
    // 2026-10-03 — no new collection and no rule change. A month gained optional fields
    // (`clipsPerVideo`, `pageLinks`, `renewalOf`, `monthNumber`, `setupAt/ByName/ByUid`, `history`,
    // `carriedOut`), a sale item `enteredBy`, a job `smmCampaignId`. NOTE for any future tightening:
    // "Add SMM sale" lets the tech admin / team leader write a sale onto a SALESPERSON's lead (and
    // `adminAssignNumber` creates that lead), and a salesperson's renewal sale creates the tech
    // team's jobs. A rule restricting `leads` or `work_assignments` writes to their owner would
    // break both — those paths would need a server function first.
    //
    // 2026-10-03 (later) — still no rule change. A month can be `origin: "no_sale"` (a client served
    // before sales were recorded in the app): an auto id, no order, amount 0, `soldBy` = the
    // salesperson. Its team's jobs share one `order_chats/{campaignId}` room (no `orderId` on it;
    // `api/order-chat` already skips the orders mirror when a room has none).
    //
    // 2026-10-05 — still no rule change. A month that ended without a renewal decision is "on hold"
    // and stays `active` — a `history` month too when nothing follows it (it used to be filed
    // `completed`). The first overseer to open the board writes the one-time record
    // `app_settings/smm_history_hold` and puts such months back to `active`; both go through the
    // catch-all below (staff). Add SMM sale reads the number's months with
    // `where('clientPhoneId','==',…)` (single-field index), as the "already has a month" check does.
    //
    // 2026-10-08 — no rule change. A sale and its order are now written in ONE transaction from the
    // salesperson's (or sales admin's) browser — services/sales: `leads` + `orders`; deleting a sale nobody
    // has started also deletes its `order_chats` room and `smm_campaigns` month and the tech side's
    // `notifications` it rang (`order_new_*`, `smm_new_*`); editing a sale the tech team has started also writes
    // its `work_assignments` job and sends `sale_edited` notifications. A rule limiting any of these to their
    // owner would make sales fail to save, edit or delete — those paths would need a server function first.
    //
    // 2026-10-08 (later) — no rule change. Social Media → Attendance (the Social Media Team Lead's TODAY board)
    // reads today's `daily_checkins`, `attendance`, `holidays` and pending `leave_requests` company-wide, and the
    // lead's "Edit team" writes `app_settings/smm_team` ({added[], removed[]}, arrayUnion / arrayRemove) — the
    // lead is a tech member, so both go through the staff catch-all below. A rule limiting attendance reads to the
    // member themself, or `app_settings` writes to admins, would empty the board / stop Edit team.
    //
    // 2026-10-12 — the FIRST rule of its own for `smm_campaigns` (kept out of the catch-all below). The owner
    // made the Social Media Team Lead (`smmLeader` on a tech member) VIEW-ONLY: she reads every month and
    // everyone's work on it, and on a month somebody else works she changes nothing; she never adds, restores
    // or deletes a month. On a month she IS on she works like any member — `watchers` always lists the month's
    // salesperson and every seat (utils/smmPlan.smmWatchers, written with every team change). The app asks the
    // same question before every write (services/smm `assertMayChangeMonth` / `assertMayManageMonths`), so a
    // refusal here only meets a write that went round the screens. Every OTHER role keeps exactly what the
    // catch-all gave it — the sales flows above create, edit and delete months from the salesperson's browser.
    // A lead who is also a Tech Team Leader or an admin keeps her role's full rights. Cost: one `users` read
    // per month write (none per read). Her "Edit team" (`app_settings/smm_team`) stays hers (owner, same day).
    function isViewOnlySmmLead() {
      let me = get(/databases/$(database)/documents/users/$(request.auth.uid)).data;
      return me.get('smmLeader', false) == true
        && !(me.get('role', '') in ['main_admin', 'tech_admin', 'sales_admin', 'tech_team_leader']);
    }
    match /smm_campaigns/{monthId} {
      allow read:           if isStaff();
      allow create, delete: if isStaff() && !isViewOnlySmmLead();
      allow update:         if isStaff() && (!isViewOnlySmmLead()
                              || request.auth.uid in resource.data.get('watchers', [])
                              || resource.data.get('soldBy', '') == request.auth.uid);
    }

    // ── AI Accounts: Flow accounts, their passwords, the credit ledger, paid logins ─────────────
    // (types/aiAccounts.) Passwords live in their own collections so a list never carries them, and
    // only the people who use an account — and the tech managers — can read one. The catch-all below
    // does NOT reach these collections (Firestore ORs every matching rule, so a catch-all that matched
    // them would open them to every member of staff — see the note on it).
    function isTechManager() { return isStaff() && role() in ['main_admin', 'tech_admin', 'tech_team_leader']; }

    match /flow_accounts/{id} {
      // A member lists `where('visibleTo','array-contains',uid)`; a manager lists their team.
      // `resource == null`: adding an account reads its (new) id inside the transaction first — a member must be able to
      // learn an id is free (2026-10-18 audit: without it no tech member could add a Flow account). A taken id still
      // goes through the update rule below.
      allow read:   if isStaff() && (resource == null || isTechManager() || request.auth.uid in resource.data.visibleTo);
      allow create: if isStaff() && request.resource.data.addedBy == request.auth.uid;
      // The holder's credit entries move its running total; the adder/owner may correct its details.
      allow update: if isStaff() && (isTechManager() || request.auth.uid in resource.data.visibleTo);
      allow delete: if isTechManager();
    }
    match /flow_account_secrets/{id} {
      function account() { return getAfter(/databases/$(database)/documents/flow_accounts/$(id)); }
      allow read:  if isStaff() && (isTechManager() || request.auth.uid in get(/databases/$(database)/documents/flow_accounts/$(id)).data.visibleTo);
      // Written in the same transaction as the account (getAfter sees it), or by someone who uses it.
      allow write: if isStaff() && (isTechManager() || request.auth.uid in account().data.visibleTo);
    }
    match /flow_usage/{id} {
      allow read:   if isStaff() && (isTechManager() || resource.data.userId == request.auth.uid);
      allow create: if isStaff() && request.resource.data.userId == request.auth.uid;
      allow update, delete: if isStaff() && (isTechManager() || resource.data.userId == request.auth.uid);
    }
    match /paid_accounts/{id} {
      allow read:  if isStaff() && (isTechManager() || request.auth.uid in resource.data.assignedTo);
      allow write: if isTechManager();
    }
    match /paid_account_secrets/{id} {
      allow read:  if isStaff() && (isTechManager() || request.auth.uid in get(/databases/$(database)/documents/paid_accounts/$(id)).data.assignedTo);
      allow write: if isTechManager();
    }
    // 2026-10-10 — Gemini API keys (types/aiAccounts `GeminiApiKey`): the key made in each Flow account, one
    // document per account (same id), apart from the account like its password. Who (owner, 2026-10-10): the
    // tech admin reads every key — the API keys tab lists `where('teamAdminId','==',X)` — and otherwise only the
    // people the account is shown to (`visibleTo`) read, add or replace its key. A team leader does NOT read
    // other people's keys; the account's `apiKey` summary (status, never the key) is all their list shows.
    // Deleting a Flow account (any tech manager) deletes its key in the same batch, so delete is theirs too.
    // A new account's key is created in the SAME transaction as the account ("Add a Flow account" asks for it),
    // so create/update read the account with getAfter — get() would see no account yet and refuse the member.
    function isKeyAdmin() { return isStaff() && role() in ['main_admin', 'tech_admin']; }
    match /gemini_api_keys/{id} {
      function keyAccount() { return get(/databases/$(database)/documents/flow_accounts/$(id)); }
      function keyAccountAfter() { return getAfter(/databases/$(database)/documents/flow_accounts/$(id)); }
      allow read:           if isKeyAdmin() || (isStaff() && request.auth.uid in keyAccount().data.visibleTo);
      allow create, update: if isKeyAdmin() || (isStaff() && request.auth.uid in keyAccountAfter().data.visibleTo);
      allow delete:         if isTechManager() || (isStaff() && request.auth.uid in keyAccount().data.visibleTo);
    }

    // ── Invoices (2026-10-08) ──────────────────────────────────────────────────────────────────
    // Who (owner, 2026-10-08): salespeople and the Main / Tech / Sales / Accounts Admin always; a
    // Tech Team Leader only while `invoice_settings/access.teamLeadersEnabled` is true; a tech member
    // never. A member reads their own invoices (`where ownerId ==`); the four admins read them all.
    // Numbers (`DTS/26-27/0001`) are handed out in ONE transaction by services/invoices.generateInvoice:
    // the year's counter only ever goes up, the number register can only be CREATED (never deleted),
    // and an invoice can only take a number that is in the register in the same commit — and can never
    // change or lose it afterwards. A generated invoice can be deleted (owner, 2026-10-08) only in the
    // same commit that marks its register entry deleted (who, when, customer, total): the number stays
    // used and is never given to another invoice.
    function invoiceAdmin() { return isStaff() && role() in ['main_admin', 'tech_admin', 'sales_admin', 'accounts_admin']; }
    function leaderInvoicesOn() {
      return get(/databases/$(database)/documents/invoice_settings/access).data.get('teamLeadersEnabled', false) == true;
    }
    function canUseInvoices() {
      return isStaff() && (role() in ['main_admin', 'tech_admin', 'sales_admin', 'accounts_admin', 'sales_member']
        || (role() == 'tech_team_leader' && leaderInvoicesOn()));
    }
    function registered(number) {
      return existsAfter(/databases/$(database)/documents/invoice_numbers/$(number.replace('/', '-')));
    }

    match /invoices/{invoiceId} {
      // `resource == null`: a new invoice's id is listened to (and read inside the numbering
      // transaction) before it exists — there is nothing in it to leak, and refusing it would make
      // every new invoice look "denied".
      allow read:   if canUseInvoices() && (resource == null || resource.data.ownerId == request.auth.uid || invoiceAdmin());
      allow create: if canUseInvoices() && request.resource.data.ownerId == request.auth.uid
                    && (request.resource.data.number == null || registered(request.resource.data.number));
      allow update: if canUseInvoices() && (resource.data.ownerId == request.auth.uid || invoiceAdmin())
                    && request.resource.data.ownerId == resource.data.ownerId
                    && ((resource.data.number == null
                          && (request.resource.data.number == null || registered(request.resource.data.number)))
                        || (resource.data.number != null && request.resource.data.number == resource.data.number));
      allow delete: if canUseInvoices() && (resource.data.ownerId == request.auth.uid || invoiceAdmin())
                    && (resource.data.number == null
                        || getAfter(/databases/$(database)/documents/invoice_numbers/$(resource.data.number.replace('/', '-'))).data.get('deleted', false) == true);
    }
    match /invoice_counters/{fy} {
      allow read:   if canUseInvoices();
      allow create: if canUseInvoices() && request.resource.data.seq is int && request.resource.data.seq >= 1;
      allow update: if canUseInvoices() && request.resource.data.seq is int && request.resource.data.seq > resource.data.seq;
      allow delete: if false;
    }
    match /invoice_numbers/{key} {
      allow read:   if canUseInvoices();
      allow create: if canUseInvoices() && request.resource.data.byUid == request.auth.uid
                    && existsAfter(/databases/$(database)/documents/invoices/$(request.resource.data.invoiceId));
      // Two changes are allowed: recording that its invoice was deleted, in the delete's own commit; and
      // (2026-10-15) its invoice's new `issueDate`, written in the SAME transaction as the invoice by
      // `services/invoices.saveIssuedContent` after the date passed the series check (its number's
      // financial year, not before the earlier number's date nor after the later one's). Neighbouring
      // numbers read this `issueDate`, so without the second branch a date change of an issued invoice
      // would be refused ("permission") once published.
      allow update: if canUseInvoices()
                    && ((request.resource.data.diff(resource.data).affectedKeys()
                           .hasOnly(['deleted', 'deletedAt', 'deletedByUid', 'deletedByName', 'customerName', 'grandTotal'])
                         && request.resource.data.deleted == true
                         && request.resource.data.deletedByUid == request.auth.uid
                         && !existsAfter(/databases/$(database)/documents/invoices/$(resource.data.invoiceId)))
                        || (request.resource.data.diff(resource.data).affectedKeys().hasOnly(['issueDate'])
                         && request.resource.data.issueDate is string
                         && (get(/databases/$(database)/documents/invoices/$(resource.data.invoiceId)).data.ownerId == request.auth.uid
                             || invoiceAdmin())
                         && getAfter(/databases/$(database)/documents/invoices/$(resource.data.invoiceId)).data.issueDate
                              == request.resource.data.issueDate));
      allow delete: if false;
    }
    // The switch belongs to the Tech Admin and the Main Admin; the defaults (bank account, terms) to the
    // four admins — a changed bank account on every new invoice is a fraud, not a typo.
    match /invoice_settings/{docId} {
      allow read:  if isStaff();
      allow write: if (docId == 'access' && isStaff() && role() in ['main_admin', 'tech_admin'])
                   || (docId == 'defaults' && invoiceAdmin());
    }

    // ── Where a person cleared their bell to (2026-10-13) ──────────────────────────────────────
    // `notification_state/{uid}` = `{ clearedUpTo, clearedAt }`: "Clear all" hides every notification at
    // or before that point (services/notificationInbox). Only the person's own browser reads or writes
    // it. `notifications` itself stays under the catch-all: a sale, a sweep or the server writes rows
    // for other people, and a salesperson deleting a sale deletes the tech side's "new order" bells.
    // Since 2026-10-13 the person also writes `dismissed` / `dismissedAt` / `markedUnreadAt` on their own
    // rows, and once a day the first app opened deletes EVERYBODY's rows older than 90 days
    // (services/notificationCleanup, claimed in `app_settings/notification_cleanup`). A future
    // `notifications` rule must keep that delete, e.g.
    //   allow delete: if isStaff() && resource.data.createdAt < request.time - duration.value(90, 'd');
    match /notification_state/{uid} {
      allow read, write: if isStaff() && request.auth.uid == uid;
    }

    // ── SMM Delivery Control: a person's answers on alerts that are not their own pieces (2026-10-15) ──
    // `smm_alert_state/{uid}` = `{ answers: { <subject>: { kind on_it/escalate/remind/called/whatsapp, at ms,
    // byName, note } }, updatedAt }` (services/smmDelivery.answerAlert). The Social Media Team Lead is view-only
    // on months she is not on, so her "I'm on it" / "Escalate" / "Remind" cannot be written onto the month — they
    // go here, and so do an admin's, a salesperson's and a marketer's. Only the person WRITES their own document;
    // the supervisor on an overseer's screen READS every one (a lead's Escalate brings the admins in at once), and
    // so does the server checker (Admin SDK). The `notifications` the server checker writes (`smm_urgent` /
    // `smm_notice`, doc id = the alert's once key) are Admin SDK writes too, so the catch-all is untouched.
    match /smm_alert_state/{uid} {
      allow read:  if isStaff() && (request.auth.uid == uid
                     || role() in ['main_admin', 'tech_admin', 'sales_admin', 'tech_team_leader']
                     || get(/databases/$(database)/documents/users/$(request.auth.uid)).data.smmLeader == true);
      allow write: if isStaff() && request.auth.uid == uid;
    }

    // ── The app's company-wide settings documents (`app_settings/{docId}`, 2026-10-15) ───────────
    // Every document here was under the catch-all (staff read and write): the Social Media Team Lead's
    // "Edit team" (`smm_team`), the once-a-day notification clean-up claim (`notification_cleanup`, any
    // app), the overseers' one-time hold record (`smm_history_hold`), the clients back-fill, the ad
    // languages and the Flow account numbers — each written from whoever's browser does the job, so they
    // stay open to staff exactly as before. The one exception is SMM Delivery Control's switch and
    // numbers (`smm_delivery`, services/smmDeliverySettings): only the tech admin and the main admin
    // change it — turning it off stops every weekly plan and alert (the owner's decision 14). The server
    // checker writes its heartbeat (`lastRunAt`) with the Admin SDK, which rules do not apply to.
    // `late_work` (2026-12-24) is the late-work system's switch and the last day it counted: the same two.
    // `app_settings` is kept out of the catch-all below so this rule is the whole story.
    match /app_settings/{docId} {
      allow read:  if isStaff();
      allow write: if isStaff() && (!(docId in ['smm_delivery', 'late_work', 'daily_streak']) || role() in ['main_admin', 'tech_admin']);
    }

    // ── DREAM TEAM AI Development OS (`devos_*`, 2026-10-18) ──────────────────────────────────────
    // EVERY Dev OS write is the server's (`api/devos`, Admin SDK — rules do not apply to it): answers are
    // graded, XP, mastery, streaks and ranks are moved there, so no browser writes any `devos_*` document and
    // nobody can award themselves a rank. A person READS their own record live — `devos_users/{uid}` and its
    // tasks, sessions (the items as shown, never a key), attempts, xp, rank_events and achievements. Their
    // seen index, exposures and evidence are the server's alone. Every staff member reads the season boards
    // (approved fields only — a person who hid themselves is not on them), the league rounds, the team missions
    // and the policy. The questions (`devos_questions`, answer keys sealed with AES-GCM besides), the bank,
    // seasons' raw scores, jobs, audit, reports, corrections, snapshots, health and runs have no rule: denied.
    // The admins' Control Center reads them through `api/devos`, which checks the role on the server.
    match /devos_users/{uid} {
      allow read: if isStaff() && request.auth.uid == uid;
      match /{sub}/{docId} {
        allow read: if isStaff() && request.auth.uid == uid
                    && sub in ['tasks', 'sessions', 'attempts', 'xp', 'rank_events', 'achievements'];
      }
    }
    match /devos_boards/{seasonId}    { allow read: if isStaff(); }
    match /devos_leagues/{roundId}    { allow read: if isStaff(); }
    match /devos_missions/{missionId} { allow read: if isStaff(); }
    match /devos_config/{docId}       { allow read: if isStaff(); }

    // ── Everything else the app runs on ────────────────────────────────────────────────────────
    // Staff-only, which is what it always should have been. Nothing outside this file needs it.
    //
    // ⚠ Firestore ORs every rule that matches a path. A plain `match /{document=**}` also matches
    // every collection above it, and its `isStaff()` then grants what their own rules refuse. The
    // collections listed here are kept out of it so their own rules are the whole story. (The older
    // restricted collections — employee_profiles, member_credentials, hr_documents,
    // onboarding_invites, cinematic_projects — are still reached by it today; adding them to this
    // list is the change that makes their rules real, and should be tested against each HR screen.)
    // Every `devos_*` collection is kept out by its prefix (2026-10-18), so a new Dev OS collection is
    // denied to browsers until it gets a rule of its own above.
    // 2026-10-19 — `number_requests` (a member asks a colleague for a number) stays under this catch-all: the
    // requester creates it, the holder or the sales admin decides it, and the approval's transaction writes the
    // two members' `leads` and the `numberLocks` doc from that person's browser. Who may decide is checked in the
    // app (utils/numberRequest.mayDecideNumberRequest) — a UI rule, like most here.
    // ── Daily Operations + AI Influencers & Products (2026-12-05) ─────────────────────────────────
    // The tech team only, inside its own team (teamAdminUid = the tech admin's uid = a member's createdBy).
    function techRole()  { return isStaff() && role() in ['tech_admin', 'tech_member', 'tech_team_leader']; }
    function myTeam()    { return role() == 'tech_admin' ? request.auth.uid
                                 : get(/databases/$(database)/documents/users/$(request.auth.uid)).data.createdBy; }
    function techLead()  { return role() in ['tech_admin', 'tech_team_leader']; }
    match /daily_ops/{id} {
      // Your own day, written only under your own id; read by you and your team's leader / admin.
      // Since 2026-12-23 also the personal account a Team Lead login is linked to: one person, one plan. Such a day is
      // looked up before it exists, so its missing document may be read too.
      function linkedTo(uid) {
        return role() == 'tech_team_leader'
          && get(/databases/$(database)/documents/users/$(request.auth.uid)).data.get('personalUid', '') == uid;
      }
      function mineOrLinked(uid) { return uid == request.auth.uid || linkedTo(uid); }
      allow read:  if techRole() && (resource == null || resource.data.uid == request.auth.uid
        || (techLead() && resource.data.teamAdminUid == myTeam()));
      allow create, update: if techRole() && mineOrLinked(request.resource.data.uid)
        && id == request.resource.data.uid + '_' + request.resource.data.date
        && request.resource.data.teamAdminUid == myTeam()
        && stamped('plannedAt') && stamped('reportSubmittedAt');
      // The streak goes by these two (2026-12-30): left as they were, or this moment; never a time somebody chose.
      function stamped(field) {
        return request.resource.data.get(field, null) == (resource == null ? null : resource.data.get(field, null))
          || request.resource.data.get(field, null) == request.time;
      }
    }
    // ── Daily streak (2026-12-30): written by the server only (`api/daily-streak`), read by the whole tech team ──
    match /discipline_streaks/{uid} {
      allow read: if techRole() && (resource == null || resource.data.teamAdminUid == myTeam());
    }
    match /discipline_certificates/{id} {
      allow read: if techRole() && (resource == null || resource.data.teamAdminUid == myTeam());
    }
    // Reasons for works not completed: the person (or the Tech Lead login linked to them) and the leaders of the team.
    match /discipline_reasons/{id} {
      allow read: if techRole() && (resource == null || resource.data.uid == request.auth.uid
        || (techLead() && resource.data.teamAdminUid == myTeam()));
    }
    match /ai_influencers/{id} {
      allow read:   if techRole() && resource.data.teamAdminUid == myTeam();
      allow create: if techRole() && request.resource.data.createdByUid == request.auth.uid
        && request.resource.data.teamAdminUid == myTeam();
      // The creator or a leader edits; anyone in the team may add a stats reading (only `accounts` / `updatedAt` change).
      allow update: if techRole() && resource.data.teamAdminUid == myTeam()
        && request.resource.data.teamAdminUid == resource.data.teamAdminUid
        && request.resource.data.createdByUid == resource.data.createdByUid
        && (techLead() || resource.data.createdByUid == request.auth.uid
            || request.resource.data.diff(resource.data).affectedKeys().hasOnly(['accounts', 'updatedAt']));
      allow delete: if techRole() && resource.data.teamAdminUid == myTeam()
        && (techLead() || resource.data.createdByUid == request.auth.uid);
    }
    match /ai_influencer_secrets/{id} {
      // Passwords: only the influencer's creator, or a leader / the admin of its team.
      function parent() { return get(/databases/$(database)/documents/ai_influencers/$(id)).data; }
      allow read, write: if techRole() && (
        (exists(/databases/$(database)/documents/ai_influencers/$(id))
          && parent().teamAdminUid == myTeam() && (techLead() || parent().createdByUid == request.auth.uid)));
    }
    match /ai_products/{id} {
      allow read:   if techRole() && resource.data.teamAdminUid == myTeam();
      allow create: if techRole() && request.resource.data.createdByUid == request.auth.uid
        && request.resource.data.teamAdminUid == myTeam();
      allow update, delete: if techRole() && resource.data.teamAdminUid == myTeam()
        && (techLead() || resource.data.createdByUid == request.auth.uid)
        && (request.method == 'delete' || request.resource.data.createdByUid == resource.data.createdByUid);
    }

    // ── Salary records and team-leader menu switches (2026-12-16) ──────────────────────────────────
    // A Tech Team Leader switched to "Only attendance" (a `menuAccess` list without the token) reads no payment
    // record but their own. No list = a leader from before the switches: full view, as utils/leaderMenu says.
    function me() { return get(/databases/$(database)/documents/users/$(request.auth.uid)).data; }
    function payHidden() {
      return me().role == 'tech_team_leader' && ('menuAccess' in me())
        && !('pay:attendance-salary' in me().menuAccess);
    }
    function payrollAdmin() { return role() in ['main_admin', 'tech_admin', 'sales_admin', 'accounts_admin']; }
    match /payroll_lines/{lineId} {
      // `resource == null`: an unpaid period, listened to by the member whose line it would be.
      allow read:  if isStaff() && (
                        (resource == null && lineId.matches('.*_' + request.auth.uid))
                        || (resource != null && resource.data.memberId == request.auth.uid)
                        || payrollAdmin()
                        || (role() == 'tech_team_leader' && !payHidden()));
      allow write: if isStaff() && !payHidden();
    }
    // `menuAccess` decides what a leader sees, so only the tech admin sets or changes it. A role is changed by an
    // admin and never your own, and nobody deletes their own record (delete + re-create would drop the list).
    match /users/{uid} {
      function changed() { return request.resource.data.diff(resource.data).affectedKeys(); }
      allow read:   if isStaff();
      // `personalUid` / `leadUid` link one person's two logins (2026-12-23): attendance is recorded across the link.
      allow create: if isStaff() && (!request.resource.data.keys().hasAny(['menuAccess', 'personalUid', 'leadUid']) || role() == 'tech_admin');
      allow update: if isStaff()
        && (!changed().hasAny(['menuAccess', 'personalUid', 'leadUid']) || role() == 'tech_admin')
        && (!changed().hasAny(['role']) || (uid != request.auth.uid && role() in ['main_admin', 'tech_admin', 'sales_admin']));
      allow delete: if isStaff() && uid != request.auth.uid;
    }

    // The other records of what a person was paid: a leader without the pay view reaches only their own.
    match /salary_receipts/{id} {
      allow read:  if isStaff() && (!payHidden() || resource.data.userId == request.auth.uid);
      allow write: if isStaff() && !payHidden();
    }
    match /commission_settlements/{id} {
      allow read:  if isStaff() && (!payHidden() || resource.data.memberId == request.auth.uid);
      allow write: if isStaff() && !payHidden();
    }
    match /settlement_requests/{id} {
      allow read:  if isStaff() && (!payHidden() || resource.data.memberId == request.auth.uid);
      allow write: if isStaff() && !payHidden();
    }

    // ── The money book (2026-12-19, Income & Expenses) ──
    // Read by the four screens that show it: Profit & Loss (main / tech / sales admin), the Accounts Dashboard and
    // Income & Expenses (accounts admin), the main admin's Accounts. Written by the four admins (2026-12-21),
    // with the same checks as utils/moneyBook.validateMoneyEntry (the future-date check stays in the app: the rules
    // have no India day). A "Salary" expense is refused (Payroll's payments are P&L's salary cost) unless the entry
    // already had that category (an older one being corrected).
    function moneyReader() { return isAdmin() || (isStaff() && role() == 'accounts_admin'); }
    function moneyWriter() { return isStaff() && role() in ['main_admin', 'tech_admin', 'sales_admin', 'accounts_admin']; }
    function validMoney(d) {
      return d.date is string && d.date.matches('^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
        && d.amount is number && d.amount > 0 && d.amount <= 100000000
        && d.category is string && d.category.size() > 0 && d.category.size() <= 60
        && d.description is string && d.description.size() > 0 && d.description.size() <= 200
        && (d.get('party', null) == null || (d.party is string && d.party.size() <= 100))
        && (d.get('accountId', null) == null || (d.accountId is string && d.accountId.size() <= 40))
        && (d.get('receiptUrl', null) == null || (d.receiptUrl is string && d.receiptUrl.size() <= 600 && d.receiptUrl.matches('^https://.*')));
    }
    function validAccount(d) {
      return d.name is string && d.name.size() > 0 && d.name.size() <= 40
        && d.kind in ['bank', 'personal', 'cash']
        && d.openingBalance is number && d.openingBalance >= -100000000000 && d.openingBalance <= 100000000000
        && d.openingDate is string && d.openingDate.matches('^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
        && d.get('salesLand', false) is bool && d.get('archived', false) is bool;
    }
    function validTransfer(d) {
      return d.date is string && d.date.matches('^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
        && d.amount is number && d.amount > 0 && d.amount <= 100000000
        && d.fromId is string && d.fromId.size() > 0 && d.fromId.size() <= 40
        && d.toId is string && d.toId.size() > 0 && d.toId.size() <= 40 && d.fromId != d.toId
        && (d.get('note', null) == null || (d.note is string && d.note.size() <= 200));
    }
    function isSalary(d) { return d.category.lower().matches('^salar(y|ies)$'); }
    match /expenses/{id} {
      allow read:   if moneyReader();
      allow create: if moneyWriter() && validMoney(request.resource.data)
                    && request.resource.data.addedBy == request.auth.uid && !isSalary(request.resource.data);
      allow update: if moneyWriter() && validMoney(request.resource.data)
                    && request.resource.data.get('addedBy', null) == resource.data.get('addedBy', null)
                    && (!isSalary(request.resource.data) || request.resource.data.category == resource.data.get('category', ''));
      allow delete: if moneyWriter();
    }
    // Where the money is (2026-12-21): the accounts (archived, never deleted) and the transfers between them.
    match /money_accounts/{id} {
      allow read:   if moneyReader();
      allow create: if moneyWriter() && validAccount(request.resource.data);
      allow update: if moneyWriter() && validAccount(request.resource.data);
      allow delete: if false;
    }
    match /money_transfers/{id} {
      allow read:   if moneyReader();
      allow create: if moneyWriter() && validTransfer(request.resource.data) && request.resource.data.addedBy == request.auth.uid;
      allow update: if moneyWriter() && validTransfer(request.resource.data)
                    && request.resource.data.get('addedBy', null) == resource.data.get('addedBy', null);
      allow delete: if moneyWriter();
    }
    match /other_income/{id} {
      allow read:   if moneyReader();
      allow create: if moneyWriter() && validMoney(request.resource.data) && request.resource.data.addedBy == request.auth.uid;
      allow update: if moneyWriter() && validMoney(request.resource.data)
                    && request.resource.data.get('addedBy', null) == resource.data.get('addedBy', null);
      allow delete: if moneyWriter();
    }

    // ── "My details" of DTS Money (2026-12-25): bank accounts, cards, PAN, addresses ────────────
    // Sealed on the device before they come here (`utils/moneySeal`). `owner` = 'company' (the four money admins)
    // or the uid of the one person; it never changes, or a private one could be made everybody's.
    // The keys are in `money_vault_keys`: no rule here lets anybody near it, only the server (`api/money`).
    function ownDetails(owner) { return moneyWriter() && (owner == 'company' || owner == request.auth.uid); }
    function validSealed(d) {
      return d.owner is string && d.iv is string && d.iv.size() == 16 && d.data is string && d.data.size() > 0 && d.data.size() <= 1000000
        && d.keys().hasOnly(['owner', 'v', 'iv', 'data', 'by', 'at', 'of']);
    }
    match /money_details/{id} {
      allow read:   if ownDetails(resource.data.owner);
      allow create: if ownDetails(request.resource.data.owner) && validSealed(request.resource.data) && request.resource.data.by == request.auth.uid;
      allow update: if ownDetails(resource.data.owner) && request.resource.data.owner == resource.data.owner
                    && validSealed(request.resource.data) && request.resource.data.by == request.auth.uid;
      allow delete: if ownDetails(resource.data.owner);
    }
    // The photos of a detail (`of` = its id), sealed the same way. Never changed, only added and deleted.
    match /money_detail_photos/{id} {
      allow read:   if ownDetails(resource.data.owner);
      allow create: if ownDetails(request.resource.data.owner) && validSealed(request.resource.data) && request.resource.data.by == request.auth.uid;
      allow delete: if ownDetails(resource.data.owner);
    }

    // The limits the money admins set (`money_settings/book`, 2026-12-25): a budget for a category, and from what amount an expense is a large one.
    match /money_settings/{id} {
      allow read:   if moneyReader();
      allow create, update: if moneyWriter() && id == 'book' && request.resource.data.keys().hasOnly(['budgets', 'big'])
                    && request.resource.data.get('budgets', {}) is map && request.resource.data.get('budgets', {}).size() <= 60
                    && (request.resource.data.get('big', null) == null || request.resource.data.big is number);
      allow delete: if false;
    }

    // ── Late-work counts (`late_strikes/{uid}_{type}_{day}`, 2026-12-24) ─────────────────────────
    // A count can cost a day's pay, so nobody's browser makes or deletes one: only the server's daily check
    // (`api/late-work`, Admin SDK). A person reads their own; leaders and tech admins read the team's. A leader
    // or an admin may only take one away or put it back (`removed`), never on their own record; the person
    // may only write their reason.
    match /late_strikes/{id} {
      function mineToo(uid) {
        return uid == request.auth.uid
          || get(/databases/$(database)/documents/users/$(request.auth.uid)).data.get('personalUid', '') == uid;
      }
      function touched() { return request.resource.data.diff(resource.data).affectedKeys(); }
      allow read:   if isStaff() && (resource.data.uid == request.auth.uid
                      || role() in ['main_admin', 'tech_admin', 'tech_team_leader']);
      allow update: if isStaff() && (
        (role() in ['main_admin', 'tech_admin', 'tech_team_leader'] && !mineToo(resource.data.uid) && touched().hasOnly(['removed']))
        || (mineToo(resource.data.uid) && touched().hasOnly(['reason', 'reasonAt'])));
    }

    match /{collection}/{document=**} {
      allow read, write: if isStaff() && !(collection in [
        'flow_accounts', 'flow_account_secrets', 'flow_usage', 'paid_accounts', 'paid_account_secrets', 'gemini_api_keys',
        'invoices', 'invoice_counters', 'invoice_numbers', 'invoice_settings',
        'smm_campaigns', 'notification_state', 'app_settings', 'smm_alert_state',
        'late_strikes', 'daily_ops', 'discipline_streaks', 'discipline_reasons', 'discipline_certificates', 'ai_influencers', 'ai_influencer_secrets', 'ai_products',
        'users', 'payroll_lines', 'expenses', 'other_income', 'money_accounts', 'money_transfers',
        'money_details', 'money_detail_photos', 'money_vault_keys', 'money_settings',
        'member_credentials', 'onboarding_invites', 'salary_receipts', 'commission_settlements', 'settlement_requests',
        'public_id_cards'
      ]) && !collection.matches('devos_.*')
        // WhatsApp offers (2026-12-26): wa_messages, wa_replies, wa_members, wa_seen, wa_days. Clients' numbers and answers; only api/whatsapp reads or writes them.
        && !collection.matches('wa_.*');
    }
  }
}
```

## After publishing, check these ten things

1. Open an ID card and scan its QR (or visit `/verify/<uid>` signed out) — it must say **Verified
   employee**. If it says "could not be verified", press **Republish all badges** in
   Settings → ID card verification.
2. Open a client chat link in a private window. It must allow notifications, then open straight
   into the conversation with nothing typed. Send a message, and check it arrives on the member's
   side.
3. Sign in as a member and open **My details** — their own KYC must still load.
4. Sign in as an admin, open **HR & Documents**, and issue one letter. It must come back with a
   reference like `DTS/OFR/2026/0001` — if the reference is missing, `hr_counters` is being
   refused and the rule above did not publish.
5. Confirm an outsider is locked out. Every one of these returns **200 today**:

   ```sh
   KEY=<web-api-key>
   for c in employee_profiles hr_documents company_settings hr_counters member_credentials \
            flow_account_secrets paid_account_secrets gemini_api_keys; do
     printf '%s -> ' "$c"
     curl -s -o /dev/null -w '%{http_code}\n' \
       "https://firestore.googleapis.com/v1/projects/dts-manager/databases/(default)/documents/$c?key=$KEY&pageSize=1"
   done
   ```

   After publishing, every line must read **403**. Anything still reading 200 is a collection these
   rules missed.
6. AI Accounts: sign in as a tech member and open **My AI Accounts** — their own Flow accounts list
   and **Show** reveals a password. Then sign in as a different member: that account must not be
   listed at all. The tech admin and a team leader see every account on **AI Accounts**. On an account
   card, **Add API key** saves a key; the tech admin's **API keys** tab lists it, and a team leader's
   **AI Accounts** has no API keys tab and shows other people's keys only as "Working" / "Not working".
7. Invoices: sign in as a salesperson, make an invoice and press **Generate invoice** — it must come
   back numbered `DTS/26-27/000N` (if it says "permission", `invoice_counters` / `invoice_numbers`
   did not publish). A second salesperson must not see it in **Invoices**; the Accounts Admin must.
   With the switch off (Tech Admin → Settings → Invoice Builder), a team leader opening `/invoices`
   sees "isn't turned on for you", and a tech member is sent away by the route guard. Then Edit that
   generated invoice, change its date to another day of the same financial year and Save changes — it
   must save (2026-10-15; "permission" means the `invoice_numbers` `issueDate` branch did not publish).
8. Social Media (2026-10-12): sign in as the Social Media Team Lead. On `/smm` every month is listed; a
   month somebody else works says **View only** at the top and offers no edit, delete or send buttons. On
   a month she is on, change a post's stage — it must save. A salesperson must still record an SMM sale
   (its month appears), and the tech admin must still set a month up and delete one — if any of these
   says "permission", the `smm_campaigns` rule did not publish as written.
9. SMM Delivery Control (2026-10-15): as the tech admin open Social Media → ✨ Delivery Control → Settings and
   switch Preview → Live → Preview (it must save; "permission" = the `app_settings` rule). In Live, sign in as the
   Social Media Team Lead, open an alert's sheet or the full screen and press **I'm on it** — it must save
   (`smm_alert_state`); then as the tech admin open Delivery Control — the page must load without a "permission"
   error (it reads everybody's `smm_alert_state`).
10. Development OS (2026-10-18): sign in as a tech member, open **Development OS** and answer one question —
    Home, Skills and History must load and update (their own `devos_users` record). Open **Arena** — the boards
    and the league must load (`devos_boards` / `devos_leagues`). Then, in the browser console of that session,
    `firebase.firestore().doc('devos_users/<another uid>').get()` (or the curl check above with
    `devos_questions`) must be refused. As the main admin, open **Development OS → Control Center** — the
    Overview and People tabs load through `/api/devos`, not the rules.

## Status

**Published 2026-12-30 (afternoon IST), in the Firebase console as manaclgs@gmail.com:** the daily streak part only, added to the rules that were live (published 13:35 the same day, already with `public_id_cards`): `discipline_streaks`, `discipline_certificates`, `discipline_reasons`, their three names in the catch-all's list, `stamped` on `daily_ops`, `daily_streak` in `app_settings`. The same rules as above, some written on one line. 33 emulator checks passed; anonymous reads → 403; not tried with real logins.

**NOT PUBLISHED YET (written 2026-12-30):** `public_id_cards` (the new ID card) and its entry in the catch-all's list. Until it is published, `/id/...` says "The card did not open", admins cannot publish a card, and everybody keeps the old card; nothing else changes. Checked on the local Firestore emulator (65 of 65: one card by its whole address yes, by the ID alone no; the list for admins only, a member's own card for that member; only the three admin roles write; a wrong code, wrong or extra fields refused; `public_badges` as before).

**Published 2026-12-26 (16:02 IST), by the Firebase CLI as manaclgs@gmail.com (live compared with this file first: only this line differed; anonymous `wa_messages`, `wa_members`, `orders` → 403; not tried with real logins):** the `wa_.*` exclusion in the catch-all (WhatsApp offers: server only).

**Published 2026-12-25 (evening IST), by the Firebase CLI as manaclgs@gmail.com (only this added to the block published at midday; compiled, released; anonymous `money_settings`, `money_details`, `money_accounts`, `orders` → 403; not tried with real logins or the emulator):** `money_settings` (the document `book`: read and written by the money admins, never deleted).

**Published 2026-12-25 (midday IST), by the Firebase CLI as manaclgs@gmail.com (compiled, released; anonymous reads of the three → 403; not tried with real logins or the emulator):** `money_details` and
`money_detail_photos` (the company's for the four money admins, a person's own for that person alone; the owner never changes; only the sealed shape is taken) and `money_vault_keys` (no browser at all, server only).

**Published 2026-12-24 (afternoon IST), by the Firebase CLI as manaclgs@gmail.com (live compared with this file first: the same; compiled, released; anonymous `late_strikes`, `orders`, `app_settings` → 403; not tried with real logins or the emulator):** `late_strikes` and the `late_work` switch.

**Published 2026-12-23 (18:05 IST), by the Firebase CLI as manaclgs@gmail.com (compiled, released; anonymous `users`, `daily_ops`, `daily_checkins`, `payroll_lines` → 403, `public_badges` → 200; not tried with real logins):** `daily_ops` (a team leader may also write the plan of the
personal account they are linked to; a day that does not exist yet may be read) and `users` (`personalUid` / `leadUid` are set only by the tech admin). 34 emulator
cases passed. The app that is live now works the same under these rules. Without them a linked lead's Daily Operations plan is refused; everything else works.

**2026-12-23, nothing to publish:** `notification_state/{uid}` now also holds the person's money news (with amounts) and the phones of the DTS Money
app (`utils/moneyNews.BELL`). The published rule already keeps that document to its person; the server writes it with the Admin SDK.

**Published 2026-12-21 (night), by the Firebase CLI as manaclgs@gmail.com (compiled, released):** `money_accounts` (read / write by the four admins, `validAccount`, never deleted), `money_transfers` (`validTransfer`, addedBy kept) and `accountId` / `receiptUrl` on `expenses` / `other_income`. 105 emulator cases passed. Re-publish the same way: extract the block above to a scratch `firestore.rules`, `firebase deploy --only firestore:rules --project dts-manager --account manaclgs@gmail.com`.

**Republished 2026-12-21 (later):** the tech and sales admin can now WRITE `expenses` / `other_income` too (`moneyWriter` = main, tech, sales, accounts admin); 65 emulator cases passed; anonymous -> 403.

**Published 2026-12-21** (Firebase CLI, the block above exactly; compiled and released): `expenses` / `other_income` (the money
book) — read by the main, tech, sales and accounts admin, written only by the main and accounts admin, fields checked as in
`utils/moneyBook`. 63 emulator cases passed (every role read / create / update / delete, bad amount / date / category /
description / party, other person's `addedBy`, "Salary" refused on an expense but an older Salary entry can be corrected,
anonymous). Checked from outside: anonymous `expenses`, `other_income`, `users` -> 403, `public_badges` -> 200; the live
site's bundle carries the `/main-admin/money` and `/accounts/money` routes. Not tried with real logins.

**Republished 2026-12-16** (Firebase CLI, the block above): payment records and team-leader menu switches. A leader on
"Only attendance" reads no `payroll_lines` but their own; a payment record is otherwise read by its member and the four
admins only; `menuAccess` is set by the tech admin only; a role is changed by an admin, never one's own; nobody deletes
their own `users` record. 52 emulator cases passed (the previous rules failed 18 of them). Checked from outside:
anonymous `users`, `payroll_lines` → 403, `public_badges` → 200. Not tried with real logins.
**Still open:** salary inside `users` (`salary`, `payHistory`), `employee_profiles` (CTC), `salary_receipts`,
HR letters, agreements and `cinematic_projects` are readable by any staff account.
**Later the same day:** `member_credentials` and `onboarding_invites` (stored passwords) are admins only (a person still
saves their own password), and `salary_receipts`, `commission_settlements`, `settlement_requests` are closed to a leader
without the pay view. Emulator: 80 cases passed.

**Republished 2026-12-05** with the Daily Operations / AI Influencers rules, by Firebase CLI (`firebase deploy --only firestore:rules --project dts-manager --account manaclgs@gmail.com` from a file holding exactly the block above; compiled and released). Checked from outside: anonymous reads of `daily_ops`, `ai_influencers`, `ai_influencer_secrets`, `ai_products`, `users` → 403, `public_badges` → 200.


**Published on 2026-10-18** (≈10:58 UTC, from the block above, character-for-character; the console had
`allow read, write: if true` until then — anyone could read, write and delete everything). Checked from outside
right after: every collection probed (`employee_profiles`, `member_credentials`, `users`, `leads`, `payroll_lines`,
`orders`, `flow_account_secrets`, `devos_users`, `notifications`, `hr_documents`, `company_settings`,
`gemini_api_keys`) answers an anonymous list with **403**, an anonymous write 403; `public_badges` still lists (200,
by design for `/verify` — the "anyone can list" gap is G8). Public email sign-up was switched OFF the same day
(Authentication → Settings → User actions); the only provider is Email/Password (no Anonymous). The ten app checks
above have NOT been run yet with real logins — do them, and the still-open gaps G2–G11 (DEVELOPMENT-HISTORY
2026-10-18) need a tested rules change. When this file changes, publish it again.

## Nothing else to enable

Custom-token sign-in needs no auth provider turned on — it works from the service account the
Vercel functions already use (`FIREBASE_SERVICE_ACCOUNT_KEY`).
