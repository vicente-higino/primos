import assert from "node:assert/strict"
import test from "node:test"
import { publishAreas } from "../server/areas.ts"
import { db } from "../server/db.ts"
import { currentMenu, resolveIngredients } from "../server/menu.ts"
import { audit, isolated } from "./operations.ts"
import { world } from "./whatsapp-live-tools.ts"
import { add, converse, set, type Conversation, type End, type Form, type Pick, type Result, type Step } from "./whatsapp-quality-tools.ts"

// The restaurant's menu has what the demonstration one lacks: a meat counted by burger, with dearer ones, and pizzas that
// take up to three drinks. Here they are on the portable menu.
const H = "Hambúrguer", F = "Hambúrguer de frango", P = "Hambúrguer de picanha", none = "Sem refrigerante", G = "1× Guaraná Antarctica 1,5 L"
type Turn = string | [say: string, model: Form]
const talks: [turns: Turn[], end: Partial<End>][] = []
const talk = (turns: Turn[], items: string[], total: number) => talks.push([[...turns, "retirada", "pix", "@confirm"], { items, total }])
const one = (name: string, quantity = 1, pick: Pick = {}): Form => ({ edits: [add(name, quantity, pick)] })
const meat = (label: string): Pick => ({ choices: { Carne: label } }), calabresa = { Sabores: "Calabresa" }, pie = "1 Pizza Média 30cm 1ª metade=Calabresa 2ª metade=Calabresa"

// The model names it, forgets it, or takes a meat nobody asked for.
talk([["um x-tudo de frango", one("X-tudo", 1, meat(F))]], [`1 X-tudo {${F}}`], 2100)
talk([["um x-tudo de picanha", one("X-tudo")]], [`1 X-tudo {${P}}`], 2600)
talk([["um x-tudo", one("X-tudo", 1, meat(P))]], [`1 X-tudo {${H}}`], 2100)
talk([["dois x-tudo de picanha", one("X-tudo", 2, meat(P))]], [`2 X-tudo {${P}}`], 5200)
// Two burgers in each. "De picanha" is both, and "uma de picanha" is one.
talk([["um big primo de picanha", one("Big primo", 1, meat(P))]], [`1 Big primo {${P}×2}`], 4200)
talk([["um big primo com uma carne de picanha", one("Big primo", 1, meat(P))]], [`1 Big primo {${H}} {${P}}`], 3700)
talk([["um big primo metade frango", one("Big primo", 1, meat(F))]], [`1 Big primo {${H}} {${F}}`], 3200)
// Two kinds do not fit in one burger, so it is asked.
talk([["um x-tudo de frango e picanha", one("X-tudo", 1, meat(P))], ["só de frango", one("X-tudo", 1, meat(F))]], [`1 X-tudo {${F}}`], 2100)
// More meat is charged once, whatever number the form has.
talk([["um x-tudo com uma carne extra", one("X-tudo", 1, meat(H))]], [`1 X-tudo {${H}×2}`], 2700)
talk([["um x-tudo com 2 hambúrgueres", one("X-tudo", 1, meat(H))]], [`1 X-tudo {${H}×2}`], 2700)
talk([["quero dois x-tudo caprichados", one("X-tudo", 2, meat(H))]], [`2 X-tudo {${H}}`], 4200)
// One of the two, and never both.
talk(["dois x-tudo, um de frango"], [`1 X-tudo {${H}}`, `1 X-tudo {${F}}`], 4200)
talk([["um big primo com carne de frango e carne normal", one("Big primo", 1, meat(F))]], [`1 Big primo {${H}} {${F}}`], 3200)
talk([["um x-bacon de picanha", one("X-bacon", 1, meat(P))], ["pensando bem deixa com a carne normal mesmo", { edits: [set(1, "X-bacon", 1, meat(H))] }]], [`1 X-bacon {${H}}`], 2050)
talk(["quanto tá o x-tudo de picanha? +++ quero um"], [`1 X-tudo {${P}}`], 2600)
// What the form had right and the words said in a way nobody listed: in the order, or asked, and never dropped.
talk(["um x-tudo de frango e outro de carne normal"], [`1 X-tudo {${F}}`, `1 X-tudo {${H}}`], 4200)
talk([["um x-tudo de frango", one("X-tudo", 1, meat(F))], ["não, pode ser de carne mesmo", { edits: [set(1, "X-tudo", 1, meat(H))] }]], [`1 X-tudo {${H}}`], 2100)
talk([["x-tudo sem a parte do bacon", one("X-tudo", 1, { without: ["Bacon"] })]], [`1 X-tudo {${H}} -Bacon`], 2100)
// The drink is an item of its own, and the form left the flavour out.
talk([["um guaraná antarctica 1,5 litro e uma pizza média de calabresa", { edits: [add("Refrigerante 2l ou 1,5l", 1, { choices: { Sabor: "Guaraná Antarctica 1,5 L" } }), add("Pizza Média 30cm")], doubt: { about: "product", products: ["Pizza Média 30cm"], text: "pizza média de calabresa" } }]], [`${pie} {${none}}`, "1 Refrigerante 2l ou 1,5l Sabor=Guaraná Antarctica 1,5 L"], 5300)
// Two of the four, when the form changes them all.
talk([["quatro x-tudo", one("X-tudo", 4)], ["dois de picanha", { edits: [set(1, "X-tudo", 4, meat(P))] }]], [`2 X-tudo {${H}}`, `2 X-tudo {${P}}`], 9400)
// Fries nobody asked for, where a guaraná was.
talk([["me vê uma média de calabresa e um guaraná de 1,5 litro", { edits: [add("Pizza Média 30cm", 1, { choices: calabresa }), add("Batata pequena 145g")] }]], [`${pie} {${none}}`, "1 Refrigerante 2l ou 1,5l Sabor=Guaraná Antarctica 1,5 L"], 5300)
// Each its own.
talk([["um x-tudo de frango e um x-egg", { edits: [add("X-tudo"), add("X-egg", 1, meat(F))] }]], [`1 X-tudo {${F}}`, `1 X-egg {${H}}`], 4150)
// A later change keeps the meat, and one of the meat keeps the rest.
talk([["um x-tudo de picanha", one("X-tudo", 1, meat(P))], ["tira a cebola e capricha", { edits: [set(1, "X-tudo", 1, { without: ["Cebola crua"] })] }]], [`1 X-tudo {${P}} -Cebola crua`], 2600)
talk([["um x-tudo sem cebola", {}], ["troca a carne por frango", { edits: [set(1, "X-tudo", 1, meat(F))] }]], [`1 X-tudo {${F}} -Cebola crua`], 2100)
talk([["um x-tudo", {}], ["mais um hambúrguer", {}]], [`1 X-tudo {${H}}`, `1 Hambúrguer {${H}}`], 3600)
// "+1 carne" is on top of the one that comes, also right after what goes out (2027-01-01).
talk([["boa noite, me vê 1 x-tudo sem milho, tomate e pimentão, +1 carne de picanha", one("X-tudo", 1, { ...meat(P), without: ["Milho", "Tomate cru", "Pimentão cru"] })]], [`1 X-tudo {${H}} {${P}} -Milho -Tomate cru -Pimentão cru`], 3200)
talk([["um x-tudo + 1 carne de picanha", one("X-tudo", 1, meat(P))]], [`1 X-tudo {${H}} {${P}}`], 3200)
talk([["um x-tudo +1 carne", one("X-tudo", 1, meat(H))]], [`1 X-tudo {${H}×2}`], 2700)
// Taken off again, whether or not the form says so.
for (const form of [{}, { edits: [set(1, "X-tudo", 1, meat(H))] }, { edits: [set(1, "X-tudo")] }, { edits: [set(1, "X-tudo", 1, { without: [P] })] }] as Form[])
  talk([["um x-tudo sem milho mais 1 carne de picanha", one("X-tudo", 1, { ...meat(P), without: ["Milho"] })], ["tira carne de picanha", form]], [`1 X-tudo {${H}} -Milho`], 2100)
talk([["um x-tudo de picanha", one("X-tudo", 1, meat(P))], ["tira a picanha e bota frango", { edits: [set(1, "X-tudo", 1, meat(F))] }]], [`1 X-tudo {${F}}`], 2100)
talk([["um x-tudo com uma carne de frango e uma de picanha", one("X-tudo", 1, meat(P))], ["tira a carne de picanha", { edits: [set(1, "X-tudo", 1, meat(F))] }]], [`1 X-tudo {${F}}`], 2100)
// The drink of a pizza.
talk([["uma pizza média de calabresa com guaraná", one("Pizza Média 30cm", 1, { choices: { ...calabresa, Refrigerante: G } })]], [`${pie} {${G}}`], 5300)
talk([["uma pizza média de calabresa com guaraná", one("Pizza Média 30cm", 1, { choices: { ...calabresa, Refrigerante: G } })], ["tira o refri", {}]], [`${pie} {${none}}`], 3850)
talk([["uma pizza média de calabresa", one("Pizza Média 30cm", 1, { choices: { ...calabresa, Refrigerante: G } })]], [`${pie} {${none}}`], 3850)
talk([["uma pizza média de calabresa e um guaraná de 1,5", { edits: [add("Pizza Média 30cm", 1, { choices: { ...calabresa, Refrigerante: G } }), add("Refrigerante 2l ou 1,5l", 1, { choices: { Sabor: "Guaraná Antarctica 1,5 L" } })] }]], [`${pie} {${none}}`, "1 Refrigerante 2l ou 1,5l Sabor=Guaraná Antarctica 1,5 L"], 5300)

test("choices counted by unit, as on the restaurant's menu", { skip: !isolated }, async t => {
  t.after(() => db.$disconnect())
  const w = await world({ WA_LIVE_PHONES: "todos" }), ids = new Map<string, string>()
  await publishAreas({ version: 0, feeCents: 500, minutes: 30, areas: [] }, audit)
  await db.$transaction(async tx => {
    const { items, version } = await currentMenu(tx), { linkId: _, ...plain } = items.find(i => i.name === "Cachorro quente (20cm)")!.groups[0]
    const option = (label: string, price: number) => ({ ...plain.options[0], id: ids.set(label, "opt-" + ids.size).get(label)!, label, price, parts: [] })
    const meats = [option(H, 0), option(F, 0), option(P, 5)], drinks = [option(none, 0), option(G, 14.5)]
    const next = structuredClone(items).map(item => item.category === "Sanduíches" && item.removable.length && !item.groups.length ? { ...item, extras: item.extras.filter(e => e.label !== "Carne"), groups: [{ ...plain, label: "Carne", min: item.name === "Big primo" ? 2 : 1, max: 4, defaultLabel: H, extraPrice: 6, options: meats }] }
      : item.category === "Pizzas" ? { ...item, groups: item.groups.map(g => g.label === "Refrigerante" ? { ...plain, label: "Refrigerante", min: 1, max: 3, defaultLabel: none, extraPrice: 0, options: drinks } : g) } : item)
    await tx.menuRevision.create({ data: { version: version + 1, items: await resolveIngredients(tx, next) } })
  })
  const items = (line: string) => line.replace(/\{([^}×]*(?:1× [^}×]*)?)(?:×(\d))?\}/g, (_, label: string, n = "1") => { assert.ok(ids.has(label), label); return "#" + ids.get(label) + "=" + n })
  const results: Result[] = []
  for (const [i, [turns, end]] of talks.entries()) {
    const conversation: Conversation = { id: "opt-" + (i + 1), group: "Opções", end: { made: true, hand: false, type: "Pickup", pay: "pix", total: end.total, items: end.items!.map(items) }, steps: turns.map(turn => typeof turn === "string" ? { say: turn } : { say: turn[0], model: turn[1] }) }
    results.push(await converse(w, conversation))
  }
  // Both readings of the real model took "+1 carne" for the only one (2027-01-02). It is asked, and never taken away in silence. Without "mais" they are right.
  const only = (option: string, quantity = 1) => [{ items: [{ product: "X-tudo", quantity: 1, without: [], extras: [], choices: [{ group: "Carne", option, quantity, half: "both" as const }] }] }], twice = (id: string, say: string, model: Form, readings: ReturnType<typeof only>, reply: RegExp, line: string, total: number, more: Step[] = []): Conversation =>
    ({ id, group: "Opções", end: { made: true, hand: false, type: "Pickup", pay: "pix", total, items: [items(line)] }, steps: [{ say, model }, { say: "retirada" }, { say: "pix", readings, reply }, ...more, { say: "@confirm" }] })
  for (const [i, say] of ["boa noite, me vê 1 x-tudo +1 carne de picanha", "um x-tudo com uma carne de picanha a mais"].entries()) results.push(await converse(w, twice("opt-duas-" + i, say, one("X-tudo", 1, meat(P)), only(P), /Opção 1[^]*Hambúrguer · Hambúrguer de picanha[^]*Opção 2/, `1 X-tudo {${H}} {${P}}`, 3200, [{ say: "[Opção 1]" }])))
  results.push(await converse(w, twice("opt-duas-sem", "um x-tudo de picanha", one("X-tudo", 1, meat(P)), only(P), /Confira o seu pedido/, `1 X-tudo {${P}}`, 2600)))
  for (const r of results.filter(r => r.wrong.length)) t.diagnostic(`${r.id} ${r.wrong.join(" · ")}\n` + r.turns.map(x => `   > ${x.say}\n   < ${x.reply.replace(/\]\([^)]*\)/g, "]").replaceAll("\n", " / ").slice(0, 230)}`).join("\n"))
  assert.deepEqual(results.filter(r => r.wrong.length).map(r => r.id), [])
})
