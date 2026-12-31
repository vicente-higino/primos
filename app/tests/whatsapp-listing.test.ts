// Only what the customer asked for: no add-on they never mentioned, and a list of ingredients means those alone.
import assert from "node:assert/strict"
import test from "node:test"
import type { MenuItem } from "../src/catalog.ts"

process.env.DATABASE_URL ??= "postgresql://none@127.0.0.1:1/none"
const { menuItems } = await import("./whatsapp-menu.ts")
const { applyDecision, clarify, emptyCart } = await import("../server/messaging/live/cart.ts")
const { choicesOff, listed, saucesOf, smallest, mentioned, onlyTakesOff, parts, relishOf, removals, takenOff } = await import("../server/messaging/live/listing.ts")
type Decision = Parameters<typeof applyDecision>[1]

const ids = (options: MenuItem["extras"]) => options.map((o, i) => ({ ...o, id: "o" + i }))
const items = menuItems.map((p, i): MenuItem => ({ ...p, id: "p" + i, availability: "active", minutes: null, prices: {}, extras: ids(p.extras), groups: p.groups.map(g => ({ ...g, options: ids(g.options) })) }))
const of = (name: string) => items.find(i => i.name === name)!, dog = of("Cachorro quente (20cm)")
type Edit = Partial<Decision["edits"][number]>
let doubt: Decision["doubt"] = null
const unsure = <T>(about: NonNullable<Decision["doubt"]>["about"], name: string, text: string, run: () => T) => { doubt = { about, products: [items.indexOf(of(name)) + 1], text }; try { return run() } finally { doubt = null } }
const sale = { products: items, categories: [], menu: { items, version: 1, stockVersion: 0 } }
const order = (text: string, ...edits: ({ name: string; extras?: string[] } & Omit<Edit, "extras">)[]) => {
  const d = { intent: "order", type: null, address: null, payment: null, change: null, name: null, doubt, category: null, edits: edits.map(({ name, extras = [], ...more }) => ({ op: "add", line: null, product: items.indexOf(of(name)) + 1, quantity: 1, without: [], choices: [], note: null, ...more,
    extras: extras.map(label => ({ extra: of(name).extras.findIndex(e => e.label === label) + 1, quantity: 1, half: "both" })) })) } as Decision
  return applyDecision(emptyCart(), d, text, sale, [])
}
const off = (changes: Record<string, string>) => Object.keys(changes).filter(k => k.startsWith("-")).map(k => k.slice(1)).sort(), plus = (changes: Record<string, string>) => Object.keys(changes).filter(k => k.startsWith("+")).map(k => k.slice(1))

test("order verification blocks mismatches before the summary", () => {
  const burger = { name: "X-tudo" }
  const accept = ({ cart, answer }: ReturnType<typeof order>, kind: string) => {
    assert.equal(answer?.hand, undefined)
    assert.equal(cart.review?.checks[0].kind, kind)
    assert.equal(clarify(cart, "", answer!.choices![0].id, sale), undefined)
    assert.equal(cart.review, undefined)
    return cart.lines
  }
  assert.equal(accept(order("dois x-tudo", burger), "quantity")[0].quantity, 2)
  const corrected = "me vê 1 x tudo\naliás faz dois\nvou retirar"
  assert.equal(order(corrected, { ...burger, quantity: 2 }).answer, undefined)
  assert.equal(accept(order(corrected, burger), "quantity")[0].quantity, 2)
  const lines = accept(order("um x-tudo e duas guaravitas", burger), "quantity")
  assert.deepEqual(lines.map(l => l.quantity), [1, 2])
  assert.match(lines[1].name, /Guaravita/i)
  assert.equal(order("dois x-tudo, um sem ovo e outro sem bacon", burger, burger).answer, undefined)
  assert.equal(order("um x-tudo, rua teste 22, troco para 100", burger).answer, undefined)
  const pizza = { name: "Pizza Média 30cm", choices: [{ group: 1, option: 2, half: "both" as const, quantity: 1 }] }
  const halves = accept(order("pizza média metade calabresa metade portuguesa", pizza), "flavour")
  assert.ok(Object.values(halves[0].changes).includes("Portuguesa"))
  assert.ok(Object.values(halves[0].changes).includes("Calabresa"))
  assert.equal(accept(order("pizza média de calabresa com cheddar extra", pizza), "extra")[0].changes["+Cheddar"], "inteira")
  const changed = order("pizza média metade calabresa metade portuguesa sem ovo", pizza)
  const ingredient = clarify(changed.cart, "", changed.answer!.choices![0].id, sale)
  assert.match(ingredient!.body, /ovo/i)
  assert.equal(changed.cart.review!.checks[0].kind, "fixed")
  const onion = of(pizza.name).groups[0].options[1].parts.find(p => p.name === "Cebola")!
  const previous = onion.removable
  try {
    onion.removable = true
    assert.equal(accept(order("pizza média de calabresa sem cebola", pizza), "ingredient")[0].changes["-Cebola"], "remove")
    assert.equal(order("pizza média de calabresa sem cebola", { ...pizza, without: ["Cebola"] }).answer, undefined)
  } finally { onion.removable = previous }
})

test("clarifications are scoped to one discrepancy and menu revision at a time", () => {
  const { cart, answer } = order("dois x-tudo e duas guaravitas", { name: "X-tudo" })
  const first = answer!.choices![0].id
  const next = clarify(cart, "", first, sale)
  assert.match(next!.body, /Guaravita/i)
  assert.equal(cart.lines[0].quantity, 2)
  assert.deepEqual(clarify(cart, "", first, sale), next)
  assert.deepEqual(clarify(cart, "sim", null, sale), next)
  assert.equal(cart.lines.length, 1)
  const include = next!.choices![0].id
  assert.ok(clarify(structuredClone(cart), "", include, { ...sale, menu: { ...sale.menu, version: 2 } })?.hand)
  assert.equal(clarify(cart, "", next!.choices![1].id, sale), undefined)
  assert.equal(cart.lines.length, 1)
  assert.equal(cart.review, undefined)
})

test("the order that went wrong: three add-ons nobody asked for, and the whole recipe", () => {
  const { cart, answer, lead } = order("1 linguiça com milho maio batata pagar no crédito rua padre boss 672", { name: dog.name, extras: ["Queijo prato", "Catupiry", "Bacon"] })
  assert.equal(answer, undefined); assert.deepEqual(plus(cart.lines[0].changes), [])
  assert.deepEqual(off(cart.lines[0].changes), dog.removable.filter(n => !["Milho", "Maionese", "Batata palha"].includes(n)).sort())
  assert.equal(lead, 'Cachorro quente (20cm) só com maionese, milho e batata palha. Se quiser completo, escreva "completo".')
})

test("no product takes an add-on, or loses an ingredient, that the customer never mentioned", () => {
  let checked = 0
  for (const item of items) for (const { label } of item.extras) {
    assert.deepEqual(plus(order("quero um " + item.name + ", pago no crédito, rua padre boss 672", { name: item.name, extras: [label] }).cart.lines[0].changes).filter(l => !item.name.includes(l)), [], item.name + " + " + label)
    assert.ok(mentioned(item, label, `um ${item.name} com ${label} extra`), label)
    const asked = order(`um ${item.name} com ${label} extra`, { name: item.name, extras: [label] }).cart.lines[0]
    assert.deepEqual(plus(asked.changes), [label], item.name + " + " + label); assert.deepEqual(off(asked.changes), [])
    checked++
  }
  assert.ok(checked > 80)
  for (const item of items.filter(i => i.removable.length)) {
    assert.deepEqual(off(order("um " + item.name, { name: item.name, without: [item.removable[0]] }).cart.lines[0].changes), [])
    assert.deepEqual(off(order(`um ${item.name} sem ${item.removable[0]}`, { name: item.name, without: [item.removable[0]] }).cart.lines[0].changes), [item.removable[0]])
  }
})

test("a list means only those, in every product that has ingredients to take off", () => {
  const some = items.filter(i => i.removable.length > 3); assert.ok(some.length > 6)
  for (const item of some) {
    const { cart, answer } = order(`um ${item.name} com milho, maionese e batata palha`, { name: item.name }), gone = off(cart.lines[0].changes)
    assert.equal(answer, undefined)
    for (const name of ["Milho", "Maionese", "Batata palha"]) assert.ok(!gone.includes(name))
    for (const name of ["Ketchup", "Ervilha", "Cebola crua", "Queijo ralado"]) assert.ok(gone.includes(name), item.name + " " + name)
    // What is sold as an add-on is what the sandwich is made of.
    for (const { label } of item.extras) assert.ok(!gone.includes(label), item.name + " lost " + label)
  }
})

test("what is not a list leaves the recipe whole", () => {
  for (const text of ["um x-tudo com bacon", "um x-tudo com bacon e ovo", "um x-tudo sem milho e sem ervilha", "um x-tudo completo com milho e batata", "um x-tudo com tudo", "um x-tudo com mais milho e batata", "um x-tudo", "um x-tudo pra rua do milho 12, perto da batata"])
    assert.equal(listed(of("X-tudo"), parts(text, 1)![0]), null, text)
  assert.equal(listed(dog, "um cachorro quente com queijo prato"), null)
  assert.deepEqual(listed(dog, "um cachorro quente com queijo ralado e milho")!.keep, ["Milho", "Queijo ralado"])
  // One alone may only be praise for what comes, so it is asked.
  const one = order("um cachorro quente com milho", { name: dog.name })
  assert.equal(one.answer?.asked, "only"); assert.match(one.answer!.body, /só com milho ou completo\?/); assert.deepEqual(off(one.cart.lines[0].changes), [])
  assert.ok(one.cart.only!.remove.includes("Ketchup"))
  assert.equal(order("um cachorro quente só com milho", { name: dog.name }).answer, undefined)
})

test("several items keep their own lists, and in doubt nothing is taken off", () => {
  const { cart } = order("um cachorro quente com milho e maionese, um x-tudo e 2 guaravitas", { name: dog.name }, { name: "X-tudo" }, { name: "Guaravita", quantity: 2 })
  assert.ok(off(cart.lines[0].changes).includes("Ketchup")); assert.deepEqual(off(cart.lines[1].changes), [])
  assert.deepEqual(parts("dois x-tudo, um sem cebola", 2), ["dois x tudo", "um sem cebola"])
  assert.equal(parts("x-tudo e x-bacon com milho e batata", 2), null)
})

test("short and misspelt names count, and a shared word does not charge", () => {
  for (const [label, text] of [["Cheddar", "com chedar"], ["Catupiry", "com catupiri"], ["Bacon", "com bacom"], ["Queijo prato", "com queijo prato"], ["Queijo prato", "queijo extra"]]) assert.ok(mentioned(dog, label, text), text)
  for (const [label, text] of [["Queijo prato", "com queijo"], ["Bacon", "rua padre boss"], ["Catupiry", "que tal"], ["Presunto", "qual o preço"]]) assert.ok(!mentioned(dog, label, text), text)
})

const pizza = of("Pizza Gigante 45cm"), soda = pizza.groups.find(g => g.label === "Refrigerante")!.options[1].label, withSoda = { "1ª metade": "Portuguesa", "2ª metade": "Portuguesa", Refrigerante: soda }
const lineOf = (item: MenuItem, changes: Record<string, string> = {}, quantity = 1) => ({ id: "l-" + item.id, productId: item.id, quantity, changes })
test("a choice such as the drink of a pizza is taken off like anything else", () => {
  let checked = 0
  for (const item of items) for (const group of item.groups) {
    const none = group.options.find(o => o.label.startsWith("Sem ")), other = group.options.find(o => !o.label.startsWith("Sem "))
    if (!none || !other || none.label.includes(" ou ")) continue
    for (const text of ["Tira o refri", "sem refrigerante", "não quero o refri", "pode tirar o refrigerante por favor", "tira o guaraná"]) {
      assert.deepEqual(onlyTakesOff([lineOf(item, { [group.label]: other.label })], items, text), { line: "l-" + item.id, set: { [group.label]: none.label } }, item.name + ": " + text)
      checked++
    }
  }
  assert.equal(checked, 15)
  // Of two things in one choice, only what was named goes, and that is for the model or a person.
  const fries = of("Batata grande 465g")
  assert.deepEqual(choicesOff(fries, { Cobertura: "Com cheddar e Catupiry" }, "tira o cheddar"), [])
  assert.equal(choicesOff(fries, { Cobertura: "Com cheddar" }, "tira o cheddar").length, 1)
  assert.equal(choicesOff(fries, { Cobertura: "Com cheddar e Catupiry" }, "sem cheddar e sem catupiry").length, 1)
})
test("in any doubt the message is read whole", () => {
  const cart = [lineOf(pizza, withSoda)]
  for (const text of ["troca o refri por coca", "tira o refri e paga no pix", "tira a cebola", "tira o tomate e o refri", "com refri", "mais um refri", "tira tudo", "um x-tudo sem refri"]) assert.equal(onlyTakesOff(cart, items, text), null, text)
  assert.equal(onlyTakesOff([...cart, lineOf(of("Pizza Família 40cm"), withSoda)], items, "tira o refri"), null, "two pizzas with one each")
  assert.equal(onlyTakesOff([...cart, lineOf(of("Refrigerante 2l ou 1,5l"))], items, "tira o refri"), null, "or the bottle on its own")
  assert.equal(onlyTakesOff([lineOf(pizza, { ...withSoda, Refrigerante: "Sem refrigerante" })], items, "tira o refri"), null)
  // A whole item of its own.
  assert.deepEqual(onlyTakesOff([...cart, lineOf(of("Guaravita"))], items, "tira a guaravita"), { line: "l-" + of("Guaravita").id })
  assert.equal(onlyTakesOff([lineOf(of("Guaravita"), {}, 3)], items, "tira a guaravita"), null, "how many of the three is not said")
  assert.deepEqual(takenOff("sem cebola com bacon, e tira o ovo"), ["cebola", "e", "o", "ovo"].filter(w => w !== "e"))
})
test("whoever takes something off is never offered things to add", () => {
  const { cart, answer } = order("tira o refri", { name: pizza.name, choices: [{ group: 1, option: pizza.groups[0].options.findIndex(o => o.label === "Portuguesa") + 1, quantity: 1, half: "both" }, { group: 2, option: 2, quantity: 1, half: "both" }], note: "sem refri" })
  assert.equal(answer, undefined); assert.equal(cart.lines[0].changes.Refrigerante, "Sem refrigerante")
  const asked = order("tira o abacaxi", { name: pizza.name, note: "sem abacaxi" }).answer; assert.doesNotMatch(asked!.body, /acrescentar/)
  assert.deepEqual(removals(pizza, withSoda).slice(0, 1), ["refrigerante"])
})

const relish = ["Cebola crua", "Pimentão cru", "Tomate cru"]
test("molho is the tomato, onion and pepper of every burger and hot dog, and the sauce of a pizza", () => {
  const with3 = items.filter(i => relish.every(name => i.removable.includes(name))); assert.ok(with3.length >= 9)
  for (const item of with3) {
    assert.deepEqual(relishOf(item).sort(), relish, item.name)
    // As the model answered: the two it knew, and a doubt. Or the word itself, or nothing at all about it.
    for (const more of [{ without: ["Milho", "Ervilha"] }, { without: ["Milho", "Ervilha", "Molho"] }]) {
      const { cart } = order(`quero 1 ${item.name} sem milho ervilha molho, vou retirar`, { name: item.name, ...more })
      assert.deepEqual(off(cart.lines[0].changes), [...relish, "Ervilha", "Milho"].sort(), item.name)
    }
    assert.deepEqual(Object.keys(onlyTakesOff([lineOf(item)], items, "tira o molho")!.set!).sort(), relish.map(n => "-" + n))
    // Asked for, it stays with whatever else was.
    assert.deepEqual(off(order(`um ${item.name} com milho e molho`, { name: item.name }).cart.lines[0].changes).filter(n => [...relish, "Milho"].includes(n)), [])
    assert.ok(off(order(`um ${item.name} com milho e molho`, { name: item.name }).cart.lines[0].changes).includes("Ketchup"))
    assert.deepEqual(off(order("um " + item.name, { name: item.name }).cart.lines[0].changes), [])
  }
  // One letter away from milho, and another thing.
  const kept = order("um x-duplo com molho e batata palha", { name: "X-duplo" }).cart.lines[0].changes; assert.ok("-Milho" in kept); assert.ok(!("-Tomate cru" in kept) && !("-Batata palha" in kept))
  assert.deepEqual(off(order("um x-duplo sem molho", { name: "X-duplo" }).cart.lines[0].changes), relish)
  for (const item of items.filter(i => i.name.startsWith("Pizza"))) { assert.deepEqual(relishOf(item), []); assert.equal(onlyTakesOff([lineOf(item)], items, "tira o molho"), null) }
  // Beside a pizza it may be either, unless each item can be told apart.
  const burger = of("X-duplo"); assert.equal(onlyTakesOff([lineOf(burger), lineOf(pizza, withSoda)], items, "tira o molho"), null)
  const two = order("uma gigante sem molho e um x-duplo", { name: pizza.name }, { name: burger.name }).cart.lines; assert.deepEqual(off(two[1].changes), [])
  assert.deepEqual(off(order("uma gigante e um x-duplo sem molho", { name: pizza.name }, { name: burger.name }).cart.lines[1].changes), relish)
})

// The shapes of what real customers write, with nothing of theirs in it (owner, 2026-12-28).
const left = (text: string, name: string) => { const { cart, answer } = order(text, { name, quantity: parseInt(text, 10) || 1 }); const gone = off(cart.lines[0].changes), item = of(name); return { keeps: item.removable.filter(n => !gone.includes(n)).sort(), asked: answer?.asked } }
test("catchup and parmesão are what these customers call them", () => {
  for (const word of ["catchup", "katchup", "ketchup", "catchap", "ketchap", "quetchup"]) assert.deepEqual(left(`1 x burguer so com maionese ${word} e batata`, "X-burguer").keeps, ["Batata palha", "Ketchup", "Maionese"], word)
  assert.deepEqual(left("um x-duplo sem catchup e sem parmesao", "X-duplo").keeps, of("X-duplo").removable.filter(n => !["Ketchup", "Queijo ralado"].includes(n)).sort())
  // Neither the ones in a bottle nor the tomato and onion: which ones is asked (owner, 2026-12-28).
  assert.deepEqual(left("um x-tudo sem molhos", "X-tudo"), { keeps: [...of("X-tudo").removable].sort(), asked: "sauces" })
  for (const text of ["um x-tudo sem molho cru", "um x-tudo sem molho"]) assert.deepEqual(left(text, "X-tudo").keeps, of("X-tudo").removable.filter(n => !relish.includes(n)).sort())
  assert.deepEqual(left("um x-duplo so com molho cru", "X-duplo").keeps, relish)
})
test("só is only what follows it, down to the bread and the meat", () => {
  assert.deepEqual(left("2 x burguer somente carne e queijo", "X-burguer").keeps, ["Queijo prato"])
  assert.deepEqual(left("1 x duplo so carne queijo e ketchup", "X-duplo").keeps, ["Ketchup", "Queijo prato"])
  assert.deepEqual(left("um x-tudo só com carne e queijo", "X-tudo").keeps, ["Queijo prato"], "the bacon and the egg go too")
  assert.deepEqual(left("1 cachorro quente somente com pao salsicha e batata palha", dog.name).keeps, ["Batata palha"])
  for (const text of ["1 com linguica e batata palha somente", "2 com salsicha tomate pimentao milho e batata palha somente por favor"]) assert.equal(left(text, dog.name).asked, undefined)
  assert.deepEqual(left("1 hamburguer somente carne", "Hambúrguer").keeps, [])
  // It counts sandwiches here, and not what goes in.
  for (const text of ["só um cachorro quente de linguiça", "e somente um x-bacon por favor", "so quero 1 de linguica"]) { const name = text.includes("bacon") ? "X-bacon" : dog.name; assert.deepEqual(left(text, name).keeps, [...of(name).removable].sort(), text) }
  // Just the sausage, or just that kind of hot dog.
  assert.equal(left("1 de salsicha apenas", dog.name).asked, "only")
})
test("lists, care and completo as they are really written", () => {
  const four = ["Batata palha", "Ketchup", "Maionese", "Milho"]
  for (const text of ["2 cachorros quentes batata ketchup maionese e milho", "1x cachorro quente batata catchup maionese e milho", "4 salsicha serao batata ketchup maionese e milho"]) assert.deepEqual(left(text, dog.name).keeps, four, text)
  assert.deepEqual(left("1 x burguer so com maionese catchup batata e cebola pode capricha na cebola", "X-burguer").keeps, ["Batata palha", "Cebola crua", "Ketchup", "Maionese"])
  // Asked for by name, it stays, whatever "molho" would take.
  assert.deepEqual(left("1 com salsicha milho tomate e batata palha sem molho", dog.name).keeps, ["Batata palha", "Milho", "Tomate cru"])
  assert.deepEqual(left("1 com salsicha tomate batata palha milho e pimentao e sem molhos por favor", dog.name).keeps, ["Batata palha", "Milho", "Pimentão cru", "Tomate cru"])
  for (const text of ["1 cachorro quente completo", "2 de salsicha completos", "1 cachorro quente completo sem mostarda"]) assert.deepEqual(left(text, dog.name).keeps, dog.removable.filter(n => !text.includes("mostarda") || n !== "Mostarda").sort(), text)
  assert.deepEqual(left("um cachorro quente so sem mostarda o resto completo", dog.name).keeps, dog.removable.filter(n => n !== "Mostarda").sort())
  assert.deepEqual(left("1 cachorro quente de linguica sem milho ervilha pimentao e maionese", dog.name).keeps, dog.removable.filter(n => !["Milho", "Ervilha", "Pimentão cru", "Maionese"].includes(n)).sort())
})

// What the real model answered to messages like these, on 2026-12-28.
test("the same thing twice is one, and the straw potato is no portion of fries", () => {
  const text = "2 com salsicha tomate pimentao milho e batata palha somente", twice = unsure("missing", dog.name, "tomate pimentao milho e batata palha somente", () => order(text, { name: dog.name, quantity: 2 }, { name: dog.name, quantity: 2 }))
  assert.equal(twice.answer, undefined); assert.deepEqual(twice.cart.lines.map(l => l.quantity), [2]); assert.deepEqual(off(twice.cart.lines[0].changes), dog.removable.filter(n => !["Tomate cru", "Pimentão cru", "Milho", "Batata palha"].includes(n)).sort())
  const fries = unsure("addon", "X-duplo", "ketchup maionese e milho", () => order("1x x duplo batata ketchup maionese e milho", { name: "X-duplo" }, { name: "Batata pequena 145g" }))
  assert.equal(fries.answer, undefined); assert.deepEqual(fries.cart.lines.map(l => l.name), ["X-duplo"]); assert.ok(off(fries.cart.lines[0].changes).includes("Mostarda"))
  for (const real of ["um x-duplo com milho e maionese e uma batata pequena", "x duplo completo, batata frita media", "um x-tudo e a batata"]) assert.equal(order(real, { name: "X-duplo" }, { name: "Batata pequena 145g" }).cart.lines.length, 2, real)
  assert.equal(order("um x-tudo e um x-tudo sem ovo", { name: "X-tudo" }, { name: "X-tudo" }).cart.lines.length, 2)
})
test("one without this and the other without that", () => {
  const apart = order("2 cachorros quentes de linguica, um sem pimentao e o outro sem cebola", { name: dog.name }, { name: dog.name, without: ["Cebola crua", "Pimentão cru"] }).cart.lines
  assert.deepEqual(apart.map(l => off(l.changes)), [["Pimentão cru"], ["Cebola crua"]])
  const relished = unsure("removal", "X-tudo", "um com molho cru e outro sem", () => order("2x x tudo um com molho cru e outro sem", { name: "X-tudo" }, { name: "X-tudo" }))
  assert.equal(relished.answer, undefined); assert.deepEqual(relished.cart.lines.map(l => off(l.changes)), [[], relish])
})
test("what one hot dog goes without is not taken off the other", () => {
  // Owner, 2026-12-29: a hot dog without molho came without milho and ervilha too, which were of the other one.
  const molho = ["Tomate cru", "Cebola crua", "Pimentão cru"], grains = ["Milho", "Ervilha", "Cebola crua"], both = [...new Set([...grains, ...molho])], sorted = [molho, grains].map(l => [...l].sort())
  const linguica = [{ group: 1, option: dog.groups[0].options.findIndex(o => o.label === "Linguiça") + 1, quantity: 1, half: "both" as const }], coca = { name: "Lata", quantity: 2, choices: [{ group: 1, option: 1, quantity: 1, half: "both" as const }] }
  const hot = (without: string[], quantity = 1) => ({ name: dog.name, quantity, without, choices: linguica })
  const dogs = (lines: { name: string; quantity: number; changes: Record<string, string> }[]) => lines.filter(l => l.name === dog.name).map(l => off(l.changes))
  for (const text of ["cachorro quente de linguiça sem molho\n2 coca\ncachorro quente de linguiça sem milho ervilha e cebola", "1 cachorro quente linguiça sem molho e outro sem milho, ervilha e cebola e 2 coca lata",
    "2 cachorros quentes de linguiça e 2 cocas. um sem molho, o outro sem milho ervilha e cebola", "cachorro quente de linguiça sem tomate, cebola e pimentão. outro sem milho, sem ervilha, sem cebola. duas latas de coca"])
    for (const [a, b] of [[molho, grains], [both, grains], [molho, both], [both, both]]) assert.deepEqual(dogs(order(text, hot(a), coca, hot(b)).cart.lines), sorted, text)
  // One more, later, and the form changes the first one as well.
  const first = order("um cachorro quente de linguiça sem molho", hot(molho)).cart, at = items.indexOf(dog) + 1
  const later = (text: string, set: string[], add: string[]) => dogs(applyDecision(first, { intent: "order", type: null, address: null, payment: null, change: null, name: null, doubt: null, category: null,
    edits: [{ op: "set", line: 1, product: at, quantity: 1, without: set, choices: linguica, extras: [], note: null }, { op: "add", line: null, product: at, quantity: 1, without: add, choices: linguica, extras: [], note: null }] }, text, sale, []).cart.lines)
  for (const text of ["mais um cachorro quente de linguiça sem milho, ervilha e cebola", "e outro sem milho ervilha e cebola"]) for (const set of [grains, both]) assert.deepEqual(later(text, set, grains), sorted, text)
  // Said of both, or of the first one too, it stays on both.
  assert.deepEqual(later("tira o milho e manda mais um cachorro quente de linguiça sem milho", [...molho, "Milho"], ["Milho"]), [[...molho, "Milho"].sort(), ["Milho"]])
  assert.deepEqual(later("mais um cachorro quente de linguiça, os dois sem milho", [...molho, "Milho"], ["Milho"]), [[...molho, "Milho"].sort(), ["Milho"]])
  for (const text of ["cachorro quente de linguiça sem milho\n2 coca\ncachorro quente de linguiça sem milho", "2 cachorros quentes de linguiça e 2 cocas. um sem milho, o outro também sem milho"])
    assert.deepEqual(dogs(order(text, hot(["Milho"]), coca, hot(["Milho"])).cart.lines), [["Milho"], ["Milho"]], text)
  assert.deepEqual(dogs(order("2 cachorros quentes de linguiça e 2 cocas, os dois sem milho", hot(["Milho"], 2), coca).cart.lines), [["Milho"]])
})
test("what is said of both hot dogs stays on both, with other things in the order", () => {
  const linguica = [{ group: 1, option: dog.groups[0].options.findIndex(o => o.label === "Linguiça") + 1, quantity: 1, half: "both" as const }], coca = { name: "Lata", quantity: 2, choices: [{ group: 1, option: 1, quantity: 1, half: "both" as const }] }
  const hot = (without: string[], quantity = 1) => ({ name: dog.name, quantity, without, choices: linguica })
  const dogs = (text: string, ...edits: Parameters<typeof order>[1][]) => order(text, ...edits).cart.lines.filter(l => l.name === dog.name).map(l => off(l.changes))
  // The first words are about the two, and "um" is one of them.
  for (const text of ["dois cachorros quentes de linguiça sem milho, um sem ervilha e 2 cocas", "2 cocas e dois cachorros quentes de linguiça sem milho, um sem ervilha"])
    for (const edits of [[hot(["Milho"]), hot(["Milho", "Ervilha"]), coca], [coca, hot(["Milho"]), hot(["Milho", "Ervilha"])]]) assert.deepEqual(dogs(text, ...edits), [["Milho"], ["Ervilha", "Milho"]], text)
  assert.deepEqual(dogs("dois cachorros quentes de linguiça sem milho, um sem ervilha", hot(["Milho"]), hot(["Milho", "Ervilha"])), [["Milho"], ["Ervilha", "Milho"]])
  assert.deepEqual(dogs("três cachorros quentes de linguiça sem milho, um sem ervilha e 2 cocas", hot(["Milho"], 2), hot(["Milho", "Ervilha"]), coca), [["Milho"], ["Ervilha", "Milho"]])
  assert.deepEqual(dogs("dois cachorros quentes de linguiça, um sem milho e 2 cocas", hot([]), hot(["Milho"]), coca), [[], ["Milho"]])
  // The last words are about the two.
  for (const text of ["2 cachorros quentes de linguiça e 2 cocas, os dois sem milho", "2 cachorros quentes de linguiça e 2 cocas, os dois cachorros sem milho"])
    for (const edits of [[hot(["Milho"]), coca, hot(["Milho"])], [hot(["Milho"]), hot(["Milho"]), coca]]) assert.deepEqual(dogs(text, ...edits), [["Milho"], ["Milho"]], text)
  const pair = order("dois cachorros quentes de linguiça, um x-tudo e 2 cocas, os dois sem milho", hot(["Milho"]), hot(["Milho"]), { name: "X-tudo" }, coca).cart.lines
  assert.deepEqual(pair.map(l => off(l.changes)), [["Milho"], ["Milho"], [], []])
  // Another sandwich, or one hot dog more, is not one of the two.
  const mixed = order("dois cachorros quentes de linguiça sem milho, um x-tudo sem ervilha e 2 cocas", hot(["Milho"], 2), { name: "X-tudo", without: ["Ervilha"] }, coca).cart.lines
  assert.deepEqual(mixed.map(l => off(l.changes)), [["Milho"], ["Ervilha"], []])
  assert.deepEqual(dogs("dois cachorros quentes de linguiça sem milho, mais um cachorro quente de linguiça sem ervilha e 2 cocas", hot(["Milho"], 2), hot(["Ervilha"]), coca), [["Milho"], ["Ervilha"]])
  assert.deepEqual(order("um cachorro quente de linguiça, um x-tudo e 2 cocas, os dois sem milho", hot(["Milho"]), { name: "X-tudo", without: ["Milho"] }, coca).cart.lines.map(l => off(l.changes)), [["Milho"], ["Milho"], []])
})
test("what the words already answer is not asked, and what the model takes off on its own stays", () => {
  const cru = unsure("missing", dog.name, "molho cru", () => order("1 cachorro de salsicha sem mostarda com molho cru", { name: dog.name, without: ["Mostarda"] })); assert.equal(cru.answer, undefined); assert.deepEqual(off(cru.cart.lines[0].changes), ["Mostarda"])
  const meat = unsure("addon", "X-duplo", "só carne", () => order("1 x duplo so carne queijo e ketchup", { name: "X-duplo" })); assert.equal(meat.answer, undefined); assert.deepEqual(off(meat.cart.lines[0].changes), of("X-duplo").removable.filter(n => !["Queijo prato", "Ketchup"].includes(n)).sort())
  assert.deepEqual(off(order("1 x tudo sem molho sem mostarda", { name: "X-tudo", without: ["Ketchup", "Maionese", "Mostarda"] }).cart.lines[0].changes), [...relish, "Mostarda"].sort())
  // What cannot be read is still the model's to say, and a real doubt is still asked.
  assert.deepEqual(off(order("um x-tudo sem salada", { name: "X-tudo", without: ["Tomate cru"] }).cart.lines[0].changes), ["Tomate cru"])
  assert.ok(unsure("missing", dog.name, "purê", () => order("um cachorro quente com purê", { name: dog.name })).answer)
  assert.ok(unsure("addon", "Hambúrguer", "bacon", () => order("1 hamburguer com bacon", { name: "Hambúrguer" })).answer)
  assert.match(unsure("product", "Refrigerante 2l ou 1,5l", "coca 600ml", () => order("dois x burguer e uma coca 600ml", { name: "X-burguer", quantity: 2 })).answer!.body, /Não encontrei "coca 600ml"/)
})
test("the courtesy before the first quantity is no item", () => {
  for (const open of ["quero", "oi, boa noite! eu gostaria de", "me ve", "vou querer", "pode mandar pra mim"]) {
    assert.deepEqual(parts(open + " 1 x-duplo sem milho e um x-tudo", 2)?.map(p => /x (duplo|tudo)/.exec(p)?.[1]), ["duplo", "tudo"], open)
    assert.equal(order(open + " 2 de linguica completos", { name: dog.name, quantity: 2 }, { name: dog.name, quantity: 2 }).cart.lines.length, 1, open)
  }
})
test("troco is money, and does not cancel what was left out", () => {
  // Picking it up takes nothing off.
  assert.deepEqual(takenOff("pra retirar no balcão um misto quente no pão de hambúrguer"), []); assert.deepEqual(takenOff("vou retirar aí 2 x-tudo sem milho"), ["milho"]); assert.ok(takenOff("quero retirar o ovo e a cebola").includes("cebola")); assert.ok(takenOff("pra retirar um ovo").includes("ovo"))
  assert.deepEqual(takenOff("um x-duplo sem milho, dinheiro troco 100"), ["milho"]); assert.deepEqual(takenOff("troca o refri por coca"), [])
  assert.deepEqual(off(order("um x-duplo sem milho ervilha e um guaravita, troco pra 50", { name: "X-duplo", without: ["Milho", "Ervilha"] }, { name: "Guaravita" }).cart.lines[0].changes), ["Ervilha", "Milho"])
})

test("one too many, a name that only looks alike, and a sausage without its hot dog", () => {
  const text = "2 cachorros quentes de linguica, um sem pimentao e o outro sem cebola", three = order(text, { name: dog.name }, { name: dog.name, without: ["Pimentão cru"] }, { name: dog.name, without: ["Cebola crua"] }).cart.lines
  assert.deepEqual(three.map(l => off(l.changes)), [["Pimentão cru"], ["Cebola crua"]])
  assert.equal(order("3 x-tudo, um sem ovo, um sem bacon e outro completo", { name: "X-tudo", without: ["Ovo"] }, { name: "X-tudo", without: ["Bacon"] }, { name: "X-tudo" }).cart.lines.length, 3)
  assert.deepEqual(order("2 guaravitas e um x bacon", { name: "Guaraviton", quantity: 2 }, { name: "X-bacon" }).cart.lines.map(l => [l.name, l.quantity]), [["Guaravita", 2], ["X-bacon", 1]])
  assert.deepEqual(order("um guaraviton", { name: "Guaraviton" }).cart.lines.map(l => l.name), ["Guaraviton"])
  for (const [said, kind, quantity] of [["2 de salsicha completos", "Salsicha", 2], ["01 de linguiça sem ervilha", "Linguiça", 1], ["quero dois de linguica", "Linguiça", 2]] as const) {
    const { cart, answer } = unsure("missing", dog.name, said, () => order(said)); assert.equal(answer, undefined, said); assert.deepEqual(cart.lines.map(l => [l.name, l.quantity, l.changes.Recheio]), [[dog.name, quantity, kind]])
    assert.deepEqual(off(cart.lines[0].changes), said.includes("ervilha") ? ["Ervilha"] : [])
  }
  assert.ok(unsure("missing", dog.name, "sushi", () => order("2 de sushi")).answer)
})
test("the words of a list given back as a note, and cheese where there is none", () => {
  for (const [said, name, note, keeps] of [["1 x duplo so carne queijo e ketchup", "X-duplo", "so carne queijo e ketchup", ["Ketchup", "Queijo prato"]], ["2 x burguer somente carne e queijo", "X-burguer", "somente carne e queijo", ["Queijo prato"]]] as const) {
    const { cart, answer } = order(said, { name, note, quantity: parseInt(said, 10) }); assert.equal(answer, undefined, said); assert.deepEqual(of(name).removable.filter(n => !off(cart.lines[0].changes).includes(n)).sort(), keeps)
  }
  assert.equal(order("1 cachorro de salsicha sem mostarda com molho cru", { name: dog.name, without: ["Mostarda"], note: "com molho cru" }).answer, undefined)
  // The one that already comes with it (owner, 2026-12-28), and only when nothing else differs.
  for (const extras of [[], ["Queijo prato"]]) {
    const { cart, answer, lead } = order("1 hamburguer somente carne e queijo", { name: "Hambúrguer", extras }); assert.equal(answer, undefined)
    assert.deepEqual([cart.lines[0].name, plus(cart.lines[0].changes), of("X-burguer").removable.filter(n => !off(cart.lines[0].changes).includes(n))], ["X-burguer", [], ["Queijo prato"]]); assert.match(lead!, /Anotei X-burguer, que já vem com queijo prato/i)
    assert.deepEqual(order("um hamburguer com queijo sem milho", { name: "Hambúrguer", extras, without: ["Milho"] }).cart.lines.map(l => [l.name, off(l.changes)]), [["X-burguer", ["Milho"]]])
  }
  assert.deepEqual(unsure("addon", "Hambúrguer", "queijo", () => order("1 hamburguer com queijo", { name: "Hambúrguer" })).answer, undefined)
  assert.deepEqual(order("um cachorro quente com queijo prato", { name: dog.name, extras: ["Queijo prato"] }).cart.lines.map(l => [l.name, plus(l.changes)]), [[dog.name, ["Queijo prato"]]])
  assert.equal(order("um hamburguer com queijo extra", { name: "Hambúrguer", extras: ["Queijo prato"] }).cart.lines[0].name, "Hambúrguer")
  assert.equal(order("um hamburguer", { name: "Hambúrguer" }).cart.lines[0].name, "Hambúrguer")
})
test("pizza pequena is the smallest one, and a small portion of fries stays what it is", () => {
  for (const [text, next] of [["uma pizza pequena de calabresa", "uma pizza média de calabresa"], ["uma pequena de calabresa", "uma média de calabresa"], ["2 pizzas pequenas", "2 pizzas médias"]]) assert.deepEqual(smallest(items, text), { text: next, name: "Pizza Média 30cm" })
  for (const text of ["uma batata pequena", "pizza media e batata pequena", "uma pizza grande", "coca pequena"]) assert.equal(smallest(items, text), null, text)
  assert.equal(smallest([...items, { ...of("Pizza Média 30cm"), id: "x", name: "Pizza Pequena 25cm" }], "uma pizza pequena"), null)
})
test("which molhos each answer takes off", () => {
  assert.deepEqual([...saucesOf(of("X-tudo"), "raw")].sort(), relish); assert.deepEqual([...saucesOf(of("X-tudo"), "bottled")].sort(), ["Ketchup", "Maionese", "Mostarda"]); assert.equal(saucesOf(of("X-tudo"), "all").length, 6)
})
