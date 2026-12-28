import { FETCH_ORDER, type Feeling } from "@/utils/nidhiFeelings";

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
  "ayyo", "big-eyes", "caring", "confused", "count-eyes", "count-fingers", "courage", "doubt-brow", "doubt-lips", "dust-hands", "fist-pump",
  "giggle", "got-it", "happy", "hello", "idea", "idle", "idle-hair", "laugh", "listen", "listen-lean", "listen-nod", "listen-smile", "listen-tilt",
  "no", "ok-sign", "proud", "really", "shrug", "sigh", "smile-big", "sorry", "tell-below", "tell-bright", "tell-soft", "think", "think-chin",
  "think-side", "think-temple", "think-up", "thumbs-up", "wave", "welcome", "whistle", "wince", "worried", "wow", "yes",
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

let wished: Feeling | null = null;
/** This one was wanted and is not here: it comes before the others. */
export const wish = (f: Feeling): void => { if (FILMED.has(f) && !loading.has(f)) wished = f; };
/** One by one while the room is open. One that does not come is left out until the room is opened again. */
export function fetchFilms(first: readonly Feeling[]): () => void {
  let gone = false;
  void (async () => {
    const order = [...first, ...FETCH_ORDER].filter((f) => FILMED.has(f)).slice(0, net()?.type === "cellular" ? FIRST : undefined), missed = new Set<Feeling>();
    while (!gone) {
      const next = wished && !missed.has(wished) ? wished : order.find((f) => !ready.has(f) && !missed.has(f));
      wished = null;
      if (!next) return;
      try { await filmOf(next); } catch { missed.add(next); }
    }
  })();
  return () => { gone = true; };
}
