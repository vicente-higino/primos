import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { db } from "../server/db.ts"
import { createApp } from "../server/http/app.ts"
import { answersView, saveAnswer, tryQuestion } from "../server/messaging/live/answers.ts"
import type { AnswerCommand, AnswersView } from "../src/whatsapp/answers.ts"
import { audit, enroll, isolated, manager } from "./operations.ts"
import { codeOf, item, rui, world } from "./whatsapp-live-tools.ts"

test("answers the team wrote for common questions", { skip: !isolated }, async t => {
  t.after(() => db.$disconnect())
  const w = await world({ WA_LIVE_CONSENT: "ask" })
  const parking: AnswerCommand = { id: randomUUID(), title: "Estacionamento", phrases: ["estacionamento", "vaga"], text: "Temos vagas na rua ao lado.", active: true, seen: 0 }
  const booking: AnswerCommand = { id: randomUUID(), title: "Reserva", phrases: ["reserva"], text: "Não fazemos reserva: é por ordem de chegada.", active: true, seen: 0 }
  const seen = async (id: string) => (await answersView(true)).answers.find(a => a.id === id)!.seen
  w.state.script = (_, at) => ({ edits: [item(at("X-tudo"))] })

  await t.test("without an answer, the question goes on as before", async () => {
    assert.match(await w.say("tem estacionamento?", rui), /Posso anotar o seu pedido por aqui\?/)
  })

  await t.test("answered before the question about AI, and without the model", async () => {
    await saveAnswer(parking, audit); await saveAnswer(booking, audit)
    const calls = w.state.calls
    assert.equal(await w.say("Oi! Tem estacionamento?"), "Temos vagas na rua ao lado.")
    assert.equal(await w.say("tem vaga e aceita reserva?"), "Temos vagas na rua ao lado.\n\nNão fazemos reserva: é por ordem de chegada.")
    assert.equal((await w.chat()).consentAt, null); assert.equal(w.state.calls, calls)
  })

  await t.test("in the first message with an order, it is told once and the order goes on", async () => {
    assert.match(await w.say("Quero um x-tudo. Tem estacionamento?"), /Posso anotar o seu pedido por aqui\?/)
    const next = await w.say("sim")
    assert.match(next, /^Temos vagas na rua ao lado\.\n\n/); assert.match(next, /entrega ou retirada\?/)
    assert.equal(next.match(/vagas/g)!.length, 1)
    assert.ok(!JSON.parse(JSON.parse(w.state.bodies.at(-1)!).input[2].content).text.includes("estacionamento"), "the model does not read what was answered")
  })

  await t.test("in the middle of an order, its question comes again", async () => {
    const told = await w.say("vocês fazem reserva?")
    assert.match(told, /^Não fazemos reserva: é por ordem de chegada\.\n\n/); assert.match(told, /entrega ou retirada\?/)
    const { cart } = await w.chat()
    assert.equal((cart as { lines: unknown[] }).lines.length, 1)
  })

  await t.test("with the summary open, it is still there to confirm, and an order made is not handed over", async () => {
    w.state.script = () => ({ type: "Pickup", payment: 2 })
    const summary = await w.say("retirada, no pix")
    assert.match(summary, /Confira o seu pedido/)
    assert.equal(await w.say("tem vaga?"), "Temos vagas na rua ao lado.")
    assert.match(await w.say(codeOf(summary)), /Pedido confirmado/)
    assert.equal(await w.say("tem estacionamento?"), "Temos vagas na rua ao lado.")
    assert.equal((await w.chat()).state, "agent")
  })

  await t.test("allergies and complaints still go to the team", async () => {
    await assert.rejects(saveAnswer({ ...booking, id: randomUUID(), title: "Alergia", phrases: ["alergia"] }, audit), /sempre passa à equipe/)
    assert.deepEqual(await tryQuestion("tenho alergia, tem estacionamento?"), { by: "team", titles: [] })
  })

  await t.test("closed, it is told with when it opens", async () => {
    const shift = await db.cashShift.findFirstOrThrow({ where: { closedAt: null } })
    await db.cashShift.update({ where: { id: shift.id }, data: { closedAt: new Date(), closedBy: manager.login, expected: 100, counted: 100 } })
    assert.match(await w.say("tem estacionamento?", rui), /^Temos vagas na rua ao lado\.\n\nEstamos fechados agora\./)
    await db.cashShift.update({ where: { id: shift.id }, data: { closedAt: null, closedBy: null, expected: null, counted: null } })
  })

  await t.test("what the agent already answers, the menu and repeated words are refused", async () => {
    const other = (phrase: string): AnswerCommand => ({ ...booking, id: randomUUID(), title: "Outra", phrases: [phrase] })
    for (const phrase of ["pix", "entrega", "endereço", "cardápio"]) await assert.rejects(saveAnswer(other(phrase), audit), /já responde sozinho|serve para qualquer/, phrase)
    await assert.rejects(saveAnswer(other("bacon"), audit), /está no cardápio/)
    await assert.rejects(saveAnswer(other("vagas"), audit), /já está em “Estacionamento”/)
    assert.equal(await db.waAnswer.count(), 2)
  })

  await t.test("turned off it stops, is kept, and two people do not overwrite each other", async () => {
    const at = await seen(booking.id)
    const tries = await Promise.allSettled([saveAnswer({ ...booking, active: false, seen: at }, audit), saveAnswer({ ...booking, text: "Outra.", seen: at }, audit)])
    assert.deepEqual(tries.map(r => r.status).sort(), ["fulfilled", "rejected"])
    await saveAnswer({ ...booking, active: false, seen: await seen(booking.id) }, audit)
    assert.deepEqual(await tryQuestion("fazem reserva?"), { by: "none", titles: [] })
    assert.equal((await answersView(true)).answers.length, 2)
    await saveAnswer({ ...booking, seen: await seen(booking.id) }, audit)
    assert.deepEqual(await tryQuestion("fazem reserva?"), { by: "answer", titles: ["Reserva"] })
    assert.deepEqual(await tryQuestion("aceita pix?"), { by: "agent", titles: [] })
  })

  await t.test("only whoever controls the agent, and a demonstration keeps nothing", async () => {
    const app = createApp({ demo: false, tls: true, checkDatabase: async () => {} }), demo = createApp({ demo: true, tls: true, checkDatabase: async () => {} }), device = await enroll()
    const signed = async (login: string, secret: string, headers: Record<string, string>) => ({ ...headers, "x-staff-session": (await (await app.request("/api/session", { method: "POST", headers, body: JSON.stringify({ login, secret }) })).json()).token as string })
    const boss = await signed(manager.login, w.secret, device), post = (to: typeof app, headers: Record<string, string>, body: object, path = "answers") => to.request("/api/whatsapp/" + path, { method: "POST", headers, body: JSON.stringify(body) })
    const role = await db.role.create({ data: { name: "Só responde", nameKey: "so responde", permissions: ["orders.view", "messaging.view", "messaging.reply"] } })
    const { secret } = await (await app.request("/api/manager", { method: "POST", headers: boss, body: JSON.stringify({ action: "add", login: "responde", roleId: role.id }) }, { incoming: { socket: { remoteAddress: "127.0.0.1" } } })).json()
    const other = await signed("responde", secret, await enroll()), wifi = { id: randomUUID(), title: "Wi-Fi", phrases: ["wifi", "wi-fi"], text: "Temos Wi-Fi. A senha está no balcão.", active: true, seen: 0 }
    assert.equal((await app.request("/api/whatsapp/answers", { headers: other })).status, 403)
    // Whoever only answers reads those turned on, without who wrote them.
    const ready = async (headers: Record<string, string>) => { const got = await app.request("/api/whatsapp/ready", { headers }); return got.status === 200 ? await got.json() as object[] : got.status }
    const on = (await answersView(true)).answers.filter(a => a.active); assert.ok(on.length)
    assert.deepEqual(await ready(other), on.map(({ id, title, phrases, text }) => ({ id, title, phrases, text })))
    await saveAnswer({ ...booking, active: false, seen: await seen(booking.id) }, audit); assert.equal((await ready(other) as object[]).length, on.length - 1); await saveAnswer({ ...booking, seen: await seen(booking.id) }, audit)
    await db.role.update({ where: { id: role.id }, data: { permissions: ["orders.view", "messaging.view"] } }); assert.equal(await ready(other), 403)
    await db.role.update({ where: { id: role.id }, data: { permissions: ["orders.view", "messaging.view", "messaging.reply"] } })
    assert.equal((await post(app, other, wifi)).status, 403); assert.equal((await post(app, other, { text: "tem wifi?" }, "answers/try")).status, 403)
    assert.equal((await post(demo, boss, wifi)).status, 403)
    const saved = await post(app, boss, wifi)
    assert.equal(saved.status, 200); assert.equal((await saved.json() as AnswersView).answers.find(a => a.title === "Wi-Fi")!.actor, manager.login)
    const again = await post(app, boss, wifi)
    assert.equal(again.status, 409, "the same tap sent twice makes one")
    assert.deepEqual(await (await post(app, boss, { text: "tem wi-fi?" }, "answers/try")).json(), { by: "answer", titles: ["Wi-Fi"] })
    for (const wrong of [{ ...wifi, id: "1" }, { ...wifi, id: randomUUID(), text: "Custa R$ 5" }, { ...wifi, more: 1 }]) assert.equal((await post(app, boss, wrong)).status, 400)
    assert.equal(await db.managementEvent.count({ where: { action: "Resposta do WhatsApp criada", target: "Wi-Fi" } }), 1)
  })
})
