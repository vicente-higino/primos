// Pix confirmed by a provider, against a stand-in of Mercado Pago: the kitchen waits for its answer, money is recorded once
// and outside the drawer, and nothing goes back without someone who may refund.
import assert from "node:assert/strict"
import test from "node:test"
import { fakeMercadoPago, fakeSettings } from "./fake-mercado-pago.ts"
import { audit, isolated } from "./operations.ts"
import { store } from "./store-tools.ts"
import { createBackup } from "../server/backups.ts"
import { drawer as cashDrawer } from "../server/cash.ts"
import { db } from "../server/db.ts"
import { stationQueue } from "../server/orders.ts"
import { restoreBackup } from "../server/restore.ts"
import { saveSettings, settingValues } from "../server/settings.ts"
import { pixStep } from "../server/store/charges.ts"
import type { StoreConfig } from "../src/store/config.ts"

const minute = 60_000
test("pix confirmed by a provider", { skip: !isolated, timeout: 110_000 }, async t => {
  const pix: StoreConfig["pix"] = { on: true, key: "529.982.247-25", name: "Primos Teste", city: "Nova Iguaçu", method: "pix", minutes: 15 }
  const bank = await fakeMercadoPago(); process.env.PRIMOS_MERCADO_PAGO_URL = bank.url
  const s = await store({ pix }), { call, boss, pay, line, plain } = s
  t.after(() => { bank.close(); return s.close() })
  await saveSettings(fakeSettings, audit)
  const now = { method: "pix", prepay: true }
  const order = (id: string) => db.order.findUniqueOrThrow({ where: { id }, include: { delivery: true, payments: true, stationTasks: true, charges: { include: { refunds: true }, orderBy: { createdAt: "asc" } } } })
  const cooking = async (id: string) => (await Promise.all((await order(id)).stationTasks.map(x => stationQueue(x.station)))).flat().some(o => o.id === id)
  const soon = () => pixStep(Date.now() + 2 * minute), returns = async () => (await s.inbox()).returns
  /** An accepted order whose code is ready. */
  const waiting = async (more = {}) => { const made = await s.accepted({ ...now, ...more }); await pixStep(); return { ...made, charge: (await order(made.orderId)).charges[0] } }
  const paid = async (more = {}) => { const made = await waiting(more); bank.pay(made.charge.id); await soon(); return made }

  await t.test("the customer gets the provider's code, which carries nothing about them", async () => {
    const { input, orderId, charge } = await waiting({ kind: "delivery" }), track = await s.track(input.token), row = bank.of(charge.id)
    assert.equal(track.pix?.code, charge.payload); assert.ok(track.pix?.automatic); assert.doesNotMatch(track.pix!.code!, /52998224725/)
    assert.equal(Number(row.amount) * 100, input.expectedCents); assert.equal(row.minutes, "PT30M")
    const sent = JSON.stringify(row.body); for (const secret of [input.name, input.phone, input.place!.street]) assert.ok(!sent.includes(secret)); assert.match(sent, /pix@exemplo\.test/)
    assert.equal(await cooking(orderId), false); await pixStep(); await soon(); assert.equal(await cooking(orderId), false); assert.equal((await order(orderId)).charges.length, 1)
  })

  await t.test("the confirmation starts the kitchen by itself, once, and stays out of the drawer", async () => {
    const before = await cashDrawer({ login: audit.actor, role: { id: 1, name: "Gerente" }, permissions: ["cash.operate", "cash.allShifts"] } as never)
    const { input, orderId } = await paid(); await Promise.all([soon(), soon(), soon()])
    const after = await order(orderId); assert.ok(await cooking(orderId)); assert.equal(after.awaitingPix, false)
    assert.equal(after.payments.length, 1); const [payment] = after.payments; assert.equal(payment.shiftId, null); assert.equal(payment.recordedBy, null); assert.equal(Number(payment.amount) * 100, input.expectedCents); assert.equal(after.charges[0].paymentId, payment.id)
    const track = await s.track(input.token); assert.ok(track.paid); assert.equal(track.pix, null)
    const drawer = await cashDrawer({ login: audit.actor, role: { id: 1, name: "Gerente" }, permissions: ["cash.operate", "cash.allShifts"] } as never); assert.deepEqual(drawer!.totals, before!.totals); assert.equal(drawer!.receipts.length, before!.receipts.length)
    assert.equal((await pay({ id: orderId, total: +after.total }, "pix", { revision: after.revision })).status, 409, "nobody charges it again")
  })

  await t.test("it needs no open shift", async () => {
    const made = await waiting(); await db.cashShift.updateMany({ data: { closedAt: new Date(), closedBy: audit.actor, counted: 100, expected: 100 } }); bank.pay(made.charge.id); await soon()
    assert.ok(await cooking(made.orderId)); await db.cashShift.updateMany({ data: { closedAt: null, closedBy: null, counted: null, expected: null } })
  })

  await t.test("a notice only makes it look, and a false one does nothing", async () => {
    const { orderId, charge } = await waiting(), { externalId } = await db.pixCharge.findUniqueOrThrow({ where: { id: charge.id } })
    const tell = async ({ path, headers }: ReturnType<typeof bank.notice>) => (await fetch(s.origin + "/api/store/" + path, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({ action: "order.processed", data: { id: externalId, status: "processed" } }) })).status
    assert.equal(await tell(bank.notice(externalId!, "outro-segredo-qualquer")), 404); assert.equal(await tell({ ...bank.notice("ORDOUTRO"), path: bank.notice(externalId!).path }), 404)
    assert.equal(await tell(bank.notice(externalId!)), 200); await pixStep(); assert.equal(await cooking(orderId), false, "the words of a notice are not a payment")
    bank.pay(charge.id); assert.equal(await tell(bank.notice(externalId!)), 200)
    for (let i = 0; i < 50 && !await cooking(orderId); i++) await new Promise(r => setTimeout(r, 50))
    assert.ok(await cooking(orderId)); assert.equal((await order(orderId)).payments.length, 1)
  })

  await t.test("a lost answer never makes a second charge", async () => {
    const { input, orderId } = await s.accepted(now), had = bank.rows.size; bank.will("lost"); await pixStep()
    // The search still answers, so the charge is found by its reference.
    bank.will("ok"); await pixStep(Date.now() + 15_000); const o = await order(orderId)
    assert.equal(bank.rows.size, had + 1); assert.equal(o.charges.length, 1); assert.equal(o.charges[0].state, "waiting"); assert.ok((await s.track(input.token)).pix?.code)
  })

  await t.test("without the provider, the restaurant's own key takes over and what was made is canceled", async () => {
    for (const mode of ["down", "refuse", "forbidden"] as const) {
      const { input, orderId } = await s.accepted({ ...now, lines: [line(plain[1])] }); bank.will(mode); await pixStep()
      if (mode !== "refuse") { const wait = (await s.track(input.token)).pix!; assert.ok(wait.preparing); assert.equal(wait.code, null); await soon() }
      const track = await s.track(input.token); assert.ok(track.pix?.code?.includes("52998224725"), mode); assert.equal(track.pix?.automatic, false); assert.equal(track.pix?.preparing, false)
      bank.will("ok"); await soon(); assert.ok((await s.track(input.token)).pix?.code?.includes("52998224725"), "it does not change under the customer"); assert.equal((await order(orderId)).charges.length, 1)
      const o = await order(orderId); assert.equal((await pay({ id: orderId, total: +o.total }, "pix", { revision: o.revision })).status, 200); assert.ok(await cooking(orderId))
    }
    // Its answers got lost for so long that the customer moved on. The charge must not stay payable.
    const { orderId } = await s.accepted(now); bank.will("down"); await pixStep(); bank.will("ok")
    await db.pixCharge.updateMany({ where: { orderId }, data: { createdAt: new Date(Date.now() - 5 * minute) } }); const [{ id }] = (await order(orderId)).charges
    await db.pixCharge.update({ where: { id }, data: { state: "failed", cancelAsked: true } }); await fetch(bank.url + "/v1/orders", { method: "POST", headers: { authorization: "Bearer APP_USR-x", "x-idempotency-key": id }, body: JSON.stringify({ total_amount: Number((await order(orderId)).total).toFixed(2), transactions: { payments: [{ expiration_time: "PT30M" }] } }) })
    await soon(); assert.equal(bank.of(id).status, "canceled"); assert.equal((await order(orderId)).charges[0].state, "canceled")
  })

  await t.test("recorded by hand first, the same money counts once", async () => {
    const { orderId, charge } = await waiting(), o = await order(orderId); bank.pay(charge.id)
    assert.equal((await pay({ id: orderId, total: +o.total }, "pix", { revision: o.revision })).status, 200); await soon()
    const after = await order(orderId); assert.equal(after.payments.length, 1); assert.equal(after.charges[0].paymentId, after.payments[0].id); assert.equal(after.charges[0].problem, null)
  })

  await t.test("a changed total gets a new code", async () => {
    const { input, orderId, charge } = await waiting(), o = await order(orderId), half = Math.floor(+o.total * 50)
    assert.equal((await pay({ id: orderId, total: +o.total }, "cash", { revision: o.revision, amountCents: half })).status, 200)
    await pixStep(); await pixStep(); assert.equal(bank.of(charge.id).status, "canceled")
    const track = await s.track(input.token), last = (await order(orderId)).charges.at(-1)!; assert.equal(track.pix?.cents, input.expectedCents - half); assert.equal(track.pix?.code, last.payload); assert.notEqual(last.id, charge.id)
    bank.pay(last.id); await soon(); assert.ok(await cooking(orderId)); assert.equal((await order(orderId)).payments.length, 2)
  })

  await t.test("charged at the door, canceled or late: the code stops working", async () => {
    const door = await waiting({ kind: "delivery" }); assert.equal((await call("POST", "online/charge-later", boss, { orderId: door.orderId, revision: 0 })).status, 200); await pixStep(); assert.equal(bank.of(door.charge.id).status, "canceled")
    const gone = await waiting(); assert.equal((await s.correct(gone.orderId, { action: "cancel" })).status, 200); await pixStep(); assert.equal(bank.of(gone.charge.id).status, "canceled")
    const slow = await waiting(); await db.onlineOrder.update({ where: { id: slow.input.id }, data: { payBy: new Date(Date.now() - 5 * minute) } }); assert.equal((await s.track(slow.input.token)).pix?.code, null)
    await pixStep(); assert.equal(bank.of(slow.charge.id).status, "canceled"); assert.equal((await order(slow.orderId)).canceledAt, null); assert.equal(await cooking(slow.orderId), false, "it waits for a person")
    assert.deepEqual(await returns(), [])
  })

  await t.test("money for a canceled order waits for someone who may refund", async () => {
    const { orderId, charge } = await waiting(); bank.pay(charge.id); assert.equal((await s.correct(orderId, { action: "cancel" })).status, 200); await soon()
    const [row] = await returns(); assert.equal(row.id, charge.id); assert.match(row.reason, /cancelamento/); assert.equal((await order(orderId)).payments.length, 0); assert.equal(bank.of(charge.id).refunds.length, 0, "nothing goes back by itself")
    const clerk = await s.employee("so-pedidos", ["online.view", "online.accept", "orders.view", "orders.cancel"]), body = { kind: "charge", id: charge.id, send: true }
    assert.equal((await call("POST", "online/pix-return", clerk, body)).status, 403); assert.deepEqual((await call<{ returns: unknown[] }>("GET", "online", clerk)).data.returns, [])
    const both = await Promise.all([call("POST", "online/pix-return", boss, body), call("POST", "online/pix-return", boss, body)]); assert.deepEqual(both.map(r => r.status).sort(), [200, 409])
    await soon(); assert.equal(bank.of(charge.id).refunds.length, 1); assert.deepEqual(await returns(), []); assert.equal((await order(orderId)).charges[0].refunds[0].state, "confirmed")
  })

  await t.test("canceling a paid order needs the refund permission, and pays back through the provider without a shift", async () => {
    const { input, orderId, charge } = await paid(), o = await order(orderId), body = { orderId, action: "cancel", reason: "Teste", revision: o.revision, status: o.status, paymentId: o.payments[0].id, deliveryVersion: null, confirmed: true }
    const clerk = await s.employee("cancela", ["orders.view", "orders.cancel"]); assert.equal((await call("POST", "corrections", clerk, body)).status, 403)
    assert.equal((await call("POST", "corrections", boss, { ...body, confirmed: false })).status, 409)
    assert.equal((await call("POST", "corrections", boss, body)).status, 200); const correction = await db.orderCorrection.findFirstOrThrow({ where: { orderId, refund: { gt: 0 } } }); assert.equal(correction.shiftId, null); assert.equal(correction.paymentId, o.payments[0].id)
    await soon(); assert.deepEqual(bank.of(charge.id).refunds.map(r => Math.round(r.amount * 100)), [input.expectedCents]); assert.match((await s.track(input.token)).detail, /devolvido/)
  })

  await t.test("a refund whose answer was lost is not sent twice, and a refused one comes back to a person", async () => {
    const one = await paid(); bank.will("lost"); const cancel = async (id: string) => { const o = await order(id); return call("POST", "corrections", boss, { orderId: id, action: "cancel", reason: "Teste", revision: o.revision, status: o.status, paymentId: o.payments[0].id, deliveryVersion: null, confirmed: true }) }
    assert.equal((await cancel(one.orderId)).status, 200); await soon(); bank.will("ok"); await pixStep(Date.now() + 60 * minute); assert.equal(bank.of(one.charge.id).refunds.length, 1); assert.equal((await order(one.orderId)).charges[0].refunds[0].state, "confirmed")
    const two = await paid(); bank.will("refuse"); await cancel(two.orderId); await soon(); const [row] = await returns(); assert.equal(row.kind, "refund"); assert.match(row.reason, /recusou/)
    bank.will("ok"); assert.equal((await call("POST", "online/pix-return", boss, { kind: "refund", id: row.id, send: true })).status, 200); await soon(); assert.equal(bank.of(two.charge.id).refunds.length, 1); assert.deepEqual(await returns(), [])
    const three = await paid(); bank.will("refuse"); await cancel(three.orderId); await soon(); const [last] = await returns(); assert.equal((await call("POST", "online/pix-return", boss, { kind: "refund", id: last.id, send: false })).status, 200); bank.will("ok"); await soon(); assert.equal(bank.of(three.charge.id).refunds.length, 0); assert.deepEqual(await returns(), [])
  })

  await t.test("a copy never sends an old refund again, nor brings the account to another computer", async () => {
    const { orderId, charge } = await paid(); bank.will("down"); const o = await order(orderId)
    await call("POST", "corrections", boss, { orderId, action: "cancel", reason: "Teste", revision: o.revision, status: o.status, paymentId: o.payments[0].id, deliveryVersion: null, confirmed: true })
    const copy = await createBackup("pix-online"); await db.setting.deleteMany({ where: { name: { startsWith: "MERCADO_PAGO" } } }); await restoreBackup(copy.name, audit, true, { start() {}, stop() {} })
    assert.equal((await settingValues()).MERCADO_PAGO_TOKEN, undefined); assert.equal((await db.pixRefund.findFirstOrThrow({ where: { chargeId: charge.id } })).state, "review")
    bank.will("ok"); await saveSettings(fakeSettings, audit); await soon(); assert.equal(bank.of(charge.id).refunds.length, 0)
  })
})
