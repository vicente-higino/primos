import assert from "node:assert/strict"
import test from "node:test"
import type { MenuItem } from "../src/catalog.ts"
import { menuItems } from "./whatsapp-menu.ts"

process.env.DATABASE_URL ??= "postgresql://none@127.0.0.1:1/none"
const { change } = await import("../server/messaging/live/change.ts")
const { howItGoes, spelled, whichShown } = await import("../server/messaging/live/speech.ts")

const withIds = (options: MenuItem["extras"], of: string) => options.map((o, i) => ({ ...o, id: of + "-" + i }))
const items = menuItems.map((p, i): MenuItem => ({ ...p, id: "p" + i, availability: "active", minutes: null, prices: {}, extras: withIds(p.extras, "e" + i), groups: p.groups.map((g, n) => ({ ...g, options: withIds(g.options, "g" + i + n) })) }))
/** "2 X-tudo -Cebola crua | 1 Lata Sabor=Coca" */
const cart = (text: string) => ({ lines: text.split(" | ").map((line, i) => {
  const [, quantity, rest] = /^(\d+) (.+)$/.exec(line)!, item = items.filter(p => rest === p.name || rest.startsWith(p.name + " ")).sort((a, b) => b.name.length - a.name.length)[0]
  const changes = Object.fromEntries(rest.slice(item.name.length).split(/ (?=[-+]|\dª metade=|(?!metade=)[^ =]+=)/).filter(Boolean).map(part => { const [key, value] = part.trim().split("="); return [key, value ?? "remove"] }))
  return { id: "l" + i, productId: item.id, name: item.name, quantity: Number(quantity), changes }
}) })
const show = (lines: { quantity: number; name: string; changes: Record<string, string> }[]) => lines.map(l => [l.quantity + " " + l.name, ...Object.entries(l.changes).map(([k, v]) => k.startsWith("-") ? k : k + "=" + v).sort()].join(" ")).join(" | ")
const read = (before: string, text: string, only?: string[], last?: string[]) => { const got = change({ ...cart(before), ...(last ? { last } : {}) }, items, text, only); return !got ? null : "doubt" in got ? "? " + got.doubt.titles.join(" / ") : show(got.lines) }
const raw = "-Tomate cru -Cebola crua -Pimentão cru"

test("short corrections preserve choices and refuse ambiguous targets", () => {
  const pizza = "1 Pizza Média 30cm 1ª metade=Calabresa 2ª metade=Portuguesa"
  assert.equal(read(pizza, "melhor gigante"), pizza.replace("Média 30cm", "Gigante 45cm"))
  assert.equal(read(pizza, "muda pra duas"), pizza.replace(/^1 /, "2 "))
  assert.equal(read(pizza.replace("Portuguesa", "Calabresa"), "muda o sabor pra muçarela"), pizza.replace(/Calabresa|Portuguesa/g, "Mussarela"))
  assert.equal(read("1 X-tudo -Milho", "aumenta pra três"), "3 X-tudo -Milho")
  assert.equal(read("3 X-tudo", "reduz para uma unidade"), "1 X-tudo")
  assert.equal(read("1 X-bacon +Ovo=1", "não precisa mais do ovo"), "1 X-bacon")
  assert.equal(read("1 X-tudo -Milho", "pode pôr milho sim, mudei de ideia"), "1 X-tudo")
  assert.equal(read("1 X-tudo", "esqueci de falar, sem milho"), "1 X-tudo -Milho")
  for (const [before, text] of [
    [pizza, "muda o sabor pra mussarela"], [pizza, "melhor gigante sem cebola"], [pizza + " +Cheddar=inteira", "melhor gigante"],
    [pizza + " | 1 X-tudo", "melhor gigante"], [pizza, "melhor gigante?"], [pizza, "melhor pequena"],
    ["1 X-tudo | 1 X-bacon", "aumenta pra três"], ["3 X-tudo", "aumenta pra dois"], ["1 X-tudo", "aumenta pra três sem milho"],
    ["1 X-tudo", "pode pôr milho sim, mudei de ideia"], ["1 X-bacon +Ovo=1", "não precisa mais do ovo só no segundo"],
    ["1 X-tudo", "esqueci de falar, sem milho e entrega depois das oito"],
  ]) assert.equal(read(before, text), null, text)
})

test("a correction changes only what it names", () => {
  for (const [before, text, after] of [
    ["1 X-tudo", "Na verdade faz três", "3 X-tudo"],
    ["1 X-tudo -Cebola crua", "na verdade faz 3", "3 X-tudo -Cebola crua"],
    ["1 X-tudo", "aliás, dois", "2 X-tudo"],
    ["1 X-tudo", "tá errado, eu queria dois", "2 X-tudo"],
    ["1 X-tudo | 1 Lata Sabor=Coca", "Troca a coca por guaraná", "1 X-tudo | 1 Lata Sabor=Guaraná"],
    ["2 X-tudo", "Só o primeiro sem cebola", "1 X-tudo -Cebola crua | 1 X-tudo"],
    ["2 X-tudo", "Um completo e o outro sem molho", "1 X-tudo | 1 X-tudo " + raw],
    ["2 X-tudo", "Tira o bacon dos dois e coloca cheddar em um", "1 X-tudo -Bacon +Cheddar=1 | 1 X-tudo -Bacon"],
    ["1 X-tudo | 1 X-bacon | 1 Pizza Média 30cm", "Esquece a pizza, mantém os lanches", "1 X-tudo | 1 X-bacon"],
    ["1 X-tudo -Milho | 1 X-egg", "tira a cebola do x-tudo", "1 X-tudo -Milho -Cebola crua | 1 X-egg"],
    ["1 X-tudo | 1 X-egg", "tira cebola só do x-egg", "1 X-tudo | 1 X-egg -Cebola crua"],
    ["1 X-tudo | 1 X-egg", "o segundo sem tomate", "1 X-tudo | 1 X-egg -Tomate cru"],
    ["1 X-tudo", "tira a cebola e o tomate", "1 X-tudo -Cebola crua -Tomate cru"],
    ["1 X-tudo", "tira a cebola, o tomate e o milho", "1 X-tudo -Cebola crua -Tomate cru -Milho"],
    ["1 X-tudo", "tira a cebola\ntira o tomate tb", "1 X-tudo -Cebola crua -Tomate cru"],
    ["2 X-tudo", "sem cebola", "2 X-tudo -Cebola crua"],
    ["3 X-tudo", "um deles sem cebola", "1 X-tudo -Cebola crua | 2 X-tudo"],
    ["3 X-tudo", "dois sem cebola", "2 X-tudo -Cebola crua | 1 X-tudo"],
    ["2 X-tudo", "os dois sem cebola", "2 X-tudo -Cebola crua"],
    ["2 X-tudo", "um sem cebola e outro sem tomate", "1 X-tudo -Cebola crua | 1 X-tudo -Tomate cru"],
    ["2 X-tudo | 1 Guaravita", "muda pra um x-tudo só", "1 X-tudo | 1 Guaravita"],
    ["1 X-tudo | 1 Guaravita", "na verdade são duas guaravitas e o x-tudo sem cebola", "1 X-tudo -Cebola crua | 2 Guaravita"],
    ["1 X-tudo | 1 Lata Sabor=Coca", "tira a coca e coloca uma guaravita", "1 X-tudo | 1 Guaravita"],
    ["1 X-tudo | 1 Lata Sabor=Coca", "em vez da coca quero guaravita", "1 X-tudo | 1 Guaravita"],
    ["1 X-tudo -Ervilha", "troca o x-tudo por x-bacon", "1 X-bacon -Ervilha"],
    ["1 X-tudo", "ops, era x-bacon", "1 X-bacon"],
    ["1 X-tudo | 1 Batata média 215g", "troca a batata por uma pequena", "1 X-tudo | 1 Batata pequena 145g"],
    ["1 X-tudo | 1 Guaravita | 1 Batata média 215g", "deixa só o x-tudo", "1 X-tudo"],
    ["1 X-tudo -Cebola crua", "pode voltar a cebola", "1 X-tudo"],
    ["1 X-tudo -Cebola crua -Milho", "pensando melhor quero completo", "1 X-tudo"],
    ["1 X-bacon +Cheddar=1", "tira o cheddar", "1 X-bacon"],
    ["2 X-tudo", "tira um", "1 X-tudo"],
    ["1 X-tudo -Cebola crua", "mais um desse", "2 X-tudo -Cebola crua"],
    ["1 X-tudo -Cebola crua", "mais um x-tudo", "1 X-tudo -Cebola crua | 1 X-tudo"],
    ["1 X-duplo | 1 X-bacon", "mais um do segundo", "1 X-duplo | 2 X-bacon"],
    ["2 X-bacon | 1 Batata média 215g", "tira a batata, coloca mais um x-bacon", "3 X-bacon"],
    ["1 X-tudo | 1 Cachorro quente (20cm) Recheio=Linguiça", "os dois sem molho", `1 X-tudo ${raw} | 1 Cachorro quente (20cm) Recheio=Linguiça ${raw}`],
    ["1 Big primo | 1 X-duplo", "o big primo sem ovo e o x-duplo sem maionese", "1 Big primo -Ovo | 1 X-duplo -Maionese"],
    ["1 X-tudo", "coloca cheddar", "1 X-tudo +Cheddar=1"],
    ["2 X-tudo", "um sem cebola e sem tomate", "1 X-tudo -Cebola crua -Tomate cru | 1 X-tudo"],
    ["1 X-tudo | 1 X-bacon", "tira o x-bacon", "1 X-tudo"],
    ["1 X-tudo", "não, tira a cebola", "1 X-tudo -Cebola crua"],
    ["1 Pizza Média 30cm 1ª metade=Calabresa 2ª metade=Portuguesa", "troca portuguesa por bacon", "1 Pizza Média 30cm 1ª metade=Calabresa 2ª metade=Bacon"],
    ["1 Pizza Média 30cm 1ª metade=Calabresa 2ª metade=Calabresa", "troca calabresa por portuguesa", "1 Pizza Média 30cm 1ª metade=Portuguesa 2ª metade=Portuguesa"],
  ]) assert.equal(read(before, text), show(cart(after).lines), text)
})

test("the item is asked for when the words fit several", () => {
  assert.equal(read("1 X-tudo | 1 X-egg", "tira a cebola"), "? X-tudo / X-egg / Todos")
  assert.equal(read("1 X-tudo | 1 X-egg", "tira a cebola", ["l1"]), "1 X-tudo | 1 X-egg -Cebola crua")
  assert.equal(read("1 X-tudo | 1 X-egg", "tira a cebola", ["l0", "l1"]), "1 X-tudo -Cebola crua | 1 X-egg -Cebola crua")
  assert.equal(read("1 X-tudo | 1 X-bacon", "mais um"), "? X-tudo / X-bacon")
  assert.equal(read("1 X-tudo | 1 X-egg", "na verdade faz três"), "? X-tudo / X-egg")
  assert.equal(read("1 X-tudo -Cebola crua | 1 X-tudo", "tira o milho do x-tudo"), "? X-tudo sem cebola crua / X-tudo / Todos")
  assert.equal(read("1 X-tudo | 1 X-bacon", "coloca ovo"), "? X-tudo / X-bacon", "never charged on a guess")
  assert.equal(read("1 X-tudo | 1 Guaravita", "tira"), "? X-tudo / Guaravita")
  assert.equal(read("1 X-tudo | 1 X-egg", "o outro sem tomate", undefined, ["l0"]), "1 X-tudo | 1 X-egg -Tomate cru")
})

test("whatever is not understood to the last word is left for the model", () => {
  for (const [before, text] of [
    ["1 X-tudo", "tira a cebola e capricha na maionese"], ["1 X-tudo", "sem abacaxi"], ["1 X-tudo", "sem molhos"], ["1 X-tudo", "coloca bacon"], ["1 X-tudo", "coloca queijo"],
    ["1 X-tudo", "quero três"], ["1 X-tudo", "tira a cebola?"], ["1 X-tudo", "vou buscar em vez de entregar"], ["1 X-tudo", "vou pagar no crédito em vez do pix"], ["1 X-tudo", "troca o bacon por cheddar"],
    ["1 X-tudo", "entrega na rua dois irmãos 3"], ["1 X-tudo", "não"], ["1 X-tudo", "isso"], ["1 X-tudo", "o outro sem cebola"], ["1 X-tudo", "faz cinco para o joão"], ["1 X-tudo", "tira o recheio"],
    ["1 Pizza Média 30cm 1ª metade=Calabresa 2ª metade=Calabresa", "tira a cebola"], ["1 X-tudo", "tira quatro"], ["1 X-tudo", "um x-tudo sem cebola"], ["1 X-tudo", "faz um desconto"], ["1 X-tudo", "mais 10 minutos"], ["1 X-tudo", "segundo andar"], ["1 X-tudo", "não tira a cebola"], ["1 X-tudo", "não precisa tirar a cebola"], ["1 X-tudo | 1 X-egg", "tira tudo do x-tudo"], ["1 X-tudo", "tira tudo"], ["1 X-tudo | 1 X-bacon", "tira o bacon do x-tudo mas deixa no outro"],
    ["1 Pizza Média 30cm 1ª metade=Calabresa 2ª metade=Portuguesa", "tira a calabresa"], ["1 X-tudo", "faz 5 minutos que pedi"], ["1 X-tudo", "são 8 horas"], ["1 X-tudo", "sem pressa"], ["1 X-tudo", "coloca no cartão"], ["1 X-tudo | 1 X-tudo", "tira a cebola de um que eu falei"], ["1 X-tudo", "coca"],
  ]) assert.equal(read(before, text), null, text)
})

test("short answers in the customers' own words", () => {
  for (const [text, type, pays] of [["vou pegar ai", "Pickup", false], ["no pix msm", undefined, true], ["é pra viagem, eu busco", "Pickup", false], ["passa no débito", undefined, true], ["pixzinho", undefined, true], ["retirada\npix", "Pickup", true],
    ["retirada\ndinheiro\ntroco pra 50", "Pickup", true], ["manda aqui em casa", "Delivery", false], ["é pra comer em casa, passo aí pra pegar", "Pickup", false]] as const) {
    const got = howItGoes(text)
    assert.ok(got, text)
    assert.deepEqual([got.type, got.pays], [type, pays], text)
  }
  for (const text of ["não quero pix", "retirar a cebola", "entrega na rua dois 3", "pix?", "cartão", "retirada ou entrega", "casa", "12", "sem cebola", "ok"]) assert.equal(howItGoes(text), null, text)
  assert.equal(whichShown("a última", 3), 2)
  assert.equal(whichShown("quero o segundo", 3), 1)
  for (const text of ["o quarto", "o primeiro sem cebola", "segundo andar", "1"]) assert.equal(whichShown(text, 3), null, text)
  assert.equal(spelled("Mim vê um Xis tudu c/ bacom s/ sebola"), "mim ve um x tudo com bacon sem cebola")
})
