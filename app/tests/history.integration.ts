import assert from "node:assert/strict"
import test from "node:test"
import { db } from "../server/db.ts"
import { changeOrder, customerOrders, listOrders, ordersOnDay, saveOrder, searchOrders, serviceDay } from "../server/orders.ts"
import { serviceDate } from "../src/orderQueue.ts"
import { audit, checkout, isolated, sale, setup } from "./operations.ts"

const ids = (orders: { id: string }[]) => new Set(orders.map(o => o.id))

test("The live list keeps open orders and this service day; older days load on request", { skip: !isolated }, async () => {
  try {
    await setup()
    // The service day turns at 05:00 São Paulo (08:00 UTC).
    assert.deepEqual(await serviceDay(new Date("2026-12-20T07:59:00Z")),
      { start: new Date("2026-12-19T08:00:00Z"), end: new Date("2026-12-20T08:00:00Z") })
    assert.deepEqual((await serviceDay(new Date("2026-12-20T08:00:00Z"))).start, new Date("2026-12-20T08:00:00Z"))

    const old = new Date(Date.now() - 2 * 86_400_000)
    const backdate = (id: string) => Promise.all([
      db.order.update({ where: { id }, data: { createdAt: old } }),
      db.orderEvent.updateMany({ where: { orderId: id }, data: { changedAt: old } }),
    ])
    // Completed two days ago and paid in the drawer that is still open.
    const paid = await checkout()
    await backdate(paid.id)
    // Still open after two days.
    const open = await saveOrder(await sale(), audit, false)
    await backdate(open.id)
    assert.ok("order" in await changeOrder(open.id, { station: "Grill", status: "preparing" }, audit))
    // Canceled two days ago, and one placed two days ago but canceled now.
    const canceled = await saveOrder(await sale(), audit, false)
    await backdate(canceled.id)
    await db.order.update({ where: { id: canceled.id }, data: { canceledAt: old } })
    const lateCancel = await saveOrder(await sale(), audit, false)
    await backdate(lateCancel.id)
    await db.order.update({ where: { id: lateCancel.id }, data: { canceledAt: new Date() } })
    // Completed today.
    const today = await checkout()
    // Ready and waiting: the live list carries when it became ready.
    const waiting = await saveOrder(await sale(), audit, false)
    for (const { station } of waiting.stationTasks)
      for (const status of ["preparing", "ready"] as const) assert.ok("order" in await changeOrder(waiting.id, { station, status }, audit))
    const listed = await listOrders()
    const preparingAt = listed.find(o => o.id === open.id)?.preparingAt
    assert.ok(preparingAt && Math.abs(Date.parse(preparingAt) - Date.now()) < 60_000, "preparation started today despite an older order")
    assert.equal(listed.find(o => o.id === waiting.id)?.preparingAt, undefined)
    const readyAt = listed.find(o => o.id === waiting.id)?.readyAt
    assert.ok(readyAt && Math.abs(Date.parse(readyAt) - Date.now()) < 60_000, "ready time of a waiting order")
    assert.ok(listed.find(o => o.id === today.id)?.readyAt, "ready time kept once completed")
    assert.equal(listed.find(o => o.id === open.id)?.readyAt, undefined, "no ready time before it is ready")

    let live = ids(await listOrders())
    assert.ok(live.has(open.id), "open order from an earlier day")
    assert.ok(live.has(today.id), "closed today")
    assert.ok(live.has(lateCancel.id), "canceled today")
    assert.ok(live.has(paid.id), "paid in the open drawer")
    assert.ok(!live.has(canceled.id), "canceled on an earlier day")

    await db.cashShift.updateMany({ data: { closedAt: new Date(), closedBy: audit.actor, counted: 100, expected: 100 } })
    live = ids(await listOrders())
    assert.ok(!live.has(paid.id), "earlier day once its drawer is closed")

    const day = await ordersOnDay(serviceDate(old.getTime()))
    const earlier = ids(day.orders)
    assert.ok(earlier.has(paid.id) && earlier.has(canceled.id) && earlier.has(lateCancel.id))
    assert.ok(!earlier.has(open.id), "open orders stay out of the day history")
    assert.equal(day.more, false)
    assert.equal(day.orders.find(o => o.id === paid.id)?.receipt?.method, "pix")

    // Search reaches every day, ignores accents and case, and leaves open orders out.
    await db.order.update({ where: { id: paid.id }, data: { customer: "José Conceição", contactPhone: "(21) 97777-0042" } })
    await db.order.update({ where: { id: open.id }, data: { customer: "José Aberto" } })
    for (const query of ["jose conc", "CONCEIÇÃO", "#" + paid.number, "97777-0042", "21 97777"])
      assert.deepEqual([...ids((await searchOrders(query)).orders)], [paid.id], query)
    assert.deepEqual((await searchOrders("jose", true)).orders, [], "delivery screens see deliveries only")
    assert.deepEqual((await searchOrders("%")).orders, [], "wildcards are plain text")

    const customer = await db.customer.create({ data: { name: "Cliente Teste", searchName: "cliente teste", phone: "11900000000", addresses: [], actor: audit.actor } })
    await db.order.update({ where: { id: paid.id }, data: { customerId: customer.id } })
    assert.deepEqual([...ids(await customerOrders(customer.id))], [paid.id])
    assert.deepEqual(await customerOrders(customer.id, true), [])
  } finally {
    await db.$disconnect()
  }
})
