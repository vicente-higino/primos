import assert from "node:assert/strict"
import test from "node:test"
import { enroll, isolated, sale, setup } from "./operations.ts"
import { db } from "../server/db.ts"
import { createApp } from "../server/http/app.ts"
import { manage, roleByName } from "../server/manager.ts"
import type { DeliveryInput } from "../src/delivery.ts"

const delivery: DeliveryInput = { phone: "(21) 97777-0002", address: "Rua Fictícia, 20", reference: "",
  fee: "5.00", minutes: 30, collection: "prepaid", tendered: "" }

async function order(fields: Record<string, unknown> = {}) {
  return { ...await sale(), orderType: "Delivery" as const, source: "Phone" as const, customer: "Cliente Fictício", delivery, ...fields }
}

test("Delivery screen receives deliveries into another operator's open drawer, and nothing else", { skip: !isolated }, async () => {
  try {
    await setup()
    const app = createApp({ demo: true, tls: true, checkDatabase: async () => undefined })
    const call = (method: string, path: string, headers: Record<string, string>, body?: unknown) =>
      app.request("/api/" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
    // A Caixa employee who did not open the drawer (the manager did, in setup).
    const { secret } = await manage({ action: "add", login: "entregas", roleId: await roleByName("Caixa") }, "terminal")
    const signIn = async (device: Record<string, string>) => {
      const session = await call("POST", "session", device, { login: "entregas", secret })
      assert.equal(session.status, 200)
      return { ...device, "x-staff-session": (await session.json()).token as string }
    }
    const desk = await signIn(await enroll({ terminal: "Delivery" }))
    const general = await signIn(await enroll())

    // The Delivery screen now sees the open drawer.
    const queue = await (await call("GET", "queue", desk)).json()
    assert.equal(queue.cash?.id, 1)
    assert.equal(queue.cash.openedBy, "gerente")

    // Cash already received when the delivery is placed.
    const placed = await call("POST", "orders", desk, await order({ payment: { method: "cash", tendered: "100.00" } }))
    assert.equal(placed.status, 201)
    const placedId = (await placed.json()).id as string
    assert.equal((await db.payment.findFirstOrThrow({ where: { orderId: placedId } })).recordedBy, "entregas")

    // A prepaid delivery received later on the Delivery screen.
    const unpaid = await (await call("POST", "orders", desk, await order())).json()
    const pay = { action: "pay", shiftId: 1, orderId: unpaid.id, method: "cash", tendered: "100.00", revision: unpaid.revision ?? 0 }
    // The same employee on a general screen keeps the old rule.
    const elsewhere = await call("POST", "cash", general, pay)
    assert.equal(elsewhere.status, 409)
    assert.match((await elsewhere.json()).error, /outro operador/)
    const paid = await call("POST", "cash", desk, pay)
    assert.equal(paid.status, 200)
    const receipt = await db.payment.findFirstOrThrow({ where: { orderId: unpaid.id } })
    assert.equal(receipt.shiftId, 1)
    assert.equal(receipt.recordedBy, "entregas")
    assert.equal(receipt.method, "cash")

    // Counter sales stay in the Caixa.
    const counter = await db.order.findFirstOrThrow({ where: { delivery: null, status: { not: "completed" }, canceledAt: null, payments: { none: {} } } })
    const refused = await call("POST", "cash", desk, { action: "pay", shiftId: 1, orderId: counter.id, method: "pix", revision: counter.revision })
    assert.equal(refused.status, 409)
    assert.match((await refused.json()).error, /balcão/)
    assert.equal(await db.payment.count({ where: { orderId: counter.id } }), 0)

    // Opening, closing and corrections are not available on the Delivery screen.
    for (const body of [
      { action: "open", opening: "10.00" },
      { action: "close", shiftId: 1, counted: "0.00", paymentCount: 0 },
      { action: "move", shiftId: 1, kind: "withdrawal", amount: "1.00", reason: "Teste" },
    ]) assert.equal((await call("POST", "cash", desk, body)).status, 403, body.action)
    assert.equal((await db.cashShift.findUniqueOrThrow({ where: { id: 1 } })).closedAt, null)

    // An attendant without cash access still cannot receive there.
    const { secret: other } = await manage({ action: "add", login: "atende", roleId: await roleByName("Atendente") }, "terminal")
    const device = await enroll({ terminal: "Delivery" })
    const session = await call("POST", "session", device, { login: "atende", secret: other })
    const attendant = { ...device, "x-staff-session": (await session.json()).token as string }
    const next = await (await call("POST", "orders", attendant, await order())).json()
    assert.equal((await call("POST", "cash", attendant, { ...pay, orderId: next.id, revision: next.revision ?? 0 })).status, 403)
  } finally { await db.$disconnect() }
})
