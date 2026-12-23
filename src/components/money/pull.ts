import { useRef } from "react";
import { useDragControls, type PanInfo } from "framer-motion";
import { liftSpeed, type Trail } from "@/components/money/screen";

/**
 * Something that came up from the bottom and is pulled down again to put it away: Nidhi's room, the menu inside it. `hold` goes on what the finger takes
 * hold of, `sheet` on the `motion` element that moves. How fast the finger was comes from its own events (`liftSpeed`); a quick short pull is enough,
 * because what counts is how far it would have flown (165 = Apple's projection at 0.994 per ms).
 */
export function usePull(el: React.RefObject<HTMLElement>, onAway: () => void, on = true) {
  const controls = useDragControls();
  const trail = useRef<Trail>([]);
  return {
    hold: {
      onPointerDown: (e: React.PointerEvent) => { if (on) { trail.current = [{ at: e.timeStamp, pos: e.pageY }]; controls.start(e); } },
      onPointerMove: (e: React.PointerEvent) => { if (e.buttons) trail.current.push({ at: e.timeStamp, pos: e.pageY }); },
    },
    sheet: {
      drag: on ? ("y" as const) : false, dragControls: controls, dragListener: false, dragConstraints: { top: 0, bottom: 0 }, dragElastic: { top: 0.02, bottom: 1 },
      dragTransition: { bounceStiffness: 420, bounceDamping: 41 },
      onDragEnd: (e: Event, info: PanInfo) => {
        const speed = liftSpeed([...trail.current, { at: e.timeStamp, pos: info.point.y }], e.timeStamp);
        if (speed >= 0 && info.offset.y + speed * 165 > (el.current?.offsetHeight ?? 700) / 4) onAway();
      },
    },
  };
}
