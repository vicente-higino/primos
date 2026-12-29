import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { conversation } from "../server/messaging/live/view.ts"
import type { ChatView, WhatsappView } from "../src/whatsapp/model.ts"

// Run against a fresh, migrated verify_ database with PRIMOS_TEST=1 and the PostgreSQL tools on PATH.
const home = process.env.PRIMOS_HOME = mkdtempSync(join(tmpdir(), "primos-whatsapp-"))
mkdirSync(join(home, "data"), { recursive: true })
const { db } = await import("../server/db.ts")
const { createApp } = await import("../server/http/app.ts")
const { createBackup } = await import("../server/backups.ts")
const { restoreBackup } = await import("../server/restore.ts")
const { settingValues } = await import("../server/settings.ts")
const { anonymize, customerCopy } = await import("../server/crm/privacy.ts")
const { audit, enroll, isolated, manager } = await import("./operations.ts")
const { ana, codeOf, item, rui, world } = await import("./whatsapp-live-tools.ts")
const { permissionList } = await import("../src/permissions.ts")

type Headers = Record<string, string>
test("who may see, answer, stop and set up the WhatsApp agent", { skip: !isolated }, async t => {
  t.after(async () => { await db.$disconnect(); rmSync(home, { recursive: true, force: true }) })
  const w = await world(), app = createApp({ demo: false, tls: true, checkDatabase: async () => {} }), demo = createApp({ demo: true, tls: true, checkDatabase: async () => {} })
  const send = (path: string, headers: Headers, body?: unknown, { address = "127.0.0.1", target = app } = {}) =>
    target.request("/api/" + path, { method: body === undefined ? "GET" : "POST", headers, body: body === undefined ? undefined : JSON.stringify(body) }, { incoming: { socket: { remoteAddress: address } } })
  async function login(name: string, secret: string) {
    const device = await enroll(), response = await send("session", device, { login: name, secret })
    assert.equal(response.status, 200)
    return { ...device, "x-staff-session": (await response.json()).token as string }
  }
  const boss = await login(manager.login, w.secret)
  const role = async (name: string, permissions: string[]) => {
    const made = await db.role.create({ data: { name, nameKey: name, permissions } }), { secret } = await (await send("manager", boss, { action: "add", login: name, roleId: made.id })).json()
    return login(name, secret)
  }
  const looks = await role("olha", ["orders.view", "messaging.view"]), answers = await role("responde", ["orders.view", "messaging.view", "messaging.reply"])
  const blind = await role("cego", ["messaging.view", "messaging.reply"]), other = await role("caixa2", ["orders.view", "orders.create", "cash.operate"])
  w.state.script = (_, at) => ({ edits: [item(at("X-tudo"))], type: "Pickup", payment: 2 })

  await t.test("off by default, and refuses to be turned on incomplete, with shared keys or in a demonstration", async () => {
    assert.deepEqual((await (await send("whatsapp", boss)).json() as WhatsappView).health.mode, "off")
    assert.equal((await (await send("queue", boss)).json()).whatsapp.on, false)
    const save = (values: object, options = {}) => send("settings", boss, { values }, options)
    assert.match((await (await save({ WA_LIVE_MODE: "on" })).json()).error, /Falta preencher/)
    const { WA_LIVE_MODE: _, ...rest } = w.values
    assert.equal((await save(rest)).status, 200)
    assert.equal((await settingValues()).WA_LIVE_MODE, undefined, "complete is not the same as on")
    assert.match((await (await save({ WA_LIVE_MODE: "on", WA_LIVE_WEBHOOK_SECRET: w.values.WA_LIVE_SEND_KEY! })).json()).error, /diferente/)
    assert.match((await (await save({ WA_LIVE_MODE: "on" }, { target: demo })).json()).error, /demonstração/)
    assert.equal((await save({ WA_LIVE_MODE: "review" }, { address: "192.168.1.20" })).status, 403)
    for (const [name, value] of [["WA_LIVE_SEND_KEY", "ak_live_full"], ["WA_LIVE_SEND_KEY", "rk_test_x"], ["WA_LIVE_PHONES", "11999999999"], ["WA_LIVE_DOMAIN", "https://whatsapp"], ["WA_LIVE_MODE", "yes"], ["WA_LIVE_KEEP_DAYS", "0"]]) assert.equal((await save({ [name]: value })).status, 400, name)
    assert.equal((await save({ WA_LIVE_MODE: "review" })).status, 200)
    const text = await (await send("settings", boss)).text()
    for (const secret of ["WA_LIVE_SEND_KEY", "WA_LIVE_OPENAI_KEY", "WA_LIVE_WEBHOOK_SECRET"] as const) assert.ok(!text.includes(w.values[secret]!), secret)
    assert.match((await (await save({ WA_LIVE_PHONES: "todos" })).json()).error, /Desligue/)
    assert.equal((await db.managementEvent.count({ where: { target: { startsWith: "Atendente do WhatsApp" } } })) > 8, true)
    assert.match((await (await save({ STORE_DOMAIN: w.values.WA_LIVE_DOMAIN! })).json()).error, /já é usado por outro endereço/)
    // Taking a key away while it is on stops it.
    assert.equal((await save({ WA_LIVE_SEND_KEY: null })).status, 200)
    assert.match((await (await send("whatsapp", boss)).json() as WhatsappView).health.problem!, /conectar a conta/)
    assert.equal((await save({ WA_LIVE_SEND_KEY: w.values.WA_LIVE_SEND_KEY!, WA_LIVE_MODE: "on" })).status, 200)
  })

  await t.test("each role does only what it may", async () => {
    await w.say("um x-tudo pra retirar no pix")
    const { id: chatId } = await w.chat(), version = async () => (await w.chat()).version
    const status = async (headers: Headers, body: object, options = {}) => (await send("whatsapp", headers, body, options)).status
    assert.equal((await send("whatsapp", {})).status, 401)
    for (const headers of [blind, other]) for (const path of ["whatsapp", "whatsapp/chat?id=" + chatId, "whatsapp/profile?id=" + chatId]) assert.equal((await send(path, headers)).status, 403)
    assert.equal((await send("whatsapp", { ...await enroll({ station: "Grill" }) })).status >= 401, true)
    const view = await (await send("whatsapp/chat?id=" + chatId, looks)).json() as ChatView
    assert.deepEqual(view.entries.map(e => e.from), ["customer", "agent"])
    assert.equal(view.entries[1].from === "agent" && view.entries[1].state, "accepted")
    assert.match(view.quote!.text, /R\$ 21,00/)
    assert.equal(view.cart[0], "1× X-tudo")
    assert.deepEqual(view.entries[1].from === "agent" && view.entries[1].buttons, ["Confirmar pedido", "Mudar pedido", "Falar com atendente"])
    assert.ok(!JSON.stringify(view).includes("ok:"), "the ids stay on the server")
    assert.equal((await (await send("whatsapp", looks)).json() as WhatsappView).agents.length, 0)
    for (const body of [{ action: "take", chatId, version: await version() }, { action: "reply", chatId, id: randomUUID(), body: "oi" }]) assert.equal(await status(looks, body), 403)
    assert.equal((await send("whatsapp/stop", looks, { stopped: true })).status, 403)
    assert.equal(await status(boss, { action: "take", chatId, version: await version() }, { target: demo }), 403)
    for (const bad of [{ action: "take", chatId }, { action: "reply", chatId, id: "x", body: "oi" }, { action: "reply", chatId, id: randomUUID(), body: "" }, { action: "take", chatId, version: 0, extra: 1 }, { action: "sql" }]) assert.equal(await status(boss, bad), 400)
    assert.equal(await status(answers, { action: "take", chatId, version: await version() }), 200)
    assert.equal(await status(answers, { action: "resume", chatId, version: await version() }), 403)
    assert.equal(await status(answers, { action: "assign", chatId, version: await version(), login: "gerente" }), 403)
    assert.equal(await status(answers, { action: "erase", chatId, version: await version() }), 403)
    assert.equal(await status(boss, { action: "assign", chatId, version: await version(), login: "olha" }), 409, "who cannot answer does not get chats")
    assert.equal((await send("whatsapp/stop", answers, { stopped: true })).status, 200)
    assert.equal((await send("whatsapp/stop", answers, { stopped: false })).status, 403)
    assert.match((await (await send("queue", boss)).json()).whatsapp.alert, /parado por responde/)
    assert.equal((await send("whatsapp/stop", boss, { stopped: false })).status, 200)
    assert.equal((await send("whatsapp/stop", boss, { stopped: false })).status, 409)
    assert.equal(await status(boss, { action: "resume", chatId, version: await version() }), 200)
    assert.deepEqual((await db.waAudit.findMany({ where: { chatId, actor: { in: ["responde", "gerente"] } }, orderBy: { id: "asc" } })).map(a => a.actor + ": " + a.action), ["responde: Assumiu o atendimento", "gerente: Devolveu ao atendente virtual"])
    assert.deepEqual(permissionList.filter(p => p.startsWith("messaging.")).length, 5)
    // Correcting an order is making one, and giving it back to the agent is controlling it.
    const { draft } = await (await send("whatsapp/chat?id=" + chatId, boss)).json() as ChatView, correct = async (headers: Headers, change = {}, options = {}) => (await send("whatsapp/order", headers, { ...draft, chatId, version: await version(), send: "kitchen", ...change }, options)).status
    const takes = await role("anota", ["orders.view", "orders.create", "messaging.view", "messaging.reply"]), made = await db.order.count()
    for (const headers of [looks, answers, other, blind]) assert.equal(await correct(headers), 403)
    assert.equal(await correct(takes, { send: "customer" }), 403); assert.equal(await correct(boss, {}, { target: demo }), 403)
    for (const bad of [{ lines: [] }, { lines: [{ ...draft.lines[0], quantity: 0 }] }, { lines: [{ ...draft.lines[0], price: 0 }] }, { total: 1 }, { send: "both" }, { tender: "-5" }]) assert.equal(await correct(boss, bad), 400, JSON.stringify(bad))
    assert.equal(await db.order.count(), made)
    assert.equal(await correct(takes), 200); assert.equal(await db.order.count(), made + 1); await db.order.updateMany({ data: { status: "completed" } })
    const history = async (headers: Headers) => (await send("whatsapp/profile?id=" + chatId, headers)).json()
    const profile = await history(boss)
    assert.equal(profile.completed, 1); assert.equal(profile.total, 21); assert.equal(profile.orders[0].lines[0].name, "X-tudo")
    assert.equal((await history(looks)).total, null)
    assert.equal((await send("whatsapp/profile?id=" + chatId + "&offset=-1", boss)).status, 400)
    const sent = await db.waOutbound.count(), messages = await db.waMessage.count()
    assert.equal(await correct(takes, { send: "draft" }), 200)
    const discard = { chatId, version: await version(), action: "discardDraft" }
    assert.equal(await status(answers, discard), 403)
    assert.equal(await status(boss, discard), 409, "only the operator handling it")
    assert.equal(await status(takes, discard, { target: demo }), 403)
    assert.equal(await status(takes, { ...discard, version: discard.version - 1 }), 409)
    const expiring = await db.waQuote.create({ data: { id: randomUUID(), chatId, cart: {}, state: "ending", summary: "Teste", totalCents: 2100, expiresAt: new Date() } })
    assert.equal(await status(takes, discard), 409)
    assert.equal(await correct(takes, { send: "draft" }), 409)
    await db.waQuote.update({ where: { id: expiring.id }, data: { state: "open" } })
    assert.equal(await status(takes, discard), 200)
    assert.equal((await db.waQuote.findUniqueOrThrow({ where: { id: expiring.id } })).state, "void")
    assert.equal((await w.chat()).cart, null)
    assert.equal(await status(takes, discard), 409)
    assert.equal(await correct(takes, { send: "draft", version: discard.version + 1 }), 200)
    assert.equal(await status(takes, { ...discard, version: await version() }), 200)
    assert.equal(await db.waOutbound.count(), sent); assert.equal(await db.waMessage.count(), messages)
    assert.deepEqual(await history(boss), profile)
    assert.equal(await status(boss, { action: "resume", chatId, version: await version() }), 200)
  })

  await t.test("a copy never answers, repeats or resurrects a permission", async () => {
    const code = codeOf(await w.say("um x-tudo pra retirar no pix"))
    w.state.provider = "limited"
    await w.webhook(w.message("oi", rui)); await w.step()
    assert.equal(await db.waOutbound.count({ where: { state: "queued" } }), 1)
    const copy = await createBackup("whatsapp"), orders = await db.order.count()
    w.state.provider = "ok"
    await w.say("PARAR", rui)
    // Changed since the copy was made: it is this computer's, and stays.
    assert.equal((await send("settings", boss, { values: { WA_LIVE_MODE: "off" } })).status, 200)
    const sent = w.state.phone.length
    await restoreBackup(copy.name, audit, false, { start() {}, stop() {} })
    assert.equal((await settingValues()).WA_LIVE_MODE, "off")
    const state = await db.waState.findUniqueOrThrow({ where: { id: 1 } })
    assert.equal(state.stopped, true)
    w.state.clock += 2 * 60_000
    await w.webhook(w.wrapped(code)); await w.step()
    assert.equal(w.state.phone.length, sent)
    assert.equal(await db.order.count(), orders)
    assert.equal(await db.waOutbound.count({ where: { due: { not: null } } }), 0)
    assert.equal(await db.waQuote.count({ where: { state: "open" } }), 0)
    assert.ok((await w.chat(rui)).withdrawnAt, "PARAR came after the copy")
    await db.waState.update({ where: { id: 1 }, data: { stopped: false } })
    w.state.clock = 0
    assert.equal(await w.say("oi"), "", "every chat waits for the team")
  })

  await t.test("a customer can take their conversation, and have it erased", async () => {
    const chat = await w.chat()
    const customer = await db.customer.create({ data: { name: "Ana Fictícia", searchName: "ana ficticia", phone: ana.slice(3), addresses: [], actor: "gerente" } })
    // Restore revoked the earlier sessions.
    const signedIn = await login(manager.login, w.secret)
    const profile = async () => (await send("whatsapp/profile?id=" + chat.id, signedIn)).json()
    assert.equal((await profile()).name, customer.name)
    const shown = async () => (await (await send("whatsapp/chat?id=" + chat.id, signedIn)).json() as ChatView).customer
    assert.equal(await shown(), customer.name)
    assert.equal((await conversation(chat.id, false))!.customer, "", "only whoever may see Clientes")
    // The team chooses among the saved addresses and those of earlier deliveries, each once.
    await db.customer.update({ where: { id: customer.id }, data: { addresses: [{ label: "Casa", address: "Rua Fictícia, 10, Centro · Nova Iguaçu", reference: "Portão" }, { label: "Antigo", address: "Rua Velha, 1", reference: "", archived: true }] } })
    assert.deepEqual((await profile()).places.filter((p: { label: string }) => !p.label.startsWith("Entrega")).map((p: { label: string; place: object }) => [p.label, p.place]), [["Casa", { street: "Rua Fictícia", number: "10", complement: "", district: "Centro", city: "Nova Iguaçu", reference: "Portão" }]])
    await db.customer.create({ data: { name: "Outra pessoa", searchName: "outra", shared: true, phone: customer.phone, addresses: [], actor: "gerente" } })
    assert.equal((await profile()).shared, true); assert.equal(await shown(), "")
    assert.equal((await profile()).since, null)
    assert.ok(!JSON.stringify((await profile()).places).includes("Casa"), "a shared number never shows somebody else's address")
    const copy = await db.$transaction(tx => customerCopy(tx, { ...audit } as never, customer.id))
    assert.ok(copy.whatsapp[0].mensagens.some(m => m.de === "cliente") && copy.whatsapp[0].mensagens.some(m => m.de === "restaurante"))
    await db.$transaction(tx => anonymize(tx, { ...audit } as never, { customerId: customer.id, version: customer.version, reason: "Pedido do titular" }))
    assert.equal(await db.waChat.count({ where: { id: chat.id } }), 0)
    assert.equal(await db.waMessage.count({ where: { chatId: chat.id } }), 0)
  })
})
