import assert from "node:assert/strict"
import test from "node:test"
import { db } from "../server/db.ts"
import { createApp } from "../server/http/app.ts"
import { roleByName } from "../server/manager.ts"
import { isolated, manager, setup } from "./operations.ts"

test("Gestão replaces the pairing code without a restart", { skip: !isolated }, async () => {
  const app = createApp({ demo: true, tls: true, pairingCode: "12345678", checkDatabase: async () => ({}) })
  const post = (path: string, headers: Record<string, string>, body: unknown = {}) =>
    app.request("/api/" + path, { method: "POST", headers, body: JSON.stringify(body) })
  const pair = (pairingCode: string) => post("pair", {}, { pairingCode, deviceName: "Teste" })

  try {
    const secret = await setup()
    const paired = await pair("12345678")
    assert.equal(paired.status, 201)
    const device = { authorization: "Bearer " + (await paired.json()).token }
    const session = await post("session", device, { login: manager.login, secret })
    const staff = { ...device, "x-staff-session": (await session.json()).token }

    const account = await post("manager", staff, { action: "add", login: "caixa", roleId: await roleByName("Caixa") })
    const other = await pair("12345678")
    const cashierDevice = { authorization: "Bearer " + (await other.json()).token }
    const cashierSession = await post("session", cashierDevice, { login: "caixa", secret: (await account.json()).secret })
    const cashier = { ...cashierDevice, "x-staff-session": (await cashierSession.json()).token }
    assert.equal((await post("manager/pairing/rotate", cashier)).status, 403)
    assert.equal((await post("manager/pairing/rotate", device)).status, 428)

    const rotated = await post("manager/pairing/rotate", staff)
    assert.equal(rotated.status, 200)
    const { pairingCode } = await rotated.json()
    assert.match(pairingCode, /^\d{8}$/)
    assert.notEqual(pairingCode, "12345678")
    assert.equal((await pair("12345678")).status, 401)
    assert.equal((await pair(pairingCode)).status, 201)
    assert.equal((await (await post("manager/pairing", staff)).json()).pairingCode, pairingCode)
    // Screens paired with the old code keep working.
    assert.equal((await app.request("/api/queue", { headers: staff })).status, 200)

    const events = await db.managementEvent.findMany({ where: { target: "Pareamento" }, select: { action: true, detail: true } })
    assert.deepEqual(events.map(e => e.action).sort(), ["Código de pareamento exibido", "Código de pareamento trocado"])
    assert.ok(events.every(e => !e.detail.includes(pairingCode)))
  } finally {
    await db.$disconnect()
  }
})
