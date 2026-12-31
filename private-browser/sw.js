// Only the fixed UI is in Cache Storage. Never cache reader POSTs or
// authentication redirects. Individual comic files live in IndexedDB.
const version = "pb-pages-v22-94e9b94e21e4";
const assets = new Set([
  "/pdf.min.js",
  "/pdf.worker.min.js",
  "/feed.js",
  "/pages-index.js",
  "/",
  "/icons.js",
  "/app.js",
  "/account-sites.js",
  "/app192.png",
  "/app512.png",
  "/bili.js",
  "/catalog.js",
  "/core.js",
  "/album-shelf.js",
  "/db.js",
  "/fashion.js",
  "/install.js",
  "/kr-flow.js",
  "/kr-toc.js",
  "/kr.js",
  "/launch.js",
  "/library.css",
  "/library.js",
  "/manhuagui.js",
  "/manifest.webmanifest",
  "/maskable512.png",
  "/offline.js",
  "/paint.js",
  "/photo-grid.js",
  "/artists.js",
  "/social.js",
  "/community.html",
  "/community.css",
  "/community.js",
  "/asia-feed.js",
  "/swim.js",
  "/photo-similarity.js",
  "/photobooks.js",
  "/planet.svg",
  "/reading.js",
  "/ridge.svg",
  "/saved-manga.js",
  "/sites.js",
  "/strip.js",
  "/style.css",
  "/engines.js",
  "/zoom.js",
  "/taiwan-wall.js",
  "/suggest.js",
  "/waves.js",
].map(path=>new URL(path.slice(1),self.registration.scope).pathname));
self.addEventListener("install", (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(version);
      await Promise.all(
        [...assets].map(async (path) => {
          const response = await fetch(path + "?recover=22", {
            cache: "reload",
            credentials: "same-origin",
          });
          if (!response.ok || response.redirected)
            throw Error("UI unavailable");
          if (
            path === new URL(self.registration.scope).pathname &&
            !(await response.clone().text()).includes('id="address"')
          )
            throw Error("Invalid application shell");
          await cache.put(path, response);
        }),
      );
      await self.skipWaiting();
    })(),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith("pb-pages-") && key !== version)
          await caches.delete(key);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (event) => {
  const request = event.request,
    u = new URL(request.url);
  const pictures=new URL('__savedpics/',self.registration.scope);
  if(u.origin===pictures.origin&&u.pathname.startsWith(pictures.pathname)){
    event.respondWith((async()=>{
      if(request.destination!=='image'||request.method!=='GET')return Response.error();
      return (await (await caches.open('pb-local-pictures-v1')).match(request))||Response.error();
    })());
    return;
  }

  if (
    request.method !== "GET" ||
    u.origin !== location.origin ||
    !assets.has(u.pathname)
  )
    return;
  if (u.pathname === new URL(self.registration.scope).pathname && request.mode !== "navigate") return;
  // This version is installed atomically. Launch from its public UI files
  // without waiting for a sleeping host. Never intercept content or API calls.
  event.respondWith(
    (async () => {
      const cache = await caches.open(version);
      const cached = await cache.match(u.pathname);
      const launch =
        request.mode === "navigate" && u.searchParams.get("launch") === "pwa";
      const repair =
        u.searchParams.has("recover") ||
        new URL(request.referrer || self.location.href).searchParams.has(
          "recover",
        );
      if (cached && (!repair || (request.mode !== "navigate" && u.searchParams.get("recover") === "22")) && (launch || request.mode !== "navigate"))
        return cached;
      try {
        const response = await fetch(request, {
          signal: AbortSignal.timeout(4500),
        });
        if (response.status < 500 || !cached) return response;
      } catch {}
      return cached || Response.error();
    })(),
  );
});

self.addEventListener("message", e=>{
 if(e.data==="pb-pictures-check")e.source?.postMessage("pb-pictures-ready");
});
