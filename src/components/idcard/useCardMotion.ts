/**
 * How the ID card moves: one small loop that knows the card's angle and speed, and writes them on the parts.
 *
 * Written by hand instead of with CSS transitions, because a finger may take hold of the card in the
 * middle of any movement, and the light, the shadow and the dial must follow the true angle. Only
 * transforms and opacity change, so a mid-range phone keeps up; the loop stops when the card rests, and
 * at rest the face lies exactly flat: the QR and the barcode stay readable.
 */
import { useCallback, useEffect, useRef } from "react";

/** Degrees a pixel of dragging turns the card, for a card 300 px wide. */
const PER_PIXEL = 0.6;
const LEAN = 9;
const BUILD_MS = 1500;
/** Where the card stands when it starts to be made. */
const BUILD_FROM = -68;

/**
 * The side a let-go card comes to rest on: where its speed would carry it, but never past the next one.
 * However hard the swipe, front goes to back: a full turn that ends where it began looks like a fault.
 */
export function restingSide(angle: number, speed: number): number {
  const side = Math.round((angle + speed * 0.24) / 180);
  return Math.max(Math.floor(angle / 180), Math.min(Math.ceil(angle / 180), side));
}

/** 0 = front, 1 = back, whichever way round it went: the true angle away from the front, over 180. */
export const dialPlace = (angle: number) => Math.abs(((((angle + 180) % 360) + 360) % 360) - 180) / 180;

const calm = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
const clamp = (v: number, by: number) => Math.max(-by, Math.min(by, v));
const settle = (t: number) => 1 - (1 - t) ** 3.4;

export interface CardMotion {
  /** Turn by one side: 1 to the right, -1 to the left. */
  turn: (way: 1 | -1) => void;
  /** The mouse over the card, or the phone's own lean: -1 … 1. */
  lean: (x: number, y: number) => void;
  grab: () => void;
  drag: (dx: number, dy: number, width: number) => void;
  letGo: () => void;
  /** Show it being made: once, when the faces are drawn. */
  build: () => void;
}

export function useCardMotion(stage: React.RefObject<HTMLElement>, onSide: (side: number) => void): CardMotion {
  const told = useRef(onSide);
  told.current = onSide;
  const s = useRef({
    angle: 0, speed: 0, side: 0, x: 0, y: 0, toX: 0, toY: 0,
    held: false, from: 0, moves: [] as { at: number; angle: number }[], built: 1, buildFrom: 0, frame: 0, last: 0,
  });

  const paint = useCallback(() => {
    const el = stage.current;
    if (!el) return;
    const { angle, x, y, built } = s.current;
    const seen = angle + x;
    const rad = (seen * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const flat = Math.abs(sin) < 0.002 && Math.abs(y) < 0.05;
    const part = (name: string) => el.querySelector<HTMLElement>(`[data-part="${name}"]`);
    const set = (name: string, transform: string, opacity?: number) => {
      const p = part(name);
      if (!p) return;
      p.style.transform = transform;
      if (opacity !== undefined) p.style.opacity = opacity.toFixed(3);
    };
    el.dataset.up = cos < 0 ? "back" : "front";
    set("body", flat && cos > 0 ? "none" : `rotateX(${y.toFixed(2)}deg) rotateY(${seen.toFixed(2)}deg)`);
    // The light stands above, to the left: a face turned to it shines, one turned from it falls into shade.
    for (const [face, k] of [["front", 1], ["back", -1]] as const) {
      const f = sin * k;
      set(`${face}-shade`, "", flat ? 0 : Math.max(0, f) * 0.5 + Math.abs(f) * 0.08);
      set(`${face}-light`, `translate3d(${(-f * 34).toFixed(1)}%, ${(y * 0.8).toFixed(1)}%, 0)`, flat ? 0 : Math.min(1, Math.abs(f) * 2.4 + Math.abs(y) * 0.02));
    }
    const wide = Math.max(0.05, Math.abs(cos));
    set("shadow", `scaleX(${(0.12 + wide * 0.88).toFixed(3)})`);
    set("span", `scaleX(${wide.toFixed(3)})`);
    set("span-a", `translateX(${((1 - wide) * 50).toFixed(2)}%)`);
    set("span-b", `translateX(${((wide - 1) * 50).toFixed(2)}%)`);
    set("dial", `translateX(${(dialPlace(angle) * 100).toFixed(2)}%)`);
    const text = part("degrees");
    if (text) text.textContent = `${Math.round(dialPlace(angle) * 180)}°`;
    el.style.setProperty("--unbuilt", built < 1 ? `${((1 - built) * 100).toFixed(1)}%` : "0%");
    el.dataset.building = String(built < 1);
  }, [stage]);

  const run = useCallback(() => {
    const m = s.current;
    if (m.frame) return;
    m.last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.032, Math.max(0.001, (now - m.last) / 1000));
      m.last = now;
      if (m.built < 1) {
        m.built = Math.min(1, (now - m.buildFrom) / BUILD_MS);
        m.angle = BUILD_FROM * (1 - settle(m.built));
      } else if (!m.held) {
        // A soft spring: it passes the flat position by a hair and comes back, as a card on a pin does.
        m.speed += (-62 * (m.angle - m.side * 180) - 12.4 * m.speed) * dt;
        m.angle += m.speed * dt;
      }
      const ease = 1 - Math.exp(-dt * 11);
      m.x += (m.toX - m.x) * ease;
      m.y += (m.toY - m.y) * ease;
      const done = m.built === 1 && !m.held && Math.abs(m.speed) < 0.4 && Math.abs(m.angle - m.side * 180) < 0.06
        && Math.abs(m.toX - m.x) < 0.03 && Math.abs(m.toY - m.y) < 0.03;
      if (done) Object.assign(m, { angle: m.side * 180, speed: 0, x: m.toX, y: m.toY });
      paint();
      m.frame = done || m.held ? 0 : requestAnimationFrame(step);
    };
    m.frame = requestAnimationFrame(step);
  }, [paint]);

  useEffect(() => { paint(); const m = s.current; return () => { cancelAnimationFrame(m.frame); m.frame = 0; }; }, [paint]);

  const goTo = useCallback((side: number) => {
    const m = s.current;
    m.side = side;
    m.built = 1;
    told.current(side);
    if (calm()) { Object.assign(m, { angle: side * 180, speed: 0, x: 0, y: 0, toX: 0, toY: 0 }); paint(); } else run();
  }, [paint, run]);

  const api = useRef<CardMotion>();
  api.current ??= {
    turn: (way) => goTo(s.current.side + way),
    lean: (x, y) => {
      if (calm() || s.current.held) return;
      s.current.toX = clamp(x, 1) * LEAN;
      s.current.toY = clamp(-y, 1) * LEAN * 0.7;
      run();
    },
    grab: () => {
      const m = s.current;
      cancelAnimationFrame(m.frame);
      Object.assign(m, { frame: 0, held: true, built: 1, from: m.angle, speed: 0, moves: [{ at: performance.now(), angle: m.angle }] });
    },
    drag: (dx, dy, width) => {
      const m = s.current;
      if (!m.held) return;
      m.angle = m.from + (dx * PER_PIXEL * 300) / Math.max(200, width);
      m.toY = clamp(-dy / 14, 12);
      m.y += (m.toY - m.y) * 0.35;
      const at = performance.now();
      m.moves = [...m.moves.filter((p) => at - p.at < 90), { at, angle: m.angle }];
      if (!m.frame) m.frame = requestAnimationFrame(() => { m.frame = 0; paint(); });
    },
    letGo: () => {
      const m = s.current;
      if (!m.held) return;
      cancelAnimationFrame(m.frame);
      const at = performance.now();
      const first = m.moves.find((p) => at - p.at < 90);
      Object.assign(m, { frame: 0, held: false, toX: 0, toY: 0 });
      m.speed = first && at - first.at > 4 ? clamp(((m.angle - first.angle) / (at - first.at)) * 1000, 1500) : 0;
      if (calm()) m.speed = 0;
      goTo(restingSide(m.angle, m.speed));
    },
    build: () => {
      if (calm()) { paint(); return; }
      Object.assign(s.current, { built: 0, buildFrom: performance.now(), angle: BUILD_FROM });
      paint();
      run();
    },
  };
  return api.current;
}
