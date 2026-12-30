import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { db } from "../server/db.ts"
import { currentMenu, publish } from "../server/menu.ts"
import { changeOrder, correctOrder, listOrders, saveOrder, stationQueue } from "../server/orders.ts"
import { changeStations, managedStations } from "../server/stations.ts"
import { kitchenLines, pizzaSide } from "../src/kitchen.ts"
import { moveStation } from "../src/menuChanges.ts"
import { draftTotal } from "../src/recipes.ts"
import type { MenuItem } from "../src/catalog.ts"
import type { RestaurantOrder } from "../src/domain.ts"
import { audit, isolated, setup, unlinked } from "./operations.ts"

const guarana = "Guaraná Antarctica 1,5 L"
const soda = (item: MenuItem) => "#" + item.groups.find(g => g.label === "Refrigerante")!.options[0].id

test("pizza drinks follow their stations on screens and slips", { skip: !isolated }, async () => {
  try {
    await setup(unlinked)
    const create = async (name: string) => (await changeStations({ action: "create", name }, audit)).id
    const change = async (id: string, command: { action: "rename"; name: string } | { action: "archive"; archived: boolean }) =>
      changeStations({ ...command, id, version: (await managedStations()).find(s => s.id === id)!.version }, audit)
    const find = async (name: string) => (await currentMenu()).items.find(i => i.name === name)!
    /** Makes the pizza at `oven` and serves its soft drinks from `bar`, as edited in Cardápio. */
    const route = async (name: string, oven: string, bar: string) => {
      const item = await find(name)
      const moved = { ...item, ...moveStation(item, item.parts, oven) }
      await publish({ version: (await currentMenu()).version, product: { ...moved, groups: moved.groups.map(g => g.halves ? g : { ...g,
        options: g.options.map(o => ({ ...o, ...(o.station ? { station: bar } : {}), parts: o.parts.map(p => ({ ...p, station: bar })) })) }) } }, "test")
    }
    const draft = async (...wanted: [name: string, drinks: number, quantity?: number][]) => {
      const { version, items } = await currentMenu()
      const now = new Date().toISOString()
      const lines = wanted.map(([name, drinks, quantity = 1]) => {
        const item = items.find(i => i.name === name)!
        return { id: randomUUID(), productId: item.id, name, quantity, stations: [item.station], changes: { "1ª metade": "Calabresa", "2ª metade": "Atum",
          ...(drinks ? { [soda(item)]: String(drinks) } : {}) } }
      })
      return { id: randomUUID(), menuVersion: version, customer: "Teste", orderType: "Pickup" as const, createdAt: now, promisedAt: now,
        status: "new" as const, source: "Counter" as const, total: draftTotal(lines, items), lines }
    }
    const slip = async (orderId: string, station: string, kind = "kitchen") =>
      (await db.printJob.findFirstOrThrow({ where: { orderId, station, kind }, orderBy: { id: "desc" } })).content
    const get = async (id: string): Promise<RestaurantOrder> => (await listOrders()).find(o => o.id === id)!
    const screen = async (id: string, station: string) =>
      (await stationQueue(station)).find(o => o.id === id)!.lines.map(l => { const side = pizzaSide(l, station); return side && [l.quantity * side.amount, side.name, l.name] })
    const finish = async (id: string, revision = 0) => {
      for (const { station, status } of (await get(id)).stationTasks) if (status !== "ready")
        for (const next of ["preparing", "ready"] as const) assert.ok("order" in await changeOrder(id, { station, status: next }, audit, revision), station)
    }
    const large = "Pizza Gigante 45cm", small = "Pizza Média 30cm"

    // Accepted before anything moves.
    const old = await saveOrder(await draft([large, 1]), audit, false)
    assert.ok((await slip(old.id, "Drinks")).includes(`1x ${guarana}\n  Com ${large}`))

    // Two ovens and two bars, all created here, one of them renamed.
    const [oven, bar, terrace] = [await create("Forno 2"), await create("Balcão"), await create("Varanda")]
    await route(large, oven, bar)
    await route(small, "Pizza", terrace)
    await change(bar, { action: "rename", name: "Geladeira" })
    await change("Pizza", { action: "rename", name: "Massas" })

    const order = await saveOrder(await draft([large, 1, 2], [small, 3], [small, 0]), audit, false)
    assert.deepEqual(new Set(order.stationTasks.map(t => t.station)), new Set([oven, bar, terrace, "Pizza", "Packing"]))
    assert.deepEqual(await screen(order.id, bar), [[2, guarana, large]])
    assert.deepEqual(await screen(order.id, terrace), [[3, guarana, small]])
    const cold = await slip(order.id, bar)
    assert.match(cold, /GELADEIRA/)
    assert.ok(cold.includes(`2x ${guarana}\n  Com ${large}`), cold)
    assert.doesNotMatch(cold, /metade|Média/)
    assert.ok((await slip(order.id, terrace)).includes(`3x ${guarana}\n  Com ${small}`))
    const hot = await slip(order.id, oven)
    assert.ok(hot.includes(`2x ${large}\n  1ª metade: Calabresa\n  2ª metade: Atum`), hot)
    assert.doesNotMatch(hot, /Guaraná/)
    const dough = await slip(order.id, "Pizza")
    assert.match(dough, /MASSAS/)
    assert.equal(dough.split("1x " + small).length, 3)

    // Embalagem still waits for every station and reads the whole pizza.
    assert.ok("error" in await changeOrder(order.id, { station: "Packing", status: "preparing" }, audit))
    assert.deepEqual(await screen(order.id, "Packing"), [undefined, undefined, undefined])
    assert.match(await slip(order.id, "Packing"), /2x Pizza Gigante 45cm\n(?: {2}.+\n)* {2}Refrigerante: 1× Guaraná/)

    // One more pizza prints only its own drink.
    const more = await draft([large, 1, 3], [small, 3], [small, 0])
    await correctOrder({ action: "edit", orderId: order.id, revision: 0, status: "new", reason: "Mais uma", paymentId: null, deliveryVersion: null }, audit, true, more)
    assert.ok((await slip(order.id, bar, "addition")).includes(`ACRESCENTAR SOMENTE\n\u00021x ${guarana}\n  Com ${large}`))

    // The earlier order keeps its accepted stations and its label.
    const before = await get(old.id)
    assert.deepEqual(before.lines, old.lines)
    assert.deepEqual(await screen(old.id, "Drinks"), [[1, guarana, large]])
    assert.equal((await stationQueue(bar)).some(o => o.id === old.id), false)

    // Archiving waits for open work, then leaves the finished orders as they were.
    await route(large, "Pizza", "Drinks")
    await assert.rejects(change(bar, { action: "archive", archived: true }), /em uso/)
    await finish(order.id, 1)
    assert.ok("order" in await changeOrder(old.id, { station: "Pizza", status: "preparing" }, audit))
    await db.order.update({ where: { id: order.id }, data: { status: "completed" } })
    await change(bar, { action: "archive", archived: true })
    const done = await get(order.id)
    assert.deepEqual(done.lines[0].stations, [oven, bar, "Packing"])
    assert.equal(pizzaSide(kitchenLines(done.lines, bar)[0], bar)?.name, guarana)
    const next = await saveOrder(await draft([large, 1]), audit, false)
    assert.ok((await slip(next.id, "Drinks")).includes(`1x ${guarana}\n  Com ${large}`))
  } finally { await db.$disconnect() }
})
