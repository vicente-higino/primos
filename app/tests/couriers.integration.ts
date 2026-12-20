import assert from "node:assert/strict"
import test from "node:test"
import { audit, isolated, manager, sale, setup } from "./operations.ts"
import { db } from "../server/db.ts"
import { changeOrder, saveOrder } from "../server/orders.ts"
import { dispatch, manageCourier } from "../server/delivery.ts"
import { accessFrom } from "../src/permissions.ts"
import type { DeliveryInput } from "../src/delivery.ts"

const delivery: DeliveryInput = { phone: "(21) 97777-0002", address: "Rua Fictícia, 20", reference: "",
  fee: "5.00", minutes: 30, collection: "cash", tendered: "" }
const access = accessFrom(manager.permissions)

/** A packed cash delivery, ready for a courier. */
export async function packedDelivery(fields: Partial<DeliveryInput> = {}) {
  const order = await saveOrder({ ...await sale(), orderType: "Delivery" as const, source: "Phone" as const,
    customer: "Cliente Fictício", delivery: { ...delivery, ...fields } }, audit, false, access)
  for (const { station } of order.stationTasks)
    for (const status of ["preparing", "ready"] as const) assert.ok("order" in await changeOrder(order.id, { station, status }, audit))
  return order
}

export async function step(orderId: string, action: string, fields: Record<string, unknown> = {}) {
  const { version } = await db.delivery.findUniqueOrThrow({ where: { orderId } })
  await dispatch({ orderId, version, action, ...fields }, audit)
}

test("couriers can be renamed and archived only without open work", { skip: !isolated }, async () => {
  try {
    await setup()
    await manageCourier({ action: "add", name: "Ana Fictícia" }, audit)
    await manageCourier({ action: "add", name: "Beto Fictício" }, audit)
    const ana = await db.courier.findUniqueOrThrow({ where: { name: "Ana Fictícia" } })
    await assert.rejects(manageCourier({ action: "add", name: "Beto  Fictício" }, audit), /Já existe/)
    await assert.rejects(manageCourier({ action: "rename", courierId: ana.id, name: "Beto Fictício" }, audit), /Já existe/)
    await manageCourier({ action: "rename", courierId: ana.id, name: "Ana  Renomeada" }, audit)
    assert.equal((await db.courier.findUniqueOrThrow({ where: { id: ana.id } })).name, "Ana Renomeada")
    assert.equal((await db.managementEvent.findFirstOrThrow({ where: { action: "Motoboy renomeado" } })).detail, "Ana Fictícia → Ana Renomeada")

    // Delivered but unsettled work keeps the courier on the roster.
    const order = await packedDelivery()
    await step(order.id, "assign", { courierId: ana.id })
    await step(order.id, "depart")
    await step(order.id, "deliver", { tendered: String(order.total + 5) })
    await manageCourier({ action: "availability", courierId: ana.id, active: false }, audit)
    await assert.rejects(manageCourier({ action: "archive", courierId: ana.id, archived: true }, audit), /acerte/)
    await db.order.update({ where: { id: order.id }, data: { status: "completed" } })
    await manageCourier({ action: "archive", courierId: ana.id, archived: true }, audit)
    let row = await db.courier.findUniqueOrThrow({ where: { id: ana.id } })
    assert.ok(row.archivedAt)
    assert.equal(row.active, false)
    await assert.rejects(manageCourier({ action: "availability", courierId: ana.id, active: true }, audit), /Restaure/)
    await manageCourier({ action: "archive", courierId: ana.id, archived: false }, audit)
    row = await db.courier.findUniqueOrThrow({ where: { id: ana.id } })
    assert.equal(row.archivedAt, null)
    assert.equal(row.active, false)
    assert.equal(await db.managementEvent.count({ where: { action: { in: ["Motoboy arquivado", "Motoboy restaurado"] } } }), 2)
  } finally { await db.$disconnect() }
})

test("settling a courier records every delivered order at once, or none", { skip: !isolated }, async () => {
  try {
    await setup()
    const { recordCash } = await import("../server/cash.ts")
    await manageCourier({ action: "add", name: "Caio Fictício" }, audit)
    const caio = await db.courier.findUniqueOrThrow({ where: { name: "Caio Fictício" } })
    const cash = await packedDelivery({ tendered: "" })
    const pix = await packedDelivery({ collection: "pix" })
    const road = await packedDelivery()
    for (const order of [cash, pix, road]) {
      await step(order.id, "assign", { courierId: caio.id })
      await step(order.id, "depart")
    }
    await step(cash.id, "deliver", { tendered: String(cash.total + 10) })
    await step(pix.id, "deliver")
    const list = (ids: string[]) => ids.map(orderId => ({ orderId, revision: 0 }))

    // One order still on the road: refused, nothing recorded.
    await assert.rejects(recordCash({ action: "settle", shiftId: 1, courierId: caio.id, orders: list([cash.id, road.id]) }, manager, audit.deviceId))
    assert.equal(await db.payment.count({ where: { orderId: { in: [cash.id, pix.id, road.id] } } }), 0)
    // Wrong courier or a repeated order: refused.
    await assert.rejects(recordCash({ action: "settle", shiftId: 1, courierId: caio.id + 1, orders: list([cash.id]) }, manager, audit.deviceId), /mudou/)
    await assert.rejects(recordCash({ action: "settle", shiftId: 1, courierId: caio.id, orders: list([cash.id, cash.id]) }, manager, audit.deviceId), /inválido/)

    await recordCash({ action: "settle", shiftId: 1, courierId: caio.id, orders: list([cash.id, pix.id]) }, manager, audit.deviceId)
    const receipts = await db.payment.findMany({ where: { orderId: { in: [cash.id, pix.id] } }, orderBy: { id: "asc" } })
    assert.deepEqual(receipts.map(r => r.method), ["cash", "pix"])
    assert.equal(receipts[0].tendered.toNumber(), cash.total + 10)
    for (const order of [cash, pix]) assert.equal((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status, "completed")
    await assert.rejects(recordCash({ action: "settle", shiftId: 1, courierId: caio.id, orders: list([cash.id]) }, manager, audit.deviceId), /já pago/)
  } finally { await db.$disconnect() }
})

test("batch assignment and departure change every order or none", { skip: !isolated }, async () => {
  try {
    await setup()
    const { dispatchMany } = await import("../server/delivery.ts")
    await manageCourier({ action: "add", name: "Duda Fictícia" }, audit)
    const duda = await db.courier.findUniqueOrThrow({ where: { name: "Duda Fictícia" } })
    const [a, b] = [await packedDelivery(), await packedDelivery()]
    const versions = async () => Promise.all([a, b].map(async o => ({ orderId: o.id, version: (await db.delivery.findUniqueOrThrow({ where: { orderId: o.id } })).version })))
    const stale = (await versions()).map((o, i) => i ? { ...o, version: o.version + 1 } : o)
    await assert.rejects(dispatchMany({ step: "assign", courierId: duda.id, orders: stale }, audit), /alterada/)
    assert.equal(await db.delivery.count({ where: { courierId: duda.id } }), 0)
    await dispatchMany({ step: "assign", courierId: duda.id, orders: await versions() }, audit)
    await dispatchMany({ step: "depart", orders: await versions() }, audit)
    assert.deepEqual((await db.delivery.findMany({ where: { orderId: { in: [a.id, b.id] } } })).map(d => d.state), ["dispatched", "dispatched"])
    await assert.rejects(dispatchMany({ step: "depart", orders: [] }, audit), /Seleção/)
  } finally { await db.$disconnect() }
})

test("courier pay is copied at delivery and the change float is kept for cash orders only", { skip: !isolated }, async () => {
  try {
    await setup()
    await manageCourier({ action: "add", name: "Eva Fictícia" }, audit)
    const eva = await db.courier.findUniqueOrThrow({ where: { name: "Eva Fictícia" } })
    await assert.rejects(manageCourier({ action: "pay", courierId: eva.id, amount: "1000.01" }, audit), /1\.000/)
    await manageCourier({ action: "pay", courierId: eva.id, amount: "6.50" }, audit)
    const cash = await packedDelivery()
    const pix = await packedDelivery({ collection: "pix" })
    for (const order of [cash, pix]) await step(order.id, "assign", { courierId: eva.id })
    await assert.rejects(step(pix.id, "depart", { changeFloat: "10.00" }), /troco/)
    await step(cash.id, "depart", { changeFloat: "10.00" })
    await manageCourier({ action: "pay", courierId: eva.id, amount: "8.00" }, audit)
    await step(cash.id, "deliver", { tendered: String(cash.total) })
    const row = await db.delivery.findUniqueOrThrow({ where: { orderId: cash.id } })
    assert.equal(row.changeFloat?.toNumber(), 10)
    assert.equal(row.courierPay?.toNumber(), 8)
    await manageCourier({ action: "pay", courierId: eva.id, amount: "" }, audit)
    assert.equal((await db.courier.findUniqueOrThrow({ where: { id: eva.id } })).payPerDelivery, null)
    assert.equal(await db.managementEvent.count({ where: { action: "Pagamento por entrega" } }), 3)
  } finally { await db.$disconnect() }
})

test("a courier's own screen acts only on their deliveries and sees no other customers", { skip: !isolated }, async () => {
  try {
    await setup()
    const { courierView } = await import("../server/http/queue.ts")
    const { listOrders } = await import("../server/orders.ts")
    await manageCourier({ action: "add", name: "Fábio Fictício" }, audit)
    await manageCourier({ action: "add", name: "Gil Fictício" }, audit)
    const [fabio, gil] = await Promise.all(["Fábio Fictício", "Gil Fictício"].map(name => db.courier.findUniqueOrThrow({ where: { name } })))
    await assert.rejects(manageCourier({ action: "login", courierId: fabio.id, login: "ninguem" }, audit), /não encontrado/)
    await manageCourier({ action: "login", courierId: fabio.id, login: audit.actor }, audit)
    const mine = await packedDelivery()
    const other = await packedDelivery()
    await step(mine.id, "assign", { courierId: fabio.id })
    await step(other.id, "assign", { courierId: gil.id })
    const version = async (orderId: string) => (await db.delivery.findUniqueOrThrow({ where: { orderId } })).version
    // Departure stays with the dispatcher; another courier's order is refused.
    await assert.rejects(dispatch({ orderId: mine.id, version: await version(mine.id), action: "depart" }, audit, audit.actor), /não permitida/)
    await step(mine.id, "depart")
    await step(other.id, "depart")
    await assert.rejects(dispatch({ orderId: other.id, version: await version(other.id), action: "deliver", tendered: "999" }, audit, audit.actor), /outro motoboy/)
    await dispatch({ orderId: mine.id, version: await version(mine.id), action: "fail", reason: "Portão fechado" }, audit, audit.actor)
    assert.equal((await db.delivery.findUniqueOrThrow({ where: { orderId: mine.id } })).state, "failed")
    const view = courierView((await listOrders(false)).find(o => o.id === mine.id)!)
    assert.deepEqual([view.lines, view.stationTasks, view.delivery?.events, view.receipt, view.contactPhone], [[], [], [], undefined, undefined])
  } finally { await db.$disconnect() }
})
