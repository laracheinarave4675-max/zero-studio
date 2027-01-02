const CACHE = "zero-studio-anime-shell-v3";
const FILES = [
  "./",
  "./index.html",
  "./anime-studio.css",
  "./anime-studio.js",
  "./anime-studio-core.mjs",
  "./compute-archive.mjs",
  "./compute-orchestrator.mjs",
  "./manifest.webmanifest"
];
const isAppFile = url => /\.(?:html|css|m?js|webmanifest)$/i.test(url.pathname);

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith("zero-studio-") && key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  if (event.request.mode === "navigate" || isAppFile(url)) {
    event.respondWith(
      fetch(event.request, { cache: "no-store" }).then(response => {
        if (response.ok) caches.open(CACHE).then(cache => cache.put(event.request, response.clone()));
        return response;
      }).catch(async () => {
        const cached = await caches.match(event.request);
        return cached || new Response("ZERO STUDIO: تعذر تحميل ملف الاستوديو. اتصل بالإنترنت ثم أعد المحاولة.", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }
        });
      })
    );
  }
});
