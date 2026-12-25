/* Service worker of the online store. It keeps the page and the last menu for reading without signal. It never touches
   orders, accounts, addresses or prices being checked: those requests go straight to the restaurant or fail in sight.
   It also shows the notices about an order, which arrive with the page closed. */
const version = "loja-1", files = "loja-arquivos-1", pictures = "loja-fotos-1"
// Installed from the first visit, the store opens without signal: that visit loaded its files before this worker existed.
async function prepare() {
  try {
    const page = await fetch("/")
    if (!page.ok) return
    const html = await page.clone().text(), cache = await caches.open(version)
    await cache.put("/", page)
    await Promise.all([...new Set(html.match(/\/loja\/assets\/[^"]+/g))].map(path => kept(files, new Request(path), 40)))
    if (!await cache.match("/api/store/menu")) { const menu = await fetch("/api/store/menu"); if (menu.ok && !menu.headers.has("x-store-kept")) await cache.put("/api/store/menu", menu) }
  } catch { /* The next visit keeps them. */ }
}
// The new worker takes over at once. The pages it finds open keep working: files keep their names, and old ones stay here.
self.addEventListener("install", event => { self.skipWaiting(); event.waitUntil(prepare()) })
self.addEventListener("activate", event => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith("loja-") && ![version, files, pictures].includes(name)) await caches.delete(name)
  await self.clients.claim()
})()))
async function trim(name, limit) { const cache = await caches.open(name), keys = await cache.keys(); for (const key of keys.slice(0, Math.max(0, keys.length - limit))) await cache.delete(key) }
async function kept(name, request, limit) {
  const cache = await caches.open(name), found = await cache.match(request)
  if (found) return found
  const response = await fetch(request)
  if (response.ok && !response.headers.has("x-store-kept")) { await cache.put(request, response.clone()); void trim(name, limit) }
  return response
}
async function fresh(request, key) {
  const cache = await caches.open(version)
  let response, problem
  try { response = await fetch(request) } catch (error) { problem = error }
  // A copy from Cloudflare is shown, never kept over what came from the restaurant.
  if (response?.ok) { if (!response.headers.has("x-store-kept")) await cache.put(key, response.clone()); return response }
  // With the restaurant's computer off, Cloudflare still answers, with an error page of its own.
  if (response && response.status < 500) return response
  const saved = await cache.match(key)
  if (!saved) { if (response) return response; throw problem }
  // The page says that this copy may be old.
  const headers = new Headers(saved.headers)
  headers.set("x-store-kept", "1")
  return new Response(await saved.blob(), { status: 200, headers })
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

// Always shown, even with the page open: Safari takes the permission away from who receives in silence.
self.addEventListener("push", event => {
  let notice = {}
  try { notice = event.data.json() } catch { /* Shown without details. */ }
  const code = typeof notice.code === "string" ? notice.code : ""
  event.waitUntil(self.registration.showNotification(notice.title || "Novidade no seu pedido", { body: notice.body || "Abra a loja para ver.", lang: "pt-BR", icon: "/loja/icon-192.png", badge: "/loja/badge-96.png", tag: "pedido-" + code, renotify: true, data: { code } }))
})
// The code opens nothing by itself. The page finds the order among those kept in this browser.
self.addEventListener("notificationclick", event => {
  event.notification.close()
  const code = event.notification.data?.code ?? ""
  event.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: "window", includeUncontrolled: true })).find(client => !new URL(client.url).pathname.startsWith("/loja/"))
    if (!open) return void await self.clients.openWindow("/pedido?aviso=" + encodeURIComponent(code))
    open.postMessage({ type: "loja-aviso", code })
    await open.focus()
  })())
})
