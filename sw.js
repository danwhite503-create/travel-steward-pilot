// Offline for the Home Screen app (board 18, his "Approved" 26 Dec 16:08 PT; on with notice v14). It keeps only the
// site's own files (pages, scripts, styles, fonts, icons) so the app opens with no signal. It never stores what the store
// sends back: requests to other sites (the store, maps, photos) pass straight through and aren't kept. Network first, so
// a new release still arrives; the saved copy is used only when the network fails.
// Review fixes (26 Dec): the core files are stored at install, so a first visit then no signal still opens; a page load
// is stored once, as index.html, never under its address (a sign-in return carries a one-time code in it).
const CACHE = "sd-shell-v3";
const scoped = (p) => new URL(p, self.registration.scope).href;
const SHELL = () => scoped("index.html");
const own = (ref) => !/^(?:[a-z]+:|\/\/|#|data:)/i.test(ref) && /\.(?:js|css|woff2|png|svg|webmanifest|html)(?:\?|$)/i.test(ref);
self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    const res = await fetch(SHELL(), { cache: "reload" });
    if (!res.ok) return;
    const html = await res.clone().text();
    await c.put(SHELL(), res);
    // Every file index.html names on this site (with its ?v= tag), plus config.js; fonts come in on the first use.
    const refs = new Set(["config.js"]);
    for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) if (own(m[1])) refs.add(m[1]);
    await Promise.all([...refs].map((r) => fetch(scoped(r), { cache: "reload" }).then((x) => x.ok && x.type === "basic" ? c.put(scoped(r), x) : null).catch(() => null)));
  })().catch(() => { /* stored on the next visit instead */ }));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("sd-shell-") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET" || u.origin !== self.location.origin) return;   // other sites: not touched, not kept
  const nav = r.mode === "navigate", key = nav ? SHELL() : r;
  // A page load always asks the network, past the browser's own cache, so a reload gets the new release (30 Dec 22:27).
  e.respondWith(fetch(nav ? new Request(r.url, { cache: "no-cache", credentials: "same-origin" }) : r).then((res) => {
    if (res && res.ok && res.type === "basic" && (!nav || u.pathname === new URL(SHELL()).pathname || u.pathname === new URL(self.registration.scope).pathname)) {
      const copy = res.clone(); caches.open(CACHE).then((c) => c.put(key, copy));
    }
    return res;
  }).catch(() => caches.match(key).then((hit) => hit || (nav ? caches.match(SHELL(), { ignoreSearch: true }) : Response.error()))));
});
