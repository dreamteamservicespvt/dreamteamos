/**
 * The ID card as a thing in the hand: it turns in, leans a little under the finger or the mouse, and
 * shows its other side on a tap, Enter or Space.
 *
 * The faces are canvases (`utils/idCardArt`), so the details also stand as text for a screen reader.
 */
import { useEffect, useRef, useState } from "react";
import { drawCardBack, drawCardFront, type CardFace } from "@/utils/idCardArt";
import { prettyDate } from "@/utils/idCard";
import "./idCard3d.css";

const LEAN = 11;

export default function IdCard3D({ card, ended = false, onTurn }: {
  card: CardFace;
  /** The card is no longer valid: grey, with the words across it. */
  ended?: boolean;
  /** Told which side is up, so the page can word its hint. */
  onTurn?: (back: boolean) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const front = useRef<HTMLCanvasElement>(null);
  const back = useRef<HTMLCanvasElement>(null);
  const press = useRef<{ x: number; y: number } | null>(null);
  const [ready, setReady] = useState(false);
  /** Counted, not on/off: every tap turns the card on in the same direction. */
  const [turns, setTurns] = useState(0);
  const [held, setHeld] = useState(false);
  const isBack = turns % 2 === 1;

  // ── Why the hidden side is switched off by hand ──
  // `backface-visibility` alone is not enough: a browser that draws without 3D layers ignores it and
  // showed the back, mirrored, over the front. So while the card moves, its real angle decides the side.
  useEffect(() => {
    const el = box.current;
    if (!el || !ready) return;
    const layers = [...el.querySelectorAll<HTMLElement>(".idc-enter, .idc-turn")];
    const look = () => {
      let facing = 1;
      if (typeof DOMMatrix !== "undefined") {
        const angle = layers.reduce((m, layer) => {
          const t = getComputedStyle(layer).transform;
          return t && t !== "none" ? m.multiply(new DOMMatrix(t)) : m;
        }, new DOMMatrix());
        facing = angle.m33;
      }
      el.dataset.up = facing < 0 ? "back" : "front";
    };
    const until = performance.now() + 1400;
    let frame = 0;
    const step = () => {
      look();
      if (performance.now() < until) frame = requestAnimationFrame(step);
      else el.dataset.up = isBack ? "back" : "front";
    };
    step();
    return () => cancelAnimationFrame(frame);
  }, [ready, isBack, turns]);

  const { employeeId, code, name, role, photoUrl, joiningDate, phone, emergencyPhone, city } = card;
  useEffect(() => {
    let alive = true;
    const face = { employeeId, code, name, role, photoUrl, joiningDate, phone, emergencyPhone, city };
    // Drawn aside and copied over in one go: a change never shows a half-drawn card.
    void (async () => {
      const [a, b] = [document.createElement("canvas"), document.createElement("canvas")];
      await Promise.all([drawCardFront(a, face), drawCardBack(b, face)]);
      if (!alive) return;
      for (const [from, to] of [[a, front.current], [b, back.current]] as const) {
        if (!to) continue;
        to.width = from.width;
        to.height = from.height;
        to.getContext("2d")?.drawImage(from, 0, 0);
      }
      setReady(true);
    })().catch((err) => {
      console.error("[idCard3d] could not draw the card", err);
      if (alive) setReady(true);
    });
    return () => { alive = false; };
  }, [employeeId, code, name, role, photoUrl, joiningDate, phone, emergencyPhone, city]);

  const turn = () => {
    setTurns(turns + 1);
    onTurn?.(!isBack);
  };

  const lean = (e: React.PointerEvent) => {
    const el = box.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    el.style.setProperty("--tilt-y", `${((x - 0.5) * 2 * LEAN).toFixed(2)}deg`);
    el.style.setProperty("--tilt-x", `${((0.5 - y) * 2 * LEAN * 0.7).toFixed(2)}deg`);
    el.style.setProperty("--at-x", `${Math.round(x * 100)}%`);
    el.style.setProperty("--at-y", `${Math.round(y * 100)}%`);
    if (!held) setHeld(true);
  };
  const rest = () => {
    box.current?.style.setProperty("--tilt-x", "0deg");
    box.current?.style.setProperty("--tilt-y", "0deg");
    setHeld(false);
  };

  return (
    <>
      <div
        ref={box}
        className="idc"
        role="button"
        tabIndex={0}
        aria-label={isBack ? "Back of the ID card. Press to see the front." : "Front of the ID card. Press to see the back."}
        data-test="id-card-3d"
        data-ready={ready}
        data-side={isBack ? "back" : "front"}
        data-held={held}
        data-ended={ended}
        style={{ "--turn": `${turns * 180}deg` } as React.CSSProperties}
        onPointerDown={(e) => { press.current = { x: e.clientX, y: e.clientY }; lean(e); }}
        onPointerMove={lean}
        onPointerLeave={rest}
        onPointerCancel={rest}
        onPointerUp={(e) => { if (e.pointerType !== "mouse") rest(); }}
        onClick={(e) => {
          // Leaning the card with a finger or a pressed mouse is not a tap.
          const from = press.current;
          press.current = null;
          if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 12) return;
          turn();
        }}
        onKeyDown={(e) => {
          if (e.repeat || (e.key !== "Enter" && e.key !== " ")) return;
          e.preventDefault();
          turn();
        }}
      >
        <div className="idc-enter">
          <div className="idc-tilt">
            <div className="idc-turn">
              <span className="idc-edge" /><span className="idc-edge" /><span className="idc-edge" />
              <div className="idc-face idc-front">
                <canvas ref={front} aria-hidden data-test="id-card-front" />
                {ended && <span className="idc-ended">NO LONGER VALID</span>}
                <span className="idc-shine" />
              </div>
              <div className="idc-face idc-back">
                <canvas ref={back} aria-hidden data-test="id-card-back" />
                {ended && <span className="idc-ended">NO LONGER VALID</span>}
                <span className="idc-shine" />
              </div>
            </div>
          </div>
        </div>
      </div>
      <dl className="sr-only">
        <dt>Employee Name</dt><dd>{name}</dd>
        <dt>Role</dt><dd>{role}</dd>
        <dt>Employee Code</dt><dd>{employeeId}</dd>
        <dt>Join Date</dt><dd>{prettyDate(joiningDate)}</dd>
        <dt>Contact No</dt><dd>{phone}</dd>
        <dt>Emergency No</dt><dd>{emergencyPhone}</dd>
        <dt>City</dt><dd>{city}</dd>
      </dl>
    </>
  );
}
