import assert from "node:assert/strict"
import test from "node:test"
import { db } from "../server/db.ts"
import { createApp } from "../server/http/app.ts"
import { textsView } from "../server/messaging/live/catalog.ts"
import { loadTexts, saveText } from "../server/messaging/live/texts.ts"
import { words } from "../server/messaging/live/words.ts"
import { editable, editableKeys, type TextKey, type TextsView } from "../src/whatsapp/messages.ts"
import { audit, enroll, isolated, manager } from "./operations.ts"
import { codeOf, item, rui, world } from "./whatsapp-live-tools.ts"

test("what the team changes in the agent's messages", { skip: !isolated }, async t => {
  t.after(() => db.$disconnect())
  const w = await world({ WA_LIVE_CONSENT: "ask" })
  const last = async (key: string) => (await db.waText.findFirst({ where: { key }, orderBy: { id: "desc" } }))?.id ?? 0
  const write = async (key: TextKey, text: string) => saveText({ key, text, seen: await last(key) }, audit)
  w.state.script = (_, at) => ({ edits: [item(at("X-tudo"))], type: "Pickup", payment: 2 })

  await t.test("every message is listed, with nothing left to fill in", async () => {
    const { rows, changes } = await textsView(true)
    assert.deepEqual(rows.filter(r => r.edit).map(r => r.edit).sort(), [...editableKeys].sort())
    assert.equal(new Set(rows.map(r => r.key)).size, rows.length)
    for (const { key, sample, when } of rows) { assert.ok(sample.trim() && when, key); assert.doesNotMatch(sample, /undefined|NaN|\[object|[{}]/, key) }
    assert.deepEqual(changes, {})
  })

  await t.test("the question about AI is still recognised after the names change", async () => {
    assert.match(await w.say("oi"), /^Oi! Aqui é o atendente virtual do restaurante\. Posso anotar o seu pedido por aqui\?/)
    await write("agentName", "Nina"); await write("restaurantName", "Primos Teste")
    // A plain yes answers the question they were shown, with the words of before.
    assert.match(await w.say("sim"), /^Obrigado! O que vai ser hoje\?/)
    assert.ok((await w.chat()).consentAt)
    assert.match(await w.say("boa noite", rui), /^Oi! Aqui é Nina, atendente virtual do restaurante Primos Teste\. Posso anotar o seu pedido por aqui\?/)
  })

  await t.test("a question sent by the version before, without the key, is found by its text", async () => {
    const { id } = await w.chat(rui), asked = await db.waOutbound.findFirstOrThrow({ where: { chatId: id }, orderBy: { id: "desc" } })
    assert.match(asked.key, /^primos:consent:/)
    await db.waOutbound.update({ where: { id: asked.id }, data: { key: "primos:older" } })
    assert.match(await w.say("sim", rui), /^Obrigado!/)
  })

  await t.test("a second greeting is not greeted again, even if the text changed in between", async () => {
    await write("greeting", "Olá! Já sabe o que vai pedir?")
    assert.match(await w.say("oi"), /^Olá! Já sabe o que vai pedir\?/)
    await write("greeting", "E aí, qual vai ser?")
    assert.match(await w.say("oi"), /^Pode mandar o seu pedido quando quiser\./)
  })

  await t.test("an order carries the new end, and its notice the new words", async () => {
    await write("orderedEnd", "Qualquer coisa, é só chamar!")
    const done = await w.say(codeOf(await w.say("um x-tudo pra retirar no pix")))
    assert.match(done, /Pedido confirmado!.*#\d+/s); assert.match(done, /Qualquer coisa, é só chamar!/); assert.doesNotMatch(done, /Para mudar ou cancelar/)
    await write("ready", "Oba! O #{numero} já pode ser retirado.")
    assert.equal(words.ready("77"), "Oba! O #77 já pode ser retirado.")
    assert.equal(words.closed("às 18h"), "Estamos fechados agora. Abrimos às 18h.")
  })

  await t.test("the handover says the new text, and goes back to the original", async () => {
    await write("handoff", "Já chamei a equipe!")
    assert.match(await w.say("quero falar com um atendente", rui), /^Já chamei a equipe!/)
    await write("handoff", "")
    assert.equal(words.handoff, editable.handoff.text)
    // Writing the original by hand is the same as going back.
    const before = await db.waText.count({ where: { key: "handoff" } })
    await write("handoff", editable.handoff.text)
    assert.equal(await db.waText.count({ where: { key: "handoff" } }), before)
    assert.deepEqual((await textsView(true)).changes.handoff!.map(c => c.text), ["", "Já chamei a equipe!"])
  })

  await t.test("nobody replaces a change they have not seen", async () => {
    const seen = await last("lost"), tries = await Promise.allSettled(["Vou chamar a equipe.", "Já chamo alguém."].map(text => saveText({ key: "lost", text, seen }, audit)))
    assert.deepEqual(tries.map(r => r.status).sort(), ["fulfilled", "rejected"])
    assert.equal(await db.waText.count({ where: { key: "lost" } }), 1)
  })

  await t.test("a stored text this version refuses leaves the original", async () => {
    await db.waText.createMany({ data: [{ key: "departed", text: "Saiu!", actor: "antes" }, { key: "gone", text: "de outra versão", actor: "antes" }] })
    await loadTexts()
    assert.equal(words.departed("9"), "Seu pedido #9 saiu para entrega!")
    assert.ok(!("gone" in (await textsView(true)).changes))
  })

  await t.test("only whoever controls the agent reads and changes them, and never on a demonstration", async () => {
    const app = createApp({ demo: false, tls: true, checkDatabase: async () => {} }), demo = createApp({ demo: true, tls: true, checkDatabase: async () => {} }), device = await enroll()
    const signed = async (login: string, secret: string, headers: Record<string, string>) => ({ ...headers, "x-staff-session": (await (await app.request("/api/session", { method: "POST", headers, body: JSON.stringify({ login, secret }) })).json()).token as string })
    const boss = await signed(manager.login, w.secret, device), post = (to: typeof app, headers: Record<string, string>, body: object) => to.request("/api/whatsapp/texts", { method: "POST", headers, body: JSON.stringify(body) })
    const role = await db.role.create({ data: { name: "Só responde", nameKey: "so responde", permissions: ["orders.view", "messaging.view", "messaging.reply"] } })
    const { secret } = await (await app.request("/api/manager", { method: "POST", headers: boss, body: JSON.stringify({ action: "add", login: "responde", roleId: role.id }) }, { incoming: { socket: { remoteAddress: "127.0.0.1" } } })).json()
    const other = await signed("responde", secret, await enroll())
    const change = { key: "file", text: "Não consigo abrir arquivos. Já chamo a equipe.", seen: 0 }
    assert.equal((await app.request("/api/whatsapp/texts", { headers: other })).status, 403)
    assert.equal((await post(app, other, change)).status, 403)
    assert.equal((await post(demo, boss, change)).status, 403)
    assert.equal((await (await demo.request("/api/whatsapp/texts", { headers: boss })).json() as TextsView).canEdit, false)
    const answer = await post(app, boss, change)
    assert.equal(answer.status, 200)
    assert.equal((await answer.json() as TextsView).changes.file![0].actor, manager.login)
    for (const wrong of [{ ...change, key: "allergy" }, { ...change, key: "payPix" }, { ...change, text: "Hoje sai por R$ 5" }, { ...change, more: 1 }]) assert.equal((await post(app, boss, wrong)).status, 400)
    const stale = await post(app, boss, { ...change, text: "Outro texto." })
    assert.equal(stale.status, 409); assert.match((await stale.json()).error, /Outra pessoa/)
    const events = await db.managementEvent.findMany({ where: { action: "Texto do WhatsApp mudado", target: editable.file.when } })
    assert.equal(events.length, 1); assert.equal(events[0].detail, "")
  })
})
