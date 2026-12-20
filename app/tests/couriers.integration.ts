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
