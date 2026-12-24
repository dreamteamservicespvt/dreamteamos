import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { IDLE_MINUTES, isLockedAfter } from "@/utils/appLock";
import { isAsking, keepLock, lockAfter, readLock, type LockKept } from "@/money/lock";
import { isPhone, passing } from "@/money/device";

/**
 * Is the app locked now? It starts locked. Only a page that loads itself again (an update) within the time allowed stays open, which is
 * why the moment it was last seen is kept until the app is closed, and forgotten the moment it locks.
 */
const SEEN = "dts.money.seen";
/** The phone's own PIN screen lies over the app, and its answer can come before the app is in sight again. Coming back from it is not coming back to the app. */
const JUST_OPENED_MS = 3000;
/** The phone was asked something by the app itself (a new key): its window may lie over the app as long as the question lives. */
const OWN_QUESTION_MS = 100_000;
const lastSeen = (): number | null => { const at = passing.get(SEEN); return at ? Number(at) : null; };

export function useAppLock(uid: string) {
  const [lock, setLock] = useState(() => readLock(uid));
  const armed = !!lock && lock.way !== "off";
  const [locked, setLocked] = useState(() => armed && isLockedAfter(lastSeen(), Date.now(), lockAfter()));
  // `left` starts from what was kept: the page may be loading itself again while nobody is looking.
  const now = useRef({ locked, left: lastSeen(), touched: Date.now(), opened: 0, own: 0 });
  /** Somebody showed who they are since the app was started: not only a page that loaded itself again. */
  const [proved, setProved] = useState(false);
  now.current.locked = locked;

  /** It locked in front of somebody, by hand or untouched: then the camera waits for a tap, or the face would open it again at once. */
  const [inFront, setInFront] = useState(false);
  const shut = useCallback((away?: boolean) => { passing.set(SEEN, null); setInFront(away !== true); setLocked(true); }, []);
  const open = useCallback(() => {
    const at = Date.now();
    Object.assign(now.current, { left: at, touched: at, opened: at });
    passing.set(SEEN, String(at));
    setLocked(false); setProved(true);
  }, []);
  /** Chosen, or set up again: the person has just shown who they are. */
  const change = useCallback((next: LockKept) => { keepLock(uid, next); setLock(next); open(); }, [uid, open]);
  /** The phone made a new key, and `lock.ts` kept it. */
  const again = useCallback(() => { setLock(readLock(uid)); open(); }, [uid, open]);

  useEffect(() => {
    if (!armed) return;
    const root = document.documentElement, state = now.current;
    const seen = () => { state.left = Date.now(); passing.set(SEEN, String(state.left)); };
    const onSight = () => {
      if (document.visibilityState === "hidden") {
        // In the phone's list of open apps the picture of this one shows no figures.
        if (isPhone) root.dataset.cover = "";
        if (!state.locked) seen();
        state.own = isAsking() ? Date.now() : 0;
        return;
      }
      const own = Date.now() - state.own < OWN_QUESTION_MS;
      state.own = 0;
      if (!state.locked && !own && Math.abs(Date.now() - state.opened) > JUST_OPENED_MS && isLockedAfter(state.left, Date.now(), lockAfter())) flushSync(() => shut(true)); // before the cover goes, or the figures would flash
      state.touched = Date.now();
      delete root.dataset.cover;
    };
    let noted = 0;
    const onTouch = () => {
      state.touched = Date.now();
      if (!state.locked && state.touched - noted > 5000) { noted = state.touched; passing.set(SEEN, String(noted)); }
    };
    const idle = setInterval(() => {
      // Talking with Nidhi, nobody touches the phone. She stops by herself when nobody is there (`services/nidhi`).
      if ("talk" in root.dataset) state.touched = Date.now();
      if (!state.locked && document.visibilityState === "visible" && Date.now() - state.touched > IDLE_MINUTES * 60_000) shut();
    }, 15_000);
    document.addEventListener("visibilitychange", onSight);
    window.addEventListener("pointerdown", onTouch, { passive: true, capture: true });
    window.addEventListener("keydown", onTouch, { passive: true, capture: true });
    return () => {
      clearInterval(idle);
      document.removeEventListener("visibilitychange", onSight);
      window.removeEventListener("pointerdown", onTouch, { capture: true });
      window.removeEventListener("keydown", onTouch, { capture: true });
      delete root.dataset.cover;
    };
  }, [armed, shut]);

  return { lock, locked: armed && locked, proved, inFront, open, shut, change, again };
}
