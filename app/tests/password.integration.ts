import assert from "node:assert/strict"
import test from "node:test"
import { db } from "../server/db.ts"
import { createApp } from "../server/http/app.ts"
import { manage, roleByName } from "../server/manager.ts"
import { enroll, isolated, setup } from "./operations.ts"

// Run against a fresh, migrated verify_ database with PRIMOS_TEST=1.
test("employees change only their own password, with the current one", { skip: !isolated }, async () => {
  const app = createApp({ demo: true, tls: true, checkDatabase: async () => {} })
  type Headers = Record<string, string>
  const post = (path: string, headers: Headers, body: unknown) =>
    app.request("/api/" + path, { method: "POST", headers, body: JSON.stringify(body) })
  const enter = async (device: Headers, login: string, secret: string) => {
    const response = await post("session", device, { login, secret })
    assert.equal(response.status, 200, "login " + login)
    return { ...device, "x-staff-session": (await response.json()).token as string }
  }
  const change = (headers: Headers, secret: string, password: string, extra = {}) => post("password", headers, { secret, password, ...extra })
  const status = async (headers: Headers) => (await app.request("/api/queue", { headers })).status

  try {
    const secret = await setup()
    const cook = (await manage({ action: "add", login: "leo", roleId: await roleByName("Cozinha") }, "terminal")).secret!
    const cashier = (await manage({ action: "add", login: "bia", roleId: await roleByName("Caixa") }, "terminal")).secret!
    const first = "nova senha do leo"

    // The least privileged role may do it. Other sessions of that account end, this one and other people's stay.
    const gerente = await enter(await enroll(), "gerente", secret)
    const here = await enter(await enroll(), "leo", cook), device = await enroll(), there = await enter(device, "leo", cook)
    assert.equal((await change(here, "errada", first)).status, 403)
    for (const bad of ["curta", " ".repeat(10), "com\nquebra de linha", "x".repeat(129)]) assert.equal((await change(here, cook, bad)).status, 400)
    assert.equal((await post("password", here, { password: first })).status, 400)
    assert.equal(await status(there), 200, "refusals change nothing")
    // Naming another account is ignored: the session decides whose password changes.
    assert.equal((await change(here, cook, first, { login: "gerente" })).status, 200)
    assert.deepEqual([await status(here), await status(there), await status(gerente)], [200, 428, 200])
    assert.equal((await post("session", device, { login: "leo", secret: cook })).status, 403)
    await enter(device, "leo", first)
    await enter(await enroll(), "gerente", secret)

    // The manager too, who cannot reset their own account in Gestão.
    assert.equal((await change(gerente, secret, "nova senha do gerente")).status, 200)

    // Dedicated terminals with a login accept it. Station and kiosk screens and strangers do not.
    const register = await enter(await enroll({ terminal: "Cashier" }), "bia", cashier)
    assert.equal((await change(register, cashier, "nova senha da bia")).status, 200)
    for (const screen of [await enroll({ station: "Grill" }), await enroll({ terminal: "Kiosk" })])
      assert.equal((await change(screen, first, "outra senha longa")).status, 403)
    assert.equal((await change(await enroll(), first, "outra senha longa")).status, 428)
    assert.equal((await change({}, first, "outra senha longa")).status, 401)

    const events = await db.managementEvent.findMany({ where: { action: "Senha alterada" }, orderBy: { id: "asc" } })
    assert.deepEqual(events.map(e => [e.actor, e.target, e.detail]), [["leo", "leo", ""], ["gerente", "gerente", ""], ["bia", "bia", ""]])

    // Guesses count per account, across its screens, and then even the right password waits.
    const second = await enter(device, "leo", first)
    for (let i = 0; i < 5; i++) assert.equal((await change(i % 2 ? here : second, "chute " + i, "outra senha longa")).status, 403)
    assert.equal((await change(here, first, "outra senha longa")).status, 429)
  } finally {
    await db.$disconnect()
  }
})
