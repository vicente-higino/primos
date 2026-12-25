// What the internet can and cannot reach through the online store, and what a restore brings back.
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { request } from "node:http"
import test from "node:test"
import { audit, isolated } from "./operations.ts"
import { store } from "./store-tools.ts"
import { createBackup } from "../server/backups.ts"
import { db } from "../server/db.ts"
import { restoreBackup } from "../server/restore.ts"
import { releaseBooked } from "../server/store/worker.ts"
import * as accounts from "../server/store/accounts.ts"
import { doorPort, setStoreDomain } from "../server/store/door.ts"
import { forgetOld } from "../server/store/personal.ts"
import { allow, resetLimits } from "../server/store/limits.ts"
import { resetMapCount } from "../server/store/map.ts"
import { saveSettings } from "../server/settings.ts"
import { promotion } from "./crm-tools.ts"
import { everyItem as everyone } from "../src/crm/offers.ts"

type Reply = { status: number; headers: Record<string, unknown>; body: string }
/** Raw requests, so odd addresses and headers arrive as written. */
const raw = (path: string, { method = "GET", headers = {}, body }: { method?: string; headers?: Record<string, string>; body?: string } = {}) => new Promise<Reply>((done, fail) => {
  const outgoing = request({ host: "127.0.0.1", port: doorPort()!, path, method, headers: { host: "localhost:" + doorPort(), ...headers } }, async incoming => { let text = ""; for await (const chunk of incoming) text += chunk; done({ status: incoming.statusCode!, headers: incoming.headers, body: text }) })
  outgoing.once("error", fail); outgoing.end(body)
})

test("the online store's boundary", { skip: !isolated, timeout: 110_000 }, async t => {
  const s = await store({ kinds: { delivery: true, pickup: true, table: true } }), { app, boss, call, ok } = s
  t.after(s.close)
  const json = { "content-type": "application/json", origin: s.origin }

  await t.test("no route of the staff app answers there", async () => {
    const known = new Set(app.routes.filter(r => r.path.startsWith("/api/") && !r.path.includes("*") && r.method !== "ALL").map(r => r.method + " " + r.path.replace(/:\w+/g, "x")))
    assert.ok(known.size > 120)
    for (const route of known) {
      const [method, path] = route.split(" ")
      if (path.startsWith("/api/map/")) continue
      const reply = await raw(path, { method, headers: { ...json, ...boss, "content-length": method === "GET" ? "0" : "2" }, ...(method === "GET" ? {} : { body: "{}" }) })
      assert.equal(reply.status, 404, route); assert.equal(reply.body, '{"error":"Não encontrado."}', route)
    }
    for (const path of ["/./api/settings", "//api/settings", "/%61pi/settings", "/x/../api/settings", "/loja/../api/settings", "/loja/..%2f..%2fpackage.json", "/loja/%2e%2e/server/index.ts", "/loja/assets/..%5c..%5c..%5c.env", "/.env", "/loja/index.html%00.js"]) {
      const { body } = await raw(path); assert.doesNotMatch(body, /DATABASE_URL|"dependencies"|getRequestListener|GOOGLE_MAPS/, path)
    }
  })
  await t.test("other names, origins, methods and bodies are refused", async () => {
    assert.equal((await raw("/api/store/menu", { headers: { host: "exemplo.com.br" } })).status, 421)
    assert.equal((await raw("/api/store/menu", { headers: { host: "caixa.primos.test" } })).status, 421)
    for (const origin of ["https://outro.com.br", "null", ""]) assert.equal((await raw("/api/store/account/signout", { method: "POST", headers: { "content-type": "application/json", origin }, body: "{}" })).status, 404, origin)
    assert.equal((await raw("/", { method: "POST" })).status, 405)
    assert.equal((await raw("/api/store/check", { method: "POST", headers: { origin: s.origin, "content-type": "text/plain" }, body: "{}" })).status, 400)
    const big = await raw("/api/store/check", { method: "POST", headers: json, body: JSON.stringify({ x: "y".repeat(1_200_000) }) }); assert.equal(big.status, 400)
    for (const bad of [{ price: 1 }, { lines: Array.from({ length: 61 }, () => s.cart().lines[0]) }, { lines: [{ ...s.cart().lines[0], unitCents: 1 }] }, { lines: [{ ...s.cart().lines[0], quantity: -1 }] }, { lines: [{ ...s.cart().lines[0], quantity: 1.5 }] }]) assert.equal((await s.guest.send("POST", "check", { ...s.cart(), ...bad })).status, 400, JSON.stringify(bad).slice(0, 60))
    const page = await raw("/"); assert.match(String(page.headers["content-security-policy"]), /default-src 'self'.*frame-ancestors 'none'/); assert.equal(page.headers["x-frame-options"], "DENY")
    setStoreDomain("pedidos.primos.test"); assert.match(String((await raw("/", { headers: { host: "pedidos.primos.test" } })).headers["strict-transport-security"]), /max-age/); setStoreDomain("")
  })
  await t.test("visitors have limits of their own", () => {
    delete process.env.PRIMOS_STORE_UNLIMITED; resetLimits()
    try { const now = Date.now(), tries = Array.from({ length: 12 }, () => allow("a", "table", 8, now)); assert.equal(tries.filter(Boolean).length, 8); assert.ok(allow("b", "table", 8, now)); assert.ok(allow("a", "table", 8, now + 10_000))
      for (let i = 0; i < 9_000; i++) allow("noisy", "all", 240, now); assert.ok(allow("quiet", "all", 240, now), "one visitor never spends what is everyone's") } finally { process.env.PRIMOS_STORE_UNLIMITED = "1"; resetLimits() }
  })
  await t.test("Google's map stays in its frame, with its own key and a limit", async () => {
    const on = async () => (await s.guest.send<{ google: boolean }>("GET", "map")).data.google, own = "chave-do-mapa-ficticia-1", hidden = "chave-da-busca-ficticia-1", frame = () => raw("/api/store/map/google")
    await saveSettings({ GOOGLE_MAPS_API_KEY: hidden }, audit); resetMapCount()
    assert.equal(await on(), false, "the address search's key never turns it on"); assert.doesNotMatch((await frame()).body, /googleapis|ficticia/)
    await saveSettings({ STORE_MAPS_KEY: own, STORE_MAPS_DAILY_LIMIT: "2" }, audit); assert.equal(await on(), true)
    const { body, headers } = await frame(), rules = String(headers["content-security-policy"]), nonce = /'nonce-([^']+)'/.exec(rules)![1]
    assert.ok(body.includes(own) && !body.includes(hidden)); assert.deepEqual(body.match(/<script[^>]*>/g), [`<script data-cfasync="false" nonce="${nonce}" src="/api/store/map/google.js">`], "the form Rocket Loader leaves alone");
    const script = await raw("/api/store/map/google.js"); assert.match(String(script.headers["content-type"]), /^text\/javascript/); assert.doesNotMatch(script.body, /ficticia/)
    assert.match(rules, /default-src 'none'.*frame-ancestors 'self'/); assert.doesNotMatch(rules, /unsafe-inline/)
    assert.equal(headers["referrer-policy"], "strict-origin"); assert.equal(headers["x-frame-options"], "SAMEORIGIN"); assert.equal(headers["cache-control"], "no-store")
    assert.ok(!(await frame()).body.includes(nonce), "a nonce serves once"); assert.equal(await on(), false, "the day's limit"); assert.ok(!(await frame()).body.includes(own))
    // The rest of the store keeps its policy: nothing from Google, no generated code.
    assert.doesNotMatch(String((await raw("/finalizar")).headers["content-security-policy"]), /google|unsafe-eval/)
    await saveSettings({ STORE_MAPS_KEY: null, STORE_MAPS_DAILY_LIMIT: null, GOOGLE_MAPS_API_KEY: null }, audit); resetMapCount()
  })
  await t.test("an order opens only with its own secret", async () => {
    const a = await s.sent({ name: "Ana Secreta", phone: "21911112222" }), row = await db.onlineOrder.findUniqueOrThrow({ where: { id: a.input.id } })
    assert.notEqual(row.tokenHash, a.input.token)
    for (const token of [a.input.id, row.code, row.tokenHash, "x".repeat(43), ""]) assert.ok([400, 409].includes((await s.guest.send("GET", "track", undefined, { "x-order-token": token })).status), token)
    const seen = JSON.stringify(await s.track(a.input.token)); assert.doesNotMatch(seen, /Ana Secreta|21911112222|customerId|orderId|station/); assert.ok(!seen.includes(a.input.id))
  })
  const session = async (name: string) => { const { id } = await db.storeAccount.create({ data: { name } }), who = s.browser(); who.cookie = "primos_loja=" + await accounts.openSession(id, "Mozilla Android Chrome/1"); return { id, who } }
  const customerId = await s.person("Carla Cadastrada", { phone: "21922223333", addresses: [{ label: "Casa", address: "Rua Reservada, 9", reference: "" }] })
  await t.test("a matching phone reveals nothing", async () => {
    const typed = await s.sent({ phone: "21922223333", name: "Outra Pessoa" }), other = await s.sent({ phone: "21922224444", name: "Outra Pessoa" })
    assert.deepEqual(Object.keys(typed.track).sort(), Object.keys(other.track).sort()); assert.doesNotMatch(JSON.stringify(typed.track), /Carla|Reservada/)
    // Staff see the coincidence; the order is not tied to the profile.
    assert.equal((await s.inbox()).rows.find(r => r.id === typed.input.id)!.known?.name, "Carla Cadastrada")
    const { data } = await s.accept(typed.input.id); assert.equal((await db.order.findUniqueOrThrow({ where: { id: data.orderId } })).customerId, null)
  })
  await t.test("accounts see only themselves, and a profile only after the counter", async () => {
    const a = await session("Ana"), b = await session("Beto")
    const { input } = await s.sent({ phone: "21933330000" }, a.who)
    assert.equal((await a.who.send<unknown[]>("GET", "account/orders")).data.length, 1); assert.equal((await b.who.send<unknown[]>("GET", "account/orders")).data.length, 0)
    assert.equal((await b.who.send("GET", "account/orders/" + input.id)).status, 404); assert.equal((await a.who.send("GET", "account/orders/" + input.id)).status, 200); assert.equal((await s.guest.send("GET", "account/orders")).status, 409)
    assert.equal((await a.who.send("POST", "account/marketing", { granted: true })).status, 409, "no profile, no permission to record")
    await s.offer("promotion", "Pessoal", promotion({ kind: "percent", percent: 5_000, of: everyone }, { trigger: "code" })).catch(() => 0)
    const code = (await ok<{ code: string }>("POST", "online/customers/code", { customerId })).code
    assert.doesNotMatch(JSON.stringify(await db.storeLinkCode.findMany()), new RegExp(code.replace("-", "")))
    assert.equal((await a.who.send("POST", "account/link", { code })).status, 200); assert.equal((await b.who.send("POST", "account/link", { code })).status, 409, "used once")
    assert.equal((await a.who.send<{ linked: boolean }>("GET", "account")).data.linked, true)
    // Lost phone: another account takes the profile over with a new code, and the old sessions end.
    const again = (await ok<{ code: string }>("POST", "online/customers/code", { customerId })).code; assert.equal((await b.who.send("POST", "account/link", { code: again })).status, 200)
    assert.equal((await a.who.send("GET", "account")).data, null)
    const owned = await s.sent({ phone: "21944440000" }, b.who), reply = await s.accept(owned.input.id); assert.equal(reply.status, 200, reply.error)
    assert.equal((await db.order.findUniqueOrThrow({ where: { id: reply.data.orderId } })).customerId, customerId)
    await db.storeSession.updateMany({ data: { expiresAt: new Date(Date.now() - 1) } }); assert.equal((await b.who.send("GET", "account")).data, null)
    // A staff credential is no customer, and a customer's is no staff.
    assert.equal((await s.guest.send("GET", "account", undefined, boss)).data, null); assert.equal((await call("GET", "online", { cookie: b.who.cookie })).status, 401)
  })
  await t.test("joined and removed customers take their online side along", async () => {
    const a = await s.person("Fábio Antigo", { phone: "21977001122" }), b = await s.person("Fábio Novo", { phone: "21977003344" }), one = await session("Fábio")
    await db.storeAccount.update({ where: { id: one.id }, data: { customerId: a, phone: "21977001122", addresses: [{ label: "Casa", street: "Rua Oculta" }] } }); await db.customer.update({ where: { id: a }, data: { mergedIntoId: b, shared: true } })
    const { input } = await s.sent({ phone: "21977001122", name: "Fábio Antigo" }, one.who), reply = await s.accept(input.id); assert.equal(reply.status, 200, reply.error)
    assert.equal((await db.order.findUniqueOrThrow({ where: { id: reply.data.orderId } })).customerId, b)
    assert.equal((await s.correct(reply.data.orderId, { action: "cancel" })).status, 200)
    await s.run("anonymize", { customerId: b, version: (await db.customer.findUniqueOrThrow({ where: { id: b } })).version, reason: "Pedido do titular" })
    assert.equal(await db.storeAccount.count({ where: { id: one.id } }), 0); assert.doesNotMatch(JSON.stringify(await db.onlineOrder.findUniqueOrThrow({ where: { id: input.id } })), /Fábio|21977001122|Oculta/)
    const cut = await session("Gabi"), c = await s.person("Gabi"); await db.storeAccount.update({ where: { id: cut.id }, data: { customerId: c } }); await ok("POST", "online/customers/unlink", { customerId: c }); assert.equal((await cut.who.send("GET", "account")).data, null)
  })
  await t.test("names leave finished requests after the days set", async () => {
    const { input } = await s.sent({ name: "Helena Passageira", phone: "21966554433" }); await ok("POST", "online/reject", { id: input.id, reason: "other", message: "", note: "Nota sobre Helena" })
    await forgetOld(30); assert.match(JSON.stringify(await db.onlineOrder.findUniqueOrThrow({ where: { id: input.id } })), /Helena/)
    await forgetOld(30, new Date(Date.now() + 31 * 86_400_000)); const row = await db.onlineOrder.findUniqueOrThrow({ where: { id: input.id } }); assert.doesNotMatch(JSON.stringify(row), /Helena|21966554433/); assert.equal(row.totalCents, input.expectedCents); assert.equal((await s.track(input.token)).state, "rejected")
  })
  await t.test("one coupon pays for one order", async () => {
    const id = await s.offer("promotion", "Uma vez", promotion({ kind: "percent", percent: 1_000, of: everyone }, { trigger: "code" }))
    await s.run("createCoupons", { offerId: id, code: "UMAVEZ", count: 1, prefix: "", batch: "", maxUses: 1 })
    const one = await s.sent({ codes: ["UMAVEZ"] }), two = await s.sent({ codes: ["UMAVEZ"] }), replies = await Promise.all([s.accept(one.input.id), s.accept(two.input.id)])
    assert.deepEqual(replies.map(r => r.status).sort(), [200, 409]); assert.equal(await db.benefitUse.count({ where: { name: "Uma vez", state: { not: "released" } } }), 1)
  })
  await t.test("each staff action needs its own permission", async () => {
    const none = await s.employee("semloja", ["orders.view", "orders.create", "menu.edit"]), { input } = await s.sent(), id = input.id
    const guarded: [string, string, object?][] = [["GET", "online"], ["POST", "online/accept", { id }], ["POST", "online/reject", { id, reason: "other", message: "", note: "" }], ["POST", "online/charge-later", { orderId: id, revision: 0 }], ["POST", "online/pix-return", { kind: "refund", id: "1", send: true }], ["POST", "online/issue", { id, issue: "x" }], ["POST", "online/extend", { id, minutes: 5 }], ["POST", "online/pause", { pause: "all", until: null }], ["POST", "online/today", { action: "close", kinds: ["pickup"], to: null }], ["POST", "online/extra", { prep: 10, travel: 0 }], ["POST", "online/manual", { until: null }], ["GET", "online/tables"], ["POST", "online/tables", { action: "open", id: 1 }], ["GET", "online/store"], ["GET", "online/preview"],
      ["POST", "online/store/draft", { section: "sales", values: {}, draftVersion: 0 }], ["POST", "online/store/publish", { draftVersion: 0, note: "" }], ["POST", "online/store/schedule", { draftVersion: 0, note: "", at: "2027-01-01T12:00:00.000Z" }], ["POST", "online/store/unschedule", {}], ["POST", "online/store/rollback", { version: 1, draftVersion: 0 }], ["POST", "online/store/discard", { draftVersion: 0 }], ["POST", "online/store/open", { accepting: false }], ["GET", "online/images"], ["GET", "online/images/" + randomUUID()], ["POST", "online/images/archive", { id, archived: true }], ["POST", "online/images/delete", { id }], ["GET", "online/links"], ["POST", "online/links", { action: "archive", code: "x", archived: true }], ["GET", "online/indicators?from=2026-12-01&to=2026-12-02"], ["GET", "online/feedback?from=2026-12-01&to=2026-12-02"], ["POST", "online/feedback", { id }], ["POST", "online/customers/code", { customerId }], ["POST", "online/customers/unlink", { customerId }]]
    for (const [method, path, body] of guarded) assert.equal((await call(method, path, none, body)).status, 403, method + " " + path)
    assert.ok(app.routes.filter(r => r.path.startsWith("/api/online") && r.method !== "ALL").every(r => guarded.some(([m, p]) => m === r.method && "/api/" + p.split("?")[0].replace(/[\da-f-]{36}$/, ":id") === r.path) || r.path === "/api/online/images"), "every route is in this list")
    const half = await s.employee("sovendas", ["orders.view", "online.view", "online.accept", "store.content"])
    assert.equal((await call("POST", "online/reject", half, { id, reason: "other", message: "", note: "" })).status, 403); assert.equal((await call("POST", "online/accept", half, { id, delay: 10 })).status, 403); assert.equal((await call("POST", "online/store/draft", half, { section: "sales", values: { acceptance: { automatic: true, minutes: 5 } }, draftVersion: (await s.admin()).draftVersion })).status, 403)
    for (const values of [{ color: "red;background:url(x)" }, { logo: { id: "../../x", alt: "", x: 0, y: 0 } }, { name: "x", payments: {} }, { instagram: "javascript:alert(1)" }]) assert.equal((await call("POST", "online/store/draft", boss, { section: "identity", values, draftVersion: (await s.admin()).draftVersion })).status, 400)
    const cook = await s.signIn("gerente", s.secret, { station: "Grill" }).catch(() => null); void cook
  })
  await t.test("only real photos are kept, without what they carried", async () => {
    const pack = (...files: Buffer[]) => Buffer.concat(files.flatMap(f => { const head = Buffer.alloc(4); head.writeUInt32BE(f.length); return [head, f] })), send = (data: Buffer) => app.request("/api/online/images?name=foto", { method: "POST", headers: boss, body: new Uint8Array(data) })
    const segment = (marker: number, body: Buffer) => { const head = Buffer.from([0xff, marker, 0, 0]); head.writeUInt16BE(body.length + 2, 2); return Buffer.concat([head, body]) }
    const photo = (width: number, height: number) => { const frame = Buffer.from([8, 0, 0, 0, 0, 1, 1, 0x11, 0]); frame.writeUInt16BE(height, 1); frame.writeUInt16BE(width, 3); return Buffer.concat([Buffer.from([0xff, 0xd8]), segment(0xe1, Buffer.from("Exif\0\0GPS -22.81 -43.32")), segment(0xfe, Buffer.from("segredo")), segment(0xc0, frame), segment(0xda, Buffer.from([1, 1, 0, 0, 63, 0])), Buffer.from([1, 2, 3, 0xff, 0xd9])]) }
    const good = await send(pack(photo(320, 240), photo(640, 480))); assert.equal(good.status, 201, await good.clone().text())
    const { id } = await good.json() as { id: string }, saved = await db.storeImageFile.findMany({ where: { imageId: id } }); assert.equal(saved.length, 2)
    for (const file of saved) assert.doesNotMatch(Buffer.from(file.data).toString("latin1"), /Exif|GPS|segredo/)
    for (const bad of [Buffer.from("<svg onload=alert(1)>"), Buffer.from("MZ".padEnd(400, "x")), photo(5000, 5000), photo(320, 9000), Buffer.concat([photo(320, 240), Buffer.from("PK")]) ]) assert.equal((await send(pack(bad))).status, 409)
    assert.equal((await send(Buffer.from([0, 0, 1, 0]))).status, 400)
    assert.equal((await raw("/api/store/images/" + id)).status, 404, "not published"); assert.equal((await call("POST", "online/images/delete", boss, { id })).status, 409, "archive first")
  })
  await t.test("tables close, and guesses run out", async () => {
    const [{ id, code }] = await ok<{ id: number; code: string }[]>("POST", "online/tables", { action: "save", id: null, name: "7" }); await ok("POST", "online/tables", { action: "open", id })
    const pin = (await db.tableVisit.findFirstOrThrow({ where: { tableId: id } })).pin, wrong = pin === "1111" ? "2222" : "1111"
    const entered = await s.guest.send<{ visit: string }>("POST", "table", { code, pin }); assert.equal(entered.status, 200)
    const { input } = await s.sent({ kind: "table", method: null, visit: entered.data.visit, phone: "" }); const reply = await s.accept(input.id); assert.equal(reply.status, 200, reply.error)
    const order = await db.order.findUniqueOrThrow({ where: { id: reply.data.orderId } }); assert.equal(order.orderType, "Dine in"); assert.match(order.notes!, /Mesa 7/)
    const tries = await Promise.all(Array.from({ length: 14 }, () => s.guest.send("POST", "table", { code, pin: wrong }))); assert.ok(tries.every(r => r.status === 409)); assert.equal((await s.guest.send("POST", "table", { code, pin })).status, 409, "blocked until staff open it again")
    await ok("POST", "online/tables", { action: "close", id }); assert.equal((await s.check({ kind: "table", visit: entered.data.visit, method: null })).problems[0].code, "store")
  })
  await t.test("counters keep no person", async () => {
    await s.guest.send("POST", "count", { kind: "search", key: "21999998888" }); await s.guest.send("POST", "count", { kind: "nothing", key: "ana@exemplo.com" }); await s.guest.send("POST", "count", { kind: "search", key: "Pizza " })
    const keys = (await db.storeCount.findMany()).map(c => c.key); assert.ok(keys.includes("pizza")); assert.doesNotMatch(keys.join(), /9999|@/)
    assert.equal((await s.guest.send("POST", "count", { kind: "visit", key: "x", visitor: "1" })).status, 400)
  })
  await t.test("a restore closes the store and repeats nothing", async () => {
    const waiting = await s.sent(), done = await s.accepted({ phone: "21955557777" }), who = await session("Dora"), lost = await session("Conta Encerrada"), key = async (id: string, accountId: number) => db.storePasskey.create({ data: { id, accountId, publicKey: new Uint8Array(4), counter: 0, transports: [] } }), code = await ok<{ code: string }>("POST", "online/customers/code", { customerId }), booked = await s.accepted({ phone: "21955558888" }), copy = await (async () => { await key("perdida", who.id); await key("atual", who.id); await db.order.update({ where: { id: booked.orderId }, data: { heldUntil: new Date(Date.now() - 3_600_000) } }); return createBackup("loja") })()
    const before = { orders: await db.order.count(), tickets: await db.stationTask.count(), payments: await db.payment.count(), versions: await db.storeVersion.count(), images: await db.storeImageFile.count() }
    await db.storeAccount.update({ where: { id: who.id }, data: { name: "Mudou" } }); await db.storePasskey.delete({ where: { id: "perdida" } }); await accounts.closeAccount(lost.id)
    await restoreBackup(copy.name, audit, true, { start() {}, stop() {} })
    assert.deepEqual({ orders: await db.order.count(), tickets: await db.stationTask.count(), payments: await db.payment.count(), versions: await db.storeVersion.count(), images: await db.storeImageFile.count() }, before)
    assert.deepEqual((await db.storePasskey.findMany({ where: { accountId: who.id } })).map(k => k.id), ["atual"], "a removed key stays removed"); assert.equal(await db.storeAccount.count({ where: { id: lost.id } }), 0, "an erased account stays erased"); assert.equal(await releaseBooked(), false, "nothing past is sent to the kitchen")
    assert.equal(await db.storeSession.count(), 0); assert.equal(await db.storeLinkCode.count(), 0); assert.equal(await db.tableVisit.count({ where: { closedAt: null } }), 0); assert.equal(await db.printJob.count({ where: { status: { in: ["pending", "retry", "sending"] } } }), 0)
    const state = await db.storeState.findUniqueOrThrow({ where: { id: 1 } }); assert.equal(state.accepting, false); assert.ok(state.published)
    assert.equal((await db.onlineOrder.findUniqueOrThrow({ where: { id: waiting.input.id } })).state, "expired"); assert.equal((await db.onlineOrder.findUniqueOrThrow({ where: { id: done.input.id } })).orderId, done.orderId)
    assert.equal((await who.who.send("GET", "account")).data, null); void code
    // The customer's page tries once more after the restore: the store is closed, and the accepted one is still the same.
    assert.equal((await s.post(done.input)).data.state, "accepted"); assert.equal(await db.order.count(), before.orders)
  })
})
