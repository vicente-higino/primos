/* Service worker of the online store. It keeps the page and the last menu for reading without signal. It never touches
   orders, accounts, addresses or prices being checked: those requests go straight to the restaurant or fail in sight. */
const version = "loja-1", files = "loja-arquivos-1", pictures = "loja-fotos-1"
self.addEventListener("activate", event => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith("loja-") && ![version, files, pictures].includes(name)) await caches.delete(name)
  await self.clients.claim()
})()))
async function trim(name, limit) { const cache = await caches.open(name), keys = await cache.keys(); for (const key of keys.slice(0, Math.max(0, keys.length - limit))) await cache.delete(key) }
async function kept(name, request, limit) {
  const cache = await caches.open(name), found = await cache.match(request)
  if (found) return found
  const response = await fetch(request)
  if (response.ok) { await cache.put(request, response.clone()); void trim(name, limit) }
  return response
}
async function fresh(request, key) {
  const cache = await caches.open(version)
  try {
    const response = await fetch(request)
    if (response.ok) await cache.put(key, response.clone())
    return response
  } catch (error) {
    const saved = await cache.match(key)
    if (!saved) throw error
    // The page says that this copy may be old.
    const headers = new Headers(saved.headers)
    headers.set("x-store-kept", "1")
    return new Response(await saved.blob(), { status: 200, headers })
  }
}
self.addEventListener("fetch", event => {
  const { request } = event, url = new URL(request.url)
  if (request.method !== "GET" || url.origin !== location.origin) return
  if (url.pathname === "/api/store/menu") event.respondWith(fresh(request, "/api/store/menu"))
  else if (url.pathname.startsWith("/api/store/images/")) event.respondWith(kept(pictures, request, 150))
  else if (url.pathname.startsWith("/loja/assets/")) event.respondWith(kept(files, request, 40))
  // One page for every address. Tracking and account pages come from here too, without any data in them.
  else if (request.mode === "navigate" && !url.pathname.startsWith("/api/")) event.respondWith(fresh(request, "/"))
})
