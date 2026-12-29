// Made-up chats only. What the tool shows must never lead back to a customer.
import assert from "node:assert/strict"
import test from "node:test"
import type { MenuItem } from "../src/catalog.ts"
import { menuItems } from "./whatsapp-menu.ts"
import { hidden, readChat, report, restaurantIn } from "../scripts/chatWords.ts"

const items = menuItems.map((p, i) => ({ ...p, id: "p" + i })) as unknown as MenuItem[]
const house = "Lanchonete Fictícia"
const android = (who: string, ...said: string[]) => ["27/12/2026 19:30 - As mensagens e as ligações são protegidas com a criptografia de ponta a ponta.", ...said.map((s, i) => `27/12/2026 19:3${i % 10} - ${s.startsWith("<<") ? house + ": " + s.slice(2) : who + ": " + s}`)].join("\n")

test("both kinds of phone, messages of several lines, and nothing that is not a message", () => {
  assert.deepEqual(readChat(android("Ana Souza", "um x-tudo\nsem molho", "<Mídia oculta>", "<<Anotado!", "Mensagem apagada")), [{ who: "Ana Souza", text: "um x-tudo\nsem molho" }, { who: house, text: "Anotado!" }])
  assert.deepEqual(readChat("\u200e[27/12/2026, 19:33:10] Rui: \u200eimagem ocultada\r\n[27/12/26, 19:33:12] Rui: um podrão\r\n[27/12/26, 19:33:15] +55 21 90000-0000: oi"), [{ who: "Rui", text: "um podrão" }, { who: "+55 21 90000-0000", text: "oi" }])
  assert.deepEqual(readChat("um arquivo qualquer\nsem datas"), [])
})
test("the restaurant is who appears in every chat, or has to be told", () => {
  const chat = (who: string) => readChat(android(who, "oi", "<<oi"))
  assert.equal(restaurantIn([chat("Ana"), chat("Rui"), chat("Bia")]), house); assert.equal(restaurantIn([chat("Ana")]), null)
})
test("phones, addresses, names, links and e-mails go", () => {
  for (const [text, secret] of [["meu zap é (21) 98888-7777", /8888|7777/], ["entrega na Rua Padre Fictício 448 casa 2, pagar no pix", /Fict|448|casa/], ["Av. Exemplo, 12 - fundos", /Exemplo|12/], ["em nome de Maria Fictícia", /Maria|Fict/], ["cpf 123.456.789-09", /456/], ["olha https://exemplo.com/x", /exemplo/], ["ana@exemplo.com", /ana/]] as const) assert.doesNotMatch(hidden(text), secret, text)
  assert.match(hidden("rua tal 12, pagar no pix"), /pagar no pix/)
})
test("the words the agent does not know, and nothing said by only one or two", () => {
  const people = ["Ana Souza", "Rui Prado", "Bia Lemos", "Davi Matos"]
  const chats = people.map((who, i) => readChat(android(who, `quero 1 x-duplo sem milho e sem molho`, `me vê um podrão com bastante cheddar`, `entrega na Rua Secreta ${i}${i}, zeladoria ${who}`, `bonfim 33 fundos`, i === 0 ? "sou a Zuleica, apelido Tutuca" : "tira o molhinho", "<<podrão saindo, Zuleica")))
  const found = report(chats, house, items, new Set(["bonfim"]))
  assert.equal(found.chats, 4)
  const molho = found.words.find(w => w.word === "podrao")!; assert.equal(molho.customers, 4); assert.equal(molho.times, 4, "the restaurant's own words do not count")
  assert.ok(found.words.find(w => w.word === "molhinho")!.off >= 3)
  // On the menu only as the sauce of a pizza, and asked off a burger.
  const sauce = found.words.find(w => w.word === "molho")!; assert.equal(sauce.customers, 4); assert.equal(sauce.off, 4)
  assert.ok(!found.words.some(w => ["milho", "cheddar", "duplo", "bastante"].includes(w.word) && w.word !== "bastante"))
  const text = JSON.stringify(found).toLowerCase()
  for (const secret of ["souza", "prado", "lemos", "matos", "secreta", "zuleica", "tutuca", "bonfim", "zeladoria"]) assert.ok(!text.includes(secret), secret)
  assert.ok(found.samples.some(s => /x duplo sem milho/.test(s))); assert.ok(found.samples.every(s => !/\d{4}/.test(s)))
  // With fewer customers than the least, nothing of the kind is shown.
  assert.deepEqual(report(chats.slice(0, 2), house, items, new Set()).words, [])
})
