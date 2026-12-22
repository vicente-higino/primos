import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { audit, isolated, manager, sale } from "./operations.ts"
import { restaurant } from "./payment-tools.ts"
import { db } from "../server/db.ts"
import { dispatch, manageCourier } from "../server/delivery.ts"
import { dailySales } from "../server/manager.ts"
import { changeOrder, listOrders, saveOrder } from "../server/orders.ts"
import type { FinanceReport } from "../src/finance.ts"
import { addDays } from "../src/payments.ts"
import { financialDate } from "../src/finance.ts"
import type { ReceivablePage, SettlementPage } from "../src/receivables.ts"

test("split payments, fees, provider deposits and closing", { skip: !isolated }, async t => {
  const { call, boss, employee, set, cash, place, due, pay, shift } = await restaurant()
  const today = financialDate(Date.now())
  const find = async (id: string) => (await listOrders()).find(o => o.id === id)!
  const prepare = async (order: { id: string; stationTasks: { station: string }[] }) => { for (const { station } of order.stationTasks) for (const status of ["preparing", "ready"] as const) await changeOrder(order.id, { station, status }, audit) }
  const rule = (percent: string, refundable = false) => ({ percent, fixed: "0", settlementDays: 0, businessDays: false, refundable })
  const finance = async () => (await call<FinanceReport>("GET", `manager/finance?from=${today}&to=${today}`, boss)).data
  const receivables = async (view = "today") => (await call<ReceivablePage>("GET", "payments/receivables?view=" + view, boss)).data
  const settle = (body: Record<string, unknown>) => call("POST", "payments/settlements", boss, { requestId: randomUUID(), ...body })
  try {
    await set({ action: "splitCards" })
    await set({ action: "addFee", methodId: "credit", terminalId: null, effectiveFrom: today, rule: rule("10", true) })
    await set({ action: "addFee", methodId: "debit", terminalId: null, effectiveFrom: today, rule: rule("1,5") })
    await t.test("parts are recorded one by one until the total, each with its own fee", async () => {
      const order = await place(2), total = due(order)
      const part = (method: string, amountCents: number, expectedDueCents: number, more = {}) => cash({ action: "pay", orderId: order.id, method, amountCents, expectedDueCents, ...more })
      assert.equal((await part("cash", 1000, total, { tendered: "9,99" })).status, 409)
      const before = (await shift()).totals.cash
      assert.equal((await part("cash", 1000, total, { tendered: "50" })).status, 200)
      assert.equal(Math.round(((await shift()).totals.cash - before) * 100), 1000)
      // Unpaid until the last part: it cannot be handed over.
      await prepare(order)
      assert.equal((await find(order.id)).paid, false)
      assert.ok("error" in await changeOrder(order.id, { status: "completed" }, audit))
      assert.match((await part("credit", total, total - 1000)).error!, /passa do saldo/)
      assert.match((await part("credit", 1000, total)).error!, /saldo mudou/)
      // The same tap many times, then two screens charging the balance at once.
      const once = { requestId: randomUUID() }
      assert.deepEqual((await Promise.all([1, 2, 3].map(() => part("credit", 1005, total - 1000, once)))).map(r => r.status), [200, 200, 200])
      const rest = total - 2005
      const race = await Promise.all(["debit", "pix"].map(method => part(method, rest, rest)))
      assert.deepEqual(race.map(r => r.status).sort(), [200, 409])
      const paid = await find(order.id)
      assert.equal(paid.paid, true)
      assert.equal(paid.receipt!.parts!.length, 3)
      const credit = await db.payment.findFirstOrThrow({ where: { orderId: order.id, method: "credit" } })
      assert.deepEqual([credit.fee!.toFixed(2), credit.net!.toFixed(2)], ["1.01", "9.04"]) // 10% of 10,05 is 1,005
      assert.ok("order" in await changeOrder(order.id, { status: "completed" }, audit))
    })
    await t.test("one part can be reversed alone, reopening only its amount", async () => {
      const order = await place(), total = due(order)
      await cash({ action: "pay", orderId: order.id, method: "pix", amountCents: 500, expectedDueCents: total })
      await cash({ action: "pay", orderId: order.id, method: "debit", amountCents: total - 500, expectedDueCents: total - 500 })
      const receipt = (await shift()).receipts.find(r => r.orderId === order.id && r.method === "pix")!
      assert.equal((await cash({ action: "reverse", paymentId: receipt.id, completed: false, reason: "Pix não caiu", correctionCount: (await shift()).correctionCount })).status, 200)
      const open = await find(order.id)
      assert.deepEqual([open.paid, Math.round(open.receipt!.remaining * 100)], [false, total - 500])
      assert.equal((await cash({ action: "pay", orderId: order.id, method: "cash", tendered: "5", expectedDueCents: 500 })).status, 200)
      assert.equal((await find(order.id)).paid, true)
    })
    await t.test("a courier can bring another method, or several, only when it is said", async () => {
      await manageCourier({ action: "add", name: "Motoboy Teste" }, audit)
      const courierId = (await db.courier.findFirstOrThrow()).id
      const deliver = async () => {
        const order = await saveOrder({ ...await sale(), orderType: "Delivery", source: "Phone", delivery: { phone: "(21) 97777-0003", address: "Rua Fictícia, 30", reference: "", fee: "5.00", minutes: 30, collection: "pix", tendered: "" } }, audit, false)
        await prepare(order)
        for (const [version, action] of ["assign", "depart", "deliver"].entries()) await dispatch({ action, orderId: order.id, version, courierId }, audit)
        return order
      }
      const order = await deliver(), total = due(order)
      assert.equal((await pay(order, "credit", { courierId })).status, 409)
      assert.equal((await pay(order, "credit", { courierId, planned: "pix", amountCents: 700 })).status, 200)
      assert.equal((await find(order.id)).status, "ready")
      const second = await deliver()
      // The rest goes with the courier's other delivery, for what is left.
      assert.equal((await cash({ action: "settle", courierId, orders: [order, second].map(o => ({ orderId: o.id, revision: 0 })) })).status, 200)
      const payments = await db.payment.findMany({ where: { orderId: order.id }, orderBy: { id: "asc" } })
      assert.deepEqual(payments.map(p => [p.method, p.amount.times(100).toNumber()]), [["credit", 700], ["pix", total - 700]])
      const job = await db.delivery.findUniqueOrThrow({ where: { orderId: order.id }, include: { order: true } })
      assert.deepEqual([job.collection, job.order.status], ["pix", "completed"])
      // Turned off while the courier was out: what was agreed is still recorded as it happened.
      const late = await deliver()
      await set({ action: "methodState", id: "pix", version: 0, state: "inactive" })
      assert.equal((await pay(late, "pix", { courierId })).status, 200)
      await set({ action: "methodState", id: "pix", version: 1, state: "active" })
    })
    await t.test("a refund gives the percentage back only when the provider does", async () => {
      for (const [method, back] of [["credit", "0.50"], ["debit", "0.00"]]) {
        const order = await place(), total = due(order)
        await pay(order, method)
        await prepare(order)
        await changeOrder(order.id, { status: "completed" }, audit)
        const receipt = (await shift()).receipts.find(r => r.orderId === order.id)!
        const reply = await call("POST", "corrections", boss, { action: "refund", orderId: order.id, revision: 0, status: "completed", paymentId: receipt.id, deliveryVersion: null, amount: "5,00", reason: "Teste", shiftId: 1, confirmed: true })
        assert.equal(reply.status, 200, reply.error)
        const row = await db.orderCorrection.findFirstOrThrow({ where: { orderId: order.id } })
        assert.equal(row.feeRefund!.toFixed(2), back)
        assert.ok(total > 500)
      }
    })
    await t.test("deposits are matched once, never become sales, and keep differences visible", async () => {
      const sales = (await dailySales()).total, gross = (await finance()).days[0].gross
      const page = await receivables()
      assert.ok(page.rows.length > 4 && page.rows.every(r => r.net === r.gross - r.refunded - r.fee))
      assert.equal(page.totals.today.net, page.rows.reduce((sum, r) => sum + r.net, 0))
      assert.equal(page.rows.some(r => r.method === "cash" || r.method === "pix"), false)
      const [first, second, ...others] = page.rows
      const expected = first.net + second.net
      const command = { action: "settle", paymentIds: [first.id, second.id], expectedCents: expected, receivedCents: expected - 100, receivedOn: today, note: "" }
      assert.match((await settle(command)).error!, /Explique a diferença/)
      assert.equal((await settle({ ...command, expectedCents: expected + 1, note: "x" })).status, 409)
      assert.equal((await settle({ ...command, receivedOn: addDays(today, 1), note: "x" })).status, 409)
      const race = await Promise.all([1, 2].map(() => settle({ ...command, note: "Tarifa cobrada" })))
      assert.deepEqual(race.map(r => r.status).sort(), [200, 409])
      assert.equal((await receivables()).rows.length, others.length)
      const deposits = async () => (await call<SettlementPage>("GET", "payments/settlements", boss)).data
      let [row] = (await deposits()).rows
      assert.equal(row.difference, -100)
      // A reconciled payment cannot be reversed under the deposit.
      const reversal = { action: "reverse", paymentId: first.id, completed: true, reason: "x", correctionCount: (await shift()).correctionCount }
      assert.match((await cash(reversal)).error!, /já foi conciliado/)
      assert.equal((await settle({ action: "adjust", id: row.id, amountCents: 100, on: today, reason: "Chegou depois" })).status, 200)
      assert.equal((await settle({ action: "adjust", id: row.id, amountCents: -expected * 2, on: today, reason: "x" })).status, 409)
      ;[row] = (await deposits()).rows
      assert.equal(row.difference, 0)
      const report = await finance()
      assert.deepEqual([(await dailySales()).total, report.days[0].gross, report.payments!.settled], [sales, gross, { received: expected, expected }])
      assert.equal((await settle({ action: "cancel", id: row.id, reason: "Conta errada" })).status, 200)
      assert.equal((await settle({ action: "cancel", id: row.id, reason: "De novo" })).status, 409)
      assert.equal((await receivables()).rows.length, others.length + 2)
      assert.equal((await finance()).payments!.settled!.received, 0)
      const csv = await call<string>("GET", "payments/receivables/csv", boss)
      assert.equal(csv.data.trim().split("\r\n").length, others.length + 3)
    })
    await t.test("reports agree with each other and with the receipts", async () => {
      const report = await finance(), [day] = report.days
      const slices = report.payments!.slices
      const sum = (key: "gross" | "refunds" | "fees") => slices.reduce((total, s) => total + s[key]!, 0)
      assert.deepEqual([sum("gross"), sum("refunds"), sum("fees")], [day.gross, day.refunds, day.fees])
      assert.equal(Object.values(day.methods).reduce((a, b) => a + b, 0), day.gross - day.refunds)
      assert.equal(Math.round((await dailySales()).total * 100), day.gross - day.refunds)
      const active = await db.payment.findMany({ where: { reversedAt: null } }), backs = await db.orderCorrection.findMany()
      assert.equal(day.fees, active.reduce((total, p) => total + (p.fee?.times(100).toNumber() ?? 0), 0) - backs.reduce((total, c) => total + (c.feeRefund?.times(100).toNumber() ?? 0), 0))
      const reader = await employee("dora", ["reports.view"])
      const limited = (await call<FinanceReport>("GET", `manager/finance?from=${today}&to=${today}`, reader)).data
      assert.deepEqual([limited.days[0].fees, limited.payments!.settled, limited.payments!.debt, limited.payments!.slices.every(s => s.fees === null)], [null, null, null, true])
    })
    await t.test("closing keeps its own summary through later renames", async () => {
      const open = await shift()
      assert.equal((await cash({ action: "close", counted: "0", paymentCount: open.receipts.length, correctionCount: open.correctionCount })).status, 200)
      const slip = await db.printJob.findFirst({ where: { kind: "closing" } })
      const { version, state: _state, used: _used, id: _id, ...fields } = (await call<{ methods: { id: string; version: number; state: string; used: boolean }[] }>("GET", "payments", boss)).data.methods.find(m => m.id === "credit")!
      await set({ action: "saveMethod", id: "credit", version, fields: { ...fields, name: "Crédito novo" } })
      await set({ action: "methodState", id: "credit", version: version + 1, state: "archived" })
      const closed = await shift()
      assert.deepEqual(closed.methods, open.methods)
      assert.equal(closed.expected, open.expected)
      if (slip) for (const m of open.methods) assert.ok(slip.content.includes(m.name))
      assert.equal(manager.login, closed.closedBy)
    })
  } finally { await db.$disconnect() }
})
