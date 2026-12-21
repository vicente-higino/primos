import assert from "node:assert/strict"
import test from "node:test"
import { db } from "../server/db.ts"
import { createApp } from "../server/http/app.ts"
import { permissionList } from "../src/permissions.ts"
import { ensureMenu } from "../server/menu.ts"
import { restoreDemoOrders } from "../server/orders.ts"
import { isolated } from "./operations.ts"

test("first run creates one manager, then closes", { skip: !isolated }, async () => {
  const app = createApp({ demo: true, tls: true, checkDatabase: async () => ({}) })
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    app.request("/api/" + path, { method: "POST", headers, body: JSON.stringify(body) })
  const needed = async () => (await (await app.request("/api/setup")).json()).needed
  const secret = "senha de teste"

  try {
    assert.equal(await db.serviceState.count(), 0, "Use an empty migrated database")
    await ensureMenu()
    await restoreDemoOrders()
    assert.equal(await needed(), true)

    for (const body of [{ login: "Ana", secret }, { login: "a", secret }, { login: "ana", secret: "curta" },
      { login: "ana", secret: " ".repeat(9) }, { login: "ana", secret: "x".repeat(129) }, { login: "ana" }])
      assert.equal((await post("setup", body)).status, 400, JSON.stringify(body))
    assert.equal(await db.staff.count(), 0)

    // Two screens submit together: one account, and the other is told to sign in.
    const race = await Promise.all(["ana", "bia"].map(login => post("setup", { login, secret })))
    assert.deepEqual(race.map(r => r.status).sort(), [201, 409])
    const { login, role } = await db.staff.findFirstOrThrow({ include: { role: true } })
    assert.equal(await db.staff.count(), 1)
    assert.equal(role.system, true)
    assert.equal(await needed(), false)
    assert.equal((await post("setup", { login: "leo", secret })).status, 409)

    const session = await (await post("session", { login, secret })).json()
    const staff = { authorization: "Bearer " + session.deviceToken, "x-staff-session": session.token }
    const queue = await (await app.request("/api/queue", { headers: staff })).json()
    assert.equal(queue.staff.login, login)
    assert.deepEqual(queue.staff.permissions, permissionList)

    const event = await db.managementEvent.findFirstOrThrow({ where: { action: "Conta criada" } })
    assert.deepEqual([event.actor, event.target], [login, login])
    assert.ok(!JSON.stringify(event).includes(secret))

    // A disabled account still counts, so setup never reopens on an existing installation.
    await db.staff.update({ where: { login }, data: { enabled: false } })
    assert.equal(await needed(), false)
    assert.equal((await post("setup", { login: "leo", secret })).status, 409)

    // The pairing code and its routes are gone.
    assert.equal((await post("pair", { pairingCode: "12345678" })).status, 401)
  } finally {
    await db.$disconnect()
  }
})
