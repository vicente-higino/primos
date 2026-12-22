import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { audit, isolated, manager, sale } from "./operations.ts"
import { restaurant } from "./payment-tools.ts"
import { drawer } from "../server/cash.ts"
import { db } from "../server/db.ts"
import { setPin } from "../server/approval.ts"
import { dailySales } from "../server/manager.ts"
import { productReport } from "../server/profit.ts"
import { changeOrder, listOrders, saveOrder } from "../server/orders.ts"
import type { CreditStatement } from "../src/credit.ts"
import { financialDate, type FinanceReport } from "../src/finance.ts"

test("Fiado, Cortesia and the blind count", { skip: !isolated }, async t => {
  const { call, boss, employee, set, cash, place, due, pay, shift, secret } = await restaurant()
  const today = financialDate(Date.now())
  const customer = await db.customer.create({ data: { name: "Cliente Fictícia", searchName: "cliente ficticia", phone: "21977770001", addresses: [], actor: audit.actor } })
  const tab = async (quantity = 1) => saveOrder({ ...await sale(quantity), customer: customer.name, customerId: customer.id, customerVersion: 1 }, audit, false)
  const credit = (body: Record<string, unknown>, headers = boss) => call("POST", "credit", headers, { customerId: customer.id, ...body })
  const account = async () => (await call<{ account: CreditStatement }>("GET", "credit/" + customer.id, boss)).data.account
  const find = async (id: string) => (await listOrders()).find(o => o.id === id)!
  const reverse = async (paymentId: number, more = {}) => cash({ action: "reverse", paymentId, completed: false, reason: "Teste", correctionCount: (await shift()).correctionCount, ...more })
  const courtesy = (body: Record<string, unknown>, headers = boss) => call("POST", "courtesies", headers, { requestId: randomUUID(), revision: 0, reason: "Aniversário", ...body })
  const finance = async () => (await call<FinanceReport>("GET", `manager/finance?from=${today}&to=${today}`, boss)).data.days[0]
  const unit = due(await sale())
  try {
    await t.test("off until a manager turns it on, and only for customers with an account and limit", async () => {
      const order = await tab()
      assert.match((await pay(order, "fiado")).error!, /não está mais disponível/)
      await set({ action: "methodState", id: "fiado", version: 0, state: "active" })
      assert.match((await pay(order, "fiado")).error!, /não tem conta/)
      assert.match((await pay(await place(), "fiado")).error!, /cliente cadastrado/)
      assert.equal((await credit({ action: "terms", limit: (unit * 2 / 100).toFixed(2), dueDays: 30 })).status, 200)
      assert.equal((await credit({ action: "terms", limit: "1", dueDays: 30 })).status, 409)
      // Three orders at once against a limit for two.
      const orders = [order, await tab(), await tab()]
      const race = await Promise.all(orders.map(o => pay(o, "fiado")))
      assert.deepEqual(race.map(r => r.status).sort(), [200, 200, 409])
      assert.match(race.find(r => r.status === 409)!.error!, /Limite do fiado insuficiente/)
      const { balance, available, overdue } = await account()
      assert.deepEqual([balance, available, overdue], [unit * 2, 0, 0])
    })
    await t.test("a purchase is a sale and not drawer money; a repayment is money and not a sale", async () => {
      const before = await finance(), drawerBefore = await shift(), sold = (await dailySales()).total
      assert.deepEqual([before.gross, before.credit, before.repaid], [unit * 2, unit * 2, 0])
      assert.equal(drawerBefore.expected, 100)
      const repay = { action: "repay", customerId: customer.id, method: "cash", tendered: "50", amountCents: 700, expectedDebtCents: unit * 2 }
      assert.equal((await cash({ ...repay, method: "fiado", tendered: undefined })).status, 409)
      assert.match((await cash({ ...repay, amountCents: unit * 2 + 1, tendered: "1000" })).error!, /passa da dívida/)
      const once = { ...repay, requestId: randomUUID() }
      assert.deepEqual((await Promise.all([cash(once), cash(once)])).map(r => r.status), [200, 200])
      assert.match((await cash(repay)).error!, /A dívida mudou/)
      assert.equal((await account()).balance, unit * 2 - 700)
      const after = await finance(), drawerAfter = await shift()
      assert.deepEqual([after.gross, after.repaid, (await dailySales()).total], [before.gross, 700, sold])
      assert.deepEqual([drawerAfter.expected, drawerAfter.repaid], [107, 7])
      // Undone, the debt returns.
      assert.equal((await reverse(drawerAfter.receipts.find(r => !r.orderId)!.id)).status, 200)
      assert.deepEqual([(await account()).balance, (await shift()).expected], [unit * 2, 100])
    })
    await t.test("reversals, refunds and cancellations lower the debt, never edit it", async () => {
      const [first, second] = (await shift()).receipts.filter(r => r.method === "fiado")
      assert.equal((await reverse(first.id)).status, 200)
      assert.equal((await account()).balance, unit)
      const order = await find(second.orderId!)
      const cancel = await call("POST", "corrections", boss, { action: "cancel", orderId: order.id, revision: 0, status: order.status, paymentId: second.id, deliveryVersion: null, reason: "Desistiu", shiftId: 1, confirmed: true })
      assert.equal(cancel.status, 200, cancel.error)
      const { balance, entries } = await account()
      assert.equal(balance, 0)
      assert.deepEqual(entries.map(e => e.kind), ["sale", "sale", "repayment", "reversal", "reversal", "refund"])
      assert.equal((await shift()).expected, 100)
    })
    await t.test("overdue, adjustments, blocking and who may do them", async () => {
      assert.equal((await pay(await tab(), "fiado")).status, 200)
      await db.creditEntry.updateMany({ where: { kind: "sale" }, data: { dueOn: new Date("2026-01-01") } })
      assert.equal((await account()).overdue, unit)
      const cashier = await employee("ana", ["orders.view", "cash.operate", "cash.allShifts"])
      assert.equal((await credit({ action: "block", version: 0, blocked: true }, cashier)).status, 403)
      assert.equal((await cash({ action: "repay", customerId: customer.id, method: "pix", amountCents: 1, expectedDebtCents: unit }, cashier)).status, 403)
      assert.equal((await call("GET", "credit/" + customer.id, cashier)).status, 403)
      assert.equal((await call("GET", `credit/${customer.id}/available`, cashier)).status, 200)
      assert.equal((await credit({ action: "block", version: 0, blocked: true })).status, 200)
      assert.match((await pay(await tab(), "fiado")).error!, /bloqueado/)
      const adjust = { action: "adjust", amountCents: -100, expectedDebtCents: unit, reason: "Acordo" }
      assert.equal((await credit({ ...adjust, reason: " " })).status, 409)
      assert.equal((await credit(adjust)).status, 200)
      assert.equal((await credit(adjust)).status, 409)
      assert.equal((await account()).balance, unit - 100)
      // A debt already paid and then refunded leaves credit, which a new purchase uses and an adjustment can return.
      const paid = await db.customer.create({ data: { name: "Outro Fictício", searchName: "outro ficticio", phone: "21977770002", addresses: [], actor: audit.actor } })
      const own = (body: Record<string, unknown>) => credit({ customerId: paid.id, ...body })
      const balance = async () => (await call<{ account: CreditStatement }>("GET", "credit/" + paid.id, boss)).data.account
      await own({ action: "terms", limit: "500", dueDays: 0 })
      const bought = await saveOrder({ ...await sale(), customer: paid.name, customerId: paid.id, customerVersion: 1 }, audit, false)
      assert.equal((await pay(bought, "fiado")).status, 200)
      assert.equal((await cash({ action: "repay", customerId: paid.id, method: "pix", amountCents: unit, expectedDebtCents: unit })).status, 200)
      const receipt = (await shift()).receipts.find(r => r.orderId === bought.id)!
      assert.equal((await call("POST", "corrections", boss, { action: "cancel", orderId: bought.id, revision: 0, status: "new", paymentId: receipt.id, deliveryVersion: null, reason: "Desistiu", shiftId: 1, confirmed: true })).status, 200)
      assert.deepEqual([(await balance()).balance, (await balance()).available], [-unit, 50_000 + unit])
      assert.equal((await own({ action: "adjust", amountCents: 100, expectedDebtCents: -unit, reason: "Devolvido em dinheiro" })).status, 200)
      assert.equal((await own({ action: "adjust", amountCents: -100, expectedDebtCents: 100 - unit, reason: "x" })).status, 409)
      await assert.rejects(db.creditEntry.create({ data: { customerId: customer.id, kind: "sale", amount: -1, actor: "x", deviceId: "x" } }))
    })
    await t.test("a Cortesia settles the order without touching money, and needs authority and a reason", async () => {
      const order = await place(2), total = due(order)
      const grant = { action: "grant", orderId: order.id, amountCents: 500, expectedDueCents: total }
      assert.match((await courtesy(grant)).error!, /desativadas/)
      await set({ action: "courtesies", enabled: true })
      assert.equal((await courtesy({ ...grant, reason: "  " })).status, 409)
      assert.equal((await courtesy({ ...grant, amountCents: total + 1 })).status, 409)
      const cashier = await employee("bia", ["orders.view", "orders.create", "cash.operate", "cash.allShifts"])
      assert.equal((await courtesy(grant, cashier)).status, 403)
      await setPin(manager.login, secret, "4826", audit.deviceId)
      assert.equal((await courtesy({ ...grant, approval: { login: manager.login, pin: "9999" } }, cashier)).status, 403)
      const money = await shift()
      assert.equal((await courtesy({ ...grant, approval: { login: manager.login, pin: "4826" } }, cashier)).status, 200)
      assert.deepEqual([(await db.courtesy.findFirstOrThrow()).approvedBy, (await shift()).expected, (await shift()).totals], [manager.login, money.expected, money.totals])
      assert.match((await pay(order, "pix")).error!, /saldo mudou/)
      assert.equal((await pay(order, "pix", { expectedDueCents: total - 500 })).status, 200)
      assert.equal((await find(order.id)).paid, true)
      // Whole order: the kitchen and stock carry on, and it can be handed over.
      const free = await place()
      assert.equal((await courtesy({ ...grant, orderId: free.id, amountCents: unit, expectedDueCents: unit })).status, 200)
      assert.match((await pay(free, "pix")).error!, /cortesia/)
      for (const { station } of free.stationTasks) for (const status of ["preparing", "ready"] as const) await changeOrder(free.id, { station, status }, audit)
      assert.ok("order" in await changeOrder(free.id, { status: "completed" }, audit))
      assert.equal((await courtesy({ action: "revoke", orderId: free.id })).status, 409)
      const day = await finance()
      assert.equal(day.courtesies, 500 + unit)
      assert.equal(day.gross - day.refunds, unit + total - 500) // the Fiado purchase still owed, and the Pix
      const products = await productReport(today, today)
      assert.deepEqual([products.free, products.products.reduce((sum, p) => sum + p.discounts, 0)], [{ orders: 1, total: unit }, 500])
      const undone = await place()
      // Given whole before leaving, a delivery collects nothing. Undone, it collects what was agreed, change included.
      const trip = await saveOrder({ ...await sale(), orderType: "Delivery", source: "Phone", delivery: { phone: "(21) 97777-0003", address: "Rua Fictícia, 30", reference: "", fee: "5.00", minutes: 30, collection: "cash", tendered: "200" } }, audit, false)
      assert.match((await courtesy({ ...grant, orderId: trip.id, amountCents: 100, expectedDueCents: due(trip) })).error!, /cortesia parcial/)
      const job = async () => { const row = await db.delivery.findUniqueOrThrow({ where: { orderId: trip.id } }); return [row.collection, row.tendered?.toNumber() ?? null] }
      assert.equal((await courtesy({ ...grant, orderId: trip.id, amountCents: due(trip), expectedDueCents: due(trip) })).status, 200)
      assert.deepEqual(await job(), ["prepaid", null])
      assert.equal((await courtesy({ action: "revoke", orderId: trip.id })).status, 200)
      assert.deepEqual(await job(), ["cash", 200])
      await courtesy({ ...grant, orderId: undone.id, amountCents: 100, expectedDueCents: unit })
      assert.equal((await courtesy({ action: "revoke", orderId: undone.id })).status, 200)
      assert.equal((await pay(undone, "pix")).status, 200)
    })
    await t.test("whoever counts the drawer is not told what it holds, by any route", async () => {
      const open = await shift()
      await cash({ action: "close", counted: "100", paymentCount: open.receipts.length, correctionCount: open.correctionCount })
      const eva = await employee("eva", ["orders.view", "orders.create", "cash.operate", "cash.correct", "reports.view"])
      assert.equal((await cash({ action: "open", opening: "30", shiftId: undefined }, eva)).status, 200)
      const { id: shiftId } = await db.cashShift.findFirstOrThrow({ where: { closedAt: null } })
      assert.equal((await pay(await place(), "cash", { shiftId }, eva)).status, 200)
      const seen = (await call<{ cash: { expected: number | null; totals: Record<string, number>; methods: { method: string }[] } }>("GET", "queue", eva)).data.cash
      assert.deepEqual([seen.expected, "cash" in seen.totals, seen.methods.some(m => m.method === "cash")], [null, false, false])
      const overview = (await call<{ report: unknown; blind?: boolean }>("GET", "manager", eva)).data
      assert.deepEqual([overview.report, overview.blind], [null, true])
      for (const path of ["finance", "products", "peaks"]) {
        const reply = await call("GET", `manager/${path}?from=${today}&to=${today}`, eva)
        assert.equal(reply.status, 409, path)
        assert.match(reply.error!, /Feche seu caixa/)
      }
      assert.equal((await call("GET", "manager/finance?from=2026-01-01&to=2026-01-02", eva)).status, 200)
      const all = (await drawer(manager))!
      assert.equal(all.expected, 30 + unit / 100)
      assert.equal((await cash({ action: "close", shiftId, counted: "30", paymentCount: 1, correctionCount: 0 }, eva)).status, 200)
      assert.equal((await call("GET", `manager/finance?from=${today}&to=${today}`, eva)).status, 200)
    })
  } finally { await db.$disconnect() }
})
