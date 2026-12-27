// Setting Action Connect up from one key, against a stand-in for its API. Nothing leaves this process.
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import type { SettingsView } from "../src/settings.ts"

// Run against a fresh, migrated verify_ database with PRIMOS_TEST=1.
const home = process.env.PRIMOS_HOME = mkdtempSync(join(tmpdir(), "primos-connect-"))
mkdirSync(join(home, "data"), { recursive: true })
const { db } = await import("../server/db.ts")
const { createApp } = await import("../server/http/app.ts")
const { saveSettings, settingValues } = await import("../server/settings.ts")
const { liveConfig, liveProblem } = await import("../server/messaging/live/config.ts")
const { keepWebhook } = await import("../server/messaging/live/connect.ts")
const { enroll, isolated, manager, setup } = await import("./operations.ts")

const full = "ak_live_ficticia_da_conta", origin = "https://whatsapp.exemplo-primos.com.br", other = "https://outro-sistema.com.br/avisos"
type Key = { id: string; key: string; mode: string; permission: string; scope: string; profile_ids: string[] }
type Hook = { id: string; url: string; secret: string; events: string[]; profile_ids: string[]; account_ids: string[]; active: boolean; disabled_reason: string | null }
const number = (id: string, profile_id: string, phone: string) => ({ id, profile_id, phone, display_name: "Loja " + id, status: "active", webhook_routed_here: true })

test("one key sets the WhatsApp agent up", { skip: !isolated }, async t => {
  const real = globalThis.fetch
  t.after(async () => { globalThis.fetch = real; await db.$disconnect(); rmSync(home, { recursive: true, force: true }) })
  const secret = await setup(), app = createApp({ demo: false, tls: true, checkDatabase: async () => {} }), demo = createApp({ demo: true, tls: true, checkDatabase: async () => {} })
  const api = { numbers: [number("n1", "p1", "+5511900000100")], hooks: [{ id: "alheio", url: other, secret: "x", events: [], profile_ids: [], account_ids: [], active: true, disabled_reason: null }] as Hook[],
    keys: [{ id: "k0", key: full, mode: "live", permission: "write", scope: "all", profile_ids: [] }] as Key[], calls: [] as string[], tests: 0, scoped: true, breakKeys: false, zones: [] as string[] }
  const fake: typeof fetch = async (url, init) => {
    const target = new URL(String(url)), method = init?.method ?? "GET", path = target.pathname.replace("/v1/", ""), body = init?.body ? JSON.parse(String(init.body)) : undefined
    if (target.hostname === "api.cloudflare.com") { assert.equal(target.pathname, "/client/v4/zones"); return Response.json({ result: api.zones.map(name => ({ name })) }) }
    assert.equal(target.origin, "https://actionconnect.com.br"); assert.equal(init?.redirect, "error"); assert.ok(!target.search.includes("live"), "a key in the address")
    const json = (value: unknown, status = 200) => Response.json(value, { status }), refuse = (status: number, code: string) => json({ error: { code, message: "" } }, status)
    const mine = api.keys.find(k => "Bearer " + k.key === new Headers(init?.headers).get("authorization"))
    if (!mine) return refuse(401, "unauthorized")
    api.calls.push(method + " " + path)
    if (path === "me") return json({ api_key: { ...mine, key: undefined } })
    if (path === "accounts") return json({ data: api.numbers })
    if (path === "api-keys" && method === "POST") {
      if (mine.scope !== "all") return refuse(403, "insufficient_scope")
      if (api.breakKeys) return refuse(500, "internal")
      assert.ok(new Headers(init?.headers).get("Idempotency-Key")!.length >= 8)
      assert.ok(body.blocked_groups.includes("api_keys") && !body.blocked_groups.includes("messages"))
      const made = { ...body, id: "k" + api.keys.length, key: "rk_live_" + randomUUID() }
      api.keys.push(made); return json(made, 201)
    }
    if (path.startsWith("webhooks") && mine.scope !== "all" && !api.scoped) return refuse(403, "insufficient_scope")
    if (path === "webhooks" && method === "GET") return json({ data: api.hooks.map(({ secret: _, ...hook }) => hook) })
    if (path === "webhooks") { const made = { ...body, id: "h" + api.hooks.length, active: true, disabled_reason: null }; api.hooks.push(made); return json(made, 201) }
    if (path === "webhooks/test") { assert.ok(api.hooks.some(h => h.id === body.webhook_id)); api.tests++; return json({ queued: true }, 202) }
    const hook = api.hooks.find(h => "webhooks/" + h.id === path)
    assert.ok(hook && method === "PATCH", method + " " + path); assert.notEqual(hook.id, "alheio", "someone else's webhook")
    Object.assign(hook, body, body.active ? { disabled_reason: null } : {}); return json({ ...hook, secret: undefined })
  }
  globalThis.fetch = fake
  const send = (path: string, headers: Record<string, string>, body?: unknown, { address = "127.0.0.1", target = app } = {}) =>
    target.request("/api/" + path, { method: body === undefined ? "GET" : "POST", headers, body: body === undefined ? undefined : JSON.stringify(body) }, { incoming: { socket: { remoteAddress: address } } })
  const device = await enroll(), boss = { ...device, "x-staff-session": (await (await send("session", device, { login: manager.login, secret })).json()).token as string }
  const connect = async (body: object, options = {}) => { const response = await send("settings/whatsapp-live/connect", boss, body, options), text = await response.text(); return { status: response.status, text, answer: JSON.parse(text) } }
  const save = (values: object) => saveSettings(values, { actor: "teste" })
  const hook = () => api.hooks.find(h => h.id === "h1")!

  await t.test("refused before anything changes", async () => {
    for (const body of [{}, { key: "errada" }, { key: "ak_test_x" }, { key: full, domain: "https://x" }, { key: full, extra: 1 }]) assert.equal((await connect(body)).status, 400)
    assert.equal((await connect({ key: full }, { target: demo })).status, 409)
    assert.equal((await connect({ key: full }, { address: "192.168.1.20" })).status, 403)
    assert.equal((await send("settings/whatsapp-live/connect", device, { key: full })).status >= 401, true)
    assert.equal(api.calls.length, 0)
    assert.match((await connect({ key: "ak_live_desconhecida" })).answer.error, /recusou a chave/)
    const [found] = api.numbers; api.numbers = []
    assert.match((await connect({ key: full })).answer.error, /Nenhum número conectado/)
    api.numbers = [{ ...found, webhook_routed_here: false }]
    assert.match((await connect({ key: full })).answer.error, /não está entregando/)
    api.numbers = [found]
    assert.deepEqual((await connect({ key: full })).answer, { ask: "domain", hosts: [] }, "no domain is known yet")
    assert.equal(api.keys.length, 1); assert.equal(api.hooks.length, 1); assert.deepEqual(await settingValues(), {})
  })

  await t.test("the key alone is enough, and only looks after the webhook", async () => {
    await save({ COURIER_DOMAIN: "entregas.exemplo-primos.com.br" })
    api.breakKeys = true
    assert.equal((await connect({ key: full })).status, 409); assert.equal((await settingValues()).WA_LIVE_ACCOUNT, undefined)
    api.breakKeys = false
    const { status, text, answer } = await connect({ key: full }), values = await settingValues(), view = answer.view as SettingsView
    assert.equal(status, 200); assert.equal(answer.ask, null)
    assert.equal(api.hooks.length, 2, "the second try used the webhook of the first")
    assert.deepEqual([hook().url, hook().secret, hook().profile_ids, hook().account_ids], [origin + "/action-connect", values.WA_LIVE_WEBHOOK_SECRET, ["p1"], ["n1"]])
    assert.ok(hook().events.includes("message.received") && hook().events.includes("message.echo"))
    assert.deepEqual([values.WA_LIVE_PROFILE, values.WA_LIVE_ACCOUNT, values.WA_LIVE_DOMAIN, values.WA_LIVE_NUMBER], ["p1", "n1", "whatsapp.exemplo-primos.com.br", "+5511900000100 · Loja n1"])
    assert.deepEqual([api.keys[1].key, api.keys[1].scope, api.keys[1].profile_ids, api.keys[1].permission], [values.WA_LIVE_SEND_KEY, "profiles", ["p1"], "write"])
    assert.equal(values.WA_LIVE_ACCOUNT_KEY, full); assert.notEqual(values.WA_LIVE_SEND_KEY, full, "messages go with the limited key")
    assert.ok(!JSON.stringify(await db.setting.findMany()).includes(full), "saved in the clear")
    for (const hidden of [full, values.WA_LIVE_SEND_KEY!, values.WA_LIVE_WEBHOOK_SECRET!]) assert.ok(!text.includes(hidden))
    assert.ok(!JSON.stringify(await db.managementEvent.findMany()).includes("_live_"))
    assert.equal(view.fields.WA_LIVE_NUMBER?.value, "+5511900000100 · Loja n1"); assert.equal(values.WA_LIVE_MODE, undefined, "connecting turns nothing on")
    assert.match(liveProblem(values)!, /Quem é atendido/)
    await save({ WA_LIVE_PHONES: "+5511900000201", WA_LIVE_OPENAI_KEY: "sk-" + "a".repeat(40) }); assert.equal(liveProblem(await settingValues()), null)
  })

  await t.test("connecting again repeats nothing", async () => {
    const before = await settingValues()
    assert.equal((await connect({ key: full })).status, 200)
    assert.equal(api.keys.length, 2); assert.equal(api.hooks.length, 2); assert.deepEqual(await settingValues(), before)
    // A key already limited to the profile is used as it is.
    assert.equal((await connect({ key: before.WA_LIVE_SEND_KEY })).status, 200); assert.equal(api.keys.length, 2)
    // Revoked there: another is made.
    api.keys.splice(1, 1); assert.equal((await connect({ key: full })).status, 200)
    assert.notEqual((await settingValues()).WA_LIVE_SEND_KEY, before.WA_LIVE_SEND_KEY)
  })

  await t.test("with several numbers the owner chooses, and never while it is on", async () => {
    api.numbers.push(number("n2", "p2", "+5511900000101"))
    const { answer } = await connect({ key: full })
    assert.deepEqual([answer.ask, answer.numbers.map((n: { id: string }) => n.id)], ["number", ["n1", "n2"]])
    assert.equal((await connect({ key: full, account: "n9" })).answer.ask, "number")
    await save({ WA_LIVE_MODE: "review" })
    assert.match((await connect({ key: full, account: "n2" })).answer.error, /Desligue/); assert.deepEqual(hook().account_ids, ["n1"])
    await save({ WA_LIVE_MODE: "off" })
    assert.equal((await connect({ key: full, account: "n2" })).status, 200)
    assert.deepEqual([hook().account_ids, (await settingValues()).WA_LIVE_PROFILE, api.hooks.length], [["n2"], "p2", 2])
    assert.match((await connect({ key: full, account: "n2", domain: "entregas.exemplo-primos.com.br" })).answer.error, /já é usado/)
  })

  await t.test("the address is always in a domain of the owner's Cloudflare", async () => {
    const host = async () => { const { answer } = await connect({ key: full, account: "n2" }); return answer.ask ? answer : (await settingValues()).WA_LIVE_DOMAIN }
    // As 0.9.23 left it, from the bare domain of the screens.
    await save({ CLOUDFLARE_TOKEN: "t".repeat(40), COURIER_DOMAIN: null, NETWORK_DOMAIN: "exemplo-primos.com.br", WA_LIVE_DOMAIN: "whatsapp.com.br" })
    api.zones = ["exemplo-primos.com.br", "outro-exemplo.com"]
    assert.equal(await host(), "whatsapp.exemplo-primos.com.br"); assert.equal(hook().url, origin + "/action-connect")
    await save({ WA_LIVE_DOMAIN: "zap.outro-exemplo.com" }); assert.equal(await host(), "zap.outro-exemplo.com", "one the owner chose stays")
    await save({ WA_LIVE_DOMAIN: null, NETWORK_DOMAIN: null }); assert.deepEqual(await host(), { ask: "domain", hosts: ["whatsapp.exemplo-primos.com.br", "whatsapp.outro-exemplo.com"] })
    assert.match((await connect({ key: full, account: "n2", domain: "whatsapp.outro-exemplo.com.br" })).answer.error, /whatsapp\.exemplo-primos\.com\.br/)
    api.zones = []; await save({ NETWORK_DOMAIN: "exemplo-primos.com.br" }); assert.deepEqual(await host(), { ask: "domain", hosts: [] }, "never guessed from the screens' address")
    api.zones = ["exemplo-primos.com.br"]; assert.equal(await host(), "whatsapp.exemplo-primos.com.br")
  })

  await t.test("while on, the webhook follows the address and respects who paused it", async () => {
    await save({ WA_LIVE_MODE: "review" })
    let now = Date.now()
    const signal = new AbortController().signal, keep = async (at = origin) => keepWebhook(liveConfig(await settingValues()), signal, fake, now += 3_600_000, at), problem = async () => { const { webhookStatus } = await import("../server/messaging/live/connect.ts"); return (await webhookStatus(now)).phase }
    await keep(); assert.equal(api.tests, 1, "one test when it comes on"); await keep(); assert.equal(api.tests, 1)
    assert.equal(await problem(), "off", "without a tunnel nothing is claimed")
    Object.assign(hook(), { active: false, disabled_reason: "failing" }); await keep(); assert.equal(hook().active, true)
    Object.assign(hook(), { active: false }); await keep(); assert.equal(hook().active, false, "paused by a person")
    hook().active = true
    const moved = "https://zap.exemplo-primos.com.br"
    await keep(moved); assert.equal(hook().url, moved + "/action-connect"); assert.equal((await settingValues()).WA_LIVE_WEBHOOK, "h1@zap.exemplo-primos.com.br")
    // A provider that hides webhooks from this key: what is registered goes on, and nothing breaks.
    api.scoped = false; await keep(origin); assert.equal(hook().url, origin + "/action-connect", "the account's key moves it"); await keep(moved)
    const [account] = api.keys.splice(0, 1), calls = hook().url
    await keep(moved); await keep(origin); assert.equal(hook().url, calls, "revoked, and the limited key may not")
    api.scoped = true; await keep(origin); assert.equal(hook().url, origin + "/action-connect", "the limited key takes over when it may")
    api.keys.unshift(account); await keep(moved)
    const kept = api.hooks.splice(1, 1); await keep(moved); assert.equal(api.hooks.length, 1, "deleted by a person"); api.hooks.push(...kept)
    const count = api.calls.length; await keepWebhook(null, signal, fake, now, origin); assert.equal(api.calls.length, count, "off asks nothing")
  })
})
