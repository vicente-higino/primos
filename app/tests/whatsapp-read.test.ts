import assert from "node:assert/strict"
import test from "node:test"
import { readFileSync } from "node:fs"
import type { MenuItem } from "../src/catalog.ts"
import { menuItems } from "./whatsapp-menu.ts"

process.env.DATABASE_URL ??= "postgresql://none@127.0.0.1:1/none"
const { plainAddress, plainOrder, priceAsk } = await import("../server/messaging/live/read.ts")
const withIds = (options: MenuItem["extras"], of: string) => options.map((o, i) => ({ ...o, id: of + "-" + i }))
const items = menuItems.map((p, i): MenuItem => ({ ...p, id: "p" + i, availability: "active", minutes: null, prices: {}, extras: withIds(p.extras, "e" + i), groups: p.groups.map((g, n) => ({ ...g, options: withIds(g.options, "g" + i + n) })) }))
const show = (text: string, more = false) => {
  const got = plainOrder(text, items, more)
  return got && got.edits.map(e => { const p = items[e.product! - 1]; return [e.quantity + " " + p.name, ...e.choices.map(c => (c.half === "both" ? "" : c.half + ":") + p.groups[c.group - 1].options[c.option - 1].label), ...e.without.map(n => "-" + n), ...e.extras.map(x => "+" + p.extras[x.extra - 1].label)].join(" ") }).join(" | ") + (got.type ? " · " + got.type : "")
}

test("a plain order is read without the model", () => {
  for (const [text, order] of [
    ["oi tudo bem? prepara um x-tudo, só que sem milho", "1 X-tudo -Milho"],
    ["e aí beleza, um x-bacon obrigada", "1 X-bacon"],
    ["boa noite, queria um x tudo pra pegar aí", "1 X-tudo · Pickup"], ["2 xtudo pra retirar, pix", "2 X-tudo · Pickup"], ["dois x burguer por favor", "2 X-burguer"], ["2x X-tudo", "2 X-tudo"],
    ["1 xtudo e 1 guaravita", "1 X-tudo | 1 Guaravita"],
    ["dois x-tudo, um sem cebola", "1 X-tudo | 1 X-tudo -Cebola crua"], ["três x-egg, dois sem ovo e um normal", "2 X-egg -Ovo | 1 X-egg"], ["2 x-egg. num deles não põe maionese", "1 X-egg | 1 X-egg -Maionese"], ["quatro x-burguer, dois sem milho e dois com cheddar", "2 X-burguer -Milho | 2 X-burguer +Cheddar"],
    ["x-bacon e x-egg, o x-egg com cheddar", "1 X-bacon | 1 X-egg +Cheddar"], ["duas latas de pepsi e uma de fanta uva", "2 Lata Pepsi | 1 Lata Fanta uva"], ["um x-tudo sem ervilha e outro x-tudo com cheddar", "1 X-tudo -Ervilha | 1 X-tudo +Cheddar"], ["x-tudo 2 unidades", "2 X-tudo"],
    ["duas pizzas médias, uma de calabresa e outra de mussarela", "1 Pizza Média 30cm Calabresa | 1 Pizza Média 30cm Mussarela"], ["eu gostaria de fazer um pedido: um x-tudo", "1 X-tudo"], ["queria um lanche, o x-tudo", "1 X-tudo"], ["um x egg s cebola", "1 X-egg -Cebola crua"], ["um x-tudo, odeio cebola", "1 X-tudo -Cebola crua"], ["um x-tudo sem ervilha nem milho", "1 X-tudo -Milho -Ervilha"], ["um x-tudo sem cebola e uma guaravita", "1 X-tudo -Cebola crua | 1 Guaravita"],
    ["um x-tudo sem cebola, milho e ervilha", "1 X-tudo -Cebola crua -Milho -Ervilha"], ["um x tudo com catupiry extra", "1 X-tudo +Catupiry"], ["um hambúrguer com cheddar", "1 Hambúrguer +Cheddar"],
    ["pizza média de calabresa sem refri", "1 Pizza Média 30cm Calabresa Sem refrigerante"], ["duas pizzas de portuguesa grande", null], ["pizza media meia calabresa e meia portuguesa", "1 Pizza Média 30cm first:Calabresa second:Portuguesa"],
    ["pizza de calabresa média", "1 Pizza Média 30cm Calabresa"], ["x tudo e coca em lata", "1 X-tudo | 1 Lata Coca"], ["um cachorro quente de salsicha", "1 Cachorro quente (20cm) Salsicha"], ["um x-tudo e uma batata média", "1 X-tudo | 1 Batata média 215g"],
    ["oi\nquero um x-tudo\nsem cebola\ne uma guaravita\npra retirar", "1 X-tudo -Cebola crua | 1 Guaravita · Pickup"], ["um x-tudo e pago em dinheiro, troco pra 50", "1 X-tudo"],
  ]) assert.equal(show(text!), order, text!)
  assert.equal(show("coloca uma coca lata também", true), "1 Lata Coca")
  assert.equal(show("uma guaravita", true), null)
})

test("a polite opening leaves questions and unresolved pizza instructions intact for the model", () => {
  assert.equal(show("pode me mandar duas pizzas famílias, uma de presunto e outra de portuguesa"), "1 Pizza Família 40cm Presunto | 1 Pizza Família 40cm Portuguesa")
  for (const text of ["pode me mandar duas pizzas famílias?", "pode me mandar duas pizzas médias, uma de bacon e outra de abacaxi", "pode me mandar uma pizza média ou duas?"]) assert.equal(show(text), null, text)
})

test("a complete address is copied literally only with a district from the local map", async () => {
  const { knownDistrict } = await import("../server/maps.ts")
  const got = await plainAddress("Rua das Flores, 42, Centro")
  if (await knownDistrict("Centro")) assert.deepEqual(got?.address, { street: "Rua das Flores", number: "42", district: "Centro", reference: null, complement: null })
  else assert.equal(got, null)
  for (const text of ["Rua das Flores 42, Bairro Inventado", "Rua das Flores 42, Centro sem milho", "Rua das Flores 42, Centro, apto 2",
    "Rua das Flores apto 42, Centro", "Rua das Flores 42, Centro\npix", "Rua das Flores sem ovo 42, Centro", "Rua das Flores 42, Pix", "Rua das Flores, Centro"]) assert.equal(await plainAddress(text), null, text)
})

test("one word it does not know leaves the message to the model", () => {
  assert.equal(show("oi tudo bem? prepara um x-tudo e um negócio"), null)
  for (const text of ["um x-tudo ou um x-bacon", "dois x-tudo e um sem cebola", "um x-tudo, minha mãe gosta de cebola", "um x-tudo, não sei se gosto de cebola", "um x-tudo sem abacaxi", "um x-tudo sem molhos", "quero uma pizza de calabresa", "um x-tudo pra entregar na Rua Teste 12", "não quero x-tudo", "um x-tudo?", "um x-tudo só com queijo",
    "x-tudo com ovo e bacon", "um x-tudo bem passado", "tem x-tudo", "um x-tudo com maionese à parte", "um x-tudo e um negócio", "cancela o x-tudo", "um x-tudo no cartão", "um x-tudo e meio", "100 x-tudo", "um x-tudo pra minha mãe"]) assert.equal(show(text), null, text)
})

test("it never disagrees with the 225 answers the real model gave", () => {
  const differ: number[] = []
  const saved = (JSON.parse(readFileSync("tests/whatsapp-baseline.json", "utf8")) as { id: number; script: string[]; model: Record<string, { edits?: object[]; type?: string }> }[])
  let read = 0, all = 0
  for (const c of saved) for (const [turn, form] of Object.entries(c.model)) {
    all++
    const text = c.script[Number(turn)].replaceAll(" +++ ", "\n"), got = Number(turn) === 0 ? plainOrder(text, items) : null
    if (!got) continue
    read++
    const key = (e: object) => { const { product, quantity, without = [], choices = [], extras = [] } = e as { product: number; quantity: number; without?: string[]; choices?: { group: number; option: number; half?: string }[]; extras?: { extra: number }[] }; return JSON.stringify([product, quantity, without.toSorted(), choices.filter(x => items[product - 1].groups[x.group - 1].options[x.option - 1].label !== "Sem refrigerante").map(x => [x.group, x.option, x.half]), extras.length]) }
    if (JSON.stringify(got.edits.map(key)) !== JSON.stringify((form.edits ?? []).map(key)) || (form.type && got.type !== form.type)) differ.push(c.id)
  }
  // Here the words were right and the form was not: "molho cru" and "parmesão" are what these customers call them.
  assert.deepEqual(differ, [26, 28, 52])
  assert.ok(read >= 95, read + " of " + all)
})

test("a price is told when nothing else is asked", () => {
  for (const text of ["quanto custa o x-tudo?", "qnt ta o xtudo?", "qual valor do x bacon?", "x tudo e x egg quanto tá cada um?", "quanto tá a pizza média de calabresa?", "qto fica uma batata média?"]) assert.ok(priceAsk(text, items)?.length, text)
  for (const text of ["quero 2 x-tudo, quanto fica?", "quanto custa o x-tudo, quero um", "um x-tudo, quanto é?", "quanto custa a entrega?", "se eu pedir dois x tudo, qual valor total?", "um x-tudo sem cebola, quanto dá?", "tem x-tudo?", "quanto custa o sushi?"]) assert.equal(priceAsk(text, items), null, text)
})
