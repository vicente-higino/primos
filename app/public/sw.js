// Registered by the courier screen (src/savedView.ts) so Minhas entregas opens without signal.
// Keeps only the page and its scripts and styles. Requests to /api never pass through here: no order data is stored.
const name = "primos-shell-v1"
// Module scripts carry an Origin header the saved copies were fetched without. The files are the same for everyone.
const any = { ignoreVary: true }

async function keep(response) {
  const page = await response.clone().text()
  const assets = [...page.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(match => match[1])
  if (!page.includes('id="root"') || !assets.length) return
  const cache = await caches.open(name)
  // The page goes in last: a download cut short leaves the previous version whole.
  await Promise.all(assets.map(async path => { if (!await cache.match(path, any)) await cache.put(path, await asset(path)) }))
  const before = await cache.match("/", any)
  const changed = before && await before.text() !== page
  await cache.put("/", response)
  if (changed) for (const request of await cache.keys()) {
    const { pathname } = new URL(request.url)
    if (pathname !== "/" && !assets.includes(pathname)) await cache.delete(request)
  }
}

async function asset(request) {
  const response = await fetch(request)
  // The server answers an unknown file with the page itself.
  if (!response.ok || response.headers.get("content-type")?.startsWith("text/html")) throw new Error("Missing file")
  return response
}

async function navigate(event) {
  const cached = async () => await (await caches.open(name)).match("/", any)
  const online = fetch(event.request)
  event.waitUntil(online.then(response => response.ok && !response.redirected ? keep(response.clone()) : undefined).catch(() => {}))
  const slow = new Promise(done => setTimeout(done, 5000))
  const response = await Promise.race([online.catch(() => undefined), slow])
  // The tunnel's own error page (5xx) also means the restaurant cannot be reached.
  if (response && response.status < 500) return response
  return await cached() ?? online
}

self.addEventListener("install", event => {
  self.skipWaiting()
  event.waitUntil(fetch("/", { cache: "no-cache" }).then(response => { if (response.ok) return keep(response) }))
})
self.addEventListener("activate", event => event.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith("primos-shell-") && key !== name) await caches.delete(key)
  await self.clients.claim()
})()))
self.addEventListener("fetch", event => {
  const { request } = event, { origin, pathname } = new URL(request.url)
  if (request.method !== "GET" || origin !== location.origin || pathname.startsWith("/api")) return
  if (request.mode === "navigate") return event.respondWith(navigate(event))
  if (pathname.startsWith("/assets/")) event.respondWith((async () => {
    const cache = await caches.open(name), saved = await cache.match(request, any)
    if (saved) return saved
    const response = await fetch(request)
    if (response.ok && !response.headers.get("content-type")?.startsWith("text/html")) event.waitUntil(cache.put(request, response.clone()))
    return response
  })())
})
