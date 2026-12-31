import assert from "node:assert/strict"
import test from "node:test"
import { Prisma } from "../generated/prisma/client.ts"
import { db } from "../server/db.ts"
import type { LiveLine } from "../server/messaging/live/cart.ts"
import { command, eraseChats, forgetConversations, lockChat } from "../server/messaging/live/inbox.ts"
import { eraseWhatsapp } from "../server/messaging/live/privacy.ts"
import { browserSecret, cartRevision, claimedBy, claimSession, expireSessions, lockSession, openSession, returnSession, sessionLife, submitSession } from "../server/messaging/live/storeSession.ts"
import type { Tx } from "../server/stock.ts"
import { audit, isolated } from "./operations.ts"
import { ana, rui, world } from "./whatsapp-live-tools.ts"

const line = (id: string, more: Partial<LiveLine> = {}): LiveLine => ({ id, productId: "x-tudo", name: "X-tudo", quantity: 1, changes: {}, ...more })

test("invitations to put an order together in the store", { skip: !isolated }, async t => {
  t.after(() => db.$disconnect())
  const w = await world()
  const chat = async (phone = ana) => (await db.waChat.upsert({ where: { account_phone: { account: "account-1", phone } }, create: { account: "account-1", phone, inboundAt: new Date() }, update: {} })).id
  const held = <T>(id: number, work: (tx: Tx) => Promise<T>) => db.$transaction(async tx => { await lockChat(tx, id); return work(tx) }, { timeout: 20_000, maxWait: 15_000 })
  const invite = (id: number, lines = [line("a")], now = Date.now()) => held(id, tx => openSession(tx, id, lines, now))
  const row = (id: string) => db.waStoreSession.findUniqueOrThrow({ where: { id } })
  /** Items on their way back, as the store will do it. */
  const back = (chatId: number, id: string, browser: string, key: string, content = "1 x-tudo", now = Date.now()) => held(chatId, async tx => { const s = await lockSession(tx, id, browser); return s && returnSession(tx, s, { key, content, lines: [line("b")] }, now) })
  const online = async (id: string) => (await db.onlineOrder.create({ data: { id, tokenHash: "t-" + id, digest: "", code: "ABCDE", state: "rejected", startedInWhatsApp: true, orderType: "Pickup", details: {}, totalCents: 100, menuVersion: 1, storeVersion: 1, promisedAt: new Date(), deadline: new Date() } })).id
  const send = (chatId: number, id: string, browser: string, onlineId: string, now = Date.now()) => held(chatId, async tx => { const s = await lockSession(tx, id, browser); return s && submitSession(tx, s, onlineId, now) })

  await t.test("many browsers at once have one winner, which can ask again", async () => {
    const id = await chat(), made = await invite(id), browsers = Array.from({ length: 8 }, browserSecret)
    const won = await Promise.all(browsers.map(b => claimSession(made.token, b)))
    assert.equal(won.filter(Boolean).length, 1)
    const winner = browsers[won.findIndex(Boolean)], other = browsers.find(b => b !== winner)!
    assert.equal((await claimSession(made.token, winner))?.id, made.id)
    assert.equal((await claimedBy(winner))?.id, made.id)
    assert.equal(await claimSession(made.token, other), null)
    assert.equal(await claimedBy(other), null)
    assert.equal(await claimSession(browserSecret(), winner), null)
    // Neither secret is in the database.
    const kept = JSON.stringify(await row(made.id))
    assert.ok(!kept.includes(made.token) && !kept.includes(winner))
  })

  await t.test("another invitation ends the one before, for its browser too", async () => {
    const id = await chat(), first = await invite(id), browser = browserSecret()
    assert.ok(await claimSession(first.token, browser))
    const second = await invite(id)
    assert.equal(await claimedBy(browser), null)
    assert.equal(await claimSession(first.token, browser), null)
    assert.equal(await back(id, first.id, browser, "k"), null)
    const old = await row(first.id)
    assert.deepEqual([old.state, old.browserHash, old.cart], ["revoked", null, null])
    assert.ok(await claimSession(second.token, browser))
    // Asked for at the same time, one is left open.
    await Promise.all(Array.from({ length: 5 }, () => invite(id)))
    assert.equal(await db.waStoreSession.count({ where: { chatId: id, state: { in: ["invited", "claimed"] } } }), 1)
    await assert.rejects(db.waStoreSession.create({ data: { id: "outra", chatId: id, tokenHash: "outra", cartRevision: "", expiresAt: new Date(Date.now() + 60_000) } }), /Unique constraint/)
  })

  await t.test("it lives two hours at most, whatever happens meanwhile", async () => {
    const id = await chat(), now = Date.now(), made = await invite(id, undefined, now), browser = browserSecret()
    assert.equal(+(await row(made.id)).expiresAt, now + 2 * 3_600_000)
    assert.equal(await claimSession(made.token, browser, now + sessionLife), null)
    assert.ok(await claimSession(made.token, browser, now + sessionLife - 1000))
    assert.equal(await claimedBy(browser, now + sessionLife), null)
    assert.equal(await back(id, made.id, browser, "k", undefined, now + sessionLife), null)
    assert.equal(await send(id, made.id, browser, await online("tarde"), now + sessionLife), null)
    await assert.rejects(db.waStoreSession.update({ where: { id: made.id }, data: { expiresAt: new Date(now + sessionLife + 1000) } }))
    await expireSessions(now + sessionLife - 1000); assert.equal((await row(made.id)).state, "claimed")
    await expireSessions(now + sessionLife)
    const ended = await row(made.id)
    assert.deepEqual([ended.state, ended.browserHash, ended.cart], ["expired", null, null])
    assert.equal(await claimSession(made.token, browser, now), null)
  })

  await t.test("a return is kept once, with what is left to do", async () => {
    const id = await chat(), made = await invite(id), browser = browserSecret(); await claimSession(made.token, browser)
    assert.equal(await back(id, made.id, browserSecret(), "k"), null)
    const all = await Promise.all(Array.from({ length: 5 }, () => back(id, made.id, browser, "k")))
    assert.deepEqual(all.toSorted(), ["repeated", "repeated", "repeated", "repeated", "returned"])
    assert.equal(await back(id, made.id, browser, "k", "2 x-tudo"), null)
    assert.equal(await back(id, made.id, browser, "outra"), null)
    assert.equal(await send(id, made.id, browser, await online("depois")), null)
    const saved = await row(made.id)
    assert.equal(saved.state, "returned"); assert.ok(saved.continueAt); assert.deepEqual(saved.returned, [line("b")])
    // It is over, so it neither expires nor is taken back by the next invitation.
    await expireSessions(Date.now() + sessionLife); await invite(id)
    assert.equal((await row(made.id)).state, "returned")
  })

  await t.test("the return and the store at once have one result", async () => {
    const id = await chat()
    for (let i = 0; i < 5; i++) {
      const made = await invite(id), browser = browserSecret(), order = await online("junto-" + i); await claimSession(made.token, browser)
      const both = await Promise.all([back(id, made.id, browser, "k"), send(id, made.id, browser, order)])
      assert.equal(both.filter(Boolean).length, 1)
      const saved = await row(made.id)
      if (both[1]) { assert.equal(saved.onlineId, order); assert.equal(await send(id, made.id, browser, order), "repeated"); assert.equal(await send(id, made.id, browser, "outro"), null) }
      else assert.equal(saved.onlineId, null)
    }
  })

  await t.test("a change of the items is noticed, and their order is not a change", () => {
    const a = line("a", { changes: { "-Cebola": "remove", "+Bacon": "1" } }), b = line("b", { quantity: 2 })
    assert.equal(cartRevision([a, b]), cartRevision([{ ...b, id: "z" }, { ...a, changes: { "+Bacon": "1", "-Cebola": "remove" } }]))
    for (const other of [[a], [a, { ...b, quantity: 3 }], [a, { ...b, notes: "bem passado" }], [{ ...a, changes: {} }, b]]) assert.notEqual(cartRevision([a, b]), cartRevision(other))
  })

  await t.test("an order started in WhatsApp is one of the store", async () => {
    for (const other of [{ whatsapp: true }, { totem: true }]) await assert.rejects(db.onlineOrder.update({ where: { id: "depois" }, data: other }))
    assert.equal((await db.onlineOrder.create({ data: { id: "comum", tokenHash: "comum", digest: "", code: "ABCDE", state: "rejected", orderType: "Pickup", details: {}, totalCents: 100, menuVersion: 1, storeVersion: 1, promisedAt: new Date(), deadline: new Date() } })).startedInWhatsApp, false)
  })

  await t.test("erasing a conversation takes its invitations and leaves the orders", async () => {
    const orders = await db.onlineOrder.count(), id = await chat(rui), made = await invite(id), browser = browserSecret(), order = await online("fica"); await claimSession(made.token, browser)
    assert.equal(await send(id, made.id, browser, order), "submitted")
    // Whoever refused AI keeps a bare row, and nothing else.
    await db.waChat.update({ where: { id }, data: { withdrawnAt: new Date() } })
    const open = await invite(id)
    await db.$transaction(tx => eraseChats(tx, [id]))
    assert.equal(await db.waStoreSession.count({ where: { chatId: id } }), 0)
    assert.equal(await claimSession(open.token, browser), null)
    assert.ok(await db.waChat.findUnique({ where: { id } }))
    assert.equal((await db.onlineOrder.findUniqueOrThrow({ where: { id: order } })).startedInWhatsApp, true)
    // An anonymized customer, by the number.
    await invite(id); await db.$transaction(tx => eraseWhatsapp(tx, [rui], []))
    assert.equal(await db.waStoreSession.count({ where: { chatId: id } }), 0)
    // The days the owner chose.
    await forgetConversations(30, Date.now() + 29 * 86_400_000); assert.ok(await db.waStoreSession.count())
    await forgetConversations(30, Date.now() + 31 * 86_400_000); assert.equal(await db.waStoreSession.count(), 0)
    assert.equal(await db.onlineOrder.count(), orders + 1)
  })

  await t.test("a contact nobody answers has no invitation", async () => {
    const id = await chat(), made = await invite(id), browser = browserSecret(); await claimSession(made.token, browser)
    await command({ action: "mute", chatId: id, version: (await w.chat()).version }, { actor: audit.actor, assign: true }, w.config)
    assert.equal(await claimedBy(browser), null)
    assert.equal(await db.waStoreSession.count({ where: { chatId: id, cart: { not: Prisma.DbNull } } }), 0)
  })
})
