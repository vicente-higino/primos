import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { db } from "../server/db.ts"
import { createApp } from "../server/http/app.ts"
import { currentMenu, frequentProducts } from "../server/menu.ts"
import { saveOrder } from "../server/orders.ts"
import { audit, enroll, filled, isolated, manager, plain, sale, setup } from "./operations.ts"

test("frequent products count recent orders, not units, and only staff who take orders read them", { skip: !isolated }, async () => {
  const app = createApp({ demo: true, tls: true, checkDatabase: async () => undefined })
  const read = (headers: Record<string, string>) => app.request("/api/menu/frequent", { headers })
  try {
    const secret = await setup()
    const [first, second, third] = (await currentMenu()).items.filter(item => item.station === "Grill" && plain(item))
    const order = async (item: typeof first, quantity = 1) => {
      const draft = await sale(quantity)
      return saveOrder({ ...draft, total: item.base * quantity, lines: [{ ...draft.lines[0], id: randomUUID(), productId: item.id, name: item.name, changes: filled(item) }] }, audit, false)
    }
    await order(first, 50)
    await order(second)
    await order(second)
    for (let i = 0; i < 3; i++) await db.order.update({ where: { id: (await order(third)).id }, data: { canceledAt: new Date() } })
    const old = await order(third)
    await db.order.update({ where: { id: old.id }, data: { createdAt: new Date(Date.now() - 31 * 86_400_000) } })
    assert.deepEqual(await frequentProducts(), [second.id, first.id])
    assert.deepEqual(await frequentProducts(1), [second.id])

    const device = await enroll()
    const session = await app.request("/api/session", { method: "POST", headers: device, body: JSON.stringify({ login: manager.login, secret }) })
    const allowed = await read({ ...device, "x-staff-session": (await session.json()).token })
    assert.equal(allowed.status, 200)
    assert.deepEqual(await allowed.json(), { products: [second.id, first.id], shortcuts: [], canPin: true })
    assert.equal((await read({})).status, 401)
    assert.notEqual((await read(device)).status, 200, "no employee signed in")
    assert.equal((await read(await enroll({ terminal: "Kiosk" }))).status, 403)
    assert.equal((await read(await enroll({ station: "Grill" }))).status, 403)
  } finally { await db.$disconnect() }
})
