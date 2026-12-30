// Steps sent by a courier's phone: repeated, late, out of date or from the wrong person.
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { db } from "../server/db.ts"
import { manageCourier, dispatch, dispatchMany } from "../server/delivery.ts"
import { recordCash } from "../server/cash.ts"
import { createApp } from "../server/http/app.ts"
import { manage, roleByName } from "../server/manager.ts"
import { changeOrder, saveOrder } from "../server/orders.ts"
import { accessFrom } from "../src/permissions.ts"
import type { DeliveryInput } from "../src/delivery.ts"
import { audit, isolated, manager, sale, setup } from "./operations.ts"

type Phone = { login: string; secret: string; device: string; headers: Record<string, string>; courier: number }
type Answer = { status: number; body: { ok?: boolean; id?: string; state?: string; code?: string; error?: string } }

test("a courier's step is applied once, whatever the network does", { skip: !isolated, timeout: 90_000 }, async t => {
  try {
    await setup()
    const app = createApp({ demo: true, tls: false, checkDatabase: async () => ({}) })
    await manage({ action: "createRole", name: "Entregador", permissions: ["delivery.own"] }, "terminal")
    const roleId = await roleByName("Entregador")
    async function enter(login: string, secret: string, bearer?: string) {
      const response = await app.request("/api/session", { method: "POST", headers: bearer ? { authorization: bearer } : {}, body: JSON.stringify({ login, secret }) })
      assert.equal(response.status, 200)
      const { deviceToken, token } = await response.json()
      return { authorization: bearer ?? "Bearer " + deviceToken, "x-staff-session": token as string }
    }
    async function phone(login: string): Promise<Phone> {
      const secret = (await manage({ action: "add", login, roleId, courier: { name: login } }, "terminal")).secret!
      const headers = await enter(login, secret)
      const queue = await (await app.request("/api/queue", { headers })).json()
      assert.equal(queue.staff.login, login)
      const courier = await db.courier.findUniqueOrThrow({ where: { login } })
      return { login, secret, headers, device: queue.device, courier: courier.id }
    }
    const ana = await phone("ana"), beto = await phone("beto")
    await manageCourier({ action: "pay", courierId: ana.courier, amount: "6.50" }, audit)

    const version = async (orderId: string) => (await db.delivery.findUniqueOrThrow({ where: { orderId } })).version
    const staffStep = async (orderId: string, action: string, fields = {}) => dispatch({ orderId, version: await version(orderId), action, ...fields }, audit)
    async function onTheRoad(collection: DeliveryInput["collection"] = "cash", courier = ana) {
      const order = await saveOrder({ ...await sale(), orderType: "Delivery" as const, source: "Phone" as const, customer: "Cliente Fictício",
        delivery: { phone: "(21) 97777-0002", address: "Rua Fictícia, 20", reference: "", fee: "5.00", minutes: 30, collection, tendered: "" } }, audit, false, accessFrom(manager.permissions))
      for (const { station } of order.stationTasks) for (const status of ["preparing", "ready"] as const) assert.ok("order" in await changeOrder(order.id, { station, status }, audit))
      if (collection === "prepaid") await recordCash({ action: "pay", shiftId: 1, method: "pix", orderId: order.id }, manager, audit.deviceId)
      await staffStep(order.id, "assign", { courierId: courier.courier })
      await staffStep(order.id, "depart")
      return order
    }
    async function send(by: Phone, body: object): Promise<Answer> {
      const response = await app.request("/api/delivery", { method: "POST", headers: by.headers, body: JSON.stringify({ owner: { login: by.login, device: by.device }, ...body }) })
      return { status: response.status, body: await response.json() }
    }
    const facts = async (orderId: string) => {
      const row = await db.delivery.findUniqueOrThrow({ where: { orderId }, include: { events: true, order: { include: { events: true, payments: true } }, courierActions: true } })
      return { state: row.state, version: row.version, tendered: row.tendered?.toNumber() ?? null, pay: row.courierPay?.toNumber() ?? null, status: row.order.status,
        steps: row.events.length, completions: row.order.events.filter(e => e.toStatus === "completed").length, payments: row.order.payments.length, receipts: row.courierActions.length }
    }

    await t.test("a lost answer is repeated without a second delivery, payment or courier pay", async () => {
      const order = await onTheRoad("prepaid"), body = { id: randomUUID(), action: "deliver", orderId: order.id, version: await version(order.id) }
      const first = await send(ana, body)
      assert.deepEqual(first, { status: 200, body: { ok: true, id: body.id, state: "delivered" } })
      const once = await facts(order.id)
      assert.deepEqual([once.status, once.completions, once.payments, once.pay, once.receipts], ["completed", 1, 1, 6.5, 1])
      await manageCourier({ action: "pay", courierId: ana.courier, amount: "9.00" }, audit)
      assert.deepEqual(await send(ana, body), first)
      assert.deepEqual(await facts(order.id), once)
      await manageCourier({ action: "pay", courierId: ana.courier, amount: "6.50" }, audit)
    })
    await t.test("copies sent at the same moment count once", async () => {
      const order = await onTheRoad(), body = { id: randomUUID(), action: "deliver", orderId: order.id, version: await version(order.id), tendered: "200,00" }
      const before = await facts(order.id)
      for (const answer of await Promise.all(Array.from({ length: 8 }, () => send(ana, body)))) assert.equal(answer.status, 200, JSON.stringify(answer.body))
      const after = await facts(order.id)
      assert.deepEqual([after.steps, after.version, after.tendered, after.payments, after.receipts], [before.steps + 1, before.version + 1, 200, 0, 1])
    })
    await t.test("two different steps for the same moment: one wins, the other is a conflict", async () => {
      const order = await onTheRoad("pix"), now = { orderId: order.id, version: await version(order.id) }
      const answers = await Promise.all([send(ana, { id: randomUUID(), action: "deliver", ...now }), send(ana, { id: randomUUID(), action: "fail", reason: "Cliente ausente", ...now })])
      assert.deepEqual(answers.map(a => a.status).sort(), [200, 409])
      assert.equal(answers.find(a => a.status === 409)!.body.code, "stale")
      assert.equal((await facts(order.id)).receipts, 1)
    })
    await t.test("a used id is refused for other values, another phone or another courier", async () => {
      const order = await onTheRoad(), other = await onTheRoad("cash", beto), body = { id: randomUUID(), action: "deliver", orderId: order.id, version: await version(order.id), tendered: "100" }
      assert.equal((await send(ana, body)).status, 200)
      const done = await facts(order.id)
      assert.equal((await send(ana, { ...body, tendered: "150" })).body.code, "refused")
      const second = { ...ana, headers: await enter(ana.login, ana.secret) }
      second.device = (await (await app.request("/api/queue", { headers: second.headers })).json()).device
      assert.notEqual(second.device, ana.device)
      assert.equal((await send(second, body)).body.code, "refused")
      assert.equal((await send(beto, body)).body.code, "refused")
      assert.deepEqual(await facts(order.id), done)
      // The same id on another order never reaches it.
      const reused = await send(beto, { ...body, orderId: other.id, version: await version(other.id) })
      assert.equal(reused.status, 409)
      assert.equal((await facts(other.id)).state, "dispatched")
    })
    await t.test("a step waits for its owner when someone else is signed in", async () => {
      const order = await onTheRoad(), body = { id: randomUUID(), action: "deliver", orderId: order.id, version: await version(order.id), tendered: "100" }
      for (const owner of [{ login: "ana", device: beto.device }, { login: "beto", device: ana.device }, { login: "ana", device: ana.device }]) {
        const answer = await send(beto, { ...body, owner })
        assert.deepEqual([answer.status, answer.body.code], [403, undefined], "not a conflict, so the phone keeps it")
      }
      assert.equal((await facts(order.id)).state, "dispatched")
      assert.equal((await send(ana, body)).status, 200)
    })
    await t.test("a failure and the return recorded offline are applied in order", async () => {
      const order = await onTheRoad(), at = await version(order.id)
      const fail = { id: randomUUID(), action: "fail", orderId: order.id, version: at, reason: "Cliente ausente" }
      const back = { id: randomUUID(), action: "return", orderId: order.id, version: at + 1, reason: "Devolvido à loja" }
      assert.equal((await send(ana, back)).body.code, "stale", "never before the failure")
      assert.equal((await send(ana, fail)).body.state, "failed")
      assert.equal((await send(ana, back)).body.state, "returned")

      // Now it leaves with someone else. The first courier's lost answers are still answered, and change nothing.
      await staffStep(order.id, "assign", { courierId: beto.courier })
      await staffStep(order.id, "depart")
      const moved = await facts(order.id)
      assert.deepEqual([(await send(ana, fail)).body.state, (await send(ana, back)).body.state], ["failed", "returned"])
      const late = await send(ana, { id: randomUUID(), action: "deliver", orderId: order.id, version: await version(order.id), tendered: "100" })
      assert.deepEqual([late.status, late.body.code], [409, "reassigned"])
      assert.ok(!JSON.stringify(late.body).includes("rota"), "says nothing about another courier's delivery")
      assert.deepEqual(await facts(order.id), moved)
    })
    await t.test("a departure undone at the restaurant leaves the phone's step as a conflict", async () => {
      const order = await onTheRoad(), body = { id: randomUUID(), action: "deliver", orderId: order.id, version: await version(order.id), tendered: "100" }
      // Only staff who dispatch may undo it.
      const own = await app.request("/api/delivery", { method: "POST", headers: ana.headers, body: JSON.stringify({ action: "batch", step: "undo", orders: [{ orderId: order.id, version: body.version }] }) })
      assert.equal(own.status, 403)
      await dispatchMany({ step: "undo", orders: [{ orderId: order.id, version: body.version }] }, audit)
      const undone = await facts(order.id)
      assert.deepEqual([undone.state, undone.status, undone.pay], ["assigned", "ready", null])
      // Also after it leaves again: that step was about the earlier departure.
      for (const again of [false, true]) {
        if (again) await staffStep(order.id, "depart")
        const before = await facts(order.id), late = await send(ana, body)
        assert.deepEqual([late.status, late.body.code], [409, "stale"])
        assert.deepEqual(await facts(order.id), before)
      }
    })
    await t.test("cancellations and staff changes win over late steps", async () => {
      const canceled = await onTheRoad(), body = { id: randomUUID(), action: "deliver", orderId: canceled.id, version: await version(canceled.id), tendered: "100" }
      await db.order.update({ where: { id: canceled.id }, data: { canceledAt: new Date() } })
      const before = await facts(canceled.id)
      for (let i = 0; i < 2; i++) assert.deepEqual([(await send(ana, body)).status, (await send(ana, body)).body.code], [409, "canceled"])
      assert.deepEqual(await facts(canceled.id), before)

      const known = await onTheRoad("pix"), late = { id: randomUUID(), action: "deliver", orderId: known.id, version: await version(known.id) }
      await staffStep(known.id, "deliver")
      const answer = await send(ana, late)
      assert.equal(answer.body.code, "stale")
      assert.match(answer.body.error!, /Entregue/)
      assert.equal((await facts(known.id)).receipts, 0)
      const gone = await send(ana, { id: randomUUID(), action: "deliver", orderId: "inexistente", version: 0 })
      assert.equal(gone.body.code, "reassigned")
    })
    await t.test("a late step keeps the time at the door, never before the departure nor in a closed month", async () => {
      const minute = 60_000, day = 24 * 60 * minute
      /** Leaves `left` ago, and is delivered by a phone that says it happened `age` ago. Answers how long ago it counts. */
      async function late(left: number, age: unknown) {
        const order = await onTheRoad()
        await db.deliveryEvent.updateMany({ where: { orderId: order.id }, data: { createdAt: new Date(Date.now() - left) } })
        const body = { id: randomUUID(), action: "deliver", orderId: order.id, version: await version(order.id), tendered: "100", age }
        assert.equal((await send(ana, body)).status, 200)
        const read = async () => (await db.deliveryEvent.findFirstOrThrow({ where: { orderId: order.id, state: "delivered" } })).createdAt.getTime()
        const at = await read()
        // Sent again later, with another age: the same step, and the first time stays.
        assert.equal((await send(ana, { ...body, age: 1 })).status, 200)
        assert.equal(await read(), at)
        return Date.now() - at
      }
      const near = (value: number, expected: number) => assert.ok(Math.abs(value - expected) < 20_000, value + " is not about " + expected)
      near(await late(60 * minute, 25 * minute), 25 * minute)
      near(await late(60 * minute, 0), 0)
      near(await late(60 * minute, undefined), 0)
      near(await late(60 * minute, 5 * 60 * minute), 60 * minute)
      for (const odd of [-5, "ontem", null]) near(await late(60 * minute, odd), 0)
      near(await late(50 * day, 45 * day), 45 * day)
      // Handed over before midnight in the restaurant's time and sent after it: it belongs to the day of the door.
      const [hours, minutes] = new Date().toLocaleTimeString("en-GB", { timeZone: "America/Sao_Paulo" }).split(":").map(Number), sinceMidnight = (hours * 60 + minutes) * minute
      const last = await onTheRoad()
      await db.deliveryEvent.updateMany({ where: { orderId: last.id }, data: { createdAt: new Date(Date.now() - sinceMidnight - 60 * minute) } })
      assert.equal((await send(ana, { id: randomUUID(), action: "deliver", orderId: last.id, version: await version(last.id), tendered: "100", age: sinceMidnight + 5 * minute })).status, 200)
      const door = (await db.deliveryEvent.findFirstOrThrow({ where: { orderId: last.id, state: "delivered" } })).createdAt, place = { timeZone: "America/Sao_Paulo" }
      assert.equal(door.toLocaleDateString("sv-SE", place), new Date(Date.now() - 24 * 60 * minute).toLocaleDateString("sv-SE", place))
      const month = new Date(new Date(Date.now() - 45 * day).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }).slice(0, 7) + "-01")
      await db.financeClosing.create({ data: { month, totals: {}, warnings: [], ...audit } })
      near(await late(50 * day, 45 * day), 0)
    })
    await t.test("an expired session changes nothing, and the same step passes after signing in", async () => {
      const order = await onTheRoad(), body = { id: randomUUID(), action: "deliver", orderId: order.id, version: await version(order.id), tendered: "100" }
      await db.staffSession.updateMany({ where: { login: "ana" }, data: { expiresAt: new Date(Date.now() - 1000) } })
      const refused = await send(ana, body)
      assert.deepEqual([refused.status, refused.body.code], [428, undefined])
      assert.equal((await facts(order.id)).state, "dispatched")
      ana.headers = await enter(ana.login, ana.secret, ana.headers.authorization)
      assert.equal((await send(ana, body)).status, 200)
    })
    await t.test("money short, bad input and other steps are refused for good", async () => {
      const order = await onTheRoad(), now = { orderId: order.id, version: await version(order.id) }
      for (const bad of [{ action: "deliver", tendered: "1,00" }, { action: "deliver" }, { action: "deliver", tendered: "abc" }, { action: "fail", reason: "  " }, { action: "fail", reason: "x".repeat(241) }, { action: "assign", courierId: ana.courier }, { action: "depart" }]) {
        const answer = await send(ana, { id: randomUUID(), ...now, ...bad })
        assert.deepEqual([answer.status, answer.body.code], [409, "refused"], JSON.stringify(bad))
      }
      assert.deepEqual([(await send(ana, { id: "1", ...now, action: "deliver", tendered: "100" })).body.code, (await facts(order.id)).receipts], ["refused", 0])
      // An older page without ids still works.
      const old = await app.request("/api/delivery", { method: "POST", headers: ana.headers, body: JSON.stringify({ ...now, action: "deliver", tendered: "100" }) })
      assert.deepEqual([old.status, await old.json()], [200, { ok: true }])
    })
    await t.test("an account without its own deliveries cannot use it", async () => {
      await manage({ action: "createRole", name: "Despacho", permissions: ["orders.view", "delivery.dispatch"] }, "terminal")
      const { secret } = await manage({ action: "add", login: "despacho", roleId: await roleByName("Despacho") }, "terminal")
      const order = await onTheRoad(), headers = await enter("despacho", secret!)
      const queue = await (await app.request("/api/queue", { headers })).json()
      assert.equal(queue.device, undefined)
      const answer = await send({ login: "despacho", secret: "", device: "x", headers, courier: 0 }, { id: randomUUID(), action: "deliver", orderId: order.id, version: await version(order.id), tendered: "100" })
      assert.equal(answer.status, 403)
      assert.equal((await facts(order.id)).state, "dispatched")
    })
  } finally { await db.$disconnect() }
})
