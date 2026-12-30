import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { db } from "../server/db.ts"
import { pauseMs, turn, waitingChats } from "../server/messaging/live/agent.ts"
import { command, forgetConversations, setStopped } from "../server/messaging/live/inbox.ts"
import { keepRefusals, refusals } from "../server/messaging/live/privacy.ts"
import { inbox, whatsappSummary } from "../server/messaging/live/view.ts"
import { askAbout, forgetVerified, sendDue } from "../server/messaging/live/send.ts"
import { answer } from "../server/messaging/live/worker.ts"
import { isolated } from "./operations.ts"
import { ana, button, codeOf, item, rui, stranger, world } from "./whatsapp-live-tools.ts"

test("nothing is lost, repeated or sent without permission", { skip: !isolated }, async t => {
  t.after(() => db.$disconnect())
  const w = await world(), { state, deps } = w, by = { actor: "gerente", deviceId: "test" }, staff = { actor: "gerente", assign: true }
  const simple: typeof state.script = (_, at) => ({ edits: [item(at("X-tudo"))], type: "Pickup", payment: 2 })
  const sends = () => state.phone.length
  /** Starts a chat over, as if nothing had been said. */
  const fresh = async () => {
    // Some tests advance the fake clock and then set it back. Age both sides of the chat together.
    const createdAt = new Date(Date.now() - 7_200_000)
    await db.waOutbound.updateMany({ data: { createdAt, due: null } })
    await db.waUsage.updateMany({ data: { createdAt } })
    await db.waQuote.updateMany({ where: { state: "open" }, data: { state: "void" } })
    await db.waMessage.updateMany({ data: { createdAt, handledAt: new Date() } })
    await db.order.updateMany({ where: { status: { not: "completed" }, waQuote: { isNot: null } }, data: { status: "completed" } })
    await db.waChat.updateMany({ data: { state: "agent", reason: "", assignee: null, withdrawnAt: null, consentAt: null, misses: 0, leaseId: null, leaseUntil: null } })
    await db.$executeRaw`UPDATE "WaChat" SET cart = NULL`
    state.provider = "ok"
    state.script = simple
  }
  const version = async (phone = ana) => { const { id, version } = await w.chat(phone); return { chatId: id, version } }
  /** Holds the model's answer until something else has happened. */
  const during = async (body: string, meanwhile: () => Promise<unknown>) => {
    let go = () => {}
    const started = new Promise<void>(begin => { state.script = async (input, at) => { begin(); await new Promise<void>(done => { go = done }); return await simple(input, at) as object } })
    await w.webhook(w.message(body))

    const { id } = await w.chat(), running = turn(id, deps, 0)
    await started
    await meanwhile()
    go()
    const result = await running
    state.script = simple
    await sendDue(deps)
    return result
  }

  await t.test("the webhook saves only signed, recent messages of the people let in", async () => {
    const good = w.message("oi"), data = good.data as Record<string, unknown>
    assert.equal(await w.webhook(good, " "), 403)
    assert.equal(await w.webhook({ ...good, profiles: [{ id: "other" }] }), 403)
    assert.equal(await w.webhook({ ...good, data: { ...data, account_id: "account-2" } }), 403)
    assert.equal((await w.door.request("/action-connect", { method: "POST", body: JSON.stringify(good) })).status, 403)
    assert.equal(await w.webhook({ ...good, event: "x".repeat(70_000) }), 400)
    // Answering anything but 2xx to these would end the webhook in three days.
    for (const body of [w.message("oi", stranger), w.message("oi", ana, "old", Date.now() - 73 * 3_600_000), w.message("oi", ana, "future", Date.now() + 3_600_000),
      { ...good, data: { ...data, group_id: "g" } }, { ...good, data: { ...data, message: { ...data.message as object, group_id: "g" } } },
      { ...good, data: { ...data, message: { from: stranger.slice(1), type: "text", text: { body: "oi" } } } }, { ...good, data: { ...data, contact: { name: "x", phone: stranger } } },
      { ...good, data: { ...data, message: null } }, { ...good, data: { ...data, type: "text", message: {} } }, w.event("broadcast.started", {}), w.event("something.new", { odd: [1] })]) assert.equal(await w.webhook(body), 204)
    assert.equal(await db.waReceipt.count(), 0)
    assert.equal(await db.waChat.count(), 0)
    for (const [method, path] of [["GET", "/action-connect"], ["GET", "/"], ["POST", "/"], ["GET", "/api/orders"], ["POST", "/api/session"], ["GET", "/api/whatsapp"]]) assert.equal((await w.door.request(path, { method })).status, 404, path)
    // Off, the provider is told to keep it and try again.
    state.on = false
    assert.equal(await w.webhook(good), 503)
    state.on = true
    assert.equal(await db.waMessage.count(), 0)
    assert.equal(await w.webhook({ event: "webhook.test" }), 204)
    await new Promise(done => setTimeout(done, 50))
    assert.ok((await db.waState.findUniqueOrThrow({ where: { id: 1 } })).heardAt)
  })

  await t.test("an answer the provider never got, repeats and a delay of a day change nothing", async () => {
    const said = w.message("um x-tudo pra retirar no pix")
    state.script = simple
    assert.deepEqual(await Promise.all([w.webhook(said), w.webhook(said)]), [204, 204])
    assert.equal(await db.waMessage.count(), 1)
    // Delivered again, with the same id and with another one.
    assert.deepEqual(await Promise.all([w.webhook(said), w.webhook({ ...said, id: randomUUID() })]), [204, 204])
    await w.step()
    assert.equal(await db.waMessage.count(), 1)
    assert.equal(sends(), 1)
    assert.equal(state.calls, 1)
    // The restaurant's computer was off for a day. The provider delivers the message at last, and a person answers it.
    await fresh()
    await w.webhook(w.message("alguém aí?", ana, randomUUID(), Date.now() - 24 * 3_600_000))
    await w.step()
    assert.equal(sends(), 1)
    assert.equal((await w.chat()).reason, "Mensagem recebida com atraso")
    state.clock = 0
    await db.waOutbound.updateMany({ data: { createdAt: new Date(0), firstTryAt: new Date(0) } })
    await fresh()
  })

  await t.test("only the latest bubble sets the wait, including between polling and claiming", async () => {
    const delay = (body: string, choice: string | null = null) => pauseMs({ kind: "text", body, choice })
    assert.equal(delay("Pix", "pay:pix"), 0)
    assert.equal(delay("no pix"), 300)
    assert.equal(delay("pix..."), 3_500)
    assert.equal(delay("Retirada"), 500)
    assert.equal(delay("quanto custa?"), 1_200)
    assert.equal(delay("um x-tudo"), 2_500)
    assert.equal(delay("quero um x-tudo e"), 3_500)
    const reply = (body: string, cart: Parameters<typeof pauseMs>[1]) => pauseMs({ kind: "text", body, choice: null }, cart)
    for (const [body, cart] of [["2", { asked: "check" }], ["duas", { asked: "items", before: "x-tudo" }], ["42", { asked: "number" }], ["100", { asked: "change" }]] as const) assert.equal(reply(body, cart), 1_200, body)
    for (const [body, cart] of [["2", {}], ["2", { asked: "type" }], ["2", { asked: "items" }], ["2 e", { asked: "check" }]] as const) assert.equal(reply(body, cart), 3_500, body)
    const seen: string[] = []
    state.script = (input, at) => { seen.push(input.text); return simple(input, at) }
    await w.webhook(w.message("quero um x-tudo e"))
    const { id } = await w.chat()
    const last = async () => +(await db.waMessage.findFirstOrThrow({ where: { chatId: id }, orderBy: { id: "desc" } })).createdAt
    const first = await last()
    assert.deepEqual(await waitingChats(w.config.account, first + 3_499), [])
    assert.deepEqual(await waitingChats(w.config.account, first + 3_500), [id])
    await w.webhook(w.message("uma lata de coca, por favor"))
    const end = await last()
    assert.equal(await turn(id, { ...deps, now: () => end + 1_199 }), "none")
    await answer({ ...deps, now: () => end + 1_200 })
    assert.deepEqual(seen, ["quero um x-tudo e\numa lata de coca, por favor"])
    await fresh()
  })

  await t.test("two processes and two confirmations make one order", async () => {
    const code = codeOf(await w.say("um x-tudo pra retirar no pix")), before = (await w.orders()).length, sent = sends()
    await Promise.all([w.webhook(w.wrapped(code)), w.webhook(w.wrapped(code)), w.webhook(w.wrapped(code))])

    const { id } = await w.chat()
    await Promise.all(Array.from({ length: 6 }, () => turn(id, deps, 0)))
    await Promise.all(Array.from({ length: 4 }, () => sendDue(deps)))
    const orders = await w.orders()
    assert.equal(orders.length, before + 1)
    assert.equal(sends(), sent + 1)
    assert.equal(await db.waOutbound.count({ where: { kind: "order" } }), 1)
    assert.equal((await db.waQuote.findFirstOrThrow({ where: { orderId: orders.at(-1)!.id } })).id, orders.at(-1)!.id)
    await fresh()
  })

  await t.test("many chats at once never mix", async () => {
    state.script = (input, at) => ({ edits: [item(at(/bacon/.test(input.text) ? "X-bacon" : "X-tudo"))], type: "Pickup", payment: 2 })
    await Promise.all([w.webhook(w.message("um x-tudo, retirar, pix", ana)), w.webhook(w.message("um x-bacon, retirar, pix", rui))])

    await Promise.all([answer(deps, 0), answer(deps, 0)])
    await Promise.all([sendDue(deps), sendDue(deps)])
    const last = (to: string) => state.phone.findLast(p => p.to === to)!.body
    assert.match(last(ana), /X-tudo/); assert.doesNotMatch(last(ana), /X-bacon/)
    assert.match(last(rui), /X-bacon/); assert.doesNotMatch(last(rui), /X-tudo/)
    const before = (await w.orders()).length
    // A button belongs to the chat it was sent to.
    assert.match(await w.say(codeOf(last(rui)), ana), /ficou para trás|não há um resumo/)
    assert.equal((await w.orders()).length, before)
    // The same number on another account of the provider is another person's business.
    const own = await db.waOutbound.findFirstOrThrow({ where: { chat: { phone: ana }, providerId: { not: null } }, orderBy: { id: "desc" } })
    await db.waChat.create({ data: { account: "account-2", phone: ana, state: "agent", messages: { create: { key: "other", origin: "customer", body: "oi", at: new Date() } }, outbound: { create: { key: "primos:other", kind: "agent", body: "x", expiresAt: new Date(Date.now() + 60_000) } } } })
    await w.webhook(w.event("message.read", { message_id: "elsewhere", reference: "primos:other", recipient: ana }))
    await w.webhook(w.event("message.delivered", { message_id: own.providerId, reference: own.key, recipient: rui }))
    await w.step()
    assert.equal((await db.waOutbound.findUniqueOrThrow({ where: { key: "primos:other" } })).state, "queued")
    assert.equal((await db.waOutbound.findUniqueOrThrow({ where: { id: own.id } })).state, "accepted")
    await db.waChat.deleteMany({ where: { account: "account-2" } })
    await fresh()
  })

  await t.test("whoever speaks while the model thinks wins", async () => {
    const cases: [string, () => Promise<unknown>, string][] = [
      ["PARAR", async () => { await w.webhook(w.message("PARAR")) }, "waiting"],
      ["a reply on the phone", async () => { await w.webhook(w.echo("Oi, aqui é a Bia")) }, "human"],
      ["somebody takes it here", async () => command({ action: "take", ...await version() }, staff, w.config), "human"],
      ["the emergency stop", () => setStopped(true, by), "waiting"],
      ["the opt-out of the provider", async () => { await w.webhook(w.event("contact.opted_out", { contact: { phone: ana } })) }, "waiting"],
      ["the switch in Gestão", async () => { state.on = false }, "agent"],
    ]
    for (const [name, meanwhile, after] of cases) {
      await fresh()
      const before = sends()
      assert.equal(await during("um x-tudo pra retirar no pix", meanwhile), "dropped", name)
      assert.equal(sends(), before, name)
      assert.equal((await w.chat()).state, after, name)
      assert.equal(await db.waQuote.count({ where: { state: "open" } }), 0, name)
      state.on = true
      if (name === "the emergency stop") { assert.equal(await turn((await w.chat()).id, deps, 0), "off"); await setStopped(false, by) }
      if (after !== "agent") assert.equal(await w.say("oi"), "", name)
    }
    // Allergy is answered by a fixed sentence and a person, even in mid-thought.
    await fresh()
    assert.equal(await during("um x-tudo", async () => { await w.webhook(w.message("tenho alergia a leite")) }), "dropped")
    assert.match(state.phone.at(-1)!.body, /quem responde sobre alergia/)
    // One more message is not a takeover: both are read together.
    await fresh()
    assert.equal(await during("um x-tudo", async () => { await w.webhook(w.message("pra retirar no pix")) }), "dropped")
    state.script = (input, at) => { assert.equal(input.text, "um x-tudo\npra retirar no pix"); return { edits: [item(at("X-tudo"))], type: "Pickup", payment: 2 } }
    await w.step()
    codeOf(state.phone.at(-1)!.body)
    await fresh()
  })

  await t.test("PARAR lasts, and only the customer takes it back", async () => {
    await w.say("um x-tudo pra retirar no pix")
    assert.equal(await w.say("parar"), "")
    assert.equal(await w.say("oi, um x-tudo"), "")
    await assert.rejects(command({ action: "resume", ...await version() }, staff, w.config), /Só ele pode autorizar/)
    assert.equal(await w.say("Autorizo o uso de IA"), "")
    assert.equal((await w.chat()).state, "waiting")
    await command({ action: "resume", ...await version() }, staff, w.config)
    assert.match(await w.say("um x-tudo pra retirar no pix"), /Confirmar pedido/)
    await fresh()
  })

  await t.test("asks before using AI, and does not ask for the order twice", async () => {
    w.values.WA_LIVE_CONSENT = "ask"
    const calls = state.calls
    assert.match(await w.say("um x-tudo pra retirar no pix"), /atendente virtual[^]*Posso anotar o seu pedido por aqui\?/)
    assert.match(await w.say("quanto demora?"), /posso anotar o seu pedido/)
    assert.equal(state.calls, calls, "nothing goes to the model before the answer")
    state.script = (input, at) => { assert.match(input.text, /um x-tudo pra retirar no pix/); return { edits: [item(at("X-tudo"))], type: "Pickup", payment: 2 } }
    codeOf(await w.say("[Sim, pode anotar](ai:yes)"))
    assert.ok((await w.chat()).consentAt)
    await fresh()
    await w.say("oi")
    assert.match(await w.say("não"), /Alguém da equipe responde/)
    assert.equal((await w.chat()).reason, "Cliente não autorizou o uso de IA")
    w.values.WA_LIVE_CONSENT = "notice"
    await fresh()
  })

  await t.test("a lost answer of the provider is tried with the same key and arrives once", async () => {
    let sent = sends()
    state.provider = "lost"
    await w.webhook(w.message("um x-tudo pra retirar no pix"))
    await w.step()
    const row = await db.waOutbound.findFirstOrThrow({ orderBy: { id: "desc" } })
    assert.equal(row.state, "uncertain")
    assert.equal(sends(), sent + 1)
    state.clock += 10_000
    await sendDue(deps)
    assert.equal(sends(), sent + 1)
    assert.equal((await db.waOutbound.findUniqueOrThrow({ where: { id: row.id } })).state, "accepted")
    // The process died between asking and hearing back.
    await db.waOutbound.update({ where: { id: row.id }, data: { state: "sending", due: new Date(Date.now() - 1) } })
    await sendDue(deps)
    assert.equal(sends(), sent + 1)
    // Notices of delivery out of order, and one that never comes.
    const about = (event: string, extra = {}) => w.webhook(w.event(event, { message_id: row.providerId ?? "msg-" + sends(), reference: row.key, recipient: ana, ...extra }))
    const now = async () => (await db.waOutbound.findUniqueOrThrow({ where: { id: row.id } })).state
    await about("message.delivered"); await about("message.sent")
    assert.equal(await now(), "delivered")
    await about("message.failed", { errors: [{ code: 131026 }] })
    assert.equal(await now(), "delivered")
    await about("message.read")
    assert.equal(await now(), "read")
    state.clock = 0
    await db.waOutbound.update({ where: { id: row.id }, data: { state: "accepted", due: new Date(0) } })
    await askAbout(deps)
    assert.equal(await now(), "delivered")

    // Without an answer at all it gives up on the conversation, tells the team and never makes a new key by itself.
    await fresh()
    sent = sends()
    state.provider = "down"
    await w.webhook(w.message("um x-tudo pra retirar no pix"))
    await w.step()
    const requests = state.requests
    for (let i = 0; i < 12; i++) { state.clock += 60_000; await sendDue(deps) }
    assert.ok(state.requests - requests <= 5)
    const lost = await db.waOutbound.findFirstOrThrow({ orderBy: { id: "desc" } })
    assert.equal(lost.state, "uncertain"); assert.equal(lost.due, null)
    assert.equal((await w.chat()).reason, "O cliente não recebeu a resposta")
    assert.equal(sends(), sent)
    state.clock = 0
    state.provider = "ok"
    await sendDue(deps)
    assert.equal(sends(), sent, "only a person sends it again")
    await command({ action: "resend", chatId: lost.chatId, outboundId: lost.id }, staff, w.config)
    await assert.rejects(command({ action: "resend", chatId: lost.chatId, outboundId: lost.id }, staff, w.config), /já foi resolvido/)
    await sendDue(deps)
    assert.equal(sends(), sent + 1)
    await fresh()
  })

  await t.test("an order saved before a crash still tells its number, once", async () => {
    const code = codeOf(await w.say("um x-tudo pra retirar no pix")), sent = sends(), before = (await w.orders()).length
    await w.webhook(w.wrapped(code))

    await answer(deps, 0)
    // The computer stops here: the order exists and nothing was sent. The provider delivers the confirmation again.
    assert.equal((await w.orders()).length, before + 1)
    assert.equal(sends(), sent)
    await w.webhook(w.wrapped(code))
    state.clock += 20 * 60_000
    await db.waOutbound.updateMany({ where: { kind: "agent", state: "queued" }, data: { state: "canceled", due: null } })
    await sendDue(deps)
    assert.equal(sends(), sent + 1, "an order's number outlives the five minutes of a common answer")
    assert.match(state.phone.at(-1)!.body, /Pedido confirmado/)
    state.clock = 0
    await fresh()
  })

  await t.test("limits, refusals and accounts that are not ours send nothing", async () => {
    const attempt = async (provider: typeof state.provider) => { await fresh(); state.provider = provider; const sent = sends(); await w.webhook(w.message("um x-tudo pra retirar no pix")); await w.step(); assert.equal(sends(), sent, provider); return db.waOutbound.findFirstOrThrow({ orderBy: { id: "desc" } }) }
    const problem = async () => (await db.waState.findUniqueOrThrow({ where: { id: 1 } })).sendProblem
    const limited = await attempt("limited")
    assert.equal(limited.state, "queued"); assert.equal(limited.attempts, 0)
    assert.ok(+limited.due! - Date.now() > 5_000)
    assert.equal((await attempt("closed")).problem, "Passaram 24 horas da última mensagem do cliente")
    assert.equal((await w.chat()).state, "waiting")
    assert.equal((await attempt("plan")).state, "queued")
    assert.match(await problem(), /plano da Action Connect/)
    await attempt("refused")
    assert.match(await problem(), /chave de envio foi recusada/)
    for (const [change, text] of [[{ profiles: ["profile-1", "profile-2"] }, /restrita a este perfil/], [{ profile: "profile-2" }, /não é deste perfil/], [{ status: "disconnected" }, /desconectado/], [{ routed: false }, /não está entregando/]] as const) {
      const was = { ...state.account }, requests = state.requests
      Object.assign(state.account, change)
      forgetVerified()
      await attempt("ok")
      assert.match(await problem(), text)
      assert.equal(state.requests, requests)
      state.account = was
    }
    forgetVerified()
    await fresh()
    assert.match(await w.say("um x-tudo pra retirar no pix"), /Confirmar pedido/)
    assert.equal(await problem(), "")
    // Taken off the list while an answer waited.
    await fresh()
    state.provider = "limited"
    await w.webhook(w.message("um x-tudo pra retirar no pix")); await w.step()
    w.values.WA_LIVE_PHONES = rui
    state.provider = "ok"; state.clock += 60_000
    const sent = sends()
    await sendDue(deps)
    assert.equal(sends(), sent)
    assert.equal(await w.say("oi", ana).catch(() => "refused"), "")
    w.values.WA_LIVE_PHONES = ana + ", " + rui
    w.values.WA_LIVE_DAILY_SENDS = "1"
    await fresh()
    await w.webhook(w.message("um x-tudo pra retirar no pix")); await w.step()
    assert.equal(sends(), sent)
    assert.match(await problem(), /Limite de envios/)
    delete w.values.WA_LIVE_DAILY_SENDS
    state.clock = 0
    await fresh()
  })

  await t.test("out of credit, out of budget and out of time hand the customer to a person", async () => {
    const trouble = async (script: typeof state.script) => { await fresh(); state.script = script; assert.match(await w.say("quero um x-tudo"), /chamar alguém da equipe/); assert.equal(await db.waOutbound.count({ where: { state: "queued" } }), 0); return (await w.chat()).reason }
    let calls = state.calls
    // What may pass is not worth a person yet: the customer sends it again, once.
    await fresh()
    state.script = () => "timeout"
    const again = await w.say("quero um x-tudo")
    assert.match(again, /mandar de novo/)
    assert.equal((await w.chat()).state, "agent")
    assert.equal(state.calls, calls + 2, "tried once more, never in a loop")
    assert.equal(await db.waUsage.count({ where: { state: "reserved" } }), 2, "a lost answer may have been charged")
    assert.match(await w.say("quero um x-tudo"), /chamar alguém da equipe/)
    assert.match((await w.chat()).reason, /não respondeu a tempo/)
    assert.equal(state.calls, calls + 4)
    await fresh()
    state.script = () => "garbage"
    calls = state.calls
    assert.match(await w.say("quero um x-tudo"), /mandar de novo/)
    assert.equal(state.calls, calls + 2)
    assert.equal(JSON.parse(state.bodies.at(-1)!).tool_choice, "none", "after malformed text only a form can be returned")
    state.script = simple
    codeOf(await w.say("quero um x-tudo pra retirar no pix"))
    assert.match(await trouble(() => "credits"), /créditos ou o limite da OpenAI/)
    calls = state.calls
    assert.match(await trouble(simple), /créditos/)
    assert.equal(state.calls, calls, "no point in asking again at once")
    state.clock += 6 * 60_000
    await fresh()
    codeOf(await w.say("quero um x-tudo pra retirar no pix"))
    assert.equal((await db.waState.findUniqueOrThrow({ where: { id: 1 } })).aiProblem, "")
    w.values.WA_LIVE_BUDGET_USD = "0,01"
    await db.waUsage.create({ data: { month: (await db.waUsage.findFirstOrThrow()).month, microUsd: 9_900, state: "settled" } })
    calls = state.calls
    assert.match(await trouble(simple), /Limite mensal da OpenAI/)
    assert.equal(state.calls, calls)
    delete w.values.WA_LIVE_BUDGET_USD
    state.clock = 0
    await fresh()
  })

  await t.test("with the team's approval, nothing leaves before somebody says so", async () => {
    w.values.WA_LIVE_MODE = "review"
    const sent = sends(), deps_ = { ...w.config, mode: "review" as const }
    await w.webhook(w.message("um x-tudo pra retirar no pix")); await w.step()
    assert.equal(sends(), sent)
    const row = await db.waOutbound.findFirstOrThrow({ where: { state: "approval" } })
    await command({ action: "approve", chatId: row.chatId, outboundId: row.id }, staff, deps_)
    await assert.rejects(command({ action: "discard", chatId: row.chatId, outboundId: row.id }, staff, deps_))
    await sendDue(deps)
    assert.equal(sends(), sent + 1)
    // A second message replaces the answer nobody approved.
    await w.webhook(w.message("e uma guaravita")); state.script = (_, at) => ({ edits: [item(at("Guaravita"))] }); await w.step()
    const [older] = await db.waOutbound.findMany({ where: { state: "approval" } })
    await w.webhook(w.message("mais uma")); await w.step()
    assert.equal((await db.waOutbound.findUniqueOrThrow({ where: { id: older.id } })).state, "canceled")
    assert.equal(await db.waOutbound.count({ where: { state: "approval" } }), 1)
    w.values.WA_LIVE_MODE = "on"
    await fresh()
    await db.waOutbound.deleteMany({ where: { state: "approval" } })
  })

  await t.test("agreeing needs a question, and a confirmation needs its summary", async () => {
    w.values.WA_LIVE_CONSENT = "ask"
    await db.waOutbound.deleteMany()
    const calls = state.calls
    for (const first of ["ok", "sim, um x-tudo"]) {
      await fresh(); await db.waOutbound.deleteMany()
      assert.match(await w.say(first), /atendente virtual[^]*Posso anotar o seu pedido por aqui\?/)
      assert.equal((await w.chat()).consentAt, null)
    }
    assert.equal(state.calls, calls)
    w.values.WA_LIVE_CONSENT = "notice"
    // The summary waits for approval and the customer writes meanwhile. The next answer still carries all of it.
    await fresh()
    w.values.WA_LIVE_MODE = "review"
    await w.webhook(w.message("um x-tudo pra retirar no pix")); await w.step()
    for (const word of ["ok", "sim"]) {
      await w.webhook(w.message(word)); await w.step()
      const [row, ...more] = await db.waOutbound.findMany({ where: { state: "approval" } })
      assert.equal(more.length, 0)
      assert.match(row.body, /Total: R\$ 21,00/)
      assert.match(JSON.stringify(row.choices), /"ok:/)
    }
    // Nobody approves. The customer is not forgotten.
    state.clock += 16 * 60_000
    await sendDue(deps)
    assert.equal((await w.chat()).state, "waiting")
    assert.equal((await w.chat()).reason, "Resposta não aprovada a tempo")
    assert.equal(await db.waOutbound.count({ where: { state: "approval" } }), 0)
    w.values.WA_LIVE_MODE = "on"
    state.clock = 0
    await fresh()
  })

  await t.test("a second try also respects PARAR, a takeover and the stop", async () => {
    for (const [name, act] of [["PARAR", () => w.webhook(w.message("parar"))], ["takeover", () => w.webhook(w.echo("Oi, aqui é a Bia"))]] as const) {
      await fresh()
      state.provider = "down"
      await w.webhook(w.message("um x-tudo pra retirar no pix")); await w.step()
      const requests = state.requests
      await act()
      const { reason } = await w.chat()
      state.provider = "ok"; state.clock += 60_000
      await sendDue(deps)
      assert.equal(state.requests, requests, name)
      assert.equal((await w.chat()).reason, reason, name)
      assert.equal((await db.waOutbound.findFirstOrThrow({ orderBy: { id: "desc" } })).state, "uncertain", name)
      state.clock = 0
    }
    // Stopped while the account was being checked: even an order's number waits.
    await fresh()
    await w.say(codeOf(await w.say("um x-tudo pra retirar no pix")))
    await db.waOutbound.updateMany({ where: { kind: "order" }, data: { state: "queued", attempts: 0, firstTryAt: null, due: new Date(0), expiresAt: new Date(Date.now() + 3_600_000) } })
    forgetVerified()
    const requests = state.requests, slow: typeof deps = { ...deps, fetch: async (url, init) => { if (String(url).endsWith("/me")) await setStopped(true, by); return deps.fetch(url, init) } }
    await sendDue(slow)
    assert.equal(state.requests, requests)
    // Whoever writes during the stop is shown to the team, not kept for later.
    await db.waChat.updateMany({ data: { state: "agent", reason: "" } })
    await w.webhook(w.message("oi, tem alguém?")); await w.step()
    assert.equal((await w.chat()).state, "waiting")
    await setStopped(false, by)
    await fresh()
  })

  await t.test("stopping and answering at the same moment never lock each other", async () => {
    for (let i = 0; i < 6; i++) {
      await fresh()
      await w.webhook(w.message("um x-tudo pra retirar no pix")); await w.webhook(w.message("um x-tudo pra retirar no pix", rui))

      const work = [answer(deps, 0), sendDue(deps), sendDue(deps)]
      await new Promise(done => setTimeout(done, i * 12))
      await setStopped(true, by)
      await Promise.all(work)
      const sent = sends()
      await Promise.all([answer(deps, 0), sendDue(deps)])
      assert.equal(sends(), sent)
      assert.equal(await db.waQuote.count({ where: { state: "open" } }), 0)
      assert.equal(await db.waOutbound.count({ where: { state: "queued", due: { not: null } } }), 0)
      await setStopped(false, by)
    }
    await fresh()
  })

  await t.test("a number taken off the list costs nothing, and our own message is no takeover", async () => {
    await w.webhook(w.message("um x-tudo pra retirar no pix"))
    w.values.WA_LIVE_PHONES = rui
    const calls = state.calls
    for (let i = 0; i < 5; i++) await answer(deps, 0)
    assert.equal(state.calls, calls)
    assert.equal((await w.chat()).reason, "Número fora dos atendidos")
    w.values.WA_LIVE_PHONES = ana + ", " + rui
    await fresh()
    const summary = await w.say("um x-tudo pra retirar no pix")
    await w.webhook(w.echo((await db.waOutbound.findFirstOrThrow({ orderBy: { id: "desc" } })).body))
    assert.equal((await w.chat()).state, "agent")
    const code = codeOf(summary)
    await w.say(code)
    await db.order.updateMany({ where: { id: (await w.orders()).at(-1)!.id }, data: { canceledAt: new Date() } })
    assert.match(await w.say(code), /foi cancelado/)
    await fresh()
  })

  const pickup = "um x-tudo pra retirar no pix"
  await t.test("changes and cancellations of an active order always reach the team", async () => {
    for (const request of ["cancela meu pedido", "quero mudar o endereço do meu pedido", "tira a cebola do meu pedido", "desisti, não manda meu pedido", "já saiu? se não saiu cancela"]) {
      await fresh()
      await w.say(codeOf(await w.say(pickup)))
      const order = (await w.orders()).at(-1)!
      const calls = state.calls
      assert.match(await w.say("cadê meu pedido?"), /foi recebido/)
      assert.match(await w.say(request), /chamar alguém da equipe/, request)
      const chat = await w.chat()
      assert.equal(chat.state, "waiting", request)
      assert.ok(chat.reason.includes("#" + order.number))
      assert.equal((await db.order.findUniqueOrThrow({ where: { id: order.id } })).canceledAt, null)
      assert.equal(state.calls, calls)
    }
    await fresh()
  })

  await t.test("a mismatch needs a specific answer, then a separate summary confirmation", async () => {
    await fresh()
    const before = (await w.orders()).length
    const reply = await w.say("dois x-tudo pra retirar no pix")
    assert.match(reply, /Quantas unidades de X-tudo/)
    assert.doesNotMatch(reply, /Confirmar pedido/)
    const chat = await w.chat()
    assert.equal(chat.state, "agent")
    assert.match(await w.say("pix"), /Quantas unidades/)
    assert.equal(await db.waQuote.count({ where: { chatId: chat.id, state: "open" } }), 0)
    const two = button(reply, "2")
    const summary = await w.say(two)
    assert.match(summary, /42,00/)
    assert.equal(await w.say(two), "")
    assert.equal((await w.orders()).length, before)
    await w.say(codeOf(summary))
    assert.equal((await w.orders()).length, before + 1)
    await fresh()
    await w.say("dois x-tudo pra retirar no pix")
    assert.match(await w.say("dois"), /42,00/)
    await fresh()
    await w.say("dois x-tudo pra retirar no pix")
    for (const text of ["sim", "sim", "sim"]) await w.say(text)
    assert.equal((await w.chat()).state, "waiting")
    assert.equal(await db.waQuote.count({ where: { state: "open" } }), 0)
    await fresh()
  })

  await t.test("questions never give consent or place an order, even after reading the summary", async () => {
    const before = (await w.orders()).length
    for (const question of ["sim?", "pode?", "confirmar?"]) {
      await fresh()
      await w.say(pickup)
      state.clock += 5_000
      codeOf(await w.say(question))
      assert.equal((await w.orders()).length, before)
    }
    await fresh()
    await w.say(pickup)
    assert.match(await w.say("quanto tempo demora?"), /previsão para retirar/)
    state.clock += 5_000
    const summary = await w.say("sim")
    assert.match(summary, /Pagamento na retirada/)
    assert.equal((await w.orders()).length, before)
    await w.say(codeOf(summary))
    assert.match(await w.say("meu lanche já tá pronto pra buscar?"), /foi recebido/)
    assert.match(await w.say("quanto tempo falta pro meu pedido?"), /foi recebido/)
    assert.match(await w.say("quando meu pedido estiver pronto vc me chama?"), /aviso por aqui/)
    await fresh()
  })

  await t.test("side questions before consent leave the order intact, polite opt-out and complaints need no model", async () => {
    w.values.WA_LIVE_CONSENT = "ask"
    const calls = state.calls
    try {
      assert.match(await w.say("tem entrega?"), /entrega/)
      assert.match(await w.say("um x-tudo pra retirar"), /Posso anotar o seu pedido por aqui\?/)
      assert.match(await w.say("sim?"), /Só preciso saber se posso anotar o seu pedido/)
      assert.equal((await w.chat()).consentAt, null)
      assert.match(await w.say("dá pra pagar no pix?"), /Aceitamos/)
      assert.equal(state.calls, calls)
      state.script = (input, at) => {
        assert.equal(input.text, "um x-tudo pra retirar")
        return { edits: [item(at("X-tudo"))], type: "Pickup" }
      }
      assert.match(await w.say("[Sim, pode anotar](ai:yes)"), /Como vai pagar/)
      assert.equal(await w.say("parar, por favor"), "")
      assert.ok((await w.chat()).withdrawnAt)
      assert.equal(state.calls, calls + 1)
    } finally { w.values.WA_LIVE_CONSENT = "notice"; await fresh() }
    for (const text of ["chegou gelado meu lanche", "veio faltando um refrigerante", "não posso comer amendoim nem traços"]) {
      await w.say(text)
      assert.match((await w.chat()).reason, text.includes("amendoim") ? /Alergia/ : /Reclamação/)
      assert.equal(state.calls, calls + 1)
      await fresh()
    }
  })

  await t.test("names, extras and omissions belong to the correct unit even with an incomplete form", async () => {
    const changes = async () => ((await w.chat()).cart as { lines: { changes: Record<string, string> }[] }).lines.map(l => l.changes)
    for (const [text, name] of [["1 x tudo s/ ovo", "Ovo"], ["x tudo completo menos a batata palha", "Batata palha"]]) {
      await w.say(text)
      assert.deepEqual(await changes(), [{ ["-" + name]: "remove" }])
      await fresh()
    }
    state.script = (_, at) => ({ doubt: { about: "removal", products: [at("X-tudo")], text: "sem parmesão" } })
    await w.say("eu quero 1 x-tudo, sem parmesão")
    assert.deepEqual(await changes(), [{ "-Queijo ralado": "remove" }])
    await w.say("retirada")
    await w.say("pix")
    state.script = (_, at) => ({ edits: [item(at("X-tudo"), { without: ["Queijo ralado"] })] })
    await w.say("um x-tudo sem queijo ralado")
    assert.equal((await changes()).length, 1)
    await w.say("mais um x-tudo sem queijo ralado")
    assert.equal((await changes()).length, 2)
    await fresh()
    state.script = (_, at) => ({ edits: [item(at("X-tudo")), item(at("X-tudo"))] })
    await w.say("quero dois x-tudo, um sem ovo e o outro sem bacon")
    assert.deepEqual(await changes(), [{ "-Ovo": "remove" }, { "-Bacon": "remove" }])
    await fresh()
    state.script = (_, at) => ({ edits: [item(at("X-tudo")), item(at("X-tudo"), { extras: [{ extra: 1, quantity: 1, half: "both" }] })] })
    await w.say("dois xtudo um normal outro com cheddar extra")
    assert.deepEqual(await changes(), [{}, { "+Cheddar": "1" }])
    await fresh()
    await w.say(pickup)
    await w.say("tira a cebola")
    assert.deepEqual(await changes(), [{ "-Cebola crua": "remove" }])
    state.script = (_, at) => ({ edits: [item(at("X-tudo"), { op: "set", line: 1, without: ["Milho"] })] })
    await w.say("pode deixar a cebola, tira só o milho")
    assert.deepEqual(await changes(), [{ "-Milho": "remove" }])
    await fresh()
  })

  await t.test("pickup, product prices and a recipe the kitchen has to check", async () => {
    state.script = (_, at) => ({ edits: [item(at("X-bacon"))], doubt: { about: "removal", products: [at("X-bacon")], text: "retirar" } })
    codeOf(await w.say("um x bacon, retirar, pix"))
    await fresh()
    state.script = () => ({ intent: "menu" })
    assert.match(await w.say("se eu pedir dois x tudo, qual valor total?"), /42,00/)
    assert.match(await w.say("qual valor da média metade calabresa metade portuguesa?"), /45,50/)
    state.store = "https://loja.exemplo.invalid"
    try { assert.match(await w.say("passa o link pra pedir pfv"), /loja.exemplo.invalid/) } finally { state.store = null }
    await fresh()
    state.script = (_, at) => ({ doubt: { about: "product", products: [at("Pizza Média 30cm")], text: "pizza média portuguesa" } })
    await w.say("pizza média portuguesa")
    assert.match(JSON.stringify((await w.chat()).cart), /Portuguesa/)
    await fresh()
    state.script = (_, at) => ({ edits: [item(at("Pizza Média 30cm"), { choices: [{ group: 1, option: 2, quantity: 1, half: "both" }] })] })
    assert.match(await w.say("pizza média de calabresa sem cebola"), /conferir com a equipe/)
    assert.equal((await w.chat()).state, "agent")
    await w.say("sem cebola")
    assert.equal((await w.chat()).state, "waiting")
    assert.equal(await db.waQuote.count({ where: { state: "open" } }), 0)
    await fresh()
  })

  await t.test("a yes after a side question gets the full summary again", async () => {
    const before = (await w.orders()).length
    await w.say(pickup)
    state.clock += 6_000
    assert.match(await w.say("aceitam cartão?"), /Aceitamos/)
    const again = await w.say("sim")
    assert.match(again, /Pagamento na retirada: Pix/)
    assert.equal((await w.orders()).length, before)
    assert.match(await w.say(codeOf(again)), /Pedido confirmado/)
    assert.equal((await w.orders()).length, before + 1)
    await fresh()
  })

  await t.test("the old button cannot buy during an edit, even when the model is unsure", async () => {
    for (const request of ["espera, quero mudar uma coisa", "opa, escrevi errado"]) {
      await fresh()
      const before = (await w.orders()).length, code = codeOf(await w.say(pickup))
      state.script = () => ({ intent: "unclear" })
      assert.match(await w.say(request), /mudar/)
      assert.equal(await db.waQuote.count({ where: { chatId: (await w.chat()).id, state: "open" } }), 0)
      assert.match(await w.say(code), /ficou para trás/)
      assert.equal((await w.orders()).length, before)
    }
    await fresh()
  })

  await t.test("AI consent needs an explicit reply to its own question", async () => {
    w.values.WA_LIVE_CONSENT = "ask"
    const calls = state.calls
    try {
      for (const word of ["ok", "sim", "👍"]) {
        await fresh()
        assert.match(await w.say("oi"), /Posso anotar o seu pedido por aqui\?/)
        assert.match(await w.say("aceitam pix?"), /Aceitamos/)
        assert.match(await w.say(word), /Só preciso saber se posso anotar o seu pedido/)
        assert.equal((await w.chat()).consentAt, null)
        assert.equal(state.calls, calls)
      }
      assert.match(await w.say("sim, pode anotar"), /O que vai ser hoje/)
      assert.ok((await w.chat()).consentAt)
      assert.equal(state.calls, calls, "there is no order to interpret")
    } finally { w.values.WA_LIVE_CONSENT = "notice"; await fresh() }
  })

  await t.test("voice messages block a confirmation in the same turn, in either order", async () => {
    for (const tap of [true, false]) {
      await fresh()
      const before = (await w.orders()).length, code = codeOf(await w.say(pickup))
      state.clock += 5_000
      const voice = w.event("message.received", { from: ana, message_id: randomUUID(), type: "audio", message: { from: ana.slice(1), type: "audio", audio: { voice: true } } })
      await w.webhook(tap ? w.wrapped(code) : voice)
      await w.webhook(tap ? voice : w.message("sim"))
      await w.step()
      assert.match(state.phone.at(-1)!.body, /não consigo ouvir áudio/)
      assert.match(await w.say(code), /ficou para trás/)
      assert.equal((await w.orders()).length, before)
    }
    await fresh()
  })

  await t.test("a later poll serves another customer while the first chat waits for the model", async () => {
    const active = new Set<number>(), calls = state.calls
    const held = Promise.withResolvers<void>()
    state.script = async (input, at) => { await held.promise; return await simple(input, at) as object }
    const waitFor = async (ready: () => boolean) => {
      const end = Date.now() + 5_000
      while (!ready() && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 10))
      assert.ok(ready(), "chat did not finish")
    }
    try {
      await w.webhook(w.message(pickup))
      await answer(deps, 0, active)
      await waitFor(() => state.calls > calls)
      await w.webhook(w.message("oi", rui))
      // With three other slots occupied it stays queued. On the next poll one slot is free.
      for (const id of [-1, -2, -3]) active.add(id)
      await answer(deps, 0, active)
      assert.equal(active.size, 4)
      for (const id of [-1, -2, -3]) active.delete(id)
      await answer(deps, 0, active)
      await waitFor(() => active.size === 1)
      await sendDue(deps)
      assert.equal(state.phone.at(-1)!.to, rui)
      assert.match(state.phone.at(-1)!.body, /O que vai ser hoje/)
      assert.ok(active.has((await w.chat()).id))
      assert.equal(state.calls, calls + 1)
    } finally { held.resolve(); await waitFor(() => !active.size) }
    await sendDue(deps)
    assert.equal(state.phone.at(-1)!.to, ana)
    codeOf(state.phone.at(-1)!.body)
    await fresh()
  })

  await t.test("the team answers, stops everything and forgets", async () => {
    await w.say("um x-tudo pra retirar no pix")
    const { chatId } = await version(), id = randomUUID(), sent = sends()
    await command({ action: "reply", chatId, id, body: "Oi, aqui é a Bia." }, staff, w.config)
    await command({ action: "reply", chatId, id, body: "Oi, aqui é a Bia." }, staff, w.config)
    await sendDue(deps)
    assert.equal(sends(), sent + 1)
    assert.equal((await w.chat()).assignee, "gerente")
    await assert.rejects(command({ action: "release", ...await version() }, { actor: "ana", assign: false }, w.config), /Conversa com gerente/)
    await assert.rejects(command({ action: "take", chatId, version: 0 }, staff, w.config), /mudou/)
    await assert.rejects(command({ action: "reply", chatId, id: randomUUID(), body: "x" }, staff, w.config, Date.now() + 25 * 3_600_000), /24 horas/)
    await command({ action: "release", ...await version() }, staff, w.config)
    await command({ action: "resume", ...await version() }, staff, w.config)
    await setStopped(true, by)
    await assert.rejects(command({ action: "reply", chatId, id: randomUUID(), body: "x" }, staff, w.config), /parado/)
    await w.webhook(w.message("oi")); await w.step()
    assert.equal(sends(), sent + 1)
    await setStopped(false, by)
    // Card numbers never reach the database.
    await w.say("meu cartão é 4111 1111 1111 1111")
    assert.equal(await db.waMessage.count({ where: { body: { contains: "4111" } } }), 0)
    await w.say("parar", rui)
    await forgetConversations(30, Date.now() + 31 * 86_400_000)
    assert.equal(await db.waMessage.count(), 0)
    assert.equal(await db.waOutbound.count(), 0)
    assert.deepEqual((await db.waChat.findMany()).map(c => [c.phone, c.name, !!c.withdrawnAt]), [[rui, "", true]])
    assert.ok((await db.order.count({ where: { source: "WhatsApp" } })) > 0)
  })

  await t.test("two hours after the team, the agent serves the customer again", async () => {
    await fresh(); await w.say("oi"); const id = (await w.chat()).id, hours = async (n: number) => {
      const back = (row: { createdAt: Date }) => new Date(+row.createdAt - n * 3_600_000)
      for (const row of await db.waMessage.findMany({ where: { chatId: id } })) await db.waMessage.update({ where: { id: row.id }, data: { createdAt: back(row) } })
      for (const row of await db.waOutbound.findMany({ where: { chatId: id } })) await db.waOutbound.update({ where: { id: row.id }, data: { createdAt: back(row) } })
      for (const row of await db.waAudit.findMany({ where: { chatId: id } })) await db.waAudit.update({ where: { id: row.id }, data: { createdAt: back(row) } })
    }
    // On the phone. Before two hours nothing answers, and each new answer of the team starts them again.
    await w.say("um x-tudo"); await w.webhook(w.echo("Oi, aqui é a Bia"))
    await hours(1.5); assert.equal(await w.say("oi?"), ""); await w.webhook(w.echo("Já resolvi")); await hours(1.5); assert.equal(await w.say("obrigado"), "")
    assert.equal((await w.chat()).state, "human")
    await hours(1); assert.notEqual(await w.say("oi"), "")
    const chat = await w.chat(); assert.equal(chat.state, "agent"); assert.equal(chat.reason, ""); assert.equal(chat.assignee, null); assert.equal(chat.cart, null, "a new conversation")
    assert.ok(await db.waAudit.count({ where: { chatId: id, action: { startsWith: "Voltou sozinho" } } }))
    // In Primos, by whoever took it.
    await command({ action: "take", ...await version() }, staff, await deps.read()); await hours(1); assert.equal(await w.say("oi"), "")
    await hours(1.5); assert.notEqual(await w.say("oi"), ""); assert.equal((await w.chat()).state, "agent")
    // What only a person may answer, and nobody did, goes to the queue.
    await w.webhook(w.echo("Oi, aqui é a Bia")); await w.say("tenho alergia a amendoim"); await hours(2.5); assert.equal(await w.say("oi, tem alguém?"), "")
    assert.deepEqual([(await w.chat()).state, (await w.chat()).reason], ["waiting", "Alergia ou restrição alimentar"])
    // The queue has no end, and neither has a refusal of AI.
    await hours(48); assert.equal(await w.say("oi"), ""); assert.equal((await w.chat()).state, "waiting")
    await fresh(); await w.say("parar"); await w.webhook(w.echo("Oi, aqui é a Bia")); await hours(48); assert.equal(await w.say("oi"), "")
    assert.notEqual((await w.chat()).state, "agent"); assert.ok((await w.chat()).withdrawnAt)
    await fresh()
  })

  await t.test("one menu lookup, two metered calls and still no order without confirmation", async () => {
    await fresh()
    const original = deps.fetch, before = await db.waUsage.count()
    const sent: string[] = []
    let withdraw = false
    deps.fetch = async (url, init) => {
      if (String(url) !== "https://api.openai.com/v1/responses") return original(url, init)
      sent.push(String(init?.body))
      if (sent.length > 1) return original(url, init)
      const { menu } = JSON.parse(JSON.parse(sent[0]).input[1].content[0].text)
      const product = menu.products.find((p: { name: string }) => p.name === "X-tudo").product
      if (withdraw) await w.webhook(w.message("parar"))
      return Response.json({ status: "completed", usage: { input_tokens: 3000, output_tokens: 40, input_tokens_details: { cached_tokens: 2000, cache_write_tokens: 800 } },
        output: [{ type: "function_call", name: "consultar_opcoes", call_id: "call_1", arguments: JSON.stringify({ products: [product] }) }] })
    }
    try {
      const asked = await w.say("quero um x-tudo pra retirar no pix")
      assert.equal(sent.length, 2)
      const next = JSON.parse(sent[1]), result = next.input.at(-1)
      assert.equal(next.tool_choice, "none")
      assert.deepEqual(next.input.slice(0, 3), JSON.parse(sent[0]).input)
      assert.equal(result.type, "function_call_output")
      assert.equal(result.call_id, "call_1")
      assert.deepEqual(JSON.parse(result.output).map((p: { name: string }) => p.name), ["X-tudo"])
      assert.equal(await db.waUsage.count(), before + 2)
      const rows = await db.waUsage.findMany({ orderBy: { id: "desc" }, take: 2 })
      assert.deepEqual(rows.map(r => r.microUsd), [500, 160])
      codeOf(asked)
      // A lookup that cannot be answered goes on without it, and the customer never has to repeat the message.
      const good = deps.fetch
      for (const args of ['{"products":[99]}', '{"products":[1,2,3,4,5]}', "{"]) {
        await fresh()
        let calls = 0
        deps.fetch = async (url, init) => String(url) !== "https://api.openai.com/v1/responses" || calls++ ? original(url, init) : Response.json({ status: "completed", usage: { input_tokens: 3000, output_tokens: 40 },
          output: [{ type: "function_call", name: "consultar_opcoes", call_id: "call_2", arguments: args }] })
        codeOf(await w.say("quero um x-tudo pra retirar no pix")); assert.equal(calls, 2, args)
        assert.equal(JSON.parse(state.bodies.at(-1)!).tool_choice, "none")
      }
      // An answer cut short is asked for once more.
      await fresh()
      let cut = 0
      deps.fetch = async (url, init) => String(url) !== "https://api.openai.com/v1/responses" || cut++ ? original(url, init) : Response.json({ status: "incomplete", output: [] })
      codeOf(await w.say("quero um x-tudo pra retirar no pix")); assert.equal(cut, 2)
      deps.fetch = good
      await fresh()
      sent.length = 0
      const chatId = (await w.chat()).id
      await db.waUsage.createMany({ data: Array.from({ length: 39 }, () => ({ chatId, month: rows[0].month, state: "settled", microUsd: 1 })) })
      await w.say("quero um x-tudo pra retirar no pix")
      assert.equal(sent.length, 1, "no follow-up past the hourly limit")
      assert.equal((await w.chat()).state, "waiting")
      await fresh()
      sent.length = 0
      withdraw = true
      await w.say("quero um x-tudo pra retirar no pix")
      assert.ok((await w.chat()).withdrawnAt)
      assert.equal(sent.length, 1, "no second transmission after withdrawal")
    } finally { deps.fetch = original; await fresh() }
  })

  await t.test("a contact the team marked is never answered, and nothing they say is kept", async () => {
    await fresh(); await w.say("um x-tudo"); const { id } = await w.chat(), act = async (action: "mute" | "unmute" | "take" | "resume" | "release") => command({ action, ...await version() }, staff, await deps.read())
    // Also with an answer waiting and an order half made.
    await act("mute")
    const chat = await w.chat(); assert.deepEqual([chat.state, chat.assignee, chat.cart, !!chat.mutedAt], ["human", null, null, true])
    assert.equal(await db.waQuote.count({ where: { chatId: id, state: "open" } }), 0)
    const kept = await db.waMessage.count({ where: { chatId: id } }), calls = state.calls
    for (const body of ["um x-tudo", "tenho alergia a leite", "quero falar com um atendente"]) assert.equal(await w.say(body), "")
    await w.webhook(w.echo("Oi, tudo certo com a entrega?"))
    assert.equal(await db.waMessage.count({ where: { chatId: id } }), kept); assert.equal(state.calls, calls)
    assert.equal((await w.chat()).state, "human"); assert.equal((await whatsappSummary()).waiting, 0)
    for (const action of ["take", "resume", "release"] as const) await assert.rejects(act(action), /nunca responde este contato/)
    // It outlives the days conversations are kept, and an erased conversation.
    await forgetConversations(30, Date.now() + 90 * 86_400_000); assert.ok((await w.chat()).mutedAt); assert.equal((await w.chat()).name, "Ana")
    const row = (await inbox(false, { actor: "gerente", assign: false, mayMatch: false })).chats.find(c => c.id === id)!; assert.equal(row.muted, true)
    await command({ action: "erase", ...await version() }, staff, await deps.read()); assert.ok((await w.chat()).mutedAt)
    // A copy from before it was marked does not undo it.
    const marked = await refusals(); await db.waChat.update({ where: { id }, data: { mutedAt: null, state: "agent" } })
    await db.$transaction(tx => keepRefusals(tx, marked)); assert.ok((await w.chat()).mutedAt); assert.equal(await w.say("oi"), "")
    // Served again, as anybody.
    await act("unmute"); assert.equal((await w.chat()).mutedAt, null); assert.notEqual(await w.say("oi"), "")
    await fresh()
  })
})
