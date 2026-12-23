import { useEffect, useRef, useSyncExternalStore } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { motion, useIsPresent } from "framer-motion";
import { Bell, Eraser, X } from "lucide-react";
import HeyRows from "@/components/money/nidhi/HeyRows";
import Voices from "@/components/money/nidhi/Voices";
import { hush, isQuiet, watchSay } from "@/components/money/nidhi/say";
import { usePull } from "@/components/money/pull";
import { onEscape, shortDay, useGiveFocusBack } from "@/components/money/screen";
import type { KeptReminder } from "@/utils/moneyReminders";

/**
 * Her voice, what she keeps in mind, an empty talk, and where the words go. It comes up under her picture and never over it: a voice belongs to a face,
 * and her lips move with the one that is tried.
 */
export default function RoomMenu({ box, hey, live, canClear, today, reminders, onForgetReminder, onVoice, onQuiet, onSilence, onClear, onClose }: {
  /** The room: it is drawn inside it, and closes with it. */
  box: HTMLElement | null;
  /** Opened to teach her name. */
  hey?: boolean;
  /** She is talking herself: another voice begins with the next talk. */
  live: boolean;
  canClear: boolean; today: string; reminders: KeptReminder[];
  onForgetReminder: (r: KeptReminder) => void; onVoice: () => void; onQuiet: () => void; /** Her own talk ends: the microphone is needed to teach "Hey <her name>". */ onSilence: () => void; onClear: () => void; onClose: () => void;
}) {
  const present = useIsPresent();
  const quiet = useSyncExternalStore(watchSay, isQuiet);
  const sheet = useRef<HTMLDivElement>(null);
  const pull = usePull(sheet, onClose);
  const giveFocusBack = useGiveFocusBack();
  useEffect(() => (present ? hush : undefined), [present]);
  return (
    <Dialog.Root open={present} onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal forceMount container={box}>
        <Dialog.Overlay forceMount asChild>
          <motion.div className="nd-veil" style={{ pointerEvents: present ? "auto" : "none" }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.24, ease: "easeOut" }} />
        </Dialog.Overlay>
        <Dialog.Content forceMount asChild aria-describedby={undefined} onCloseAutoFocus={giveFocusBack} onKeyDown={onEscape(onClose)}
          onOpenAutoFocus={(e) => { e.preventDefault(); sheet.current?.focus({ preventScroll: true }); }}>
          <motion.div ref={sheet} className="nd-menu" tabIndex={-1} style={{ outline: "none" }} data-test="nidhi-menu" {...(!present && { inert: "" })}
            initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%", transition: { type: "spring", bounce: 0, duration: 0.3 } }} transition={{ type: "spring", bounce: 0, duration: 0.4 }} {...pull.sheet}>
            <div className="nd-menu-head" {...pull.hold}>
              <i aria-hidden="true" />
              <Dialog.Title>Her voice{live && <small>From the next talk</small>}</Dialog.Title>
              <button type="button" className="mn-round is-small" onClick={onClose} aria-label="Close" data-test="nidhi-menu-x"><X size={16} strokeWidth={2.6} aria-hidden="true" /></button>
            </div>
            <div className="nd-menu-in">
              <Voices test="nidhi-voice" silent={live} onPick={onVoice} />
              {/* Where the room is too low for the key beside this menu (`nidhi.css`). */}
              <label className="nd-row nd-sound"><span>Her sound</span><input type="checkbox" role="switch" className="mn-switch" checked={!quiet} onChange={onQuiet} data-test="nidhi-sound" /></label>
              <HeyRows open={present} show={hey} onSilence={onSilence} />
              {reminders.length > 0 && (
                <>
                  <h3>Reminders</h3>
                  <ul className="nd-keeps" data-test="nidhi-reminders">
                    {reminders.map((r) => (
                      <li key={r.id}><Bell size={16} strokeWidth={2.2} aria-hidden="true" /><span>{r.what} <small>{r.date === today ? "Today" : shortDay(r.date)}</small></span>
                        <button type="button" className="nd-x" onClick={() => onForgetReminder(r)} aria-label={`Take away: ${r.what}`} data-test="nidhi-reminder-x"><X size={15} strokeWidth={2.6} aria-hidden="true" /></button></li>
                    ))}
                  </ul>
                </>
              )}
              {canClear && <button type="button" className="nd-row" onClick={onClear} data-test="nidhi-new"><span>Clear this talk<small>What is saved stays saved.</small></span><Eraser size={19} strokeWidth={2} aria-hidden="true" /></button>}
              <p className="nd-small">What you say, type or show here goes to Google's Gemini on its free plan; Google may use it to make its products better. Names of clients in your book are not sent, and a bank statement never is.</p>
            </div>
          </motion.div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
