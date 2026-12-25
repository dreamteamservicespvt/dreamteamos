import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { MotionConfig, motion, useDragControls, useIsPresent, type PanInfo } from "framer-motion";
import { ChevronLeft, X } from "lucide-react";
import { liftSpeed, onEscape, useBackCloses, useGiveFocusBack, useKeyboardRoom, useMedia, type Trail } from "@/components/money/screen";

/**
 * The one sheet of the money screen: it slides up from the bottom on a phone and can be pulled down to close; on a desktop
 * it is a centred card. Every form and detail uses it, so they all open, scroll, trap the keyboard and close alike.
 *
 * Render it inside `<AnimatePresence>`. While it leaves only its picture is still moving: the page under it takes taps again at
 * once, so the next thing can be opened without waiting for the last one to go.
 *
 * The heading and the footer stay put and the middle scrolls, so the save button is always in reach — also above an open
 * keyboard, which on a phone covers the bottom of the page without telling it (`--mn-kb`).
 */

/** How much further a flick (px per ms) would have carried the sheet (Apple's projection, at 0.994 per ms): a quick short pull closes it too. */
const thrown = (speed: number) => speed * (0.994 / (1 - 0.994));

export default function MoneySheet({ title, onClose, onBack, locked = false, onSubmit, onPaste, onDrop, focusRef, footer, onPull, children }: {
  title: string;
  onClose: () => void;
  /** Shows a back arrow, for a step inside the sheet. Escape goes back too. */
  onBack?: () => void;
  /** Something is being saved or uploaded: nothing closes the sheet. */
  locked?: boolean;
  /** Makes the whole sheet a form. */
  onSubmit?: (e: React.FormEvent) => void;
  onPaste?: (e: React.ClipboardEvent) => void;
  onDrop?: (e: React.DragEvent) => void;
  /** Focused on opening, on a computer only: on a phone it would throw the keyboard over a sheet nobody has read yet. */
  focusRef?: React.RefObject<HTMLElement>;
  footer?: React.ReactNode;
  /** A finger pulls what is in the sheet: a number pad in the footer makes room then. */
  onPull?: () => void;
  children: React.ReactNode;
}) {
  const desktop = useMedia("(min-width: 640px)");
  const present = useIsPresent();
  const grab = useDragControls();
  const giveFocusBack = useGiveFocusBack();
  const sheet = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);
  const touched = useRef(0);

  useKeyboardRoom();

  // Radix would keep the page locked until the picture is gone.
  useEffect(() => { if (!present) document.body.style.removeProperty("pointer-events"); }, [present]);

  const close = () => { if (!locked) onClose(); };
  // On its way out it saves nothing: a second tap there made the same entry twice, where a browser does not know `inert`.
  const submit = (e: React.FormEvent) => { if (present) onSubmit?.(e); else e.preventDefault(); };
  /** "Done" on a phone's keyboard only puts it away: saving is the button's, or an entry is in the book before its account or day was looked at. */
  const typed = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter" || !(e.target instanceof HTMLInputElement) || !window.matchMedia?.("(pointer: coarse)").matches) return;
    e.preventDefault();
    e.target.blur();
  };
  useBackCloses(onBack && !locked ? onBack : close, present);
  // The finger's own events. Framer's velocity counts from the last frame it drew, which in Safari can be long before the touch: a
  // quick flick read eight times too slow there, and the sheet came back up (measured 2026-12-22).
  const trail = useRef<Trail>([]);
  const released = (e: Event, info: PanInfo) => {
    const speed = liftSpeed([...trail.current, { at: e.timeStamp, pos: info.point.y }], e.timeStamp);
    if (speed >= 0 && info.offset.y + thrown(speed) > (sheet.current?.offsetHeight ?? 600) / 4) close();
  };

  const inside = (
    <>
      <div className="mn-sheet-head" data-scrolled={scrolled || undefined}
        onPointerDown={(e) => { if (!desktop && !locked) { trail.current = [{ at: e.timeStamp, pos: e.pageY }]; grab.start(e); } }}
        onPointerMove={(e) => { if (e.buttons) trail.current.push({ at: e.timeStamp, pos: e.pageY }); }}>
        <span className="mn-grab" aria-hidden="true" />
        {onBack ? <button type="button" className="mn-round" onClick={onBack} aria-label="Back"><ChevronLeft size={22} /></button> : <span />}
        <Dialog.Title>{title}</Dialog.Title>
        <button type="button" className="mn-round" onClick={close} aria-label="Close"><X size={19} strokeWidth={2.4} /></button>
      </div>
      <div className="mn-sheet-body" onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 2)}
        onTouchStart={onPull && ((e) => { touched.current = e.touches[0]?.clientY ?? 0; })} onTouchMove={onPull && ((e) => { if (Math.abs((e.touches[0]?.clientY ?? 0) - touched.current) > 14) onPull(); })}>{children}</div>
      {footer && <div className="mn-sheet-foot">{footer}</div>}
    </>
  );

  return (
    <MotionConfig reducedMotion="user">
      <Dialog.Root open={present} onOpenChange={(open) => { if (!open) close(); }}>
        <Dialog.Portal forceMount>
          <Dialog.Overlay forceMount asChild>
            <motion.div className="mn mn-scrim" style={{ pointerEvents: present ? "auto" : "none" }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.24, ease: "easeOut" }} />
          </Dialog.Overlay>
          <div className="mn mn-sheet-wrap" {...(!present && { inert: "" })}>
            <Dialog.Content forceMount asChild aria-describedby={undefined}
              onEscapeKeyDown={(e) => { if (onBack && !locked) { e.preventDefault(); onBack(); } }}
              // The news that drops in from above lies outside the sheet: a tap on it, or pushing it away, is no wish to close what is being typed.
              onInteractOutside={(e) => { if ((e.target as Element | null)?.closest?.(".mn-banner-wrap")) e.preventDefault(); }}
              onKeyDown={onEscape(onBack && !locked ? onBack : close)}
              onCloseAutoFocus={giveFocusBack}
              onOpenAutoFocus={(e) => { e.preventDefault(); (desktop && focusRef?.current ? focusRef.current : sheet.current)?.focus({ preventScroll: true }); }}>
              <motion.div ref={sheet} className="mn-sheet" tabIndex={-1} style={{ outline: "none" }}
                initial={desktop ? { opacity: 0, scale: 0.95, y: 10 } : { y: "100%" }}
                animate={desktop ? { opacity: 1, scale: 1, y: 0 } : { y: 0 }}
                exit={desktop ? { opacity: 0, scale: 0.97, y: 4, transition: { duration: 0.16, ease: "easeIn" } } : { y: "100%", transition: { type: "spring", bounce: 0, duration: 0.34 } }}
                transition={{ type: "spring", bounce: 0, duration: desktop ? 0.34 : 0.44 }}
                drag={desktop ? false : "y"} dragControls={grab} dragListener={false} dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0.04, bottom: 1 }} dragTransition={{ bounceStiffness: 420, bounceDamping: 41 }} onDragEnd={released}>
                {onSubmit
                  ? <form noValidate onSubmit={submit} onKeyDown={typed} onPaste={onPaste} onDrop={onDrop} onDragOver={onDrop ? (e) => e.preventDefault() : undefined}>{inside}</form>
                  : <div className="mn-sheet-in">{inside}</div>}
              </motion.div>
            </Dialog.Content>
          </div>
        </Dialog.Portal>
      </Dialog.Root>
    </MotionConfig>
  );
}
