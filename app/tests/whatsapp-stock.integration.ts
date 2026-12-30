import assert from "node:assert/strict"
import test from "node:test"
import { db } from "../server/db.ts"
import { setIngredientAvailability } from "../server/stock.ts"
import { audit, isolated } from "./operations.ts"
import { ana, button, codeOf, item, rui, world } from "./whatsapp-live-tools.ts"
import { add, converse, set, type Form, type Step } from "./whatsapp-quality-tools.ts"

// What ran out is said, never offered, and never takes the rest of the order with it.
test("what is out of stock, in a WhatsApp order", { skip: !isolated }, async t => {
  t.after(() => db.$disconnect())
  const w = await world({ WA_LIVE_PHONES: "todos" })
  // Some ingredients are counted in two units, and each has its own row.
  const out = async (name: string, available = false) => { const rows = await db.ingredient.findMany({ where: { name } }); assert.ok(rows.length, name); for (const { id } of rows) await setIngredientAvailability(id, available, audit) }
  let count = 0
  const talk = async (...steps: (string | [string, Form])[]) => (await converse(w, { id: "falta-" + ++count, group: "Falta", steps: steps.map((s): Step => typeof s === "string" ? { say: s } : { say: s[0], model: s[1] }), end: { made: false } })).turns
  const cheddar = (label: string) => new RegExp(`^Cheddar está em falta hoje, então anotei ${label} sem esse adicional\\. Se quiser outro, temos queijo prato, `)
  const burger = (extras?: Record<string, number>): Form => ({ edits: [add("X-tudo", 1, { extras })] })
  const doubt: Form = { doubt: { about: "addon", products: ["X-tudo"], text: "cheddar" } }

  await t.test("an add-on: the item stays, and they hear which one ran out", async () => {
    await out("Cheddar")
    // As the model points at it, forgets it, or doubts it.
    for (const form of [burger({ Cheddar: 1 }), burger(), { ...burger(), ...doubt }]) for (const text of ["um x-tudo com cheddar extra", "um x-tudo com cheddar"]) {
      const turns = await talk([text, form], "retirada", "pix")
      assert.match(turns[0].reply, cheddar("X-tudo"), text); assert.match(turns[0].reply, /entrega ou retirada\?/)
      assert.deepEqual(turns[0].cart!.lines, ["1 X-tudo"])
      assert.match(turns[2].reply, /Confira o seu pedido:\n• 1× X-tudo · R\$ 21,00/); assert.doesNotMatch(turns[2].reply, /[Cc]heddar/)
    }
  })

  await t.test("an add-on asked for later, or beside one that there is", async () => {
    for (const form of [{ edits: [set(1, "X-tudo", 1, { extras: { Cheddar: 1 } })] }, { edits: [set(1, "X-tudo")] }, { edits: [], ...doubt }]) {
      const turns = await talk(["um x-tudo", burger()], ["coloca cheddar", form])
      assert.match(turns[1].reply, cheddar("X-tudo")); assert.deepEqual(turns[1].cart!.lines, ["1 X-tudo"])
    }
    const [both] = await talk(["um x-tudo com cheddar e bacon extra", burger({ Bacon: 1 })])
    assert.match(both.reply, cheddar("X-tudo")); assert.deepEqual(both.cart!.lines, ["1 X-tudo +Bacon=1"])
    const changed = await talk(["um x-tudo com cheddar", burger()], ["então catupiry", { edits: [set(1, "X-tudo", 1, { extras: { Catupiry: 1 } })] }])
    assert.deepEqual(changed[1].cart!.lines, ["1 X-tudo +Catupiry=1"])
    const [without] = await talk(["um x-tudo sem cheddar", burger()])
    assert.doesNotMatch(without.reply, /em falta/)
  })

  await t.test("an ingredient of the recipe: sold without it, said once in the summary", async () => {
    const turns = await talk(["um duplo cheddar", { edits: [add("Duplo cheddar")] }], "retirada", "pix")
    assert.match(turns[2].reply, /• 1× Duplo cheddar · R\$ 21,00\n   Hoje sem cheddar, em falta\n/)
    assert.equal(turns[2].reply.match(/cheddar/g)!.length, 2, "its name and the notice")
    // Taken off by the customer it is only their choice.
    const own = await talk(["um duplo cheddar sem cheddar", { edits: [add("Duplo cheddar", 1, { without: ["Cheddar"] })] }], "retirada", "pix")
    assert.match(own[2].reply, /Sem cheddar/); assert.doesNotMatch(own[2].reply, /em falta/)
    await out("Cheddar", true)
  })

  await t.test("a flavour: said with the ones there are, and never offered again", async () => {
    await out("Calabresa")
    const pizza = (flavour?: string | [string, string]): Form => ({ edits: [add("Pizza Média 30cm", 1, flavour ? { choices: { Sabores: flavour } } : {})] })
    for (const [text, form] of [["uma pizza média de calabresa", pizza("Calabresa")], ["uma pizza média de calabresa", pizza()], ["uma pizza média de calabresa", pizza("Mussarela")],
      ["uma pizza média meia calabresa meia mussarela", pizza(["Calabresa", "Mussarela"])], ["uma pizza média meia calabresa meia mussarela", pizza("Mussarela")]] as const) {
      const turns = await talk([text, form], ["então mussarela", pizza("Mussarela")], "retirada", "pix"), said = text + " " + JSON.stringify(form)
      assert.match(turns[0].reply, /^Calabresa está em falta hoje\. No item Pizza Média 30cm, falta escolher sabores\. Temos: Mussarela, /, said)
      assert.doesNotMatch(turns.map(x => x.reply).join("\n").replace(/^Calabresa/, ""), /[Cc]alabresa/, said)
      assert.deepEqual(turns[1].cart!.lines, ["1 Pizza Média 30cm 1ª metade=Mussarela 2ª metade=Mussarela"], said)
      assert.match(turns[3].reply, /Confira o seu pedido/, said)
    }
    // One there is, with an add-on that ran out.
    const [topped] = await talk(["uma pizza média de mussarela com calabresa", pizza("Mussarela")])
    assert.match(topped.reply, /^Calabresa está em falta hoje, então anotei Pizza Média 30cm sem esse adicional/)
    await out("Calabresa", true)
  })

  await t.test("a product: the others of its category, and nothing in its place by itself", async () => {
    await out("Hambúrguer")
    w.state.script = () => ({ edits: [], doubt: { about: "missing", products: [], text: "x-bacon" } })
    const said = await w.say("quero um x-bacon", ana)
    assert.match(said, /^X-bacon está em falta hoje\. Temos .*Misto quente.*Quer trocar\?/); assert.match(button(said, "Misto quente"), /say:/)
    assert.deepEqual(((await w.chat()).cart as { lines: unknown[] }).lines, [])
    await out("Hambúrguer", true)
  })

  await t.test("run out between the summary and the confirmation: nothing is made without them seeing it", async () => {
    const made = async () => (await w.orders()).length
    w.state.script = (_, at) => ({ edits: [item(at("X-tudo"))], type: "Pickup", payment: 2 })
    const plain = await w.say("um x-tudo pra retirar no pix", rui), before = await made()
    await out("Milho")
    const again = await w.say(codeOf(plain), rui)
    assert.match(again, /mudou desde o resumo/); assert.match(again, /Hoje sem milho, em falta/)
    assert.equal(await made(), before)
    assert.match(await w.say(codeOf(again), rui), /Pedido confirmado/)
    const order = (await w.orders()).at(-1)!
    assert.equal(await made(), before + 1)
    assert.match(JSON.stringify(order.lines[0]), /Sem milho/, "the kitchen reads it too")
    await out("Milho", true)

    // An add-on already in the summary.
    const turns = await talk(["um x-tudo com cheddar extra", burger({ Cheddar: 1 })], "retirada", "pix")
    assert.match(turns[2].reply, /R\$ 27,00/)
    await out("Cheddar")
    const chat = await db.waChat.findFirstOrThrow({ orderBy: { id: "desc" } }), refused = await w.say(codeOf(turns[2].reply), chat.phone)
    assert.match(refused, /mudou desde o resumo/); assert.match(refused, /Cheddar está em falta hoje, então anotei X-tudo sem esse adicional/)
    assert.match(refused, /• 1× X-tudo · R\$ 21,00/)
    assert.equal(await made(), before + 1)
    assert.match(await w.say(codeOf(refused), chat.phone), /Pedido confirmado/)
    assert.equal(await made(), before + 2)

    // The same before there is a summary.
    await out("Cheddar", true)
    const early = await talk(["um x-tudo com cheddar extra", burger({ Cheddar: 1 })])
    assert.deepEqual(early[0].cart!.lines, ["1 X-tudo +Cheddar=1"])
    await out("Cheddar")
    w.state.script = () => ({ edits: [], type: "Pickup" })
    const later = await w.say("retirada", (await db.waChat.findFirstOrThrow({ orderBy: { id: "desc" } })).phone)
    assert.match(later, cheddar("X-tudo")); assert.match(later, /Como vai pagar/)
    await out("Cheddar", true)
  })
})
