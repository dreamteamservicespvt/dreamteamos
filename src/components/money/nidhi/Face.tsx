import { useEffect, useRef, useState } from "react";
import { STILL } from "@/components/money/nidhi/clips";
import { fetchFilms, filmReady, filmRefused, wantsStill, watchFilms, wish } from "@/components/money/nidhi/films";
import { useMoneyTheme, useOverClock } from "@/components/money/theme";
import type { Mood, NidhiState } from "@/services/nidhi/nidhi";
import { Director, cuesOf, isQuietFilm, type Doing, type Feeling } from "@/utils/nidhiFeelings";

const DOING: Record<Mood, Doing> = { idle: "idle", hello: "hello", listen: "listen", think: "think", talk: "tell", lively: "tell", happy: "happy", caring: "caring" };
/** So long two films melt into each other (`nidhi.css`), and so long before its end the next one is made ready. */
const MELT_MS = 300, AHEAD_S = 0.4;
/** What she does has to last so long before she changes for it: her voice has short holes. And no film is taken away in its first moments. */
const HOLDS_MS = 320, LEAST_MS = 600;
/** Something waits, and her hands are up: she comes to the end of it sooner, and nobody sees a hand vanish. */
const HURRY = 1.5;

/**
 * Nidhi, seen (2026-12-25). She answers with her face: each film is one expression, chosen by what was said and what happened (`utils/nidhiFeelings`). Her lips
 * do not go with her voice; the owner found a mouth that only moves worse than one that rests.
 *
 * Two films are enough: one is seen, the other is made ready and melts in over it. All of them begin and end in the same pose, so there is no jump. Until the
 * first one is here, and where none is wanted, the photo is there.
 */
export default function Face({ mood, seen, soon, onWhole }: { /** She does what she was asked to do ("dance cheyyi"): the room gives her its height, and takes it back after it. */ onWhole?: (on: boolean) => void; mood: Mood; /** The talk, for what happens in it. */ seen?: NidhiState; /** Films that are needed next: fetched before the others. */ soon?: readonly Feeling[] }) {
  const [still] = useState(wantsStill);
  const [moves, setMoves] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const director = useRef<Director>();
  director.current ??= new Director((f) => { if (filmReady(f)) return true; wish(f); return false; });
  const doing = useRef<{ now: Doing; since: number }>({ now: DOING[mood], since: 0 });
  if (doing.current.now !== DOING[mood]) doing.current = { now: DOING[mood], since: performance.now() };

  const was = useRef(seen);
  useEffect(() => {
    if (seen && was.current && seen !== was.current) director.current!.tell(cuesOf(was.current, seen), performance.now());
    was.current = seen;
  }, [seen]);

  const whole = useRef(onWhole);
  whole.current = onWhole;

  useEffect(() => (still ? undefined : fetchFilms(soon ?? [])), [still, soon]);

  useEffect(() => {
    const el = box.current;
    if (still || !el) return;
    const two = [...el.querySelectorAll("video")];
    let on = -1, film: Feeling | null = null, began = 0, forDoing: Doing | null = null, coming = false, gone = false;
    const show = async (f: Feeling) => {
      const url = filmReady(f)!, next = on === 0 ? 1 : 0, v = two[next], old = two[on] as HTMLVideoElement | undefined;
      coming = true;
      forDoing = doing.current.now;
      try {
        if (v.src !== url) v.src = url; else v.currentTime = 0;
        v.playbackRate = 1;
        await v.play();
        await drawn(v);
      } catch { /* power saving, or the page is hidden: what is seen stays, and it is tried again */
        if (v.error && v.src === url) filmRefused(f);
        coming = false; began = performance.now(); if (on < 0) film = null; return;
      }
      coming = false;
      if (gone) { v.pause(); return; }
      on = next; film = f; began = performance.now();
      v.dataset.on = ""; v.dataset.feeling = f;
      if (old) { delete old.dataset.on; setTimeout(() => { if (two[on] !== old) old.pause(); }, MELT_MS + 60); }
      setMoves(true);
    };
    const look = () => {
      if (coming || gone || document.hidden) return;
      const t = performance.now(), v = two[on] as HTMLVideoElement | undefined, d = director.current!, { now, since } = doing.current;
      const over = !v || v.ended || (v.duration > 0 && v.duration - v.currentTime < AHEAD_S * v.playbackRate) || (v.paused && t - began > 1_000);
      if (!over) {
        if (t - began < LEAST_MS) return;
        const pressed = d.presses(film, t), other = now !== forDoing && t - since > HOLDS_MS;
        if (!pressed && !(other && film && isQuietFilm(film))) { if ((other || d.waits(t)) && v.playbackRate === 1 && film !== "hello") v.playbackRate = HURRY; return; }
      }
      // In a low room she is a small round picture, and nobody saw her dance: the room opens first. Only one as low as a phone held sideways cannot.
      const opens = !!whole.current && (el.closest(".nd-room")?.clientHeight ?? 0) > 330 && d.shows(t);
      const small = !opens && (el.parentElement?.clientHeight ?? 0) < el.clientWidth * 0.6, f = d.next(now, t, small);
      whole.current?.(d.asked);
      if (f) void show(f);
    };
    const timer = setInterval(look, 80), unwatch = watchFilms(look);
    look();
    return () => { gone = true; clearInterval(timer); unwatch(); for (const v of two) { v.pause(); v.removeAttribute("src"); v.load(); } };
  }, [still]);

  return (
    <div className="nd-face" ref={box} aria-hidden="true">
      <img src={STILL} alt="" decoding="async" draggable={false} data-breathes={moves ? undefined : ""} />
      {!still && [0, 1].map((n) => <video key={n} muted playsInline preload="auto" disablePictureInPicture tabIndex={-1} />)}
    </div>
  );
}

/** Its first picture is on the screen, or as good as: a phone that does not say so has it a moment after it plays. */
const drawn = (v: HTMLVideoElement): Promise<void> => new Promise((done) => {
  const of = v as HTMLVideoElement & { requestVideoFrameCallback?: (fn: () => void) => number };
  if (of.requestVideoFrameCallback) of.requestVideoFrameCallback(() => done());
  setTimeout(done, of.requestVideoFrameCallback ? 400 : 70);
});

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
