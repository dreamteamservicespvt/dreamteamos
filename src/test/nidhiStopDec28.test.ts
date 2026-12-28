import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Line, begin, settle, tea, world } from "./nidhiWorld";
import { ASKED } from "@/utils/nidhiMoves";
import { Director, WITH_HANDS, cuesOf, feelingsOfHeard } from "@/utils/nidhiFeelings";
import { saysBye, saysStop } from "@/utils/nidhiStop";
import { tenglish } from "@/utils/tenglish";

const each = (list: string) => list.split("|");

describe("stop is stop (2026-12-28): the mic goes off without her answer", () => {
  it.each(each("స్టాప్|స్టాప్ చేసేయ్|స్టాప్ చెయ్|స్టాప్ చేయండి|షట్ డౌన్|షట్‌డౌన్|షట్ డౌన్ చెయ్|ఆపు|ఆపేయ్|ఆపేయి|ఆపెయ్యి|ఆపండి|ఆపేయండి|ఆపెయ్|ఆగిపో|చాలు|ఇంక చాలు|ఇంకా చాలు|మాట్లాడకు|మాట్లాడొద్దు|సైలెంట్ గా ఉండు|సైలెంట్‌గా ఉండు|మైక్ ఆఫ్ చెయ్యి|మైక్ ఆపు|ఆఫ్ చేసేయ్|క్లోజ్ చెయ్|నిధి స్టాప్|ఓకే స్టాప్|సరే ఆపేయ్ నిధి|కాల్ కట్ చెయ్|స్విచ్ ఆఫ్|స్విచ్ ఆఫ్ చెయ్|స్టాప్ స్టాప్|థాంక్యూ స్టాప్|స్టాప్ చెయ్యండి ఇంక"))("%s", (said) => {
    expect([tenglish(said), saysStop(tenglish(said), "Nidhi")]).toEqual([tenglish(said), true]);
  });
  it.each(each("Stop.|stop talking|Shut down|Shutdown.|Shut up|stop it now|Turn off the mic|Mic off|aapu|aapey inka|apeyi|aapeseyi|chalu|chaalu andi|end the call|End.|please stop|Close it|exit|off chey|matladaku"))("%s", (said) => expect(saysStop(said, "Nidhi")).toBe(true));
  it.each(each("bus stop daggara tea 20|Tea 20 stop|ఆగు|ఆగండి|వద్దు|క్యాన్సిల్|petrol 500|ఆఫీస్ రెంట్ ఆపు ఈ నెల|ఎంత|OK|సరే|నిధి|stop chesina subscription entha|chalu ga|cash chaluthunda|థాంక్యూ|బై|కట్టు"))("not: %s", (said) => expect(saysStop(tenglish(said), "Nidhi")).toBe(false));
  it("her own name, whatever it is", () => { expect(saysStop("Lucky stop", "Lucky")).toBe(true); expect(saysStop("Lucky stop", "Nidhi")).toBe(false); });
  it.each(each("బై|బై బై|ఓకే బై|థాంక్యూ బై|గుడ్ నైట్|bye Nidhi|చాలు బై"))("goodbye: %s", (said) => { expect(saysBye(tenglish(said), "Nidhi")).toBe(true); });
  it.each(each("థాంక్యూ|bye cheppina client|సరే"))("no goodbye: %s", (said) => expect(saysBye(tenglish(said), "Nidhi")).toBe(false));
});

/** As people say it and as Google writes it: in Telugu letters. Typed "dance cheyyi" had always worked, and nobody had tried the other. */
describe("what she is asked to do is understood when it is SAID", () => {
  it.each(each([
    "డాన్స్ చెయ్యి=dance-side|డ్యాన్స్ చేయి=dance-side|డ్యాన్స్ చేయండి=dance-side|డాన్స్ వెయ్=dance-side|డ్యాన్స్ వెయ్యి=dance-side|ఒక డ్యాన్స్ వేయవా=dance-side|డ్యాన్సు=dance-side|డాన్సు చేయవా=dance-side|నిధి నువ్వు డాన్స్ చేస్తావా=dance-side|నాట్యం చేయి=dance-side",
    "స్టెప్పులు వెయ్=dance-side|స్టెప్ వెయ్యి=dance-side|బోర్ కొడుతుంది=dance-side|వాక్ చెయ్=walk-catwalk|వాకింగ్=walk-catwalk|క్యాట్ వాక్=walk-catwalk|నడువు=walk-catwalk|పాట పాడు=sing-mic|సాంగ్ పాడు=sing-mic|మ్యాజిక్ చేయి=magic-snap|గేమ్ ఆడదాం=rock-hand|క్రికెట్ ఆడు=cricket-bat|బ్యాటింగ్ చెయ్=cricket-bat|సిక్సర్ కొట్టు=cricket-bat",
    "బ్యాడ్మింటన్=badminton|షటిల్ ఆడు=badminton|హారతి ఇవ్వు=aarti-turn|టెంపుల్=aarti-turn|టైగర్=lion-claws|దాండియా=dance-kolatam|లిప్‌స్టిక్=mirror-look|పాప్‌కార్న్=popcorn|ఐస్ క్రీమ్ తిను=ice-cream|స్పైసీ=spicy|రాకెట్=rocket|రోబో=robot|సెల్ఫీ=selfie|సెల్ఫీ తీసుకో=selfie",
    "హై ఫైవ్=high-five|హైఫైవ్=high-five|హైఫై ఇవ్వు=high-five|హై ఫై ఇవ్వు=high-five|షేక్ హ్యాండ్ ఇవ్వు=hand-shake|షేక్‌హ్యాండ్=hand-shake|ఐ లవ్ యూ=heart-fingers|లవ్ యూ నిధి=heart-fingers|బర్త్ డే=cake-blow|సంక్రాంతి=kite|కైట్=kite|ధ్యానం=meditate|జిమ్=muscles|ఎక్సర్సైజ్ చెయ్=muscles|ఎండగా ఉంది=hot-fan|తొందరగా=hurry",
    "హగ్ ఇవ్వు=hug-self|ముద్దు ఇవ్వు=blow-kiss-air|జంప్ చెయ్=jump-joy|ఎగురు=jump-joy|చప్పట్లు కొట్టు=applause-high",
  ].join("|")))("%s", (pair) => {
    const [said, move] = pair.split("="), words = tenglish(said);
    expect([words, ASKED.find(([test]) => test.test(words))?.[1][0]]).toEqual([words, move]);
    expect(feelingsOfHeard(words) as string[]).toContain(move);
  });
  it.each(each("డాన్స్ క్లాస్ ఫీజు 500|వెయ్యి రూపాయలు ఇచ్చాను|డ్యాన్స్ మాస్టర్ కి వెయ్యి రూపాయలు|హై స్కూల్ ఫీజు|కట్టలు 200|బోర్ వెల్ 5000"))("money stays money: %s", (said) => {
    const got = feelingsOfHeard(tenglish(said)) as string[]; for (const [, moves] of ASKED) expect(got).not.toContain(moves[0]);
  });
  it("a thousand is still a thousand", () => { expect(tenglish("టీ కి వెయ్యి")).toBe("Tea ki 1,000"); expect(tenglish("డ్యాన్స్ మాస్టర్ కి వెయ్యి రూపాయలు")).toMatch(/₹1,000/); });
});

describe("in a talk", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const hears = (line: Line, text: string) => line.get({ serverContent: { inputTranscription: { text } } });
  const speaks = (line: Line, text: string) => line.get({ serverContent: { outputTranscription: { text }, modelTurn: { parts: [{ inlineData: { data: "AAAA" } }] } } });
  const off = { line: "off", mic: "off" };

  it("the mic is off within a second, without a word from her, and the screen says so", async () => {
    const w = world(), line = await begin(w); hears(line, "ఆపేయ్"); await vi.advanceTimersByTimeAsync(900);
    expect(w.nidhi.get()).toMatchObject(off); expect(line.closed).toBe(true); expect(w.nidhi.get().items.at(-1)).toMatchObject({ who: "note", calm: true, text: expect.stringMatching(/^Mic is off/) });
  });
  it("said into her answer, behind the question she is answering", async () => {
    const w = world(), line = await begin(w); hears(line, "ఈ నెల ఖర్చు ఎంత"); speaks(line, "ఈ నెల"); hears(line, " స్టాప్"); speaks(line, " ఖర్చు"); hears(line, " చేసేయ్");
    await vi.advanceTimersByTimeAsync(900); expect(w.nidhi.get()).toMatchObject(off);
  });
  it("only the beginning of a sentence: the talk goes on", async () => {
    const w = world(), line = await begin(w); hears(line, "Stop"); await vi.advanceTimersByTimeAsync(300); hears(line, " chesina subscription entha"); await vi.advanceTimersByTimeAsync(3_000);
    expect(w.nidhi.get().line).toBe("on");
  });
  it("what waits to be saved stays, unsaved", async () => {
    const w = world(), line = await begin(w); line.get({ toolCall: { functionCalls: [{ id: "a", name: "draft_entries", args: tea }] } }); await settle(); line.says("టీ", "సేవ్ చేయనా?"); await settle();
    hears(line, "స్టాప్"); await vi.advanceTimersByTimeAsync(900); expect(w.nidhi.get()).toMatchObject(off); expect(w.nidhi.get().drafts).toHaveLength(1); expect(w.saved).toEqual([]);
  });
  it("typed: at once", async () => { const w = world(); await begin(w); w.nidhi.ask("stop"); expect(w.nidhi.get()).toMatchObject(off); });
  it("goodbye ends it after her answer, also when she forgets to", async () => {
    const w = world(), line = await begin(w); line.says("బై నిధి", "సరే అండి, బై"); await vi.advanceTimersByTimeAsync(3_000); expect(w.nidhi.get()).toMatchObject(off);
  });
});

describe("she is seen when she dances", () => {
  const talk = (text: string) => ({ items: [{ id: 1, who: "me", text }], drafts: [], busy: false }), none = { items: [], drafts: [], busy: false };
  it("asked for, she wants the whole room, dances twice, and gives it back", () => {
    const d = new Director(() => true, () => 0); d.tell(cuesOf(none, talk(tenglish("డ్యాన్స్ చేయి"))), 0);
    expect(d.shows(1)).toBe(true); expect(d.next("tell", 1)).toMatch(/^dance/); expect(d.asked).toBe(true);
    expect(d.shows(4_000)).toBe(true); expect(d.next("tell", 4_000)).toMatch(/^dance/); expect(d.asked).toBe(true);
    expect(d.shows(8_000)).toBe(false); d.next("tell", 8_000); expect(d.asked).toBe(false);
  });
  it("what she does by herself opens nothing", () => {
    const d = new Director(() => true, () => 0); d.tell([{ suits: ["clap"], weight: 2 }], 0); expect(d.shows(1)).toBe(false); expect(WITH_HANDS.has(d.next("tell", 1)!)).toBe(true); expect(d.asked).toBe(false);
  });
  it("nobody at Google answers: the trouble does not take the dance away", () => {
    const d = new Director(() => true, () => 0), me = talk(tenglish("డ్యాన్స్ చేయి")); d.tell(cuesOf(none, me), 0);
    d.tell(cuesOf(me, { ...me, items: [...me.items, { id: 2, who: "note", text: "The line is busy." }] }), 50); expect(d.next("tell", 100)).toMatch(/^dance/);
  });
  it("in two pieces, as the words come", () => {
    expect(cuesOf(talk(tenglish("హై")), talk(tenglish("హై ఫైవ్")))[0]).toMatchObject({ asked: true, suits: expect.arrayContaining(["high-five"]) });
  });
  it("the mic switched off is no trouble in her face", () => {
    expect(cuesOf(none, { ...none, items: [{ id: 2, who: "note", text: "Mic is off.", calm: true }] })[0].suits).not.toContain("worried");
  });
});
