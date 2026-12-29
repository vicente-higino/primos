import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { finance } from "./financial-tools.ts"
import { audit, filled, isolated, plain } from "./operations.ts"
import { db } from "../server/db.ts"
import { changeInventory, inventory } from "../server/inventory.ts"
import { currentMenu, publish } from "../server/menu.ts"
import { changeOrder, correctOrder, saveOrder } from "../server/orders.ts"
import { ingredientEntries, stockMenu } from "../server/stock.ts"
import type { MenuItem } from "../src/catalog.ts"
import type { NewRestaurantOrder } from "../src/domain.ts"

test("packaging leaves with pickups and deliveries, stops them when it runs out, and tables take it for leftovers", { skip: !isolated }, async t => {
  const f = await finance(), { call } = f
  const stock = (body: Record<string, unknown>) => changeInventory({ requestId: randomUUID(), ...body }, audit)
  const box = async () => { const i = (await inventory()).items.find(i => i.name === "Caixa teste")!; return { id: i.id, onHand: i.onHand, reserved: i.reserved } }
  const product = async () => (await currentMenu()).items.find(p => p.station === "Grill" && plain(p))!
  const save = async (change: Partial<MenuItem>) => publish({ version: (await currentMenu()).version, product: { ...await product(), ...change } }, "test")
  const order = async (orderType: "Dine in" | "Pickup", quantity = 1) => {
    const item = await product(), now = new Date().toISOString()
    const sale: NewRestaurantOrder = { id: randomUUID(), menuVersion: (await currentMenu()).version, customer: "Teste", orderType, createdAt: now, promisedAt: now, status: "new", source: "Counter", total: item.base * quantity,
      lines: [{ productId: item.id, name: item.name, id: randomUUID(), quantity, stations: [item.station], changes: filled(item) }] }
    return saveOrder(sale, audit, false)
  }
  const make = async (id: string, stations: { station: string }[]) => {
    for (const { station } of stations) for (const status of ["preparing", "ready"] as const) assert.ok("order" in await changeOrder(id, { station, status }, audit))
  }
  try {
    const earlier = await order("Pickup")

    await t.test("published apart from the recipe, never in both", async () => {
      const { parts } = await product()
      await assert.rejects(save({ packaging: [{ ...parts[0] }] }), /na receita e na embalagem/)
      await save({ packaging: [{ name: "Caixa teste", amount: 1, unit: "un", station: "Fryer" }] })
      const saved = await product()
      assert.equal(saved.packaging?.[0].station, saved.station, "it follows the product's own station")
      assert.ok(saved.packaging?.[0].ingredientId)
      // A screen that does not send packaging keeps it.
      await save({ packaging: undefined, base: saved.base })
      assert.equal((await product()).packaging?.length, 1)
      const entry = (await ingredientEntries()).find(i => i.name === "Caixa teste")!
      assert.deepEqual([entry.products, entry.stations], [[saved.name], []])
      await stock({ action: "opening", id: entry.id, quantity: "3", minimum: "1", cost: "2,5" })
      assert.deepEqual(await box(), { id: entry.id, onHand: 3, reserved: 0 }, "an order accepted earlier takes none")
      assert.ok(earlier.lines[0].parts?.every(p => !p.packaging))
    })

    await t.test("a pickup reserves and uses it, a table does not", async () => {
      const table = await order("Dine in", 5)
      assert.equal((await box()).reserved, 0)
      const pickup = await order("Pickup", 2)
      assert.equal((await box()).reserved, 2)
      assert.ok(!pickup.stationTasks.some(task => task.station === "Packing" && table.stationTasks.every(other => other.station !== "Packing")), "no extra ticket")
      await make(pickup.id, pickup.stationTasks)
      const { onHand, reserved } = await box()
      assert.deepEqual([onHand, reserved], [1, 0])
    })

    await t.test("a canceled pickup gives it back", async () => {
      const pickup = await order("Pickup")
      assert.equal((await box()).reserved, 1)
      await correctOrder({ orderId: pickup.id, action: "cancel", reason: "Teste", revision: pickup.revision, status: pickup.status, paymentId: null, deliveryVersion: null }, audit, true)
      assert.equal((await box()).reserved, 0)
    })

    await t.test("leftovers of a table: permission, repeats, balance and only orders eaten in", async () => {
      const table = await order("Dine in"), pickup = await order("Pickup"), path = (id: string) => "orders/" + id + "/packaging"
      const waiter = await f.employee("garcom", ["orders.view", "orders.create"]), cook = await f.employee("cozinha", ["kitchen.view"])
      assert.equal((await call("GET", path(table.id), cook)).status, 403)
      const { id } = await box(), taken = { requestId: randomUUID(), id, quantity: 1 }
      assert.ok((await call("POST", path(table.id), waiter, taken)).status >= 400, "the last one belongs to the pickup")
      assert.ok((await call("GET", path(pickup.id), waiter)).status >= 400)
      await stock({ action: "add", id, quantity: "2", reason: "Teste" })
      const board = await call("GET", path(table.id), waiter)
      assert.deepEqual(board.data, { items: [{ id, name: "Caixa teste", free: 2 }], used: [] })
      for (let n = 0; n < 2; n++) assert.equal((await call("POST", path(table.id), waiter, { ...taken, requestId: taken.requestId })).status, 200)
      assert.equal((await box()).onHand, 2)
      assert.deepEqual((await call("GET", path(table.id), waiter)).data, { items: [{ id, name: "Caixa teste", free: 1 }], used: [{ name: "Caixa teste", quantity: 1 }] })
      const [row] = await db.stockMovement.findMany({ where: { orderId: table.id, ingredientId: id } })
      assert.deepEqual([row.kind, row.delta.toNumber(), row.unitCost.toNumber(), row.actor], ["consume", -1, 2.5, "garcom"])
      // The table's food is still used once, and the box is not returned or taken again.
      await make(table.id, table.stationTasks)
      assert.equal((await box()).onHand, 2)
      await make(pickup.id, pickup.stationTasks)
      assert.equal((await box()).onHand, 1)
    })

    await t.test("without it, only eating in is sold", async () => {
      await stock({ action: "count", id: (await box()).id, quantity: "0", reason: "" })
      const shown = (await stockMenu()).items.find(i => i.packaging?.length)!
      assert.deepEqual([!!shown.stockOut, shown.packagingOut], [false, true])
      await assert.rejects(order("Pickup"), /Acabou a embalagem: Caixa teste/)
      await order("Dine in")
    })
  } finally { await f.close?.() }
})
