import assert from "node:assert/strict"
import test from "node:test"
import { db } from "../server/db.ts"
import { createApp } from "../server/http/app.ts"
import { correct } from "../server/messaging/live/correct.ts"
import { command, eraseChats, forgetConversations } from "../server/messaging/live/inbox.ts"
import { closeDays, correction, examples, performance, reviewCorrection } from "../server/messaging/live/performance.ts"
import { personal } from "../server/messaging/live/replay.ts"
import { causeOf, culprit, personalIn, readLearned } from "../scripts/learnedFile.ts"
import { converse, learnedTalks } from "./whatsapp-quality-tools.ts"
import { conversation } from "../server/messaging/live/view.ts"
import type { ExampleFile } from "../src/whatsapp/examples.ts"
import { fixedList } from "../src/whatsapp/fixedList.ts"
import { differences, ranking } from "../src/whatsapp/corrections.ts"
import { currentMenu, resolveIngredients } from "../server/menu.ts"
import { initialChoices } from "../src/recipes.ts"
import { kindOf, middle, sumFigures, sumMore, type Performance, type WhatsappOrder } from "../src/whatsapp/model.ts"
import { audit, enroll, isolated, manager } from "./operations.ts"
import { ana, codeOf, item, rui, world } from "./whatsapp-live-tools.ts"

test("the agent's figures and what the team corrected", { skip: !isolated }, async t => {
  t.after(() => db.$disconnect())
  const w = await world({ WA_LIVE_PHONES: "todos" }), app = createApp({ demo: false, tls: true, checkDatabase: async () => {} }), by = { ...audit, assign: true }
  const totals = async () => sumFigures((await performance(7)).days)
  const saved = () => db.waCorrection.findMany({ orderBy: { id: "asc" } })
  const last = async () => (await correction((await performance(7)).corrections[0].id))!
  /** What the editor sends back, changed by the team. */
  const edited = async (phone: string, send: WhatsappOrder["send"], change: (order: WhatsappOrder) => void = () => {}) => {
    const { id } = await w.chat(phone), view = (await conversation(id))!, body: WhatsappOrder = { ...structuredClone(view.draft), chatId: id, version: view.version, send }
    change(body)
    return correct(body, by, w.config)
  }
  const take = async (phone: string) => { const { id, version } = await w.chat(phone); await command({ action: "take", chatId: id, version }, { actor: audit.actor, assign: true }, w.config) }
  const again = async (phone: string) => { const { id } = await w.chat(phone); await db.waChat.update({ where: { id }, data: { state: "agent", assignee: null, reason: "" } }); await db.order.updateMany({ where: { waQuote: { chatId: id } }, data: { status: "completed" } }) }
  w.state.script = (_, at) => ({ edits: [item(at("X-tudo"))], type: "Pickup", payment: 2 })

  await t.test("an order the agent closed alone, and a customer handed over", async () => {
    assert.match(await w.say(codeOf(await w.say("um x-tudo pra retirar no pix"))), /Pedido confirmado/)
    await w.say("tenho alergia a leite", rui)
    await w.say("alergia a ovo também", rui)
    const sum = await totals()
    assert.deepEqual([sum.chats, sum.orders, sum.alone, sum.corrected, sum.canceled], [2, 1, 1, 0, 0])
    assert.deepEqual(sum.handoffs, { "Alergia ou restrição alimentar": 1 }, "once for each conversation")
    assert.equal(sum.calls, 1); assert.ok(sum.microUsd > 0)
    assert.equal(sum.replies.reduce((a, b) => a + b, 0), 2, "the summary and the handover"); assert.equal(sum.replies.at(-1), 0)
  })

  await t.test("several drafts are one correction, against what the agent wrote", async () => {
    await again(ana); await again(rui)
    await w.say("um x-tudo pra retirar no pix", rui)
    await take(rui)
    await edited(rui, "draft", o => { o.lines[0].quantity = 2 })
    assert.equal((await performance(7)).corrections.length, 0, "a draft is not one yet")
    assert.equal(await correction((await saved())[0].id), null)
    await edited(rui, "draft", o => { o.lines[0].changes = { "-Cebola crua": "remove" }; o.name = "Rui Fictício" })
    await edited(rui, "customer")
    const row = await last()
    assert.equal((await performance(7)).corrections.length, 1)
    assert.deepEqual([row.before.type, row.before.method, row.before.lines.map(l => [l.name, l.quantity])], ["Pickup", "Pix", [["X-tudo", 1]]])
    assert.deepEqual(differences(row.before, row.after), [{ aspect: "quantity", subject: "X-tudo", was: "1×", now: "2×" }, { aspect: "parts", subject: "X-tudo", was: "", now: "sem cebola crua" }])
    // Where it came from, read from the conversation and never kept with the correction.
    assert.deepEqual([row.source?.sure, row.source?.said.map(m => m.text)], [true, ["um x-tudo pra retirar no pix"]]); assert.match(row.source!.reply!, /X-tudo/)
    assert.doesNotMatch(JSON.stringify(await saved()), /pra retirar/)
    assert.deepEqual(row.changed, ["items", "name"]); assert.equal(row.sent, "customer")
    assert.doesNotMatch(JSON.stringify(await saved()), /Rui|Fict|5511900/, "nothing of the customer is kept with it")
    // Somebody of the team was in the conversation, so the order is not the agent's alone.
    const { id } = await w.chat(rui), quote = await db.waQuote.findFirstOrThrow({ where: { chatId: id, state: "open" } })
    assert.match(await w.say(`[Confirmar pedido](ok:${quote.id})`, rui), /Pedido confirmado/)
    const sum = await totals()
    assert.deepEqual([sum.orders, sum.alone, sum.corrected], [2, 1, 1])
    assert.ok(!Object.keys(sum.handoffs).some(r => /equipe/.test(r)), "taking over is no handoff")
  })

  await t.test("sent as it was, put together from nothing or thrown away, there is no correction", async () => {
    await again(ana)
    await w.say("um x-tudo pra retirar no pix")
    await edited(ana, "customer")
    await take(ana)
    await edited(ana, "draft", o => { o.lines[0].quantity = 3 })
    const chat = await w.chat()
    await command({ action: "discardDraft", chatId: chat.id, version: chat.version }, { actor: audit.actor, assign: true }, w.config)
    assert.equal((await saved()).length, 1)
    const product = (await db.menuRevision.findFirstOrThrow({ orderBy: { version: "desc" } })).items as { id: string; name: string }[]
    await edited(ana, "kitchen", o => { o.lines = [{ id: "l1", productId: product.find(p => p.name === "X-tudo")!.id, name: "X-tudo", quantity: 1, changes: {} }]; o.type = "Pickup"; o.method = "pix" })
    assert.equal((await saved()).length, 1)
  })

  await t.test("the message that led to each mistake, and the usual options written out are no correction", async () => {
    await db.waCorrection.updateMany({ data: { createdAt: new Date(Date.now() - 1000) } })
    const started = new Date(), script = w.state.script, before = (await saved()).length
    // As on the restaurant's menu: a meat counted by burger, with one that comes when nobody asks.
    await db.$transaction(async tx => {
      const { items, version } = await currentMenu(tx), { linkId: _, ...plain } = items.find(i => i.name === "Cachorro quente (20cm)")!.groups[0], meat = (id: string, label: string) => ({ ...plain.options[0], id, label, price: 0, parts: [] })
      await tx.menuRevision.create({ data: { version: version + 1, items: await resolveIngredients(tx, items.map(i => i.name === "X-tudo" ? { ...i, groups: [{ ...plain, label: "Carne", min: 1, max: 4, defaultLabel: "Hambúrguer", extraPrice: 6, options: [meat("meat-1", "Hambúrguer"), meat("meat-2", "Hambúrguer de frango")] }] } : i)) } })
    })
    await again(ana)
    w.state.script = (_, at) => ({ edits: [item(at("X-tudo"))] })
    await w.say("me ve um x-tudo"); await w.say("retirada"); await w.say("pix")
    // The editor writes the usual options out, where the agent leaves them unsaid.
    const { items } = await currentMenu(), product = items.find(p => p.name === "X-tudo")!, usual = initialChoices(product, items)
    assert.ok(Object.keys(usual).some(k => k.startsWith("#")), "the burger has options counted by unit")
    await take(ana); await edited(ana, "customer", o => { o.lines[0].changes = { ...usual } })
    assert.equal((await saved()).length, before)
    await take(ana); await edited(ana, "customer", o => { o.type = "Pickup"; o.method = "cash" })
    assert.deepEqual([(await last()).changed, (await last()).source?.said.map(m => m.text)], [["method"], ["pix"]], "not the message of the item")
    await db.waCorrection.deleteMany({ where: { id: (await last()).id } })
    const key = Object.keys(usual).find(k => k.startsWith("#"))!, option = product.groups.flatMap(g => g.options).find(o => "#" + o.id !== key && product.groups.some(g => g.options.includes(o) && g.options.some(x => "#" + x.id === key)))!
    await take(ana); await edited(ana, "customer", o => { o.lines[0].changes = { ["#" + option.id]: usual[key] } })
    // The strip of the open chat names it too.
    assert.deepEqual((await conversation((await w.chat()).id, false))!.cart, ["1× X-tudo · " + option.label])
    // The whole order as an example, one message in each line, and the meats by name in the file.
    assert.deepEqual((await last()).source?.talk.split("\n").filter(l => !l.startsWith("Atendente: ")), ["me ve um x-tudo", "retirada", "pix"]); assert.match((await last()).source!.talk, /^me ve um x-tudo\nAtendente: É para entrega ou retirada\?/)
    await reviewCorrection({ id: (await last()).id, verdict: "agent", example: "me ve um x-tudo" }, "gerente")
    assert.deepEqual((await examples()).examples.find(e => e.say[0] === "me ve um x-tudo")?.order.lines[0].changes, { ["#Carne: " + option.label]: usual[key] })
    const chatId = (await w.chat()).id, told = async (...bodies: [string, object?][]) => { await db.waMessage.deleteMany({ where: { chatId, createdAt: { gte: started } } }); for (const [body, more] of bodies) await db.waMessage.create({ data: { chatId, key: crypto.randomUUID(), origin: "customer", body, at: new Date(), createdAt: started, ...more } }); return (await last()).source!.talk }
    await db.waCorrection.update({ where: { id: (await last()).id }, data: { causes: [] } })
    const quotes = await db.waQuote.count({ where: { chatId } }); assert.ok(quotes)
    await db.waChat.update({ where: { id: chatId }, data: { cart: { lines: [], name: "Joana", address: { street: "Rua das Acácias", number: "9", complement: "", district: "", reference: "", city: "" } } } })
    const talk = await told(["um x-tudo, sou a Joana"], ["entrega na rua das palmeiras, 30"], ["acácias 9", { draft: { lines: [], type: null, method: null, changed: ["address"] } }], ["meu numero é 11 90000-0201 ou a@b.com"], ["Pix", { choice: "pay:pix" }], ["Sim, pode anotar", { choice: "ai:yes" }], ["Localização", { kind: "location" }])
    assert.deepEqual(talk.split("\n"), ["um x-tudo, sou a Teste", "entrega na Rua Teste , 30", "Rua Teste 12, Centro", "meu numero é ou", "[Pix]"]); assert.equal(personal(talk, null), false)
    await told(["me ve um x-tudo", { handledAt: new Date() }])
    const first = await db.waMessage.findFirstOrThrow({ where: { chatId, createdAt: started } }); await db.waCorrection.update({ where: { id: (await last()).id }, data: { causes: [first.id] } })
    const row = await last(), [change] = differences(row.before, row.after)
    assert.ok(change.now.includes(option.label), "counted options are named: " + change.now); assert.doesNotMatch(JSON.stringify([row.before, row.after]), /#/)
    assert.deepEqual([row.source?.sure, row.source?.said.map(m => m.text)], [true, ["me ve um x-tudo"]])
    // One from before this was recorded only has what came before it.
    await db.waCorrection.update({ where: { id: row.id }, data: { causes: [] } })
    const old = (await last()).source!; assert.equal(old.sure, false); assert.ok(old.said.some(m => m.text === "me ve um x-tudo"))
    await db.waCorrection.deleteMany({ where: { id: row.id } })
    await command({ action: "take", chatId: (await w.chat()).id, version: (await w.chat()).version }, { actor: audit.actor, assign: true }, w.config)
    await command({ action: "discardDraft", chatId: (await w.chat()).id, version: (await w.chat()).version }, { actor: audit.actor, assign: true }, w.config)
    await db.waQuote.updateMany({ where: { state: "open" }, data: { state: "void" } })
    // The figures after this count its questions otherwise.
    await db.waOutbound.deleteMany({ where: { chatId: (await w.chat()).id, createdAt: { gte: started } } })
    w.state.script = script
  })

  await t.test("an example is played again exactly as it went, with what the model answered then", async () => {
    await db.waCorrection.updateMany({ data: { createdAt: new Date(Date.now() - 1000) } })
    const started = new Date(), script = w.state.script, kept = (await db.waCorrection.findMany({ select: { id: true } })).map(r => r.id)
    await again(ana)
    // What the test before left in this conversation.
    await db.waMessage.deleteMany({ where: { chatId: (await w.chat()).id } })
    w.state.script = (_, at) => ({ edits: [item(at("X-tudo"))], address: { street: "Rua das Acácias", number: "9", complement: null, district: null, reference: null }, name: "Joana" })
    await w.say("opa bora naquele x-tudo hoje"); await w.say("retirada"); await w.say("pix")
    await take(ana); await edited(ana, "customer", o => { o.lines[0].quantity = 2 })
    const row = await last(), talk = row.source!.talk, first = await db.waMessage.findFirstOrThrow({ where: { chatId: (await w.chat()).id, createdAt: { gte: started } }, orderBy: { id: "asc" } })
    // Neither is kept, whatever the model wrote.
    assert.ok(first.trace); assert.doesNotMatch(JSON.stringify(first.trace), /Ac[áa]cias|Joana/); assert.match(JSON.stringify(first.trace), /X-tudo/)
    await reviewCorrection({ id: row.id, verdict: "agent", kind: "quantity", example: talk }, "gerente")
    const raw = JSON.parse(JSON.stringify(await examples())), { file, problems } = readLearned(raw), one = file.examples.find(e => e.id === row.id)!
    assert.deepEqual(problems, []); assert.deepEqual(one.say, ["opa bora naquele x-tudo hoje", "retirada", "pix"]); assert.deepEqual(personalIn(one), [])
    assert.ok(one.from!.version && one.from!.menu && one.from!.pay.includes("Pix")); assert.equal(file.revision, one.from!.menu)
    const [step] = one.steps!, form = step.model![0]
    assert.ok(!("failed" in form)); assert.deepEqual([form.edits[0].product, form.name, form.address?.street], ["X-tudo", "Fulano", "Rua Teste"])
    assert.match(step.reply!, /entrega ou retirada/i); assert.equal(step.order?.lines[0].quantity, 1)
    assert.deepEqual([culprit(one)?.at, causeOf(one, file.menu)], [0, "model"])
    // Right away, without the real model: it still makes the mistake, and what it wrote then comes out the same.
    const { items } = await currentMenu(), methods = await db.paymentMethod.findMany({ select: { id: true, name: true } }), play = async (e: typeof one) => { const { talks: [again_] } = learnedTalks([e], items, methods); return converse(w, again_) }
    const wrong = await play(one), same = await play({ ...one, order: one.was })
    assert.match(wrong.wrong.join(), /itens/); assert.deepEqual(same.wrong, []); assert.equal(same.turns.reduce((n, x) => n + x.missing, 0), 0)
    // In the middle of an order, what was there comes first.
    const middle = await play({ ...one, say: one.say.slice(1), start: one.steps![0].order, steps: one.steps!.slice(1), order: one.was })
    assert.deepEqual(middle.wrong, [])
    // What the manager wrote instead has only its words, and the conversation may be gone.
    await reviewCorrection({ id: row.id, verdict: "agent", kind: "quantity", example: "dois sucos de uva gelados" }, "gerente"); assert.equal((await examples()).examples.find(e => e.id === row.id)!.steps, undefined)
    await reviewCorrection({ id: row.id, verdict: "agent", kind: "quantity", example: talk }, "gerente"); await db.waCorrection.update({ where: { id: row.id }, data: { chatId: null } })
    await reviewCorrection({ id: row.id, verdict: "agent", kind: "product", example: talk }, "gerente"); assert.equal((await examples()).examples.find(e => e.id === row.id)!.steps?.length, 3)
    await reviewCorrection({ id: row.id, verdict: "customer", example: "" }, "gerente"); assert.equal((await db.waCorrection.findUniqueOrThrow({ where: { id: row.id } })).replay, null)
    await db.waCorrection.deleteMany({ where: { id: { notIn: kept } } })
    await take(ana)
    const chat = await w.chat()
    await command({ action: "discardDraft", chatId: chat.id, version: chat.version }, { actor: audit.actor, assign: true }, w.config)
    await db.waQuote.updateMany({ where: { state: "open" }, data: { state: "void" } })
    await db.waOutbound.deleteMany({ where: { createdAt: { gte: started } } })
    await db.waChat.deleteMany({ where: { phone: { startsWith: "+55119700" } } })
    w.state.script = script
  })

  await t.test("only whoever controls the agent sees and reviews, and an example names nobody", async () => {
    const device = await enroll(), signed = await (await app.request("/api/session", { method: "POST", headers: device, body: JSON.stringify({ login: manager.login, secret: w.secret }) })).json(), boss = { ...device, "x-staff-session": signed.token as string }
    const role = await db.role.create({ data: { name: "responde", nameKey: "responde", permissions: ["orders.view", "messaging.view", "messaging.reply"] } })
    const { secret } = await (await app.request("/api/manager", { method: "POST", headers: boss, body: JSON.stringify({ action: "add", login: "responde", roleId: role.id }) }, { incoming: { socket: { remoteAddress: "127.0.0.1" } } })).json()
    const phone = await enroll(), other = { ...phone, "x-staff-session": (await (await app.request("/api/session", { method: "POST", headers: phone, body: JSON.stringify({ login: "responde", secret }) })).json()).token as string }
    const get = (path: string, headers: Record<string, string>) => app.request("/api/whatsapp/" + path, { headers }), review = (body: object, headers: Record<string, string> = boss) => app.request("/api/whatsapp/correction", { method: "POST", headers, body: JSON.stringify(body) })
    const [{ id, chatId }] = await saved()
    for (const path of ["performance?days=7", "correction?id=" + id, "examples"]) assert.equal((await get(path, other)).status, 403)
    for (const query of ["", "id=0", "id=1.1", "id=" + id + "&chatId=1"]) assert.equal((await get("correction?" + query, boss)).status, 400)
    assert.equal((await get("correction?id=999999", boss)).status, 404)
    assert.deepEqual(await (await get("correction?id=" + id, boss)).json(), await correction(id))
    assert.equal((await review({ id, verdict: "agent", example: "" }, other)).status, 403)
    assert.equal((await get("performance?days=5000", boss)).status, 400)
    assert.equal(((await (await get("performance?days=30", boss)).json()) as Performance).days.length >= 1, true)
    await db.waChat.update({ where: { id: chatId! }, data: { name: "Rui Fictício", cart: { lines: [], address: { street: "Rua das Acácias", number: "9", complement: "", district: "", reference: "", city: "" } } } })
    for (const example of ["sou o Rui, quero dois x-tudo", "dois x-tudo, me liga 11 90000-0202", "dois x-tudo na rua das palmeiras 3", "entrega nas acacias", "manda em rui@exemplo.com"]) assert.match((await (await review({ id, verdict: "agent", example })).json()).error, /Tire nome, telefone/, example)
    assert.equal(personal("dois x-tudo sem cebola pra entregar na Rua Teste 12 Centro, troco pra 100", null), false)
    assert.equal((await review({ id, verdict: "agent", example: "dois x-tudo sem cebola" })).status, 200)
    assert.deepEqual(((await (await get("examples", boss)).json()) as ExampleFile).examples.map(e => ({ ...e, at: !!e.at })), [{ id, at: true, kind: "quantity", marked: false, say: ["dois x-tudo sem cebola"], order: { lines: [{ name: "X-tudo", quantity: 2, changes: { "-Cebola crua": "remove" } }], type: "Pickup", method: "Pix" }, was: { lines: [{ name: "X-tudo", quantity: 1, changes: {} }], type: "Pickup", method: "Pix" } }])
    // Downloaded once, it is no longer new until its review changes. Reading the file alone marks nothing.
    const post = (path: string, body: object, headers = boss) => app.request("/api/whatsapp/" + path, { method: "POST", headers, body: JSON.stringify(body) }, { incoming: { socket: { remoteAddress: "127.0.0.1" } } }), fresh = async () => ((await (await get("examples?only=new", boss)).json()) as ExampleFile).examples.map(e => e.id)
    assert.deepEqual([await fresh(), (await performance(7)).fresh], [[id], 1])
    assert.equal((await post("examples", { taken: [id] }, other)).status, 403); assert.equal((await post("examples", { taken: [] })).status, 400); assert.equal((await get("examples?only=old", boss)).status, 400)
    assert.deepEqual(await fresh(), [id]); assert.equal((await post("examples", { taken: [id] })).status, 200)
    assert.deepEqual([await fresh(), (await performance(7)).fresh, (await performance(7)).examples, (await examples()).examples.length], [[], 0, 1, 1])
    assert.equal((await review({ id, verdict: "agent", kind: "quantity", example: "dois x-tudo sem cebola" })).status, 200); assert.deepEqual(await fresh(), [], "the same review again")
    assert.equal((await review({ id, verdict: "agent", kind: "quantity", example: "dois x-tudo sem cebola crua" })).status, 200); assert.deepEqual(await fresh(), [id])
    // Fixed by this version, unless it was made after that.
    const { sentAt } = await db.waCorrection.findUniqueOrThrow({ where: { id } }), was = fixedList[id]; fixedList[id] = ["9.9.9", new Date(+sentAt! + 1).toISOString()]
    assert.deepEqual([await fresh(), (await performance(7)).corrections.find(c => c.id === id)?.fixed, (await examples()).examples.length], [[], "9.9.9", 1])
    fixedList[id] = ["9.9.9", sentAt!.toISOString()]; assert.deepEqual([await fresh(), (await performance(7)).corrections.find(c => c.id === id)?.fixed], [[id], undefined])
    if (was) fixedList[id] = was; else delete fixedList[id]
    // Another answer takes the example away.
    assert.equal((await review({ id, verdict: "customer", example: "dois x-tudo" })).status, 200)
    assert.deepEqual(await examples(), { menu: [], examples: [] })
    // A kind the manager chose, and otherwise the first guess. A question for nothing leaves no order to test.
    const kinds = async () => (await performance(7)).corrections.map(c => [c.sent, c.verdict, c.kind])
    assert.equal((await review({ id, verdict: "agent", kind: "removal", example: "dois x-tudo sem cebola" })).status, 200); assert.deepEqual(await kinds(), [["customer", "agent", "removal"]])
    assert.equal((await review({ id, verdict: "agent", kind: "question", example: "dois x-tudo\nsem cebola" })).status, 200); assert.deepEqual((await examples()).examples.map(e => [e.kind, e.say]), [["question", ["dois x-tudo", "sem cebola"]]])
    assert.equal((await review({ id, verdict: "agent", example: "dois x-tudo\nsou o Rui" })).status, 409); assert.equal((await review({ id, verdict: "agent", example: "dois\u0007" })).status, 400)
    assert.equal((await review({ id, verdict: "agent", kind: "inventado", example: "" })).status, 400)
    assert.equal((await review({ id, verdict: "customer", example: "" })).status, 200); assert.deepEqual(await kinds(), [["customer", "customer", "quantity"]])
    const mark = (body: object, headers: Record<string, string> = boss) => app.request("/api/whatsapp/mistake", { method: "POST", headers, body: JSON.stringify(body) }), corrected = (await totals()).corrected
    assert.equal((await mark({ chatId, kind: "handoff", example: "" }, other)).status, 403)
    assert.equal((await mark({ chatId, kind: "handoff", example: "sou o Rui" })).status, 409)
    assert.equal((await mark({ chatId, kind: "handoff", example: "" })).status, 200); assert.equal((await mark({ chatId, kind: "handoff", example: "" })).status, 409, "said twice is one")
    assert.deepEqual((await kinds())[0], ["marked", "agent", "handoff"]); assert.equal((await totals()).corrected, corrected, "nobody changed an order"); assert.deepEqual(await examples(), { menu: [], examples: [] })
    await db.waCorrection.deleteMany({ where: { sent: "marked" } })
    assert.equal((await review({ id: 999_999, verdict: "other", example: "" })).status, 409)
  })

  await t.test("the whole period counts, even beyond 200 and at São Paulo midnight", async () => {
    const day = 86_400_000, report = await performance(7), start = Date.parse(report.days.at(-1)!.day + "T03:00:00Z") - 6 * day
    const order = { lines: [], type: null, method: null }, base = { actor: "teste-periodo", sent: "customer", changed: ["type"], before: order, after: { ...order, type: "Pickup" } }
    const old = await db.waCorrection.create({ data: { ...base, sentAt: new Date(start - 84 * day) } })
    await db.waCorrection.createMany({ data: [
      { ...base, sentAt: new Date(start - 1), verdict: "agent", kind: "type", example: "para retirar" },
      { ...base, sentAt: new Date(start) },
      ...Array.from({ length: 205 }, () => ({ ...base, sentAt: new Date(start + 1), verdict: "agent", kind: "type" })),
    ] })
    try {
      const week = await performance(7), month = await performance(30)
      assert.equal(await correction(old.id), null)
      assert.equal((await performance(90)).corrections.length, month.corrections.length)
      assert.equal(week.corrections.length, report.corrections.length + 206)
      assert.equal(week.corrections.filter(r => r.verdict === "customer").length, 1)
      const pending = week.corrections.filter(r => !r.verdict)
      assert.equal(pending.length, 1)
      assert.equal((await correction(pending[0].id))!.at, new Date(start).toISOString())
      assert.deepEqual(ranking(week.corrections).map(r => [r.subject, r.rows.length]), [["Nada → Retirada", 205]])
      assert.equal(ranking(month.corrections)[0].rows.length, 206)
      assert.equal(week.examples, 1, "the download includes all periods")
      assert.doesNotMatch(JSON.stringify(month.corrections), /source|before|after|example|chatId|actor|para retirar/)
    } finally { await db.waCorrection.deleteMany({ where: { actor: base.actor } }) }
  })

  await t.test("questions, waits and unconfirmed summaries are counted from what happened", async () => {
    const more = async () => sumMore((await performance(7)).days)!, before = await more()
    assert.equal(before.orders, (await totals()).orders); assert.ok(before.replySeconds >= 0)
    assert.equal(before.teamWaits.reduce((a, b) => a + b, 0) + before.untouched, 1, "two allergy messages of one customer are one wait")
    await again(ana)
    const script = w.state.script
    w.state.script = (_, at) => ({ edits: [item(at("X-tudo"))] })
    await w.say("um x-tudo"); await w.say("retirada")
    const summary = await w.say("pix")
    assert.equal((await more()).questions, before.questions, "no order yet")
    await db.waQuote.updateMany({ where: { state: "open" }, data: { expiresAt: new Date(Date.now() - 1000) } })
    assert.equal((await more()).unconfirmed, before.unconfirmed + 1)
    await w.say(codeOf(await w.say(codeOf(summary))))
    const after = await more(); assert.equal(after.unconfirmed, before.unconfirmed, "it became an order"); assert.equal(after.questions, before.questions + 2, "how it goes and how it is paid")
    w.state.script = script
    assert.deepEqual([middle([0, 0]), middle([3, 1, 1]), middle([1, 1, 4])], [null, 0, 2])
    const line = (name: string, quantity = 1, changes = {}) => ({ name, quantity, changes }), order = (...lines: ReturnType<typeof line>[]) => ({ lines, type: null, method: null })
    for (const [a, b, kind] of [[order(line("A")), order(line("B")), "product"], [order(line("A")), order(line("A", 2)), "quantity"], [order(line("A")), order(line("A", 1, { "-X": "remove" })), "removal"], [order(line("A")), order(line("A", 1, { "+X": "1" })), "detail"], [order(line("P", 1, { "1ª metade": "a" })), order(line("P", 1, { "1ª metade": "b" })), "pizza"]] as const) assert.equal(kindOf(a, b, ["items"]), kind)
    assert.equal(kindOf(order(), order(), ["address"]), "address")
  })

  await t.test("a day that ended keeps its figures when the conversations go", async () => {
    const day = 86_400_000, before = await totals()
    for (const table of ["WaMessage", "WaOutbound", "WaAudit", "WaUsage"]) await db.$executeRawUnsafe(`UPDATE "${table}" SET "createdAt" = "createdAt" - interval '2 days'${table === "WaOutbound" ? `, "firstTryAt" = "firstTryAt" - interval '2 days'` : ""}`)
    await db.$executeRaw`UPDATE "Order" SET "createdAt" = "createdAt" - interval '2 days' WHERE id IN (SELECT "orderId" FROM "WaQuote")`
    await db.$executeRaw`UPDATE "WaCorrection" SET "sentAt" = "sentAt" - interval '2 days'`
    await Promise.all([closeDays(), closeDays()])
    assert.equal(await db.waDay.count(), 2, "the day itself and yesterday, once each")
    const ids = (await db.waChat.findMany({ select: { id: true } })).map(c => c.id)
    await db.$transaction(tx => eraseChats(tx, ids))
    await forgetConversations(1)
    assert.equal(await db.waMessage.count(), 0)
    assert.deepEqual(await totals(), before)
    const { corrections, days } = await performance(7)
    const detail = (await correction(corrections[0].id))!
    assert.equal(detail.chatId, null); assert.equal(detail.source, null, "its words went with the conversation"); assert.equal(days.at(-1)!.chats, 0)
    // A year later it teaches nothing.
    await closeDays(Date.now() + 370 * day)
    assert.equal(await db.waCorrection.count(), 0)
  })
})
