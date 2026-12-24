import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { IDLE_MINUTES, isLockedAfter } from "@/utils/appLock";
import { keepLock, lockAfter, openQuestion, phoneSaidYes, readLock, type LockKept } from "@/money/lock";
import { isPhone, passing } from "@/money/device";

/**
 * Is the app locked now? It starts locked. Only a page that loads itself again (an update) within the time allowed stays open, which is
 * why the moment it was last seen is kept until the app is closed, and forgotten the moment it locks.
 */
const SEEN = "dts.money.seen";
/** The phone's own PIN screen lies over the app, and its answer can come before the app is in sight again. Coming back from it is not coming back to the app. */
const JUST_OPENED_MS = 3000;
const lastSeen = (): number | null => { const at = passing.get(SEEN); return at ? Number(at) : null; };

export function useAppLock(uid: string) {
  const [lock, setLock] = useState(() => readLock(uid));
  const armed = !!lock && lock.way !== "off";
  const [locked, setLocked] = useState(() => armed && isLockedAfter(lastSeen(), Date.now(), lockAfter()));
  // `left` starts from what was kept: the page may be loading itself again while nobody is looking.
  const now = useRef({ locked, left: lastSeen(), touched: Date.now(), opened: 0, hid: 0, owed: false });
  /** Somebody opened the lock since the app was started: not only a page that loaded itself again, and not a lock that was only chosen or changed. */
  const [proved, setProved] = useState(false);
  now.current.locked = locked;

  /** It locked in front of somebody, by hand or untouched: then the camera waits for a tap, or the face would open it again at once. */
  const [inFront, setInFront] = useState(false);
  const shut = useCallback((away?: boolean) => { passing.set(SEEN, null); setInFront(away !== true); setLocked(true); }, []);
  const unlock = useCallback(() => {
    const at = Date.now();
    Object.assign(now.current, { left: at, touched: at, opened: at, owed: false });
    passing.set(SEEN, String(at));
    setLocked(false);
  }, []);
  const open = useCallback(() => { unlock(); setProved(true); }, [unlock]);
  /** Chosen, or set up again: it stays open. */
  const change = useCallback((next: LockKept) => { keepLock(uid, next); setLock(next); unlock(); }, [uid, unlock]);
  /** The phone made a new key, and `lock.ts` kept it. */
  const again = useCallback(() => { setLock(readLock(uid)); unlock(); }, [uid, unlock]);

  useEffect(() => {
    if (!armed) return;
    const root = document.documentElement, state = now.current;
    let gone = false;
    const seen = () => { state.left = Date.now(); passing.set(SEEN, String(state.left)); };
    const onSight = () => {
      if (document.visibilityState === "hidden") {
        // In the phone's list of open apps the picture of this one shows no figures.
        if (isPhone) root.dataset.cover = "";
        // A lock that is due stays due: leaving once more does not begin the time away anew.
        if (state.owed) return;
        if (!state.locked) seen();
        state.hid = Date.now();
        return;
      }
      // The phone's own window, asked for by the app (a new key), may lie over it and hide it. Only its yes says that the person never left; until it has answered the cover stays.
      // The time away counts from that yes: the phone may have been put away right after it.
      const at = Date.now(), yes = phoneSaidYes(), known = yes >= state.hid && yes <= at;
      const due = !state.locked && Math.abs(at - (known ? yes : state.opened)) > JUST_OPENED_MS && isLockedAfter(known ? yes : state.left, at, lockAfter());
      const asked = due && openQuestion();
      state.owed = !!asked;
      if (asked) {
        root.dataset.cover = "";
        passing.set(SEEN, null); // nor does a page that loads itself again meanwhile
        void asked.then(() => { if (!gone && document.visibilityState === "visible") onSight(); });
        return;
      }
      if (due) flushSync(() => shut(true)); // before the cover goes, or the figures would flash
      state.touched = Date.now();
      delete root.dataset.cover;
    };
    let noted = 0;
    const onTouch = () => {
      state.touched = Date.now();
      if (!state.locked && !state.owed && state.touched - noted > 5000) { noted = state.touched; passing.set(SEEN, String(noted)); }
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
      gone = true;
      clearInterval(idle);
      document.removeEventListener("visibilitychange", onSight);
      window.removeEventListener("pointerdown", onTouch, { capture: true });
      window.removeEventListener("keydown", onTouch, { capture: true });
      delete root.dataset.cover;
    };
  }, [armed, shut]);

  return { lock, locked: armed && locked, proved, inFront, open, shut, change, again };
}
