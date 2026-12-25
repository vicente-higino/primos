// The store with the restaurant's computer off, against a local stand-in for Cloudflare. Nothing leaves this computer.
import assert from "node:assert/strict"
import { existsSync, mkdtempSync, rmSync } from "node:fs"
import { createServer, request as call } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { isolated } from "./operations.ts"
import { unfold } from "../src/store/fold.ts"

const shop = "pedidos.exemplo-primos.com.br", token = "token-ficticio-de-teste-1234567890"

test("the menu stays up in Cloudflare while this computer is off", { skip: !isolated, timeout: 90_000 }, async t => {
  const home = mkdtempSync(join(tmpdir(), "primos-copia-"))
  type Route = { id: string; pattern: string; script?: string }
  type Kept = { value: Buffer; metadata: { type: string } }
  const world = { denied: false, down: false, next: 1, writes: 0, log: [] as string[], records: [] as object[], tunnels: [] as string[], routes: [] as Route[], spaces: new Map<string, { title: string; kept: Map<string, Kept> }>(), scripts: new Map<string, { code: string; metadata: { main_module: string; bindings: { type: string; name: string; namespace_id?: string; text?: string }[] } }>() }
  const cloud = createServer(async (incoming, response) => {
    const parts: Buffer[] = []; for await (const part of incoming) parts.push(part)
    const raw = Buffer.concat(parts), url = new URL(incoming.url!, "http://x"), path = url.pathname, method = incoming.method!
    const json = (status: number, result: unknown) => response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify({ result }))
    if (world.down) return void incoming.socket.destroy()
    if (method !== "GET") world.log.push(method + " " + path)
    const input = () => JSON.parse(raw.toString()), id = path.split("/").at(-1)!
    if (path === "/zones") return json(200, url.searchParams.get("name") === "exemplo-primos.com.br" ? [{ id: "z1", name: "exemplo-primos.com.br", account: { id: "a1" } }] : [])
    if (path.includes("/cfd_tunnel")) { if (method === "GET") return json(200, world.tunnels.map(id => ({ id }))); const made = crypto.randomUUID(); world.tunnels.push(made); return json(200, { id: made }) }
    if (path.includes("/dns_records")) { if (method === "GET") return json(200, world.records); if (method === "DELETE") { world.records = []; return json(200, {}) } const made = { ...input(), id: "r1" }; world.records = [made]; return json(200, made) }
    if (world.denied) return json(403, null)
    if (path.startsWith("/zones/z1/workers/routes")) {
      if (method === "GET") return json(200, world.routes)
      if (method === "POST") { const route = { ...input(), id: "route" + world.next++ }; world.routes.push(route); return json(200, { id: route.id }) }
      const had = world.routes.length; world.routes = world.routes.filter(r => r.id !== id); return json(world.routes.length < had ? 200 : 404, { id })
    }
    if (path.startsWith("/accounts/a1/workers/scripts/")) {
      if (method === "DELETE") return world.scripts.delete(id) ? void response.writeHead(200).end() : json(404, null) // Nothing in the answer, as the real one.
      const form = await new Response(raw, { headers: { "content-type": incoming.headers["content-type"]! } }).formData(), file = form.get("edge.js") as File
      assert.equal(file.type, "application/javascript+module")
      world.scripts.set(id, { code: await file.text(), metadata: JSON.parse(await (form.get("metadata") as File).text()) }); return json(200, {})
    }
    const spaces = "/accounts/a1/storage/kv/namespaces", show = ([id, s]: [string, { title: string }]) => ({ id, title: s.title })
    if (path === spaces) { if (method === "GET") return json(200, url.searchParams.get("page") === "1" ? [...world.spaces].map(show) : []); const made = "space" + world.next++; world.spaces.set(made, { title: input().title, kept: new Map() }); return json(200, { id: made, title: input().title }) }
    const [, key, ...rest] = path.slice(spaces.length).split("/"), space = world.spaces.get(key)
    if (!space) return json(404, null)
    if (!rest.length) { if (method === "DELETE") world.spaces.delete(key); return json(200, show([key, space])) }
    if (rest.join("/") === "bulk") { for (const { key, value, base64, metadata } of input()) { assert.equal(base64, true); space.kept.set(key, { value: Buffer.from(value, "base64"), metadata }); world.writes++ } return json(200, { unsuccessful_keys: [] }) }
    for (const key of input()) space.kept.delete(key)
    return json(200, { unsuccessful_keys: [] })
  })
  await new Promise<void>(done => cloud.listen(0, "127.0.0.1", done))
  Object.assign(process.env, { PRIMOS_HOME: home, PRIMOS_CLOUDFLARE_URL: "http://127.0.0.1:" + (cloud.address() as AddressInfo).port, PRIMOS_STORE_PORT: "0" })
  const script = join(home, "fake.mjs"), { writeFileSync } = await import("node:fs")
  writeFileSync(script, `import { readFileSync } from "node:fs"; import { createServer } from "node:http"
    const config = JSON.parse(readFileSync(process.argv[process.argv.indexOf("--config") + 1], "utf8"))
    createServer((_, r) => r.writeHead(200).end()).listen(Number(config.metrics.split(":")[1]), "127.0.0.1")`)

  const { store } = await import("./store-tools.ts"), s = await store({}, true)
  const { doorPort, setStoreDomain, startStoreDoor, syncStoreDoor } = await import("../server/store/door.ts")
  const { program } = await import("../server/tunnelEngine.ts"), tunnel = await import("../server/store/tunnel.ts"), copy = await import("../server/store/copy.ts")
  const { saveSettings } = await import("../server/settings.ts")
  Object.assign(program, { file: process.execPath, args: [script] })
  const put = async (values: Parameters<typeof saveSettings>[0]) => { await saveSettings(values, { actor: "teste", deviceId: "teste" }); await syncStoreDoor(); await tunnel.syncStoreTunnel(); await copy.syncStoreCopy() }
  const state = join(home, "https", "store-copy.json"), only = () => [...world.spaces.values()][0], kept = () => [...only().kept.keys()], later = () => Date.now() + 6 * 60_000
  startStoreDoor()
  const stops = [tunnel.startStoreTunnel(), copy.startStoreCopy()]

  // The real program, as Cloudflare runs it: a name for the copy, and a fetch that goes to the restaurant.
  const file: string = "../server/store/edge.js", { default: edge } = await import(file) as { default: { fetch: (request: Request, env: object) => Promise<Response> } }
  let origin: "on" | "off" | "gone" = "on", asked: string[] = []
  const visit = async (path: string, init: RequestInit = {}, scheme = "https") => {
    const before = globalThis.fetch, [{ metadata }] = world.scripts.values(), port = doorPort()!
    globalThis.fetch = async (input: unknown) => {
      const request = input as Request, url = new URL(request.url); asked.push(url.pathname)
      if (origin === "gone") throw new TypeError("no answer")
      if (origin === "off") return new Response("<h1>Error 1033</h1>", { status: 530, headers: { "content-type": "text/html" } })
      return new Promise<Response>((done, fail) => call({ host: "127.0.0.1", port, path: url.pathname + url.search, method: request.method, agent: false, headers: { ...Object.fromEntries(request.headers), host: shop } }, async reply => { const parts: Buffer[] = []; for await (const part of reply) parts.push(part); done(new Response(Buffer.concat(parts), { status: reply.statusCode, headers: reply.headers as Record<string, string> })) }).once("error", fail).end())
    }
    const binding = metadata.bindings.find(b => b.type === "kv_namespace")!, text = metadata.bindings.find(b => b.type === "plain_text")!
    try { return await edge.fetch(new Request(`${scheme}://${shop}${path}`, init), { [text.name]: text.text, [binding.name]: { getWithMetadata: async (key: string) => { const found = world.spaces.get(binding.namespace_id!)?.kept.get(key); return { value: found ? new Response(new Uint8Array(found.value)).body : null, metadata: found?.metadata ?? null } } } }) }
    finally { globalThis.fetch = before }
  }
  try {
    await t.test("off until asked for, and only once the name is the store's", async () => {
      await put({ CLOUDFLARE_TOKEN: token, STORE_LISTENER: "on", STORE_DOMAIN: shop }); assert.equal(copy.storeCopyStatus().phase, "off"); assert.equal(world.spaces.size, 0); assert.equal(existsSync(state), false)
      // Someone's website at that name: the tunnel cannot have it, and nothing is put in front of it.
      world.records = [{ id: "site", type: "A", content: "203.0.113.9" }]; await put({ STORE_DOMAIN: "outro.exemplo-primos.com.br", STORE_COPY: "on" })
      assert.match(tunnel.storeTunnelStatus().problem, /já é usado/); await copy.watchStoreCopy(later()); assert.equal(copy.storeCopyStatus().phase, "off"); assert.equal(world.routes.length, 0); assert.equal(world.spaces.size, 0)
      world.records = []; await put({ STORE_COPY: null })
    })
    await t.test("a token without the permissions says which ones", async () => {
      world.denied = true; await put({ STORE_DOMAIN: shop, STORE_COPY: "on" })
      for (let i = 0; i < 20 && tunnel.storeTunnelStatus().phase !== "ready"; i++) { await new Promise(done => setTimeout(done, 300)); await tunnel.watchStoreTunnel() }
      assert.equal(tunnel.storeTunnelStatus().phase, "ready"); await copy.watchStoreCopy()
      assert.match(copy.storeCopyStatus().problem, /Workers Scripts.*Workers KV Storage.*Workers Routes/); assert.equal(world.routes.length, 0); world.denied = false
    })
    await t.test("a Worker of the owner on the same address is left alone", async () => {
      world.routes = [{ id: "theirs", pattern: shop + "/*", script: "site-do-dono" }]; await copy.syncStoreCopy()
      assert.match(copy.storeCopyStatus().problem, /Já existe um Worker/); assert.deepEqual(world.routes.map(r => r.id), ["theirs"]); assert.equal(world.scripts.size, 0); world.routes = []
    })
    await t.test("copies only what is public, and keeps orders away from the program", async () => {
      await copy.syncStoreCopy(); assert.equal(copy.storeCopyStatus().problem, ""); assert.equal(copy.storeCopyStatus().phase, "ready")
      const [name] = world.scripts.keys()
      assert.deepEqual(world.routes.map(r => [r.pattern.slice(shop.length), r.script]), [["/api/*", undefined], ["/api/store/menu", name], ["/api/store/images/*", name], ["/*", name]])
      for (const key of kept()) assert.match(key, /^(\/|\/manifest\.webmanifest|\/api\/store\/menu|\/api\/store\/images\/[\da-f-]+|\/loja\/.+)$/)
      assert.ok(kept().some(k => k.endsWith(".js"))); assert.ok(!kept().some(k => k.endsWith(".woff") || k.endsWith("sw.js")))
      const { at: _a, ...menu } = (await (await import("../server/store/catalog.ts")).storeView())!, { at: _b, ...held } = unfold(JSON.parse(only().kept.get("/api/store/menu")!.value.toString())); assert.deepEqual(held.items, JSON.parse(JSON.stringify(menu.items)))
      const everything = [...only().kept.values()].map(k => k.value.toString("latin1")).join("\n"); assert.ok(!everything.includes(token)); assert.ok(!JSON.stringify([...world.scripts.values()]).includes(token))
      const made = world.log.filter(l => l.startsWith("PUT") || l.startsWith("POST")); assert.match(made.findLast(l => l.includes("scripts"))!, /scripts/); assert.ok(made.lastIndexOf("PUT /accounts/a1/workers/scripts/" + name) < made.indexOf("POST /zones/z1/workers/routes"), "no route before the program is ready")
    })
    await t.test("the restaurant answers first", async () => {
      origin = "on"; const menu = await visit("/api/store/menu"); assert.equal(menu.status, 200); assert.equal(menu.headers.get("x-store-kept"), null)
      assert.equal((await visit("/")).status, 200); assert.equal((await visit("/p/nada")).status, 404, "its own refusals pass")
    })
    await t.test("without it, the page, the menu and the files come from the copy", async () => {
      for (const how of ["off", "gone"] as const) {
        origin = how
        const page = await visit("/p/qualquer"), html = await page.text(); assert.equal(page.status, 503, "search engines come back later"); assert.match(html, /<div id="root"/); assert.match(page.headers.get("content-security-policy")!, /default-src 'self'/); assert.equal(page.headers.get("cache-control"), "no-store")
        for (const path of html.match(/\/loja\/assets\/[^"]+/g)!) assert.equal((await visit(path)).status, 200, path)
        const menu = await visit("/api/store/menu"); assert.equal(menu.status, 200); assert.equal(menu.headers.get("x-store-kept"), "1"); assert.equal((await menu.json()).name, "Primos Teste")
      }
      const plain = await visit("/p/x?y=1", {}, "http"); assert.equal(plain.status, 308); assert.equal(plain.headers.get("location"), `https://${shop}/p/x?y=1`)
      assert.equal(await (await visit("/", { method: "HEAD" })).text(), "")
      origin = "off"; for (const path of ["/api/store/account", "/api/store/track", "/api/store/images/nada", "/sw.js", "/robots.txt"]) assert.equal((await visit(path)).status, 530, path)
      asked = []; const order = await visit("/api/store/orders", { method: "POST", body: "{}" }); assert.equal(order.status, 530); assert.equal(asked.length, 1, "an order is never sent twice nor answered by the copy")
      origin = "on"
    })
    await t.test("only changes are sent, and what left the store leaves the copy", async () => {
      const before = world.writes; await copy.watchStoreCopy(later()); assert.equal(world.writes, before, "nothing changed"); await copy.syncStoreCopy(); assert.equal(world.writes, before)
      await s.set({ name: "Primos Renovado" }); await copy.watchStoreCopy(later()); assert.ok(world.writes > before && world.writes <= before + 3); assert.equal(JSON.parse(only().kept.get("/api/store/menu")!.value.toString()).name, "Primos Renovado")
      const { readFileSync } = await import("node:fs"), saved = JSON.parse(readFileSync(state, "utf8")); saved.sent["/loja/assets/antigo.js"] = "x"; writeFileSync(state, JSON.stringify(saved)); only().kept.set("/loja/assets/antigo.js", { value: Buffer.from("x"), metadata: { type: "text/javascript" } })
      await copy.watchStoreCopy(later()); assert.ok(!kept().includes("/loja/assets/antigo.js"))
    })
    await t.test("a published photo goes once, in one size, and an unpublished one leaves", async () => {
      const { db } = await import("../server/db.ts"), id = crypto.randomUUID(), { items } = (await (await import("../server/store/catalog.ts")).storeView())!
      await db.storeImage.create({ data: { id, name: "x", width: 640, height: 480, size: 6, actor: "t", files: { create: [320, 640].map(width => ({ width, type: "image/webp", data: new Uint8Array(Buffer.from("w" + width)) })) } } })
      const products = (on: boolean) => ({ [items[0].id]: { pictures: on ? [{ id, alt: "Teste", x: 50, y: 50 }] : [] } }), path = "/api/store/images/" + id
      await s.set({ products: products(true) }); await copy.watchStoreCopy(later()); assert.equal(only().kept.get(path)!.value.toString(), "w640")
      origin = "off"; const photo = await visit(path + "?w=1280"); assert.equal(photo.status, 200); assert.equal(photo.headers.get("content-type"), "image/webp"); assert.equal(photo.headers.get("x-store-kept"), "1", "so the browser never keeps the small one"); origin = "on"
      const before = world.writes; await copy.syncStoreCopy(); assert.equal(world.writes, before)
      await s.set({ products: products(false) }); await copy.watchStoreCopy(later()); assert.ok(!kept().includes(path))
    })
    await t.test("it repairs what was deleted in the panel, and finds its own things again", async () => {
      world.routes = world.routes.filter(r => !r.pattern.endsWith("menu")); world.spaces.clear(); await copy.syncStoreCopy(); assert.equal(copy.storeCopyStatus().problem, ""); assert.equal(world.routes.length, 4); assert.ok(kept().includes("/"))
      rmSync(state); await copy.syncStoreCopy(); assert.equal(world.spaces.size, 1); assert.equal(world.routes.length, 4); assert.equal(world.scripts.size, 1)
    })
    await t.test("Cloudflare not answering changes nothing, and it is tried again", async () => {
      world.down = true; await copy.syncStoreCopy(); assert.equal(copy.storeCopyStatus().phase, "failed"); assert.match(copy.storeCopyStatus().problem, /Sem resposta da Cloudflare/); world.down = false
      await copy.watchStoreCopy(later()); assert.equal(copy.storeCopyStatus().phase, "ready")
    })
    await t.test("turned off, nothing of it stays", async () => {
      const id = world.routes.find(r => r.pattern === shop + "/*")!.id; world.log = []
      await put({ STORE_LISTENER: "off" }); assert.deepEqual(copy.storeCopyStatus(), { phase: "off", problem: "", at: null }); assert.equal(world.log[0], "DELETE /zones/z1/workers/routes/" + id, "the route of the pages goes first")
      assert.ok(!world.routes.some(r => r.script)); assert.equal(world.scripts.size, 0); assert.equal(world.spaces.size, 0); assert.equal(existsSync(state), false)
    })
  } finally {
    stops.forEach(stop => stop()); setStoreDomain("")
    cloud.close(); cloud.closeAllConnections()
    await s.close()
    rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
})
