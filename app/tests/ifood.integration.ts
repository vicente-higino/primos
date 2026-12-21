import assert from "node:assert/strict"
import test from "node:test"
import { db } from "../server/db.ts"
import { drawer, recordCash } from "../server/cash.ts"
import { dispatch, manageCourier } from "../server/delivery.ts"
import { createApp } from "../server/http/app.ts"
import { accept, cancel, inbox, summary } from "../server/ifood/intake.ts"
import { customerCancels, example, place, repeat, setOffline, simulator } from "../server/ifood/simulator.ts"
import { sync } from "../server/ifood/worker.ts"
import { manage, roleByName } from "../server/manager.ts"
import { currentMenu } from "../server/menu.ts"
import { changeOrder, correctOrder, listOrders } from "../server/orders.ts"
import type { ExampleKind, ItemPick } from "../src/marketplace.ts"
import { audit, isolated, manager, setup } from "./operations.ts"

const none: ItemPick = { choices: {} }
const reason = { code: "item", label: "Item indisponível" }

test("simulated iFood orders", { skip: !isolated }, async t => {
  t.after(() => db.$disconnect())
  const secret = await setup()
  const menuVersion = (await currentMenu()).version
  const run = () => sync(simulator)
  const row = (id: string) => db.marketplaceOrder.findUniqueOrThrow({ where: { id }, include: { updates: { orderBy: { id: "asc" } }, order: { include: { delivery: true, payments: true } } } })
  const states = async (id: string) => (await row(id)).updates.map(u => u.kind + ":" + u.status)
  async function arrive(kind: ExampleKind) { const id = place(example(kind)); await run(); return id }
  const take = (id: string, picks = [none, none]) => accept(id, { menuVersion, picks }, audit)
  async function cook(orderId: string) {
    const order = (await listOrders()).find(o => o.id === orderId)!
    for (const { station } of [...order.stationTasks].sort((a, b) => Number(a.station === "Packing") - Number(b.station === "Packing")))
      for (const status of ["preparing", "ready"] as const) assert.ok("order" in await changeOrder(orderId, { station, status }, audit), station)
  }
  await manageCourier({ action: "add", name: "Beto" }, audit)
  const courier = await db.courier.findFirstOrThrow()
  async function step(orderId: string, body: object) {
    const { version } = await db.delivery.findUniqueOrThrow({ where: { orderId } })
    await dispatch({ orderId, version, ...body }, audit)
  }

  await t.test("repeated events create one waiting order and nothing in the kitchen", async () => {
    const before = await db.order.count()
    const id = await arrive("paid")
    repeat("PLACED", id)
    await run()
    assert.equal(await db.marketplaceOrder.count({ where: { id } }), 1)
    assert.equal(await db.marketplaceEvent.count({ where: { externalId: id } }), 2)
    assert.equal(await db.order.count(), before)
    assert.equal((await summary()).placed, 1)
    assert.deepEqual(await simulator.poll(), [])
  })

  await t.test("a paid delivery goes to iFood step by step and never enters the drawer", async () => {
    const id = (await db.marketplaceOrder.findFirstOrThrow({ where: { state: "placed" } })).id
    const results = await Promise.allSettled([take(id), take(id)])
    assert.equal(results.filter(r => r.status === "fulfilled").length, 1, "accepted once")
    const saved = await row(id)
    const { totalCents } = saved.details as { totalCents: number }
    assert.equal(saved.order!.total.toNumber(), totalCents / 100)
    assert.equal(saved.order!.onlinePaid, true)
    assert.ok(saved.order!.delivery!.localizer)
    assert.equal(await db.order.count({ where: { source: "iFood", marketplace: { id } } }), 1)
    await run()
    assert.deepEqual(await states(id), ["confirm:sent"])
    const orderId = saved.orderId!
    const listed = (await listOrders()).find(o => o.id === orderId)!
    assert.equal(listed.paid, true)
    assert.equal(listed.marketplace?.displayId, saved.displayId)
    await assert.rejects(recordCash({ action: "pay", shiftId: 1, method: "pix", orderId }, manager, audit.deviceId), /pago no iFood/)
    await cook(orderId)
    // The internet drops: the courier still leaves, and both updates wait in order.
    setOffline(true)
    await step(orderId, { action: "assign", courierId: courier.id })
    await step(orderId, { action: "depart" })
    await run()
    assert.deepEqual(await states(id), ["confirm:sent", "ready:pending", "dispatch:pending"])
    setOffline(false)
    await run()
    assert.deepEqual(await states(id), ["confirm:sent", "ready:sent", "dispatch:sent"])
    // A return and a second departure must not dispatch twice.
    await step(orderId, { action: "fail", reason: "Ausente" })
    await step(orderId, { action: "return", reason: "Voltou" })
    await step(orderId, { action: "assign", courierId: courier.id })
    await step(orderId, { action: "depart" })
    await step(orderId, { action: "deliver" })
    await run()
    assert.equal((await states(id)).length, 3)
    const done = await row(id)
    assert.equal(done.order!.status, "completed")
    assert.equal(done.order!.payments.length, 0)
    assert.equal((await drawer(manager))!.receipts.length, 0)
    assert.equal(done.issue, null)
  })

  await t.test("cash at the door collects iFood's discounted total", async () => {
    const id = await arrive("cash")
    await take(id)
    const { order, details } = await row(id)
    const total = (details as { totalCents: number }).totalCents / 100
    assert.equal(order!.delivery!.collection, "cash")
    assert.equal(order!.delivery!.tendered!.toNumber(), 100)
    await cook(order!.id)
    await step(order!.id, { action: "assign", courierId: courier.id })
    await step(order!.id, { action: "depart" })
    await step(order!.id, { action: "deliver", tendered: "100" })
    await recordCash({ action: "settle", shiftId: 1, courierId: courier.id, orders: [{ orderId: order!.id, revision: 0 }] }, manager, audit.deviceId)
    assert.equal((await drawer(manager))!.totals.cash, total)
  })

  await t.test("an unknown item waits for a product, and the choice is remembered", async () => {
    const id = await arrive("unknown")
    await assert.rejects(take(id), /Escolha o produto/)
    assert.equal((await row(id)).state, "placed")
    const product = (await currentMenu()).items.find(i => i.name === "X-tudo")!
    await assert.rejects(accept(id, { menuVersion: menuVersion + 1, picks: [none] }, audit), { constructor: (await import("../server/menu.ts")).MenuConflict })
    await take(id, [{ productId: product.id, choices: {} }])
    const line = await db.orderLine.findFirstOrThrow({ where: { order: { marketplace: { id } } } })
    assert.equal(line.name, "X-tudo")
    assert.match(line.notes!, /Molho verde/)
    await take(await arrive("unknown"))
  })

  await t.test("staff cancel with a reason; local edits and plain cancels are refused", async () => {
    const id = await arrive("pickup")
    await take(id)
    const { order } = await row(id)
    const base = { orderId: order!.id, reason: "teste", revision: 0, status: "new", paymentId: null, deliveryVersion: null }
    await assert.rejects(correctOrder({ ...base, action: "cancel" }, audit, true), /tela iFood/)
    await assert.rejects(correctOrder({ ...base, action: "edit", details: { customer: "X", phone: "", method: null } }, audit, true), /não mudam/)
    await cancel(id, reason, audit)
    assert.equal((await row(id)).state, "canceling")
    await run()
    await run()
    const after = await row(id)
    assert.equal(after.state, "canceled")
    assert.ok(after.order!.canceledAt)
    assert.deepEqual(await states(id), ["confirm:sent", "cancel:sent"])
    assert.equal(after.issue, null)
    assert.equal(await db.stockReservation.count({ where: { orderId: order!.id } }), 0)
  })

  await t.test("refusing a waiting order tells iFood and creates nothing", async () => {
    const id = await arrive("pickup")
    await cancel(id, reason, audit)
    await run()
    await run()
    const after = await row(id)
    assert.equal(after.state, "canceled")
    assert.equal(after.orderId, null)
    await assert.rejects(take(id), /já foi tratado/)
  })

  await t.test("a customer cancellation stops the kitchen, or asks staff once the courier has left", async () => {
    const early = await arrive("paid")
    await take(early)
    customerCancels(early)
    await run()
    assert.ok((await row(early)).order!.canceledAt)

    const late = await arrive("paid")
    await take(late)
    const orderId = (await row(late)).orderId!
    await cook(orderId)
    await step(orderId, { action: "assign", courierId: courier.id })
    await step(orderId, { action: "depart" })
    await run()
    customerCancels(late)
    await run()
    const open = await row(late)
    assert.equal(open.state, "canceled")
    assert.equal(open.order!.canceledAt, null)
    assert.match(open.issue!, /Resolva a entrega/)
    await step(orderId, { action: "fail", reason: "Cancelado" })
    await step(orderId, { action: "return", reason: "Voltou" })
    const { version } = await db.delivery.findUniqueOrThrow({ where: { orderId } })
    await correctOrder({ orderId, action: "cancel", reason: "Cancelado no iFood", revision: 0, status: "ready", paymentId: null, deliveryVersion: version }, audit, true)
    const closed = await row(late)
    assert.ok(closed.order!.canceledAt)
    assert.equal(closed.issue, null)
  })

  await t.test("an order nobody accepts expires and cannot be taken", async () => {
    const id = place({ ...example("pickup"), deadline: new Date(Date.now() - 1000).toISOString() }, Date.now() + 200)
    await run()
    await assert.rejects(take(id), /prazo/)
    await new Promise(resolve => setTimeout(resolve, 250))
    await run()
    assert.equal((await row(id)).state, "canceled")
  })

  await t.test("a refused confirmation and unreadable details reach staff", async () => {
    const id = await arrive("pickup")
    await take(id)
    customerCancels(id)
    await sync(simulator, false)
    assert.deepEqual(await states(id), ["confirm:failed"])
    assert.match((await row(id)).issue!, /recusou a confirmação/)
    await run()
    assert.equal((await row(id)).issue, null)

    const bad = place({ displayId: "1" })
    await run()
    const saved = await row(bad)
    assert.equal(saved.state, "unreadable")
    assert.ok((await inbox({ online: true, simulatedOffline: false })).orders.some(o => o.id === bad && o.issue))
  })

  await t.test("routes are demo-only and check permissions", async () => {
    const make = (demo: boolean) => createApp({ demo, tls: true, pairingCode: "12345678", checkDatabase: async () => {} })
    const app = make(true)
    async function login(name: string, password: string) {
      const { deviceToken, token } = await (await app.request("/api/session", { method: "POST", body: JSON.stringify({ login: name, secret: password }) })).json()
      return { authorization: "Bearer " + deviceToken, "x-staff-session": token }
    }
    const headers = await login(manager.login, secret)
    const post = (body: unknown, as = headers) => app.request("/api/ifood", { method: "POST", headers: as, body: JSON.stringify(body) })
    const cookAccount = await manage({ action: "add", login: "cook", roleId: await roleByName("Cozinha") }, "terminal")
    const cookHeaders = await login("cook", cookAccount.secret!)
    assert.equal((await app.request("/api/ifood", { headers: cookHeaders })).status, 403)
    assert.equal((await post({ action: "example", kind: "paid" }, cookHeaders)).status, 403)
    assert.equal((await make(false).request("/api/ifood", { headers })).status, 404)
    assert.equal((await post({ action: "example", kind: "other" })).status, 400)
    assert.equal((await post({ action: "example", kind: "pickup" })).status, 200)
    const { orders } = await (await app.request("/api/ifood", { headers })).json()
    const { id } = orders.find((o: { state: string }) => o.state === "placed")
    assert.equal((await post({ action: "cancel", id, code: "invented" })).status, 400)
    assert.equal((await post({ action: "accept", id, menuVersion: 999, picks: [] })).status, 409)
    assert.equal((await post({ action: "accept", id, menuVersion, picks: [] })).status, 200)
    assert.equal((await post({ action: "accept", id, menuVersion, picks: [] })).status, 409)
    const queue = await (await app.request("/api/queue", { headers })).json()
    assert.equal(queue.marketplace.placed, 0)
    const kitchen = await (await app.request("/api/queue", { headers: cookHeaders })).json()
    assert.equal(kitchen.marketplace, undefined)
    assert.ok(kitchen.orders.every((o: { onlinePaid?: boolean; customer: string }) => o.onlinePaid === undefined && !o.customer))
  })
})
