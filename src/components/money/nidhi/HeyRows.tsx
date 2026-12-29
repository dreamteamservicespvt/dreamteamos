import { useEffect, useRef, useState } from "react";
import "@/components/money/nidhi/hey.css";
import { heyOffered, letEar, quietEar, setHerName, setTaught, useHerName, useTaught } from "@/components/money/nidhi/herName";
import { voiceNow } from "@/components/money/nidhi/clips";
import { outsideOpened } from "@/components/money/nidhi/outside";
import { hush } from "@/components/money/nidhi/say";
import { buzz } from "@/components/money/screen";
import { ANDROID_APP, canHaveApp, heyScreen, homeScreen, HOW_TO_INSTALL, inAndroidApp, oldAndroidApp } from "@/money/device";
import { canListen, wakeSound } from "@/services/nidhi/sound";
import { HER_NAME, cleanHerName } from "@/utils/nidhi";
import type { Taught } from "@/utils/wakeWord";

/** Said when a take cannot be kept (`wakeWord.fits`). */
const ONCE_MORE = { short: "A little slower, once more.", long: "Only those two words, once more.", unlike: "That sounded a little different. Once more." };
/** Nobody says anything for so long: the microphone goes off. */
const NOBODY_MS = 40_000;
const NO_MIC = "The mic could not be used. Allow it in the phone's settings, then turn this on again.";

/** "Hey Nidhi", three times: the phone keeps numbers of it, never the sound. */
function Teach({ her, onDone, onStop }: { her: string; onDone: (numbers: string) => void; onStop: (why: string) => void }) {
  const [count, setCount] = useState(0);
  const [words, setWords] = useState("Opening the mic…");
  const latest = useRef({ onDone, onStop });
  latest.current = { onDone, onStop };
  useEffect(() => {
    let over = false, ear: { close(): void } | null = null, takes: Taught[] = [], refused = 0, working = false, timer: ReturnType<typeof setTimeout> | undefined;
    const end = (why: string) => { if (!over) latest.current.onStop(why); };
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => end("Nothing was heard, so the mic is off."), NOBODY_MS); };
    const away = () => { if (document.visibilityState === "hidden") end(""); };
    document.addEventListener("visibilitychange", away);
    Promise.all([import("@/services/nidhi/wake"), import("@/utils/wakeWord")]).then(async ([{ Ear, earModel, ordinaryTalk }, { Speech, fits, learn, packed, taughtBy }]) => {
      const [model, ordinary] = await Promise.all([earModel(), ordinaryTalk()]);
      if (over) return;
      const speech = new Speech(2.4);
      const mine = ear = new Ear((piece) => {
        const take = over || working ? null : speech.push(piece);
        if (!take) return;
        alive();
        const said = taughtBy(model, take), how = fits(takes, said, take);
        if (how === "yes") { takes.push(said); refused = 0; }
        // Which of the two was the odd one nobody knows: she begins again with the newest.
        else if (how === "unlike" && (takes.length === 1 || ++refused > 1)) { takes = [said]; refused = 0; }
        setCount(takes.length);
        if (how !== "yes") { setWords(ONCE_MORE[how]); return; }
        buzz();
        if (takes.length === 3) {
          // Its limit takes a moment to work out: the third dot is seen first.
          working = true;
          mine.close();
          setWords("Learning…");
          setTimeout(() => { if (!over) latest.current.onDone(packed(learn(takes, ordinary))); }, 60);
          return;
        }
        setWords(takes.length === 1 ? "Good. Say it again." : "Once more.");
      }, () => end(NO_MIC));
      if ((await mine.open()) !== "on") { end(NO_MIC); return; }
      if (!over) { setWords("Say it the way you normally talk."); alive(); }
    }).catch(() => end("Check the internet and try again."));
    return () => { over = true; clearTimeout(timer); document.removeEventListener("visibilitychange", away); ear?.close(); };
  }, []);
  return (
    <div className="nd-teach" role="group" aria-label={`Say Hey ${her} three times`} data-test="nidhi-teach">
      <p>Say: <b>“Hey {her}”</b></p>
      <div aria-hidden="true">{[0, 1, 2].map((i) => <i key={i} data-on={i < count || undefined} data-next={i === count || undefined} />)}</div>
      <small role="status">{count > 0 && <span className="mn-sr">{count} of 3. </span>}{words}</small>
      <button type="button" className="mn-btn" onClick={() => onStop("")} data-test="nidhi-teach-x">Cancel</button>
    </div>
  );
}

/** Her name, and whether she wakes up when it is called (`herName`). In the menu of her room. */
export default function HeyRows({ open, show, onSilence }: { /** The menu was opened for this. */ show?: boolean; /** The menu is there and not on its way out: the microphone goes with it. */ open: boolean; /** One microphone at a time: she stops listening and speaking herself. */ onSilence: () => void }) {
  const her = useHerName(), taught = useTaught(), on = !!taught;
  const [outside] = useState(inAndroidApp), [old] = useState(oldAndroidApp), [offered] = useState(canHaveApp);
  const [typed, setTyped] = useState(her);
  const [teaching, setTeaching] = useState(false);
  const [note, setNote] = useState("");
  const row = useRef<HTMLLabelElement>(null);
  // Taught, given up or gone: the microphone is free for her ear again.
  useEffect(() => { if (teaching) return letEar; }, [teaching]);
  useEffect(() => { if (show) { const t = setTimeout(() => row.current?.scrollIntoView?.({ block: "center", behavior: "smooth" }), 420); return () => clearTimeout(t); } }, [show]);
  const rename = () => {
    const wanted = typed.trim(), next = cleanHerName(wanted), odd = !!wanted && next === HER_NAME && wanted.toLowerCase() !== HER_NAME.toLowerCase();
    setTyped(odd ? her : next);
    if (odd) { setNote("Letters only, 2 to 14 of them."); return; }
    if (next === her) return;
    setTeaching(false);
    setNote(on ? `New name: teach “Hey ${next}” again. It is off until then.` : "");
    setHerName(next);
  };
  const turn = () => {
    setNote("");
    if (on) { setTaught(""); return; }
    if (teaching) { setTeaching(false); return; }
    hush(); quietEar(); onSilence(); heyOffered();
    wakeSound(); // in the tap itself
    setTeaching(true);
  };
  return (
    <>
      <label className="nd-row nd-name"><span>Her name</span>
        <input type="text" value={typed} maxLength={24} autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="done" onChange={(e) => setTyped(e.target.value)} onBlur={rename}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.blur(); } }} data-test="nidhi-name" />
      </label>
      {canListen() && (
        <label className="nd-row" ref={row}><span>“Hey {her}”<small>Call the name while the app is open. Your voice stays on this phone.</small></span>
          <input type="checkbox" role="switch" className="mn-switch" checked={on || teaching} onChange={turn} data-test="nidhi-hey" /></label>
      )}
      {teaching && open && <Teach her={her} onStop={(why) => { setTeaching(false); setNote(why); }} onDone={(numbers) => { setTeaching(false); setTaught(numbers); setNote(outside && !old ? `Ready! One more step, so that ${her} also comes when the app is closed: tap Open below.` : `Ready! It works while this app is open: “Hey ${her}, 500 cash for petrol”.${old || offered ? " For when it is closed, install the app below." : ""}`); }} />}
      {old && !teaching && (
        <a className="nd-row" href={ANDROID_APP} download="DTS-Money.apk" data-test="nidhi-app-new" onClick={() => setNote(HOW_TO_INSTALL)}>
          <span>Update the Android app<small>In the old one {her} stops hearing you after a while. Install this once over it; nothing is lost.</small></span><b>Download</b></a>
      )}
      {outside && !old && on && !teaching && (
        <a className="nd-row" href={heyScreen(her, taught, voiceNow())} onClick={() => outsideOpened(taught)} data-test="nidhi-hey-outside"><span>When the app is closed too<small>“Hey {her}” works anywhere on the phone. After changing the name or your voice, tap here again.</small></span><b>Open</b></a>
      )}
      {outside && !teaching && (
        <a className="nd-row" href={homeScreen()} data-test="nidhi-home"><span>{her} on your home screen<small>One tap on the phone’s home screen, and you talk to her.</small></span><b>Add</b></a>
      )}
      {offered && !teaching && (
        <a className="nd-row" href={ANDROID_APP} download="DTS-Money.apk" data-test="nidhi-hey-app" onClick={() => setNote(HOW_TO_INSTALL)}>
          <span>{her} on your home screen<small>One tap to talk to her, and “Hey {her}” when the app is closed. This needs the DTS Money Android app. Install it once.</small></span><b>Download</b></a>
      )}
      {note && <p className="nd-small nd-note" role="status" data-test="nidhi-hey-note">{note}</p>}
    </>
  );
}
