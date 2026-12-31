import assert from "node:assert/strict"
import test from "node:test"
import { menuItems } from "../src/catalog.ts"
import type { MenuItem } from "../src/catalog.ts"
import { handoffReason } from "../server/messaging/live/inbox.ts"
import { addonAsk, recipeAsk } from "../server/messaging/live/prices.ts"
import { howItGoes } from "../server/messaging/live/speech.ts"

const allergy = "Alergia ou restrição alimentar"
test("what somebody cannot eat calls a person, however it is said", () => {
  for (const said of ["meu filho tem APLV", "tem glúten no pão?", "sou diabética, o que posso pedir?", "passo mal com ovo", "queijo me faz mal, tem sem?", "não pode com lactose", "sou vegana", "ela é vegetariana", "tô grávida, a maionese é caseira?", "usa o mesmo óleo do camarão?",
    "minha garganta fecha com amendoim", "tem traços de castanha?", "tenho pressão alta, vem muito sal?", "não posso com pimentão", "não como carne", "contém soja?", "dá coceira se eu comer tomate", "fico com falta de ar se comer trigo", "tem algo sem leite?", "pode ter amendoim?"]) assert.equal(handoffReason(said)?.reason, allergy, said)
})
test("ordinary remarks and tastes do not", () => {
  for (const said of ["não como cebola", "sem cebola que me faz mal", "me faz um hambúrguer mal passado", "não posso buscar, entrega?", "não posso com cartão, só dinheiro", "minha esposa tá grávida e quer um x-tudo", "não pode vir com milho", "tô passando mal de fome", "um x-tudo bem feito", "não posso esperar muito",
    "pode ser sem tomate", "meu prédio tem portaria", "me dá um x-bacon", "tá fazendo entrega?", "faz mais um", "não posso agora, daqui a pouco peço", "não pode demorar", "um m&m de amendoim", "quero o m&m's amendoim"]) assert.notEqual(handoffReason(said)?.reason, allergy, said)
})
test("a claim of payment and a long wait call a person", () => {
  for (const [said, reason] of [["pix feito", "Cliente falou de um pagamento"], ["mandei o pagamento agora", "Cliente falou de um pagamento"], ["já tá pago", "Cliente falou de um pagamento"], ["tá demorando demais, já faz duas horas", "Reclamação"]]) assert.equal(handoffReason(said)?.reason, reason, said)
  for (const said of ["vou pagar no pix", "posso fazer o pix?", "demora muito?", "faz dois x-tudo", "pago na entrega", "já quero pagar", "faz 2 horas que não como"]) assert.equal(handoffReason(said), null, said)
})
test("a price or a recipe is told only when that is all they ask", () => {
  const items = menuItems.map(p => ({ prices: {}, ...p, availability: "active" })) as unknown as MenuItem[], tudo = items.find(i => i.name === "X-tudo")!, duplo = items.find(i => i.name === "X-duplo")!, line = (p: MenuItem) => ({ productId: p.id, changes: {} })
  assert.equal(addonAsk("quanto fica se eu colocar cheddar?", [line(duplo)], items)?.addon, "Cheddar")
  for (const said of ["coloca cheddar", "quanto custa o x-tudo com cheddar?", "quanto é a entrega com mais um lanche?", "quanto fica sem o cheddar?", "quanto custa colocar abacaxi?"]) assert.equal(addonAsk(said, [line(duplo)], items), null, said)
  assert.equal(recipeAsk("o que vem no x-tudo?", items)?.name, tudo.name); assert.ok(recipeAsk("o x-duplo vem com cebola?", items)?.parts.includes("Cebola"))
  for (const said of ["quero um x-tudo com ovo", "o que vem primeiro?", "tem x-tudo?", "x-tudo sem ovo, tem como?", "vem com refri?", "quanto custa o que vem no x-tudo?", "o x-tudo vem quente?"]) assert.equal(recipeAsk(said, items), null, said)
})
test("a yes asked for at the end does not hide how it goes", () => {
  assert.deepEqual(howItGoes("vou pagar no crédito e buscar aí, tá?"), { type: "Pickup", pays: true, exact: false })
  for (const said of ["aceita pix?", "posso retirar aí?", "entrega?", "é no débito?"]) assert.equal(howItGoes(said), null, said)
})
