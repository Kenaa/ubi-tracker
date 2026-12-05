// App shell cache so the tracker opens offline. Data itself lives in Supabase
// and in the phone's local storage, never in this cache.
const CACHE = "ubi-v10";
const V = "?v=10"; // keep in step with the ?v= on the script and style tags in index.html
const SHELL = ["./", "index.html", "style.css" + V, "app.js" + V, "cycles.js" + V, "config.js" + V, "vendor/supabase-2.118.0.js" + V,
  "manifest.webmanifest", "icons/icon.svg", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Network first for our own files (so updates show up), cache as fallback.
// Scripts and styles carry ?v=N, so a page only ever loads the files it was
// released with; "no-cache" makes the browser check with the server first.
// Page loads keep the original request so redirects still work in Safari.
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  e.respondWith(
    (e.request.mode === "navigate" ? fetch(e.request) : fetch(e.request.url, { cache: "no-cache", credentials: "same-origin" })).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request).then(m => m || caches.match("index.html")))
  );
});
