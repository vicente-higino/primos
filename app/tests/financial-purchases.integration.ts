import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { audit, isolated, plain, filled } from "./operations.ts"
import { finance, lineOf, today } from "./financial-tools.ts"
import { db } from "../server/db.ts"
import { changeInventory, inventory } from "../server/inventory.ts"
import { currentMenu } from "../server/menu.ts"
import { changeOrder } from "../server/orders.ts"
import type { OrderView, PriceComparison, PurchasesView, SupplierView } from "../src/financial/purchasing.ts"
import type { CmvReport, MarginReport, ReportTable } from "../src/financial/reports.ts"
import { addDays } from "../src/payments.ts"
import { prepare } from "../src/recipes.ts"

test("suppliers, purchases, stock, CMV and profitability", { skip: !isolated }, async t => {
  const f = await finance(), { run, refused, send, get, view, result, place, balance } = f
  const stock = async (body: Record<string, unknown>) => changeInventory(body, audit)
  const fields = { name: "Distribuidora Teste", legalName: "", document: "11.222.333/0001-81", contact: "Ana", phone: "", whatsapp: "", email: "", address: "", termDays: [30, 60], leadDays: 2, minimumCents: null, notes: "", active: true }
  try {
    const bank = await f.account("Banco Teste", 500_000)
    const menu = await currentMenu(), burger = menu.items.find(i => i.station === "Grill" && plain(i))!
    const ids = [...new Set(prepare(burger, filled(burger)).parts.filter(p => p.amount).map(p => p.ingredientId!))]
    for (const id of ids) await stock({ action: "opening", id, quantity: "100000", minimum: "0", cost: "0.01" })
    await stock({ action: "opening", name: "Lata Teste", unit: "un", quantity: "10", minimum: "0", cost: "2" })
    const can = await db.ingredient.findFirstOrThrow({ where: { name: "Lata Teste" } })
    const onHand = async () => (await db.ingredient.findUniqueOrThrow({ where: { id: can.id } })).onHand.toNumber()
    const cost = async () => (await db.ingredient.findUniqueOrThrow({ where: { id: can.id } })).unitCost.toFixed(6)
    const supplier = await run("supplier", { fields, items: [{ ingredientId: can.id, reference: "LT24", unit: "Caixa", perPack: "24" }] })
    await refused("supplier", { fields: { ...fields, name: "Outra" }, items: [] }, /Já existe/)
    await refused("supplier", { fields: { ...fields, name: "Outra", document: "123" }, items: [] }, /CPF ou CNPJ/)
    const line = { ingredientId: can.id, categoryId: null, description: "", unit: "Caixa", packs: "2", perPack: "24", priceCents: 12_000 }
    const order = { state: "draft", supplierId: supplier, expectedOn: today, freightCents: 1_000, otherCents: 0, discountCents: 400, invoice: "", notes: "", termDays: [30, 60], lines: [line, { ingredientId: null, categoryId: "limpeza", description: "Detergente", unit: "Unidade", packs: "3", perPack: "1", priceCents: 3_000 }] }
    const open = (id: number) => get<OrderView>("orders/" + id)
    let bought = 0

    await t.test("a box of 24 becomes 24 units, with freight in the cost, and pays once", async () => {
      const id = bought = await run("order", order)
      assert.equal(await db.purchase.count(), 0)
      await run("placeOrder", { id, version: 0, on: today })
      let o = await open(id)
      // R$ 6,00 of freight minus discount, shared 4 to 1.
      assert.deepEqual([o.state, o.total, o.lines.map(l => l.landed)], ["ordered", 15_600, [12_480, 3_120]])
      const expenses = (await result()).totals, body = { orderId: id, receivedOn: today, invoice: "123", note: "", bill: { mode: "create" }, lines: [{ lineId: o.lines[0].id, quantity: "24", refused: "0", reason: "" }] }
      await refused("receive", { ...body, lines: [{ ...body.lines[0], quantity: "49" }] }, /acima do saldo/)
      await refused("receive", { ...body, lines: [{ ...body.lines[0], quantity: "0", refused: "3" }] }, /motivo da recusa/)
      const once = randomUUID(), twice = await Promise.all([1, 2].map(() => send("receive", body, f.boss, once)))
      assert.deepEqual(twice.map(r => r.status), [200, 200])
      // (10 × 2,00 + 24 × 2,60) / 34
      assert.deepEqual([await onHand(), await cost(), await db.bill.count()], [34, "2.423529", 1])
      const bill = await view((await open(id)).receipts[0].billId!)
      assert.deepEqual([bill.total, bill.invoice, bill.splits.map(s => [s.categoryId, s.line]), bill.installments.map(i => [i.dueOn, i.amount])], [6_240, "123", [["estoque", "stock"]], [[addDays(today, 30), 3_120], [addDays(today, 60), 3_120]]])
      // Stock is an asset: nothing in the result yet.
      assert.deepEqual((await result()).totals, expenses)
      await refused("editBill", { id: bill.id, version: bill.version, bill: { ...bill, splits: [{ categoryId: "estoque", costCenterId: null, cents: 1 }], installments: [{ dueOn: today, cents: 1 }] } }, /recebimento da compra/)
      await refused("editBill", { id: bill.id, version: bill.version, bill: { ...bill, splits: [{ categoryId: "carnes", costCenterId: null, cents: 6_240 }], installments: bill.installments.map(i => ({ dueOn: i.dueOn, cents: i.amount })) } }, /recebimento da compra/)
      await refused("cancelBill", { id: bill.id, version: bill.version, reason: "x" }, /já entrou no estoque/)
      await run("receive", { ...body, invoice: "124", lines: [{ lineId: o.lines[0].id, quantity: "20", refused: "4", reason: "Amassadas" }, { lineId: o.lines[1].id, quantity: "3", refused: "0", reason: "" }] })
      o = await open(id)
      assert.deepEqual([await onHand(), o.state, o.lines[0].received, o.lines[0].refused, o.received], [54, "ordered", 44, 4, 6_240 + 5_200 + 3_120])
      assert.equal(lineOf((await result()).rows, "limpeza"), -3_120)
      await run("closeOrder", { id, version: o.version, reason: "Não virá" })
      assert.equal((await open(id)).state, "closed")
      await refused("receive", { ...body, lines: [{ ...body.lines[0], quantity: "1" }] }, /não espera entrega/)
      assert.equal(await db.purchase.count({ where: { closed: false } }), 0)
    })
    await t.test("receiving in Estoque follows the same order and creates the same bill", async () => {
      const id = await run("order", { ...order, freightCents: 0, discountCents: 0, lines: [line] })
      await run("placeOrder", { id, version: 0, on: today })
      const purchaseId = (await open(id)).lines[0].purchaseId!
      await stock({ action: "receipt", id: purchaseId, quantity: "48", reference: "NF 9" })
      const o = await open(id)
      assert.deepEqual([o.state, o.receipts.length, (await view(o.receipts[0].billId!)).total], ["closed", 1, 12_000])
      await assert.rejects(stock({ action: "receipt", id: purchaseId, quantity: "1", reference: "" }), /encerrada/)
    })
    await t.test("returns lower the stock and leave a credit that pays the next bill", async () => {
      const { lines } = await open(bought), before = await onHand()
      await refused("returnGoods", { purchaseId: lines[0].purchaseId, quantity: "45", on: today, reason: "x" }, /maior que a recebida/)
      await run("returnGoods", { purchaseId: lines[0].purchaseId, quantity: "4", on: today, reason: "Vencidas" })
      assert.equal(await onHand(), before - 4)
      const s = await get<SupplierView>("suppliers/" + supplier)
      assert.equal(s.credit, 1_040)
      const [bill] = await db.bill.findMany({ orderBy: { id: "asc" } }), start = (await balance(bank))!
      const row = (await view(bill.id)).installments[0], part = { installmentId: row.id, expectedCents: row.amount, discount: 0, interest: 0, fine: 0, account: null, on: today, method: "", note: "", credit: true }
      await refused("pay", { ...part, settled: 1_041 }, /Crédito disponível/)
      await run("pay", { ...part, settled: 1_040 })
      assert.deepEqual([await balance(bank), (await view(bill.id)).installments[0].settled, (await get<SupplierView>("suppliers/" + supplier)).credit], [start, 1_040, 0])
      await run("reversePayment", { id: (await view(bill.id)).installments[0].payments[0].id, reason: "Usar depois" })
      await run("cashCredit", { supplierId: supplier, cents: 1_040, account: bank, on: today, note: "" })
      assert.deepEqual([await balance(bank), (await get<SupplierView>("suppliers/" + supplier)).credit], [start + 1_040, 0])
    })
    await t.test("an expense already recorded can be linked, without counting the goods twice", async () => {
      const id = await run("order", { ...order, freightCents: 0, discountCents: 0, lines: [line] })
      await run("placeOrder", { id, version: 0, on: today })
      const bill = await f.bill(12_000, "bebidas", { supplierId: supplier }), direct = lineOf((await result()).rows, "bebidas")
      assert.equal(direct, -12_000)
      const body = { orderId: id, receivedOn: today, invoice: "", note: "", lines: [{ lineId: (await open(id)).lines[0].id, quantity: "48", refused: "0", reason: "" }] }
      await run("receive", { ...body, bill: { mode: "link", billId: bill } })
      assert.deepEqual([lineOf((await result()).rows, "bebidas"), (await view(bill)).splits[0].categoryId], [0, "estoque"])
    })
    await t.test("a purchase made in Estoque waits for its bill", async () => {
      await stock({ action: "purchase", id: can.id, supplierId: supplier, quantity: "10", total: "30", reference: "Feira" })
      const loose = async () => (await get<PurchasesView>("orders")).loose, [last] = await db.purchase.findMany({ orderBy: { id: "desc" }, take: 1 })
      assert.equal((await loose()).length, 0)
      await stock({ action: "receipt", id: last.id, quantity: "10", reference: "" })
      assert.deepEqual((await loose()).map(l => l.value), [3_000])
      assert.equal((await result()).gaps.unbilled, 1)
      await run("billLoose", { purchaseId: last.id, invoice: "", installments: [{ dueOn: today, cents: 3_000 }] })
      assert.equal((await loose()).length, 0)
      await refused("billLoose", { purchaseId: last.id, invoice: "", installments: null }, /indisponível/)
    })
    await t.test("consumption is the cost, and both readings of the CMV agree", async () => {
      const order = await place(2)

      await f.cash({ action: "pay", orderId: order.id, method: "pix", expectedDueCents: f.due(order) })
      for (const { station } of order.stationTasks) for (const status of ["preparing", "ready"] as const) await changeOrder(order.id, { station, status }, audit)
      await stock({ action: "waste", id: can.id, quantity: "2", reason: "Quebra" })
      await stock({ action: "count", id: can.id, quantity: String(await onHand() - 1), reason: "Contagem" })
      const report = await get<CmvReport>(`cmv?from=${today}&to=${today}`), { totals: c } = report, used = Math.round(prepare(burger, filled(burger)).parts.reduce((sum, p) => sum + p.amount, 0) * 2)
      assert.equal(c.consumed, used)
      assert.ok(c.waste > 0 && c.adjustments > 0)
      assert.equal(c.actual, c.opening + c.purchases - c.returns - c.closing)
      assert.ok(Math.abs(c.revaluation) <= 300, "revaluation " + c.revaluation)
      const rows = (await result()).rows
      assert.equal(-lineOf(rows, "perdas"), c.waste)
      assert.equal(-lineOf(rows, "ajustes"), c.adjustments)
      assert.equal(report.stations.reduce((sum, s) => sum + s.cents, 0), used)
      const live = (await db.ingredient.findMany({ where: { tracked: true } })).reduce((sum, i) => sum + i.onHand.mul(i.unitCost).toNumber() * 100, 0)
      assert.ok(Math.abs(live - c.closing) < 1)
      const margins = await get<MarginReport>(`margins?from=${today}&to=${today}&by=method`)
      assert.deepEqual([margins.rows.map(r => r.name), margins.total.gross, margins.total.ingredients, margins.total.contribution], [["Pix"], f.due(order), used, f.due(order) - used - margins.total.fees])
      const prices = await get<PriceComparison>("prices")
      assert.equal(prices.find(p => p.ingredientId === can.id)!.offers[0].times, 5)
    })
    await t.test("exports carry the same figures and never run formulas", async () => {
      await f.bill(100, "limpeza", { description: "=1+1", party: "@SUM(A1)" })
      const table = await get<ReportTable>(`report?name=expenses&from=${today}&to=${today}&format=json`)
      assert.equal(table.totals!.at(-1), table.rows.reduce((sum, r) => sum + Number(r.at(-1)), 0))
      const csv = await f.call<string>("GET", `financial/report?name=expenses&from=${today}&to=${today}&format=csv`, f.boss)
      assert.ok(csv.data.includes("'=1+1") && csv.data.includes("'@SUM(A1)") && csv.data.includes("Período:"))
      for (const name of ["income", "payable", "receivable", "statement", "flow", "result", "cmv", "purchases", "fees", "reconciliation", "credit", "margins", "products", "budget", "adjustments", "closing"]) {
        const file = await f.app.request(`/api/financial/report?name=${name}&from=${today}&to=${today}&format=xlsx`, { headers: f.boss }), bytes = Buffer.from(await file.arrayBuffer())
        assert.deepEqual([file.status, bytes.subarray(0, 2).toString()], [200, "PK"], name + " " + bytes.subarray(0, 200).toString())
      }
    })
  } finally { await f.close() }
})
