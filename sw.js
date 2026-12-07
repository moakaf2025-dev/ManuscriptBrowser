/* متصفح المخطوطات — service worker for the web version (2.9.0).
 *
 * Makes the installed app open with no connection: the program's own files are
 * kept in a cache. The reader's manuscripts never pass through here - they are
 * opened from the device as files and never fetched over the network.
 *
 * - The page itself (index.html) is fetched fresh when there is a connection, so
 *   a new version arrives on the next visit; offline, the cached copy is used.
 * - Everything else is cache-first: the build's script and style files carry a
 *   content hash in their names, so a cached copy is never stale.
 * - BUILD_ID is stamped by BUILD-WEB.cmd; a new build gets a new cache and the
 *   old one is deleted once the new worker takes over.
 */
const BUILD_ID = "1796653373531";
const CACHE = `mb-${BUILD_ID}`;
const CORE = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-maskable-512.png",
  "./apple-touch-icon.png",
  "./app-icon.webp",
  "./splash.webp",
  "./pdf.worker.min.mjs",
  "./libarchive.wasm",
  "./libarchive-worker.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // "reload": bypass the browser's HTTP cache, so a new build never caches
    // the previous build's index.html as its offline copy.
    await cache.addAll(CORE.map((u) => new Request(u, { cache: "reload" })));
    // The hashed bundle files, as the build lists them.
    try {
      const res = await fetch("./asset-manifest.json", { cache: "no-store" });
      const manifest = await res.json();
      const files = Object.values(manifest.files || {})
        .filter((f) => typeof f === "string" && !f.endsWith(".map"))
        .map((f) => (f.startsWith("/") ? "." + f : f));
      await cache.addAll(files);
    } catch { /* the bundle is cached on first use instead */ }
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith("mb-") && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === "navigate") {
    event.respondWith((async () => {
      try {
        // "no-cache": always ask the server, never the browser's HTTP cache.
        // A stale index.html (GitHub Pages caches it ~10 minutes) points at the
        // previous build's script files, and those may no longer exist.
        const fresh = await fetch(req, { cache: "no-cache" });
        const cache = await caches.open(CACHE);
        cache.put("./index.html", fresh.clone());
        return fresh;
      } catch {
        return (await caches.match("./index.html")) || Response.error();
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const hit = await caches.match(req, { ignoreSearch: true });
    if (hit) return hit;
    const res = await fetch(req);
    if (res.ok) {
      const cache = await caches.open(CACHE);
      cache.put(req, res.clone());
    }
    return res;
  })());
});
