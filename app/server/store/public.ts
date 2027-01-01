import { createHash } from "node:crypto"
import { promisify } from "node:util"
import { gzip as gzipBuffer } from "node:zlib"
import { Hono, type Context } from "hono"
import { getCookie, setCookie } from "hono/cookie"
import type { HttpBindings } from "@hono/node-server"
import { RESPONSE_ALREADY_SENT } from "@hono/node-server/utils/response"
import { z } from "zod"
import { fold } from "../../src/store/fold.ts"
import type { StoreView } from "../../src/store/model.ts"
import type { AddressMatch } from "../../src/addresses.ts"
import { cepPattern } from "../../src/addresses.ts"
import { orderKinds } from "../../src/store/config.ts"
import { events, type EventKind } from "../../src/store/model.ts"
import { CrmError } from "../crm/common.ts"
import { DeliveryError } from "../delivery.ts"
import { key, method, point } from "../http/common.ts"
import { InputError, parse, readJson, type Api, type RequestContext } from "../http/context.ts"
import { registerBaseMap } from "../http/maps.ts"
import { ordersChanged } from "../live.ts"
import { lookup } from "../maps.ts"
import { MenuInvalid } from "../menu.ts"
import { deliveryPlan } from "../areas.ts"
import { pauseWhileRestoring } from "../restore.ts"
import * as accounts from "./accounts.ts"
import { storeView } from "./catalog.ts"
import { askCode, removeEmail, confirmCode } from "./emailCodes.ts"
import { follow } from "./follow.ts"
import { imageFile, picturesOf } from "./images.ts"
import { allow, visitorOf } from "./limits.ts"
import { acceptAutomatically, areaAt, cancelByCustomer, checkCart, stranger, submit, type Submitted, type Visitor } from "./orders.ts"
import { cameBack, noticed, pixSoon, pixStep, tryAgain } from "./charges.ts"
import { forgetPush, keepPush } from "./notices.ts"
import { pushKeys } from "./push.ts"
import { count, rate } from "./reports.ts"
import { googleMapOn, googleMapPage, googleMapScript } from "./map.ts"
import { liveConfig, StoreError } from "./state.ts"
import { browserSecret } from "../messaging/live/storeSession.ts"
import { agentNumber, checkInvite, claimInvite, openInvite, returnItems, submitInvite } from "./whatsapp.ts"
import { callStaff, enterTable, visitState } from "./tables.ts"
import { saidPaid } from "./pix.ts"
import { byToken, pastOrder, pastOrders, project } from "./track.ts"

/*
 * Everything the internet can ask of the restaurant. This is a separate Hono app: the staff routes are not registered in it,
 * so no path, header or mistake in a list can reach them. Each route validates its body, has a limit and answers only
 * shapes from src/store/model.ts.
 */
export type Site = { origin: string; host: string; secure: boolean }
type Env = { Bindings: HttpBindings & { site: Site }; Variables: { session: accounts.Session | null } }
type C = Context<Env>
const cookie = "primos_loja", linkedCookie = "primos_montar", linkedPath = "/api/store/whatsapp", notices = "/api/store/notices/mercado-pago"

const text = (max: number) => z.string().max(max).regex(/^[^\p{Cc}]*$/u), long = (max: number) => z.string().max(max), id = z.string().regex(/^[\w-]{1,64}$/), secret = z.string().regex(/^[\w-]{43}$/), cents = z.int().min(0).max(10_000_000)
const changes = z.record(z.string().max(160), z.string().max(80)).refine(c => Object.keys(c).length <= 80)
const line = z.strictObject({ id: z.uuid(), productId: id, quantity: z.int().min(1).max(99), changes, notes: text(140) })
const cart = { kind: z.enum(orderKinds), lines: z.array(line).max(60), codes: z.array(text(32).min(1)).max(4), rewards: z.array(z.strictObject({ offerId: key, grantId: key.optional() })).max(5), cashback: cents, point: point.nullable(), method: method.nullable(), prepay: z.boolean().optional(), slot: z.iso.datetime().nullable(), visit: z.uuid().optional() }
const place = z.strictObject({ street: text(120), number: text(12), district: text(80), city: text(80), complement: text(60), cep: z.union([z.literal(""), z.string().regex(cepPattern)]), reference: text(80), instructions: text(80), point: point.nullable() })
const checkInput = z.strictObject(cart)
const submitInput = z.strictObject({ ...cart, lines: cart.lines.min(1), id: z.uuid(), token: secret, name: text(60), phone: text(24), place: place.nullable(), notes: text(140), tenderedCents: cents.nullable(), expectedCents: cents, menuVersion: key, link: z.string().max(16), again: z.boolean().optional() })
// Nothing here says whose phone it is or where the order came from: the server knows, and refuses to be told.
const linkedKind = z.enum(["delivery", "pickup"])
const linkedCheck = z.strictObject({ kind: linkedKind, lines: cart.lines, codes: cart.codes, point: cart.point, method: cart.method, prepay: cart.prepay, slot: cart.slot })
const linkedSubmit = z.strictObject({ ...linkedCheck.shape, lines: cart.lines.min(1), session: z.uuid(), id: z.uuid(), token: secret, name: text(60), place: place.nullable(), notes: text(140), tenderedCents: cents.nullable(), expectedCents: cents, menuVersion: key, again: z.boolean().optional(), anyway: z.boolean().optional() })
const linkedReturn = z.strictObject({ id: z.uuid(), key: z.uuid(), lines: cart.lines.min(1), keep: z.strictObject({ choice: z.enum(["store", "chat"]), revision: z.string().regex(/^[\da-f]{64}$/) }).optional() })
const stars = z.int().min(1).max(5), rating = z.strictObject({ overall: stars, food: stars.nullable(), delivery: stars.nullable(), packaging: stars.nullable(), service: stars.nullable(), comment: long(500) })
const browserPush = z.strictObject({ endpoint: z.url().max(1_000), p256dh: z.string().regex(/^[\w-]{87}$/), auth: z.string().regex(/^[\w-]{22}$/) })
const street = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("search"), query: z.string().trim().min(3).max(120), number: text(12).optional() }),
  z.strictObject({ action: z.literal("number"), street: text(120), district: text(80), city: text(80), number: text(12) }),
  z.strictObject({ action: z.literal("point"), point }),
])
const favorite = z.strictObject({ id: z.uuid(), productId: id, name: text(60), changes, notes: text(140) })
const profile = z.strictObject({ name: text(60).min(2).optional(), phone: text(24).optional(), addresses: z.array(place.extend({ label: text(30) })).max(12).optional(), favorites: z.array(favorite).max(60).optional() })
/** Lower case, so one mailbox is one address however it is typed. */
const email = z.string().trim().toLowerCase().max(254).pipe(z.email())
const emailCode = z.strictObject({ attempt: z.string().regex(/^[\w-]{32}$/), code: z.string().regex(/^\d{6}$/), name: text(60).default(""), phone: text(24).default("") })
const attempt = { attempt: z.string().regex(/^[\w-]{32}$/), response: z.looseObject({}) }

const read = async <T>(c: C, schema: z.ZodType<T>, message?: string) => {
  if (!c.req.header("content-type")?.startsWith("application/json")) throw new InputError()
  return parse(schema, await readJson(c as unknown as RequestContext), message)
}
/** A position from public map data. Whatever the restaurant learned from earlier deliveries stays inside. */
const publicMatch = ({ street, district, city, number, point, source }: AddressMatch) => ({ street, district, city, number, point, exact: !!number && source !== "estimate" && source !== "ambiguous" })

const gzip = promisify<string, Buffer>(gzipBuffer)
let packed: { tag: string; body: Promise<Buffer> } | undefined
/** The menu as it is sent. Written once for each view, which is itself kept a few seconds, and not once for each visitor. */
const texts = new WeakMap<StoreView, { tag: string; text: string }>()
function written(view: StoreView) {
  let known = texts.get(view)
  if (!known) {
    // The clock is not part of the content, so an unchanged menu costs a few bytes.
    const folded = fold(view), { at: _at, ...content } = folded
    texts.set(view, known = { tag: `"${createHash("sha256").update(JSON.stringify(content)).digest("base64url").slice(0, 24)}"`, text: JSON.stringify(folded) })
  }
  return known
}
export function createStore() {
  const app = new Hono<Env>()
  app.notFound(c => c.json({ error: "Não encontrado." }, 404))
  app.onError((error, c) => {
    if (error instanceof InputError) return c.json({ error: error.message, code: "input" }, error.status)
    if (error instanceof StoreError) return c.json({ error: error.message, code: error.code }, 409)
    if (error instanceof CrmError || error instanceof MenuInvalid || error instanceof DeliveryError) return c.json({ error: error.message, code: "refused" }, 409)
    // The kind of failure only. A message could carry what a customer typed.
    console.error("Store:", error.name, "code" in error ? error.code : "")
    return c.json({ error: "Não foi possível falar com o restaurante. Tente de novo.", code: "unavailable" }, 503)
  })
  app.use("*", async (c, next) => {
    if (!allow(visitorOf(c.env.incoming, c.env.site), "all", 240)) return c.json({ error: "Muitas solicitações. Aguarde um minuto.", code: "slow" }, 429)
    // A page of another site cannot act with the customer's cookie.
    // The payment provider is no browser: its notice brings a signature instead, and nothing else is believed.
    if (!["GET", "HEAD"].includes(c.req.method) && c.req.path !== notices && c.req.header("origin") !== c.env.site.origin) return c.json({ error: "Não encontrado." }, 404)
    await next()
    if (c.res === RESPONSE_ALREADY_SENT) return
    if (!c.res.headers.has("cache-control")) c.res.headers.set("cache-control", "no-store")
    c.res.headers.set("x-content-type-options", "nosniff")
    c.res.headers.set("x-robots-tag", "noindex")
  })
  app.use("*", pauseWhileRestoring as never)
  const limited = (c: C, name: string, perMinute: number) => { if (!allow(visitorOf(c.env.incoming, c.env.site), name, perMinute)) throw new StoreError("Muitas tentativas. Aguarde um minuto.", "slow") }
  const keep = (c: C, token: string) => setCookie(c, cookie, token, { httpOnly: true, sameSite: "Lax", secure: c.env.site.secure, path: "/", maxAge: accounts.sessionDays * 86_400 })
  const session = async (c: C) => {
    const token = getCookie(c, cookie), found = await accounts.sessionOf(token, true)
    if (found?.renewed) keep(c, token!)
    return found
  }
  const signedIn = async (c: C) => { const s = await session(c); if (!s) throw new StoreError("Entre na sua conta de novo.", "signin"); return s }
  const visitor = async (c: C): Promise<Visitor> => { const s = await session(c); return s ? { accountId: s.accountId, customerId: s.customerId } : stranger }
  const enter = async (c: C, accountId: number) => {
    keep(c, await accounts.openSession(accountId, c.req.header("user-agent") ?? ""))
  }

  app.get("/api/store/health", c => c.json({ ok: true }))
  app.get("/api/store/menu", async c => {
    const view = await storeView()
    if (!view) return c.json({ error: "A loja ainda não foi publicada.", code: "unpublished" }, 404)
    const { tag, text } = written(view)
    c.header("etag", tag); c.header("cache-control", "no-cache"); c.header("x-store-at", view.at)
    if (c.req.header("if-none-match") === tag) return c.body(null, 304)
    c.header("vary", "accept-encoding"); c.header("content-type", "application/json; charset=utf-8")
    if (!c.req.header("accept-encoding")?.includes("gzip")) return c.body(text)
    // The same for every visitor and public, so it is compressed once. Nothing personal is ever compressed here.
    if (packed?.tag !== tag) packed = { tag, body: gzip(text) }
    c.header("content-encoding", "gzip")
    return c.body(new Uint8Array(await packed.body))
  })
  app.get("/api/store/images/:id", async c => {
    const { id: image } = parse(z.object({ id: z.uuid() }), c.req.param()), width = parse(z.coerce.number().pipe(z.int().min(1).max(2_000)).catch(640), c.req.query("w"))
    const published = await liveConfig()
    // Drafts and archived photos do not exist for visitors.
    if (!picturesOf(published?.config).includes(image)) return c.notFound()
    const file = await imageFile(image, width)
    return file ? c.body(new Uint8Array(file.data), 200, { "content-type": file.type, "cache-control": "public, max-age=31536000, immutable", "content-security-policy": "default-src 'none'" }) : c.notFound()
  })
  registerBaseMap(app as unknown as Api)
  app.get("/api/store/map", async c => c.json({ google: await googleMapOn() }))
  app.get("/api/store/map/google.js", c => c.body(googleMapScript, 200, { "content-type": "text/javascript; charset=utf-8" }))
  // The page inside the map's frame. Thirty at once for each visitor, then one every ten minutes, so nobody spends everyone's.
  app.get("/api/store/map/google", async c => {
    const { html, headers } = await googleMapPage(allow(visitorOf(c.env.incoming, c.env.site), "google", .1, Date.now(), 30))
    return c.html(html, 200, headers)
  })

  // An order started in a WhatsApp chat. Opening the page claims nothing: the browser first gets its own secret, and then
  // asks for the invitation with it. An answer lost on the way is asked for again by the same browser.
  const browserOf = (c: C) => { const token = getCookie(c, linkedCookie); return token && secret.safeParse(token).success ? token : undefined }
  app.post(linkedPath + "/start", async c => {
    limited(c, "linked", 30); await read(c, z.strictObject({}))
    setCookie(c, linkedCookie, browserOf(c) ?? browserSecret(), { httpOnly: true, sameSite: "Strict", secure: c.env.site.secure, path: linkedPath, maxAge: 86_400 })
    return c.json({ whatsapp: await agentNumber() })
  })
  app.post(linkedPath + "/claim", async c => {
    limited(c, "linked", 30)
    const { token } = await read(c, z.strictObject({ token: secret })), browser = browserOf(c)
    if (!browser) throw new StoreError("Este navegador não guardou o acesso. Ative os cookies e abra o link de novo.", "cookie")
    return c.json(await claimInvite(token, browser))
  })
  app.post(linkedPath + "/open", async c => { limited(c, "linked", 30); await read(c, z.strictObject({})); return c.json(await openInvite(browserOf(c))) })
  app.post(linkedPath + "/check", async c => {
    limited(c, "check", 90)
    const input = await read(c, linkedCheck)
    if (input.codes.length) limited(c, "coupon", 20)
    return c.json(await checkInvite(browserOf(c), { ...input, rewards: [], cashback: 0 }))
  })
  app.post(linkedPath + "/return", async c => {
    limited(c, "linked", 30)
    const result = await returnItems(browserOf(c), await read(c, linkedReturn))
    if (result.state === "returned") ordersChanged()
    return c.json(result)
  })
  app.post(linkedPath + "/orders", async c => {
    limited(c, "submit", 20)
    const input = await read(c, linkedSubmit, "Confira os dados do pedido.")
    if (input.codes.length) limited(c, "coupon", 20)
    await mayOrder(c, input.token)
    return answered(c, input, await submitInvite(browserOf(c), input))
  })

  app.post("/api/store/check", async c => {
    limited(c, "check", 90)
    const input = await read(c, checkInput)
    if (input.codes.length) limited(c, "coupon", 20)
    return c.json(await checkCart(input, await visitor(c)))
  })
  app.post(notices, async c => {
    limited(c, "notice", 120)
    const id = c.req.query("data.id") ?? "", request = c.req.header("x-request-id") ?? "", signature = c.req.header("x-signature") ?? ""
    if (!/^[\w-]{1,100}$/.test(id) || request.length > 200 || signature.length > 300 || !await noticed({ id, request, signature })) return c.json({ error: "Não encontrado." }, 404)
    return c.json({ ok: true })
  })
  app.post("/api/store/orders", async c => {
    limited(c, "submit", 20)
    const input = await read(c, submitInput, "Confira os dados do pedido.")
    if (input.codes.length) limited(c, "coupon", 20)
    // Tables answer for themselves with the PIN.
    if (input.kind !== "table") await mayOrder(c, input.token)
    return answered(c, input, await submit(input, await visitor(c)))
  })
  /** New orders from one place: eight at once, then one every two minutes. */
  async function mayOrder(c: C, token: string) {
    if (!await byToken(token) && !allow(visitorOf(c.env.incoming, c.env.site), "orders", .5, Date.now(), 8)) throw new StoreError("Muitos pedidos deste endereço. Aguarde alguns minutos ou ligue para o restaurante.", "many")
  }
  async function answered(c: C, input: { id: string; token: string }, sent: Submitted) {
    // The card page is made now, so that one tap leads to it. If it takes long, the order's page waits for it.
    if (sent.state === "paying") await Promise.race([pixStep().catch(() => false), new Promise(done => setTimeout(done, 12_000).unref())])
    else if (!sent.repeated) {
      ordersChanged()
      // Sent is already safe. A failure here only leaves the request for a person.
      if (await acceptAutomatically(input.id).catch(error => { console.error("Store acceptance:", error instanceof Error ? error.name : ""); return false })) { ordersChanged(); pixSoon() }
    }
    const row = await byToken(input.token)
    return c.json(await project(row!), sent.repeated ? 200 : 201)
  }
  const mine = async (c: C) => {
    const row = await byToken(parse(secret, c.req.header("x-order-token")))
    if (!row) throw new StoreError("Pedido não encontrado.", "unknown")
    return row
  }
  app.get("/api/store/track", async c => { limited(c, "track", 60); return c.json(await project(await mine(c))) })
  app.get("/api/store/track/live", async c => {
    limited(c, "live", 20)
    const row = await mine(c)
    if (!follow(c.env.outgoing, c.req.header("x-order-token")!, visitorOf(c.env.incoming, c.env.site), await project(row))) return c.json({ error: "Muitas telas abertas.", code: "slow" }, 429)
    return RESPONSE_ALREADY_SENT
  })
  app.post("/api/store/track/cancel", async c => {
    limited(c, "cancel", 6)
    await cancelByCustomer((await mine(c)).id)
    pixSoon()
    ordersChanged()
    return c.json(await project(await mine(c)))
  })
  app.post("/api/store/track/paid", async c => {
    limited(c, "paid", 6)
    await saidPaid((await mine(c)).id)
    ordersChanged()
    return c.json(await project(await mine(c)))
  })
  app.post("/api/store/track/back", async c => {
    limited(c, "back", 6)
    const row = await mine(c)
    if (await cameBack(row.id)) ordersChanged()
    return c.json(await project(await mine(c)))
  })
  app.post("/api/store/track/again", async c => {
    limited(c, "again", 6)
    const row = await mine(c)
    await tryAgain(row.id)
    return c.json(await project(await mine(c)))
  })
  app.post("/api/store/track/rate", async c => {
    limited(c, "rate", 6)
    const row = await mine(c), body = await read(c, rating), now = await project(row)
    if (!now.canRate || !(await liveConfig())?.config.feedback) throw new StoreError("Este pedido não pode ser avaliado.")
    await rate(row.id, body)
    return c.json(await project(await mine(c)))
  })

  // Notices of one order, for a browser that holds its secret. The key is public by design.
  app.get("/api/store/push", c => c.json({ key: pushKeys()?.open.toString("base64url") ?? null }))
  app.post("/api/store/track/notify", async c => {
    limited(c, "notify", 12)
    const row = await mine(c)
    await keepPush(row, await read(c, browserPush))
    return c.json({ ok: true })
  })
  app.post("/api/store/track/quiet", async c => {
    limited(c, "notify", 12)
    await mine(c)
    await forgetPush((await read(c, z.strictObject({ endpoint: z.url().max(1_000) }))).endpoint)
    return c.json({ ok: true })
  })

  // Local index only. The online geocoder and the positions learned from customers have no route here.
  app.post("/api/store/streets", async c => {
    limited(c, "streets", 60)
    const body = await read(c, street), published = await liveConfig(), plan = await deliveryPlan()
    const cover = (p: { lat: number; lng: number }) => { const found = published ? areaAt(plan, published.config, p) : { problem: "Entrega indisponível no momento." }; return "area" in found ? { name: found.area.name, feeCents: found.area.feeCents, minimumCents: found.area.minimumCents } : { problem: found.problem } }
    if (body.action === "point") { const rows = await lookup({ action: "reverse", point: body.point }); return c.json({ rows: (rows ?? []).map(publicMatch), cover: cover(body.point) }) }
    const rows = await lookup(body.action === "search" ? body : { action: "number", number: body.number, match: { street: body.street, district: body.district, city: body.city } as never })
    const found = (rows ?? []).map(publicMatch)
    return c.json({ available: rows !== null, rows: found, ...(body.action === "number" && found[0]?.number ? { cover: cover(found[0].point) } : {}) })
  })

  app.post("/api/store/count", async c => {
    limited(c, "count", 90)
    const { kind, key: about, link } = await read(c, z.strictObject({ kind: z.enum(Object.keys(events) as [EventKind, ...EventKind[]]), key: text(60).optional(), link: z.string().regex(/^[a-z0-9]{0,16}$/).optional() }))
    // Whatever looks like a phone or an e-mail was typed in the wrong field and is not kept.
    const clean = (about ?? "").trim().toLowerCase().slice(0, 40), typed = kind === "search" || kind === "nothing", ofProduct = ["product", "add", "remove", "suggested"].includes(kind)
    // Only products on display and links that exist are counted by name.
    if (ofProduct && about && !(await storeView())?.items.some(i => i.id === about)) return c.body(null, 204)
    await count(kind, ofProduct ? about ?? "" : typed && !/\d{5}|@/.test(clean) ? clean : "", link ?? "")
    return c.body(null, 204)
  })

  app.post("/api/store/table", async c => { limited(c, "table", 8); const { code, pin } = await read(c, z.strictObject({ code: z.string().max(20), pin: z.string().regex(/^\d{4}$/) }), "Digite os 4 números."); return c.json(await enterTable(code, pin)) })
  app.post("/api/store/table/state", async c => { const { visit } = await read(c, z.strictObject({ visit: z.uuid() })); return c.json(await visitState(visit)) })
  app.post("/api/store/table/call", async c => { limited(c, "call", 6); const { visit, kind } = await read(c, z.strictObject({ visit: z.uuid(), kind: z.enum(["help", "bill"]) })); await callStaff(visit, kind); ordersChanged(); return c.json({ ok: true }) })

  // ---- Accounts
  const empty = z.strictObject({})
  app.get("/api/store/account", async c => { const s = await session(c); return c.json(s ? await accounts.accountView(s) : null) })
  app.post("/api/store/account/register", async c => { limited(c, "signin", 12); return c.json(await accounts.startPasskey(c.env.site, await read(c, z.strictObject({ name: text(60), phone: text(24) })), (await session(c))?.accountId)) })
  app.post("/api/store/account/register/finish", async c => {
    limited(c, "signin", 12)
    const body = await read(c, z.strictObject(attempt)), before = await session(c), accountId = await accounts.finishPasskey(c.env.site, body.attempt, body.response)
    if (before?.accountId !== accountId) await enter(c, accountId)
    return c.json({ ok: true })
  })
  app.post("/api/store/account/signin", async c => { limited(c, "signin", 12); await read(c, empty); return c.json(await accounts.startSignIn(c.env.site)) })
  app.post("/api/store/account/signin/finish", async c => { limited(c, "signin", 12); const body = await read(c, z.strictObject(attempt)); await enter(c, await accounts.finishSignIn(c.env.site, body.attempt, body.response)); return c.json({ ok: true }) })
  // The same answer whether the address has an account or not.
  app.post("/api/store/account/email", async c => { limited(c, "mail", 6); const body = await read(c, z.strictObject({ email }), "Confira o e-mail."); return c.json(await askCode(body.email, visitorOf(c.env.incoming, c.env.site))) })
  app.post("/api/store/account/email/change", async c => { limited(c, "mail", 6); const s = await signedIn(c), body = await read(c, z.strictObject({ email }), "Confira o e-mail."); return c.json(await askCode(body.email, visitorOf(c.env.incoming, c.env.site), s.accountId)) })
  app.post("/api/store/account/email/finish", async c => {
    limited(c, "signin", 12)
    const body = await read(c, emailCode, "Digite os 6 números."), before = await session(c), done = await confirmCode(body.attempt, body.code, body, before?.accountId)
    if (!done) return c.json({ need: "name" })
    if (!done.change) await enter(c, done.accountId)
    return c.json({ ok: true })
  })
  app.post("/api/store/account/email/remove", async c => { const s = await signedIn(c); await read(c, empty); await removeEmail(s.accountId); return c.json(await accounts.accountView(s)) })
  app.post("/api/store/account/signout", async c => {
    const { id: other } = await read(c, z.strictObject({ id: z.string().regex(/^[\da-f]{16}$/).optional() })), s = await accounts.sessionOf(getCookie(c, cookie))
    if (s) await accounts.closeSession(s.accountId, other ?? null, s.hash)
    if (!other) setCookie(c, cookie, "", { httpOnly: true, sameSite: "Lax", secure: c.env.site.secure, path: "/", maxAge: 0 })
    return c.json({ ok: true })
  })
  app.post("/api/store/account/save", async c => { const s = await signedIn(c); await accounts.saveAccount(s.accountId, await read(c, profile)); return c.json(await accounts.accountView(s)) })
  app.post("/api/store/account/passkey/remove", async c => { const s = await signedIn(c); await accounts.removePasskey(s.accountId, (await read(c, z.strictObject({ id: z.string().max(400) }))).id); return c.json(await accounts.accountView(s)) })
  app.post("/api/store/account/link", async c => {
    limited(c, "link", 6)
    const s = await signedIn(c)
    await accounts.useLinkCode(s.accountId, (await read(c, z.strictObject({ code: text(20) }))).code)
    return c.json(await accounts.accountView((await session(c))!))
  })
  app.post("/api/store/account/marketing", async c => { const s = await signedIn(c); await accounts.setMarketing(s, (await read(c, z.strictObject({ granted: z.boolean() }))).granted, "loja-1"); return c.json(await accounts.accountView(s)) })
  app.get("/api/store/account/orders", async c => c.json(await pastOrders((await signedIn(c)).accountId)))
  app.get("/api/store/account/orders/:id", async c => { const found = await pastOrder((await signedIn(c)).accountId, parse(z.uuid(), c.req.param("id"))); return found ? c.json(found) : c.notFound() })
  app.get("/api/store/account/copy", async c => { limited(c, "copy", 3); const s = await signedIn(c); c.header("content-disposition", "attachment; filename=meus-dados.json"); return c.json(await accounts.accountCopy(s, await pastOrders(s.accountId))) })
  app.post("/api/store/account/close", async c => { const s = await accounts.sessionOf(getCookie(c, cookie)); if (!s) throw new StoreError("Entre na sua conta de novo.", "signin"); await read(c, z.strictObject({ confirm: z.literal(true) })); await accounts.closeAccount(s.accountId); setCookie(c, cookie, "", { httpOnly: true, sameSite: "Lax", secure: c.env.site.secure, path: "/", maxAge: 0 }); return c.json({ ok: true }) })
  return app
}
