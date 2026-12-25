/**
 * The worker of the DTS Money app (2026-12-23): it draws the notifications, lets the app open without internet, and takes a payment screenshot
 * shared from another app. It is registered only at the app's own address (`src/money/push.ts`): at DTS-OS's it would take the place of
 * `firebase-messaging-sw.js`, which rings for calls.
 *
 * It keeps the page together with the exact files that page asks for, read from the page itself, so nothing here changes with a deployment.
 * With internet the server's page always wins; a kept one only fills in when there is none, or when it is too slow.
 */
const KEPT = "dts-money", SHARED = "dts-money-shared", FONTS = "dts-money-fonts", NIDHI = "dts-money-nidhi", FACE = "dts-money-face", HEY = "dts-money-hey", FEEL = "dts-money-feel", READ = "dts-money-read";
const PAGE = "/money", PICTURE = "/money/shared-picture", TEXT = "/money/shared-text", PAID = "/money/paid-bill";
/** Longer than this for the page, and the kept one opens; the new one is ready for the next time. */
const PATIENCE = 2500;
/** Somebody (or the app itself) asked for the new version: the kept page would be the old one once more. */
const PATIENCE_NEW = 15000;
/** An iPhone takes the permission away from an app that stays silent on a push, so there each one is drawn, also over the open app. */
const APPLE = /iPhone|iPad|iPod|Macintosh/.test(self.navigator.userAgent) && !/Chrome|Chromium|Edg/.test(self.navigator.userAgent);

self.addEventListener("install", (event) => {
  self.skipWaiting();
  // Never a reason not to install: without it the app still works, only not offline yet.
  event.waitUntil(fetch(PAGE, { cache: "no-store" }).then(keepPage).catch(() => undefined));
});
self.addEventListener("activate", (event) => event.waitUntil(Promise.all([self.clients.claim(), withoutMouth().catch(() => undefined)])));
/** Until 2026-12-25 her mouth went with her voice: the pictures and films of that (17 MB) are not needed on any phone any more. */
async function withoutMouth() {
  await caches.delete("dts-money-talk");
  const cache = await caches.open(NIDHI);
  await Promise.all((await cache.keys()).map((r) => (/\/nidhi\/1\/(\w+\.mp4|lips\.\w+)$/.test(new URL(r.url).pathname) ? cache.delete(r) : undefined)));
}

// ── Opening without internet ───────────────────────────────────────────────────────────────────────────────────────

/** A file that is not on the server (any more, or not yet) is answered with the page: that must never be kept under the file's name. */
const isPage = (answer) => /text\/html/.test(answer.headers.get("content-type") || "");
const filesOf = (html) => [...new Set([...html.matchAll(/(?:src|href)="(\/(?:assets|dts-money)\/[^"]+)"/g)].map((m) => m[1]))];

/** The page is kept only once every file it starts with is here: half of a new version would open to nothing. */
async function keepPage(answer) {
  if (!answer.ok || answer.redirected || !isPage(answer)) return;
  const html = await answer.clone().text(), files = filesOf(html);
  const cache = await caches.open(KEPT), had = await cache.match(PAGE), before = had ? await had.text() : "";
  if (before === html) return;
  await Promise.all(files.map(async (file) => {
    if (await cache.match(file)) return;
    const got = await fetch(file);
    if (!got.ok || isPage(got)) throw new Error(`${file} is not there`);
    await cache.put(file, got);
  }));
  await cache.put(PAGE, answer);
  // What neither this version nor the last one starts with goes; the last one may still be on the screen somewhere.
  const wanted = new Set([PAGE, ...files, ...filesOf(before)]);
  await Promise.all((await cache.keys()).map((r) => (wanted.has(new URL(r.url).pathname) ? undefined : cache.delete(r))));
}

async function openPage(event) {
  const had = await caches.open(KEPT).then((c) => c.match(PAGE)).catch(() => undefined);
  const live = fetch(event.request);
  event.waitUntil(live.then((r) => keepPage(r.clone())).catch(() => undefined));
  if (!had) return live;
  const answer = await Promise.race([live.catch(() => null), new Promise((late) => setTimeout(() => late(null), new URL(event.request.url).searchParams.has("v") ? PATIENCE_NEW : PATIENCE))]);
  return answer && (answer.ok || answer.type === "opaqueredirect") ? answer : had;
}

/** Files with their version in the name never change: the kept copy is as good as the server's. */
async function openFile(request, name) {
  const cache = await caches.open(name), had = await cache.match(request);
  if (had) return had;
  const answer = await fetch(request);
  if (answer.ok && !isPage(answer)) await cache.put(request, answer.clone()).catch(() => undefined);
  return answer;
}

/** Nidhi's films and hellos, and what reads a face: a few MB that no page names, so each has a place of its own. A new set has a new folder number, and the old one goes. */
async function openSet(request, name) {
  const answer = await openFile(request, name), folder = new URL(request.url).pathname.split("/").slice(0, 4).join("/") + "/";
  const cache = await caches.open(name);
  await Promise.all((await cache.keys()).map((r) => (new URL(r.url).pathname.startsWith(folder) ? undefined : cache.delete(r))));
  return answer;
}

self.addEventListener("fetch", (event) => {
  const { request } = event, url = new URL(request.url), here = url.origin === self.location.origin;
  if (here && request.method === "POST" && url.pathname === "/money/share") return event.respondWith(takeShared(request));
  if (request.method !== "GET") return undefined;
  if (here && request.mode === "navigate" && url.pathname === PAGE) return event.respondWith(openPage(event));
  if (here && /^\/dts-money\/nidhi\//.test(url.pathname)) return event.respondWith(openSet(request, NIDHI));
  if (here && /^\/dts-money\/face\//.test(url.pathname)) return event.respondWith(openSet(request, FACE));
  if (here && /^\/dts-money\/hey\//.test(url.pathname)) return event.respondWith(openSet(request, HEY));
  // A browser that plays her films by their address asks for them in pieces, and the store has only whole ones: the network and the browser's own store answer.
  if (here && /^\/dts-money\/feel\//.test(url.pathname) && request.headers?.has?.("range")) return undefined;
  if (here && /^\/dts-money\/feel\//.test(url.pathname)) return event.respondWith(openSet(request, FEEL));
  if (here && /^\/dts-money\/read\//.test(url.pathname)) return event.respondWith(openSet(request, READ));
  // 12 MB that every version of the app shares: the browser's own store keeps it, and it does not go when the page's files change.
  if (here && /^\/assets\/ort-wasm/.test(url.pathname)) return undefined;
  // The app for Android is a file to install, always the newest: never kept.
  if (here && url.pathname.startsWith("/dts-money/app/")) return undefined;
  if (here && /^\/(assets|dts-money)\//.test(url.pathname)) return event.respondWith(openFile(request, KEPT));
  if (/^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) return event.respondWith(openFile(request, FONTS));
  return undefined; // the version file, /api and Firebase: always the network itself
});

/**
 * "Share" in another app → DTS Money: the picture waits here, and the page opens and shows it to Nidhi, or puts it into the form (`src/money/shared.ts`). Words
 * alone are a bank's message (2026-12-25): they wait here too, and never stand in an address, which the server would write down.
 */
async function takeShared(request) {
  try {
    const sent = await request.formData(), picture = sent.get("picture");
    const cache = await caches.open(SHARED);
    if (picture && picture.size) {
      await cache.put(PICTURE, new Response(picture, { headers: { "content-type": picture.type || "image/jpeg" } }));
    } else {
      const words = ["title", "text", "url"].map((k) => sent.get(k)).filter((w) => typeof w === "string" && w.trim()).join("\n").slice(0, 4000);
      if (words) {
        await cache.put(TEXT, new Response(words, { headers: { "content-type": "text/plain; charset=utf-8" } }));
        return Response.redirect("/money?add=message", 303);
      }
    }
  } catch { /* the form opens empty */ }
  return Response.redirect("/money?add=expense&shared=1", 303);
}

// ── Notifications ──────────────────────────────────────────────────────────────────────────────────────────────────

self.addEventListener("push", (event) => {
  let news = {};
  try { news = event.data.json().data || {}; } catch { /* not ours */ }
  event.waitUntil(tell(news));
});

async function tell(news) {
  const test = news.type === "money_test";
  if (!APPLE && !test) {
    // The app is open in front of somebody: it says it itself. Locked, or not answering, it does not count.
    const open = (await self.clients.matchAll({ type: "window" })).filter((c) => c.visibilityState === "visible");
    if ((await Promise.all(open.map((c) => shownBy(c, news)))).some(Boolean)) return;
  }
  const own = news.own === "1", quiet = news.quiet === "1";
  // One usual bill can be answered on the notice itself. An iPhone shows no buttons.
  const buttons = !APPLE && news.bill ? [{ action: "paid", title: "Paid, add it" }, ...(news.ticket ? [{ action: "later", title: "Tomorrow" }] : [])] : [];
  await self.registration.showNotification(news.title || "DTS Money", {
    body: news.body || "", icon: "/dts-money/icon-192.png", badge: "/dts-money/badge-96.png", actions: buttons,
    data: { open: news.link || PAGE, ...(buttons.length > 0 ? { bill: news.bill, who: news.who, day: news.day, ticket: news.ticket } : {}) },
    // Their own entries come without a sound and take each other's place; everybody else's stay side by side.
    tag: own ? "mine" : news.id || "news", silent: own || quiet, timestamp: Date.now(),
  });
  const waiting = (await self.registration.getNotifications()).length;
  await self.navigator.setAppBadge?.(waiting).catch(() => undefined);
}

const shownBy = (client, news) => new Promise((done) => {
  const line = new MessageChannel(), late = setTimeout(() => done(false), 800);
  line.port1.onmessage = (e) => { clearTimeout(late); done(e.data === "shown"); };
  client.postMessage({ news }, [line.port2]);
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const said = event.notification.data || {};
  if (event.action === "later") return event.waitUntil(putOff(said, event.notification.title));
  const paid = event.action === "paid" && said.bill;
  const to = paid ? `${PAGE}?do=paid` : said.open || PAGE;
  event.waitUntil((async () => {
    // Which bill it was waits here and not in the address: any page of the internet can write an address, and this one saves an entry.
    // One a line: the second notice may be answered before the page has taken the first.
    if (paid) await caches.open(SHARED).then(async (c) => {
      const before = await c.match(PAID).then((r) => (r ? r.text() : ""));
      await c.put(PAID, new Response([...new Set([...before.split("\n").filter(Boolean), said.bill])].join("\n")));
    }).catch(() => undefined);
    // Not its install screen, left open in the browser (`src/money/MoneyApp.tsx`).
    const open = (await self.clients.matchAll({ type: "window" })).find((c) => new URL(c.url).pathname === PAGE);
    if (!open) return self.clients.openWindow(to);
    // Told where to go instead of loading it again: a half-typed entry stays.
    open.postMessage({ open: to });
    return open.focus().catch(() => self.clients.openWindow(to));
  })());
});

/** "Tomorrow" on a usual bill. Without the internet it cannot be put off, and says so instead of being forgotten. */
async function putOff({ who, bill, day, ticket }, title) {
  const done = await fetch("/api/money", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "later", uid: who, bill, day, ticket }) }).then((r) => r.ok, () => false);
  if (!done) await self.registration.showNotification("Not put off", { body: `${title} Open the app to see it again.`, icon: "/dts-money/icon-192.png", badge: "/dts-money/badge-96.png", tag: "later", data: { open: "/money?do=bills" } });
}
