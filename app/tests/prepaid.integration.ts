import assert from "node:assert/strict"
import { createHash, randomUUID } from "node:crypto"
import test from "node:test"
import { audit, isolated, manager, sale, setup } from "./operations.ts"
import { db } from "../server/db.ts"
import { createApp } from "../server/http/app.ts"
import { saveOrder } from "../server/orders.ts"
import { recordCash } from "../server/cash.ts"
import { manage, roleByName } from "../server/manager.ts"
import type { Permission } from "../src/permissions.ts"
import { accessFrom } from "../src/permissions.ts"
import type { DeliveryInput } from "../src/delivery.ts"

const delivery: DeliveryInput = { phone: "(21) 97777-0001", address: "Rua Fictícia, 10", reference: "",
  fee: "5.00", minutes: 30, collection: "prepaid", tendered: "" }
const access = accessFrom(manager.permissions)

async function order(fields: Record<string, unknown> = {}) {
  return { ...await sale(), orderType: "Delivery" as const, source: "Phone" as const, customer: "Cliente Fictício", delivery, ...fields }
}

test("orders paid when placed: receipt in the open shift, cash rules, rollback and access", { skip: !isolated }, async () => {
  try {
    const secret = await setup()

    // Pix paid online: the order is saved paid, with a receipt in the open shift for the total with fee.
    const pix = await saveOrder(await order({ payment: { method: "pix", tendered: "" } }), audit, false, access)
    assert.equal(pix.paid, true)
    let receipt = await db.payment.findFirstOrThrow({ where: { orderId: pix.id } })
    assert.equal(receipt.method, "pix")
    assert.equal(receipt.amount.toNumber(), pix.total)
    assert.equal(receipt.tendered.toNumber(), pix.total)
    assert.equal(receipt.shiftId, 1)
    assert.equal(receipt.recordedBy, audit.actor)

    // Cash at the counter keeps the amount received for change; too little is refused and nothing is saved.
    const orders = await db.order.count()
    await assert.rejects(saveOrder(await order({ payment: { method: "cash", tendered: "1.00" } }), audit, false, access), /valor recebido/)
    assert.equal(await db.order.count(), orders)
    const cash = await saveOrder(await order({ payment: { method: "cash", tendered: "100.00" } }), audit, false, access)
    receipt = await db.payment.findFirstOrThrow({ where: { orderId: cash.id } })
    assert.equal(receipt.tendered.toNumber(), 100)
    assert.equal(receipt.amount.toNumber(), cash.total)

    // Only prepaid deliveries can be paid at creation.
    await assert.rejects(saveOrder(await order({ delivery: { ...delivery, collection: "pix" }, payment: { method: "pix", tendered: "" } }), audit, false, access), /pagas antes da saída/)
    await assert.rejects(saveOrder({ ...await sale(), payment: { method: "pix", tendered: "" } }, audit, false, access), /pagas antes da saída/)
    await assert.rejects(saveOrder(await order({ payment: { method: "pix", tendered: "" } }), audit, true, access))

    // Cash needs the drawer's operator or all-shift access; Pix does not.
    const attendant = accessFrom((await db.role.findUniqueOrThrow({ where: { id: await roleByName("Atendente") } })).permissions as Permission[])
    await assert.rejects(saveOrder(await order({ payment: { method: "cash", tendered: "" } }), { ...audit, actor: "outra" }, false, attendant), /outro operador/)
    const byAttendant = await saveOrder(await order({ payment: { method: "card", tendered: "" } }), audit, false, attendant)
    assert.equal(byAttendant.paid, true)

    // A paid delivery can leave without passing through Caixa again, and cannot be paid twice.
    await assert.rejects(recordCash({ action: "pay", shiftId: 1, method: "pix", orderId: pix.id, revision: 0 }, manager, audit.deviceId), /já pago/)

    // HTTP: a Delivery terminal records Pix as paid. Cash is refused without drawer access; the Totem cannot pay.
    const pairingCode = randomUUID()
    const app = createApp({ demo: true, tls: true, pairingCodeHash: createHash("sha256").update(pairingCode).digest(),
      checkDatabase: async () => undefined })
    const post = (path: string, headers: Record<string, string>, body: unknown) =>
      app.request("/api/" + path, { method: "POST", headers, body: JSON.stringify(body) })
    async function pair(terminal: string) {
      const res = await post("pair", {}, { pairingCode, terminal })
      assert.equal(res.status, 201)
      return { authorization: "Bearer " + (await res.json()).token }
    }
    // An employee who takes and dispatches orders but has no drawer access.
    const { id: roleId } = await db.role.create({ data: { name: "Despacho teste", nameKey: "despacho teste",
      permissions: ["orders.view", "orders.create", "delivery.dispatch"] } })
    const { secret: dispatchSecret } = await manage({ action: "add", login: "despacho", roleId }, "terminal")
    const device = await pair("Delivery")
    for (const [login, password, cashOk] of [["despacho", dispatchSecret!, false], [manager.login, secret, true]] as const) {
      const session = await post("session", device, { login, secret: password })
      assert.equal(session.status, 200, login)
      const staff = { ...device, "x-staff-session": (await session.json()).token }
      const paidPix = await post("orders", staff, await order({ payment: { method: "pix", tendered: "" } }))
      assert.equal(paidPix.status, 201, login)
      assert.equal((await paidPix.json()).paid, true)
      const paidCash = await post("orders", staff, await order({ payment: { method: "cash", tendered: "" } }))
      assert.equal(paidCash.status, cashOk ? 201 : 403, login)
    }
    const kiosk = await pair("Kiosk")
    assert.equal((await post("orders", kiosk, { ...await sale(), source: "Kiosk", payment: { method: "pix", tendered: "" } })).status, 403)
    // No open drawer: the order is refused rather than saved unpaid.
    await db.cashShift.update({ where: { id: 1 }, data: { closedAt: new Date(), closedBy: manager.login, counted: 0, expected: 0 } })
    const before = await db.order.count()
    await assert.rejects(saveOrder(await order({ payment: { method: "pix", tendered: "" } }), audit, false, access), /Caixa fechado/)
    assert.equal(await db.order.count(), before)

  } finally { await db.$disconnect() }
})
