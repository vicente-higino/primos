import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { audit, isolated, sale, setup } from "./operations.ts"
import { db } from "../server/db.ts"
import { changeInventory, inventory } from "../server/inventory.ts"
import { changeOrder, saveOrder } from "../server/orders.ts"
import { changeStockCount, stockCount } from "../server/stockCount.ts"

test("a full count keeps its differences while orders are finished, and applies once", { skip: !isolated }, async t => {
  try {
    await setup()
    const open = async (name: string, quantity: string) => changeInventory({ action: "opening", name, unit: "un", quantity, minimum: "0", cost: "2" }, audit)
    await open("Hambúrguer", "100")
    await open("Guardanapo", "40")
    await open("Sachê", "10")
    const all = async () => new Map((await inventory()).items.map(i => [i.name, i]))
    const onHand = async (name: string) => (await all()).get(name)!.onHand
    const id = async (name: string) => (await all()).get(name)!.id
    const send = (body: object) => changeStockCount({ requestId: randomUUID(), ...body } as Parameters<typeof changeStockCount>[0], audit)
    const current = async () => (await stockCount()).open!
    const count = async (name: string, quantity: string | null) => send({ action: "line", countId: (await current()).id, id: await id(name), quantity })

    await t.test("two people starting share one count, and counting moves nothing", async () => {
      await Promise.all([send({ action: "start" }), send({ action: "start" })])
      assert.equal(await db.stockCount.count(), 1)
      await count("Hambúrguer", "95")
      await count("Guardanapo", "40")
      assert.deepEqual([await onHand("Hambúrguer"), await onHand("Guardanapo")], [100, 40])
    })

    await t.test("an order finished after counting is not counted as a loss", async () => {
      const order = await saveOrder(await sale(3), audit, false)
      for (const { station } of order.stationTasks) for (const status of ["preparing", "ready"] as const) assert.ok("order" in await changeOrder(order.id, { station, status }, audit))
      const used = 100 - await onHand("Hambúrguer")
      assert.ok(used > 0)
      const reviewed = await current()
      assert.deepEqual(reviewed.lines.map(l => [l.name, l.quantity, l.expected]), [["Guardanapo", 40, 40], ["Hambúrguer", 95, 100]])
      // Another phone counts something after the review.
      await count("Sachê", "9")
      await assert.rejects(send({ action: "apply", countId: reviewed.id, seen: reviewed.version }), /mudou/)
      await count("Sachê", null)
      const { id: countId, version: seen } = await current(), apply = { action: "apply", requestId: randomUUID(), countId, seen }
      await send(apply)
      await send(apply)
      assert.deepEqual([await onHand("Hambúrguer"), await onHand("Guardanapo"), await onHand("Sachê")], [95 - used, 40, 10])
      const moves = await db.stockMovement.findMany({ where: { kind: "count" }, orderBy: { ingredientId: "asc" } })
      assert.deepEqual(moves.map(m => m.delta.toNumber()), [-5, 0])
      const view = await stockCount()
      assert.equal(view.open, null)
      assert.deepEqual(view.latest.map(c => c.lines), [2])
      await assert.rejects(send({ action: "line", countId, id: await id("Sachê"), quantity: "1" }), /encerrada/)
    })

    await t.test("a single count made meanwhile is not corrected twice", async () => {
      await send({ action: "start" })
      await count("Sachê", "7")
      await changeInventory({ action: "count", id: await id("Sachê"), quantity: "7", reason: "" }, audit)
      const now = await current()
      assert.equal(now.lines[0].again, true)
      await assert.rejects(send({ action: "apply", countId: now.id, seen: now.version }), /Contado de novo em Saldos: Sachê/)
      assert.equal(await onHand("Sachê"), 7)
      await send({ action: "discard", countId: now.id, seen: now.version })
      assert.equal(await onHand("Sachê"), 7)
      assert.equal((await stockCount()).latest.length, 1)
    })
  } finally { await db.$disconnect() }
})
