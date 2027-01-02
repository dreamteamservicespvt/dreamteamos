# HANDOFF: Sankranti message, festival list, not converted (2027-01-02, live)

`sales.md` ("Festival list", "Not converted"). **Left:** (1) the template `dts_sankranti_2027_video_offer` is in Meta's review (made in another chat); once approved it shows by itself, except for a member whose message list a sales admin saved: tick it in Sales admin > WhatsApp Offers. (2) Look once in a real sales login: "500" on the WhatsApp page, Copy list, Add many. Then delete this section.

---

# HANDOFF: Daily Ops fixes 2026-12-31 (pushed)

`orders-work.md` §9.29. Done in code: works saved by id (Anjali's lost work), board places 1..N + note, today's jobs from 10 AM, report review screen.
**Left:** (1) Anjali's 30 Dec day in Firestore (`daily_ops/<uid>_2026-12-30`) still holds the wrong list/time: needs a Firestore console login of project `dts-manager` (none on this laptop) — put her 3 works back, done, `plannedAt` the morning time, then open `/daily-ops?tab=board` once (the 7-day look-back recounts). (2) Check with real logins: a job assigned after 10 AM appears in the member's plan; completing it ticks the work; report Review -> Confirm.

---

# HANDOFF: Daily streak (live since 2026-12-30; rules published the same day)

`orders-work.md` §9.29. Left: with real logins, write one progress update, send one report with a work left, mark its reason from a Tech Lead login, open `/daily-reports` as a Tech Lead and as an admin. Then delete this section.

---

# HANDOFF: WhatsApp offers for the sales logins (started 2026-12-26)

Section 1 is LIVE and SENDING since 2026-12-26 16:19 (`sales.md` §9.28, §25). Last updated 2026-12-28. Code: `main` is live.

**Checked:** 2026-12-28 with the leads part: whole suite, typecheck, build, both browsers with made-up data.
Sent for real from Govardhan's login: New Year to LiveTeck (Meta: delivered), Sankranti to the test phone (app: "Sent"). **Not tried:** the logins of Kusuma, Sai Durga and Pavani.
**Test phone:** `WHATSAPP_TEST_PHONES` in Vercel ("login email:number") shows "Dream Team Test" in that one login. localhost never sends, on purpose.

**Questions put to the owner, no answer yet (do neither without a clear yes):**
- Make the GitHub repository private? It is PUBLIC. In the source: the call server (TURN) login; in the history: an old Gemini key; both need changing even after it is private. On a free Vercel plan, commits by teammates may stop deploying once it is private: check the plan first and one deployment after.
- Create the new Meta app (point 1 below)?
- Govardhan's profile has the same WhatsApp number as Kusuma: whose is it?

GitHub invitations of Satyanarayana2417, govardhan9692 and Srinu-01 are still not accepted (2026-12-28). The clone / pull message for Satyanarayana was given to the owner on 2026-12-26.

What is left, in order:

1. **Answers and delivery ticks in the app.** Needs a new Meta app of Dream Team Services (create it in the owner's Meta account), joined to the WhatsApp account, webhook `https://dreamteamos.vercel.app/api/whatsapp`; then `WHATSAPP_APP_SECRET` and `WHATSAPP_VERIFY_TOKEN` in Vercel and a deployment.
   **DONE 2026-12-29 (webhook part):** Rebuild was our own product, taken back from the client; team said to point its webhook to us. The webhook lived on the LIVE app **"Dream Team Posting"** (id 1150664693886368), not the two "Rebuild Fitness" dev apps; it was `https://dreamteamfit.vercel.app/api/whatsapp/webhook`, now `https://dreamteamos.vercel.app/api/whatsapp`, verified, `messages` subscribed (v26.0). Vercel: `WHATSAPP_APP_SECRET` (Dream Team Posting's secret) + `WHATSAPP_VERIFY_TOKEN` added (Production, typed by the founder), redeployed. Checked: Meta "Test" (messages) -> POST /api/whatsapp 200 at 11:58 (signature OK). Rebuild = dreamteamfit (gym), founder confirmed taken back. Real test 2026-12-29: New Year offer to the test phone 12:03, its "Hello" answer showed in the chat 12:04 with read ticks, a typed "hii" went out from the live app 12:05. (localhost shows "Not sent" on purpose.) School OS untouched. Our server keeps only events of messages we sent.
1b. **New Year 2027 picture message (2026-12-29):** template `dts_new_year_2027` (Marketing, IMAGE header, body {{1}} = client only, footer "Dream Team Services", button "Chat on WhatsApp" = dynamic URL `https://dreamteamos.vercel.app/chat/{{1}}`; the app fills the sender's own number and `vercel.json` redirects /chat/<n> to wa.me/<n>; Meta refuses wa.me links in buttons). Account "Dream Team Services" (asset 1467855488121062), template id 3128907670786728, APPROVED (incl. the button edit). Picture `public/wa/new-year-2027.jpg`, wired in `WA_TEMPLATE_IMAGES`. Clients never see personal names (`WA_SENDER`). Test phones may get the same template again (`WHATSAPP_TEST_PHONES`). Real test sent 13:20 from Govardhan's login on this laptop's Chrome: picture + text + button OK. Phone new-offer button is bottom right (`wa-new-phone`), seen at 285 px wide in Chrome. **Update 14:40:** Meta locked the old body for 24 h, so a NEW template `dts_new_year_offer_2027` (shorter, *bold*, same picture/footer, button URL `https://dreamteamos.vercel.app/chat/ny/{{1}}`) was submitted. `WA_TEMPLATE_REPLACES` (src/utils/waOffers.ts) maps it to the old one: once approved the old one leaves the picker, and a client who got either counts as "Already sent" (client + API transaction). `vercel.json`: `/chat/ny/<n>` opens wa.me with the ready text "Hi Dream Team Services, I want the New Year 2027 video offer..."; plain `/chat/<n>` (old template) opens with "I saw your offer...". APPROVED ~14:33; test sent 14:35 from Govardhan's login (picker showed only the new one). Later: delete the old `dts_new_year_2027` in WhatsApp Manager only if the team agrees (not needed, the app hides it). **17:05 update:** `dts_new_year_offer_2027` body edited (owner: no wishes, no prices/poster details, poster has them; English + Telugu, emojis, "Tap Chat on WhatsApp"), approved, test sent 17:05. Previews (chat and composer) now show the real picture (`waMediaFor`) and a link icon on the URL button; the sales admin page (`WhatsAppSettings`) has a Preview per message (API team call returns whole templates). `WA_TEMPLATE_REPLACES` is now newer -> list of older names. Its body can next be edited after ~17:00 on 2026-12-30. **17:30 update (FINAL):** the live New Year message is `dts_new_year_2027_video_offer` (owner's final words, English + Telugu, approved). It replaces `dts_new_year_2027`, `dts_new_year_offer_2027` and `dts_new_year_video_offer_2027`: the app hides them, their sent messages still count as "Already sent" (`sentBy` reads the older names too). **Next:** the owner asked to delete those three in WhatsApp Manager; waiting for the final yes (cannot be undone). Keep `dts_new_year_video`, promotional and sankranti. **17:50 update:** the owner changed the words again: `dts_new_year_2027_video_offer` edited in place (Telugu first, English below, 10% off) submitted 17:47, APPROVED 17:49, test sent 17:49; button now `https://dreamteamos.vercel.app/chat/ny10/{{1}}` (ready text says "with 10% off"; live). Body locked for edits until ~17:50 on 2026-12-30.
2. Rebuild and School OS off the number: the owner says when. The number and the account themselves are NOT deleted. After that change the keys that were pasted in the chat.
3. Logo on the number: DONE 2026-12-26 17:05 on the owner's word (`public/dts-logo.png`; it also shows to Rebuild's clients while the number is shared).
4. A video inside the message: a new `dts_` template with a video header (MP4, H.264 + AAC, 16 MB) and the video link in Sales admin → WhatsApp Offers. The owner's own words for the messages.
5. Try the page in the logins of Kusuma, Sai Durga and Pavani, and one real handwritten page (Leads → Add leads from a photo).

Done 2026-12-30: New offer has "Forward from my WhatsApp" (`hooks/useWaForward.ts`; also behind the WhatsApp icon of an open chat, beside "Text only", since a wa.me link carries no picture: the phone's share window with picture and words, outside the daily limit; the app cannot see who got it, so nobody fades), the list can go "Old to new" / "New to old", and an open chat has a call and a WhatsApp icon at the top (not in the list: owner). Not yet tried on a real iPhone or Android phone.

Done 2026-12-29 (night): sending runs on the server (`wa_jobs/{uid}`, `sales.md`), so it goes on with the app closed; the page shows "Sending: 30 of 50 sent". Live (a760d2d). NOT yet seen: a real bulk send on the live site, and the account's own daily message limit in WhatsApp Manager.

Done 2026-12-29 (evening): New offer takes a number of people (box, 50/75/100/all left; open list first, then the other), the message is chosen above the list on a phone, who already got it is faded at the bottom with "Already sent today/yesterday/on date", and the team's one daily limit (`DAILY_CAP` 200, env `WHATSAPP_DAILY_CAP`) shows to everybody with the time it starts again (12:00 am India); open pages ask the count every minute (`today` action). Order: the client who bought longest ago first, the latest last (leads the same way in New offer); picked numbers go out in that order. Checked with sample data only, no real bulk send yet.

Done 2026-12-28: Clients | Leads, the photo of the enquiry book, "No more offers", Select all within the day's limit (`sales.md` §9.28).

Rules that stay: evari clients vallake (own clients only); WhatsApp calling on the number stays off; screens in simple English; salespeople's numbers and keys never in the repository (Claude's own memory, whatsapp-offers-task).
