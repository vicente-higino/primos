import assert from "node:assert/strict"
import test from "node:test"
import type { MenuItem } from "../src/catalog.ts"
import { fixedList } from "../src/whatsapp/fixedList.ts"
import type { Example, NamedForm } from "../src/whatsapp/examples.ts"
import { cameBack, causeOf, culprit, doneIn, merged, personalIn, readLearned, report } from "../scripts/learnedFile.ts"

process.env.DATABASE_URL ??= "postgresql://none@127.0.0.1:1/none"
const { formOf, replayOf, talkOf, turnsOf } = await import("../server/messaging/live/replay.ts")
const { recordedForm } = await import("./whatsapp-quality-tools.ts")
const { menuItems } = await import("../src/catalog.ts")

const menu = menuItems.map((p, i): MenuItem => ({ ...p, id: "p" + i, groups: p.groups.map(g => ({ ...g, options: g.options.map((o, n) => ({ ...o, id: o.id ?? "o" + i + n })) })) })), burger = menu.find(p => p.name === "X-tudo")!, at = menu.indexOf(burger) + 1, sale = { products: menu, categories: [...new Set(menu.map(p => p.category))] }, pay = ["Dinheiro", "Pix", "Crédito"]
const order = (quantity: number, more: Partial<Example["order"]> = {}): Example["order"] => ({ lines: [{ name: "X-tudo", quantity, changes: {} }], type: "Pickup", method: "Pix", ...more })
const form = (quantity: number, more: Partial<NamedForm> = {}): NamedForm => ({ intent: "order", team: null, type: null, payment: null, change: null, name: null, category: null, address: null, doubt: null, edits: [{ op: "add", line: null, product: "X-tudo", quantity, without: [], note: null, choices: [], extras: [] }], ...more })
const example = (more: Partial<Example> = {}): Example => ({ id: 1, at: "2030-01-01T12:00:00.000Z", kind: "quantity", marked: false, say: ["dois x-tudo"], order: order(2), was: order(1), from: { version: "1.0.0", menu: 3, pay }, steps: [{ say: ["dois x-tudo"], model: [form(1)], order: order(1) }], ...more })

test("the model's form goes to names and back, without a name or an address", () => {
  const given = { intent: "order", team: null, type: "Delivery", payment: 2, change: null, name: "Joana", category: null, doubt: { about: "product", products: [at], text: "x" }, address: { street: "Rua das Acácias", number: "9", complement: null, district: null, reference: null },
    edits: [{ op: "add", line: null, product: at, quantity: 2, without: [burger.removable[0]], note: "bem passado", choices: [{ group: 1, option: 2, quantity: 1, half: "both" }], extras: [{ extra: 1, quantity: 1, half: "both" }] }] } as Parameters<typeof formOf>[0]
  const named = formOf(given, sale, pay)
  assert.doesNotMatch(JSON.stringify(named), /Joana|Acácias/); assert.deepEqual([named.payment, named.edits[0].product, named.edits[0].choices[0].option], ["Pix", "X-tudo", burger.groups[0].options[1].label])
  assert.deepEqual(recordedForm(named, menu, pay), { ...given, name: "Fulano", address: { ...given.address, street: "Rua Teste", number: "12" } })
  assert.equal(recordedForm(named, menu.filter(p => p !== burger), pay), null, "no longer on the menu")
})
test("the conversation for the manager, and what goes with what they leave of it", () => {
  const time = (s: number) => new Date(Date.UTC(2027, 0, 1, 12, 0, s)), trace = { version: "1.0.0", menu: 3, pay, second: [], start: { lines: [], type: null, method: null }, end: order(1), ended: "answered" }
  const row = (body: string, s: number, more = {}) => ({ body, kind: "text", choice: null, draft: null, handledAt: time(s), trace: null, ...more })
  const known = { name: "Joana", carts: [{ lines: [], name: "Joana", address: { street: "Rua das Acácias", number: "9", complement: "fundos", district: "", reference: "", city: "" } }] }
  const doubt = { about: "missing", products: [], text: "sou a Joana" }
  const turns = turnsOf([row("dois x-tudo", 0, { trace: { ...trace, model: [form(1, { doubt })] } }), row("sem cebola", 0), row("pix", 30), row("acácias 9", 50)], [{ body: "Entrega:\nRua das Acácias, 9\nNome: Joana\nPosso confirmar?", at: time(1) }, { body: "Certo", at: time(31) }], known)
  const talk = talkOf(turns)
  assert.deepEqual(talk.split("\n").slice(0, 4), ["dois x-tudo", "sem cebola", "Atendente: Entrega: / Rua Teste 12, Centro / Nome: Teste / Posso confirmar?", "pix"]); assert.doesNotMatch(talk, /Joana|[Aa]c[áa]cias/)
  const whole = replayOf(talk, turns, menu)!
  assert.deepEqual(whole.steps[0].say, ["dois x-tudo", "sem cebola"]); assert.ok(whole.steps[0].model && whole.steps[0].reply)
  assert.doesNotMatch(JSON.stringify(whole), /Joana/, "a doubt in words that the manager did not read")
  // A message taken out takes what the model made of them with it, and a word changed does not.
  assert.equal(replayOf("dois x-tudo\npix", turns, menu), null)
  assert.ok(replayOf("dois x-tudo mesmo\nsem cebola", turns, menu)?.steps[0].model)
})
test("any version of the file is read, and one broken example does not stop the others", () => {
  const { file, problems } = readLearned({ menu: "?", examples: [example(), { id: 2 }, example(), { id: 4, kind: "quantity", say: "um x-tudo\npix", order: order(1), was: order(2) }, { ...example({ id: 5 }), steps: [{ say: [] }] }, { ...example({ id: 6 }), kind: "novo" }] })
  assert.deepEqual(file.examples.map(e => [e.id, e.say.length, !!e.steps, e.kind]), [[1, 1, true, "quantity"], [4, 2, false, "quantity"], [5, 1, false, "quantity"], [6, 1, true, "other"]])
  assert.equal(problems.length, 5); assert.match(problems.join("\n"), /Cardápio ignorado[^]*Exemplo 2 ignorado[^]*Exemplo 1 repetido[^]*Exemplo 5 sem a repetição[^]*Exemplo 6 com um tipo/)
  for (const raw of [null, 3, {}, { examples: 1 }]) assert.equal(readLearned(raw).problems.length, 1)
  assert.equal(readLearned([example()]).file.examples.length, 1)
})
test("where an order went wrong, and who probably did it", () => {
  const cause = (one: Example) => causeOf(one, menu), steps = (model?: NamedForm[] | { failed: true }[]) => [{ say: ["dois x-tudo"], ...(model ? { model } : {}), order: order(1) }]
  assert.deepEqual([example(), example({ steps: steps([form(2)]) }), example({ steps: steps() }), example({ steps: steps([{ failed: true }]) }), example({ steps: undefined }), example({ steps: steps([form(3)]) })].map(cause), ["model", "server", "alone", "failed", "unknown", "unsure"])
  const method = example({ kind: "method", was: order(1, { method: "Débito" }), order: order(1, { method: "Crédito" }), steps: [{ say: ["um x-tudo"], order: order(1, { method: null }) }, { say: ["credito"], model: [form(1, { payment: "Débito", edits: [] })], order: order(1, { method: "Débito" }) }] })
  assert.deepEqual([culprit(method)?.at, cause(method)], [1, "model"])
  const text = report({ menu, examples: [example(), method, example({ id: 3, say: ["moro na rua das flores 3"] })] }, ["aviso"])
  assert.match(text, /^3 exemplos\n  2× Quantidade · o modelo já respondeu errado \(#1, #3\)[^]*! aviso[^]*✗ Cliente: dois x-tudo[^]*CONFIRA/)
})
test("new examples join the old ones, never with somebody in them", () => {
  const old = { revision: 3, menu: [], examples: [example({ fixed: true }), example({ id: 2 })] }, risky = example({ id: 9, steps: [{ say: ["oi"], reply: "Entrega na rua das flores 3" }] })
  assert.equal(personalIn(risky).length, 1)
  const { file, added, changed, refused } = merged(old, { revision: 4, menu, examples: [example(), example({ id: 2, say: ["outra"] }), example({ id: 3 }), risky] })
  assert.deepEqual([added, changed, refused, file.revision, file.examples.map(e => [e.id, !!e.fixed])], [1, 1, [9], 4, [[1, true], [2, false], [3, false]]])
  assert.equal(merged({ ...old, menu }, { revision: 2, menu, examples: [] }).file.revision, 3, "an older menu does not replace a newer one")
})
test("one already fixed is known by its number, and the same mistake in another one is pointed at", () => {
  const old = example({ id: 2, at: "2027-01-01T12:00:00.000Z" }), here = example({ id: 50, fixed: true })
  assert.deepEqual([doneIn(old), doneIn(example({ id: 2 })), doneIn(here), doneIn(example({ id: 51 }))], [fixedList[2][0], undefined, "neste computador", undefined])
  assert.equal(cameBack(example({ id: 51 }), [here])?.id, 50); assert.equal(cameBack(here, [here]), undefined)
  for (const other of [example({ id: 52, order: order(3) }), example({ id: 53, kind: "method", was: order(1, { method: "Pix" }), order: order(1, { method: null }) }), example({ id: 54, marked: true })]) assert.equal(cameBack(other, [here]), undefined)
  assert.match(report({ menu, examples: [example({ id: 51 })] }, [], [here]), /VOLTOU: é o mesmo erro do #50/)
  // Whoever split or cleaned the words of a fixed one keeps them.
  const { file, added, changed } = merged({ menu: [], examples: [{ ...here, say: ["dois", "x-tudo"] }] }, { menu: [], examples: [example({ id: 50 })] })
  assert.deepEqual([added, changed, file.examples[0].say, file.examples[0].fixed], [0, 0, ["dois", "x-tudo"], true])
})
