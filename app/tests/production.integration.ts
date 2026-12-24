import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { audit, isolated } from "./operations.ts"
import { finance, today } from "./financial-tools.ts"
import { db } from "../server/db.ts"
import { stockForecast } from "../server/forecast.ts"
import { changeInventory, inventory } from "../server/inventory.ts"
import { recordProduction } from "../server/production.ts"
import { currentMenu, mergeIngredient, setIngredientHidden } from "../server/menu.ts"
import type { CmvReport } from "../src/financial/reports.ts"
import { costToday } from "../src/stock.ts"

test("ingredients made in the restaurant: recipes, batches, costs, reports and undoing", { skip: !isolated }, async t => {
  const f = await finance(), { get, result, call } = f
  const stock = async (body: Record<string, unknown>) => changeInventory({ version: (await inventory()).version, ...body }, audit)
  const recipeOf = async (id: number) => (await inventory()).items.find(i => i.id === id)?.recipe ?? { yield: 1, parts: [] }
  const produce = async (id: number, batches: string, quantity: string) => recordProduction({ requestId: randomUUID(), id, batches, quantity, recipe: await recipeOf(id) }, audit)
  const row = (name: string) => db.ingredient.findFirstOrThrow({ where: { name } })
  const state = async (name: string) => { const r = await row(name); return [r.onHand.toNumber(), r.unitCost.toNumber()] }
  const open = async (name: string, unit: string, quantity: string, cost: string) => { await stock({ action: "opening", name, unit, quantity, minimum: "0", cost }); return (await row(name)).id }
  const cmv = () => get<CmvReport>(`cmv?from=${today}&to=${today}`)
  try {
    const disc = "Disco Gigante 45cm"
    await open(disc, "un", "10", "2")
    const discId = (await row(disc)).id
    const flour = await open("Farinha", "g", "30000", "0,005"), yeast = await open("Fermento", "g", "500", "0,04"), dough = await open("Massa", "g", "0", "0")

    await t.test("recipes need tracked ingredients and never contain themselves", async () => {
      const parts = [{ id: flour, quantity: "10000" }, { id: yeast, quantity: "100" }]
      await stock({ action: "recipe", id: dough, yield: "16000", parts })
      await stock({ action: "recipe", id: discId, yield: "20", parts: [{ id: dough, quantity: "16000" }] })
      await assert.rejects(stock({ action: "recipe", id: dough, yield: "1", parts: [{ id: dough, quantity: "1" }] }), /própria receita/)
      await assert.rejects(stock({ action: "recipe", id: dough, yield: "1", parts: [{ id: discId, quantity: "1" }] }), /própria receita/)
      await assert.rejects(stock({ action: "recipe", id: dough, yield: "1", parts: [parts[0], parts[0]] }), /repetido/)
      await assert.rejects(stock({ action: "recipe", id: dough, yield: "0", parts }), /rendimento/)
      const loose = await db.ingredient.findFirstOrThrow({ where: { tracked: false } })
      await assert.rejects(stock({ action: "recipe", id: dough, yield: "1", parts: [{ id: loose.id, quantity: "1" }] }), /Cadastre no estoque/)
      const { items } = await inventory()
      assert.deepEqual(items.find(i => i.id === dough)!.recipe, { yield: 16000, parts: [{ id: flour, quantity: 10000 }, { id: yeast, quantity: 100 }] })
      // Through both recipes: (50,00 + 4,00) / 20.
      assert.ok(Math.abs(costToday(items.find(i => i.id === discId)!, items).cost - 2.7) < 1e-9)
    })

    const cook = await f.employee("cozinheiro", ["kitchen.view", "kitchen.advance", "stock.produce"])
    await t.test("cooks record batches and see no costs or other stock actions", async () => {
      const board = await call("GET", "production", cook)
      assert.equal(board.status, 200)
      assert.ok(JSON.stringify(board.data).includes("Farinha") && !/cost|custo|value/i.test(JSON.stringify(board.data)))
      assert.equal((await call("GET", "inventory", cook)).status, 403)
      assert.equal((await call("POST", "inventory", cook, { action: "undoProduction", version: 1, id: 1, reason: "x" })).status, 403)
      const helper = await f.employee("ajudante", ["kitchen.view", "kitchen.advance"])
      assert.equal((await call("GET", "production", helper)).status, 403)
      assert.equal((await call("POST", "production", helper, {})).status, 403)
      const granted = await db.role.findMany({ where: { permissions: { has: "stock.produce" } }, orderBy: { id: "asc" } })
      assert.deepEqual(granted.map(r => r.name).slice(0, 2), ["Gerente", "Cozinha"])
    })

    const before = await cmv(), expenses = (await result()).totals
    await t.test("a batch takes its ingredients and gives its whole cost to what came out", async () => {
      await produce(dough, "1", "16000")
      assert.deepEqual(await state("Farinha"), [20000, 0.005])
      assert.deepEqual(await state("Fermento"), [400, 0.04])
      assert.deepEqual(await state("Massa"), [16000, 0.003375])
      // Two discs lost: 18 share R$ 54,00, averaged with 10 at R$ 2,00.
      await produce(discId, "1", "18")
      assert.deepEqual(await state("Massa"), [0, 0.003375])
      assert.deepEqual(await state(disc), [28, 2.642857])
      const [last] = (await inventory()).productions
      assert.deepEqual([last.expected, last.quantity, last.cost, last.actor], [20, 18, 54, audit.actor])
    })

    await t.test("a short balance, a repeated request and missing recipes record nothing", async () => {
      const count = await db.stockMovement.count()
      await assert.rejects(produce(dough, "3", "48000"), /Farinha \(precisa de 30\.000 g, há 20\.000\)/)
      await assert.rejects(produce(flour, "1", "1"), /receita mudou/)
      assert.equal(await db.stockMovement.count(), count)
      const recipe = await recipeOf(dough)
      await assert.rejects(recordProduction({ requestId: randomUUID(), id: dough, batches: "1", quantity: "1", recipe: { ...recipe, yield: 15999 } }, audit), /receita mudou/)
      // Sent by a cook, twice at once, after an order moved the stock: one batch.
      const body = { requestId: randomUUID(), id: dough, batches: "0,5", quantity: "8000", recipe }
      const twice = await Promise.all([1, 2].map(() => call("POST", "production", cook, body)))
      assert.deepEqual(twice.map(r => r.status), [200, 200])
      assert.equal((await call("POST", "production", cook, { ...body, quantity: "1" })).status, 409)
      assert.equal((await inventory()).productions[0].actor, "cozinheiro")
      assert.deepEqual(await state("Farinha"), [15000, 0.005])
    })

    await t.test("production is not an expense, a purchase or a loss", async () => {
      const report = await cmv(), { totals } = report
      assert.deepEqual((await result()).totals, expenses)
      assert.deepEqual([totals.purchases, totals.consumed, totals.waste, totals.adjustments], [before.totals.purchases, before.totals.consumed, before.totals.waste, before.totals.adjustments])
      assert.ok(Math.abs(totals.actual - before.totals.actual) <= 1, `real CMV moved by ${totals.actual - before.totals.actual}`)
      const of = (id: number) => report.ingredients.find(i => i.id === id)!
      assert.deepEqual([flour, yeast, dough, discId].map(id => of(id).produced), [-7500, -600, 2700, 5400])
      for (const i of report.ingredients) assert.ok(Math.abs(i.opening + i.purchases + i.produced - i.consumed - i.waste - i.adjustments - i.closing) <= 1, i.name)
    })

    await t.test("the forecast counts production as use and suggests producing", async () => {
      const { items } = await stockForecast(), of = (id: number) => items.find(i => i.id === id)!
      assert.deepEqual([of(discId).recipeYield, of(flour).recipeYield], [20, null])
      // No product names flour, but a pizza uses the disc, which uses the dough, which uses flour.
      for (const id of [discId, dough, flour, yeast]) assert.ok(!of(id).doubts.includes("unmapped"), of(id).name)
      await db.$executeRaw`UPDATE "Production" SET "createdAt" = now() - interval '2 days'`
      await db.$executeRaw`UPDATE "StockMovement" SET "createdAt" = "createdAt" - interval '9 days' WHERE kind = 'opening'`
      await db.order.updateMany({ data: { createdAt: new Date(Date.now() - 2 * 86_400_000) } })
      const past = (await stockForecast()).items.find(i => i.id === flour)!
      assert.equal(past.history.used, 15000)
    })

    await t.test("undoing returns everything at the cost it left with, once and only while it is all there", async () => {
      const [half, discs] = (await inventory()).productions
      await assert.rejects(stock({ action: "undoProduction", id: half.id, reason: " " }), /obrigatórios/)
      await stock({ action: "undoProduction", id: half.id, reason: "Digitado errado" })
      assert.deepEqual([await state("Farinha"), await state("Fermento"), (await state("Massa"))[0]], [[20000, 0.005], [400, 0.04], 0])
      await assert.rejects(stock({ action: "undoProduction", id: half.id, reason: "De novo" }), /já desfeita/)
      assert.equal((await stockForecast()).items.find(i => i.id === flour)!.history.used, 10000)
      await stock({ action: "remove", id: discId, quantity: "15", reason: "Teste" })
      await assert.rejects(stock({ action: "undoProduction", id: discs.id, reason: "Tarde" }), /já foi usada/)
      await stock({ action: "add", id: discId, quantity: "15", reason: "Teste" })
      await stock({ action: "undoProduction", id: discs.id, reason: "Digitado errado" })
      const [quantity, cost] = await state(disc)
      assert.equal(quantity, 10)
      assert.ok(Math.abs(cost - 2) < 0.00001)
      assert.deepEqual(await state("Massa"), [16000, 0.003375])
      assert.deepEqual((await inventory()).productions.map(p => !!p.undone), [true, true, false])
    })

    await t.test("hiding and merging respect recipes, and removing one keeps history", async () => {
      await assert.rejects(setIngredientHidden(flour, true, audit), /receitas de produção/)
      const other = await open("Farinha especial", "g", "100", "0,01")
      const menuVersion = async () => (await currentMenu()).version
      await assert.rejects(mergeIngredient({ id: dough, into: other, menuVersion: await menuVersion() }, audit), /saldo|receita/)
      await stock({ action: "count", id: dough, quantity: "0", reason: "Zerar" })
      await assert.rejects(mergeIngredient({ id: dough, into: other, menuVersion: await menuVersion() }, audit), /Retire a receita de produção/)
      await stock({ action: "count", id: yeast, quantity: "0", reason: "Zerar" })
      await assert.rejects(mergeIngredient({ id: yeast, into: dough, menuVersion: await menuVersion() }, audit), /Ajuste a receita/)
      await stock({ action: "count", id: flour, quantity: "0", reason: "Zerar" })
      await mergeIngredient({ id: flour, into: other, menuVersion: await menuVersion() }, audit)
      assert.deepEqual((await inventory()).items.find(i => i.id === dough)!.recipe!.parts.map(p => p.id), [other, yeast])
      await stock({ action: "recipe", id: dough, yield: null, parts: [] })
      assert.equal((await inventory()).items.find(i => i.id === dough)!.recipe, null)
      assert.equal(await db.production.count(), 3)
      assert.equal(await db.managementEvent.count({ where: { action: { startsWith: "Receita de produção" } } }), 3)
    })
  } finally { await f.close() }
})
