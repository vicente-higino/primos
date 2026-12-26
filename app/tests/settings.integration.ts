import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import test from "node:test"
import { db } from "../server/db.ts"
import { createApp } from "../server/http/app.ts"
import { roleByName } from "../server/manager.ts"
import { settingValues } from "../server/settings.ts"
import { enroll, isolated, manager, setup } from "./operations.ts"

// Run against a fresh, migrated verify_ database with PRIMOS_TEST=1.
test("integration settings are encrypted, audited, local and never returned", { skip: !isolated }, async () => {
  process.env.GOOGLE_MAPS_API_KEY = "environment-key-must-not-be-imported"
  const create = (demo: boolean) => createApp({ demo, tls: true, checkDatabase: async () => {} })
  const app = create(true)
  type Headers = Record<string, string>
  const from = (remoteAddress: string) => ({ incoming: { socket: { remoteAddress } } })
  const send = (path: string, headers: Headers, body?: unknown, address = "127.0.0.1", target = app) =>
    target.request("/api/" + path, { method: body === undefined ? "GET" : "POST", headers, body: body === undefined ? undefined : JSON.stringify(body) }, from(address))
  async function login(name: string, secret: string) {
    const device = await enroll()
    const response = await send("session", device, { login: name, secret })
    assert.equal(response.status, 200)
    return { ...device, "x-staff-session": (await response.json()).token }
  }
  try {
    const staff = await login(manager.login, await setup())
    const key = "fictional_" + randomBytes(12).toString("hex")
    let view = await (await send("settings", staff)).json()
    assert.equal(view.local, true)
    assert.deepEqual(view.fields.GOOGLE_MAPS_API_KEY, { state: "empty" }, "test databases ignore the environment")

    const saved = await send("settings", staff, { values: { GOOGLE_MAPS_API_KEY: key, GOOGLE_GEOCODER_DAILY_LIMIT: "50" } })
    assert.equal(saved.status, 200)
    const text = await saved.text()
    assert.ok(!text.includes(key))
    view = JSON.parse(text)
    assert.equal(view.fields.GOOGLE_MAPS_API_KEY.state, "saved")
    assert.equal(view.fields.GOOGLE_MAPS_API_KEY.value, undefined)
    assert.equal(view.fields.GOOGLE_GEOCODER_DAILY_LIMIT.value, "50")
    assert.deepEqual(await settingValues(), { GOOGLE_MAPS_API_KEY: key, GOOGLE_GEOCODER_DAILY_LIMIT: "50" })
    assert.ok(!JSON.stringify(await db.setting.findMany()).includes(key), "encrypted at rest")

    for (const values of [{}, { RESTAURANT_POINT: "-91, 0" }, { RESTAURANT_POINT: "0, 180.1" }, { RESTAURANT_POINT: "1," }, { GOOGLE_GEOCODER_DAILY_LIMIT: "0" }, { GOOGLE_MAPS_API_KEY: "" }, { DATABASE_URL: "x" }, { WA_RELAY_URL: "http://relay.test" }, { PRIMOS_AI_MODE: "live" }, { PRIMOS_AI_BUDGET_USD: "0,00" }])
      assert.equal((await send("settings", staff, { values })).status, 400, JSON.stringify(values))
    assert.equal((await send("settings", staff, { values: { GOOGLE_MAPS_API_KEY: null } }, "192.168.1.20")).status, 403)
    assert.equal((await send("settings", staff, { values: { STORE_MAPS_KEY: key } })).status, 400, "the private key never becomes the public one")
    assert.equal((await (await send("settings", staff, undefined, "192.168.1.20")).json()).local, false)
    assert.equal((await settingValues()).GOOGLE_MAPS_API_KEY, key)

    // The WhatsApp trial exists only on demo databases. The check stops before any request without credentials.
    assert.equal((await send("settings/whatsapp/check", staff, {})).status, 400)
    const imported = create(false)
    assert.equal((await (await send("settings", staff, undefined, "127.0.0.1", imported)).json()).fields.ACTION_PROFILE, undefined)
    assert.equal((await send("settings", staff, { values: { ACTION_PROFILE: "demo" } }, "127.0.0.1", imported)).status, 400)

    // Other roles have no access.
    const account = await (await send("manager", staff, { action: "add", login: "caixa", roleId: await roleByName("Caixa") })).json()
    const cashier = await login("caixa", account.secret)
    assert.equal((await send("settings", cashier)).status, 403)
    assert.equal((await send("settings/network", cashier)).status, 403)
    assert.deepEqual(await (await send("settings/network", staff)).json(), { ways: [] })
    assert.equal((await send("settings", cashier, { values: { GOOGLE_MAPS_API_KEY: null } })).status, 403)

    for (const path of ["settings/ai/usage", "settings/ai/reviews"]) {
      assert.equal((await send(path, staff, undefined, "127.0.0.1", imported)).status, 404)
      assert.equal((await send(path, cashier)).status, 403)
    }
    assert.equal((await send("settings/ai/reviews?before=-1", staff)).status, 400)
    assert.equal((await send("settings/ai/reviews/remove", staff, { id: 1 }, "192.168.1.20")).status, 403)
    assert.equal((await send("manager", staff, { action: "createRole", name: "Integrações",
      permissions: ["settings.manage"] })).status, 200)
    const restricted = await (await send("manager", staff, { action: "add", login: "ajustes",
      roleId: await roleByName("Integrações") })).json()
    const settingsOnly = await login("ajustes", restricted.secret)
    assert.equal((await send("settings/ai/usage", settingsOnly)).status, 200)
    assert.equal((await send("settings/ai/reviews", settingsOnly)).status, 403)

    // A value moved to another setting or sealed elsewhere cannot be read.
    const row = await db.setting.findUniqueOrThrow({ where: { name: "GOOGLE_MAPS_API_KEY" } })
    await db.setting.create({ data: { name: "WA_RELAY_KEY", value: row.value } })
    assert.equal((await (await send("settings", staff)).json()).fields.WA_RELAY_KEY.state, "unreadable")
    assert.equal((await settingValues()).WA_RELAY_KEY, "", "an unreadable value never falls back to a default")

    assert.equal((await send("settings", staff, { values: { GOOGLE_MAPS_API_KEY: null } })).status, 200)
    assert.equal((await settingValues()).GOOGLE_MAPS_API_KEY, undefined)
    const events = await db.managementEvent.findMany({ where: { action: { startsWith: "Configuração" } }, orderBy: { id: "asc" } })
    assert.deepEqual(events.map(e => e.action), ["Configuração salva", "Configuração salva", "Configuração removida"])
    assert.ok(events.every(e => e.actor === manager.login) && !JSON.stringify(events).includes(key))
  } finally {
    await db.$disconnect()
  }
})
