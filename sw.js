const CACHE_PREFIX = "saizhang-football-live-";
const CACHE_NAME = `${CACHE_PREFIX}v9`;
const SCOPE_URL = new URL("./", self.registration.scope).href;
const SCOPE_PATH = new URL(SCOPE_URL).pathname;
const scopeAsset = (name) => new URL(name, self.registration.scope).href;
const APP_SHELL = [
  SCOPE_URL,
  scopeAsset("manifest.webmanifest"),
  scopeAsset("offline.html"),
  scopeAsset("icon-192.png"),
];

async function precacheAppShell() {
  const cache = await caches.open(CACHE_NAME);
  await cache.addAll(APP_SHELL);

  const homepage = await fetch(SCOPE_URL, { cache: "no-store" });
  if (!homepage.ok) return;
  await cache.put(SCOPE_URL, homepage.clone());

  const html = await homepage.text();
  const assets = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
    .map((match) => new URL(match[1], SCOPE_URL))
    .filter(
      (url) =>
        url.origin === self.location.origin && url.pathname.startsWith(SCOPE_PATH),
    )
    .map((url) => url.href);
  await Promise.all(
    [...new Set(assets)].map((asset) => cache.add(asset).catch(() => undefined)),
  );
}

async function dataNetworkFirst(request) {
  try {
    const response = await fetch(request);
    if (response.status >= 500) {
      return (await caches.match(request, { ignoreVary: true })) || response;
    }
    if (!response.ok) return response;

    const cache = await caches.open(CACHE_NAME);
    await cache.put(request, response.clone());
    return response;
  } catch {
    return (
      (await caches.match(request, { ignoreVary: true })) ||
      new Response(JSON.stringify({ error: "比赛数据暂时不可用" }), {
        status: 503,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      })
    );
  }
}

async function navigationNetworkFirst(request, pathname) {
  try {
    const response = await fetch(request);
    if (
      response.ok &&
      (pathname === SCOPE_PATH || pathname === `${SCOPE_PATH}index.html`)
    ) {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(SCOPE_URL, response.clone());
    }
    return response;
  } catch {
    return (
      (await caches.match(SCOPE_URL, { ignoreVary: true })) ||
      caches.match(scopeAsset("offline.html"), { ignoreVary: true })
    );
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(precacheAppShell());
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME,
            )
            .map((key) => caches.delete(key)),
        ),
      ),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  const isFotMobData =
    (url.hostname === "www.fotmob.com" &&
      (url.pathname === "/api/data/matches" ||
        url.pathname === "/api/data/matchDetails")) ||
    (url.hostname === "data.fotmob.com" &&
      /^\/tables\.ext\.\d+\.fot\.gz$/.test(url.pathname));

  if (isFotMobData) {
    event.respondWith(dataNetworkFirst(event.request));
    return;
  }

  if (url.origin !== self.location.origin || !url.pathname.startsWith(SCOPE_PATH)) {
    return;
  }

  if (event.request.mode === "navigate") {
    event.respondWith(navigationNetworkFirst(event.request, url.pathname));
    return;
  }

  event.respondWith(
    caches.match(event.request, { ignoreVary: true }).then(
      (cached) =>
        cached ||
        fetch(event.request).then((response) => {
          if (response.ok) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return response;
        }),
    ),
  );
});
