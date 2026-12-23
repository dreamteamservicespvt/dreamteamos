import { useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import type { VoiceNote } from "@/utils/moneyBook";

/** An even line for a recording whose shape was not kept. */
const FLAT = "hmpsmphkmrtrmkhkorsqmhkmpnkhjmpqnkhkmokh";
const clock = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** What somebody said for an entry, to be heard again: tap to play, tap or drag on the line to go there. */
export default function VoicePlayer({ voice, waiting }: { voice: VoiceNote; /** Still only on this phone. */ waiting?: boolean }) {
  const sound = useRef<HTMLAudioElement>(null);
  const [on, setOn] = useState(false);
  const [at, setAt] = useState(0);
  const [bad, setBad] = useState(false);
  const bars = useMemo(() => [...(voice.wave || FLAT)].map((c) => (c.charCodeAt(0) - 97) / 25), [voice.wave]);
  /** The file knows best how long it is; until it is here, what was written down. */
  const [long, setLong] = useState(voice.seconds || 1);

  // The browser says where it is only four times a second.
  useEffect(() => {
    if (!on) return;
    let frame = 0;
    const step = () => { setAt(sound.current?.currentTime ?? 0); frame = requestAnimationFrame(step); };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [on]);
  // Somebody's voice with amounts and names in it: not outside the app, and not behind its lock.
  useEffect(() => {
    const away = () => { if (document.visibilityState === "hidden") sound.current?.pause(); };
    document.addEventListener("visibilitychange", away);
    return () => document.removeEventListener("visibilitychange", away);
  }, []);
  const play = () => {
    const s = sound.current;
    if (!s) return;
    if (!s.paused) { s.pause(); return; }
    setBad(false);
    if (s.error) s.load(); // once it failed, it does not ask again by itself
    s.play().catch((e: Error) => { if (e.name !== "AbortError") setBad(true); });
  };
  const go = (to: number) => { if (sound.current) { sound.current.currentTime = to; setAt(to); } };
  return (
    <div className="mn-block" data-test="voice">
      <p className="mn-cap">What was said{waiting && " · goes up when there is internet"}</p>
      <div className="mn-voice">
        <button type="button" className="mn-voice-play" onClick={play} aria-label={on ? "Pause" : "Play the recording"} data-test="voice-play">{on ? <Pause size={19} fill="currentColor" strokeWidth={0} aria-hidden="true" /> : <Play size={19} fill="currentColor" strokeWidth={0} aria-hidden="true" />}</button>
        <span className="mn-voice-line">
          {bars.map((h, i) => <i key={i} style={{ "--h": Math.max(0.1, h).toFixed(2) } as React.CSSProperties} data-past={i / bars.length < at / long || undefined} aria-hidden="true" />)}
          <input type="range" min={0} max={long} step={0.05} value={Math.min(at, long)} onChange={(e) => go(Number(e.target.value))} aria-label="Where in the recording" aria-valuetext={clock(at)} />
        </span>
        <span className="mn-num mn-voice-time">{clock(on || at > 0 ? at : long)}</span>
        <audio ref={sound} src={voice.url} preload="none" onPlay={() => setOn(true)} onPause={() => setOn(false)} onEnded={() => { setOn(false); setAt(0); }} onError={() => { setOn(false); setBad(true); }}
          onLoadedMetadata={(e) => { const d = e.currentTarget.duration; if (Number.isFinite(d) && d > 0) setLong(d); }} />
        {voice.text && <p className="mn-voice-text">{`\u201C${voice.text}\u201D`}</p>}
        {bad && <p className="mn-voice-text" role="alert">It could not be played. Check the internet and tap again.</p>}
      </div>
    </div>
  );
}
