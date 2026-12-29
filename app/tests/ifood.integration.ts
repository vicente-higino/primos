import assert from "node:assert/strict"
import test from "node:test"
import { db } from "../server/db.ts"
import { drawer, recordCash } from "../server/cash.ts"
import { dispatch, manageCourier } from "../server/delivery.ts"
import { createApp } from "../server/http/app.ts"
import { accept, answer, cancel, dismiss, inbox, redo, release, releaseDue, summary } from "../server/ifood/intake.ts"
import { customerCancels, customerChanges, example, openDispute, place, refuseCancel, repeat, setOffline, simulator } from "../server/ifood/simulator.ts"
import { sync } from "../server/ifood/worker.ts"
import { manage, roleByName } from "../server/manager.ts"
import { currentMenu } from "../server/menu.ts"
import { changeOrder, correctOrder, listOrders, stationQueue } from "../server/orders.ts"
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
  const take = (id: string, picks = [none, none], revision = 0) => accept(id, { menuVersion, picks, revision }, audit)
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
    const product = (await currentMenu()).items.find(i => i.name === "Batata pequena 145g")!
    await assert.rejects(accept(id, { menuVersion: menuVersion + 1, revision: 0, picks: [none] }, audit), { constructor: (await import("../server/menu.ts")).MenuConflict })
    await take(id, [{ productId: product.id, choices: {} }])
    const line = await db.orderLine.findFirstOrThrow({ where: { order: { marketplace: { id } } } })
    assert.equal(line.name, "Batata pequena 145g")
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

  const printed = (orderId: string) => db.printJob.findMany({ where: { orderId }, select: { kind: true, status: true } })

  await t.test("a refused cancellation returns the order to staff, who make it again or ask again", async () => {
    const id = await arrive("pickup")
    await take(id)
    const first = (await row(id)).orderId!
    refuseCancel(true)
    await cancel(id, reason, audit)
    await run()
    await run()
    const kept = await row(id)
    assert.equal(kept.state, "reopened")
    assert.match(kept.issue!, /recusou o cancelamento/)
    assert.deepEqual(await states(id), ["confirm:sent", "cancel:failed"])
    await assert.rejects(dismiss(id), /Resolva o pedido/)
    // The acceptance deadline belongs to new orders only.
    await db.marketplaceOrder.update({ where: { id }, data: { deadline: new Date(Date.now() - 1000) } })
    await take(id)
    const again = await row(id)
    assert.equal(again.state, "accepted")
    assert.equal(again.issue, null)
    assert.notEqual(again.orderId, first)
    assert.ok((await db.order.findUniqueOrThrow({ where: { id: first } })).canceledAt)
    assert.equal(await db.stockReservation.count({ where: { orderId: first } }), 0)
    assert.deepEqual(await states(id), ["confirm:sent", "cancel:failed"], "iFood is not asked to confirm twice")
    await cancel(id, reason, audit)
    await run()
    await run()
    assert.equal((await row(id)).state, "canceled")
    assert.deepEqual(await states(id), ["confirm:sent", "cancel:failed", "cancel:sent"])

    // Refusing an order nobody accepted leaves it waiting, still under its deadline.
    const waiting = await arrive("pickup")
    refuseCancel(true)
    await cancel(waiting, reason, audit)
    await run()
    await run()
    assert.equal((await row(waiting)).state, "placed")
    await take(waiting)
    assert.deepEqual((await states(waiting)).sort(), ["cancel:failed", "confirm:pending"])
  })

  await t.test("staff answer a customer's cancellation request once, and iFood's result decides", async () => {
    const id = await arrive("paid")
    assert.equal(openDispute(id), undefined, "only confirmed orders")
    await take(id)
    await run()
    const kept = openDispute(id)!
    repeat("DISPUTE", id, { id: kept, kind: "cancel", message: "Pedi por engano.", deadline: new Date(Date.now() + 60_000).toISOString(), cancelsOnTimeout: true })
    await run()
    assert.equal(await db.marketplaceDispute.count({ where: { externalId: id } }), 1)
    assert.equal((await summary()).disputes, 1)
    const answers = await Promise.allSettled([answer(kept, false, audit), answer(kept, true, audit)])
    assert.equal(answers.filter(a => a.status === "fulfilled").length, 1)
    // Whichever answer won is the only one sent.
    assert.equal(await db.marketplaceUpdate.count({ where: { externalId: id, ref: kept } }), 1)
    await run()
    await run()
    const accepted = answers[1].status === "fulfilled"
    assert.equal((await row(id)).state, accepted ? "canceled" : "accepted")
    assert.equal((await db.marketplaceDispute.findUniqueOrThrow({ where: { id: kept } })).state, accepted ? "accepted" : "rejected")

    const other = await arrive("paid")
    await take(other)
    await run()
    const dispute = openDispute(other)!
    await run()
    // Offline, the kitchen keeps working: nothing is canceled until iFood confirms.
    setOffline(true)
    await answer(dispute, true, audit)
    await run()
    assert.equal((await row(other)).order!.canceledAt, null)
    setOffline(false)
    await run()
    await run()
    const closed = await row(other)
    assert.equal(closed.state, "canceled")
    assert.ok(closed.order!.canceledAt)
    assert.equal((await summary()).disputes, 0)
  })

  await t.test("without an answer iFood applies its own decision", async () => {
    for (const cancels of [true, false]) {
      const id = await arrive("paid")
      await take(id)
      await run()
      const dispute = openDispute(id, cancels, Date.now() + 300)!
      await run()
      await new Promise(resolve => setTimeout(resolve, 350))
      await assert.rejects(answer(dispute, false, audit), /já respondido ou encerrado/)
      await run()
      assert.equal((await row(id)).state, cancels ? "canceled" : "accepted")
      assert.equal(!!(await row(id)).order!.canceledAt, cancels)
      assert.equal((await db.marketplaceDispute.findUniqueOrThrow({ where: { id: dispute } })).state, cancels ? "accepted" : "rejected")
    }
    const odd = await arrive("pickup")
    await take(odd)
    repeat("DISPUTE", odd, { id: "partial", kind: "refund" })
    await run()
    assert.match((await row(odd)).issue!, /Gestor de Pedidos/)
    await dismiss(odd)
  })

  await t.test("a change before acceptance must be read again; one after it waits for staff", async () => {
    const id = await arrive("paid")
    customerChanges(id)
    await run()
    assert.match((await row(id)).issue!, /Alterado no iFood · Itens, Valor/)
    await assert.rejects(take(id), /Confira o pedido novamente/)
    await take(id, undefined, 1)
    const first = await row(id)
    assert.equal(first.issue, null)
    assert.equal(first.order!.total.toNumber(), (first.details as { totalCents: number }).totalCents / 100)

    customerChanges(id)
    await run()
    const changed = await row(id)
    assert.equal(changed.state, "accepted")
    assert.equal(changed.changed, true)
    assert.equal(changed.orderId, first.orderId, "the kitchen keeps its order")
    repeat("CHANGED", id)
    await run()
    assert.equal((await row(id)).revision, 2, "the same change counts once")
    await redo(id, audit)
    assert.equal((await row(id)).state, "reopened")
    await assert.rejects(redo(id, audit), /já foi tratado/)
    await take(id, undefined, 2)
    const second = await row(id)
    assert.notEqual(second.orderId, first.orderId)
    assert.equal(second.order!.total.toNumber(), (second.details as { totalCents: number }).totalCents / 100)
    assert.ok((await db.order.findUniqueOrThrow({ where: { id: first.orderId! } })).canceledAt)
    assert.ok(!(await states(id)).some(s => s.startsWith("cancel")), "iFood never hears of the local restart")

    // Once the courier has left the local order stays; staff can only acknowledge the change.
    await cook(second.orderId!)
    await step(second.orderId!, { action: "assign", courierId: courier.id })
    await step(second.orderId!, { action: "depart" })
    await run()
    customerChanges(id)
    await run()
    await assert.rejects(redo(id, audit), /não permite/)
    assert.equal((await row(id)).state, "accepted")
    await dismiss(id)
    assert.equal((await row(id)).changed, false)
    await step(second.orderId!, { action: "deliver" })
  })

  await t.test("a scheduled order reaches the kitchen only at its time", async () => {
    const id = await arrive("scheduled")
    await take(id)
    await run()
    assert.deepEqual(await states(id), ["confirm:sent"], "iFood is confirmed at once")
    const { order } = await row(id)
    const orderId = order!.id
    const held = order!.heldUntil!
    assert.ok(held.getTime() > Date.now() + 60 * 60_000 && held < order!.promisedAt)
    const seen = async () => (await stationQueue("Grill")).some(o => o.id === orderId)
    assert.equal(await seen(), false)
    assert.deepEqual(await printed(orderId), [])
    assert.ok((await listOrders()).find(o => o.id === orderId)!.heldUntil)
    const early = await changeOrder(orderId, { station: "Grill", status: "preparing" }, audit)
    assert.ok("error" in early && /agendado/.test(early.error))
    assert.equal(await releaseDue(new Date(held.getTime() - 1000)), false)
    assert.equal(await releaseDue(held), true)
    assert.equal(await releaseDue(held), false)
    assert.equal(await seen(), true)
    const jobs = await printed(orderId)
    assert.ok(jobs.length && jobs.every(j => j.kind === "kitchen"))
    await cook(orderId)

    // Released by hand, once.
    const soon = await arrive("scheduled")
    await take(soon)
    const soonId = (await row(soon)).orderId!
    const taps = await Promise.all([release(soonId, audit), release(soonId, audit)])
    assert.deepEqual(taps.sort(), [false, true])
    assert.equal((await printed(soonId)).length, jobs.length)

    // Canceled while held: never released and nothing printed.
    const gone = await arrive("scheduled")
    await take(gone)
    await run()
    customerCancels(gone)
    await run()
    const goneOrder = (await row(gone)).order!
    assert.ok(goneOrder.canceledAt)
    assert.equal(await releaseDue(new Date(Date.now() + 24 * 3_600_000)), false)
    assert.deepEqual(await printed(goneOrder.id), [])
  })

  await t.test("routes are demo-only and check permissions", async () => {
    const make = (demo: boolean) => createApp({ demo, tls: true, checkDatabase: async () => {} })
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
    assert.equal((await post({ action: "accept", id, menuVersion: 999, revision: 0, picks: [] })).status, 409)
    assert.equal((await post({ action: "accept", id, menuVersion, picks: [] })).status, 400)
    assert.equal((await post({ action: "accept", id, menuVersion, revision: 0, picks: [] })).status, 200)
    assert.equal((await post({ action: "accept", id, menuVersion, revision: 0, picks: [] })).status, 409)
    // A role that sells but cannot cancel may neither answer a cancellation request nor redo an order.
    const seller = await manage({ action: "add", login: "seller", roleId: await roleByName("Atendente") }, "terminal")
    const sellerHeaders = await login("seller", seller.secret!)
    for (const body of [{ action: "answer", id: "x", accept: false }, { action: "redo", id }]) {
      assert.equal((await post(body, cookHeaders)).status, 403)
      assert.equal((await post(body, sellerHeaders)).status, 403)
      assert.equal((await post(body)).status, 409)
    }
    assert.equal((await post({ action: "release", id: "x" })).status, 409)
    const queue = await (await app.request("/api/queue", { headers })).json()
    assert.equal(queue.marketplace.placed, 0)
    const kitchen = await (await app.request("/api/queue", { headers: cookHeaders })).json()
    assert.equal(kitchen.marketplace, undefined)
    assert.ok(kitchen.orders.every((o: { onlinePaid?: boolean; customer: string }) => o.onlinePaid === undefined && !o.customer))
  })
})
