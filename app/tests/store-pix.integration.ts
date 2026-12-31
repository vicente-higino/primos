// Pix paid before preparation: the kitchen waits for the Caixa, and nothing the customer says counts as money.
import assert from "node:assert/strict"
import test from "node:test"
import { audit, isolated } from "./operations.ts"
import { store } from "./store-tools.ts"
import { createBackup } from "../server/backups.ts"
import { db } from "../server/db.ts"
import { changeOrder, listOrders, stationQueue } from "../server/orders.ts"
import { restoreBackup } from "../server/restore.ts"
import { releaseBooked } from "../server/store/worker.ts"
import type { StoreConfig } from "../src/store/config.ts"
import type { Track } from "../src/store/model.ts"

const key = "529.982.247-25", minute = 60_000
test("pix before preparation", { skip: !isolated, timeout: 110_000 }, async t => {
  const pix: StoreConfig["pix"] = { on: true, key, name: "Primos Teste", city: "Nova Iguaçu", method: "pix", minutes: 15 }
  const s = await store({ pix }), { ok, call, boss, pay, line, plain } = s
  t.after(s.close)
  const now = { method: "pix", prepay: true }, head = (token: string) => ({ "x-order-token": token })
  const said = (token: string) => s.guest.send<Track>("POST", "track/paid", {}, head(token))
  const order = (id: string) => db.order.findUniqueOrThrow({ where: { id }, include: { delivery: true, payments: true, stationTasks: true } })
  const slips = (orderId: string) => db.printJob.count({ where: { orderId, kind: { not: "receipt" } } })
  const cooking = async (id: string) => (await Promise.all((await order(id)).stationTasks.map(x => stationQueue(x.station)))).flat().some(o => o.id === id)
  const live = async (id: string) => (await listOrders()).find(o => o.id === id)!
  const paid = async (id: string, method = "pix", more = {}) => { const o = await order(id); return pay({ id, total: +o.total }, method, { revision: o.revision, ...more }) }

  await t.test("it is offered apart from Pix at the door, and never without a valid key", async () => {
    const { methods } = await s.check(); assert.deepEqual(methods.filter(m => m.id === "pix").map(m => [m.name, !!m.prepay]), [["Pix agora", true], ["Pix", false]])
    assert.doesNotMatch(JSON.stringify(await s.menu()), /52998224725|529\.982/, "the key travels only inside the code of an accepted order")
    const { draftVersion } = await s.admin()
    assert.equal((await call("POST", "online/store/draft", boss, { section: "pix", values: { pix: { ...pix, key: "529.982.247-26" } }, draftVersion })).status, 400)
    const seller = await s.employee("vendas", ["store.sales", "store.publish"]); assert.equal((await call("POST", "online/store/draft", seller, { section: "pix", values: { pix }, draftVersion })).status, 403, "the key belongs to whoever manages payments")
    assert.ok((await s.guest.send<{ problems: { code: string }[] }>("POST", "check", s.cart({ method: "cash", prepay: true }))).data.problems.some(p => p.code === "method"))
  })

  await t.test("the kitchen gets a pickup order only when the Caixa records the Pix", async () => {
    const { input, track } = await s.sent(now); assert.equal(track.pix, null, "no code before the restaurant accepts")
    const { orderId } = (await s.accept(input.id)).data, first = await s.track(input.token)
    assert.ok(first.pix?.code?.includes("540" + String(input.expectedCents / 100).length) || first.pix?.code?.includes((input.expectedCents / 100).toFixed(2))); assert.ok(first.pix!.code!.includes("52998224725") && first.pix!.code!.includes(first.code))
    assert.equal(first.paid, false); assert.match(first.title, /Pague o Pix/); assert.equal(first.expectedAt, null)
    assert.equal(await cooking(orderId), false); assert.equal(await slips(orderId), 0)
    const [{ station }] = (await order(orderId)).stationTasks, blocked = await changeOrder(orderId, { station, status: "preparing" }, audit)
    assert.ok("error" in blocked && /Pix/.test(blocked.error))
    // Saying it was paid, twice, calls someone and moves nothing.
    const told = (await said(input.token)).data; await said(input.token)
    assert.equal(told.pix?.said, true); assert.ok(told.pix?.code, "an early tap does not take the code away"); assert.equal(told.paid, false); assert.equal(await cooking(orderId), false); assert.equal((await order(orderId)).payments.length, 0)
    assert.equal(await db.onlineEvent.count({ where: { onlineId: input.id, action: "Avisou que pagou o Pix" } }), 1); assert.ok((await live(orderId)).pix?.saidAt)
    // The wait is not taken out of the kitchen's time.
    await db.onlineOrder.update({ where: { id: input.id }, data: { decidedAt: new Date(Date.now() - 20 * minute) } }); const promised = +(await order(orderId)).promisedAt
    const both = await Promise.all([paid(orderId), paid(orderId)]); assert.deepEqual(both.map(r => r.status).sort(), [200, 409], "two operators record it once")
    const after = await order(orderId), last = await s.track(input.token)
    assert.equal(after.awaitingPix, false); assert.equal(after.heldUntil, null); assert.ok(Math.abs(+after.promisedAt - promised - 20 * minute) < 5_000)
    assert.ok(await cooking(orderId)); assert.equal(after.payments.length, 1); assert.equal(+after.payments[0].amount * 100, input.expectedCents); assert.equal(after.payments[0].method, "pix")
    assert.equal(last.pix, null); assert.equal(last.paid, true); assert.ok(last.steps.find(x => x.key === "paid")?.done); assert.ok(await slips(orderId) > 0 || !await db.printJob.count())
    assert.equal((await said(input.token)).status, 409); assert.equal((await live(orderId)).pix, undefined)
  })

  await t.test("a delivery leaves as paid, and nobody charges it again", async () => {
    const { input, orderId } = await s.accepted({ kind: "delivery", ...now }), job = (await order(orderId)).delivery!
    assert.equal(job.collection, "prepaid"); assert.ok((await s.track(input.token)).pix?.code)
    // A part is not the whole.
    const o = await order(orderId), half = Math.floor(+o.total * 50)
    await said(input.token); await db.onlineOrder.update({ where: { id: input.id }, data: { payBy: new Date(Date.now() - minute) } })
    assert.equal((await paid(orderId, "pix", { amountCents: half })).status, 200); const rest = await s.track(input.token); assert.ok(rest.pix?.code && !rest.pix.said, "the rest can still be paid"); assert.equal(await cooking(orderId), false)
    assert.equal((await s.track(input.token)).pix?.cents, input.expectedCents - half, "the code asks for the balance")
    assert.equal((await paid(orderId, "cash", { expectedDueCents: input.expectedCents - half })).status, 200); assert.ok(await cooking(orderId), "whatever the method, it is paid"); assert.ok(await db.onlineEvent.count({ where: { onlineId: input.id, action: "Pagamento recebido" } }))
    assert.equal((await paid(orderId)).status, 409)
  })

  await t.test("no other door leads to the kitchen", async () => {
    const { orderId } = await s.accepted(now); assert.equal((await call("POST", "ifood", boss, { action: "release", id: orderId })).status, 409); assert.equal(await cooking(orderId), false)
    // It keeps its place while it can be paid.
    const active = await db.order.count({ where: { source: "Online", canceledAt: null, status: { not: "completed" } } }); await s.set({ limits: { ...s.defaults.limits, active } }); assert.ok((await s.check()).problems.some(p => p.code === "store"))
    await db.onlineOrder.updateMany({ where: { orderId }, data: { payBy: new Date(Date.now() - minute) } }); assert.ok(!(await s.check()).problems.some(p => p.code === "store")); await s.set({ limits: s.defaults.limits })
    await s.correct(orderId, { action: "cancel" })
    // On a Delivery screen, only deliveries.
    const screen = await s.signIn("gerente", s.secret, { terminal: "Delivery" }), other = await s.accepted({ ...now, lines: [line(plain[7])] }); assert.equal((await call("POST", "online/charge-later", screen, { orderId: other.orderId, revision: 0 })).status, 409)
    const till = await s.signIn("gerente", s.secret, { terminal: "Cashier" }); assert.equal((await call("POST", "online/charge-later", till, { orderId: other.orderId, revision: 0 })).status, 200); assert.ok(await cooking(other.orderId)); assert.equal((await call("GET", "online", till)).status, 403)
  })

  await t.test("money that did not come: charge at the door, or cancel", async () => {
    const till = await s.employee("so-caixa", ["cash.operate", "orders.view"]), viewer = await s.employee("so-ve", ["orders.view"])
    const { input, orderId } = await s.accepted({ kind: "delivery", ...now }), body = { orderId, revision: 0 }
    assert.equal((await call("POST", "online/charge-later", viewer, body)).status, 403)
    await db.onlineOrder.update({ where: { id: input.id }, data: { payBy: new Date(Date.now() - minute) } }); await db.order.update({ where: { id: orderId }, data: { heldUntil: new Date(Date.now() - minute) } })
    const late = await s.track(input.token); assert.equal(late.pix?.code, null); assert.match(late.title, /prazo do Pix/i)
    assert.equal(await releaseBooked(), false, "time passing is not a payment"); assert.equal(await cooking(orderId), false); assert.equal((await order(orderId)).canceledAt, null, "the money may still have arrived")
    assert.equal((await call("POST", "online/charge-later", till, body)).status, 200); assert.equal((await call("POST", "online/charge-later", till, body)).status, 409)
    const after = await order(orderId); assert.equal(after.delivery!.collection, "pix"); assert.ok(await cooking(orderId)); assert.equal(after.payments.length, 0)
    const shown = await s.track(input.token); assert.match(shown.payment, /na entrega/); assert.equal(shown.pix, null); assert.ok(!shown.steps.some(x => x.key === "paid"))
    const gone = await s.accepted(now); assert.equal((await s.correct(gone.orderId, { action: "cancel" })).status, 200)
    assert.equal((await s.track(gone.input.token)).pix, null); assert.equal((await said(gone.input.token)).status, 409); assert.equal((await paid(gone.orderId)).status, 409)
  })

  await t.test("a customer cannot hold ingredients with many unpaid orders", async () => {
    const phone = "21966667777", one = await s.accepted({ ...now, phone }), two = await s.accepted({ ...now, phone, lines: [line(plain[1])] })
    assert.equal((await s.post(await s.prepare({ ...now, phone, lines: [line(plain[2])] }))).data.code, "waiting")
    assert.equal((await s.post(await s.prepare({ method: "cash", phone, lines: [line(plain[2])] }))).status, 201)
    for (const x of [one, two]) await s.correct(x.orderId, { action: "cancel" })
  })

  await t.test("a booked order waits for the money and for its time", async () => {
    await s.set({ schedule: { ...s.defaults.schedule, on: true, leadMinutes: 0, perSlot: 0 } })
    const { slots } = await s.check(), slot = slots.find(x => Date.parse(x.at) > Date.now() + 5 * 60 * minute)!.at, { input, orderId } = await s.accepted({ ...now, slot, lines: [line(plain[3])] })
    const before = await order(orderId); assert.ok(before.awaitingPix && before.heldUntil && +before.heldUntil > Date.now() + minute)
    assert.equal((await paid(orderId)).status, 200)
    const after = await order(orderId); assert.equal(after.awaitingPix, false); assert.equal(+after.heldUntil!, +before.heldUntil!); assert.equal(+after.promisedAt, +before.promisedAt); assert.equal(await cooking(orderId), false)
    assert.match((await s.track(input.token)).title, /agendado/i); assert.ok(await releaseBooked(new Date(+after.heldUntil!))); assert.ok(await cooking(orderId))
    // Its time comes first: it still waits.
    const other = await s.accepted({ ...now, slot, lines: [line(plain[4])] }); assert.equal(await releaseBooked(new Date(Date.parse(slot) + 60 * minute)), false); assert.equal(await cooking(other.orderId), false)
    await s.correct(other.orderId, { action: "cancel" })
  })

  await t.test("automatic acceptance shows the code at once and still waits", async () => {
    await s.set({ acceptance: { automatic: true, fromWhatsApp: false, minutes: 10 } })
    const { track, input } = await s.sent({ ...now, lines: [line(plain[5])] }), { orderId } = await db.onlineOrder.findUniqueOrThrow({ where: { id: input.id } })
    assert.ok(track.pix?.code); assert.equal(await cooking(orderId!), false); await s.set({ acceptance: { automatic: false, fromWhatsApp: false, minutes: 10 } })
  })

  await t.test("an earlier version of the page never brings back an earlier key", async () => {
    const old = (await s.admin()).published!.version; await s.set({ pix: { ...pix, key: "+55 21 98888-7777" } })
    const { draftVersion } = await s.admin(); await ok("POST", "online/store/rollback", { version: old, draftVersion })
    assert.equal((await s.admin()).published!.config.pix.key, "+55 21 98888-7777")
  })

  await t.test("after a restore it keeps waiting, without a slip", async () => {
    const { orderId } = await s.accepted({ ...now, lines: [line(plain[6])] }); await db.order.update({ where: { id: orderId }, data: { heldUntil: new Date(Date.now() - minute) } })
    const copy = await createBackup("pix"), jobs = await db.printJob.count({ where: { orderId } }); await restoreBackup(copy.name, audit, true, { start() {}, stop() {} })
    const o = await order(orderId); assert.ok(o.awaitingPix && o.heldUntil); assert.equal(await releaseBooked(), false); assert.equal(await cooking(orderId), false); assert.equal(await db.printJob.count({ where: { orderId } }), jobs)
  })
})
