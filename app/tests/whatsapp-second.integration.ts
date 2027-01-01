import assert from "node:assert/strict"
import test from "node:test"
import { publishAreas } from "../server/areas.ts"
import { db } from "../server/db.ts"
import { currentMenu } from "../server/menu.ts"
import { command, handoffReason } from "../server/messaging/live/inbox.ts"
import { conversation } from "../server/messaging/live/view.ts"
import { another, written } from "../server/messaging/live/second.ts"
import { halfKeys } from "../src/recipes.ts"
import { menuItems } from "../src/catalog.ts"
import { audit, isolated } from "./operations.ts"
import { ana, button, codeOf, item, world } from "./whatsapp-live-tools.ts"

const read = (...items: [name: string, quantity?: number, without?: string[], extras?: string[]][]) => ({ items: items.map(([product, quantity = 1, without = [], extras = []]) => ({ product, quantity, without, choices: [], extras: extras.map(extra => ({ extra, half: "both" })) })) })

test("the whole conversation is read again before the summary", { timeout: 120_000 }, async t => {
  assert.ok(isolated)
  t.after(() => db.$disconnect())
  const w = await world(), { state } = w, deps = w.deps
  deps.second = true
  await publishAreas({ version: 0, feeCents: 500, minutes: 30, areas: [] }, audit)
  const fresh = async () => { await db.waQuote.deleteMany(); await db.waOutbound.deleteMany(); await db.waMessage.deleteMany(); await db.waChat.deleteMany(); state.seconds = 0; state.bodies.length = 0 }
  const lines = async () => ((await w.chat()).cart as { lines: { name: string; quantity: number; changes: Record<string, string> }[] }).lines.map(l => [l.quantity, l.name, ...Object.keys(l.changes)].join(" "))
  const products = (await currentMenu()).items, extraOf = (name: string, extra: string) => products.find(p => p.name === name)!.extras.findIndex(e => e.label === extra) + 1
  /** An order in one message, so that the summary would be the next thing. */
  const order = async (text: string, name: string, quantity = 1, more = {}) => { state.script = (_, at) => ({ edits: [item(at(name), { quantity, ...more })], type: "Pickup" }); await w.say(text); return w.say("pix") }

  await t.test("the same order twice goes straight to the summary, and is not read again", async () => {
    state.second = () => read(["X-tudo", 2])
    assert.match(await order("dois x-tudo, vou retirar", "X-tudo", 2), /Confira o seu pedido/)
    assert.equal(state.seconds, 1)
    assert.match(await w.say("no débito"), /Confira o seu pedido/)
    assert.equal(state.seconds, 1, "nothing in the order changed")
  })
  await t.test("two different orders are both shown, and only the customer says which", async () => {
    await fresh()
    state.second = () => read(["X-tudo"], ["X-tudo", 1, ["Ovo"]])
    const asked = await order("dois x-tudo, um sem ovo, vou retirar", "X-tudo", 2)
    assert.match(asked, /qual é o seu pedido\?/); assert.match(asked, /\*Opção 1\*\n• 2× X-tudo/); assert.match(asked, /\*Opção 2\*\n• 1× X-tudo\n• 1× X-tudo · sem ovo/)
    assert.doesNotMatch(asked, /Confirmar pedido|R\$/); assert.equal(await db.waQuote.count({ where: { state: "open" } }), 0, "nothing to confirm meanwhile")
    const summary = await w.say(button(asked, "Opção 2"))
    assert.match(summary, /Confira o seu pedido/); assert.deepEqual(await lines(), ["1 X-tudo", "1 X-tudo -Ovo"]); assert.equal(state.seconds, 1, "what they chose is settled")
    // The button of an older question decides nothing, and the summary comes again.
    const again = await w.say(button(asked, "Opção 1")); assert.deepEqual(await lines(), ["1 X-tudo", "1 X-tudo -Ovo"])
    await w.say(codeOf(again))
    assert.equal((await w.orders()).length, 1)
  })
  await t.test("two pizzas with a flavour each, read as one item, are the order there is", async () => {
    const products = (await currentMenu()).items, pizza = products.find(p => p.name === "Pizza Média 30cm")!, g = pizza.groups.find(x => x.halves)!, line = (flavour: string) => ({ id: flavour, productId: pizza.id, name: pizza.name, quantity: 1, changes: { ...Object.fromEntries(halfKeys.map(k => [k, flavour])) } })
    const both = { product: pizza.name, quantity: 2, without: [], extras: [], choices: ["Presunto", "Portuguesa"].map(option => ({ group: g.label, option, quantity: 1, half: "both" as const })) }, said = [{ from: "customer" as const, text: "duas pizzas médias, uma de presunto e outra de portuguesa" }]
    assert.equal(another([line("Presunto"), line("Portuguesa")], { items: [both] }, products, said), "same")
    assert.equal(another([{ ...line("Presunto"), quantity: 2 }], { items: [both] }, products, said)?.length, 2)
  })
  await t.test("the choice may be written, and neither may be right", async () => {
    await fresh(); await db.order.updateMany({ data: { status: "completed" } })
    state.second = () => read(["X-tudo", 1, [], ["Cheddar"]])
    await order("um x-tudo, retirada", "X-tudo"); assert.match(await w.say("a primeira"), /Confira o seu pedido/); assert.deepEqual(await lines(), ["1 X-tudo"])
    await fresh()
    const asked = await order("um x-tudo, retirada", "X-tudo")
    assert.match(await w.say(button(asked, "Nenhuma das duas")), /O que você quer mudar/); assert.deepEqual(await lines(), ["1 X-tudo"])
  })
  /** The summary nobody read twice, which the customer has not received. */
  const waiting = async (sent: string) => { assert.doesNotMatch(sent, /Confira o seu pedido/); const row = await db.waOutbound.findFirstOrThrow({ where: { state: "approval" }, orderBy: { id: "desc" } }); assert.match(row.body, /Confira o seu pedido/); return row }
  await t.test("what both readings of the model wrote wins over what the server made of the words", async () => {
    const said = "um x-egg sem mostarda, sem maionese, ketchup eu curto pode mandar, retirada", took = ["Mostarda", "Maionese"]
    await fresh()
    state.second = () => read(["X-egg", 1, took])
    assert.match(await order(said, "X-egg", 1, { without: took }), /Confira o seu pedido/); assert.deepEqual(await lines(), ["1 X-egg -Maionese -Mostarda"])
    // Two that differ are still for the customer to tell, and so is how many.
    for (const other of [read(["X-egg", 1, ["Mostarda"]]), read(["X-egg", 2, took])]) { await fresh(); state.second = () => other; assert.match(await order(said, "X-egg", 1, { without: took }), /qual é o seu pedido\?/) }
    // A change of the items after it leaves the form behind.
    await fresh(); state.second = () => read(["X-egg", 1, took])
    state.script = (_, at) => ({ edits: [item(at("X-egg"), { without: took })], type: "Pickup" }); await w.say(said); assert.match((await lines())[0], /-Ketchup/, "the words alone take off one more"); await w.say("tira o milho")
    assert.match(await w.say("pix"), /qual é o seu pedido\?/)
  })
  await t.test("a first reading that says something else is shown, even when the second made the server's mistake", async () => {
    const said = "um x-egg sem mostarda, sem maionese, ketchup eu curto pode mandar, retirada", took = ["Mostarda", "Maionese"]
    await fresh(); state.second = () => read(["X-egg", 1, [...took, "Ketchup"]])
    const asked = await order(said, "X-egg", 1, { without: took })
    assert.match(asked, /qual é o seu pedido\?/); assert.equal(await db.waQuote.count({ where: { state: "open" } }), 0)
    const [server, first] = asked.split("*Opção 2*"); assert.match(server, /sem ketchup/); assert.match(first, /sem mostarda/); assert.doesNotMatch(first, /sem ketchup/)
    assert.match(await w.say(button(asked, "Opção 2")), /Confira o seu pedido/); assert.deepEqual((await lines()).map(l => l.split(" ").sort().join(" ")), [["1", "X-egg", "-Maionese", "-Mostarda"].sort().join(" ")])
    assert.equal(state.seconds, 1, "what they chose is settled")
  })
  await t.test("a doubt that only the server has is settled by two readings that agree, and never how many without them", async () => {
    // Two made in their own way, each written out by the model.
    const said = "o meu é um x-egg sem ovo, o dela é x-egg com cheddar extra, retirada", two = (at: (name: string) => number) => [item(at("X-egg"), { without: ["Ovo"] }), item(at("X-egg"), { extras: [{ extra: extraOf("X-egg", "Cheddar"), quantity: 1, half: "both" as const }] })]
    await fresh(); state.script = (_, at) => ({ edits: two(at), type: "Pickup" }); state.second = () => read(["X-egg", 1, ["Ovo"]], ["X-egg", 1, [], ["Cheddar"]])
    assert.match(await w.say(said), /Como vai pagar/); assert.deepEqual((await lines()).sort(), ["1 X-egg +Cheddar", "1 X-egg -Ovo"])
    // The second reading heard only one: both orders are shown.
    await fresh(); state.script = (_, at) => ({ edits: two(at), type: "Pickup" }); state.second = () => read(["X-egg", 1, ["Ovo"], ["Cheddar"]])
    assert.match(await w.say(said), /qual é o seu pedido\?/)
    // Nobody could read it again: the question stays.
    await fresh(); state.script = (_, at) => ({ edits: two(at), type: "Pickup" }); state.second = () => ({ items: [] })
    assert.match(await w.say(said), /Mantenho essas quantidades/)
    // The number they said is not the one written, though both readings agree.
    await fresh(); state.script = (_, at) => ({ edits: [item(at("X-egg"), { quantity: 2 })], type: "Pickup" }); state.second = () => read(["X-egg", 2])
    assert.doesNotMatch(await w.say("três x-egg, retirada"), /Como vai pagar|Confira/)
  })
  await t.test("what both readings wrote is never changed in silence, whatever words the server does not know", async () => {
    // The restaurant's own menu, where the meats are counted.
    const products = menuItems.map((p, i) => ({ ...p, id: "item-" + i })) as unknown as Awaited<ReturnType<typeof currentMenu>>["items"], egg = products.find(p => p.name === "X-egg")!, meat = egg.groups.findIndex(g => g.options.some(o => /frango/i.test(o.label))), chicken = egg.groups[meat].options.findIndex(o => /frango/i.test(o.label)), pizza = products.find(p => p.name === "Pizza Média 30cm")!, halves = pizza.groups.find(g => g.halves)!
    const line = (p: typeof egg, quantity: number, changes: Record<string, string>) => ({ id: p.name, productId: p.id, name: p.name, quantity, changes }), said = (text: string) => [{ from: "customer" as const, text }]
    const two = [{ product: egg.name, quantity: 2, without: [], extras: [], choices: [{ group: egg.groups[meat].label, option: egg.groups[meat].options[chicken].label, quantity: 2, half: "both" as const }] }], key = "#" + egg.groups[meat].options[chicken].id, words_ = said("dois x-egg com dois medalhões de frango em cada")
    assert.equal(written([line(egg, 2, { [key]: "2" })], two, { items: two }, products, words_), "same")
    assert.equal((written([line(egg, 2, { [key]: "1" })], two, { items: two }, products, words_) as { changes: Record<string, string> }[])[0].changes[key], "2")
    assert.equal(written([line(egg, 2, { [key]: "1" })], two, { items: [{ ...two[0], choices: [{ ...two[0].choices[0], quantity: 1 }] }] }, products, words_), null, "they differ")
    // A flavour in words of their own, where the server had put another.
    const cheese = [{ product: pizza.name, quantity: 1, without: [], extras: [], choices: [{ group: halves.label, option: "Quatro queijos", quantity: 1, half: "both" as const }] }]
    const found = written([line(pizza, 1, Object.fromEntries(halfKeys.map(k => [k, "Bacon"])))], cheese, { items: cheese }, products, said("uma média daquela queijuda com bacon")) as { changes: Record<string, string> }[]
    assert.deepEqual(halfKeys.map(k => found[0].changes[k]), ["Quatro queijos", "Quatro queijos"])
  })
  await t.test("small talk the model saw nothing in calls nobody, and a plain complaint still does", async () => {
    for (const [said, state_] of [["nossa aquele cheddar em cima da batata tava um absurdo de bom", "agent"], ["caramba o motoboy de vocês merece uma medalha", "agent"], ["o lanche de ontem tava horrível", "waiting"], ["o refrigerante veio quente e aberto", "waiting"], ["o entregador deixou o lanche na chuva", "waiting"], ["obrigada viu, o meu pedido não chegou", "waiting"], ["o meu pedido não chegou", "waiting"]] as const) {
      await fresh(); state.script = () => ({ intent: "unrelated", team: null }); await w.say(said); assert.equal((await w.chat()).state, state_, said)
    }
  })
  await t.test("one more of the same without \"esse extra\" does not take the extra", async () => {
    await fresh(); state.second = () => read(["X-egg", 1, [], ["Cheddar"]], ["X-egg"])
    state.script = (_, at) => { const p = at("X-egg"); return { edits: [item(p, { extras: [{ extra: extraOf("X-egg", "Cheddar"), quantity: 1, half: "both" as const }] })], type: "Pickup" } }
    await w.say("um x-egg com cheddar extra, retirada")
    state.script = (_, at) => ({ edits: [item(at("X-egg"))] }); await w.say("mais um igual pro meu irmão, só que sem esse extra")
    assert.deepEqual((await lines()).sort(), ["1 X-egg", "1 X-egg +Cheddar"])
    assert.match(await w.say("pix"), /Confira o seu pedido/)
  })
  await t.test("without an answer of the model the summary waits for a person, in any mode", async () => {
    await fresh()
    state.second = () => null
    const held = await waiting(await order("um x-tudo, retirada", "X-tudo")); assert.equal(state.seconds, 1, "refused for good, it is not asked again")
    assert.ok((await w.chat()).waitingSince, "it shows among who waits for the team")
    await command({ action: "approve", chatId: held.chatId, outboundId: held.id }, { actor: "Rui", login: "rui", deviceId: "d", assign: true } as never, w.config)
    assert.equal((await db.waOutbound.findUniqueOrThrow({ where: { id: held.id } })).state, "queued")
    // Whoever supervises knows that nobody checked this one, until it is read again.
    const alone = async () => (await conversation((await w.chat()).id, true))!.reading.alone
    assert.equal(await alone(), true)
    state.second = () => read(["X-tudo"], ["Guaravita"]); state.script = (_, at) => ({ edits: [item(at("Guaravita"))] })
    assert.match(await w.say("e uma guaravita"), /Confira o seu pedido/); assert.equal(await alone(), false)
    await fresh()
    // One that cannot be used is asked for once more.
    let tries = 0
    state.second = () => read([tries++ ? "X-tudo" : "X-salada"])
    assert.match(await order("um x-tudo, retirada", "X-tudo"), /Confira o seu pedido/); assert.equal(state.seconds, 2); assert.equal(await alone(), false)
    await fresh()
    // A name that is not on the menu proves nothing against the order.
    state.second = () => read(["X-salada"])
    await waiting(await order("um x-tudo, retirada", "X-tudo"))
  })
  await t.test("what was not understood is read back, and enters the order only with a yes", async () => {
    for (const [yes, end] of [["isso", ["1 X-egg"]], ["não", []]] as const) {
      await fresh()
      state.script = () => ({ intent: "unclear" }); state.second = () => read(["X-egg"])
      const guess = await w.say("aquele do ovinho, um")
      assert.match(guess, /Entendi assim:\n• 1× X-egg\n\nEstá certo\?/); assert.deepEqual(await lines(), [])
      await w.say(yes); assert.deepEqual(await lines(), end, yes)
    }
    await fresh()
    state.second = () => ({ items: [] })
    assert.match(await w.say("hmmm sei lá"), /O que você vai querer|não entendi/i)
  })
  await t.test("a pizza the form only doubted is never dropped, whatever the second reading leaves out", async () => {
    const said = "boa tarde, me vê uma pizza média de atum sem cebola e uma coca lata", products = (await currentMenu()).items, can = products.find(p => p.name === "Lata")!, g = can.groups.findIndex(x => x.options.some(o => o.label === "Coca"))
    const coke = { group: g + 1, option: can.groups[g].options.findIndex(o => o.label === "Coca") + 1, quantity: 1, half: "both" as const }, cokeRead = { product: "Lata", quantity: 1, without: [], choices: [{ group: can.groups[g].label, option: "Coca", quantity: 1, half: "both" }], extras: [] }
    const pizza = { product: "Pizza Média 30cm", quantity: 1, without: ["Cebola"], choices: [], extras: [] }
    const ask = async (text: string, second: object | null, doubt = "pizza média de atum") => {
      await fresh(); state.second = () => second
      state.script = (_, at) => ({ edits: [item(at("Lata"), { choices: [coke] })], doubt: { about: "missing", products: [at("Pizza Média 30cm")], text: doubt } })
      return w.say(text)
    }
    // The flavour the second reading left out is in the customer's own words. It enters only with a yes.
    const guess = await ask(said, { items: [pizza, cokeRead] })
    assert.match(guess, /Entendi assim:\n• 1× Pizza Média 30cm · Atum · Sem refrigerante\n• 1× Lata · Coca\n\nEstá certo\?/)
    assert.equal((await lines()).length, 1)
    await w.say(button(guess, "Isso mesmo")); assert.equal((await lines()).length, 2)
    // Nothing tells the flavour: the question stays.
    assert.match(await ask("uma pizza média e uma coca lata", { items: [pizza, cokeRead] }, "pizza média"), /Não encontrei "pizza média/)
    // The reading cannot be used, or it forgot the pizza too: the server found it in the words, and it still enters only with a yes.
    for (const [text, second] of [[said, { items: [{ ...pizza, product: "Pizza de casa" }, cokeRead] }], [said, { items: [cokeRead] }], [said, null],
      // This menu asks which soda comes with the larger ones, and neither reading said.
      [said, { items: [{ ...pizza, product: "Pizza Família 40cm" }, cokeRead] }]] as const)
    {
      const shown = await ask(text, second); assert.match(shown, /Entendi assim:\n• 1× Lata · Coca\n• 1× Pizza Média 30cm · Atum/, JSON.stringify(second)); assert.equal((await lines()).length, 1)
      const before = state.seconds; await w.say(button(shown, "Isso mesmo")); await w.say("retirada"); await w.say("pix"); assert.ok(state.seconds > before, "read again before the summary")
    }
    // Of something that is not sold, there is nothing to ask again.
    assert.match(await ask("uma coca lata e aquele negócio lá", { items: [cokeRead] }, "aquele negócio lá"), /entrega ou retirada/)
  })
  await t.test("a pizza without its flavour in the second reading is compared by the customer's words", async () => {
    const products = (await currentMenu()).items, pizza = products.find(p => p.name === "Pizza Média 30cm")!, line = (flavour: string) => ({ id: flavour, productId: pizza.id, name: pizza.name, quantity: 1, changes: Object.fromEntries(halfKeys.map(k => [k, flavour])) })
    const items = [{ product: pizza.name, quantity: 1, without: [], extras: [], choices: [] }], said = (text: string) => [{ from: "customer" as const, text }]
    assert.equal(another([line("Presunto")], { items }, products, said("uma pizza média de presunto")), "same")
    assert.equal(another([], { items }, products, said("uma pizza média")), null, "nothing tells the flavour")
    assert.equal(another([], { items: [...items, ...items] }, products, said("duas pizzas médias, uma de presunto e outra de portuguesa")), null, "which is which is not known")
    const [found] = another([], { items }, products, said("uma pizza média de presunto")) as { changes: Record<string, string> }[]
    assert.deepEqual(halfKeys.map(k => found.changes[k]), ["Presunto", "Presunto"])
    // On the restaurant's menu the onion of a flavour may go, and it goes with the flavour found.
    const own = structuredClone(products), tuna = own.find(p => p.name === pizza.name)!.groups.find(g => g.halves)!.options.find(o => o.label === "Atum")!
    tuna.parts.find(p => p.name === "Cebola")!.removable = true
    const [without] = another([], { items: [{ ...items[0], without: ["Cebola"] }] }, own, said("uma pizza média de atum sem cebola")) as { changes: Record<string, string> }[]
    assert.deepEqual([without.changes["1ª metade"], without.changes["-Cebola"]], ["Atum", "remove"])
  })
  await t.test("the address and the name stay out of it, and a long order still fits in a message", async () => {
    await fresh()
    state.second = conversation => { assert.doesNotMatch(JSON.stringify(conversation), /Rua das Flores|Beatriz/); assert.match(JSON.stringify(conversation), /x-tudo/); return read(["X-tudo"]) }
    state.script = (_, at) => ({ edits: [item(at("X-tudo"))], type: "Delivery", address: { street: "Rua das Flores", number: "12", complement: null, district: "Centro", reference: null }, name: "Beatriz" })
    await w.say("um x-tudo, entrega na Rua das Flores 12, Centro, é a Beatriz"); await w.say("pix")
    assert.equal(state.seconds, 1)
    await fresh()
    const names = ["X-tudo", "X-egg", "X-bacon", "X-burguer", "X-duplo", "Big primo", "Hambúrguer", "Duplo cheddar"], without = ["Ketchup", "Mostarda", "Maionese", "Milho", "Ervilha"]
    state.script = (_, at) => ({ edits: names.map(name => item(at(name), { without })), type: "Pickup" })
    state.second = () => read(...names.map(name => [name, 2, without] as [string, number, string[]]))
    await w.say(names.map(n => "um " + n).join(", ") + ", todos sem ketchup, mostarda, maionese, milho e ervilha, retirada")
    const asked = await w.say("pix"); assert.match(asked, /Opção 2/)
    await w.say(button(asked, "Opção 1")); assert.equal((await lines()).length, 8)
  })
  await t.test("the monthly limit stops the second reading, and the summary waits for a person", async () => {
    await fresh()
    state.second = () => read(["X-tudo", 3])
    state.script = (_, at) => ({ edits: [item(at("X-tudo"))], type: "Pickup" }); await w.say("um x-tudo, retirada")
    await db.waUsage.create({ data: { chatId: (await w.chat(ana)).id, month: (await db.waUsage.findFirstOrThrow({ orderBy: { id: "desc" } })).month, microUsd: 1_000_000_000, state: "settled" } })
    await waiting(await w.say("pix")); assert.equal(state.seconds, 0)
  })
  await t.test("why the model says a person is needed, when the fixed words found nothing", async () => {
    state.second = () => read(["X-tudo"]); await db.waUsage.deleteMany(); await db.order.updateMany({ data: { status: "completed" } })
    const allergy = "Alergia ou restrição alimentar", complaint = "Reclamação", warned = async () => (await conversation((await w.chat()).id, true))!.alerts.map(a => [a.reason, ...a.messages.map(m => m.text)])
    for (const [said, team, reason] of [["o recheio tava com uma cor bem estranha", "food", complaint], ["o rapaz deixou a sacola com o vizinho e sumiu", "delivery", complaint], ["minha tia já acertou com a menina daí", "payment", "Cliente falou de um pagamento"],
      ["pode desmarcar aquela encomenda da festa", "cancel", "Cancelamento ou reembolso"], ["me liga aí rapidinho", "person", "Cliente pediu atendimento humano"], ["meu olho fecha todo se eu comer isso aí", "health", allergy]] as const) {
      assert.equal(handoffReason(said), null, said)
      await fresh(); state.script = () => ({ intent: "unrelated", team }); await w.say(said)
      const chat = await w.chat(); assert.deepEqual([chat.state, chat.reason], ["waiting", reason], said)
      assert.deepEqual(await warned(), team === "person" ? [] : [[reason, said]], "in their own words")
    }
    // With items in the same message, a warning still comes first. The answer about it is the fixed one.
    await fresh(); state.script = (_, at) => ({ team: "health", edits: [item(at("X-tudo"))] })
    assert.match(await w.say("um x-tudo, meu olho fecha todo se tiver uma coisa aí"), /quem responde sobre alergia/); assert.equal((await w.chat()).reason, allergy)
    // Changing or giving up what is still being put together needs nobody.
    for (const [team, more] of [["cancel", { intent: "discard" }], ["food", { edits: [{ op: "remove", line: 1 }] }]] as const) {
      await fresh(); state.script = (_, at) => ({ edits: [item(at("X-tudo"))] }); await w.say("um x-tudo")
      state.script = () => ({ team, ...more }) as never; await w.say("não era nada disso que eu tinha em mente"); assert.equal((await w.chat()).state, "agent", team)
    }
  })
})
