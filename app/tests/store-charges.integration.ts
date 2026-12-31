// A Pix through the provider is paid before the restaurant hears of the order, against a stand-in of Mercado Pago. Lost
// answers, false notices, the way back to the restaurant's own key, refunds and restore. Cards are in store-cards.
import assert from "node:assert/strict"
import test from "node:test"
import { fakeMercadoPago, fakeSettings } from "./fake-mercado-pago.ts"
import { audit, isolated } from "./operations.ts"
import { store } from "./store-tools.ts"
import { createBackup } from "../server/backups.ts"
import { drawer } from "../server/cash.ts"
import { db } from "../server/db.ts"
import { changeOrder, stationQueue } from "../server/orders.ts"
import { restoreBackup } from "../server/restore.ts"
import { saveSettings, settingValues } from "../server/settings.ts"
import { pixReturns, pixStep } from "../server/store/charges.ts"
import { expireDue } from "../server/store/orders.ts"
import type { StoreConfig } from "../src/store/config.ts"
import type { SubmitInput, Track } from "../src/store/model.ts"

const minute = 60_000
test("a Pix paid before the restaurant sees the order", { skip: !isolated, timeout: 110_000 }, async t => {
  const pix: StoreConfig["pix"] = { on: true, key: "529.982.247-25", name: "Primos Teste", city: "Nova Iguaçu", method: "pix", minutes: 15 }
  const bank = await fakeMercadoPago(); process.env.PRIMOS_MERCADO_PAGO_URL = bank.url
  const s = await store({ pix }), { call, boss, pay } = s
  t.after(() => { bank.close(); return s.close() })
  await saveSettings(fakeSettings, audit); await pixStep()
  const now = { method: "pix", prepay: true }, soon = (wait = 2 * minute) => pixStep(Date.now() + wait), returns = async () => (await s.inbox()).returns
  const online = (id: string) => db.onlineOrder.findUniqueOrThrow({ where: { id }, include: { charges: { orderBy: { createdAt: "asc" }, include: { refunds: true } }, order: { include: { payments: true, stationTasks: true } } } })
  const cooking = async (id: string) => { const { order } = await online(id); return !!order && (await Promise.all(order.stationTasks.map(x => stationQueue(x.station)))).flat().some(o => o.id === order.id) }
  const seen = async (id: string) => (await s.inbox()).rows.find(r => r.id === id), token = (input: SubmitInput) => ({ "x-order-token": input.token }), refunds = (id: string) => bank.of(id).refunds.map(r => Math.round(r.amount * 100))
  const sent = async (more = {}) => { const { input, track } = await s.sent({ ...now, ...more }); return { input, track, charge: (await online(input.id)).charges[0] } }
  const paid = async (more = {}) => { const made = await sent(more); bank.pay(made.charge.id); await soon(); return made }
  /** Accepted, then canceled by whoever may refund. */
  const canceled = async (id: string, who = boss, more = {}) => { const { order } = await online(id); return call("POST", "corrections", who, { orderId: order!.id, action: "cancel", reason: "Teste", revision: order!.revision, status: order!.status, paymentId: order!.payments[0].id, deliveryVersion: null, confirmed: true, ...more }) }

  await t.test("sending the order answers with the code, and staff see nothing yet", async () => {
    const { input, track, charge } = await sent({ kind: "delivery" }), row = bank.of(charge.id), text = JSON.stringify(row.body)
    assert.equal(track.state, "paying"); assert.equal(track.pix?.code, charge.payload); assert.ok(track.pix?.automatic); assert.doesNotMatch(track.pix!.code!, /52998224725/); assert.equal(track.paid, false)
    assert.equal(Number(row.amount) * 100, input.expectedCents); assert.equal(row.minutes, "PT30M")
    for (const secret of [input.name, input.phone, input.place!.street]) assert.ok(!text.includes(secret)); assert.match(text, /pix@exemplo\.test/)
    await soon(); assert.equal(await seen(input.id), undefined); assert.equal((await s.accept(input.id)).status, 409); assert.equal((await online(input.id)).charges.length, 1)
  })

  await t.test("paid, it reaches staff; accepted, it cooks, once and out of the drawer", async () => {
    const who = { login: audit.actor, role: { id: 1, name: "Gerente" }, permissions: ["cash.operate", "cash.allShifts"] } as never, before = await drawer(who)
    const { input, charge } = await paid({ kind: "delivery" }); await Promise.all([soon(), soon(), soon()]); assert.equal((await seen(input.id))?.ahead, "paid"); assert.equal(await cooking(input.id), false); assert.ok((await s.track(input.token)).paid)
    // Nobody needs an open drawer for it.
    await db.cashShift.updateMany({ data: { closedAt: new Date(), closedBy: audit.actor, counted: 100, expected: 100 } }); const both = await Promise.all([s.accept(input.id), s.accept(input.id)]); await db.cashShift.updateMany({ data: { closedAt: null, closedBy: null, counted: null, expected: null } })
    assert.deepEqual(both.map(r => r.status).sort(), [200, 409]); assert.ok(await cooking(input.id)); const { order, charges } = await online(input.id)
    assert.equal(order!.awaitingPix, false); assert.equal(order!.payments.length, 1); assert.equal(order!.payments[0].shiftId, null); assert.equal(order!.payments[0].recordedBy, null); assert.equal(Number(order!.payments[0].amount) * 100, input.expectedCents); assert.equal(charges[0].paymentId, order!.payments[0].id)
    const after = await drawer(who); assert.deepEqual(after!.totals, before!.totals); assert.equal(after!.receipts.length, before!.receipts.length)
    assert.equal((await pay({ id: order!.id, total: +order!.total }, "pix", { revision: order!.revision })).status, 409, "nobody charges it again"); await soon(); assert.deepEqual(refunds(charge.id), [])
  })

  await t.test("not accepted, it goes back by itself: refused, unanswered or given up", async () => {
    const clerk = await s.employee("atende", ["online.view", "online.accept", "online.reject"]), no = await paid(); assert.equal((await call("POST", "online/reject", clerk, { id: no.input.id, reason: "other", message: "Sem gás", note: "" })).status, 200); await Promise.all([soon(), soon()]); assert.deepEqual(refunds(no.charge.id), [no.input.expectedCents]); assert.match((await s.track(no.input.token)).detail, /Sem gás.*Seu Pix foi devolvido/); assert.equal((await seen(no.input.id))?.ahead, "returned")
    const late = await paid(); await expireDue(new Date(Date.now() + 60 * minute)); await soon(); assert.deepEqual(refunds(late.charge.id), [late.input.expectedCents])
    const gone = await paid(); await s.guest.send("POST", "track/cancel", {}, token(gone.input)); await soon(); assert.deepEqual(refunds(gone.charge.id), [gone.input.expectedCents])
    // Paid in the very moment the customer gave up.
    const cross = await sent(); bank.pay(cross.charge.id); await s.guest.send("POST", "track/cancel", {}, token(cross.input)); await soon(); await soon(); assert.deepEqual(refunds(cross.charge.id), [cross.input.expectedCents]); assert.deepEqual(await returns(), [])
  })

  await t.test("nobody paid: it ends quietly and the code stops working", async () => {
    const { input, charge } = await sent(); await db.onlineOrder.update({ where: { id: input.id }, data: { payBy: new Date(Date.now() - 5 * minute) } }); const over = await s.track(input.token); assert.equal(over.pix?.code, null); assert.match(over.title, /prazo do Pix/i)
    await expireDue(); await pixStep(); assert.equal((await s.track(input.token)).state, "expired"); assert.equal(bank.of(charge.id).status, "canceled"); assert.equal(await seen(input.id), undefined)
  })

  await t.test("a notice only makes it look, and a false one does nothing", async () => {
    const { input, charge } = await sent(), { externalId } = await db.pixCharge.findUniqueOrThrow({ where: { id: charge.id } })
    const tell = async ({ path, headers }: ReturnType<typeof bank.notice>) => (await fetch(s.origin + "/api/store/" + path, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({ action: "order.processed", data: { id: externalId, status: "processed" } }) })).status
    assert.equal(await tell(bank.notice(externalId!, "outro-segredo-qualquer")), 404); assert.equal(await tell({ ...bank.notice("ORDOUTRO"), path: bank.notice(externalId!).path }), 404)
    assert.equal(await tell(bank.notice(externalId!)), 200); await pixStep(); assert.equal((await s.track(input.token)).state, "paying", "the words of a notice are not a payment")
    bank.pay(charge.id); assert.equal(await tell(bank.notice(externalId!)), 200)
    for (let i = 0; i < 50 && !await seen(input.id); i++) await new Promise(r => setTimeout(r, 50))
    assert.equal((await seen(input.id))?.ahead, "paid")
  })

  await t.test("a lost answer never makes a second charge", async () => {
    const had = bank.rows.size; bank.will("lost"); const { input } = await s.sent(now); bank.will("ok"); await pixStep(Date.now() + 15_000)
    const { charges } = await online(input.id); assert.equal(bank.rows.size, had + 1); assert.equal(charges.length, 1); assert.equal(charges[0].state, "waiting"); assert.ok((await s.track(input.token)).pix?.code)
  })

  await t.test("without a code, the order goes on by the restaurant's own key and the Caixa", async () => {
    for (const mode of ["down", "refuse", "failed", "forbidden"] as const) {
      bank.will(mode); const { input, track } = await s.sent(now)
      if (mode === "down" || mode === "forbidden") { assert.ok(track.pix?.preparing, mode); assert.equal(track.pix?.code, null); assert.equal(await seen(input.id), undefined); await soon() }
      const row = await seen(input.id); assert.equal(row?.state, "submitted", mode); assert.equal(row?.ahead, null); assert.match((await s.track(input.token)).detail, /código do Pix aparece depois/)
      bank.will("ok"); await soon(); assert.equal((await s.accept(input.id)).status, 200); const own = await s.track(input.token); assert.ok(own.pix?.code?.includes("52998224725")); assert.equal(own.pix?.automatic, false); assert.equal(await cooking(input.id), false)
      const { order, charges } = await online(input.id); assert.equal(charges.length, 1); assert.equal((await pay({ id: order!.id, total: +order!.total }, "pix", { revision: order!.revision })).status, 200); assert.ok(await cooking(input.id))
    }
    // Why it was refused is written down for whoever sets it up, without the address of e-mail.
    const log = t.mock.method(console, "error", () => {}); bank.will("failed"); await s.guest.send("POST", "track/cancel", {}, { "x-order-token": (await s.sent(now)).input.token }); bank.will("ok"); log.mock.restore()
    const said = log.mock.calls.map(c => c.arguments.join(" ")).join(); assert.match(said, /402: failed .*processing_error/); assert.ok(!said.includes(fakeSettings.MERCADO_PAGO_EMAIL)); assert.ok(!said.includes(fakeSettings.MERCADO_PAGO_TOKEN))
    // The answer was lost for so long that the order moved on. What the provider made is canceled, and money there waits for a person.
    bank.will("down"); const { input } = await s.sent(now), [{ id }] = (await online(input.id)).charges; await soon(); bank.will("ok")
    await fetch(bank.url + "/v1/orders", { method: "POST", headers: { authorization: "Bearer APP_USR-x", "x-idempotency-key": id }, body: JSON.stringify({ total_amount: (input.expectedCents / 100).toFixed(2), transactions: { payments: [{ expiration_time: "PT30M" }] } }) })
    await soon(30 * minute); assert.equal(bank.of(id).status, "canceled"); bank.pay(id); await db.pixCharge.update({ where: { id }, data: { state: "failed", checkAt: new Date() } }); await soon()
    const [row] = await returns(); assert.equal(row.id, id); assert.equal(row.send, true); assert.deepEqual(refunds(id), []); assert.equal((await call("POST", "online/pix-return", boss, { kind: "charge", id, send: false })).status, 200)
  })

  await t.test("switched off, everything is as without the provider", async () => {
    const open = await sent(); await saveSettings({ MERCADO_PAGO_PIX: "off" }, audit); await pixStep(); const { track, input } = await s.sent(now); assert.equal(track.state, "submitted"); assert.equal((await online(input.id)).charges.length, 0)
    bank.pay(open.charge.id); await soon(); assert.equal((await seen(open.input.id))?.ahead, "paid", "what was open is followed to its end"); await saveSettings({ MERCADO_PAGO_PIX: "on" }, audit); await pixStep()
  })

  await t.test("automatic acceptance waits for the money", async () => {
    await s.set({ acceptance: { automatic: true, fromWhatsApp: false, minutes: 10 } }); const { input, charge } = await sent(); assert.equal((await online(input.id)).order, null); bank.pay(charge.id); await soon(); assert.ok(await cooking(input.id)); await s.set({ acceptance: { automatic: false, fromWhatsApp: false, minutes: 10 } })
  })

  await t.test("paid ahead, an order started in WhatsApp follows its own rule", async () => {
    for (const fromWhatsApp of [true, false]) {
      await s.set({ acceptance: { automatic: !fromWhatsApp, fromWhatsApp, minutes: 10 } }); const { input, charge } = await sent()
      await db.onlineOrder.update({ where: { id: input.id }, data: { startedInWhatsApp: true } }); bank.pay(charge.id); await soon()
      const row = await online(input.id); assert.equal(row.state, fromWhatsApp ? "accepted" : "submitted"); assert.equal(row.order?.payments.length ?? 0, fromWhatsApp ? 1 : 0)
      if (!fromWhatsApp) assert.equal((await s.accept(input.id)).status, 200, "by hand, as any other")
    }
    await s.set({ acceptance: { automatic: false, fromWhatsApp: false, minutes: 10 } })
  })

  await t.test("after acceptance, a refund needs someone who may give it", async () => {
    const { input, charge } = await paid(); await s.accept(input.id); const clerk = await s.employee("cancela", ["orders.view", "orders.cancel"]); assert.equal((await canceled(input.id, clerk)).status, 403); assert.equal((await canceled(input.id, boss, { confirmed: false })).status, 409); assert.equal((await canceled(input.id)).status, 200)
    const correction = await db.orderCorrection.findFirstOrThrow({ where: { orderId: (await online(input.id)).order!.id, refund: { gt: 0 } } }); assert.equal(correction.shiftId, null); await soon(); assert.deepEqual(refunds(charge.id), [input.expectedCents]); assert.match((await s.track(input.token)).detail, /devolvido/)
  })

  await t.test("a refund whose answer was lost is not sent twice, and a refused one comes to a person", async () => {
    const reject = (id: string) => call("POST", "online/reject", boss, { id, reason: "other", message: "Teste", note: "" })
    const one = await paid(); bank.will("lost"); await reject(one.input.id); await soon(); bank.will("ok"); await soon(60 * minute); assert.equal(refunds(one.charge.id).length, 1); assert.equal((await online(one.input.id)).charges[0].refunds[0].state, "confirmed")
    const two = await paid(); bank.will("refuse"); await reject(two.input.id); await soon(); const [row] = await returns(); assert.equal(row.kind, "refund"); assert.match(row.reason, /recusou/); assert.equal(row.number, (await online(two.input.id)).code)
    const viewer = await s.employee("so-ve", ["online.view", "online.reject"]); assert.equal((await call("POST", "online/pix-return", viewer, { kind: "refund", id: row.id, send: true })).status, 403); assert.deepEqual((await call<{ returns: unknown[] }>("GET", "online", viewer)).data.returns, [])
    bank.will("ok"); assert.equal((await call("POST", "online/pix-return", boss, { kind: "refund", id: row.id, send: true })).status, 200); await soon(); assert.equal(refunds(two.charge.id).length, 1); assert.deepEqual(await returns(), [])
  })

  await t.test("two partial refunds: the lost answer of the first never passes for the second", async () => {
    const { input, charge } = await paid(); await s.accept(input.id); const { order: made } = await online(input.id)
    for (const { station } of made!.stationTasks) for (const status of ["preparing", "ready"] as const) await changeOrder(made!.id, { station, status }, audit)
    assert.ok("order" in await changeOrder(made!.id, { status: "completed" }, audit))
    const part = async (amount: string) => { const { order } = await online(input.id); const reply = await call("POST", "corrections", boss, { orderId: order!.id, action: "refund", reason: "Teste", revision: order!.revision, status: order!.status, paymentId: order!.payments[0].id, deliveryVersion: null, confirmed: true, amount }); assert.equal(reply.status, 200, reply.error) }
    const states = async () => (await online(input.id)).charges[0].refunds.map(r => r.state)
    bank.will("lost"); await part("2.00"); await pixStep(); assert.deepEqual(refunds(charge.id), [200]); assert.deepEqual(await states(), ["pending"])
    bank.will("ok"); await part("1.00"); await pixStep(); assert.deepEqual(refunds(charge.id), [200, 100], "the second one was really sent")
    await soon(60 * minute); await soon(120 * minute); assert.deepEqual(refunds(charge.id), [200, 100]); assert.deepEqual(await states(), ["confirmed", "confirmed"])
  })

  await t.test("a copy never sends an old refund again, nor brings the account to another computer", async () => {
    const { input, charge } = await paid(); bank.will("down"); await call("POST", "online/reject", boss, { id: input.id, reason: "other", message: "Teste", note: "" })
    const copy = await createBackup("pix-online"); await db.setting.deleteMany({ where: { name: { startsWith: "MERCADO_PAGO" } } }); await restoreBackup(copy.name, audit, true, { start() {}, stop() {} })
    assert.equal((await settingValues()).MERCADO_PAGO_TOKEN, undefined); assert.equal((await db.pixRefund.findFirstOrThrow({ where: { chargeId: charge.id } })).state, "review")
    bank.will("ok"); await saveSettings(fakeSettings, audit); await soon(); assert.deepEqual(refunds(charge.id), []); assert.ok((await pixReturns()).some(r => r.kind === "refund"))
  })
})
