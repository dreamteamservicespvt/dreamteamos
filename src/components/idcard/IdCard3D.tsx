/**
 * The ID card as a thing in the hand, on the sheet it is made from.
 *
 * ── The idea ("Just dream big, we build it") ──
 * The company's own line stands on every card, so the page does it: first there is only the plan of the
 * card, its outline, axis and true size (54 × 90 mm), and then the card is built on it from the bottom up
 * under a line of light in the three colours of its foot. The plan stays behind the card and works: the
 * width line shows how wide the card stands to you while it turns, and the dial under it is a protractor
 * between Front and Back.
 *
 * Drag turns it and lets it run on, a tap or Enter / Space shows the other side, the arrows turn it left
 * and right. The faces are canvases (`utils/idCardArt`), so the details also stand as text for a screen reader.
 */
import { useEffect, useRef, useState } from "react";
import { Smartphone } from "lucide-react";
import { drawCardBack, drawCardFront, type CardFace } from "@/utils/idCardArt";
import { prettyDate } from "@/utils/idCard";
import { useCardMotion } from "./useCardMotion";
import "./idCard3d.css";

/** The card's core, layer by layer: 0.76 mm of a 54 mm card, so about 4 px of a 300 px one. */
const CORE = [-2, -1.33, -0.67, 0, 0.67, 1.33, 2];

type AskingEvent = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<"granted" | "denied"> };
const phoneLean = () => (typeof DeviceOrientationEvent === "undefined" || !window.matchMedia?.("(pointer: coarse)").matches
  || window.matchMedia("(prefers-reduced-motion: reduce)").matches ? null : (DeviceOrientationEvent as AskingEvent));

export default function IdCard3D({ card, ended = false }: {
  /** Null while it is still being asked for: the plan stands there already. */
  card: CardFace | null;
  /** The card is no longer valid: grey, with the words across it. */
  ended?: boolean;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const front = useRef<HTMLCanvasElement>(null);
  const back = useRef<HTMLCanvasElement>(null);
  const press = useRef<{ x: number; y: number; id: number; dragging: boolean } | null>(null);
  const [ready, setReady] = useState(false);
  const [side, setSide] = useState(0);
  const isBack = Math.abs(side % 2) === 1;
  const motion = useCardMotion(stage, setSide);

  const { employeeId, code, name, role, photoUrl, joiningDate, phone, emergencyPhone, city } = card ?? ({} as Partial<CardFace>);
  useEffect(() => {
    if (!employeeId) return;
    let alive = true;
    const face = { employeeId, code, name, role, photoUrl, joiningDate, phone, emergencyPhone, city } as CardFace;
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
  useEffect(() => { if (ready) motion.build(); }, [ready, motion]);

  // ── The phone's own lean ──
  // An iPhone asks the person before it tells how it is held, so that is a button and never happens by
  // itself. Others just tell. The way the phone is held now counts as straight, slowly followed.
  const [asks, setAsks] = useState(() => typeof phoneLean()?.requestPermission === "function");
  const [listening, setListening] = useState(() => !!phoneLean() && !asks);
  useEffect(() => {
    if (!listening || !ready) return;
    let zero: { x: number; y: number } | null = null;
    const on = (e: DeviceOrientationEvent) => {
      if (e.gamma === null || e.beta === null) return;
      zero ??= { x: e.gamma, y: e.beta };
      const [x, y] = [e.gamma - zero.x, e.beta - zero.y];
      zero = { x: zero.x + x * 0.02, y: zero.y + y * 0.02 };
      if (!press.current && Math.abs(x) < 60 && Math.abs(y) < 60) motion.lean(x / 24, y / 24);
    };
    window.addEventListener("deviceorientation", on);
    return () => window.removeEventListener("deviceorientation", on);
  }, [listening, ready, motion]);
  const askPhone = () => {
    setAsks(false);
    phoneLean()?.requestPermission?.().then((answer) => setListening(answer === "granted")).catch(() => {});
  };

  const show = (toBack: boolean) => { if (toBack !== isBack) motion.turn(toBack ? 1 : -1); };
  const release = () => {
    if (press.current?.dragging) motion.letGo();
    else motion.lean(0, 0);
  };

  return (
    <div ref={stage} className="idc-stage" data-ready={ready} data-ended={ended} data-test="id-card-stage">
      <div className="idc-sheet">
        <div className="idc-plan" aria-hidden>
          <span className="idc-axis" />
          <span className="idc-outline"><i /><i /><i /><i /></span>
          <span className="idc-w"><i data-part="span" /><b data-part="span-a" /><b data-part="span-b" /><em>54 mm</em></span>
          <span className="idc-h"><i /><b /><b /><em>90 mm</em></span>
        </div>
        <div className="idc-floor" aria-hidden><span data-part="shadow" /></div>
        <div
          className="idc"
          role="button"
          tabIndex={ready ? 0 : -1}
          aria-label={!ready ? "The ID card is opening." : isBack ? "Back of the ID card. Press to see the front." : "Front of the ID card. Press to see the back."}
          data-test="id-card-3d"
          data-ready={ready}
          data-side={isBack ? "back" : "front"}
          onPointerDown={(e) => {
            if (!ready || e.button > 0 || press.current) return;
            press.current = { x: e.clientX, y: e.clientY, id: e.pointerId, dragging: false };
          }}
          onPointerMove={(e) => {
            const from = press.current;
            const box = e.currentTarget;
            if (from && from.id === e.pointerId) {
              const [dx, dy] = [e.clientX - from.x, e.clientY - from.y];
              if (!from.dragging && Math.abs(dx) > 7) {
                from.dragging = true;
                from.x = e.clientX;
                box.setPointerCapture?.(e.pointerId);
                motion.grab();
              }
              if (from.dragging) motion.drag(e.clientX - from.x, dy, box.offsetWidth);
            } else if (e.pointerType === "mouse") {
              const r = box.getBoundingClientRect();
              motion.lean(((e.clientX - r.left) / r.width - 0.5) * 2, ((e.clientY - r.top) / r.height - 0.5) * 2);
            }
          }}
          onPointerUp={release}
          onPointerCancel={() => { release(); press.current = null; }}
          onPointerLeave={() => { if (!press.current?.dragging) { press.current = null; motion.lean(0, 0); } }}
          onClick={(e) => {
            const from = press.current;
            press.current = null;
            if (!ready || from?.dragging) return;
            const r = e.currentTarget.getBoundingClientRect();
            motion.turn(e.clientX && e.clientX < r.left + r.width / 2 ? -1 : 1);
          }}
          onKeyDown={(e) => {
            const way = ({ Enter: 1, " ": 1, ArrowRight: 1, ArrowLeft: -1 } as Record<string, 1 | -1>)[e.key];
            if (!way || e.repeat || !ready) return;
            e.preventDefault();
            motion.turn(way);
          }}
        >
          <div className="idc-body" data-part="body">
            {CORE.map((z) => <span key={z} className="idc-core" style={{ transform: `translateZ(${z}px)` }} />)}
            {(["front", "back"] as const).map((face) => (
              <div key={face} className={`idc-face idc-${face}`}>
                <canvas ref={face === "front" ? front : back} aria-hidden data-test={`id-card-${face}`} />
                {ended && <span className="idc-ended">NO LONGER VALID</span>}
                <span className="idc-shade" data-part={`${face}-shade`} />
                <span className="idc-light" data-part={`${face}-light`} />
              </div>
            ))}
            <span className="idc-scan" />
          </div>
        </div>
      </div>

      <div className="idc-dial" role="group" aria-label="Side of the card">
        <button type="button" disabled={!ready} aria-pressed={!isBack} onClick={() => show(false)} data-test="card-front-button">Front</button>
        <span className="idc-ruler" aria-hidden><span data-part="dial"><i /><em data-part="degrees">0°</em></span></span>
        <button type="button" disabled={!ready} aria-pressed={isBack} onClick={() => show(true)} data-test="card-back-button">Back</button>
      </div>
      {asks && ready && (
        <button type="button" className="idc-ask" onClick={askPhone} data-test="card-phone-lean"><Smartphone size={15} /> Move it with the phone</button>
      )}

      {card && (
        <dl className="sr-only">
          <dt>Employee Name</dt><dd>{name}</dd>
          <dt>Role</dt><dd>{role}</dd>
          <dt>Employee Code</dt><dd>{employeeId}</dd>
          <dt>Join Date</dt><dd>{prettyDate(joiningDate)}</dd>
          <dt>Contact No</dt><dd>{phone}</dd>
          <dt>Emergency No</dt><dd>{emergencyPhone}</dd>
          <dt>City</dt><dd>{city}</dd>
        </dl>
      )}
    </div>
  );
}
