# HANDOFF: WhatsApp offers for the sales logins (started 2026-12-26)

> **Step 1 APPROVED by the owner on 2026-12-26: build it.** Same API number as Rebuild (no new number); the owner gets Rebuild
> removed and says when. Until then: real sending LOCKED, only GET calls to Meta, our replies webhook NOT connected, Rebuild untouched.
> Test template words and logo are our own placeholders. Live needs a key of a DTS app: the pasted one belongs to the Rebuild app.
> The three salespeople's WhatsApp numbers are NOT written in the repository: the owner's laptop keeps them in Claude's own memory (whatsapp-offers-task).

## Goal
A "WhatsApp" section inside DTS-OS, sales logins only (no separate phone app). A salesperson picks a template, sees the
preview, presses Send, and it goes to HER OWN sold clients through the WhatsApp Cloud API. She follows up from her own
WhatsApp (Kusuma, Sai Durga and Pavani each have a WhatsApp login, no SIM for normal calls).

## Owner's decisions
- Each salesperson: own clients, own template. Nobody sees another's clients or replies.
- NO normal phone-call button in a template. Clients reach the salesperson on WhatsApp only.
- "I'm interested" (quick reply) -> the app answers with a "Chat with <name>" button (wa.me of her WhatsApp). WhatsApp
  calling on the API number stays OFF: those calls would reach the API number, not the salesperson, and it is shared.
- Template words: the owner has an idea and gives them later. "Stop offers" button: discuss after development.
- Screens in simple English. Chat with the owner in Tenglish.
- Section 2 (unconverted leads: photo of the book -> numbers -> template) comes AFTER section 1.
- Rebuild Fitness (live client) and School OS use the same API today. Disturb nothing; both are removed later.
- Our data must not reach Rebuild, and theirs must not reach us.

## Facts read from Meta on 2026-12-26 (GET only, nothing changed)
- One number, verified name "Dream Team Services", quality GREEN, 10,000 clients a day (shared by all numbers of the company),
  billing INR, no logo uploaded, calling not set. The webhook of the number goes to the Rebuild app.
- The account is subscribed by two apps: "Rebuild Fitness" and "Dream Team Posting".
- Replies and delivery reports of a number go to the apps subscribed to it. So on the SHARED number Rebuild's server can also
  receive ours: full separation needs a second number in the same account, or Rebuild removed first. The owner was told.
- A wa.me link is reported as refused in a template's URL button; it is fine in a normal reply inside 24 hours.
- Marketing message in India: about Rs 0.86 + GST. Video header: MP4 (H.264 + AAC), 16 MB.

## Hard rules for the build
- Never POST to the shared number's or account's settings (webhook, subscribed_apps, calling, profile) without the owner's yes.
- The sending number comes from env, so changing it needs no code. Keys only in Vercel env, never in git. The Firebase key
  pasted with them belongs to Rebuild: never use it here.
- Real sending stays locked until the owner says live; before that only to test numbers.
- The webhook keeps only events of our number for messages WE sent; everything else is dropped, not stored.

## Done (2026-12-26)
Section 1 is built and tested with made-up data; see `.claude/rules/sales.md` §9.28 and §25. No key is in Vercel, no rule published, nothing changed at Meta, no message sent.

Later the same day: the page looks like WhatsApp Web (owner's wish). The owner also asked to take the send lock off, on the condition that neither side's data reaches the other. On the shared number that cannot be promised (see the facts above),
so the lock stays until Rebuild is off the number or a second number is there.

Then the typing bar (owner's wish): + brings the ready messages, the rest is "Type a message" (`WaComposer`, server action `text`, only within 24 hours of the client's answer; `sales.md` §9.28). The ready messages (New Year, Sankranti, promotional video) go from her own WhatsApp while the number is locked.
The owner wants the team to follow up from 5 pm on 2026-12-26, through the API as soon as it is connected. Asked on 2026-12-26: may messages go from the shared number although Rebuild's server can receive a copy of the clients' answers?
The owner asked for a sample message to one client (LiveTeck). Not sent: the lock is on and the samples are not approved by Meta. It needs an approved template first.

The limits on own words (her client, rating, 200 a day) are committed but NOT pushed: push them before `WHATSAPP_LIVE=on`.

## Remaining, in order (nothing before the owner says "Rebuild is off", or gives a new number)
1. Rebuild and School OS off the number (the number and the account themselves are NOT deleted). Tell the owner: from that minute their WhatsApp messages stop.
2. A DTS app's own access key and app secret; set the `WHATSAPP_*` variables in Vercel (names: `backend-security.md` §21). The keys pasted in the chat should be changed.
   Decide with the owner: any staff login can write `orders` (rules gap G2–G4), so a forged sale could reach any number, up to the daily limit. Closing it means `orders` written or approved by the server, or a limit per member.
3. Publish the `wa_.*` rule (`docs/firestore-rules.md`, Firebase CLI as manaclgs@gmail.com).
4. Logo on the number; the owner's three templates, named `dts_…`, sent to Meta for approval; body {{1}} = client, {{2}} = salesperson; quick reply "I'm interested".
5. Sales admin → WhatsApp Offers: the three numbers (from memory, see the top), video links, messages.
6. Connect the webhook to `https://dreamteamos.vercel.app/api/whatsapp`; `WHATSAPP_LIVE=on`; one message to the owner's phone, press the button, see the reply; then small groups.
7. Discuss "Stop offers"; then section 2 (photo of the book). Delete this file when done.
