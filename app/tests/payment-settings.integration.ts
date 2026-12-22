import assert from "node:assert/strict"
import test from "node:test"
import { audit, isolated, sale } from "./operations.ts"
import { fields, restaurant } from "./payment-tools.ts"
import { db } from "../server/db.ts"
import { saveOrder } from "../server/orders.ts"
import type { PaymentConfig, PaymentSettings } from "../src/payments.ts"
import { roleByName } from "../server/manager.ts"
import { addDays } from "../src/payments.ts"

test("payment settings", { skip: !isolated }, async t => {
  const { call, boss, employee, settings, set, cash, place, due, pay, shift } = await restaurant()
  const read = async () => (await call<PaymentSettings>("GET", "payments", boss)).data
  const method = async (id: string) => (await read()).methods.find(m => m.id === id)!
  const live = async (headers = boss) => (await call<{ payments?: PaymentConfig }>("GET", "queue", headers)).data.payments!
  try {
    await t.test("starts as before: Dinheiro, Pix and Cartão in use, everything else waiting", async () => {
      const start = await read()
      assert.deepEqual(start.methods.map(m => [m.name, m.state]), [["Dinheiro", "active"], ["Pix", "active"], ["Crédito", "inactive"], ["Débito", "inactive"], ["Cartão", "active"], ["Fiado", "inactive"]])
      assert.equal(start.courtesies, false)
      assert.deepEqual(start.fees, [])
      const order = await place()
      for (const id of ["credit", "fiado", "unknown"]) assert.equal((await pay(order, id)).status, 409, id)
    })
    let vale = ""
    await t.test("creates, edits, copies, orders, archives and restores", async () => {
      vale = (await set({ action: "saveMethod", fields: fields({ name: "VR", receiptName: "VR" }) })).id!
      assert.equal((await method(vale)).state, "inactive")
      assert.equal((await settings({ action: "saveMethod", fields: fields({ name: " vr " }) })).status, 409)
      for (const category of ["cash", "customerCredit"]) assert.equal((await settings({ action: "saveMethod", fields: fields({ name: "Outro caixa", category: category as "cash" }) })).status, 409)
      assert.equal((await settings({ action: "saveMethod", fields: { ...fields({}), icon: "https://example.com/x.png" } })).status, 400)
      assert.equal((await settings({ action: "saveMethod", fields: fields({ name: "Sem pedido", dineIn: false, pickup: false, delivery: false }) })).status, 409)
      // Two managers saving over the same version: one wins, the other must look again.
      const { version } = await method(vale)
      const both = await Promise.all(["VR Refeição", "VR Vale"].map(name => settings({ action: "saveMethod", id: vale, version, fields: fields({ name }) })))
      assert.deepEqual(both.map(r => r.status).sort(), [200, 409])
      const copy = await set({ action: "duplicateMethod", id: vale, name: "Alelo" })
      assert.deepEqual([(await method(copy.id!)).category, (await method(copy.id!)).state], ["meal", "inactive"])
      const ids = (await read()).methods.map(m => m.id)
      await set({ action: "orderMethods", ids: [vale, ...ids.filter(id => id !== vale)] })
      assert.equal((await live()).methods[0].id, vale)
      assert.equal((await settings({ action: "orderMethods", ids: ids.slice(1) })).status, 409)
      await set({ action: "methodState", id: copy.id!, version: 0, state: "archived" })
      assert.equal((await settings({ action: "methodState", id: copy.id!, version: 0, state: "active" })).status, 409)
      await set({ action: "methodState", id: copy.id!, version: 1, state: "inactive" })
      for (const [id, state] of [["cash", "archived"], ["fiado", "archived"]]) assert.equal((await settings({ action: "methodState", id, version: 0, state })).status, 409)
    })
    await t.test("a method turned off meanwhile is refused, never replaced, and stays readable", async () => {
      await set({ action: "methodState", id: vale, version: (await method(vale)).version, state: "active" })
      const paid = await place()
      const { name } = await method(vale)
      assert.equal((await pay(paid, vale, { methodVersion: (await method(vale)).version })).status, 200)
      const open = await place()
      const { version } = await method(vale)
      await set({ action: "methodState", id: vale, version, state: "inactive" })
      const late = await pay(open, vale, { methodVersion: version })
      assert.equal(late.status, 409)
      assert.match(late.error!, /não está mais disponível/)
      assert.equal(await db.payment.count({ where: { orderId: open.id } }), 0)
      await set({ action: "saveMethod", id: vale, version: version + 1, fields: fields({ name: "Novo nome" }) })
      const receipt = (await shift()).receipts.find(r => r.orderId === paid.id)!
      assert.equal(receipt.methodName, name)
      // Its category is part of the recorded payments now.
      assert.equal((await settings({ action: "saveMethod", id: vale, version: version + 2, fields: fields({ name: "Novo nome", category: "wallet" }) })).status, 409)
    })
    await t.test("each method follows its channels, kinds of order, roles and confirmation", async () => {
      const role = await employee("ana", ["orders.view", "orders.create", "cash.operate", "cash.allShifts"])
      await set({ action: "saveMethod", id: vale, version: (await method(vale)).version, fields: fields({ name: "VR", pickup: false, confirm: true, roleIds: [] }) })
      await set({ action: "methodState", id: vale, version: (await method(vale)).version, state: "active" })
      assert.match((await pay(await place(), vale, { confirmed: true })).error!, /não é aceito neste tipo de pedido/)
      const table = async () => place(1, { orderType: "Dine in" })
      assert.match((await pay(await table(), vale)).error!, /Confirme/)
      assert.equal((await pay(await table(), vale, { confirmed: true })).status, 200)
      const other = await roleByName("Cozinha")
      await set({ action: "saveMethod", id: vale, version: (await method(vale)).version, fields: fields({ name: "VR", roleIds: [other] }) })
      assert.match((await pay(await table(), vale, {}, role)).error!, /função não pode/)
      assert.equal((await pay(await table(), vale)).status, 200)
    })
    await t.test("terminals: the only one is taken, several must be chosen when it matters", async () => {
      const [stone, inter] = [await set({ action: "saveAccount", fields: { name: "Conta A", institution: "Banco Teste", notes: "" } }), await set({ action: "saveAccount", fields: { name: "Conta B", institution: "", notes: "" } })].map(r => r.id!)
      const terminal = async (name: string, accountId: string | null, methodIds = ["credit", "debit"]) => (await set({ action: "saveTerminal", fields: { name, provider: "Teste", identifier: "", notes: "", accountId, methodIds } })).id!
      await set({ action: "splitCards" })
      assert.deepEqual((await live()).methods.filter(m => m.active).map(m => m.id).sort(), ["cash", "credit", "debit", "pix", vale].sort())
      const one = await terminal("Stone 01", stone)
      const single = await place()
      assert.equal((await pay(single, "credit")).status, 200)
      assert.deepEqual((await db.payment.findMany({ where: { orderId: single.id } })).map(p => [p.terminalName, p.accountName, p.category]), [["Stone 01", "Conta A", "credit"]])
      const two = await terminal("Stone 02", inter)
      const order = await place()
      assert.match((await pay(order, "credit")).error!, /Escolha a maquininha/)
      assert.match((await pay(order, "pix", { terminalId: two })).error!, /não aceita Pix/)
      assert.equal((await pay(order, "credit", { terminalId: two })).status, 200)
      // Only the terminal was wrong: corrected like a method, with the original kept.
      const receipt = (await shift()).receipts.find(r => r.orderId === order.id)!
      const fix = { action: "replace", paymentId: receipt.id, method: "credit", reason: "Outra máquina", correctionCount: (await shift()).correctionCount }
      assert.equal((await cash({ ...fix, terminalId: two })).status, 409)
      assert.equal((await cash({ ...fix, terminalId: one })).status, 200)
      assert.deepEqual((await shift()).receipts.filter(r => r.orderId === order.id).map(r => [r.terminal, !!r.reversal]), [["Stone 01", false], ["Stone 02", true]])
      assert.match((await settings({ action: "accountState", id: stone, version: 0, state: "archived" })).error!, /Stone 01/)
      await set({ action: "terminalState", id: two, version: 0, state: "archived" })
      assert.equal((await pay(await place(), "debit", { terminalId: two })).status, 409)
    })
    await t.test("fees start today or later, a terminal's rule wins, and past payments keep theirs", async () => {
      const { today, terminals } = await read()
      const terminalId = terminals.find(t => t.name === "Stone 01")!.id
      const rule = (percent: string, fixed = "0") => ({ percent, fixed, settlementDays: 1, businessDays: false, refundable: false })
      const fee = async (order: { id: string }) => { const p = await db.payment.findFirstOrThrow({ where: { orderId: order.id } }); return [p.fee?.toFixed(2) ?? null, p.net?.toFixed(2) ?? null, p.settlesOn?.toISOString().slice(0, 10) ?? null] }
      const before = await place()
      assert.equal((await pay(before, "credit")).status, 200)
      assert.deepEqual(await fee(before), [null, null, null])
      assert.equal((await settings({ action: "addFee", methodId: "credit", terminalId: null, effectiveFrom: addDays(today, -1), rule: rule("1") })).status, 409)
      assert.equal((await settings({ action: "addFee", methodId: "cash", terminalId: null, effectiveFrom: today, rule: rule("1") })).status, 409)
      await set({ action: "addFee", methodId: "credit", terminalId: null, effectiveFrom: today, rule: rule("10") })
      const plain = await place(1), total = due(plain)
      assert.equal((await pay(plain, "credit")).status, 200)
      const expected = Math.round(total / 10)
      assert.deepEqual(await fee(plain), [(expected / 100).toFixed(2), ((total - expected) / 100).toFixed(2), addDays(today, 1)])
      await set({ action: "addFee", methodId: "credit", terminalId, effectiveFrom: today, rule: rule("0", "0,50") })
      const own = await place()
      assert.equal((await pay(own, "credit")).status, 200)
      assert.equal((await fee(own))[0], "0.50")
      const later = await set({ action: "addFee", methodId: "credit", terminalId, effectiveFrom: addDays(today, 5), rule: rule("50") })
      const same = await place()
      assert.equal((await pay(same, "credit")).status, 200)
      assert.equal((await fee(same))[0], "0.50")
      const scheduled = later.settings.fees!.at(-1)!
      await set({ action: "removeFee", id: scheduled.id })
      assert.equal((await settings({ action: "removeFee", id: scheduled.id - 1 })).status, 409)
      await set({ action: "addFee", methodId: "credit", terminalId, effectiveFrom: today, rule: null })
      const back = await place()
      assert.equal((await pay(back, "credit")).status, 200)
      assert.equal((await fee(back))[0], (expected / 100).toFixed(2))
      assert.deepEqual(await fee(before), [null, null, null])
    })
    await t.test("access: settings, fees and what each screen receives", async () => {
      const cashier = await employee("bia", ["orders.view", "orders.create", "cash.operate"])
      const setter = await employee("caio", ["payments.manage"])
      for (const [verb, path] of [["GET", "payments"], ["GET", "payments/receivables?view=today"], ["GET", "payments/settlements"], ["GET", "credit"]]) assert.equal((await call(verb, path, cashier)).status, 403, path)
      assert.equal((await settings({ action: "courtesies", enabled: true }, cashier)).status, 403)
      assert.equal((await call<PaymentSettings>("GET", "payments", setter)).data.fees, null)
      assert.equal((await settings({ action: "removeFee", id: 1 }, setter)).status, 403)
      const seen = JSON.stringify(await live(cashier))
      for (const secret of ["percent", "accountId", "notes", "Conta A"]) assert.equal(seen.includes(secret), false, secret)
      // The last method people can pay with cannot be turned off.
      for (const m of (await read()).methods.filter(m => m.state === "active" && m.id !== "cash")) await set({ action: "methodState", id: m.id, version: m.version, state: "inactive" })
      assert.match((await settings({ action: "methodState", id: "cash", version: 0, state: "inactive" })).error!, /pelo menos uma/)
      const events = await db.managementEvent.findMany({ where: { action: { contains: "agamento" } } })
      assert.ok(events.length > 8 && events.every(e => e.actor === audit.actor))
      assert.equal(events.some(e => /%|R\$/.test(e.detail)), false, "the log shows no fees")
      // A delivery cannot be planned with a method that is off.
      const delivery = { phone: "(21) 97777-0003", address: "Rua Fictícia, 30", reference: "", fee: "5.00", minutes: 30, collection: "pix", tendered: "" }
      await assert.rejects(saveOrder({ ...await sale(), orderType: "Delivery", source: "Phone", delivery }, audit, false), /Pix não está disponível/)
    })
  } finally { await db.$disconnect() }
})
