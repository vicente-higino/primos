import assert from "node:assert/strict"
import test from "node:test"
import { randomUUID } from "node:crypto"
import { db } from "../server/db.ts"
import { dispatch, manageCourier } from "../server/delivery.ts"
import { currentMenu } from "../server/menu.ts"
import { changeOrder, correctOrder, listOrders, saveOrder, stationQueue } from "../server/orders.ts"
import type { Station } from "../src/domain.ts"
import { audit, isolated, sale, setup } from "./operations.ts"

test("packing only joins orders with two or more stations", { skip: !isolated }, async () => {
  try {
    await setup()
    const drink = (await currentMenu()).items.find(i => i.station === "Drinks" && !i.groups.length)!
    const both = async () => {
      const input = await sale()
      return { ...input, total: input.total + drink.base, lines: [...input.lines,
        { id: randomUUID(), name: drink.name, productId: drink.id, stations: ["Drinks" as const], quantity: 1, changes: {} }] }
    }
    const get = async (id: string) => (await listOrders()).find(o => o.id === id)!
    const tickets = async (id: string) => (await get(id)).stationTasks.map(t => t.station + ":" + t.status)
    const finish = async (id: string, station: Station, revision = 0) => {
      for (const status of ["preparing", "ready"] as const)
        assert.ok("order" in await changeOrder(id, { station, status }, audit, revision), station)
    }
    const edit = async (id: string, draft: Awaited<ReturnType<typeof sale>>) => {
      const row = await get(id)
      await correctOrder({ action: "edit", orderId: id, revision: row.revision, status: row.status, reason: "Teste",
        paymentId: null, deliveryVersion: row.delivery?.version ?? null }, audit, true, draft)
    }

    // One station: its Pronto finishes the order and prints the check slip.
    const single = await saveOrder(await sale(), audit, false)
    assert.deepEqual(await tickets(single.id), ["Grill:pending"])
    await finish(single.id, "Grill")
    assert.equal((await get(single.id)).status, "ready")
    const cooked = (await get(single.id)).stationTasks[0].readyAt!
    assert.ok(Math.abs(Date.parse(cooked) - Date.now()) < 60_000, "when the station finished")
    assert.equal(await db.printJob.count({ where: { orderId: single.id, kind: "packing" } }), 1)

    // A drink added afterwards brings packing in, with the whole order to gather.
    await edit(single.id, { ...await both(), lines: [...single.lines, (await both()).lines[1]] as never })
    assert.deepEqual(await tickets(single.id), ["Grill:ready", "Drinks:pending", "Packing:pending"])
    const gather = (await stationQueue("Packing")).find(o => o.id === single.id)!
    assert.equal(gather.lines.length, 2)
    // The grill's food keeps the time it was finished, and only the drink holds the order now.
    assert.equal(gather.stationTasks.find(t => t.station === "Grill")?.readyAt, cooked)
    assert.equal(gather.stationTasks.find(t => t.station === "Drinks")?.readyAt, undefined)
    const bar = (await stationQueue("Drinks")).find(o => o.id === single.id)!
    assert.deepEqual([bar.lastStation, bar.stationTasks], ["Drinks", [{ station: "Drinks", status: "pending" }]], "nothing about which station finished, or when")
    await finish(single.id, "Drinks", 1)
    assert.equal((await get(single.id)).status, "preparing")
    await finish(single.id, "Packing", 1)
    assert.equal((await get(single.id)).status, "ready")

    // Removing the drink before the grill finishes takes packing away and voids its slip.
    const early = await saveOrder(await both(), audit, false)
    assert.deepEqual(await tickets(early.id), ["Grill:pending", "Drinks:pending", "Packing:pending"])
    assert.equal((await stationQueue("Grill")).find(o => o.id === early.id)?.lastStation, null)
    await edit(early.id, await sale())
    assert.deepEqual(await tickets(early.id), ["Grill:pending"])
    const voided = await db.printJob.findFirstOrThrow({ where: { orderId: early.id, station: "Packing", kind: "correction" } })
    assert.match(voided.content, /SEM ITENS NESTA ESTAÇÃO/)
    await finish(early.id, "Grill", 1)
    assert.equal((await get(early.id)).status, "ready")

    // Removing it after the grill finished leaves nothing to cook. Packing checks the change so the order can end.
    const late = await saveOrder(await both(), audit, false)
    await finish(late.id, "Grill")
    await edit(late.id, await sale())
    assert.deepEqual(await tickets(late.id), ["Grill:ready", "Packing:pending"])
    await finish(late.id, "Packing", 1)
    assert.equal((await get(late.id)).status, "ready")

    // A single-station delivery leaves once the station is done, not before.
    const input = await sale()
    const trip = await saveOrder({ ...input, total: input.total + 5, orderType: "Delivery", delivery: {
      phone: "21977770001", address: "Rua Fictícia, 10", reference: "", fee: "5", minutes: 30, collection: "credit", tendered: "" } }, audit, false)
    await manageCourier({ action: "add", name: "Teste" }, audit)
    const courier = await db.courier.findFirstOrThrow({ where: { name: "Teste" } })
    const step = async (action: string) => dispatch({ orderId: trip.id, action, courierId: courier.id,
      version: (await get(trip.id)).delivery!.version }, audit)
    await step("assign")
    await assert.rejects(step("depart"), /preparo/)
    await finish(trip.id, "Grill")
    await step("depart")
    assert.equal((await get(trip.id)).delivery!.state, "dispatched")
  } finally { await db.$disconnect() }
})
