// An order started in a WhatsApp chat and put together in the store: whose it is, what the browser sees and where it ends.
import assert from "node:assert/strict"
import { randomBytes, randomUUID } from "node:crypto"
import test from "node:test"
import { audit, isolated } from "./operations.ts"
import { store } from "./store-tools.ts"
import { ana, button, item, rui, world } from "./whatsapp-live-tools.ts"
import { db } from "../server/db.ts"
import { saveSettings } from "../server/settings.ts"
import { command, setStopped } from "../server/messaging/live/inbox.ts"
import type { LiveCart } from "../server/messaging/live/cart.ts"
import { conversation } from "../server/messaging/live/view.ts"
import { whatsappCopy } from "../server/messaging/live/privacy.ts"
import type { LinkedView } from "../src/store/model.ts"

test("an order started in WhatsApp", { skip: !isolated, timeout: 110_000 }, async t => {
  const s = await store(), w = await world({ WA_LIVE_NUMBER: "+55 11 90000-0100 · Primos Teste" }, undefined, s.secret)
  t.after(s.close)
  await saveSettings(w.values, audit)
  w.state.build = s.origin
  const staff = { actor: audit.actor, assign: true }, burger = s.plain[0]
  const chat = (phone = ana) => w.chat(phone), session = (phone = ana) => db.waStoreSession.findFirstOrThrow({ where: { chat: { phone } }, orderBy: { createdAt: "desc" } })
  /** The items the agent already understood. */
  const holds = async (cart: Partial<LiveCart>, phone = ana) => { const { id } = await chat(phone); await db.waChat.update({ where: { id }, data: { cart: { lines: [], ...cart } as never } }) }
  const live = (productId: string, quantity = 1, changes: Record<string, string> = {}, notes?: string) => ({ id: randomUUID(), productId, name: "nome antigo", quantity, changes, ...(notes ? { notes } : {}) })
  const invited = async (phone = ana) => { const body = await w.say("[Montar pedido](build:)", phone), token = /\/montar#([\w-]{43})\b/.exec(body)?.[1]; assert.ok(token, body); return { body, token } }
  const begin = async (who = s.browser()) => { const reply = await who.send<{ whatsapp: string }>("POST", "whatsapp/start", {}); assert.equal(reply.status, 200); return who }
  const claim = (who: ReturnType<typeof s.browser>, token: string) => who.send<LinkedView>("POST", "whatsapp/claim", { token })
  /** A browser with the invitation of a new link. */
  const linked = async (phone = ana) => { const { token } = await invited(phone), who = await begin(), reply = await claim(who, token); assert.equal(reply.status, 200, reply.data.error); return { who, token, view: reply.data } }
  await w.say("oi"); await w.say("oi", rui)

  await t.test("the link comes by the button, and opening its page claims nothing", async () => {
    const { body, token } = await invited()
    assert.match(body, /Não encaminhe/)
    for (const method of ["GET", "HEAD"]) for (const path of ["/montar", "/montar?x=" + token]) { const page = await fetch(s.origin + path, { method }); assert.equal(page.status, 200); assert.match(page.headers.get("x-robots-tag")!, /noindex/); assert.equal(page.headers.get("set-cookie"), null) }
    for (const path of ["start", "claim", "open"]) assert.equal((await s.guest.send("GET", "whatsapp/" + path)).status, 404)
    assert.equal((await session()).state, "invited")
    // The provider's keys and retries stay as they are: the same key with the same text.
    const row = await db.waOutbound.findFirstOrThrow({ where: { key: { startsWith: "primos:invite:" } }, orderBy: { id: "desc" } }), sent = w.state.phone.at(-1)!
    assert.equal(row.key, sent.key); assert.ok(!row.body.includes(token)); assert.equal(sent.body, row.body.replace("•••", token))
  })

  await t.test("one browser has it, and may ask again", async () => {
    await holds({ lines: [live(burger.id, 2, {}, "caprichado, é do João")], name: "Ana Fictícia", address: { street: "Rua Secreta", number: "7", complement: "", district: "Centro", reference: "", city: "X" }, method: "pix" })
    const { token } = await invited(), browsers = await Promise.all(Array.from({ length: 6 }, () => begin())), all = await Promise.all(browsers.map(b => claim(b, token)))
    assert.deepEqual(all.map(r => r.status).sort(), [200, 409, 409, 409, 409, 409])
    const at = all.findIndex(r => r.status === 200), winner = browsers[at], loser = browsers[(at + 1) % 6], raw = JSON.stringify(all[at].data)
    assert.deepEqual(all[at].data.lines.map(l => [l.productId, l.name, l.quantity, l.notes, l.noted]), [[burger.id, burger.name, 2, "", true]])
    for (const hidden of ["Ana", "Secreta", "João", "caprichado", "pix", "11900000201", "90000"]) assert.ok(!raw.includes(hidden), hidden)
    // The answer was lost, or the page was reloaded.
    assert.equal((await claim(winner, token)).data.id, all[at].data.id); assert.equal((await winner.send<LinkedView>("POST", "whatsapp/open", {})).data.id, all[at].data.id)
    const no = await loser.send("POST", "whatsapp/open", {}); assert.equal(no.status, 409)
    // Used, unknown, expired and without a cookie of its own: always the same sentence.
    const said = [all[(at + 1) % 6].data, no.data, (await claim(loser, randomBytes(32).toString("base64url"))).data]
    await db.waStoreSession.update({ where: { id: all[at].data.id }, data: { createdAt: new Date(Date.now() - 2 * 3_600_000), expiresAt: new Date(Date.now() - 1000) } })
    said.push((await claim(winner, token)).data, (await winner.send("POST", "whatsapp/open", {})).data)
    assert.equal(new Set(said.map(d => JSON.stringify(d))).size, 1); assert.equal(said[0].code, "link")
    assert.equal((await claim(s.browser(), token)).data.code, "cookie")
  })

  await t.test("the cookie is for these addresses only, and no other site can use it", async () => {
    const reply = await fetch(s.origin + "/api/store/whatsapp/start", { method: "POST", headers: { origin: s.origin, "content-type": "application/json" }, body: "{}" }), set = reply.headers.get("set-cookie")!
    assert.match(set, /^primos_montar=[\w-]{43};/); assert.match(set, /HttpOnly/); assert.match(set, /SameSite=Strict/); assert.match(set, /Path=\/api\/store\/whatsapp(;|$)/); assert.doesNotMatch(set, /Domain/)
    assert.equal((await reply.json()).whatsapp, "5511900000100"); assert.equal(reply.headers.get("cache-control"), "no-store")
    const { token } = await invited(), who = await begin()
    assert.equal((await who.send("POST", "whatsapp/claim", { token }, { origin: "https://outro.exemplo" })).status, 404)
    for (const body of [{ token, extra: 1 }, { token: "x" }, {}]) assert.equal((await who.send("POST", "whatsapp/claim", body)).status, 400)
    assert.equal((await session()).state, "invited")
    // Forwarded and opened first by somebody else: accepted by the owner (2026-12-31). The customer asks for another.
    const stranger_ = await begin(); assert.equal((await claim(stranger_, token)).status, 200); assert.equal((await claim(who, token)).status, 409)
    const again = await invited(); assert.equal((await stranger_.send("POST", "whatsapp/open", {})).status, 409); assert.equal((await claim(who, again.token)).status, 200)
  })

  await t.test("nobody of the team reads a link that works", async () => {
    const { token } = await invited(), { id } = await chat()
    // Sent back by the customer, and echoed by the provider.
    await w.webhook(w.message("olha o link " + s.origin + "/montar#" + token, rui)); await w.webhook(w.echo("Abra " + s.origin + "/montar#" + token, rui))
    const kept = JSON.stringify([await conversation(id, true), await conversation((await chat(rui)).id, true), await s.ok("GET", "whatsapp").catch(() => null), await db.waMessage.findMany(), await db.waOutbound.findMany({ omit: { sealed: true } }), await db.waStoreSession.findMany(), await db.waAudit.findMany()])
    assert.ok(!kept.includes(token)); assert.ok(kept.includes("/montar#•••"))
    const customer = await db.customer.create({ data: { name: "Ana", searchName: "ana", phone: ana.slice(3), addresses: [], actor: "test" } }); assert.ok(!JSON.stringify(await db.$transaction(tx => whatsappCopy(tx, [customer.id]))).includes(token)); await db.customer.delete({ where: { id: customer.id } })
    await db.waChat.updateMany({ data: { state: "agent", reason: "", assignee: null, waitingSince: null } })
  })

  await t.test("lost on the way, it goes again with the same text, and staff cannot send one that ended", async () => {
    w.state.provider = "lost"; const before = w.state.phone.length
    await w.webhook(w.wrapped("[Montar pedido](build:)")); await w.step()
    const row = await db.waOutbound.findFirstOrThrow({ where: { key: { startsWith: "primos:invite:" } }, orderBy: { id: "desc" } }); assert.equal(row.state, "uncertain")
    w.state.clock += 10_000; await w.step(); assert.equal(w.state.phone.length, before + 1); assert.equal((await db.waOutbound.findUniqueOrThrow({ where: { id: row.id } })).state, "accepted")
    await db.waOutbound.update({ where: { id: row.id }, data: { state: "failed", due: null } })
    const token = /#([\w-]{43})/.exec(w.state.phone.at(-1)!.body)![1], again = async () => { const c = await chat(); await command({ action: "resend", chatId: c.id, outboundId: row.id, version: c.version } as never, staff, w.config, w.state.now()) }
    await again(); await w.step(); assert.ok(w.state.phone.at(-1)!.body.includes(token)); assert.equal(w.state.phone.length, before + 2)
    const sent = await db.waOutbound.findFirstOrThrow({ orderBy: { id: "desc" } }); await db.waOutbound.update({ where: { id: sent.id }, data: { state: "failed", due: null } })
    await claim(await begin(), token)
    await assert.rejects((async () => { const c = await chat(); await command({ action: "resend", chatId: c.id, outboundId: sent.id, version: c.version } as never, staff, w.config, w.state.now()) })(), /não vale mais/)
    await db.waOutbound.update({ where: { id: sent.id }, data: { state: "canceled" } })
  })

  await t.test("off or stopped, no link opens", async () => {
    const { who } = await linked()
    await setStopped(true, audit); assert.equal((await who.send("POST", "whatsapp/open", {})).status, 409); await setStopped(false, audit)
    await db.waChat.updateMany({ data: { state: "agent", reason: "", assignee: null, waitingSince: null } })
    assert.equal((await who.send("POST", "whatsapp/open", {})).status, 200)
    w.state.build = null; assert.doesNotMatch(await w.say("[Montar pedido](build:)"), /montar#/); w.state.build = s.origin
  })
  void item; void button
})
