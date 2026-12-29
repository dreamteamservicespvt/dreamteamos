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
1b. **New Year 2027 picture message (2026-12-29):** template `dts_new_year_2027` (Marketing, IMAGE header, body {{1}} = client only, footer "Dream Team Services", button "Chat on WhatsApp" = dynamic URL `https://dreamteamos.vercel.app/chat/{{1}}`; the app fills the sender's own number and `vercel.json` redirects /chat/<n> to wa.me/<n>; Meta refuses wa.me links in buttons). Account "Dream Team Services" (asset 1467855488121062), template id 3128907670786728, APPROVED (incl. the button edit). Picture `public/wa/new-year-2027.jpg`, wired in `WA_TEMPLATE_IMAGES`. Clients never see personal names (`WA_SENDER`). Test phones may get the same template again (`WHATSAPP_TEST_PHONES`). Real test sent 13:20 from Govardhan's login on this laptop's Chrome: picture + text + button OK. Phone new-offer button is bottom right (`wa-new-phone`), seen at 285 px wide in Chrome. **Update 14:40:** Meta locked the old body for 24 h, so a NEW template `dts_new_year_offer_2027` (shorter, *bold*, same picture/footer, button URL `https://dreamteamos.vercel.app/chat/ny/{{1}}`) was submitted. `WA_TEMPLATE_REPLACES` (src/utils/waOffers.ts) maps it to the old one: once approved the old one leaves the picker, and a client who got either counts as "Already sent" (client + API transaction). `vercel.json`: `/chat/ny/<n>` opens wa.me with the ready text "Hi Dream Team Services, I want the New Year 2027 video offer..."; plain `/chat/<n>` (old template) opens with "I saw your offer...". APPROVED ~14:33; test sent 14:35 from Govardhan's login (picker showed only the new one). Later: delete the old `dts_new_year_2027` in WhatsApp Manager only if the team agrees (not needed, the app hides it).
2. Rebuild and School OS off the number: the owner says when. The number and the account themselves are NOT deleted. After that change the keys that were pasted in the chat.
3. Logo on the number: DONE 2026-12-26 17:05 on the owner's word (`public/dts-logo.png`; it also shows to Rebuild's clients while the number is shared).
4. A video inside the message: a new `dts_` template with a video header (MP4, H.264 + AAC, 16 MB) and the video link in Sales admin → WhatsApp Offers. The owner's own words for the messages.
5. Try the page in the logins of Kusuma, Sai Durga and Pavani, and one real handwritten page (Leads → Add leads from a photo).

Done 2026-12-28: Clients | Leads, the photo of the enquiry book, "No more offers", Select all within the day's limit (`sales.md` §9.28).

Rules that stay: evari clients vallake (own clients only); no phone-call button; WhatsApp calling on the number stays off; screens in simple English; salespeople's numbers and keys never in the repository (Claude's own memory, whatsapp-offers-task).
