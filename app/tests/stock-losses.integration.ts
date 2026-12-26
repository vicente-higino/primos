import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { finance, today } from "./financial-tools.ts"
import { audit, isolated } from "./operations.ts"
import { db } from "../server/db.ts"
import { addDays } from "../src/forecast.ts"
import { stockForecast } from "../server/forecast.ts"
import { changeInventory, inventory } from "../server/inventory.ts"
import { recordProduction, undoProduction } from "../server/production.ts"
import { daysUntil, expiryText } from "../src/stock.ts"

test("the kitchen records losses without costs, and optional dates follow the oldest goods", { skip: !isolated }, async t => {
  const f = await finance(), { call } = f
  const stock = (body: Record<string, unknown>) => changeInventory({ requestId: randomUUID(), ...body }, audit)
  const of = async (name: string) => (await inventory()).items.find(i => i.name === name)!
  const dates = async (id: number) => (await inventory()).expiries.filter(e => e.ingredientId === id).map(e => [e.on, e.left])
  try {
    await stock({ action: "opening", name: "Queijo", unit: "g", quantity: "1000", minimum: "0", cost: "0,04" })
    const { id } = await of("Queijo")

    await t.test("permission, reasons, balance and a repeated request", async () => {
      const cook = await f.employee("cozinheiro", ["kitchen.view", "stock.waste"]), helper = await f.employee("ajudante", ["kitchen.view", "kitchen.advance"])
      const board = await call("GET", "losses", cook)
      assert.equal(board.status, 200)
      assert.ok(JSON.stringify(board.data).includes("Queijo") && !/cost|custo/i.test(JSON.stringify(board.data)))
      assert.equal((await call("GET", "losses", helper)).status, 403)
      assert.equal((await call("POST", "losses", helper, {})).status, 403)
      assert.equal((await call("GET", "inventory", cook)).status, 403)
      const loss = { requestId: randomUUID(), id, kind: "waste", quantity: "150", reason: "Queimou" }
      for (let n = 0; n < 2; n++) assert.equal((await call("POST", "losses", cook, loss)).status, 200)
      assert.equal((await of("Queijo")).onHand, 850)
      const [row] = await db.stockMovement.findMany({ where: { kind: "waste" } })
      assert.deepEqual([row.delta.toNumber(), row.reason, row.actor], [-150, "Queimou", "cozinheiro"])
      for (const wrong of [{ quantity: "900" }, { quantity: "0" }, { reason: " " }, { kind: "count" }])
        assert.ok((await call("POST", "losses", cook, { ...loss, requestId: randomUUID(), ...wrong })).status >= 400, JSON.stringify(wrong))
      const roles = await db.role.findMany({ where: { permissions: { has: "stock.waste" } }, orderBy: { id: "asc" } })
      assert.deepEqual(roles.map(r => r.name).slice(0, 2), ["Gerente", "Cozinha"])
    })

    await t.test("dates are optional and the oldest goods leave first", async () => {
      assert.deepEqual(await dates(id), [])
      await stock({ action: "supplier", name: "Laticínios", contact: "", active: true })
      const { suppliers } = await inventory(), supplierId = suppliers.find(s => s.name === "Laticínios")!.id
      const receive = async (quantity: string, expiresOn?: string) => {
        await stock({ action: "purchase", id, supplierId, quantity, total: "20", reference: "" })
        const [purchase] = (await inventory()).purchases
        await stock({ action: "receipt", id: purchase.id, seen: purchase.version, quantity, reference: "", expiresOn })
      }
      await assert.rejects(receive("100", addDays(today, -1)), /já passou/)
      const near = addDays(today, 2), far = addDays(today, 20)
      await receive("500", near)
      await receive("300", far)
      await receive("200")
      // 850 had no date, then 500, 300 and 200 more.
      assert.deepEqual(await dates(id), [[near, 500], [far, 300]])
      assert.deepEqual((await stockForecast()).expiries, [{ id, name: "Queijo", on: near }, { id, name: "Queijo", on: far }], "what Gestão → Hoje reads")
      await stock({ action: "remove", id, quantity: "1000", reason: "Uso" })
      assert.deepEqual(await dates(id), [[near, 350], [far, 300]])
      await stock({ action: "spoilage", id, quantity: "350", reason: "Venceu" })
      assert.deepEqual(await dates(id), [[far, 300]])
      const [entry] = (await inventory()).expiries
      const { delta, unitCost } = await db.stockMovement.findUniqueOrThrow({ where: { id: entry.id } })
      await stock({ action: "expiry", entries: [{ id: entry.id, expiresOn: near }] })
      assert.deepEqual(await dates(id), [[near, 300]])
      await stock({ action: "expiry", entries: [{ id: entry.id, expiresOn: null }] })
      assert.deepEqual(await dates(id), [])
      const after = await db.stockMovement.findUniqueOrThrow({ where: { id: entry.id } })
      assert.ok(after.delta.eq(delta) && after.unitCost.eq(unitCost))
      assert.equal(await db.managementEvent.count({ where: { action: "Validade corrigida" } }), 2)
    })

    await t.test("a batch can carry a date, and undoing it takes the date away", async () => {
      await stock({ action: "opening", name: "Massa", unit: "g", quantity: "0", minimum: "0", cost: "0" })
      const dough = (await of("Massa")).id, recipe = { yield: 200, parts: [{ id, quantity: 100 }] }
      await stock({ action: "recipe", id: dough, yield: "200", parts: [{ id, quantity: "100" }], expected: null })
      await recordProduction({ requestId: randomUUID(), id: dough, batches: "1", quantity: "200", recipe, expiresOn: addDays(today, 3) }, audit)
      assert.deepEqual(await dates(dough), [[addDays(today, 3), 200]])
      const { id: batch } = await db.production.findFirstOrThrow()
      await db.$transaction(tx => undoProduction(tx, audit, batch, "Teste"))
      assert.deepEqual(await dates(dough), [])
    })
    assert.deepEqual([-2, -1, 0, 1, 5].map(n => expiryText(addDays(today, n), today)), ["Venceu há 2 dias", "Venceu ontem", "Vence hoje", "Vence amanhã", "Vence em 5 dias"])
    assert.equal(daysUntil(addDays(today, 5), today), 5)
  } finally { await f.close() }
})
