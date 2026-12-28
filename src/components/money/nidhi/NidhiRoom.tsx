import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AnimatePresence, MotionConfig, motion, useIsPresent } from "framer-motion";
import { ArrowUp, Camera, Check, ChevronDown, Ellipsis, Keyboard, Mic, MicOff, Plus, RotateCcw, Volume2, VolumeX, X } from "lucide-react";
import "@/components/money/nidhi/nidhi.css";
import { useOneTap } from "@/components/money/AddAgain";
import Face, { useWallAbove } from "@/components/money/nidhi/Face";
import { useHerName } from "@/components/money/nidhi/herName";
import RoomMenu from "@/components/money/nidhi/RoomMenu";
import Wave from "@/components/money/nidhi/Wave";
import { AnswerCard, DraftCard, DroppedCard, SavedCard, type CardBook } from "@/components/money/nidhi/cards";
import { isQuiet, lineNow, setQuiet, watchSay } from "@/components/money/nidhi/say";
import type { NidhiRoomState } from "@/components/money/nidhi/useNidhi";
import { CategoryTile } from "@/components/money/parts";
import { usePull } from "@/components/money/pull";
import { buzz, onEscape, useBackCloses, useGiveFocusBack, useKeyboardRoom, useMedia } from "@/components/money/screen";
import { isInstalled, platform } from "@/money/device";
import type { EntryRef } from "@/services/moneyBook";
import { allDone, type Item, type Nidhi, type NidhiState, type Picture } from "@/services/nidhi/nidhi";
import { makePicture } from "@/services/nidhi/picture";
import { formatMoney } from "@/utils/formatters";
import type { LedgerLine } from "@/utils/moneyAccounts";
import type { Habit } from "@/utils/moneyHabits";
import type { KeptReminder } from "@/utils/moneyReminders";
import type { Draft } from "@/utils/nidhiDrafts";
import type { LinesCard } from "@/utils/nidhiLookup";
import type { SavedLine } from "@/utils/nidhiWords";

/**
 * ── The room where Nidhi is (2026-12-23) ──
 *
 * She fills the top of the screen like somebody on a video call; what is said stands under her, and what is about to be saved lies above the keys,
 * always in reach. Three ways to tell her something stand side by side: the camera, the field, the microphone. As soon as there is something to
 * read she makes room for it, and beside an open keyboard she is a small round picture at the top. Nothing is ever laid over her face.
 *
 * Everything that happens is in `services/nidhi/nidhi`; this only draws it.
 */

/** Asked with one tap, and at the same time what one can ask. */
const QUESTIONS = ["How much was spent today?", "What is the cash balance?", "How much did we spend this month?", "Show what was spent yesterday"];
/** While she listens and nobody has said a word yet: the three things she does, each in the words of somebody who asks for it. */
const TO_SAY = ["Paid 500 for petrol, in cash", "How much is left this month?", "Remind me of the current bill tomorrow"];

/** What she is doing: short enough for the place between the keys at the top. */
const statusOf = (s: NidhiState): string =>
  s.line === "opening" ? "Connecting…" : s.line === "again" ? (s.drafts.length > 0 ? "Tap Save" : "Reconnecting…") : s.mic === "note" ? "Recording" : s.speaking ? "Speaking"
    : s.saving ? "Saving…" : s.busy ? "Looking…" : s.hearing ? "Listening" : s.mood === "think" ? "Thinking…" : s.mic === "muted" ? "Mic is off" : s.mic === "on" ? "Go ahead…" : "";

/** Somebody has corrected an entry on this device: how it is done need not be said any more. */
const FIXED = "dts.money.nidhi.fixed";
const hasFixed = (): boolean => { try { return localStorage.getItem(FIXED) === "1"; } catch { return false; } };

export default function NidhiRoom({ nidhi, start, book, name, habits, reminders, onHabit, onForgetReminder, onEdit, onForm, onOpen, onPerson, onOpenSaved, onAll, choose, onClose }: {
  nidhi: Nidhi;
  start: NidhiRoomState;
  book: CardBook;
  name: string;
  habits: Habit[];
  /** What she noted for this person. */
  reminders: KeptReminder[];
  /** True: it is in the book. */
  onHabit: (h: Habit) => Promise<boolean>;
  onForgetReminder: (r: KeptReminder) => void;
  /** Opens a draft in the form (`Draft.id`). */
  onEdit: (id: number) => void;
  /** An empty form: it works without her. `note`: the trouble it stands under, which is over once something was saved there. */
  onForm: (note: number) => void;
  onOpen: (l: LedgerLine) => void;
  /** What stands open with somebody (`Standing.key`). */
  onPerson: (key: string) => void;
  onOpenSaved: (ref: EntryRef) => void;
  /** Everything she found, in the list on the page. */
  onAll: (card: LinesCard) => void;
  /** A photo is being chosen: the talk waits. */
  choose: (busy: boolean) => void;
  onClose: () => void;
}) {
  const s = useSyncExternalStore(nidhi.watch, nidhi.get);
  const her = useHerName();
  const quiet = useSyncExternalStore(watchSay, isQuiet);
  /** One of her voices is being tried in the menu. */
  const trying = useSyncExternalStore(watchSay, lineNow) !== null;
  const desktop = useMedia("(min-width: 640px)");
  const present = useIsPresent();
  const giveFocusBack = useGiveFocusBack();
  const room = useRef<HTMLDivElement | null>(null);
  const pull = usePull(room, onClose, !desktop);
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const stand = useCallback((el: HTMLDivElement | null) => { room.current = el; setBox(el); }, []);
  const field = useRef<HTMLTextAreaElement>(null);
  const photos = useRef<HTMLInputElement>(null);
  const [menu, setMenu] = useState(!!start.hey);
  const [text, setText] = useState("");
  const [picture, setPicture] = useState<Picture | null>(null);
  const [unread, setUnread] = useState("");
  /** In a talk the keys come only when somebody asks for them. */
  const [typing, setTyping] = useState(false);
  const levels = useCallback(() => nidhi.levels(), [nidhi]);
  const usual = useOneTap(onHabit);
  /** She dances, because somebody asked for it: the room is hers meanwhile, and the empty keyboard goes down. */
  const [shows, setShows] = useState(false);
  const onWhole = useCallback((on: boolean) => {
    setShows(on);
    if (on && field.current && !field.current.value && document.activeElement === field.current && matchMedia("(pointer: coarse)").matches) field.current.blur();
  }, []);

  useKeyboardRoom();
  useBackCloses(onClose, present && !menu);
  useBackCloses(() => setMenu(false), menu);
  // Radix would keep the page locked until the picture is gone.
  useEffect(() => { if (!present) document.body.style.removeProperty("pointer-events"); }, [present]);

  const talking = s.mic === "on" || s.mic === "muted", noting = s.mic === "note", live = talking || noting;
  // Called by her name while the menu is open: she comes, not the menu.
  useEffect(() => { if (live) setMenu(false); else setTyping(false); }, [live]);
  // Half a sentence in the field: her room does not close over it when the talk ends by itself.
  const unsent = !!text.trim() || !!picture;
  useEffect(() => { nidhi.unsent = unsent; return () => { nidhi.unsent = false; }; }, [nidhi, unsent]);

  const kept = nidhi.keeps();
  const receipt = useReceipt(s, kept);
  const { stick, hold, onScroll } = useReading([s.items, s.busy, receipt], s.items);

  // ── A photo ──
  const show = useCallback(async (file: File | null | undefined, now = false) => {
    choose(false);
    if (!file) return;
    setUnread("");
    try {
      const made = await makePicture(file);
      stick.current = true;
      // In a talk the words come by themselves, also while the line is still being opened; typed, a word or two may go with it.
      if (now || nidhi.get().mic !== "off") nidhi.ask("", made); else setPicture(made);
    } catch { setUnread("This photo could not be opened. Try another one."); }
  }, [nidhi, choose, stick]);
  const { photo, now } = start;
  const shown = useRef<File | null>(null);
  useEffect(() => { if (photo && shown.current !== photo) { shown.current = photo; void show(photo, now); } }, [photo, now, show]);

  const send = () => {
    if (!text.trim() && !picture) return;
    stick.current = true;
    nidhi.ask(text, picture ?? undefined);
    setText(""); setPicture(null); setTyping(false);
    if (field.current) field.current.style.height = "";
  };
  const ask = (question: string) => { stick.current = true; nidhi.ask(question); };
  const talk = () => { stick.current = true; setUnread(""); nidhi.talk(); };
  const silence = () => { setQuiet(!quiet); nidhi.quieted(); };

  const [hint, setHint] = useState(() => !hasFixed());
  const fixed = () => { setHint(false); try { localStorage.setItem(FIXED, "1"); } catch { /* private mode: until the room is closed */ } };

  const status = statusOf(s), broken = s.line === "opening" || s.line === "again";
  const items = receipt ? s.items.filter((i) => i.id < receipt.id) : s.items;
  const saved = lastSaved(s.items)?.id;
  const empty = s.items.length === 0 && s.drafts.length === 0, waits = s.drafts.length > 0 || !!receipt;
  /** Saved, and nothing more was asked for: the way back to the page lies under the thumb. */
  const over = allDone(s);
  useWallAbove(box, shows && !menu ? (waits ? 540 : 330) : empty || !waits ? 540 : 700, present && !desktop);
  const waiting = live && !waits && s.items.every((i) => i.who === "her");
  const first = name.trim().split(/\s+/)[0];
  const camera = (
    <button type="button" className="nd-key" onClick={() => photos.current?.click()} aria-label="Show a photo" title="Photo" data-nudge={(start.nudge === "camera" && empty) || undefined} data-test="nidhi-camera">
      <Camera size={22} strokeWidth={2} aria-hidden="true" />
    </button>
  );

  return (
    <MotionConfig reducedMotion="user">
      <Dialog.Root open={present} onOpenChange={(open) => { if (!open) onClose(); }}>
        <Dialog.Portal forceMount>
          <Dialog.Overlay forceMount asChild>
            <motion.div className="mn mn-scrim" style={{ pointerEvents: present ? "auto" : "none" }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.24, ease: "easeOut" }} />
          </Dialog.Overlay>
          <div className="mn nd-wrap" {...(!present && { inert: "" })}>
            <Dialog.Content forceMount asChild aria-describedby={undefined} onCloseAutoFocus={giveFocusBack} onKeyDown={onEscape(onClose)}
              onInteractOutside={(e) => { if ((e.target as Element | null)?.closest?.(".mn-banner-wrap")) e.preventDefault(); }}
              onOpenAutoFocus={(e) => { e.preventDefault(); (desktop ? field.current ?? room.current : room.current)?.focus({ preventScroll: true }); }}
              onPaste={(e) => { const file = [...e.clipboardData.files].find((f) => f.type.startsWith("image/")); if (file) { e.preventDefault(); void show(file); } }}
              onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void show([...e.dataTransfer.files].find((f) => f.type.startsWith("image/"))); }}>
              <motion.div ref={stand} className="nd-room" tabIndex={-1} style={{ outline: "none" }} data-test="nidhi-room"
                data-said={!empty || undefined} data-waits={waits || undefined} data-live={live || undefined} data-tells={!!status || undefined} data-speaks={(s.speaking && !broken) || undefined} data-menu={menu || undefined} data-shows={(shows && !menu) || undefined}
                initial={desktop ? { opacity: 0, scale: 0.95, y: 10 } : { y: "100%" }}
                animate={desktop ? { opacity: 1, scale: 1, y: 0 } : { y: 0 }}
                exit={desktop ? { opacity: 0, scale: 0.97, y: 4, transition: { duration: 0.16, ease: "easeIn" } } : { y: "100%", transition: { type: "spring", bounce: 0, duration: 0.34 } }}
                transition={{ type: "spring", bounce: 0, duration: desktop ? 0.34 : 0.44 }} {...pull.sheet}>
                <Dialog.Title className="mn-sr">{her}</Dialog.Title>
                {/* Her hello is made with both hands: it needs her whole picture. */}
                <div className="nd-stage"><Face mood={trying ? "talk" : s.mood === "hello" && !empty ? "lively" : s.mood} seen={s} onWhole={onWhole} /></div>
                <div className="nd-in">
                  <div className="nd-gap" {...pull.hold} />

                  <div className="nd-flow" ref={hold} role="log" aria-label="Conversation" onScroll={onScroll}>
                    {empty && !live && (
                      <div className="nd-intro">
                        <h2>Hello{first && `, ${first}`}</h2>
                        <p>{book.online ? "Money spent or received: say it, type it, or show a photo of the bill." : "No internet, and that is fine: type it like “petrol 500 cash” and it is saved."}</p>
                      </div>
                    )}
                    {items.map((i) => <Said key={i.id} item={i} book={book} latest={i.id === saved} onAgain={() => nidhi.again(i.id)} onUndo={() => void nidhi.undoNow(i.id)} onBack={() => nidhi.bringBack(i.id)} onForm={() => onForm(i.id)}
                      onTalk={talk} onType={() => field.current?.focus()} onOpen={onOpen} onPerson={onPerson} onOpenSaved={onOpenSaved} onAll={onAll} />)}
                    {waiting && !s.busy && <div className="nd-try" data-test="nidhi-try"><small>Try saying</small>{TO_SAY.map((t) => <p key={t}>“{t}”</p>)}</div>}
                    {s.busy && !receipt && <div className="nd-her nd-dots" role="status" aria-label={`${her} is thinking`}><i /><i /><i /></div>}
                    {unread && <div className="nd-her" role="alert"><p>{unread}</p></div>}
                  </div>

                  {waits && (
                    <div className="nd-tray">
                      <DraftCard drafts={receipt?.drafts ?? s.drafts} book={book} saving={s.saving} busy={s.busy} done={!!receipt} hint={hint} voice={receipt?.voice ?? kept.voice} picture={receipt?.picture ?? kept.picture}
                        onEdit={(id) => { fixed(); onEdit(id); }} onRemove={(id) => nidhi.setDraft(id, null)} onChange={(id, next) => { fixed(); nidhi.setDraft(id, next); }}
                        onHeld={(ids, held) => { for (const d of nidhi.get().drafts) if (ids.includes(d.id ?? 0)) nidhi.setDraft(d.id ?? 0, { ...d, held }); }} onSave={() => void nidhi.saveNow()} onDrop={() => nidhi.dropNow()} />
                    </div>
                  )}

                  <div className="nd-foot">
                    <PhotoInput input={photos} onChoose={choose} onPick={(file) => void show(file)} />
                    {!live && !waits && !picture && !s.busy && (
                      <div className="nd-chips" aria-label="Quick">
                        {over && <button type="button" className="nd-chip is-solid" onClick={onClose} data-test="nidhi-over">Done</button>}
                        {habits.map((h) => {
                          const state = usual.stateOf(h.key);
                          return (
                            <button type="button" key={h.key} className="nd-chip" onClick={() => { stick.current = true; usual.tap(h); }} aria-disabled={state === "busy" || undefined} data-done={state === "done" || undefined} aria-label={`Add ${h.description || h.category}, ${formatMoney(h.amount)}, today`} data-test="nidhi-habit">
                              <CategoryTile category={h.category} size="tiny" />{h.description || h.category} <b className="mn-num">{formatMoney(h.amount)}</b>{state === "done" ? <Check size={14} strokeWidth={3} aria-hidden="true" /> : <Plus size={14} strokeWidth={2.8} aria-hidden="true" />}
                            </button>
                          );
                        })}
                        {QUESTIONS.map((q) => <button type="button" key={q} className="nd-chip" onClick={() => ask(q)} data-test="nidhi-question">{q}</button>)}
                      </div>
                    )}
                    {picture && (
                      <div className="nd-photo"><img src={picture.url} alt="The photo you chose" /><button type="button" onClick={() => setPicture(null)} aria-label="Take the photo away"><X size={15} strokeWidth={2.8} aria-hidden="true" /></button></div>
                    )}
                    {(!live || typing) && (
                      <form className="nd-write" onSubmit={(e) => { e.preventDefault(); send(); }}>
                        {!live && camera}
                        <textarea ref={field} rows={1} value={text} autoFocus={typing} enterKeyHint="send" autoComplete="off" maxLength={2000} aria-label={`Write to ${her}`} data-test="nidhi-field"
                          placeholder={picture ? "What is this?" : book.online ? `Tell ${her}…` : "Petrol 500 cash"}
                          onChange={(e) => { setText(e.target.value); nidhi.here(); const el = e.target; el.style.height = "auto"; el.style.height = `${Math.min(el.scrollHeight, 132)}px`; }}
                          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
                        {live || text.trim() || picture
                          ? <button type="submit" className="nd-go" disabled={!text.trim() && !picture} aria-label="Send" data-test="nidhi-send"><ArrowUp size={23} strokeWidth={2.6} aria-hidden="true" /></button>
                          : <button type="button" className="nd-go is-mic" onClick={talk} data-nudge={(start.nudge === "mic" && empty) || undefined} aria-label={`Talk to ${her}`} data-test="nidhi-mic"><Mic size={24} strokeWidth={2.2} aria-hidden="true" /></button>}
                      </form>
                    )}
                    {talking && (
                      <div className="nd-talk" role="group" aria-label="Talk" data-still={s.mic === "muted" || s.line === "again" || undefined}>
                        {camera}
                        <button type="button" className="nd-key" aria-pressed={typing} onClick={() => { nidhi.here(); setTyping((t) => !t); }} aria-label="Type" title="Type" data-test="nidhi-type"><Keyboard size={22} strokeWidth={2} aria-hidden="true" /></button>
                        <Wave levels={levels} on={s.mic === "on" && s.line !== "again"} />
                        {/* The sign says how it is, not what a tap would do: crossed out only when she really hears nothing. */}
                        <button type="button" className="nd-key" aria-pressed={s.mic === "muted"} onClick={() => nidhi.mute(s.mic !== "muted")} aria-label={s.mic === "muted" ? "Turn the microphone on" : "Turn the microphone off"} title={s.mic === "muted" ? "Mic off" : "Mic on"} data-test="nidhi-mute">
                          {s.mic === "muted" ? <MicOff size={22} strokeWidth={2} aria-hidden="true" /> : <Mic size={22} strokeWidth={2} aria-hidden="true" />}
                        </button>
                        {over ? <button type="button" className="nd-end is-done" onClick={onClose} data-test="nidhi-over">Done</button>
                          : <button type="button" className="nd-end" onClick={() => nidhi.end()} data-test="nidhi-end">End</button>}
                      </div>
                    )}
                    {noting && (
                      <div className="nd-talk" role="group" aria-label="Voice note">
                        <button type="button" className="nd-key" onClick={() => nidhi.stop()} aria-label="Throw the recording away"><X size={22} strokeWidth={2.2} aria-hidden="true" /></button>
                        <Wave levels={levels} on />
                        <button type="button" className="nd-end is-done" onClick={() => nidhi.sendNote()} data-test="nidhi-done">Send</button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="nd-top">
                  <button type="button" className="nd-glass" onClick={onClose} aria-label="Close" data-test="nidhi-close"><ChevronDown size={24} strokeWidth={2.3} aria-hidden="true" /></button>
                  {status && (
                    <p className="nd-status" data-on={(!broken && (s.mic === "on" || noting)) || undefined} data-broken={broken || undefined} data-test="nidhi-status">
                      <i aria-hidden="true" /><span>{s.line === "again" && <em>Line lost, </em>}{status}</span>
                    </p>
                  )}
                  <div>
                    <button type="button" className="nd-glass nd-loud" onClick={silence} aria-pressed={quiet} aria-label={quiet ? "Let her speak" : "Without her voice"} title={quiet ? "Her sound is off" : "Her sound is on"} data-test="nidhi-quiet">
                      {quiet ? <VolumeX size={20} strokeWidth={2.1} aria-hidden="true" /> : <Volume2 size={20} strokeWidth={2.1} aria-hidden="true" />}
                    </button>
                    <button type="button" className="nd-glass" onClick={() => setMenu(true)} aria-haspopup="dialog" aria-expanded={menu} aria-label="More" data-test="nidhi-more"><Ellipsis size={22} strokeWidth={2.3} aria-hidden="true" /></button>
                  </div>
                </div>

                <AnimatePresence>
                  {menu && (
                    <RoomMenu key="menu" box={box} hey={start.hey} live={live} canClear={s.items.length > 0 && !waits} today={book.today} reminders={reminders} onForgetReminder={onForgetReminder}
                      onVoice={() => nidhi.prepare()} onQuiet={silence} onSilence={() => nidhi.stop()} onClear={() => { nidhi.forget(); setMenu(false); }} onClose={() => setMenu(false)} />
                  )}
                </AnimatePresence>
              </motion.div>
            </Dialog.Content>
          </div>
        </Dialog.Portal>
      </Dialog.Root>
    </MotionConfig>
  );
}

const lastSaved = (items: Item[]) => items.reduce<Extract<Item, { who: "saved" }> | undefined>((last, i) => (i.who === "saved" ? i : last), undefined);

/** Just saved: the drafts that lay on the screen, and the row (`Item.id`) that stands for them from now on. */
interface Receipt { id: number; drafts: Draft[]; voice: boolean; picture: boolean }
const RECEIPT_MS = 950;
/**
 * The reward for every entry: the card that waited says itself that it is done, with a tick and a tap of the phone, and only then goes into the talk as a
 * row. What she says to it comes with the row.
 */
function useReceipt(s: NidhiState, kept: { voice: boolean; picture: boolean }): Receipt | null {
  const row = lastSaved(s.items), id = row?.id ?? 0;
  const [was, setWas] = useState({ id, drafts: s.drafts });
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const went = useRef(kept);
  if (s.drafts.length > 0) went.current = kept;
  if (was.id !== id || was.drafts !== s.drafts) {
    setWas({ id, drafts: s.drafts });
    const same = (lines: SavedLine[]) => lines.length === was.drafts.length && lines.every((l, i) => l.amount === was.drafts[i].amount && l.kind === was.drafts[i].kind);
    if (row && id > was.id && s.drafts.length === 0 && same(row.lines)) setReceipt({ id, drafts: was.drafts, ...went.current });
    else if (s.drafts.length > 0) setReceipt(null);
  }
  useEffect(() => {
    if (!receipt) return;
    buzz();
    const done = setTimeout(() => setReceipt(null), RECEIPT_MS);
    return () => clearTimeout(done);
  }, [receipt]);
  return receipt;
}

/** The end of the talk. Or, when an answer is longer than the screen, its beginning: what was asked for stands at its top. */
const goalOf = (el: HTMLElement): number => {
  const end = el.scrollHeight - el.clientHeight, said = [...el.children] as HTMLElement[];
  const card = said.slice(said.map((c) => c.className).lastIndexOf("nd-me") + 1).find((c) => c.matches(".nd-card:not(.nd-saved)"));
  return card ? Math.min(end, card.offsetTop - el.offsetTop - 18) : end;
};
/**
 * What was said last is in sight, unless somebody has gone back to read. `news`: what changes in it. Whoever says something new is with the talk again.
 */
function useReading(news: unknown[], items: Item[]) {
  const flow = useRef<HTMLDivElement | null>(null);
  const stick = useRef(true);
  const from = useRef(0);
  const mine = items.reduce((last, i) => (i.who === "me" ? i.id : last), 0);
  useEffect(() => { stick.current = true; }, [mine]);
  const follow = useCallback((smooth: boolean) => {
    const el = flow.current;
    if (!el || !stick.current) return;
    const goal = goalOf(el);
    // Somebody has read on, past the beginning of the answer: they stay with its end.
    el.scrollTo({ top: el.scrollTop > goal + 4 ? el.scrollHeight : goal, behavior: smooth ? "smooth" : "auto" });
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the list is always the same length
  useEffect(() => { follow(true); }, [follow, ...news]);
  // Its box changes with her, the cards and the keys. (It is there a moment after the room: the dialog draws it at the end of the page.)
  const [pane, setPane] = useState<HTMLDivElement | null>(null);
  const hold = useCallback((el: HTMLDivElement | null) => { flow.current = el; setPane(el); }, []);
  useEffect(() => {
    if (!pane || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(() => follow(false));
    watch.observe(pane);
    return () => watch.disconnect();
  }, [pane, follow]);
  const onScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget, y = el.scrollTop;
    if (el.scrollHeight - y - el.clientHeight < 70) stick.current = true;
    else if (y < from.current - 4 && y < goalOf(el) - 4) stick.current = false; // back up, by hand: this never goes up by itself
    if (stick.current || y > from.current) from.current = y;
  };
  return { stick, hold, onScroll };
}

/** One thing in the conversation. */
function Said({ item: i, book, latest, onAgain, onUndo, onBack, onForm, onTalk, onType, onOpen, onPerson, onOpenSaved, onAll }: {
  item: Item; book: CardBook; /** The last saving. */ latest: boolean;
  onAgain: () => void; onUndo: () => void; onBack: () => void; onForm: () => void; onTalk: () => void; onType: () => void;
  onOpen: (l: LedgerLine) => void; onPerson: (key: string) => void; onOpenSaved: (ref: EntryRef) => void; onAll: (card: LinesCard) => void;
}) {
  switch (i.who) {
    case "me": return <div className="nd-me">{i.picture && <img src={i.picture} alt="The photo you showed" />}{i.text && <p>{i.text}</p>}</div>;
    case "her": return <div className="nd-her"><p>{i.text}</p>{i.guess && <small>This is an estimate, not a figure from the book.</small>}</div>;
    case "card": return <AnswerCard card={i.card} book={book} onOpen={onOpen} onPerson={onPerson} onAll={onAll} />;
    case "saved": return <SavedCard item={i} latest={latest} onUndo={onUndo} onOpen={() => onOpenSaved(i.refs[0])} />;
    case "dropped": return <DroppedCard item={i} onUndo={onBack} />;
    case "note": return i.mic ? <MicHelp onAgain={onTalk} onType={onType} /> : (
      // She says it herself, and what can be done about it stands under her words. Said a second time, only the button is left of the first.
      <div className="nd-her" role="status" data-test="nidhi-note">
        <div data-brief={i.brief || undefined}>
          {!i.brief && <p>{i.text}</p>}
          {(i.form || i.again) && (
            <div className="nd-do">
              {i.form && !i.brief && <button type="button" className="mn-btn is-short" onClick={onForm} data-test="nidhi-form"><Plus size={15} strokeWidth={2.6} aria-hidden="true" />Expense</button>}
              {i.again && <button type="button" className="mn-btn is-short" onClick={onAgain} data-test="nidhi-again"><RotateCcw size={15} strokeWidth={2.4} aria-hidden="true" />Try again</button>}
            </div>
          )}
        </div>
      </div>
    );
  }
}

/**
 * Where this device keeps the permission of the microphone. An app installed from Chrome has it in Chrome's own list of sites, not among the apps of the
 * phone (web.dev/articles/webapks).
 */
const micSteps = (): React.ReactNode[] =>
  platform === "ios" ? ["iPhone Settings → Apps → Safari", "Microphone → Allow", "Close the app and open it again"]
    : platform === "android" && isInstalled() ? ["Open Chrome", "⋮ → Settings → Site settings → Microphone", <><b>{location.host}</b> → Allow</>, "Come back here and tap the mic"]
      : ["Tap the icon beside the address", platform === "android" ? "Permissions → Microphone → Allow" : "Microphone → Allow", "Tap the mic again"];

/** The microphone is not allowed. Nobody keeps a way through the settings in mind while the settings are open: one step to a line, and it stays until the mic works. */
function MicHelp({ onAgain, onType }: { onAgain: () => void; onType: () => void }) {
  return (
    <section className="nd-card nd-help" role="status" aria-labelledby="nd-help" data-test="nidhi-mic-help">
      <h3 id="nd-help"><MicOff size={19} strokeWidth={2.2} aria-hidden="true" />The mic is off</h3>
      <ol>{micSteps().map((step, i) => <li key={i}><i aria-hidden="true">{i + 1}</i><span>{step}</span></li>)}</ol>
      <div className="mn-two">
        <button type="button" className="mn-btn" onClick={onType} data-test="nidhi-mic-type">Type</button>
        <button type="button" className="mn-btn is-solid" onClick={onAgain} data-test="nidhi-mic-again">Try again</button>
      </div>
    </section>
  );
}

/**
 * The phone's own question "camera or gallery?". There is one for as long as her room is open, whatever the keys below look like meanwhile: a talk that ends
 * while the camera is open (the lock closes behind it) must not take the photo with it. React has no event for "nothing chosen", so it is listened to
 * directly; an older phone has none at all, and there the page simply has the finger back.
 */
function PhotoInput({ input: ref, onChoose, onPick }: { input: React.RefObject<HTMLInputElement>; onChoose: (busy: boolean) => void; onPick: (file: File | null) => void }) {
  const latest = useRef({ onChoose, onPick });
  latest.current = { onChoose, onPick };
  useEffect(() => {
    const el = ref.current, none = () => latest.current.onPick(null);
    let open = false, timer: ReturnType<typeof setTimeout> | undefined;
    const ask = () => { open = true; latest.current.onChoose(true); };
    const back = () => { if (!open) return; open = false; clearTimeout(timer); timer = setTimeout(() => latest.current.onChoose(false), 800); };
    el?.addEventListener("click", ask); el?.addEventListener("cancel", none); window.addEventListener("focus", back);
    return () => { clearTimeout(timer); el?.removeEventListener("click", ask); el?.removeEventListener("cancel", none); window.removeEventListener("focus", back); };
  }, [ref]);
  return <input ref={ref} type="file" accept="image/*" className="mn-sr" tabIndex={-1} aria-hidden="true" data-test="nidhi-room-photo" onChange={(e) => { const file = e.target.files?.[0] ?? null; e.target.value = ""; onPick(file); }} />;
}
