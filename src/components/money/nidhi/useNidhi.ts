import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Engine } from "@/components/money/nidhi/engine";
import { letEar, quietEar } from "@/components/money/nidhi/herName";
import { hush } from "@/components/money/nidhi/say";
import type { Called, Nidhi, NidhiBook, NidhiState } from "@/services/nidhi/nidhi";
import { startKept } from "@/services/nidhi/kept";
import { dropMic, wakeSound } from "@/services/nidhi/sound";
import { holdUpdates } from "@/services/appUpdate";

/**
 * Nidhi on the page: she comes after the page is drawn, opens at a tap, and stops listening the moment nobody is there: the room is closed, the app is
 * locked or in the background, the page is left. While a talk is on, the screen stays on.
 */

export interface NidhiRoomState {
  /** Every opening is a new room (`IncomeExpenses` does the same with its sheets). */
  id: number;
  /** A photo picked before she was here. */
  photo?: File;
  /** Sent by another app: she reads it at once, nothing has to be typed with it. */
  now?: boolean;
  /** Opened by a shortcut of the phone: no finger has touched the page yet, so the mic (or the camera) waits for one. */
  nudge?: "mic" | "camera";
  /** With her menu open, where "Hey <her name>" is taught. */
  hey?: boolean;
}

/** The screen of the phone, kept on; and the app's lock sees that somebody is there (`useAppLock`), though no finger touches anything. */
let held: Promise<WakeLockSentinel | null> | null = null;
function awake(on: boolean): void {
  if (on) document.documentElement.dataset.talk = ""; else delete document.documentElement.dataset.talk;
  const was = held;
  held = on ? navigator.wakeLock?.request("screen").catch(() => null) ?? null : null;
  void was?.then((lock) => lock?.release()).catch(() => undefined);
}

const NOTHING: NidhiState = { items: [], drafts: [], saving: false, busy: false, line: "off", mic: "off", speaking: false, hearing: false, mood: "idle" };
const nobody = () => () => undefined;
const nothing = () => NOTHING;
/** Choosing a photo may take this long: the camera of the phone puts the app into the background. */
const CHOOSING_MS = 120_000;
/** So often it is seen to that a key for a talk lies ready. */
const READY_EVERY_MS = 20_000;

export function useNidhi(given: {
  on: boolean; uid: string; book: NidhiBook;
  locked: boolean;
  /** Something lies over her room, a form or an entry: she waits. */
  over: boolean;
  /** Today's conversation is kept on this device: in the app, which has a lock. */
  remember: boolean;
  onTrouble: () => void;
}) {
  const latest = useRef(given);
  latest.current = given;
  const { on, locked, over } = given;
  const [parts, setParts] = useState<{ engine: Engine; nidhi: Nidhi } | null>(null);
  const [room, setRoom] = useState<NidhiRoomState | null>(null);
  const [opening, setOpening] = useState(false);
  const job = useRef<Promise<{ engine: Engine; nidhi: Nidhi }> | null>(null);
  const hers = useRef<Nidhi | null>(null);
  const forgets = useRef<(() => void) | null>(null);
  const openings = useRef(0);
  const choosing = useRef(0), quieted = useRef(false);
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  /** She came after the lock had closed: her room waits outside it. */
  const [later, setLater] = useState<Omit<NidhiRoomState, "id"> | null>(null);

  const load = useCallback(() => (job.current ??= import("@/components/money/nidhi/engine").then((engine) => {
    const { uid, remember } = latest.current;
    // Everything is saved and she has said goodbye: the page is there again without another tap.
    const nidhi = hers.current = engine.makeNidhi(() => latest.current.book, awake, () => setRoom(null));
    if (remember && here.current) forgets.current = engine.remember(nidhi, uid);
    const both = { engine, nidhi };
    setParts(both);
    return both;
  }).catch((e) => { job.current = null; throw e; })), []);

  useEffect(() => {
    if (!on) return;
    const run = () => { void load().catch(() => undefined); };
    if (!window.requestIdleCallback) { const t = setTimeout(run, 2500); return () => clearTimeout(t); }
    const idle = window.requestIdleCallback(run, { timeout: 6000 });
    return () => window.cancelIdleCallback(idle);
  }, [on, load]);
  // What was recorded without internet goes up as soon as there is some.
  useEffect(() => (on ? startKept() : undefined), [on]);

  useEffect(() => { if (locked) hers.current?.stop(); }, [locked]);
  useEffect(() => {
    if (!over || hers.current?.get().mic !== "on") return;
    hers.current.mute(true);
    return () => hers.current?.mute(false);
  }, [over]);
  useEffect(() => {
    const away = () => {
      if (document.visibilityState === "hidden") { if (Date.now() > choosing.current) hers.current?.end(); }
      // Back from the camera, and the talk goes on: the phone had let go of the screen.
      else if ("talk" in document.documentElement.dataset) awake(true);
    };
    document.addEventListener("visibilitychange", away);
    return () => { document.removeEventListener("visibilitychange", away); hers.current?.stop(); forgets.current?.(); };
  }, []);

  const enter = useCallback((more: Omit<NidhiRoomState, "id">) => setRoom((r) => (r && !more.photo ? r : { id: ++openings.current, ...more })), []);
  /** Call it in the tap itself: a phone gives sound only to a finger. False: her part of the app could not be fetched; for a photo from another app (`now`) the page has another way. */
  const start = useCallback((how: "look" | "talk", more: Omit<NidhiRoomState, "id"> = {}, called: Called = false): Promise<boolean> => {
    hush(); // what she says from a recording and what she says herself are never heard together
    quietEar(); // one microphone at a time: hers opens in a moment
    if (how === "talk") wakeSound();
    setOpening(true);
    return load().then(({ nidhi }) => {
      // On a slow line much can have happened since the tap.
      if (!here.current) { dropMic(); return true; }
      if (latest.current.locked) { setLater(more); return true; }
      enter(more);
      if (how === "talk" && document.visibilityState === "visible") nidhi.talk(called); else nidhi.prepare();
      // No talk came of it (no internet, the app was locked meanwhile): the microphone her name was called into is not left open.
      if (nidhi.get().mic === "off") dropMic();
      return true;
    }, () => { dropMic(); if (!more.now && here.current) latest.current.onTrouble(); return false; }).finally(() => { setOpening(false); letEar(); });
  }, [load, enter]);
  useEffect(() => {
    if (locked || !later) return;
    setLater(null);
    enter(later);
    hers.current?.prepare();
  }, [locked, later, enter]);
  const close = useCallback(() => { hers.current?.end(); setRoom(null); }, []);
  /** Choosing a photo in the middle of a talk: she does not listen to the camera's click, and does not hang up either. */
  const choose = useCallback((busy: boolean) => {
    choosing.current = busy ? Date.now() + CHOOSING_MS : 0;
    if (busy) quieted.current = hers.current?.get().mic === "on";
    if (quieted.current) hers.current?.mute(busy);
    // The camera takes its time, and nothing is heard meanwhile.
    hers.current?.here(busy ? CHOOSING_MS : 0);
    if (!busy) quieted.current = false;
  }, []);

  // A key lies ready all the time the page is looked at: a tap or her name, and she is there a second later. Nothing is asked while one is still good.
  useEffect(() => {
    const nidhi = parts?.nidhi;
    if (!nidhi || !on || locked) return;
    const look = () => { if (document.visibilityState === "visible") nidhi.prepare(); };
    const first = setTimeout(look, 600), timer = setInterval(look, READY_EVERY_MS);
    document.addEventListener("visibilitychange", look);
    return () => { clearTimeout(first); clearInterval(timer); document.removeEventListener("visibilitychange", look); };
  }, [parts, on, locked]);

  const state = useSyncExternalStore(parts?.nidhi.watch ?? nobody, parts?.nidhi.get ?? nothing);
  // With her room closed nothing on the page shows that something is at work or waits here: the app does not take a new version over it.
  const working = state.drafts.length > 0 || state.busy || state.saving || state.line !== "off";
  useEffect(() => (working ? holdUpdates() : undefined), [working]);
  return { parts, room, opening, state, start, close, choose };
}
