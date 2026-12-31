// An order started in a WhatsApp chat and put together in the store: whose it is, what the browser sees and where it ends.
import assert from "node:assert/strict"
import { randomBytes, randomUUID } from "node:crypto"
import test from "node:test"
import { audit, isolated } from "./operations.ts"
import { near, place, store } from "./store-tools.ts"
import { ana, button, item, rui, world } from "./whatsapp-live-tools.ts"
import { db } from "../server/db.ts"
import { saveSettings } from "../server/settings.ts"
import { currentMenu } from "../server/menu.ts"
import { goOn } from "../server/messaging/live/agent.ts"
import { command, setStopped } from "../server/messaging/live/inbox.ts"
import { expireSessions } from "../server/messaging/live/storeSession.ts"
import { initialChoices } from "../src/recipes.ts"
import type { LiveCart } from "../server/messaging/live/cart.ts"
import { conversation } from "../server/messaging/live/view.ts"
import { whatsappCopy } from "../server/messaging/live/privacy.ts"
import type { Check, Details, LinkedView, Returned, Track } from "../src/store/model.ts"
import { acceptInterrupted } from "../server/store/worker.ts"
import { correct } from "../server/messaging/live/correct.ts"

test("an order started in WhatsApp", { skip: !isolated, timeout: 110_000 }, async t => {
  const s = await store(), w = await world({ WA_LIVE_NUMBER: "+55 11 90000-0100 · Primos Teste" }, undefined, s.secret)
  t.after(s.close)
  await saveSettings(w.values, audit)
  w.state.build = s.origin
  const staff = { actor: audit.actor, assign: true }, burger = s.plain[0], all = (await currentMenu()).items
  const chat = (phone = ana) => w.chat(phone), session = (phone = ana) => db.waStoreSession.findFirstOrThrow({ where: { chat: { phone } }, orderBy: { createdAt: "desc" } })
  /** The items the agent already understood. */
  const holds = async (cart: Partial<LiveCart>, phone = ana) => { const { id } = await chat(phone); await db.waChat.update({ where: { id }, data: { cart: { lines: [], ...cart } as never } }) }
  const live = (productId: string, quantity = 1, changes: Record<string, string> = {}, notes?: string) => ({ id: randomUUID(), productId, name: all.find(i => i.id === productId)!.name, quantity, changes: { ...initialChoices(all.find(i => i.id === productId)!, all), ...changes }, ...(notes ? { notes } : {}) })
  const invited = async (phone = ana) => { const body = await w.say("[Montar pedido](build:)", phone), token = /\/montar#([\w-]{43})\b/.exec(body)?.[1]; assert.ok(token, JSON.stringify([body, await db.waOutbound.findMany({ select: { key: true, state: true, problem: true, body: true } }), await db.waChat.findMany({ select: { phone: true, state: true, reason: true } }), await db.waMessage.count({ where: { handledAt: null } })])); return { body, token } }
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
    await db.waOutbound.update({ where: { id: sent.id }, data: { state: "canceled" } }); w.state.clock = 0
  })

  await t.test("off or stopped, no link opens", async () => {
    const { who } = await linked()
    await setStopped(true, audit); assert.equal((await who.send("POST", "whatsapp/open", {})).status, 409); await setStopped(false, audit)
    await db.waChat.updateMany({ data: { state: "agent", reason: "", assignee: null, waitingSince: null } })
    assert.equal((await who.send("POST", "whatsapp/open", {})).status, 200)
    w.state.build = null; assert.doesNotMatch(await w.say("[Montar pedido](build:)"), /montar#/); w.state.build = s.origin
  })
  const cartOfChat = async (phone = ana) => (await chat(phone)).cart as unknown as LiveCart | null
  const line = (productId: string, quantity = 1, changes: Record<string, string> = {}, notes = "") => s.line({ id: productId }, quantity, changes, notes)
  const back = (who: ReturnType<typeof s.browser>, id: string, lines: object[], more: object = {}) => who.send<Returned>("POST", "whatsapp/return", { id, key: randomUUID(), lines, ...more })
  const fresh = async () => { await db.waChat.updateMany({ data: { state: "agent", reason: "", assignee: null, waitingSince: null, withdrawnAt: null, consentAt: null, misses: 0, leaseId: null, leaseUntil: null } }); await db.waStoreSession.deleteMany(); await db.waQuote.deleteMany({ where: { orderId: null } }); await holds({}); await holds({}, rui)
    // Also so that forty answers in an hour are not reached.
    await db.waOutbound.deleteMany() }
  /** Everything the customer's phone gets by itself, with no message of theirs. */
  const next = async (phone = ana) => { const before = w.state.phone.length; await goOn(w.deps); await w.step(); return w.state.phone.slice(before).filter(p => p.to === phone).map(p => p.body).join("\n---\n") }
  const counts = async () => ({ messages: await db.waMessage.count(), orders: await db.order.count(), requests: await db.onlineOrder.count(), calls: w.state.calls, seconds: w.state.seconds, at: (await chat()).inboundAt?.toISOString() })

  await t.test("the cart keeps what each item is, and nothing of whoever is signed in", async () => {
    await fresh()
    const pizza = all.find(i => i.groups.some(g => g.halves))!, halves = pizza.groups.find(g => g.halves)!, extra = all.find(i => i.extras.length > 0 && i.removable.length > 0 && !i.groups.length && !i.components?.length && i.availability === "active") ?? burger
    const items = [live(extra.id, 2, { ["-" + extra.removable[0]]: "remove" }), live(extra.id, 1, extra.extras[0] ? { ["+" + extra.extras[0].label]: "2" } : {}), live(pizza.id, 1, { ...initialChoices(pizza, all), "1ª metade": halves.options[0].label, "2ª metade": halves.options[1].label })]
    await holds({ lines: items }); const { who, view } = await linked()
    assert.deepEqual(view.lines.map(l => [l.id, l.productId, l.quantity]), items.map(l => [l.id, l.productId, l.quantity]))
    for (const [i, l] of items.entries()) for (const [k, v] of Object.entries(l.changes)) assert.equal(view.lines[i].changes[k], v, k)
    const seen = await who.send<Check>("POST", "whatsapp/check", { kind: "pickup", lines: view.lines.map(({ name: _n, cents: _c, noted: _o, ...l }) => l), codes: [], point: null, method: null, slot: null })
    assert.equal(seen.status, 200, seen.data.error); assert.deepEqual(seen.data.problems, []); assert.deepEqual(seen.data.lines.map(l => l.unitCents), view.lines.map(l => l.cents)); assert.equal(seen.data.benefits, undefined)
    assert.equal((await s.guest.send("POST", "whatsapp/check", { kind: "pickup", lines: [], codes: [], point: null, method: null, slot: null })).status, 409)
    // Back in the chat, each one is still itself.
    assert.equal((await back(who, view.id, view.lines.map(({ name: _n, cents: _c, noted: _o, ...l }) => l))).status, 200)
    const kept = (await cartOfChat())!.lines; assert.equal(kept.length, 3); for (const [i, l] of items.entries()) { assert.equal(kept[i].quantity, l.quantity); for (const [k, v] of Object.entries(l.changes)) assert.equal(kept[i].changes[k], v) }
  })

  await t.test("continuing in WhatsApp asks what is missing, by itself", async () => {
    await fresh(); const { who, view } = await linked(), before = await counts()
    const reply = await back(who, view.id, [line(burger.id, 2)]); assert.deepEqual([reply.status, reply.data], [200, { state: "returned" }])
    const said = await next(); assert.match(said, /entrega ou retirada/i); assert.match(said, /\[Retirada\]\(type:Pickup\)/)
    assert.equal(await next(), "", "asked once"); assert.deepEqual(await counts(), before, "no message, order, charge or reading, and the time to answer is the same")
    assert.match(await w.say("[Retirada](type:Pickup)"), /Como vai pagar/)
    assert.equal(w.state.calls, before.calls); assert.equal(w.state.seconds, before.seconds)
  })

  await t.test("complete, it shows the summary, and only the customer's button makes the order", async () => {
    await fresh(); await holds({ lines: [live(burger.id)], type: "Pickup", method: "pix", name: "Ana" }); w.deps.second = true
    try {
      const { who, view } = await linked(), before = await counts(); await back(who, view.id, [line(burger.id, 3)])
      const said = await next(); assert.match(said, /Confira o seu pedido/); assert.match(said, new RegExp("3× " + burger.name.replace(/[^\w ]/g, "."))); assert.deepEqual(await counts(), before)
      const confirmed = await w.say(button(said, "Confirmar pedido")); assert.match(confirmed, /Pedido confirmado/)
      assert.equal(await db.order.count(), before.orders + 1); assert.equal(w.state.seconds, before.seconds); assert.equal(await cartOfChat(), null)
      assert.equal((await db.order.findFirstOrThrow({ orderBy: { createdAt: "desc" } })).source, "WhatsApp")
    } finally { delete w.deps.second; await db.order.updateMany({ data: { status: "completed" } }) }
  })

  await t.test("tapped twice, sent again or cut by a restart, there is one continuation", async () => {
    await fresh(); const { who, view } = await linked(), body = { id: view.id, key: randomUUID(), lines: [line(burger.id)] }, sent = w.state.phone.length
    const all = await Promise.all(Array.from({ length: 6 }, () => who.send<Returned>("POST", "whatsapp/return", body))); assert.deepEqual(all.map(r => [r.status, r.data.state]), Array(6).fill([200, "returned"]))
    // Nothing was in memory: it is found in the database by whoever starts next, once.
    await Promise.all([goOn(w.deps), goOn(w.deps), goOn(w.deps)]); await w.step(); await next(); assert.equal(w.state.phone.length, sent + 1)
    assert.equal((await who.send("POST", "whatsapp/return", body)).status, 200); assert.equal(await next(), "")
    assert.equal((await back(who, view.id, [line(burger.id, 5)])).data.code, "back")
  })

  await t.test("the provider being slow changes nothing for the page", async () => {
    await fresh(); const { who, view } = await linked(); w.state.provider = "down"
    assert.equal((await back(who, view.id, [line(burger.id)])).status, 200); await goOn(w.deps); await w.step()
    w.state.provider = "ok"; w.state.clock += 6_000; const before = w.state.phone.length; await w.step(); assert.equal(w.state.phone.length, before + 1); w.state.clock = 0
  })

  await t.test("a message that came meanwhile is answered first, and both are kept", async () => {
    await fresh(); const { who, view } = await linked()
    await w.webhook(w.message("vai ser retirada")); assert.equal((await back(who, view.id, [line(burger.id, 2)])).status, 200)
    assert.equal(await goOn(w.deps), false); const before = w.state.phone.length; await w.step(); await goOn(w.deps); await w.step()
    const cart = (await cartOfChat())!; assert.equal(cart.type, "Pickup"); assert.equal(cart.lines[0].quantity, 2); assert.equal(w.state.phone.length, before + 1); assert.match(w.state.phone.at(-1)!.body, /pagar/)
    assert.equal(await db.waMessage.count({ where: { handledAt: null } }), 0)
  })

  await t.test("changed on both sides, the customer says which", async () => {
    await fresh(); await holds({ lines: [live(burger.id)] })
    const { who, view } = await linked(); await holds({ lines: [live(burger.id), live(s.plain[1].id, 4)] })
    const mine = [line(burger.id, 7)], asked = await back(who, view.id, mine); assert.equal(asked.data.state, "conflict"); if (asked.data.state !== "conflict") return
    assert.equal(asked.data.chat.length, 2); assert.equal(asked.data.store.length, 1); assert.equal((await session()).state, "claimed")
    // The chat changed again while they were choosing.
    await holds({ lines: [live(s.plain[1].id, 4)] }); const late = await back(who, view.id, mine, { keep: { choice: "store", revision: asked.data.revision } }); assert.equal(late.data.state, "conflict"); if (late.data.state !== "conflict") return
    assert.equal((await back(who, view.id, mine, { keep: { choice: "chat", revision: late.data.revision } })).data.state, "returned"); assert.deepEqual((await cartOfChat())!.lines.map(l => l.quantity), [4])
    // Changed only in the chat: nobody has to choose.
    await fresh(); await holds({ lines: [live(burger.id)] }); const other = await linked(); await holds({ lines: [live(burger.id, 9)] })
    assert.equal((await back(other.who, other.view.id, other.view.lines.map(({ name: _n, cents: _c, ...l }) => l))).data.state, "returned"); assert.equal((await cartOfChat())!.lines[0].quantity, 9)
  })

  await t.test("with a person in the chat the items wait for them, and nothing is said", async () => {
    await fresh(); await holds({ lines: [live(burger.id)] }); const { who, view } = await linked(), c = await chat()
    await command({ action: "take", chatId: c.id, version: c.version }, staff, w.config)
    assert.equal((await back(who, view.id, [line(burger.id, 6)])).status, 200); assert.equal(await next(), "")
    assert.equal((await cartOfChat())!.lines[0].quantity, 1, "their draft stays"); assert.equal((await chat()).state, "human"); assert.deepEqual((await conversation(c.id, true))!.returned!.lines.map(l => l.quantity), [6]); assert.ok((await chat()).waitingSince)
    // Taken right after the return, before the agent went on.
    await fresh(); const second = await linked(); await back(second.who, second.view.id, [line(burger.id)]); const d = await chat(); await command({ action: "take", chatId: d.id, version: d.version }, staff, w.config); assert.equal(await next(), "")
    await expireSessions(); assert.equal(await db.waStoreSession.count({ where: { continueAt: { not: null } } }), 0)
  })

  await t.test("stopped, refused, closed or past the day, nothing leaves", async () => {
    await fresh(); const { who, view } = await linked(); await setStopped(true, audit); assert.equal((await back(who, view.id, [line(burger.id)])).data.code, "paused"); await setStopped(false, audit)
    await fresh(); const a = await linked(); await back(a.who, a.view.id, [line(burger.id)]); await setStopped(true, audit); assert.equal(await next(), ""); await setStopped(false, audit); assert.equal(await next(), "", "the team has the chat since the stop")
    await fresh(); const b = await linked(); await back(b.who, b.view.id, [line(burger.id)]); await w.webhook(w.message("parar")); assert.equal(await next(), ""); assert.ok((await chat()).withdrawnAt)
    await fresh(); const d = await linked(), at = new Date(Date.now() - 24 * 3_600_000); await db.waChat.updateMany({ data: { inboundAt: at } }); await back(d.who, d.view.id, [line(burger.id)]); assert.equal(await next(), ""); assert.equal(+(await chat()).inboundAt!, +at); assert.match((await chat()).reason, /não recebeu/)
    await db.waChat.updateMany({ data: { inboundAt: new Date() } })
    await fresh(); const e = await linked(); await db.cashShift.updateMany({ data: { closedAt: new Date(), closedBy: audit.actor, counted: 100, expected: 100 } })
    assert.equal((await back(e.who, e.view.id, [line(burger.id)])).data.code, "closed"); assert.equal((await session()).state, "claimed"); await db.cashShift.updateMany({ data: { closedAt: null, closedBy: null, counted: null, expected: null } })
  })

  await t.test("in review, the next question waits for approval", async () => {
    await fresh(); const { who, view } = await linked(); w.values.WA_LIVE_MODE = "review"
    try { await back(who, view.id, [line(burger.id)]); assert.equal(await next(), ""); assert.equal(await db.waOutbound.count({ where: { state: "approval" } }), 1) } finally { w.values.WA_LIVE_MODE = "on" }
  })

  await t.test("an allergy written in the store calls the team", async () => {
    await fresh(); const { who, view } = await linked(); await back(who, view.id, [line(burger.id, 1, {}, "tenho alergia a cebola")])
    assert.match(await next(), /alergia/); assert.equal((await chat()).state, "waiting"); assert.match((await chat()).reason, /Alergia/)
  })

  await t.test("what cannot be sold in the chat stops there, with nothing changed", async () => {
    await fresh(); const { who, view } = await linked()
    const no = await back(who, view.id, [line(burger.id), { ...line(burger.id), productId: "nenhum" }]); assert.equal(no.data.code, "items"); assert.equal((await session()).state, "claimed"); assert.equal((await cartOfChat())!.lines.length, 0)
    assert.equal((await back(who, view.id, [{ ...line(burger.id), changes: { Tamanho: "enorme" } }])).data.code, "items")
  })

  await t.test("a later change in words is read with all that came back, and payment is not", async () => {
    await fresh(); await holds({ type: "Pickup", method: "pix", name: "Ana" }); const drink = s.plain.find(i => i !== burger)!, seen: { from: string; text: string }[][] = []; w.deps.second = true
    w.state.second = conversation => { seen.push(conversation); return null }
    try {
      await w.say("quero umas coisas antigas"); seen.length = 0; await holds({ type: "Pickup", method: "pix", name: "Ana" })
      const { who, view } = await linked(); await back(who, view.id, [line(burger.id, 2, burger.removable[0] ? { ["-" + burger.removable[0]]: "remove" } : {}, "recado"), line(drink.id)]); await next(); assert.equal(seen.length, 0)
      await w.say("[Dinheiro](pay:cash)"); await w.say("[Sem troco](change:exact)"); assert.equal(seen.length, 0, "how it is paid is no change of the items")
      w.state.script = (_, at) => ({ edits: [item(at(drink.name))] }); await w.say("coloca mais um " + drink.name)
      assert.ok(seen.length > 0); const [first, ...rest] = seen.at(-1)!; assert.equal(first.from, "customer"); assert.match(first.text, /^Pedido escolhido pelo cliente na loja: 2 /); assert.ok(first.text.includes(drink.name)); if (burger.removable[0]) assert.ok(first.text.includes("sem " + burger.removable[0].toLowerCase()))
      const said = JSON.stringify(rest); assert.ok(said.includes("coloca mais um")); assert.ok(!said.includes("antigas")); assert.ok(!JSON.stringify(seen).includes("recado")); assert.ok(!first.text.includes("R$"))
      assert.equal(seen.at(-1)!.filter(m => m.text.startsWith("Pedido escolhido")).length, 1)
    } finally { delete w.deps.second; w.state.second = null }
  })

  await t.test("before the question about AI, buttons go on and words wait for it", async () => {
    await fresh(); w.values.WA_LIVE_CONSENT = "ask"
    try {
      const { who, view } = await linked(), calls = w.state.calls; await back(who, view.id, [line(burger.id)]); assert.match(await next(), /entrega ou retirada/i)
      assert.match(await w.say("[Retirada](type:Pickup)"), /Como vai pagar/); const summary = await w.say("[Pix](pay:pix)"); assert.match(summary, /Confira o seu pedido/, JSON.stringify([(await chat()).reason, await cartOfChat()])); assert.equal(w.state.calls, calls); assert.equal((await chat()).consentAt, null)
      assert.match(await w.say("tira a cebola"), /Posso anotar/); assert.equal(w.state.calls, calls)
    } finally { w.values.WA_LIVE_CONSENT = "notice" }
  })

  let named = 0
  /** What the page sends to finish in the store. */
  const ready = async (who: ReturnType<typeof s.browser>, session_: string, lines: ReturnType<typeof line>[], more: Record<string, unknown> = {}) => {
    const kind = (more.kind as string) ?? "pickup", cart = { kind, lines, codes: [], point: kind === "delivery" ? near : null, method: "pix", slot: null, ...more }
    const { name: _n, again: _a, anyway: _w, notes: _o, tenderedCents: _t, ...asked } = cart as Record<string, unknown>, seen = await who.send<Check>("POST", "whatsapp/check", asked); assert.equal(seen.status, 200, seen.data.error)
    return { ...cart, session: session_, id: randomUUID(), token: randomBytes(32).toString("base64url"), name: "Cliente " + ++named, place: kind === "delivery" ? { ...place, point: near } : null, notes: "", tenderedCents: null, expectedCents: seen.data.totalCents, menuVersion: seen.data.menuVersion, ...more }
  }
  const order = (who: ReturnType<typeof s.browser>, body: object) => who.send<Track>("POST", "whatsapp/orders", body)
  const online = (id: string) => db.onlineOrder.findUniqueOrThrow({ where: { id }, include: { order: { include: { delivery: true } } } })
  const manual = async (fromWhatsApp = false) => { await s.set({ acceptance: { automatic: false, fromWhatsApp, minutes: 10 } }) }
  const settled = async () => { await fresh(); await db.order.updateMany({ data: { status: "completed" } }); await db.onlineOrder.updateMany({ where: { state: { in: ["paying", "submitted"] } }, data: { state: "canceled" } })
    // The store asks before taking an equal order within minutes, which is not what is tested here.
    await db.onlineOrder.updateMany({ data: { createdAt: new Date(Date.now() - 3_600_000) } }) }

  await t.test("finished in the store, with the phone of the chat and as any order of the store", async () => {
    await manual()
    for (const kind of ["pickup", "delivery"]) {
      await settled(); await holds({ lines: [live(burger.id, 1, {}, "recado do WhatsApp")] }); const { who, view } = await linked(), kept = view.lines.map(({ name: _n, cents: _c, noted: _o, ...l }) => l)
      const body = await ready(who, view.id, [...kept, line(s.plain[1].id)], { kind }), reply = await order(who, body); assert.equal(reply.status, 201, reply.data.error); assert.equal(reply.data.state, "submitted")
      const row = await online(body.id), details = row.details as unknown as Details; assert.deepEqual([row.startedInWhatsApp, row.whatsapp, row.totem, row.accountId, details.phone, details.lines[0].notes], [true, false, false, null, ana.slice(3), "recado do WhatsApp"])
      assert.ok(!JSON.stringify(reply.data).includes(ana.slice(5))); assert.equal(await cartOfChat(), null); assert.equal((await s.inbox()).rows.find(r => r.id === body.id)!.startedInWhatsApp, true)
      const done = await s.accept(body.id); assert.equal(done.status, 200, done.error); const { order: made } = await online(body.id); assert.equal(made!.source, "Online"); if (kind === "delivery") assert.equal(made!.delivery!.phone, ana.slice(3)); else assert.equal(made!.contactPhone, ana.slice(3))
      assert.equal(await db.waQuote.count({ where: { orderId: made!.id } }), 0)
    }
  })

  await t.test("the page cannot say whose it is", async () => {
    await settled(); const { who, view } = await linked(), body = await ready(who, view.id, [line(burger.id)])
    for (const more of [{ phone: "21999990000" }, { startedInWhatsApp: false }, { whatsapp: true }, { link: "x" }, { rewards: [] }, { visit: randomUUID() }]) assert.equal((await order(who, { ...body, ...more })).status, 400)
    assert.equal((await order(s.guest, body)).status, 409); assert.equal((await order(await begin(), body)).data.code, "link"); assert.equal(await db.onlineOrder.count({ where: { id: body.id } }), 0)
    // A number the store cannot use stops it, and no other is asked for.
    await db.waChat.update({ where: { id: (await chat()).id }, data: { phone: "+1555" } }); assert.equal((await order(who, body)).data.code, "number"); await db.waChat.updateMany({ where: { phone: "+1555" }, data: { phone: ana } })
    // The ordinary store goes on asking.
    assert.equal((await s.post({ ...await s.prepare(), phone: "" })).status, 409)
  })

  await t.test("sent again it is the same order, and the session makes no other", async () => {
    await settled(); const { who, view } = await linked(), body = await ready(who, view.id, [line(burger.id, 2)]), all = await Promise.all(Array.from({ length: 5 }, () => order(who, body)))
    assert.deepEqual(all.map(r => r.status).sort(), [200, 200, 200, 200, 201]); assert.equal(new Set(all.map(r => r.data.code)).size, 1)
    assert.equal((await order(who, { ...body, id: randomUUID() })).data.code, "sent"); assert.equal((await order(who, { ...body, notes: "outro" })).data.code, "used"); assert.equal((await back(who, view.id, [line(burger.id)])).data.code, "sent")
    await setStopped(true, audit); assert.equal((await order(who, body)).status, 200, "a repeat always gets its answer"); await setStopped(false, audit)
  })

  await t.test("a person, a waiting message, a newer draft or a stop holds it back", async () => {
    await settled(); await holds({ lines: [live(burger.id)] }); const { who, view } = await linked(), body = await ready(who, view.id, [line(burger.id, 3)]), code = async (more = {}) => (await order(who, { ...body, ...more })).data.code
    await w.webhook(w.message("oi?")); assert.equal(await code(), "message"); await db.waMessage.updateMany({ data: { handledAt: new Date() } })
    await holds({ lines: [live(burger.id, 8)] }); assert.equal(await code(), "draft")
    const c = await chat(); await command({ action: "take", chatId: c.id, version: c.version }, staff, w.config); assert.equal(await code({ anyway: true }), "team")
    await db.waChat.updateMany({ data: { state: "agent", assignee: null } }); await setStopped(true, audit); assert.equal(await code({ anyway: true }), "paused"); await setStopped(false, audit); await db.waChat.updateMany({ data: { state: "agent", assignee: null, reason: "" } })
    assert.equal((await order(who, { ...body, anyway: true })).status, 201)
  })

  await t.test("accepted by its own rule, and an allergy waits for a person", async () => {
    await settled(); await manual(true); const one = await linked(), first = await ready(one.who, one.view.id, [line(burger.id)]); assert.equal((await order(one.who, first)).data.state, "accepted")
    await settled(); const two = await linked(), second = await ready(two.who, two.view.id, [line(burger.id)], { notes: "tenho alergia a amendoim" }); assert.equal((await order(two.who, second)).data.state, "submitted"); assert.match((await online(second.id)).issue!, /Alergia/); assert.equal(await acceptInterrupted(), false)
    await manual()
  })

  await t.test("while it waits for an answer, the chat makes no other", async () => {
    await settled(); const { who, view } = await linked(), body = await ready(who, view.id, [line(burger.id)]); await order(who, body); const calls = w.state.calls
    assert.match(await w.say("quero um " + burger.name), /aguardando a confirmação/); assert.match(await w.say("[Montar pedido](build:)"), /aguardando a confirmação/); assert.equal(w.state.calls, calls); assert.equal(await w.say("ok"), "")
    await s.accept(body.id); const { order: made } = await online(body.id); assert.ok((await w.say("cadê meu pedido?")).includes("#" + made!.number))
  })

  await t.test("the two sides at the same moment make one order", async () => {
    await manual(true)
    for (let i = 0; i < 6; i++) {
      await settled(); await holds({ lines: [live(burger.id)], type: "Pickup", method: "pix", name: "Ana" }); const summary = await w.say("[Pix](pay:pix)"), { who, view } = await linked(), body = await ready(who, view.id, [line(burger.id)]), before = await db.order.count()
      const tap = button(summary, "Confirmar pedido"); await db.waOutbound.deleteMany()
      // Read together, so that both reach the database at once.
      await w.webhook(w.wrapped(tap)); await db.waMessage.updateMany({ data: { handledAt: null }, where: { choice: { startsWith: "ok:" }, handledAt: null } })
      const work = [w.step(), (async () => { for (let n = 0; n < 40; n++) { const r = await order(who, body); if (r.data.code !== "message") return r.status; await new Promise(done => setTimeout(done, 10)) } return 0 })()] as const, [, status] = await Promise.all(work)
      assert.equal(await db.order.count(), before + 1); assert.equal(status, 409)
      // And the other way round: sent in the store, the old button makes nothing.
      await settled(); await holds({ lines: [live(burger.id)], type: "Pickup", method: "pix", name: "Ana" }); const old = button(await w.say("[Pix](pay:pix)"), "Confirmar pedido"), next_ = await linked(), other = await ready(next_.who, next_.view.id, [line(burger.id)]), was = await db.order.count()
      assert.equal((await order(next_.who, other)).data.state, "accepted"); await w.say(old); assert.equal(await db.order.count(), was + 1)
      // The items going back and the order being sent.
      await settled(); const third = await linked(), last = await ready(third.who, third.view.id, [line(burger.id)]), both = await Promise.all([back(third.who, third.view.id, [line(burger.id)]), order(third.who, last)]); assert.equal(both.filter(r => r.status < 300).length, 1)
    }
    await manual()
  })

  await t.test("staff registering and the store, taking the chat and stopping, all at once", async () => {
    await manual(true); const by = { ...audit, assign: true }
    for (let i = 0; i < 5; i++) {
      await settled(); await holds({ lines: [live(burger.id)], type: "Pickup", method: "pix", name: "Ana" }); const { who, view } = await linked(), body = await ready(who, view.id, [line(burger.id)]), before = await db.order.count(), c = await chat()
      const draft = (await conversation(c.id, true))!.draft, [made, sent] = await Promise.allSettled([correct({ ...draft, chatId: c.id, version: c.version, send: "kitchen" }, by, w.config), order(who, body)])
      assert.equal(await db.order.count(), before + 1, JSON.stringify([made.status, sent.status === "fulfilled" && sent.value.data]))
      await settled(); const two = await linked(), d = await chat(), work = await ready(two.who, two.view.id, [line(burger.id)])
      await Promise.allSettled([command({ action: "take", chatId: d.id, version: d.version }, staff, w.config), order(two.who, work), back(two.who, two.view.id, [line(burger.id)]), goOn(w.deps), setStopped(true, audit), w.webhook(w.message("oi, sou eu"))]); await setStopped(false, audit)
      const { state, onlineId } = await session(); assert.ok(state === "claimed" || state === "returned" || (state === "submitted" && onlineId === work.id)); assert.equal(await db.waMessage.count({ where: { body: "oi, sou eu" } }), i + 1)
    }
    await manual(); await settled()
  })
})
