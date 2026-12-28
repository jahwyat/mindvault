// Keeps the app itself on the phone, so a launch draws at once instead of sitting black while it downloads.
// Only the page, hashed build files and still images are kept; the API and video always go to the network.
const CACHE = "mindvault-v1";
const PAGE_WAIT_MS = 1500;

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(savePage(fetch("/", { cache: "no-cache" })));
});
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

// Store the newest page together with its script and styles, and drop the ones it no longer uses.
async function savePage(request) {
  const res = await request;
  if (!res.ok || !res.headers.get("content-type")?.includes("text/html")) return res;
  const copy = res.clone();
  const html = await res.clone().text();
  const needed = [...html.matchAll(/\/assets\/[^"]+\.(?:js|css)/g)].map((m) => m[0]);
  const cache = await caches.open(CACHE);
  const missing = [];
  for (const url of needed) if (!(await cache.match(url))) missing.push(url);
  await cache.addAll(missing); // the page is only swapped once everything it needs is here
  await cache.put("/", copy);
  for (const key of await cache.keys()) {
    const path = new URL(key.url).pathname;
    if (/\.(js|css)$/.test(path) && path.startsWith("/assets/") && !needed.includes(path)) await cache.delete(key);
  }
  return res;
}

// Newest page if the network is quick; otherwise the saved one, and the new one is stored for next time.
async function openPage(e) {
  const saved = await caches.match("/");
  const fresh = fetch(e.request);
  const stored = savePage(fresh.then((r) => r.clone())).catch(() => {});
  e.waitUntil(stored);
  if (!saved) return fresh;
  const slow = new Promise((resolve) => setTimeout(() => resolve(saved), PAGE_WAIT_MS));
  return Promise.race([fresh.then((r) => (r.ok ? r : saved), () => saved), slow]);
}

async function fromCache(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.status === 200) await cache.put(request, res.clone());
  return res;
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/") || /^\/(privacy|terms|support)\.html$/.test(url.pathname)) return;
  if (e.request.mode === "navigate") e.respondWith(openPage(e));
  else if (/^\/(assets|icons)\/|^\/media\/.*\.jpg$/.test(url.pathname)) e.respondWith(fromCache(e.request));
});
