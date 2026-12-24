import { useEffect, useRef, useState } from "react";
import type { FaceAsk, FaceEnd, FaceHint } from "@/money/face";

const WORDS: Record<FaceHint, string> = { load: "Getting ready…", look: "Look here", side: "Turn your head a little to one side", other: "Now to the other side", light: "A little more light", closer: "Come a little closer", blink: "Blink once", turn: "Turn your head a little", alone: "Only you in the picture" };

/** Why it did not work, in plain words. (`stopped`: the person chose something else, or left. They know.) */
export const FACE_SAID: Partial<Record<FaceEnd, string>> = {
  nobody: "No face was seen. Hold it in front of you, with light on your face.",
  other: "That did not look like you. Try again with more light.",
  still: "Try again, and blink once or turn your head a little.",
  camera: "The camera did not open. Allow it for this app in the browser's settings.",
  load: "The face check could not be loaded. Check the internet and try again.",
};

/**
 * The front camera in a round picture, a ring that fills, and one line of what to do: for learning a face (the settings) and for opening with it
 * (the lock). It runs as long as it is on the screen; taken off, the camera is off.
 */
export default function FaceRun({ uid, run, onEnd, onHint }: { /** What it says now. */ onHint?: (hint: FaceHint) => void; uid: string; /** `learnFace` or `checkFace`. */ run: (ask: FaceAsk) => Promise<FaceEnd>; onEnd: (end: FaceEnd) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [at, setAt] = useState<{ hint: FaceHint; part: number }>({ hint: "load", part: 0 });
  const ended = useRef(onEnd);
  ended.current = onEnd;
  const told = useRef(onHint);
  told.current = onHint;
  useEffect(() => {
    const stop = new AbortController(), gone = () => stop.signal.aborted;
    void run({ uid, video: video.current!, signal: stop.signal, tell: (hint, part) => { if (gone()) return; told.current?.(hint); setAt((was) => (was.hint === hint && was.part === part ? was : { hint, part })); } })
      .then((end) => { if (!gone()) ended.current(end); });
    return () => stop.abort();
  }, [uid, run]);
  return (
    <div className="mn-look" data-hint={at.hint} data-test="face-run">
      <span className="mn-look-ring" style={{ "--part": at.part } as React.CSSProperties} aria-hidden="true">
        <video ref={video} muted playsInline disablePictureInPicture tabIndex={-1} />
        <svg viewBox="0 0 100 100"><circle className="is-way" cx="50" cy="50" r="48" /><circle className="is-done" cx="50" cy="50" r="48" pathLength={100} /></svg>
      </span>
      <p role="status" data-test="face-line">{WORDS[at.hint]}</p>
    </div>
  );
}
