import { createServer, request as call, type Server } from "node:http"
import { expect, test } from "@playwright/test"
import { dayOf, weekday } from "../../src/store/hours"
import type { StoreView } from "../../src/store/model"
import { ports } from "./ports"
import { press, session } from "./session"

type Kept = { value: Buffer; type: string }
type Edge = { fetch: (request: Request, env: object) => Promise<Response> }
/**
 * Stands where Cloudflare does, with the restaurant's computer on or off. With `copy`, it also runs the real program of
 * server/store/edge.js over what the restaurant last answered. The provider itself is never contacted.
 */
async function cloudflare(copy: boolean, change: (menu: StoreView) => void = () => {}) {
  const world = { off: false, orders: 0 }, host = "localhost:" + ports.store, held = new Map<string, Kept>()
  const restaurant = (path: string, method = "GET", headers: Record<string, string> = {}, body?: Buffer) => new Promise<Response>((done, fail) => {
    if (world.off) return done(new Response("<title>Error 1033</title><h1>Cloudflare Tunnel error</h1>", { status: 530, headers: { "content-type": "text/html" } }))
    const send = call({ host: "127.0.0.1", port: ports.store, path, method, agent: false, headers: { ...headers, host, "accept-encoding": "identity", ...(headers.origin ? { origin: "http://" + host } : {}) } }, async reply => { const parts: Buffer[] = []; for await (const part of reply) parts.push(part); done(new Response([204, 304].includes(reply.statusCode!) ? null : Buffer.concat(parts), { status: reply.statusCode, headers: Object.fromEntries(Object.entries(reply.headers).filter(([k]) => !["connection", "transfer-encoding", "content-length"].includes(k)).map(([k, v]) => [k, String(v)])) })) })
    send.once("error", fail); send.end(body)
  })
  const file: string = "../../server/store/edge.js", { default: edge } = await import(file) as { default: Edge }
  if (copy) {
    const keep = async (path: string) => { const reply = await restaurant(path); held.set(path, { value: Buffer.from(await reply.arrayBuffer()), type: reply.headers.get("content-type")! }) }
    await keep("/"); await keep("/api/store/menu"); await keep("/manifest.webmanifest")
    { const menu = held.get("/api/store/menu")!, view = JSON.parse(menu.value.toString()); change(view); menu.value = Buffer.from(JSON.stringify(view)) }
    for (let found = ["/"], seen = new Set(found); found.length;) { const text = held.get(found.shift()!)!.value.toString("latin1"); for (const [, name] of text.matchAll(/(?:\/loja\/assets\/|\.\/|assets\/)([\w-]+\.(?:js|css|woff2))/g)) { const path = "/loja/assets/" + name; if (!seen.has(path)) { seen.add(path); await keep(path); found.push(path) } } }
  }
  const fetchBefore = globalThis.fetch, server: Server = createServer(async (incoming, response) => {
    const parts: Buffer[] = []; for await (const part of incoming) parts.push(part)
    const path = incoming.url!, headers = Object.fromEntries(Object.entries(incoming.headers).map(([k, v]) => [k, String(v)])), direct = () => restaurant(path, incoming.method, headers, Buffer.concat(parts))
    if (incoming.method === "POST" && path === "/api/store/orders") world.orders++
    const passes = !copy || (path.startsWith("/api/") && path !== "/api/store/menu" && !path.startsWith("/api/store/images/"))
    const reply = passes ? await direct() : await edge.fetch(new Request("https://loja.test" + path, { method: incoming.method, headers: { "x-own": "1" } }), { HEADERS: "{}", COPY: { getWithMetadata: async (key: string) => { const found = held.get(key); return { value: found ? new Response(new Uint8Array(found.value)).body : null, metadata: found && { type: found.type } } } } })
    response.writeHead(reply.status, Object.fromEntries(reply.headers)).end(Buffer.from(await reply.arrayBuffer()))
  })
  globalThis.fetch = (async (input: Request, init?: RequestInit) => input instanceof Request && input.headers.get("x-own") ? restaurant(new URL(input.url).pathname + new URL(input.url).search, input.method) : fetchBefore(input, init)) as typeof fetch
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done))
  return { world, url: "http://localhost:" + (server.address() as { port: number }).port, close: () => { globalThis.fetch = fetchBefore; server.close(); server.closeAllConnections() } }
}

test("a returning customer still sees the menu when only Cloudflare answers", async ({ page }) => {
  const { world, url, close } = await cloudflare(false)
  try {
    await page.goto(url + "/"); await expect(page.getByRole("heading", { level: 1, name: "Primos Teste" })).toBeVisible()
    await page.evaluate(() => navigator.serviceWorker.ready); await expect.poll(() => page.evaluate(async () => !!await caches.match("/api/store/menu") && !!await caches.match("/"))).toBe(true)
    world.off = true; await page.goto(url + "/")
    await expect(page.getByText(/^Sem conexão com o restaurante\.$/)).toBeVisible(); await expect(page.getByText("Sem receber pedidos no momento")).toBeVisible(); await expect(page.getByText("Cloudflare Tunnel error")).toHaveCount(0)
    world.off = false; await page.reload(); await expect(page.getByText(/Sem conexão com o restaurante/)).toHaveCount(0)
  } finally { close() }
})

test("a first visit with the computer off opens the menu, keeps the cart and sends nothing", async ({ page }) => {
  const { world, url, close } = await cloudflare(true, view => { view.whatsapp = "21999990000" }), tap = press(page), errors: string[] = []; page.on("pageerror", e => errors.push(e.message))
  try {
    world.off = true
    await page.goto(url + "/p/" + session.burger.id); await tap(page.getByRole("button", { name: /Adicionar ao carrinho/ }))
    await page.goto(url + "/"); await expect(page.getByRole("heading", { level: 1, name: "Primos Teste" })).toBeVisible(); await expect(page.getByText(/^Sem conexão com o restaurante\.$/)).toBeVisible(); await expect(page.getByText("Sem receber pedidos no momento")).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); await page.screenshot({ path: test.info().outputPath("menu.png") })
    // During opening hours there is another way to order.
    const call = page.getByRole("link", { name: "Ligar (21) 3333-0000" }); await expect(call).toHaveAttribute("href", "tel:2133330000"); expect((await call.boundingBox())!.height).toBeGreaterThanOrEqual(48); await expect(page.getByRole("link", { name: "WhatsApp" })).toHaveAttribute("href", "https://wa.me/5521999990000")
    await tap(page.getByRole("button", { name: /Ver carrinho/ })); await expect(page.getByText(/^Sem receber pedidos no momento\./)).toBeVisible(); await expect(page.locator("footer.action button")).toBeDisabled(); await page.screenshot({ path: test.info().outputPath("cart.png") })
    await page.goto(url + "/finalizar"); await expect(page.getByText(/Seu carrinho está guardado/)).toBeVisible(); await expect(page.getByRole("button", { name: /Enviar pedido|Pagar com/ })).toBeDisabled(); expect(world.orders).toBe(0)
    // Back on: the same cart goes on.
    world.off = false; await page.goto(url + "/carrinho"); await expect(page.getByText(session.burger.name).first()).toBeVisible(); await expect(page.getByRole("button", { name: /Continuar/ })).toBeEnabled()
    expect(errors).toEqual([])
  } finally { close() }
})

test("outside opening hours an unreachable restaurant is only closed, and says when it opens", async ({ page }) => {
  // Open in two days, for a few hours. The copy also believes it was open when it was made.
  const later = weekday(dayOf(Date.now() + 2 * 86_400_000)), names = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"], hours = { periods: [{ days: [later], from: "18:00", to: "23:00" }], special: [] }
  const { world, url, close } = await cloudflare(true, view => { view.hours = { delivery: hours, pickup: hours } })
  try {
    world.off = true; await page.goto(url + "/"); await expect(page.locator(".status")).toContainText(`Fechado Abre ${names[later - 1]} às 18h.`)
    await expect(page.getByText(/Sem conexão/)).toHaveCount(0); await expect(page.getByText(/^Cardápio das/)).toBeVisible(); await expect(page.getByRole("link", { name: /^Ligar/ })).toHaveCount(0); await page.screenshot({ path: test.info().outputPath("closed.png") })
    await page.goto(url + "/p/" + session.burger.id); await press(page)(page.getByRole("button", { name: /Adicionar ao carrinho/ })); await page.goto(url + "/carrinho")
    await expect(page.getByText(/^Fechado\./)).toBeVisible(); await expect(page.locator("footer.action button")).toBeDisabled()
  } finally { close() }
})
