import { FETCH_ORDER, LATER, type Feeling } from "@/utils/nidhiFeelings";

/**
 * Her expressions (2026-12-25): one short silent film each, every one of them made from the same photo and ending in it again, so that any one can follow any
 * other (`utils/nidhiFeelings` chooses). She is invented; no real person was filmed. New files get a new folder number: phones keep these for ever
 * (`public/money-sw.js`).
 */
const HOME = "/dts-money/feel/1";
/**
 * Those that have been filmed. Only these are asked for: a phone would keep the "not there" of a missing one as long as a film. A new film is written down here
 * with its file (`nidhiFeelingsDec25.test` compares the two), and is chosen from then on.
 */
export const FILMED: ReadonlySet<Feeling> = new Set<Feeling>([
  "aarti-turn", "abracadabra", "applause-high", "arms-crossed-smile", "ask-palm", "ayyo", "badminton", "balance", "ball-bowl", "big-eyes", "big-size",
  "bindi-fix", "bird-flap", "blow-kiss-air", "book-close", "both-thumbs", "bow-thanks", "boxing", "brain-point", "bulb-on", "butterfly", "cake-blow",
  "calculator", "calm-hands", "cannot-hear", "caring", "cat-paws", "catch-throw", "clap", "clap-dance", "clock-wrist", "coin-flip", "coins-count",
  "cold-shiver", "colours-throw", "come-here", "comfort", "confused", "cook-stir", "count-air", "count-eyes", "count-fingers", "courage", "cricket-bat",
  "cross-arms-no", "curtain", "dance-bounce", "dance-clap-turn", "dance-classic", "dance-finger", "dance-folk", "dance-free", "dance-hands", "dance-kolatam",
  "dance-peacock", "dance-robot-fun", "dance-shoulder", "dance-side", "dance-slow", "dance-sway", "dance-win", "deep-breath", "door-open", "doubt-brow",
  "doubt-lips", "down-down", "drum-roll", "dust-hands", "ear-cup", "elephant", "equal-sign", "eye-roll", "eyes-rub", "facepalm", "fake-cry", "file-stack",
  "fingers-crossed", "fish-swim", "fist-both", "fist-bump", "fist-pump", "five-fingers", "flower-offer", "fly-arms", "fold-cloth", "freeze", "gift-give",
  "giggle", "got-it", "guitar", "hair-back", "hair-twirl", "half-size", "hand-on-heart", "hand-shake", "hands-cheeks", "hands-hips", "happy", "head-pat-you",
  "heart-fingers", "heart-hand", "hello", "high-arms", "high-five", "hot-fan", "hug-self", "hurry", "ice-cream", "idea", "idle", "idle-bangles", "idle-breath",
  "idle-hair", "idle-window", "jhumka-touch", "jump-joy", "jump-scare", "key-turn", "kite", "lamp-light", "laugh", "lean-in", "lion-claws", "lipstick",
  "list-tick", "listen", "listen-goon", "listen-lean", "listen-nod", "listen-serious", "listen-smile", "listen-tilt", "lock-safe", "look-around", "look-here",
  "magic-snap", "magic-wand", "maybe-hand", "meditate", "mehendi-show", "mime-wall", "mind-blown", "minus-sign", "mirror-look", "money-rub", "muscles",
  "nails-look", "namaste-bow", "namaste-side", "neck-roll", "necklace-touch", "next-swipe", "no", "no-finger", "ok-sign", "one-two-three", "peekaboo",
  "perfume", "phew", "phone-call", "photo-click", "photo-frame", "please", "pop", "popcorn", "pout", "pray-hope", "promise", "proud", "purse-tight",
  "rain-hand", "rangoli", "read-close", "read-down", "really", "relief", "ring-look", "rise-up", "robot", "rock-hand", "rocket", "sad", "salute", "saree-fix",
  "search-far", "secret", "seed-grow", "selfie", "shake-off", "shh", "shiver-fear", "shock", "shoulder-support", "shrug", "shy", "shy-face-hide", "side-eye",
  "sigh", "sing-mic", "sixer", "skip-rope", "sleepy", "slow-down", "small-size", "smile-big", "snow-catch", "so-so", "sorry", "sour", "sparkler", "spicy",
  "spin-point", "squint", "stamp", "star-pick", "stop-hand", "stretch", "strong-you", "sulk", "sun-shade", "ta-da", "tap-air", "taste-good", "tea-sip",
  "tear-wipe", "tease", "telescope", "tell-below", "tell-bright", "tell-calm", "tell-palm", "tell-point", "tell-soft", "ten-fingers", "that-way", "think",
  "think-chin", "think-side", "think-temple", "think-up", "this-way", "thumbs-up", "tiptoe", "tongue-oops", "twirl-saree", "type-air", "up-up", "victory",
  "wait-palm", "wake-up", "walk-back-in", "walk-catwalk", "walk-dance-in", "walk-phone", "walk-spin-back", "walk-think", "walk-up", "walk-wave", "water-drink",
  "wave", "wave-both", "weigh-think", "welcome", "which-one", "whisper", "whistle", "wince", "wink", "wipe-glass", "world-hold", "worried", "wow", "write-down",
  "yawn-cover", "yes", "yo-yo", "yummy", "zip-lips", "zoom-air",
]);
const loading = new Map<Feeling, Promise<string>>();
const ready = new Map<Feeling, string>();
const watchers = new Set<() => void>();
/** This browser plays no film out of its memory (some WebKits): it gets them by their address. */
let byAddress = false;
export const addressOf = (f: Feeling): string => new URL(`${HOME}/${f}.mp4`, window.location.href).href;

/** The film as something this page holds: an iPhone does not play one that comes out of the app's own store any other way. */
export function filmOf(f: Feeling): Promise<string> {
  if (!FILMED.has(f)) return Promise.reject(new Error(`not filmed: ${f}`));
  let film = loading.get(f);
  if (!film) {
    film = fetch(`${HOME}/${f}.mp4`).then(async (r) => {
      if (!r.ok || !/video/.test(r.headers.get("content-type") ?? "video")) throw new Error(`no film ${f}`);
      const film = await r.blob(), url = byAddress ? addressOf(f) : URL.createObjectURL(film);
      ready.set(f, url);
      for (const fn of [...watchers]) fn();
      return url;
    });
    film.catch(() => { loading.delete(f); });
    loading.set(f, film);
  }
  return film;
}
export const filmReady = (f: Feeling): string | undefined => ready.get(f);
/** The browser refused this film. Out of its memory: from now on all come by their address. By its address too: it is left out. */
export function filmRefused(f: Feeling): void {
  if (byAddress) { ready.delete(f); return; }
  byAddress = true;
  for (const [one, url] of ready) { URL.revokeObjectURL(url); ready.set(one, addressOf(one)); }
}
/** Called with each film that has come. */
export const watchFilms = (fn: () => void): (() => void) => { watchers.add(fn); return () => { watchers.delete(fn); }; };

type Net = { saveData?: boolean; effectiveType?: string; type?: string };
const net = (): Net | undefined => (navigator as unknown as { connection?: Net }).connection;
/** A phone that saves data, or somebody who asked for less movement, sees the photo. */
export const wantsStill = (): boolean => !!net()?.saveData || /2g/.test(net()?.effectiveType ?? "") || !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
/** Over the phone's own internet she comes with those that are needed most; at the next Wi-Fi the others follow. */
export const FIRST = 32;
/** Of her moves (`nidhiMoves`) a visit brings so many, each time others, and besides them what was wanted; over the phone's own internet only what was wanted, up to this. */
export const MOVES_A_VISIT = 40, WISHES_OUTSIDE = 12;
/** What a visit fetches, in this order. */
export function visitOrder(cellular: boolean, random: () => number = Math.random): Feeling[] {
  const later = new Set<Feeling>(LATER), core = FETCH_ORDER.filter((f) => FILMED.has(f) && !later.has(f));
  if (cellular) return core.slice(0, FIRST);
  const moves = LATER.filter((f) => FILMED.has(f)).map((f) => [random(), f] as const).sort((a, b) => a[0] - b[0]).map(([, f]) => f);
  return [...core, ...moves.slice(0, MOVES_A_VISIT)];
}

let wished: Feeling | null = null, wake: (() => void) | null = null;
/** This one was wanted and is not here: it comes before the others. Of several the first, which suits best. */
export const wish = (f: Feeling): void => { if (!FILMED.has(f) || loading.has(f) || wished) return; wished = f; wake?.(); };
/** One by one while the room is open. One that does not come is left out until the room is opened again. */
export function fetchFilms(first: readonly Feeling[]): () => void {
  let gone = false;
  void (async () => {
    const outside = net()?.type === "cellular", order = [...first.filter((f) => FILMED.has(f)), ...visitOrder(outside)], missed = new Set<Feeling>();
    let wishes = 0;
    while (!gone) {
      const want: Feeling | null = wished && !missed.has(wished) && !(outside && wishes >= WISHES_OUTSIDE) ? wished : null;
      if (want) wishes++;
      const next = want ?? order.find((f) => !ready.has(f) && !missed.has(f));
      wished = null;
      if (!next) { await new Promise<void>((done) => { wake = done; }); wake = null; continue; } // all here: she may still be asked for a move
      try { await filmOf(next); } catch { missed.add(next); }
    }
  })();
  return () => { gone = true; wake?.(); };
}
