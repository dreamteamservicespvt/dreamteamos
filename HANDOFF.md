# HANDOFF: WhatsApp offers for the sales logins (started 2026-12-26)

Section 1 is LIVE and SENDING since 2026-12-26 16:19 (`sales.md` §9.28, §25). Last updated 2026-12-28. Code: `main` @ `85b0940` is live.

**Checked:** full suite 6,428 passed before the last two code commits (`1b7167f`, `85b0940`); after them only the WhatsApp tests and the typecheck (all pass). Run the full suite once with the next code change.
Sent for real from Govardhan's login: New Year to LiveTeck (Meta: delivered), Sankranti to the test phone (app: "Sent"). **Not tried:** the logins of Kusuma, Sai Durga and Pavani.
**Test phone:** `WHATSAPP_TEST_PHONES` in Vercel ("login email:number") shows "Dream Team Test" in that one login. localhost never sends, on purpose.

**Questions put to the owner, no answer yet (do neither without a clear yes):**
- Make the GitHub repository private? It is PUBLIC. In the source: the call server (TURN) login; in the history: an old Gemini key; both need changing even after it is private. On a free Vercel plan, commits by teammates may stop deploying once it is private: check the plan first and one deployment after.
- Create the new Meta app (point 1 below)?
- Govardhan's profile has the same WhatsApp number as Kusuma: whose is it?

GitHub invitations of Satyanarayana2417, govardhan9692 and Srinu-01 are still not accepted (2026-12-28). The clone / pull message for Satyanarayana was given to the owner on 2026-12-26.

What is left, in order:

1. **Answers and delivery ticks in the app.** Needs a new Meta app of Dream Team Services (create it in the owner's Meta account), joined to the WhatsApp account, webhook `https://dreamteamos.vercel.app/api/whatsapp`; then `WHATSAPP_APP_SECRET` and `WHATSAPP_VERIFY_TOKEN` in Vercel and a deployment.
   Never change the webhook of "Rebuild Fitness" or "Dream Team Posting": both serve the Rebuild product (a live client). Our server keeps only events of messages we sent.
2. Rebuild and School OS off the number: the owner says when. The number and the account themselves are NOT deleted. After that change the keys that were pasted in the chat.
3. Logo on the number: DONE 2026-12-26 17:05 on the owner's word (`public/dts-logo.png`; it also shows to Rebuild's clients while the number is shared).
4. A video inside the message: a new `dts_` template with a video header (MP4, H.264 + AAC, 16 MB) and the video link in Sales admin → WhatsApp Offers. The owner's own words for the messages.
5. "Stop offers" button: discuss with the owner.
6. Forged orders (rules gap G2–G4): decide with the owner.
7. Section 2: a photo of the enquiry book → numbers, checked by the salesperson → a message to leads that did not buy.

Rules that stay: evari clients vallake (own clients only); no phone-call button; WhatsApp calling on the number stays off; screens in simple English; salespeople's numbers and keys never in the repository (Claude's own memory, whatsapp-offers-task).
