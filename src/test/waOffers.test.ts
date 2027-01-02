import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  waRenewsIn, isOurTemplate, laterStatus, ownerOfReply, planWaSend, readWaWebhook, waChatLink, waMessageId, waPhone, waStopReason,
  WA_REPLY_WINDOW_MS, type WaReplyEvent, type WaSentRow,
  fillWaBody, isWaInterest, readWaTemplates, waWithNewer, waHideReplaced, waChatInvite, waTemplateLabel, waTemplatePayload, waValues, WA_SAMPLES, waMediaFor, WA_TEMPLATE_IMAGES, waForwardText,
} from "@/utils/waOffers";

const OURS = "111";
const hook = (phoneNumberId: string, value: object, field = "messages") =>
  ({ entry: [{ changes: [{ field, value: { metadata: { phone_number_id: phoneNumberId }, ...value } }] }] });

describe("numbers", () => {
  it("writes every form of one number the same way", () => {
    for (const raw of ["98765 43210", "+91 98765-43210", "09876543210", "919876543210"]) expect(waPhone(raw)).toBe("919876543210");
  });
  it("refuses what WhatsApp cannot reach", () => {
    for (const raw of ["", null, undefined, "12345", "1234567890", "98498341"]) expect(waPhone(raw)).toBeNull();
  });
  it("keeps a number from abroad", () => expect(waPhone("+971 50 123 4567")).toBe("971501234567"));
  it("links to the salesperson's chat, never to a phone call", () => {
    expect(waChatLink("9876543210")).toBe("https://wa.me/919876543210");
    expect(waChatLink("")).toBeNull();
  });
});

describe("who gets the message", () => {
  it("sends once to each client and says why the others are left out", () => {
    const plan = planWaSend([
      { phone: "9876543210", name: "A" }, { phone: "+919876543210", name: "A again" },
      { phone: "9000000001", name: "B" }, { phone: "123", name: "C" },
    ], new Set(["919000000001"]));
    expect(plan.send).toEqual([{ phone: "919876543210", name: "A" }]);
    expect(plan.skipped.map((s) => s.reason)).toEqual(["repeated", "already_sent", "bad_number"]);
  });
  it("gives a second press the same id", () => expect(waMessageId("dts_x", "91984")).toBe(waMessageId("dts_x", "91984")));
  it("never offers another product's template", () => {
    expect(isOurTemplate("dts_festival_kusuma")).toBe(true);
    expect(isOurTemplate("fee_reminder_1510e8_v3")).toBe(false);
  });
  it("stops when the quality drops or the day is full", () => {
    expect(waStopReason({ quality: "GREEN", sentToday: 5, dailyCap: 200 })).toBeNull();
    expect(waStopReason({ quality: "YELLOW", sentToday: 0, dailyCap: 200 })).toMatch(/paused/);
    expect(waStopReason({ quality: "GREEN", sentToday: 200, dailyCap: 200 })).toMatch(/limit reached.*200.*12:00 am/);
  });
});

describe("status", () => {
  it("only moves forward", () => {
    expect(laterStatus("read", "delivered")).toBe("read");
    expect(laterStatus("sent", "delivered")).toBe("delivered");
    expect(laterStatus("sent", "failed")).toBe("failed");
    expect(laterStatus("delivered", "failed")).toBe("delivered");
  });
});

describe("events from Meta", () => {
  it("drops everything of another number in the account", () => {
    const body = hook("222", { messages: [{ id: "w", from: "919", text: { body: "gym" } }], statuses: [{ id: "x", status: "read" }] });
    expect(readWaWebhook(body, OURS)).toEqual([]);
    expect(readWaWebhook(body, "")).toEqual([]);
  });
  it("reads replies, button presses and reports of ours", () => {
    const events = readWaWebhook(hook(OURS, {
      statuses: [{ id: "a", status: "failed", timestamp: "10", errors: [{ title: "Not on WhatsApp" }] }],
      messages: [
        { id: "b", from: "919", type: "text", timestamp: "11", text: { body: "Price?" } },
        { id: "c", from: "919", type: "button", timestamp: "12", context: { id: "a" }, button: { text: "I'm interested" } },
        { id: "d", from: "919", type: "image", timestamp: "13" },
      ],
    }), OURS);
    expect(events[0]).toEqual({ kind: "status", wamid: "a", status: "failed", atMs: 10_000, error: "Not on WhatsApp" });
    expect(events.slice(1).map((e) => e.kind === "reply" && e.text)).toEqual(["Price?", "I'm interested", "[image]"]);
  });
  it("survives anything malformed", () => {
    for (const bad of [null, {}, { entry: "x" }, { entry: [{ changes: [null, {}] }] }]) expect(readWaWebhook(bad, OURS)).toEqual([]);
  });
});

describe("whose reply it is", () => {
  const T = 1_800_000_000_000;
  const row = (wamid: string, ownerUid: string, sentMs: number, phone = "919"): WaSentRow => ({ wamid, ownerUid, sentMs, phone });
  const reply = (o: Partial<WaReplyEvent>): WaReplyEvent => ({ kind: "reply", wamid: "r", replyTo: null, from: "919", text: "hi", atMs: T, ...o });
  const rows = [row("k", "kusuma", T - 5000), row("s", "saidurga", T - 1000)];

  it("goes to the one whose message is quoted, not to the latest sender", () => expect(ownerOfReply(reply({ replyTo: "k" }), rows)).toBe("kusuma"));
  it("goes to the last sender when nothing is quoted", () => expect(ownerOfReply(reply({}), rows)).toBe("saidurga"));
  it("is not ours when it quotes a message we did not send", () => expect(ownerOfReply(reply({ replyTo: "rebuild" }), rows)).toBeNull());
  it("is not ours from a stranger, or long after our message", () => {
    expect(ownerOfReply(reply({ from: "918" }), rows)).toBeNull();
    expect(ownerOfReply(reply({ atMs: T + WA_REPLY_WINDOW_MS }), rows)).toBeNull();
  });
});

describe("templates", () => {
  const meta = [
    { name: "dts_fest", status: "APPROVED", language: "te", components: [
      { type: "HEADER", format: "VIDEO" }, { type: "BODY", text: "Hi {{1}}, {{2}} here" }, { type: "FOOTER", text: "DTS" }, { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: "I'm interested" }] }] },
    { name: "school_fee", status: "APPROVED", language: "en", components: [] },
  ];
  it("reads ours from Meta's list and leaves the other products' out", () => {
    expect(readWaTemplates(meta)).toEqual([{ name: "dts_fest", status: "APPROVED", language: "te", header: "VIDEO", headerText: "", body: "Hi {{1}}, {{2}} here", footer: "DTS", buttons: ["I'm interested"], linkButton: null, sample: false }]);
    expect(readWaTemplates(undefined)).toEqual([]);
  });
  it("sends exactly the values the body asks for, and the video", () => {
    const [t] = readWaTemplates(meta);
    expect(waTemplatePayload(t, "919876543210", ["Shop", "Kusuma"], "https://x/v.mp4").template).toEqual({ name: "dts_fest", language: { code: "te" }, components: [
      { type: "header", parameters: [{ type: "video", video: { link: "https://x/v.mp4" } }] },
      { type: "body", parameters: [{ type: "text", text: "Shop" }, { type: "text", text: "Kusuma" }] }] });
    expect(waTemplatePayload({ ...t, header: null, body: "Hi {{1}}" }, "9", ["Shop", "Kusuma"], null).template.components).toEqual([{ type: "body", parameters: [{ type: "text", text: "Shop" }] }]);
    expect(waTemplatePayload({ ...t, header: null, body: "Hello" }, "9", ["Shop"], null).template.components).toEqual([]);
  });
  it("never sends an empty value or a line break", () => {
    expect(waValues("  Sri\n Sai  Textiles ", "", "9876543210")).toEqual(["Sri Sai Textiles", "Dream Team Services", "+91 98765 43210"]);
    expect(waValues("Shop", "Pavani", "12")[2]).toBe("her number");
    expect(waValues("", "Pavani", "")[0]).toBe("Sir/Madam");
  });
  it("never says a link, an address or a phone number in place of a name", () => {
    for (const bad of ["win at bit.ly/x", "https://x.example", "www.x", "call 98765 43210", "9876543210", "a@b", "98.76.54.32.10", "(987) 654_3210", "\u{FF19}\u{FF18}\u{FF17}\u{FF16}\u{FF15}\u{FF14}", "bit\u{FF0E}ly/x", "bit.\u{200B}ly"]) expect(waValues(bad, bad, "")).toEqual(["Sir/Madam", "Dream Team Services", "her number"]);
    for (const good of ["K.V.R. Silks", "Hotel 24 7", "7 Hills Studio", "M/S Lakshmi Traders", "Dr. Rao Clinic", "Sri Sai Jewellers 916", "శ్రీ సాయి"]) expect(waValues(good, "", "")[0]).toBe(good);
    // Any other ending: the space after the dot leaves nothing to tap.
    for (const [raw, said] of [["Dr.Rao Clinic", "Dr. Rao Clinic"], ["K.V.R.Silks", "K.V.R. Silks"], ["win.xyz/a", "win. xyz/a"], ["x.top", "x. top"], ["win.x\u{200D}yz", "win. x\u{200D}yz"]]) expect(waValues(raw, "", "")[0]).toBe(said);
  });
  it("shows the words filled in, and a readable name", () => {
    for (const s of WA_SAMPLES) expect(fillWaBody(s.body, waValues("Shop", "Pavani", ""))).not.toContain("{{");
    expect(waTemplateLabel("dts_new_year_offer")).toBe("New year offer");
  });
});

describe("the chat button", () => {
  it("opens her own WhatsApp, with a label Meta accepts", () => {
    const { action } = waChatInvite("9", "Sai Durga Venkata Lakshmi", "https://wa.me/919000000009").interactive;
    expect(action.parameters.url).toBe("https://wa.me/919000000009");
    expect(action.parameters.display_text.length).toBeLessThanOrEqual(20);
  });
  it("answers only a yes", () => {
    expect(isWaInterest("I'm interested")).toBe(true);
    expect(isWaInterest("Not interested")).toBe(false);
    expect(isWaInterest("ok")).toBe(false);
  });
});

describe("a message with the team's own picture", () => {
  it("goes out with its own picture, whatever link the member has", () => {
    expect(waMediaFor("dts_new_year_2027", "https://x.test/v.mp4")).toBe(WA_TEMPLATE_IMAGES.dts_new_year_2027);
    expect(WA_TEMPLATE_IMAGES.dts_new_year_2027).toMatch(/^https:\/\/dreamteamos\.vercel\.app\/wa\//);
  });
  it("every picture is really in the app, the Sankranti one too", () => {
    expect(waMediaFor("dts_sankranti_2027_video_offer", "")).toBe("https://dreamteamos.vercel.app/wa/sankranti-2027.jpg");
    for (const url of Object.values(WA_TEMPLATE_IMAGES)) expect(existsSync(`public${new URL(url).pathname}`)).toBe(true);
  });
  it("the Sankranti button opens the chat with its own ready words, before the plain /chat rule can take it", () => {
    const { redirects } = JSON.parse(readFileSync("vercel.json", "utf8")) as { redirects: { source: string; destination: string }[] };
    const at = redirects.findIndex((r) => r.source === "/chat/sk/:phone(\\d{10,15})");
    expect(at).toBeGreaterThanOrEqual(0);
    expect(at).toBeLessThan(redirects.findIndex((r) => r.source.startsWith("/chat/:phone")));
    expect(new URL(redirects[at].destination.replace(":phone", "919959935203")).searchParams.get("text")).toBe("Hi Dream Team Services, I want the Sankranti video with 10% off. Please share the details.");
  });
  it("other messages keep the member's link, and no link without https", () => {
    expect(waMediaFor("dts_promotional_video", "https://x.test/v.mp4")).toBe("https://x.test/v.mp4");
    expect(waMediaFor("dts_promotional_video", "http://x.test/v.mp4")).toBeNull();
    expect(waMediaFor("dts_promotional_video", "")).toBeNull();
  });
  it("sends the picture as an image header", () => {
    const t = { name: "dts_new_year_2027", language: "en", status: "APPROVED", body: "Hi {{1}}, from {{2}} {{3}}", header: "IMAGE" as const, headerText: "", footer: "", buttons: [], linkButton: null, sample: false };
    const p = waTemplatePayload(t as never, "919121055512", ["A", "B", "C"], waMediaFor(t.name, "")) as { template: { components: { type: string; parameters: unknown[] }[] } };
    expect(p.template.components[0]).toEqual({ type: "header", parameters: [{ type: "image", image: { link: WA_TEMPLATE_IMAGES.dts_new_year_2027 } }] });
  });
});

describe("a message that replaces an older one", () => {
  it("joins her list when the older one is on it, and the older one leaves the picker", () => {
    expect(waWithNewer(["dts_new_year_2027", "dts_x"])).toEqual(["dts_new_year_2027", "dts_new_year_offer_2027", "dts_new_year_video_offer_2027", "dts_new_year_2027_video_offer", "dts_x"]);
    expect(waHideReplaced([{ name: "dts_new_year_2027" }, { name: "dts_new_year_offer_2027" }, { name: "dts_x" }]).map((t) => t.name)).toEqual(["dts_new_year_offer_2027", "dts_x"]);
  });
  it("the newest New Year message hides both older ones", () => {
    const all = [{ name: "dts_new_year_2027" }, { name: "dts_new_year_offer_2027" }, { name: "dts_new_year_video_offer_2027" }, { name: "dts_new_year_2027_video_offer" }];
    expect(waHideReplaced(all).map((t) => t.name)).toEqual(["dts_new_year_2027_video_offer"]);
    expect(waHideReplaced(all.slice(0, 3)).map((t) => t.name)).toEqual(["dts_new_year_video_offer_2027"]);
    expect(waWithNewer(["dts_new_year_2027"])).toEqual(["dts_new_year_2027", "dts_new_year_offer_2027", "dts_new_year_video_offer_2027", "dts_new_year_2027_video_offer"]);
  });
  it("keeps the older one while the new one is not approved yet", () => {
    expect(waHideReplaced([{ name: "dts_new_year_2027" }]).map((t) => t.name)).toEqual(["dts_new_year_2027"]);
  });
});

describe("no salesperson's name reaches a client (owner, 2026-12-29)", () => {
  it("the message and the chat answer name the company", () => {
    expect(waValues("Shop", "Govardhan", "9876543210")[1]).toBe("Dream Team Services");
    const invite = waChatInvite("9", "Kusuma", "https://wa.me/919000000009").interactive;
    expect(JSON.stringify(invite)).not.toContain("Kusuma");
    expect(invite.action.parameters.display_text).toBe("Chat with us");
  });
});

describe("the Chat on WhatsApp button inside the message", () => {
  const meta = { data: [{ name: "dts_new_year_2027", status: "APPROVED", language: "en", components: [
    { type: "HEADER", format: "IMAGE" }, { type: "BODY", text: "Hi {{1}}, happy new year" },
    { type: "BUTTONS", buttons: [{ type: "URL", text: "Chat on WhatsApp", url: "https://dreamteamos.vercel.app/chat/{{1}}" }] }] }] }.data;
  it("is found, and filled with the sender's own number", () => {
    const [t] = readWaTemplates(meta);
    expect(t.linkButton).toBe(0);
    const p = waTemplatePayload(t, "919121055512", ["A", "B", "C"], "https://x.test/a.jpg", "919876543210") as { template: { components: object[] } };
    expect(p.template.components).toContainEqual({ type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: "919876543210" }] });
    expect(p.template.components).toContainEqual({ type: "body", parameters: [{ type: "text", text: "A" }] });
  });
  it("a fixed link or a reply button needs no value", () => {
    const [t] = readWaTemplates([{ ...meta[0], components: [{ type: "BODY", text: "Hi {{1}}" }, { type: "BUTTONS", buttons: [{ type: "URL", text: "Site", url: "https://x.test" }, { type: "QUICK_REPLY", text: "I'm interested" }] }] }]);
    expect(t.linkButton).toBeNull();
    const p = waTemplatePayload(t, "9", ["A"], null, "919876543210") as { template: { components: { type: string }[] } };
    expect(p.template.components.some((c) => c.type === "button")).toBe(false);
  });
});

describe("when the day's count starts again", () => {
  it("counts to midnight in India", () => {
    expect(waRenewsIn(Date.parse("2026-12-29T18:20:00+05:30"))).toBe("5 h 40 min");
    expect(waRenewsIn(Date.parse("2026-12-29T23:59:30+05:30"))).toBe("1 min");
    expect(waRenewsIn(Date.parse("2026-12-30T00:00:00+05:30"))).toBe("24 h");
  });
});

describe("an offer she forwards from her own WhatsApp", () => {
  const t = { ...WA_SAMPLES[0], linkButton: 0 as number | null };
  it("has no name and asks for an answer instead of a tap on a button that is not there", () => {
    const text = waForwardText({ ...t, body: "Hi {{1}} 👋\n\n*Offer*\n👇 ఇప్పుడే క్లిక్ చేయండి\n👇 Click the button below" }, "919111111111");
    expect(text).toBe("Hi 👋\n\n*Offer*\n👇 వీడియో కావాలంటే ఇక్కడే *YES* అని రిప్లై ఇవ్వండి\n👇 Reply *YES* here to get your video");
  });
  it("for one client it has the name", () => {
    expect(waForwardText({ ...t, body: "Hi {{1}} 👋\n👇 Click" }, "", "Asha")).toBe("Hi Asha 👋\n👇 Reply *YES* here to get your video");
  });
  it("leaves the words of a message without a button as they are", () => {
    expect(waForwardText({ ...t, linkButton: null, body: "Hi {{1}}, New Year is near!\n👇 Reply here" }, "")).toBe("Hi, New Year is near!\n👇 Reply here");
  });
});
