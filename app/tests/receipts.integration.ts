import assert from "node:assert/strict"
import test from "node:test"
import { db } from "../server/db.ts"
import { createApp } from "../server/http/app.ts"
import { roleByName } from "../server/manager.ts"
import { enroll, audit, isolated, manager, sale, setup } from "./operations.ts"
import { recordCash } from "../server/cash.ts"
import { saveOrder } from "../server/orders.ts"

test("receipt items follow the shift scope of the drawer and history", { skip: !isolated }, async () => {
  const app = createApp({ demo: true, tls: true, checkDatabase: async () => {} })
  type Headers = Record<string, string>
  const post = (path: string, headers: Headers, body: unknown) =>
    app.request("/api/" + path, { method: "POST", headers, body: JSON.stringify(body) })
  async function login(name: string, secret: string) {
    const device = await enroll()
    const response = await post("session", device, { login: name, secret })
    assert.equal(response.status, 200)
    return { ...device, "x-staff-session": (await response.json()).token }
  }
  const items = (id: number | string, headers: Headers) => app.request("/api/cash/receipts/" + id + "/items", { headers })

  try {
    const secret = await setup()
    const boss = await login(manager.login, secret)
    const order = await saveOrder(await sale(2), audit, false)
    await recordCash({ action: "pay", shiftId: 1, method: "pix", orderId: order.id }, manager, audit.deviceId)
    const payment = await db.payment.findFirstOrThrow({ where: { orderId: order.id } })

    const add = async (name: string, role: string) => {
      const account = await post("manager", boss, { action: "add", login: name, roleId: await roleByName(role) })
      assert.equal(account.status, 200)
      return login(name, (await account.json()).secret)
    }
    const cashier = await add("caixa2", "Caixa")
    const cook = await add("chapa", "Cozinha")

    const own = await items(payment.id, boss)
    assert.equal(own.status, 200)
    const body = await own.json()
    assert.deepEqual(Object.keys(body).sort(), ["demo", "lines", "order"])
    // Enough to print the receipt again, without who bought it.
    assert.equal(body.order.number, order.number)
    assert.equal(body.order.paid, true)
    assert.equal(body.order.customer, "")
    assert.equal(body.demo, false)
    assert.equal(body.lines[0].quantity, 2)
    assert.equal(body.lines[0].name, order.lines[0].name)

    // The open shift is readable by another cashier, as in the drawer.
    assert.equal((await items(payment.id, cashier)).status, 200)
    assert.equal((await items(payment.id, cook)).status, 403)
    assert.equal((await items("abc", boss)).status, 400)
    assert.equal((await items(0, boss)).status, 400)
    assert.equal((await items(999999, boss)).status, 404)

    // Once closed, only the opener and staff who see every shift keep access.
    const shift = await (await app.request("/api/queue", { headers: boss })).json()
    assert.equal((await post("cash", boss, { action: "close", shiftId: 1, counted: "100",
      paymentCount: shift.cash.receipts.length, correctionCount: shift.cash.correctionCount })).status, 200)
    assert.equal((await items(payment.id, cashier)).status, 404)
    assert.equal((await items(payment.id, boss)).status, 200)
    const history = await (await app.request("/api/cash/history", { headers: boss })).json()
    assert.equal(history.shifts[0].receipts[0].orderId, order.id)
  } finally {
    await db.$disconnect()
  }
})
