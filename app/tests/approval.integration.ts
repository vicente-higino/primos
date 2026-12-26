import assert from "node:assert/strict"
import test from "node:test"
import { db } from "../server/db.ts"
import { createApp } from "../server/http/app.ts"
import { manage, roleByName } from "../server/manager.ts"
import { saveOrder } from "../server/orders.ts"
import { enroll, audit, checkout, isolated, manager, sale, setup } from "./operations.ts"

// Milestone 40: counter approval with a personal PIN. Run against a fresh, migrated verify_ database with PRIMOS_TEST=1.
test("a second employee approves one cancellation with a throttled PIN", { skip: !isolated }, async () => {
  const app = createApp({ demo: true, tls: true, checkDatabase: async () => {} })
  type Headers = Record<string, string>
  const post = (path: string, headers: Headers, body: unknown) =>
    app.request("/api/" + path, { method: "POST", headers, body: JSON.stringify(body) })
  async function login(device: Headers, login: string, secret: string) {
    const response = await post("session", device, { login, secret })
    assert.equal(response.status, 200, "login " + login)
    return { ...device, "x-staff-session": (await response.json()).token }
  }
  async function expect(response: Response, status: number, message?: RegExp) {
    const body = await response.json()
    assert.equal(response.status, status, JSON.stringify(body))
    if (message) assert.match(body.error, message)
  }

  try {
    const secret = await setup()
    const gerente = await login(await enroll(), manager.login, secret)
    const caixa = await (await post("manager", gerente, { action: "add", login: "bia", roleId: await roleByName("Caixa") })).json()
    const atendente = await (await post("manager", gerente, { action: "add", login: "leo", roleId: await roleByName("Atendente") })).json()
    const bia = await login(await enroll(), "bia", caixa.secret)
    const leo = await login(await enroll(), "leo", atendente.secret)

    const order = await saveOrder(await sale(), audit, false)
    const cancel = (approval?: { login: string; pin: string }) => post("corrections", bia, {
      action: "cancel", orderId: order.id, revision: order.revision ?? 0, status: "new", paymentId: null, deliveryVersion: null,
      reason: "Cliente desistiu", approval })

    // The names offered: other people with a PIN and every permission asked for, and only to who may ask.
    const names = async (headers: Headers, needed = "orders.cancel") => (await app.request("/api/approvers?for=" + needed, { headers }))
    assert.deepEqual(await (await names(bia)).json(), [], "nobody has a PIN yet")
    assert.equal((await names(await enroll())).status, 428, "nobody signed in")
    assert.equal((await names(bia, "staff.manage")).status, 400)

    // Without the permission and without approval, the server refuses.
    await expect(await cancel(), 403)
    // Only employees who can cancel or refund set a PIN, after re-entering their password. Weak PINs are refused.
    await expect(await post("pin", leo, { secret: atendente.secret, pin: "2580" }), 403)
    await expect(await post("pin", gerente, { secret: "senha errada", pin: "2580" }), 403, /Senha incorreta/)
    await expect(await post("pin", gerente, { secret, pin: "1234" }), 409, /sequência/)
    await expect(await post("pin", gerente, { secret, pin: "9999" }), 409, /repetidos/)
    await expect(await post("pin", gerente, { secret, pin: "2580" }), 200)
    const stored = await db.staff.findUniqueOrThrow({ where: { login: manager.login } })
    assert.ok(stored.approvalPinHash && !stored.approvalPinHash.includes("2580"), "PIN stored only as a hash")

    assert.deepEqual(await (await names(bia, "orders.cancel,orders.refund")).json(), [{ login: manager.login, locked: false }])
    assert.deepEqual(await (await names(gerente)).json(), [], "never the person asking")

    // Self-approval, an approver without the permission and malformed PINs are refused without detail.
    await expect(await cancel({ login: "bia", pin: "2580" }), 403, /outra pessoa/)
    await expect(await cancel({ login: "leo", pin: "2580" }), 403, /Aprovação recusada/)
    await expect(await cancel({ login: manager.login, pin: "25" }), 400)

    // Five wrong PINs lock the approver; the correct PIN is then refused until the PIN is cleared.
    for (let i = 0; i < 5; i++) await expect(await cancel({ login: manager.login, pin: "0000" }), 403, /Aprovação recusada/)
    await expect(await cancel({ login: manager.login, pin: "2580" }), 429, /bloqueado/)
    assert.deepEqual(await (await names(bia)).json(), [{ login: manager.login, locked: true }])
    assert.equal((await db.order.findUniqueOrThrow({ where: { id: order.id } })).canceledAt, null)
    await manage({ action: "clearPin", login: manager.login }, "terminal")
    await expect(await cancel({ login: manager.login, pin: "2580" }), 403, /Aprovação recusada/)
    await expect(await post("pin", gerente, { secret, pin: "2580" }), 200)

    // The approved cancellation records both people.
    await expect(await cancel({ login: manager.login, pin: "2580" }), 200)
    const saved = await db.order.findUniqueOrThrow({ where: { id: order.id }, include: { corrections: true } })
    assert.ok(saved.canceledAt)
    assert.equal(saved.corrections[0].actor, "bia")
    assert.equal(saved.corrections[0].approvedBy, manager.login)
    const events = await db.managementEvent.findMany({ orderBy: { id: "asc" } })
    assert.ok(events.some(e => e.action === "Aprovação no balcão" && e.actor === "bia" && /aprovado por gerente/.test(e.detail)))
    assert.ok(events.some(e => e.action === "PIN de aprovação definido" && e.target === manager.login))
    assert.ok(events.some(e => e.action === "PIN de aprovação removido"))
    assert.ok(!events.some(e => /2580|0000/.test(e.detail)), "PINs never logged")

    // A manager's own cancellation needs no approval and records none.
    const second = await saveOrder(await sale(), audit, false)
    await expect(await post("corrections", gerente, { action: "cancel", orderId: second.id, revision: second.revision ?? 0, status: "new",
      paymentId: null, deliveryVersion: null, reason: "Teste" }), 200)
    const own = await db.orderCorrection.findFirstOrThrow({ where: { orderId: second.id } })
    assert.equal(own.approvedBy, null)

    // Dedicated terminals accept approved cancellations. Delivery terminals stay limited to delivery orders.
    const register = await login(await enroll({ terminal: "Cashier" }), "bia", caixa.secret)
    const counter = await saveOrder(await sale(), audit, false)
    await expect(await post("corrections", register, { action: "cancel", orderId: counter.id, revision: counter.revision ?? 0, status: "new",
      paymentId: null, deliveryVersion: null, reason: "Cliente desistiu no caixa", approval: { login: manager.login, pin: "2580" } }), 200)
    assert.equal((await db.orderCorrection.findFirstOrThrow({ where: { orderId: counter.id } })).approvedBy, manager.login)
    // A refund of a completed order on the Caixa terminal, approved at the counter.
    const done = await checkout()
    const payment = await db.payment.findFirstOrThrow({ where: { orderId: done.id } })
    await expect(await post("corrections", register, { action: "refund", orderId: done.id, revision: 0, status: "completed",
      paymentId: payment.id, deliveryVersion: null, amount: "1,00", shiftId: 1, confirmed: true, reason: "Item faltando",
      approval: { login: manager.login, pin: "2580" } }), 200)
    const refund = await db.orderCorrection.findFirstOrThrow({ where: { orderId: done.id, action: "refund" } })
    assert.equal(refund.refund.toNumber(), 1)
    assert.equal(refund.approvedBy, manager.login)
    const dispatch = await login(await enroll({ terminal: "Delivery" }), "bia", caixa.secret)
    const pickup = await saveOrder(await sale(), audit, false)
    await expect(await post("corrections", dispatch, { action: "cancel", orderId: pickup.id, revision: pickup.revision ?? 0, status: "new",
      paymentId: null, deliveryVersion: null, reason: "x", approval: { login: manager.login, pin: "2580" } }), 409, /mudou/)

    // Ten failures from one screen block further PIN attempts there for a while.
    const third = await saveOrder(await sale(), audit, false)
    const attempt = () => post("corrections", leo, { action: "cancel", orderId: third.id, revision: third.revision ?? 0, status: "new",
      paymentId: null, deliveryVersion: null, reason: "x", approval: { login: "ninguem", pin: "4826" } })
    for (let i = 0; i < 10; i++) await expect(await attempt(), 403)
    await expect(await attempt(), 429, /Muitas tentativas/)
  } finally {
    await db.$disconnect()
  }
})
