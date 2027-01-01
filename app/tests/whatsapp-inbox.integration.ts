import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { db } from "../server/db.ts"
import { createApp } from "../server/http/app.ts"
import { command, eraseChats, setStopped } from "../server/messaging/live/inbox.ts"
import { alertCounts, listPage } from "../server/messaging/live/list.ts"
import { words } from "../server/messaging/live/words.ts"
import { conversation, inbox, whatsappSummary } from "../server/messaging/live/view.ts"
import type { ChatFilter, ChatView, WhatsappView } from "../src/whatsapp/model.ts"
import { enroll, isolated, manager } from "./operations.ts"
import { ana, codeOf, item, rui, world } from "./whatsapp-live-tools.ts"

const minute = 60_000, hour = 60 * minute
test("the list of conversations: who waits, pages and search", { skip: !isolated }, async t => {
  t.after(() => db.$disconnect())
  const w = await world(), app = createApp({ demo: false, tls: true, checkDatabase: async () => {} }), staff = { actor: "gerente", assign: true }
  const all = { actor: "gerente", assign: false, mayMatch: true }, ago = (ms: number) => new Date(Date.now() - ms)
  const list = (filter: ChatFilter = "all", more: Partial<Parameters<typeof inbox>[1]> = {}) => inbox(false, { ...all, filter, ...more })
  const find = async (text: string, mayMatch = true) => (await list("all", { find: text, mayMatch })).chats.map(c => c.id).sort((a, b) => a - b)
  const cursor = (next: string) => { const [at, id] = next.split(".").map(Number); return { at: new Date(at), id } }
  /** Every page, one after the other. `between` runs before each one after the first. */
  const pages = async (filter: ChatFilter, between = async () => {}) => {
    const seen: number[] = []
    for (let view = await list(filter);; view = await list(filter, { after: cursor(view.next) })) {
      assert.ok(view.chats.length <= listPage)
      seen.push(...view.chats.map(c => c.id))
      if (!view.next) return seen
      await between()
    }
  }
  let numbers = 0
  /** A conversation that already happened. Fictional phones only. */
  const chat = (name: string, at: number, more: Partial<Parameters<typeof db.waChat.create>[0]["data"]> = {}) => db.waChat.create({ data: { account: "account-1", phone: "+55119100" + String(++numbers).padStart(5, "0"), name, inboundAt: ago(at), createdAt: ago(at),
    messages: { create: { key: randomUUID(), origin: "customer", body: "Oi, aqui é " + name, at: ago(at), createdAt: ago(at), handledAt: ago(at) } }, ...more } as never })
  const outbound = (chatId: number, state: string, at: number) => db.waOutbound.create({ data: { chatId, key: randomUUID(), kind: "agent", body: "Resposta", state, due: null, createdAt: ago(at), expiresAt: ago(at - 15 * minute) } })
  w.state.script = (_, at) => ({ edits: [item(at("X-tudo"))], type: "Pickup", payment: 2 })

  await t.test("a wait starts when a person is needed, and nothing the customer writes later moves it", async () => {
    const since = async (phone = ana) => (await w.chat(phone)).waitingSince, act = async (action: "take" | "release" | "resume", phone = ana) => { const { id, version } = await w.chat(phone); await command({ action, chatId: id, version }, staff, w.config) }
    await w.say("um x-tudo pra retirar no pix")
    assert.equal(await since(), null, "the agent answers")
    await w.say("quero falar com um atendente")
    const start = await since(); assert.ok(start)
    for (const text of ["oi?", "tem alguém aí?", "tenho alergia a leite", "quero falar com um atendente"]) await w.say(text)
    assert.deepEqual(await since(), start)
    assert.equal((await list("needs")).chats[0].since, start.toISOString())
    // Taken and given back with no answer, they are still waiting since then.
    await act("take"); assert.deepEqual(await since(), start); await act("release"); assert.deepEqual(await since(), start)
    const { id } = await w.chat()
    await command({ action: "reply", chatId: id, id: randomUUID(), body: "Oi, sou da equipe" }, staff, w.config)
    assert.equal(await since(), null); assert.equal((await list("mine")).chats[0].since, null)
    await act("release"); assert.ok(+(await since())! > +start, "a new wait")
    await act("resume"); assert.equal(await since(), null)
    // Answered on the phone.
    await w.say("quero falar com um atendente"); assert.ok(await since()); await w.webhook(w.echo("Oi, pode falar")); assert.equal(await since(), null)
    // It arrived late: they wait since they wrote.
    const late = Date.now() - 40 * minute; await w.webhook(w.message("oi", rui, randomUUID(), late)); assert.equal(Math.round((+(await since(rui))! - late) / 1000), 0)
    // The emergency stop.
    await act("resume", rui); await w.webhook(w.message("um x-tudo", rui)); await setStopped(true, { actor: "gerente", deviceId: "test" }); assert.ok(await since(rui)); await setStopped(false, { actor: "gerente", deviceId: "test" })
    await act("resume", rui); await act("resume")
  })

  await t.test("an answer for approval is a wait too, and the one that replaces it keeps the moment", async () => {
    w.values.WA_LIVE_MODE = "review"
    try {
      await w.say("um x-tudo pra retirar no pix", rui)
      const { id, waitingSince } = await w.chat(rui); assert.ok(waitingSince); assert.equal((await w.chat(rui)).state, "agent")
      await w.say("e sem cebola", rui)
      assert.deepEqual((await w.chat(rui)).waitingSince, waitingSince)
      const { chats, counts } = await list("approval"); assert.deepEqual(chats.map(c => [c.id, c.approvals, c.since]), [[id, 1, waitingSince.toISOString()]]); assert.equal(counts.approval, 1)
      const summary = await whatsappSummary()
      assert.deepEqual([summary.approvals, summary.needs], [0, 0], "off in Gestão, no other screen is called")
      const row = await db.waOutbound.findFirstOrThrow({ where: { chatId: id, state: "approval" } })
      await command({ action: "approve", chatId: id, outboundId: row.id }, staff, w.config)
      assert.equal((await w.chat(rui)).waitingSince, null)
    } finally { w.values.WA_LIVE_MODE = "on" }
  })

  await t.test("an answer older than the customer's last message is never approved, and the draft says what changed", async () => {
    w.values.WA_LIVE_MODE = "review"
    try {
      await db.$transaction(tx => tx.waChat.findMany().then(rows => eraseChats(tx, rows.map(r => r.id))))
      const view = async () => (await conversation((await w.chat(rui)).id, true))!, held = () => db.waOutbound.findFirstOrThrow({ where: { state: "approval" }, orderBy: { id: "desc" } }), approve = async (outboundId: number) => command({ action: "approve", chatId: (await w.chat(rui)).id, outboundId }, staff, w.config)
      const script = w.state.script
      w.state.script = (input, at) => input.cart.lines.length ? { edits: [{ ...item(at("X-tudo"), { without: ["Cebola crua"] }), op: "set", line: 1 }] } : { edits: [item(at("X-tudo"))], type: "Pickup" }
      await w.say("um x-tudo pra retirar", rui)
      assert.deepEqual((await view()).reading, { added: [], gone: [], missing: ["pagamento"], doubt: null, pair: null, alone: false })
      const old = await held()
      assert.equal(await w.webhook(w.message("sem cebola", rui)), 204)
      const late = async () => (await view()).entries.filter(e => "late" in e && e.late).length
      assert.equal(await late(), 1)
      await assert.rejects(approve(old.id), /escreveu depois/); assert.equal((await db.waOutbound.findUniqueOrThrow({ where: { id: old.id } })).state, "approval")
      await w.step()
      assert.equal((await db.waOutbound.findUniqueOrThrow({ where: { id: old.id } })).state, "canceled"); assert.equal(await late(), 0)
      const { reading } = await view(); assert.deepEqual([reading.gone, reading.added], [["1× X-tudo"], ["1× X-tudo · sem cebola crua"]])
      const next = await held(); await approve(next.id); await assert.rejects(approve(next.id), /já foi decidida/)
      w.state.script = script
    } finally { w.values.WA_LIVE_MODE = "on" }
  })

  await t.test("whoever approves an answer may rewrite it, but never a summary or a price", async () => {
    w.values.WA_LIVE_MODE = "review"
    try {
      await db.$transaction(tx => tx.waChat.findMany().then(rows => eraseChats(tx, rows.map(r => r.id))))
      const held = () => db.waOutbound.findFirstOrThrow({ where: { state: "approval" }, orderBy: { id: "desc" } }), chatId = async () => (await w.chat(rui)).id
      const approve = async (outboundId: number, body?: string) => command({ action: "approve", chatId: await chatId(), outboundId, ...(body === undefined ? {} : { body }) }, staff, w.config)
      const editable = async () => (await conversation(await chatId(), true))!.entries.filter(e => "mayEdit" in e && e.mayEdit).length
      const put = async (body: string, choices?: { id: string; title: string }[], key = randomUUID()) => db.waOutbound.create({ data: { chatId: await chatId(), key: "primos:" + key, kind: "agent", body, state: "approval", due: null, expiresAt: new Date(Date.now() + 10 * minute), ...(choices ? { choices } : {}) } })
      await w.say("um x-tudo pra retirar no pix", rui)
      const summary = await held(); assert.match(summary.key, /quote:/); assert.equal(await editable(), 0)
      await assert.rejects(approve(summary.id, "Confira: 1 x-tudo por R$ 1,00"), /não pode ser mudada/); assert.equal((await held()).body, summary.body)
      await approve(summary.id, summary.body); assert.equal((await db.waAudit.findFirstOrThrow({ orderBy: { id: "desc" } })).action, "Aprovou a resposta", "sent as it was")
      const buttons = [{ id: "type:Delivery", title: "Entrega" }, { id: "type:Pickup", title: "Retirada" }]
      const asked = await put("A entrega custa R$ 7,00. É entrega ou retirada?", buttons); assert.equal(await editable(), 1)
      for (const text of ["A entrega custa R$ 5. Pode ser?", "São 5,00 a mais", "São 5 reais a mais", "São R$5", "R$ 7,00 e mais R$ 1.007,00"]) await assert.rejects(approve(asked.id, text), /preços/, text)
      await assert.rejects(approve(asked.id, "a".repeat(1001)), /longa/); assert.equal((await held()).body, asked.body)
      await approve(asked.id, "Rui, com entrega são 7 reais a mais, em 40 minutos. Entrega ou retirada?")
      const sent = await db.waOutbound.findUniqueOrThrow({ where: { id: asked.id } }); assert.equal(sent.body, "Rui, com entrega são 7 reais a mais, em 40 minutos. Entrega ou retirada?"); assert.deepEqual(sent.choices, buttons); assert.equal(sent.actor, "gerente")
      assert.equal((await db.waAudit.findFirstOrThrow({ orderBy: { id: "desc" } })).action, "Mudou e aprovou a resposta"); assert.equal((await w.chat(rui)).state, "agent")
      await assert.rejects(approve(asked.id, "De novo"), /já foi decidida/)
      // What the customer agrees to, and that this is an AI, are not for editing.
      const fixed = [await put("Pode ser?", undefined, "consent:" + randomUUID()), await put("Oi! " + words.notice), await put("É nessa rua?", [{ id: "near:1", title: "Sim, é nessa rua" }])]
      assert.equal(await editable(), 0); for (const row of fixed) await assert.rejects(approve(row.id, "Outra coisa"), /não pode ser mudada/)
      await db.waOutbound.updateMany({ where: { state: "approval" }, data: { state: "canceled" } })
    } finally { w.values.WA_LIVE_MODE = "on" }
  })

  await t.test("a customer who writes back to the team waits again, and a warning outlives whoever takes the chat", async () => {
    await db.$transaction(tx => tx.waChat.findMany().then(rows => eraseChats(tx, rows.map(r => r.id))))
    const chatOf = () => w.chat(ana), allergy = "Alergia ou restrição alimentar"
    const act = async (action: "take" | "release" | "resume" | "settle") => { const { id, version } = await chatOf(); await command({ action, chatId: id, version }, staff, w.config) }
    const answer = async (body = "Oi, sou da equipe") => command({ action: "reply", chatId: (await chatOf()).id, id: randomUUID(), body }, staff, w.config)
    const needs = async () => (await list("needs")).chats.some(c => c.phone === ana), warned = async () => (await conversation((await chatOf()).id, true))!.alerts.map(a => [a.reason, ...a.messages.map(m => m.text)])
    await w.say("quero falar com um atendente"); await act("take"); assert.ok(await needs(), "taken and not answered yet")
    await answer(); assert.ok(!await needs()); assert.equal((await chatOf()).reason, "Cliente pediu atendimento humano")
    await w.say("ok, muito obrigado!"); assert.equal((await chatOf()).waitingSince, null, "a goodbye asks for nothing")
    const before = (await alertCounts()).waiting
    await w.say("e dá pra trocar o refri?"); const since = (await chatOf()).waitingSince; assert.ok(since); assert.ok(await needs()); assert.equal((await alertCounts()).waiting, before + 1)
    await w.say("alô?"); assert.deepEqual((await chatOf()).waitingSince, since, "the first message counts")
    await act("settle"); assert.ok(!await needs()); await assert.rejects(act("settle"), /mudou/)
    // Told to a person, it is kept like one that called the team.
    await w.say("minha filha tem alergia a camarão"); assert.equal((await chatOf()).reason, allergy); assert.deepEqual(await warned(), [[allergy, "minha filha tem alergia a camarão"]])
    await act("release"); assert.equal((await chatOf()).reason, allergy); await w.say("quero falar com um atendente"); assert.equal((await chatOf()).reason, allergy, "a lesser reason does not replace it")
    await act("take"); assert.equal((await chatOf()).reason, allergy); assert.equal((await list("mine")).chats.find(c => c.phone === ana)!.reason, allergy)
    // Hours later it is another conversation, with only its own warnings.
    await answer("Combinado"); w.state.clock = 3 * hour
    try { await w.say("tenho alergia a amendoim"); assert.equal((await chatOf()).state, "waiting"); assert.deepEqual(await warned(), [[allergy, "tenho alergia a amendoim"]]) } finally { w.state.clock = 0 }
    // Back to the present, in the same order.
    await db.waAudit.updateMany({ where: { createdAt: { gt: new Date() } }, data: { createdAt: new Date(Date.now() - 1000) } })
    await db.waMessage.updateMany({ where: { createdAt: { gt: new Date() } }, data: { createdAt: new Date() } })
    // Given back to the agent, it still counts for the order. With the order made, it is over.
    await act("resume"); assert.equal((await chatOf()).reason, ""); assert.equal((await warned()).length, 1)
    await w.say(codeOf(await w.say("um x-tudo pra retirar no pix"))); assert.equal((await w.orders()).length, 1); assert.deepEqual(await warned(), [])
    // Answered on the phone: in the list, and no screen rings for whoever holds the phone.
    await w.webhook(w.echo("Oi, pode falar")); const quiet = (await alertCounts()).waiting
    await w.say("vocês têm guaraná?"); assert.ok(await needs()); assert.equal((await alertCounts()).waiting, quiet)
  })

  await db.$transaction(tx => tx.waChat.findMany().then(rows => eraseChats(tx, rows.map(r => r.id))))
  const old = await chat("Esquecida Fictícia", 20 * hour, { state: "waiting", reason: "Cliente pediu atendimento humano", waitingSince: ago(20 * hour) })
  const older = await chat("Três Dias Fictício", 72 * hour, { state: "waiting", reason: "Reclamação", waitingSince: ago(72 * hour) })
  const approve = await chat("Aprovar Fictícia", 19 * hour); await outbound(approve.id, "approval", 19 * hour)
  const check = await chat("Conferir Fictício", 18 * hour); await outbound(check.id, "uncertain", 18 * hour); await outbound(check.id, "failed", 17 * hour)
  const muted = await chat("Fornecedor Fictício", 16 * hour, { state: "human", mutedAt: ago(hour) }); await outbound(muted.id, "uncertain", 16 * hour)
  const silent = await chat("Família Fictícia", 15 * hour, { state: "human", mutedAt: ago(hour) })
  const past = await chat("Falha Antiga", 50 * hour); await outbound(past.id, "failed", 50 * hour)
  // A refusal whose conversation was erased.
  await db.waChat.create({ data: { account: "account-1", phone: "+5511900009999", state: "waiting", withdrawnAt: ago(hour) } })
  // Hundreds of newer ones, several of them in the same moment.
  await db.$executeRaw`INSERT INTO "WaChat" (account, phone, name, state, assignee, "inboundAt", "createdAt") SELECT 'account-1', '+5521' || (980000000 + i), 'Cliente ' || i, 'agent', NULL, now() - (i / 3) * interval '1 minute', now() - interval '1 day' FROM generate_series(1, 400) i`
  await db.$executeRaw`INSERT INTO "WaMessage" ("chatId", key, origin, body, at, "createdAt", "handledAt") SELECT id, 'seed:' || id, 'customer', 'Oi', "inboundAt", "inboundAt", now() FROM "WaChat" WHERE name LIKE 'Cliente %'`

  await t.test("old conversations that need the team come first, however many are newer", async () => {
    const { chats, counts, next } = await list("needs")
    assert.deepEqual(chats.map(c => c.id), [older.id, old.id, approve.id, check.id, muted.id], "the longest wait first")
    assert.equal(next, null)
    assert.deepEqual(counts, { needs: 5, mine: 0, approval: 1, problems: 2, all: 407 })
    assert.equal(chats.find(c => c.id === check.id)!.problems, 2)
    for (const filter of ["needs", "approval", "problems", "mine", "all"] as const) assert.equal((await pages(filter)).length, counts[filter], filter)
    const first = await list("all"); assert.equal(first.chats.length, listPage); assert.ok(!first.chats.some(c => c.id === old.id))
    assert.equal((await list("all")).chats.find(c => c.id === silent.id), undefined)
  })

  await t.test("the next one waits longest, and is with nobody else", async () => {
    const next = async (filter: ChatFilter = "all") => (await list(filter)).upNext.map(c => c.id)
    assert.deepEqual(await next(), [older.id, old.id]); assert.deepEqual(await next("mine"), [older.id, old.id], "whatever is shown")
    // An allergy nobody answered goes ahead of who waits longer, and pages still follow one another.
    const { reason } = await db.waChat.findUniqueOrThrow({ where: { id: old.id } })
    await db.waChat.update({ where: { id: old.id }, data: { reason: "Alergia ou restrição alimentar" } }); assert.deepEqual((await next())[0], old.id)
    await db.waChat.update({ where: { id: old.id }, data: { reason } }); assert.deepEqual((await next())[0], older.id)
    await db.waChat.update({ where: { id: older.id }, data: { state: "human", assignee: "ana" } }); assert.deepEqual(await next(), [old.id, approve.id])
    await db.waChat.update({ where: { id: older.id }, data: { assignee: "gerente" } }); assert.deepEqual(await next(), [older.id, old.id], "one of theirs, not answered")
    await db.waChat.update({ where: { id: older.id }, data: { state: "waiting", assignee: null } })
    assert.ok(!(await next()).includes(muted.id))
  })

  await t.test("pages neither miss nor repeat a conversation, also while messages arrive", async () => {
    const ids = (await db.waChat.findMany({ where: { OR: [{ messages: { some: {} } }, { mutedAt: { not: null } }] }, select: { id: true } })).map(c => c.id).sort((a, b) => a - b)
    const once = await pages("all"); assert.deepEqual(once.toSorted((a, b) => a - b), ids)
    // A message moves a conversation to the top. The others stay where they were.
    const moved: number[] = [], still = await pages("all", async () => {
      const id = once[once.length - 1 - moved.length * 7]; moved.push(id)
      await db.waChat.update({ where: { id }, data: { inboundAt: new Date() } })
      await chat("Chegou agora " + moved.length, 0)
    })
    assert.equal(new Set(still).size, still.length)
    assert.deepEqual(once.filter(id => !still.includes(id) && !moved.includes(id)), [])
    const top = (await list("all")).chats.map(c => c.id); for (const id of moved) assert.ok(top.includes(id), "whoever moved is on the first page")
  })

  await t.test("a conversation outside the page opens by its id, and an erased one says so", async () => {
    assert.equal((await conversation(old.id, true))!.name, "Esquecida Fictícia")
    const gone = await chat("Some Fictícia", 30 * hour)
    await db.$transaction(tx => eraseChats(tx, [gone.id]))
    assert.equal(await conversation(gone.id, true), null)
    assert.ok(!(await pages("all")).includes(gone.id))
  })

  await t.test("search by name, phone and order number, in every conversation", async () => {
    const joao = await chat("João da Conceição", 60 * hour), accents = await chat("Lu 🍕 Açaí_100%", 61 * hour)
    for (const text of ["joao", "JOÃO", "  conceicao joão ", "Conceição"]) assert.deepEqual(await find(text), [joao.id], text)
    assert.deepEqual(await find("acai_100%"), [accents.id]); assert.deepEqual(await find("%"), [accents.id], "typed signs are only signs"); assert.deepEqual(await find("joao maria"), [])
    const digits = joao.phone.slice(3)
    for (const text of [digits, joao.phone, `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`, digits.slice(2, 7) + "-" + digits.slice(7), "+55 " + digits.slice(0, 2) + " " + digits.slice(2)]) assert.deepEqual(await find(text), [joao.id], text)
    // The order the agent made, by its number.
    await w.say(codeOf(await w.say("um x-tudo pra retirar no pix")))
    const [order] = await w.orders(), { id } = await w.chat()
    for (const text of ["#" + order.number, order.number]) assert.ok((await find(text)).includes(id), text)
    assert.deepEqual(await find("#" + order.number), [id], "with # it is only the order"); assert.deepEqual(await find("#99999999"), [])
    // Pages of a search too.
    const first = await list("all", { find: "cliente" }), second = await list("all", { find: "cliente", after: cursor(first.next!) })
    assert.equal(first.chats.length, listPage); assert.ok(!second.chats.some(c => first.chats.some(f => f.id === c.id)))
  })

  await t.test("the name in Clientes finds a chat only for whoever may see it, and never through a shared number", async () => {
    const own = await chat("Zé", 62 * hour), many = await chat("Portaria", 63 * hour), quiet = await chat("Atacado", 64 * hour, { state: "human", mutedAt: ago(hour) })
    const person = (name: string, phone: string, more = {}) => db.customer.create({ data: { name, searchName: name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase(), phone, addresses: [], actor: "gerente", ...more } })
    const jose = await person("José Fictício Araújo", "1190000" + "0301", { phones: { create: { phone: own.phone.slice(3) } } })
    await person("Marta Compartilha", many.phone.slice(3)); await person("Nilo Compartilha", many.phone.slice(3), { shared: true })
    await person("Olga Distribuidora", quiet.phone.slice(3))
    assert.deepEqual(await find("jose araujo"), [own.id]); assert.equal((await list("all", { find: "araújo" })).chats[0].customer, "José Fictício Araújo")
    assert.deepEqual(await find("araujo", false), [], "without orders.create nobody learns whose number it is")
    assert.deepEqual(await find("compartilha"), []); assert.deepEqual(await find("portaria"), [many.id]); assert.equal((await list("all", { find: "portaria" })).chats[0].customer, "")
    assert.deepEqual(await find("distribuidora"), []); assert.deepEqual((await list("all", { find: "atacado" })).chats.map(c => [c.id, c.muted, c.customer]), [[quiet.id, true, ""]])
    for (const change of [{ status: "archived" as const }, { status: "active" as const, anonymizedAt: new Date() }]) { await db.customer.update({ where: { id: jose.id }, data: change }); assert.deepEqual(await find("araujo"), []) }
  })

  await t.test("the routes check who asks and everything they send", async () => {
    const signIn = async (login: string, secret: string) => { const device = await enroll(); return { ...device, "x-staff-session": (await (await app.request("/api/session", { method: "POST", headers: device, body: JSON.stringify({ login, secret }) })).json()).token as string } }
    const boss = await signIn(manager.login, w.secret)
    const role = async (login: string, permissions: string[]) => {
      const made = await db.role.create({ data: { name: login, nameKey: login, permissions } })
      return signIn(login, (await (await app.request("/api/manager", { method: "POST", headers: boss, body: JSON.stringify({ action: "add", login, roleId: made.id }) }, { incoming: { socket: { remoteAddress: "127.0.0.1" } } })).json()).secret)
    }
    const looks = await role("olha", ["orders.view", "messaging.view"]), other = await role("outro", ["messaging.view"])
    const get = (query: string, headers: Record<string, string> = boss) => app.request("/api/whatsapp" + query, { headers }), search = (body: object, headers: Record<string, string> = boss) => app.request("/api/whatsapp/search", { method: "POST", headers, body: JSON.stringify(body) })
    for (const headers of [{}, other]) { assert.ok([401, 403].includes((await get("", headers)).status)); assert.ok([401, 403].includes((await search({ text: "ana" }, headers)).status)) }
    for (const query of ["?filter=x", "?filter=needs&filter=all&extra=1", "?after=1", "?after=1.0", "?after=1.99999999999", "?after=1'.2", "?limit=5000", "?text=ana"]) assert.equal((await get(query)).status, 400, query)
    for (const body of [{}, { text: "" }, { text: "  " }, { text: "a".repeat(81) }, { text: "a\0b" }, { text: "a", after: 1 }, { text: "a", filter: "all" }]) assert.equal((await search(body)).status, 400, JSON.stringify(body))
    const first = await (await get("?filter=all")).json() as WhatsappView, second = await (await get("?filter=all&after=" + first.next)).json() as WhatsappView
    assert.equal(first.chats.length + second.chats.length, 2 * listPage); assert.equal(first.counts.all, second.counts.all)
    assert.equal((await (await search({ text: "joao" })).json() as WhatsappView).chats.length, 1)
    assert.equal((await (await search({ text: "joao" }, looks)).json() as WhatsappView).chats[0].name, "João da Conceição")
    // Mine is of whoever asks.
    await db.waChat.update({ where: { id: old.id }, data: { state: "human", assignee: "olha" } })
    assert.deepEqual((await (await get("?filter=mine", looks)).json() as WhatsappView).chats.map(c => c.id), [old.id]); assert.equal((await (await get("?filter=mine")).json() as WhatsappView).counts.mine, 0)
    // As the review of corrections opens it.
    assert.equal((await (await get("/chat?id=" + older.id)).json() as ChatView).id, older.id); assert.equal((await get("/chat?id=2147483000")).status, 404)
  })

  await t.test("the alert of the other screens counts as the filters do, without a name", async () => {
    await db.waChat.update({ where: { id: old.id }, data: { state: "agent", assignee: null, waitingSince: null } })
    const { counts } = await list("needs"), alert = await alertCounts()
    assert.deepEqual(Object.keys(alert), ["needs", "waiting", "approvals", "problems"])
    assert.deepEqual([alert.needs, alert.approvals, alert.problems], [counts.needs, counts.approval, counts.problems])
    await db.waChat.update({ where: { id: old.id }, data: { state: "waiting", assignee: null } })
    assert.equal((await alertCounts()).waiting, alert.waiting + 1, "of the last 24 hours only: the one of three days is in the list")
  })

  await t.test("a waiting chat with an approval and a failed send counts once in the bar", async () => {
    const before = await alertCounts()
    const both = await chat("Bia", minute, { state: "waiting" })
    await outbound(both.id, "approval", minute)
    await outbound(both.id, "failed", minute)
    const after = await alertCounts()
    assert.deepEqual(after, { needs: before.needs + 1, waiting: before.waiting + 1, approvals: before.approvals + 1, problems: before.problems + 1 })
    assert.equal(after.needs, (await list("needs")).counts.needs)
  })
})
