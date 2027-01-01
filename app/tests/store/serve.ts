// Web server for playwright.store.config.ts: a fresh verify_* database with a fictional, open store, then the real server
// with its two listeners. It serves the builds in dist and dist-store, so run npm run build first.
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { createServer } from "node:http"
import { mkdirSync, writeFileSync } from "node:fs"
import { store } from "../store-tools.ts"
import { folder, ports, sessionFile } from "./ports.ts"
import { audit, enroll, plain } from "../operations.ts"
import { fakeMercadoPago } from "../fake-mercado-pago.ts"
import { currentMenu, publish } from "../../server/menu.ts"
import { saveSettings } from "../../server/settings.ts"
import { Prisma } from "../../generated/prisma/client.ts"
import { db } from "../../server/db.ts"
import { goOn } from "../../server/messaging/live/agent.ts"
import { tellOrders } from "../../server/messaging/live/orderNotices.ts"
import { sendDue } from "../../server/messaging/live/send.ts"
import { world } from "../whatsapp-live-tools.ts"

const s = await store({ kinds: { delivery: true, pickup: true, table: true }, acceptance: { automatic: false, fromWhatsApp: false, minutes: 10 },
  texts: { about: "Lanches e pizzas desde sempre, em um restaurante de teste.", pickup: "Entre pela porta lateral.", delivery: "", payment: "", cancellation: "Antes do preparo, cancele pelo acompanhamento do pedido.", privacy: "Texto fictício para teste.", terms: "" }, faq: [{ question: "Tem estacionamento?", answer: "Sim, na rua ao lado." }] })
{ const { version, items } = await currentMenu(), sandwich = items.find(i => i.removable.length > 1 && plain(i) && i.availability === "active")!, side = items.find(i => /batata/i.test(i.name) && plain(i))!, pizza = items.find(i => i.groups.some(g => g.halves))!
  const base = { station: "Packing", availability: "active", minutes: null, prices: {}, parts: [], category: "Combos" }
  await publish({ version, product: { ...base, name: "Combo da casa", base: 27, components: [{ productId: sandwich.id, quantity: 1 }, { productId: side.id, quantity: 1 }] } }, "test")
  await publish({ version: version + 1, product: { ...base, name: "Combo pizza", base: 80, components: [{ productId: pizza.id, quantity: 1 }, { productId: side.id, quantity: 1 }] } }, "test")
  // Its name says a portion and a drink, but it is drawn with everything it takes.
  const can = items.find(i => i.name === "Lata")!
  await publish({ version: version + 2, product: { ...base, name: "2 lanches + batata + lata", base: 55, components: [{ productId: sandwich.id, quantity: 2 }, { productId: side.id, quantity: 1 }, { productId: can.id, quantity: 1 }] } }, "test")
  await publish({ version: version + 3, product: { ...base, name: "Pizza + lata", base: 75, components: [{ productId: pizza.id, quantity: 1 }, { productId: can.id, quantity: 1 }] } }, "test")
  // An option sold by quantity, as the meats of a real menu.
  const { id: _, extrasLinkId: _link, ...like } = items.find(i => i.extras.length > 1 && i.limit > 2 && plain(i) && i.availability === "active")!, option = (label: string, price: number) => ({ label, price, parts: [] })
  await publish({ version: version + 4, product: { ...like, name: "X-carnes", extras: like.extras.map(({ id: _own, ...e }) => e), groups: [{ label: "Carne", min: 1, max: 3, extraPrice: 6, defaultLabel: "Hambúrguer", options: [option("Hambúrguer", 0), option("Hambúrguer de picanha", 5)] }] } }, "test") }
const { items } = await s.menu(), named = (test: (i: typeof items[number]) => boolean) => items.find(i => !i.inside && test(i))!
const burger = named(i => i.removable.length > 1 && plain(i)), pizza = named(i => i.groups.some(g => g.halves)), meats = named(i => i.name === "X-carnes"), combo = named(i => i.name === "Combo da casa"), drink = named(i => /refrigerante|coca|suco|água/i.test(i.name + i.category))
await s.set({ products: { [burger.id]: { featured: true, description: "Pão, carne e o molho da casa.", aliases: "xburger sanduba", suggest: drink ? [drink.id] : [] }, ...(pizza ? { [pizza.id]: { description: "Um sabor ou meio a meio." } } : {}) } })
await s.ok("POST", "online/tables", { action: "save", id: null, name: "4" })
const [table] = await s.ok<{ id: number; code: string }[]>("GET", "online/tables")
await s.ok("POST", "online/tables", { action: "open", id: table.id })
const [{ visit }] = await s.ok<{ visit: { pin: string } }[]>("GET", "online/tables")
const customerId = await s.person("Cliente Vinculado"), offer = await s.offer("promotion", "Dez por cento", { text: "10% com cupom", internal: "", trigger: "code", priority: 0, combine: "together", group: "", rules: { all: true, groups: [] }, limits: {}, benefits: [{ kind: "percent", percent: 1_000, of: { products: [], categories: [], options: [], notProducts: [], notCategories: [] } }] } as never)
await s.run("createCoupons", { offerId: offer, code: "TESTE10", count: 1, prefix: "", batch: "", customerId: null, segmentId: null, startsOn: null, endsOn: null, maxUses: null, perCustomer: null, perDay: null, minCents: null, maxDiscountCents: null })
await s.offer("promotion", "Entrega grátis", { text: "Entrega grátis", internal: "", trigger: "auto", priority: 0, combine: "together", group: "", rules: { all: true, groups: [{ all: true, items: [{ kind: "subtotal", min: Math.round(burger.base * 100) * 2 }] }] }, limits: {}, benefits: [{ kind: "delivery", mode: "free", value: 0 }] })
await saveSettings({ STORE_LISTENER: "on", RESEND_API_KEY: "re_ficticia_123456789", STORE_EMAIL_FROM: "loja@exemplo.test" }, audit)
mkdirSync(folder, { recursive: true })
// Credentials of this disposable database only; the folder is ignored by Git.
writeFileSync(sessionFile, JSON.stringify({ login: audit.actor, secret: s.secret, burger, pizza, meats, combo, drink, table: { code: table.code, pin: visit.pin }, customerId, totem: (await enroll({ terminal: "Kiosk" })).authorization.slice(7) }))
// A stand-in of WhatsApp and its agent, in this process and over the same database. The server below is a demonstration, which
// never starts the real one, so nothing here can reach a provider.
const { origin } = await db.serviceState.findUniqueOrThrow({ where: { id: 1 } })
const w = await world({ WA_LIVE_STORE: "on", WA_LIVE_NUMBER: "+55 11 90000-0100 · Primos Teste" }, undefined, s.secret), site = "http://localhost:" + ports.store
assert.notEqual(origin, "local"); await db.serviceState.update({ where: { id: 1 }, data: { origin } })
await saveSettings(w.values, audit); w.state.store = w.state.build = site
await s.close()
let stepping = false
setInterval(async () => { if (stepping) return; stepping = true; try { await w.step(); await goOn(w.deps); await tellOrders(w.deps); await sendDue(w.deps) } catch (error) { console.error("Chat of the tests:", error) } finally { stepping = false } }, 250)
/** GET: what a phone received, and how many messages it sent. POST { from, body }: it writes. POST { clock }: time passes for the agent. */
createServer(async (request, response) => {
  let text = ""; for await (const chunk of request) text += chunk
  const phone = "+" + new URL(request.url!, "http://x").searchParams.get("phone")
  if (request.method === "GET") return void response.end(JSON.stringify({ received: w.state.phone.filter(p => p.to === phone).map(p => p.body), wrote: await db.waMessage.count({ where: { chat: { phone } } }) }))
  const { from, body, clock, forget } = JSON.parse(text)
  // Whatever an earlier test left under way in this chat ends.
  if (forget) { await db.order.updateMany({ where: { source: { in: ["WhatsApp", "Online"] }, status: { not: "completed" } }, data: { status: "completed" } }); await db.onlineOrder.updateMany({ data: { createdAt: new Date(Date.now() - 3_600_000) } }); await db.waChat.updateMany({ where: { phone: forget }, data: { state: "agent", assignee: null, reason: "", cart: Prisma.DbNull, waitingSince: null } }) }
  else if (clock !== undefined) w.state.clock = clock; else await w.webhook(w.wrapped(body, from))
  response.end("{}")
}).listen(ports.chat, "127.0.0.1")
await fakeMercadoPago(ports.bank)
// Stands in for the e-mail provider. The tests read the last message for an address with GET /?to=
const mails: { to: string[]; text: string }[] = []
createServer(async (request, response) => {
  if (request.method === "GET") return void response.end(mails.findLast(m => m.to[0] === new URL(request.url!, "http://x").searchParams.get("to"))?.text ?? "")
  let text = ""; for await (const chunk of request) text += chunk
  const mail = JSON.parse(text), refused = mail.to[0].startsWith("recusado")
  if (!refused) mails.push(mail)
  if (process.env.PRIMOS_STORE_DEMO === "1") console.log(refused ? "\nRecusado de propósito" : `\nPara ${mail.to[0]} · código ${/\b\d{6}\b/.exec(mail.text)?.[0]}`)
  response.writeHead(refused ? 422 : 200, { "content-type": "application/json" }).end(JSON.stringify(refused ? { name: "invalid_parameter" } : { id: "x" }))
}).listen(ports.mail, "127.0.0.1")
const api = spawn(process.execPath, ["server/index.ts"], { windowsHide: true, stdio: "inherit", env: { ...process.env, API_PORT: String(ports.api), API_HOST: "127.0.0.1", PRIMOS_STORE_PORT: String(ports.store), PRIMOS_MERCADO_PAGO_URL: `http://127.0.0.1:${ports.bank}`, PRIMOS_RESEND_URL: `http://127.0.0.1:${ports.mail}/emails` } })
if (process.env.PRIMOS_STORE_DEMO === "1") console.log(`\nLoja de teste: http://localhost:${ports.store}/conta\nPeça um código com qualquer e-mail inventado. Ele aparece aqui. Ctrl+C encerra e apaga tudo.\n`)
const stop = () => { api.kill(); process.exit() }
process.once("SIGINT", stop); process.once("SIGTERM", stop)
