// Charging on Mercado Pago's card machines from the Caixa, against a stand-in: who may connect one, one payment for each
// charge whatever is lost or repeated, refusals, cancellations, answers only the machine knows, and money that comes late.
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { fakeMercadoPago, fakeSettings } from "./fake-mercado-pago.ts"
import { audit, isolated } from "./operations.ts"
import { restaurant } from "./payment-tools.ts"
import { db } from "../server/db.ts"
import { machineStep } from "../server/payments/machines.ts"
import { saveSettings } from "../server/settings.ts"
import type { MachineCharge, PointMachine } from "../src/machineCharge.ts"

const second = 1_000, smart = "NEWLAND_N950__TESTE0001", pro = "PAX_Q92__TESTE0002"
test("the Caixa charges on a card machine and records each payment once", { skip: !isolated, timeout: 110_000 }, async t => {
  const bank = await fakeMercadoPago(); process.env.PRIMOS_MERCADO_PAGO_URL = bank.url
  const r = await restaurant(), { call, boss, set, place, due, cash } = r
  t.after(async () => { bank.close(); await db.$disconnect() })
  const terminal = async (name: string) => (await set({ action: "saveTerminal", fields: { name, provider: "Mercado Pago", identifier: "", notes: "", accountId: null, methodIds: ["credit", "debit", "pix"] } })).id!
  const a = await terminal("Balcão"), b = await terminal("Salão"), version = async (id: string) => (await db.paymentTerminal.findUniqueOrThrow({ where: { id } })).version
  const connect = async (terminalId: string, machineId: string | null, who = boss) => call<{ alone: boolean }>("POST", "payments/machines", who, { terminalId, version: await version(terminalId), machineId })
  type Order = { id: string; total: number }
  const start = (order: Order, more = {}, who = boss, id = randomUUID()) => call("POST", "cash/machines", who, { id, shiftId: 1, orderId: order.id, method: "credit", terminalId: a, expectedDueCents: due(order), ...more }).then(reply => ({ ...reply, id }))
  const decide = (id: string, action: string, who = boss) => call("POST", "cash/machines/" + id, who, { action })
  const list = async (who = boss) => (await call<{ charges: MachineCharge[] }>("GET", "cash/machines", who)).data.charges
  const modes = async (who = boss) => (await call<{ modes: Record<string, PointMachine["mode"]> }>("GET", "cash/machine-modes", who)).data.modes
  const row = (id: string) => db.machineCharge.findUniqueOrThrow({ where: { id } }), receipts = (order: Order) => db.payment.findMany({ where: { orderId: order.id, reversedAt: null } })
  /** The next question to the provider, without its usual pause. */
  const later = async (wait = 4 * second) => { await db.machineCharge.updateMany({ where: { checkAt: { not: null } }, data: { checkAt: new Date(0) } }); return machineStep(Date.now() + wait) }
  /** Sent and seen by the provider. */
  const sent = async (order: Order, more = {}) => { const reply = await start(order, more); assert.equal(reply.status, 201, reply.error); await later(0); return reply.id }
  const cashier = await r.employee("caixa", ["cash.operate"])

  await t.test("only a manager connects a machine, and only with the key saved", async () => {
    assert.equal((await call("GET", "payments/machines", cashier)).status, 403); assert.equal((await connect(a, smart, cashier)).status, 403)
    assert.match((await call("GET", "payments/machines", boss)).error!, /access token/)
    assert.match((await start(await place())).error!, /Mercado Pago/)
    await saveSettings(fakeSettings, audit)
    const { machines } = (await call<{ machines: PointMachine[] }>("GET", "payments/machines", boss)).data
    assert.deepEqual(machines.map(m => [m.model, m.serial, m.mode, m.terminalId]), [["NEWLAND N950", "TESTE0001", "alone", null], ["PAX Q92", "TESTE0002", "alone", null]])
    assert.match((await start(await place())).error!, /não recebe cobranças/)
    assert.equal((await connect(a, "NEWLAND_N950__OUTRA")).status, 409)
    assert.equal((await connect(a, smart)).status, 200); assert.equal(bank.machines.get(smart), "PDV")
    assert.match((await connect(b, smart)).error!, /já está ligada/); assert.equal((await connect(b, pro)).status, 200)
    assert.equal((await r.settings({ action: "terminalState", id: a, version: await version(a), state: "archived" })).status, 409)
    assert.deepEqual(await modes(cashier), { [a]: "integrated", [b]: "integrated" })
  })

  await t.test("a paid charge becomes one receipt of the shift, with nothing about the customer sent", async () => {
    const order = await place(), id = await sent(order), body = JSON.stringify(bank.of(id).body)
    assert.match(body, /credit_card/); assert.doesNotMatch(body, /Teste/); assert.equal(bank.of(id).amount, order.total.toFixed(2))
    assert.equal((await receipts(order)).length, 0); assert.equal((await row(id)).state, "waiting")
    // The same tap again, and another screen at the same time, charge nothing more.
    assert.equal((await start(order, {}, boss, id)).status, 201); assert.match((await start(order)).error!, /cobrança aberta/)
    bank.pay(id); await Promise.all([later(), later()])
    const [payment, ...others] = await receipts(order)
    assert.equal(others.length, 0); assert.deepEqual([payment.method, payment.terminalId, payment.shiftId, payment.recordedBy, payment.amount.toNumber()], ["credit", a, 1, "gerente", order.total])
    assert.equal((await row(id)).paymentId, payment.id); assert.equal(bank.rows.size, 1)
  })

  await t.test("while the customer may be paying, the order and the shift stay as they are", async () => {
    const order = await place(), id = await sent(order), shift = await r.shift()
    assert.match((await r.pay(order, "cash")).error!, /cobrança aberta/)
    const saved = await db.order.findUniqueOrThrow({ where: { id: order.id } })
    assert.match((await call("POST", "corrections", boss, { orderId: order.id, action: "cancel", reason: "Teste", revision: 0, status: saved.status, paymentId: null, deliveryVersion: null })).error!, /cobrança aberta/)
    assert.match((await cash({ action: "close", counted: "100", paymentCount: shift.receipts.length, correctionCount: shift.correctionCount })).error!, /cobrança aberta/)
    assert.match((await start(await place())).error!, /outra cobrança/)
    assert.equal((await connect(a, null)).status, 409)
    bank.machine(id, "failed"); await later()
    assert.equal((await row(id)).state, "refused"); assert.equal((await receipts(order)).length, 0); assert.equal((await r.pay(order, "cash")).status, 200)
  })

  await t.test("a part is charged and the rest is received another way", async () => {
    const order = await place(), id = await sent(order, { amountCents: 100 }); bank.pay(id); await later()
    assert.equal((await list()).find(c => c.id === id)!.part, true)
    assert.equal((await r.pay(order, "cash", { expectedDueCents: due(order) - 100 })).status, 200); assert.equal((await receipts(order)).length, 2)
  })

  await t.test("a cancellation is done only when the provider says so", async () => {
    const order = await place(), id = await sent(order)
    assert.equal((await decide(id, "cancel")).status, 200); assert.equal((await row(id)).state, "canceled")
    const other = await sent(order); bank.machine(other, "at_terminal")
    assert.equal((await decide(other, "cancel")).status, 200); assert.equal((await row(other)).state, "canceled")
    // This one lets go only on its own keys, and the customer paid meanwhile.
    const old = await sent(order, { terminalId: b }); bank.machine(old, "at_terminal"); await decide(old, "cancel")
    assert.equal((await row(old)).state, "waiting"); assert.equal((await receipts(order)).length, 0)
    bank.pay(old); await later(); assert.equal((await receipts(order)).length, 1)
  })

  await t.test("a lost answer never charges twice", async () => {
    const order = await place(), before = bank.rows.size; bank.will("lost")
    const id = await sent(order); bank.will("ok"); await later()
    assert.equal(bank.rows.size, before + 1); assert.equal((await row(id)).state, "waiting")
    bank.pay(id); await later(); assert.equal((await receipts(order)).length, 1)
  })

  await t.test("without internet someone looks at the machine, and a late payment is not lost", async () => {
    const order = await place(); bank.will("down"); const id = await sent(order); await later(); assert.equal((await row(id)).state, "creating")
    assert.equal((await decide(id, "approved")).status, 409)
    await later(50 * second); assert.equal((await row(id)).state, "check")
    bank.will("ok"); assert.equal((await decide(id, "declined")).status, 200); assert.equal((await row(id)).state, "failed"); assert.equal((await receipts(order)).length, 0)
    // Not approved, said someone. The machine says otherwise afterwards.
    const doubt = await sent(order); bank.machine(doubt, "action_required"); await later(); assert.equal((await row(doubt)).state, "check")
    await decide(doubt, "declined"); assert.equal((await r.pay(order, "cash")).status, 200)
    bank.pay(doubt); await later(20 * second)
    assert.match((await list()).find(c => c.id === doubt)!.problem!, /depois de encerrado/); assert.equal((await receipts(order)).length, 1)
    assert.equal((await decide(doubt, "resolved")).status, 200); assert.equal((await list()).find(c => c.id === doubt)?.problem ?? null, null)
  })

  await t.test("an answer only the machine knows is recorded on the word of whoever read it", async () => {
    const order = await place(), id = await sent(order); bank.machine(id, "action_required"); await later()
    assert.equal((await decide(id, "approved", cashier)).status, 409, "another operator's shift")
    assert.equal((await decide(id, "approved")).status, 200); assert.equal((await receipts(order)).length, 1)
    assert.equal(await db.managementEvent.count({ where: { action: "Cobrança confirmada na maquininha" } }), 1)
  })

  await t.test("a method turned off meanwhile does not lose the money", async () => {
    const order = await place(), id = await sent(order, { method: "debit" }), debit = await db.paymentMethod.findUniqueOrThrow({ where: { id: "debit" } })
    await set({ action: "methodState", id: "debit", version: debit.version, state: "inactive" }); bank.pay(id); await later()
    assert.equal((await receipts(order))[0]?.method, "debit")
  })

  await t.test("manual mode pauses only that terminal, even on a stale checkout, and PDV resumes without reconnecting", async () => {
    const blocked = await place(), pending = await place(), id = await sent(pending)
    const before = bank.calls.filter(c => c.startsWith("PATCH")).length
    bank.machines.set(smart, "STANDALONE")
    const waitMode = (mode: PointMachine["mode"]) => t.waitFor(async () => assert.equal((await modes(cashier))[a], mode), { timeout: 5000, interval: 200 })
    await waitMode("alone")
    assert.deepEqual(await modes(cashier), { [a]: "alone", [b]: "integrated" })
    assert.equal((await start(pending, {}, boss, id)).status, 201)
    bank.pay(id); await later()
    assert.equal((await receipts(pending)).length, 1)
    const denied = await start(blocked)
    assert.equal(denied.status, 409); assert.match(denied.error!, /modo manual/)
    assert.equal(await db.machineCharge.count({ where: { orderId: blocked.id } }), 0)
    assert.equal((await r.pay(blocked, "credit", { terminalId: a })).status, 200)
    bank.will("down")
    await waitMode("unknown")
    const next = await place()
    assert.match((await start(next)).error!, /modo PDV/)
    bank.machines.set(smart, "PDV"); bank.will("ok")
    await waitMode("integrated")
    const active = await sent(next); bank.pay(active); await later()
    assert.equal((await receipts(next)).length, 1)
    assert.equal(bank.calls.filter(c => c.startsWith("PATCH")).length, before)
  })

  await t.test("disconnected, the machine is recorded by hand again", async () => {
    assert.equal((await connect(b, null)).data.alone, true); assert.equal(bank.machines.get(pro), "STANDALONE")
    const order = await place()
    assert.equal((await start(order, { terminalId: b })).status, 409); assert.equal((await r.pay(order, "credit", { terminalId: b })).status, 200)
  })
})
