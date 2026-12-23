import { useEffect, useRef, useState } from "react";
import { ONCE, STILL, clipOf, filmOf, filmReady, wantsStill, type Clip } from "@/components/money/nidhi/clips";
import { useMoneyTheme, useOverClock } from "@/components/money/theme";
import type { Mood } from "@/services/nidhi/nidhi";

/**
 * Nidhi, seen. Each mood is a short film that begins and ends in the same pose, so one melts into the next. While she speaks her lips move only as long
 * as her voice is heard: in the pause between two sentences she looks at you with her mouth closed. Until a film is here, or where none is wanted, the
 * photo is there, breathing a little.
 */
export default function Face({ mood, levels, soon = [] }: { mood: Mood; levels: () => { me: number; her: number }; /** Films that are needed next: fetched before the others. */ soon?: Clip[] }) {
  const [still] = useState(wantsStill);
  /** Films that may be drawn, in the order they came. */
  const [films, setFilms] = useState<Clip[]>([]);
  const [voiced, setVoiced] = useState(true);
  const [over, setOver] = useState<Clip | null>(null);
  const wanted = clipOf(mood);
  /** Her hands have greeted, and she may still be speaking: her greeting is longer than the film of it. */
  const greeted = mood === "hello" && over === "hello";
  const speaks = greeted || wanted === "calm" || wanted === "lively";

  // A film that is played once has been seen: until the mood changes she looks on.
  useEffect(() => { setOver(null); }, [mood]);
  const clip: Clip = speaks ? (!voiced ? "listen" : greeted ? "calm" : wanted) : over === wanted ? "idle" : wanted;

  useEffect(() => {
    if (!speaks) { setVoiced(true); return; }
    let at = performance.now(), on = true;
    const timer = setInterval(() => {
      const now = performance.now();
      if (levels().her > 0.05) at = now;
      const is = now - at < 300;
      if (is !== on) { on = is; setVoiced(is); }
    }, 60);
    return () => clearInterval(timer);
  }, [speaks, levels]);

  // The one that is needed now first, then the others one by one while nothing else is going on.
  useEffect(() => {
    if (still) return;
    let gone = false;
    const have = (c: Clip) => filmOf(c).then(() => { if (!gone) setFilms((f) => (f.includes(c) ? f : [...f, c])); });
    void (async () => {
      for (const c of [clip, ...soon, "idle", "listen", "calm", "think", "happy", "lively", "caring", "hello"] as Clip[]) {
        if (gone) return;
        try { await have(c); } catch { /* the photo stays */ }
      }
    })();
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one round for as long as the room is open; a film asked for in between comes by itself
  }, [still]);

  // What stands in while its film is not here yet.
  const shown = films.includes(clip) ? clip : films.includes("listen") ? "listen" : films.includes("idle") ? "idle" : null;
  return (
    <div className="nd-face" aria-hidden="true">
      <img src={STILL} alt="" decoding="async" draggable={false} data-breathes={shown ? undefined : ""} />
      {films.map((c) => <Film key={c} clip={c} on={c === shown} onOver={() => setOver(c)} />)}
    </div>
  );
}

/** The top edge of her films, in the dark with the shade that `nidhi.css` lays over them; and the ground of the room (`--nd-bg`). */
const WALL = { light: "#bfbaac", dark: "#9c978b" }, GROUND = { light: "#f4ede4", dark: "#100c09" };
/** On a phone her picture begins at the top of the screen: the strip behind the clock goes on with it. In a low `box` she is a small round picture, and the ground is there. */
export function useWallAbove(box: HTMLElement | null, lowBelow: number, on: boolean): void {
  const { theme } = useMoneyTheme();
  const [low, setLow] = useState(false);
  useEffect(() => {
    if (!box || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(() => setLow(box.clientHeight <= lowBelow));
    watch.observe(box);
    return () => watch.disconnect();
  }, [box, lowBelow]);
  useOverClock(on && box ? (low ? GROUND : WALL)[theme] : "");
}

function Film({ clip, on, onOver }: { clip: Clip; on: boolean; onOver: () => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const film = ref.current;
    if (!film) return;
    if (!on) {
      // It melts away while it still moves.
      const timer = setTimeout(() => film.pause(), 320);
      return () => clearTimeout(timer);
    }
    try { film.currentTime = 0; } catch { /* not loaded yet: it begins at the start anyway */ }
    void film.play().catch(() => { /* a phone in power-saving mode: its first picture is the photo */ });
  }, [on]);
  return (
    <video ref={ref} src={filmReady(clip)} muted playsInline loop={!ONCE.has(clip)} preload="auto" disablePictureInPicture tabIndex={-1}
      data-on={(on && seen) || undefined} onPlaying={() => setSeen(true)} onEnded={onOver} />
  );
}
