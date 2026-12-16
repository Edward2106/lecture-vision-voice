/* Vite inserts the build-specific asset list and cache name. */
const SHELL = "__SHELL_CACHE__";
const ASSETS = __SHELL_ASSETS__;
const PACK = "lecturesight-pack-v1-";
const isPage = (path) => /^\/(?:about|evidence|watch\/[\w-]+)?\/?$/.test(path);

async function cachePage(path, requireStorage = true) {
  const response = await fetch(path, { headers: { Accept: "text/html" }, redirect: "error" });
  if (response.status !== 200 || !response.headers.get("content-type")?.includes("text/html"))
    throw Error("navigation");
  try { await (await caches.open(SHELL)).put(path, response.clone()); }
  catch (error) { if (requireStorage) throw error; }
  return response;
}

self.addEventListener("install", (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL);
      await Promise.all(
        ASSETS.map(async (path) => {
          const response = await fetch(path, { redirect: "error" });
          const type = response.headers.get("content-type") || "";
          const valid = path.endsWith(".js")
            ? /javascript/.test(type)
            : path.endsWith(".css")
              ? type.includes("text/css")
              : path.endsWith(".svg")
                ? type.includes("image/svg+xml")
                : path.endsWith(".ico")
                  ? /image\/(?:x-icon|vnd.microsoft.icon)/.test(type)
              : path.endsWith(".png")
                ? type.includes("image/png")
                : type.includes("json");
          if (response.status !== 200 || !valid) throw Error(path);
          await cache.put(path, response);
        }),
      );
      await cachePage("/");
      try {
        const index = await fetch("/packs/index.json", { redirect: "error" });
        if (
          index.status === 200 &&
          index.headers.get("content-type")?.includes("json") &&
          Array.isArray((await index.clone().json()).packs)
        )
          await cache.put("/packs/index.json", index);
      } catch {
        /* A direct visit to a pack can work without the library index. */
      }
    })(),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith("lecturesight-shell-") && key !== SHELL) await caches.delete(key);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("message", (event) => {
  if (event.data === "activate") event.waitUntil(self.skipWaiting());
  if (typeof event.data?.page === "string" && isPage(event.data.page)) {
    const path = event.data.page;
    event.waitUntil(
      (async () => {
        let saved = false;
        try {
          await cachePage(path);
          saved = true;
        } catch {
          saved = !!(await (await caches.open(SHELL)).match(path));
        }
        event.ports[0]?.postMessage(saved);
      })(),
    );
  }
});

async function cachedMedia(response, request) {
  if (request.method === "HEAD") return new Response(null, { headers: response.headers });
  const range = request.headers.get("range");
  if (!range) return response;
  const blob = await response.blob();
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  const start = match?.[1] ? Number(match[1]) : Math.max(0, blob.size - Number(match?.[2]));
  const end = match?.[1] && match[2] ? Math.min(blob.size - 1, Number(match[2])) : blob.size - 1;
  if (
    !match ||
    !(match[1] || match[2]) ||
    !Number.isSafeInteger(start) ||
    start > end ||
    start >= blob.size
  )
    return new Response(null, {
      status: 416,
      headers: { "Content-Range": "bytes */" + blob.size },
    });
  return new Response(blob.slice(start, end + 1), {
    status: 206,
    headers: {
      "Content-Range": `bytes ${start}-${end}/${blob.size}`,
      "Accept-Ranges": "bytes",
      "Content-Type": response.headers.get("content-type"),
      "Content-Length": String(end - start + 1),
    },
  });
}
self.addEventListener("fetch", (event) => {
  const req = event.request,
    url = new URL(req.url);
  if (
    url.origin !== self.location.origin ||
    !["GET", "HEAD"].includes(req.method) ||
    req.headers.has("x-lecturesight-save")
  )
    return;
  if (req.mode === "navigate" && isPage(url.pathname)) {
    event.respondWith(
      cachePage(url.pathname, false).catch(
        async () => (await (await caches.open(SHELL)).match(url.pathname)) || Response.error(),
      ),
    );
  } else if (ASSETS.includes(url.pathname)) {
    event.respondWith(
      caches.open(SHELL).then(async (c) => (await c.match(url.pathname)) || fetch(req)),
    );
  } else if (url.pathname === "/packs/index.json") {
    event.respondWith(
      (async () => {
        const c = await caches.open(SHELL);
        try {
          const res = await fetch(req);
          if (
            res.status === 200 &&
            res.headers.get("content-type")?.includes("json") &&
            Array.isArray((await res.clone().json()).packs)
          )
            await c.put(req, res.clone());
          return res;
        } catch {
          return (await c.match(req)) || Response.error();
        }
      })(),
    );
  } else {
    const pack = /^\/packs\/([\w-]+)\//.exec(url.pathname);
    if (pack)
      event.respondWith(
        (async () => {
          const saved = await caches.match(url.href, { cacheName: PACK + pack[1] });
          if (saved && url.pathname.endsWith("/manifest.json")) {
            try {
              return await fetch(req);
            } catch {
              return saved;
            }
          }
          return saved ? cachedMedia(saved, req) : fetch(req);
        })(),
      );
  }
});
