import { useEffect, useRef } from "react";
import { FACE } from "@/components/money/nidhi/clips";
import { FILMED, addressOf, filmOf, filmRefused, wantsStill } from "@/components/money/nidhi/films";
import type { Feeling } from "@/utils/nidhiFeelings";
import "@/components/money/nidhi/face.css";

/**
 * Her small round photo, which answers with one expression and is the photo again (2026-12-25). The photo is a square out of the very picture every film begins
 * and ends in, so the film lies over it exactly (`face.css`) and nothing jumps. The film is asked for only when the face is in sight; without one, with data
 * saving or less movement wanted, she stays the photo.
 */
export default function SmallFace({ feels, turn = 0, className }: { /** What she shows, the best one first; null = only the photo. */ feels: readonly Feeling[] | null; /** Another number: once more. */ turn?: number | string; className?: string }) {
  const film = feels?.find((f) => FILMED.has(f)) ?? null;
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = video.current;
    if (!film || !v || wantsStill()) return;
    let gone = false, watch: IntersectionObserver | undefined, tries = 0;
    const play = async (): Promise<void> => {
      let url = "";
      try {
        url = await filmOf(film);
        if (gone) return;
        v.src = url;
        await v.play();
        if (!gone) v.dataset.on = "";
      } catch {
        if (gone || !v.error || v.src !== url || ++tries > 1) return; // no internet, or the phone saves power: the photo is there
        filmRefused(film); // this browser plays none out of its memory: once more, by its address
        v.src = addressOf(film);
        await v.play().then(() => { if (!gone) v.dataset.on = ""; }, () => undefined);
      }
    };
    const over = () => { delete v.dataset.on; };
    v.addEventListener("ended", over);
    if (typeof IntersectionObserver === "undefined") void play();
    else {
      watch = new IntersectionObserver((seen) => { if (seen.some((s) => s.isIntersecting)) { watch!.disconnect(); void play(); } }, { threshold: 0.9 });
      watch.observe(v.parentElement!);
    }
    return () => { gone = true; watch?.disconnect(); v.removeEventListener("ended", over); delete v.dataset.on; v.pause(); v.removeAttribute("src"); v.load(); };
  }, [film, turn]);
  return (
    <span className={`nf${className ? ` ${className}` : ""}`} aria-hidden="true" data-feeling={film ?? undefined}>
      <img src={FACE} alt="" decoding="async" draggable={false} />
      {film && <video ref={video} muted playsInline preload="none" disablePictureInPicture tabIndex={-1} />}
    </span>
  );
}
