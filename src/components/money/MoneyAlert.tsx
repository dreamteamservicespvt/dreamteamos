import * as Alert from "@radix-ui/react-alert-dialog";
import { AnimatePresence, MotionConfig, motion, useIsPresent } from "framer-motion";
import { onEscape, useBackCloses, useGiveFocusBack, type OpenQuestion } from "@/components/money/screen";

/** The "are you sure" of the money screen, drawn like its sheets. Used only for what cannot be taken back, or is not what it looks like. */

/** `overLock`: asked by the DTS Money app itself, also from its lock ("Sign out?"). What the page asks stays under the lock, with its figures. */
export default function MoneyAlert({ question, overLock }: { question: OpenQuestion | null; overLock?: boolean }) {
  return <AnimatePresence>{question && <AlertCard key="alert" {...question} level={overLock ? 210 : 60} />}</AnimatePresence>;
}

function AlertCard({ title, text, action, calm, answer, level }: OpenQuestion & { level: number }) {
  const present = useIsPresent();
  const giveFocusBack = useGiveFocusBack();
  useBackCloses(() => answer(false), present);
  return (
    <MotionConfig reducedMotion="user">
      <Alert.Root open={present} onOpenChange={(o) => { if (!o) answer(false); }}>
        <Alert.Portal forceMount>
          <Alert.Overlay forceMount asChild>
            <motion.div className="mn mn-scrim" style={{ zIndex: level }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} />
          </Alert.Overlay>
          <div className="mn mn-alert-wrap" style={{ zIndex: level }}>
            {/* Not `asChild`: the installed Alert.Content puts a second child beside ours, and `asChild` takes only one. */}
            <Alert.Content forceMount className="mn-alert-box" onCloseAutoFocus={giveFocusBack} onKeyDown={onEscape(() => answer(false))}>
              <motion.div className="mn-alert" initial={{ opacity: 0, scale: 1.08 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.14 } }}
                transition={{ type: "spring", bounce: 0, duration: 0.3 }}>
                <Alert.Title>{title}</Alert.Title>
                <Alert.Description>{text}</Alert.Description>
                <div className="mn-two">
                  <Alert.Cancel asChild><button type="button" className="mn-btn">Cancel</button></Alert.Cancel>
                  {/* A plain button: Radix's Action also closes the dialog, which would answer "no" after this "yes". */}
                  <button type="button" className={`mn-btn ${calm ? "is-solid" : "is-danger"}`} onClick={() => answer(true)}>{action}</button>
                </div>
              </motion.div>
            </Alert.Content>
          </div>
        </Alert.Portal>
      </Alert.Root>
    </MotionConfig>
  );
}
