import { useCallback, useEffect, useRef, useState } from "react";
import { ONCE, STILL, clipOf, filmOf, filmReady, wantsStill, type Clip } from "@/components/money/nidhi/clips";
import { PART_STYLE, frameAt, lipsOn, type Lips } from "@/components/money/nidhi/lips";
import { useMoneyTheme, useOverClock } from "@/components/money/theme";
import type { Mood } from "@/services/nidhi/nidhi";
import type { Levels } from "@/services/nidhi/sound";

/**
 * Nidhi, seen. Each mood is a short film that begins and ends in the same pose, so one melts into the next. While she speaks, a quiet film goes on and
 * her lips are drawn over it, following her voice (`lips.ts`). Until a film is here, or where none is wanted, the photo is there, and her lips on it all
 * the same. Only where lips cannot be drawn does she have the films in which she speaks by herself, for as long as her voice is heard.
 */
export default function Face({ mood, levels, soon = [] }: { mood: Mood; levels: () => Levels; /** Films that are needed next: fetched before the others. */ soon?: Clip[] }) {
  const [still] = useState(wantsStill);
  /** Films that may be drawn, in the order they came. */
  const [films, setFilms] = useState<Clip[]>([]);
  const [voiced, setVoiced] = useState(true);
  const [over, setOver] = useState<Clip | null>(null);
  const [lips, setLips] = useState(false);
  const reel = useRef(new Map<Clip, HTMLVideoElement>());
  const wanted = clipOf(mood);
  /** Her hands have greeted, and she may still be speaking: her greeting is longer than the film of it. */
  const greeted = mood === "hello" && over === "hello";
  const speaks = greeted || wanted === "calm" || wanted === "lively";

  // A film that is played once has been seen: until the mood changes she looks on.
  useEffect(() => { setOver(null); }, [mood]);
  const clip: Clip = speaks ? (lips ? "idle" : !voiced ? "listen" : greeted ? "calm" : wanted) : over === wanted ? "idle" : wanted;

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
  const drawn = useCallback(() => setLips(true), []);
  return (
    <div className="nd-face" aria-hidden="true">
      <img src={STILL} alt="" decoding="async" draggable={false} data-breathes={shown || lips ? undefined : ""} />
      {films.map((c) => <Film key={c} clip={c} on={c === shown} reel={reel.current} onOver={() => setOver(c)} />)}
      <Mouth clip={shown} reel={reel.current} levels={levels} onReady={drawn} />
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

/** Her lips, over whatever film is on: there while her voice is heard, gone a moment after it. */
function Mouth({ clip, reel, levels, onReady }: { clip: Clip | null; reel: Map<Clip, HTMLVideoElement>; levels: () => Levels; onReady: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const now = useRef({ clip, levels });
  now.current = { clip, levels };
  useEffect(() => {
    let gone = false, next = 0, lips: Lips | null = null, open = 0, wide = 0, shown = 0, heard = -1e4, last = performance.now();
    const step = (t: number) => {
      next = requestAnimationFrame(step);
      const past = Math.min(100, Math.max(0, t - last)), { clip: c, levels: l } = now.current, { her, mouth } = l();
      last = t;
      if (her > 0.02 || (mouth && mouth.open > 0.05)) heard = t;
      const on = t - heard < 420, to = on && mouth ? mouth : { open: 0, wide: 0 };
      if (!on && shown <= 0.01) { if (shown > 0) { shown = 0; lips?.draw(c ?? "idle", 0, to, 0); } return; }
      // Opening is quicker than closing, and lips round and spread more slowly than they open.
      open += (to.open - open) * (1 - Math.exp(-past / (to.open > open ? 26 : 38)));
      wide += (to.wide - wide) * (1 - Math.exp(-past / 70));
      shown += ((on ? 1 : 0) - shown) * (1 - Math.exp(-past / (on ? 40 : 90)));
      const film = c ? reel.get(c) : undefined;
      lips?.draw(c ?? "idle", film ? frameAt(film.currentTime) : 0, { open, wide }, shown);
    };
    void lipsOn(canvas.current!).then((l) => {
      if (gone) { l?.close(); return; }
      if (l) { lips = l; onReady(); next = requestAnimationFrame(step); }
    });
    return () => { gone = true; cancelAnimationFrame(next); lips?.close(); };
  }, [reel, onReady]);
  return <canvas ref={canvas} className="nd-lips" style={PART_STYLE} />;
}

function Film({ clip, on, reel, onOver }: { clip: Clip; on: boolean; reel: Map<Clip, HTMLVideoElement>; onOver: () => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (ref.current) reel.set(clip, ref.current); return () => { reel.delete(clip); }; }, [clip, reel]);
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
