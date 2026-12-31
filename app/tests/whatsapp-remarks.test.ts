import assert from "node:assert/strict"
import test from "node:test"
import { menuItems } from "../src/catalog.ts"
import type { MenuItem } from "../src/catalog.ts"
import { handoffReason, reasons as r } from "../server/messaging/live/inbox.ts"
import { addonAsk, recipeAsk } from "../server/messaging/live/prices.ts"
import { howItGoes } from "../server/messaging/live/speech.ts"
import { onlyPraise } from "../server/messaging/live/subjects.ts"

const allergy = "Alergia ou restrição alimentar"
test("what somebody cannot eat calls a person, however it is said", () => {
  for (const said of ["meu filho tem APLV", "tem glúten no pão?", "sou diabética, o que posso pedir?", "passo mal com ovo", "queijo me faz mal, tem sem?", "não pode com lactose", "sou vegana", "ela é vegetariana", "tô grávida, a maionese é caseira?", "usa o mesmo óleo do camarão?",
    "minha garganta fecha com amendoim", "tem traços de castanha?", "tenho pressão alta, vem muito sal?", "não posso com pimentão", "não como carne", "contém soja?", "dá coceira se eu comer tomate", "fico com falta de ar se comer trigo", "tem algo sem leite?", "pode ter amendoim?"]) assert.equal(handoffReason(said)?.reason, allergy, said)
})
test("ordinary remarks and tastes do not", () => {
  for (const said of ["não como cebola", "sem cebola que me faz mal", "me faz um hambúrguer mal passado", "não posso buscar, entrega?", "não posso com cartão, só dinheiro", "minha esposa tá grávida e quer um x-tudo", "não pode vir com milho", "tô passando mal de fome", "um x-tudo bem feito", "não posso esperar muito",
    "pode ser sem tomate", "meu prédio tem portaria", "me dá um x-bacon", "tá fazendo entrega?", "faz mais um", "não posso agora, daqui a pouco peço", "não pode demorar", "um m&m de amendoim", "quero o m&m's amendoim"]) assert.notEqual(handoffReason(said)?.reason, allergy, said)
})
test("praise is no complaint, and a complaint inside it still is one", () => {
  for (const said of ["não faltou nada, tudo certinho, valeu", "a pizza não durou nem dez minutos aqui, de tão boa", "o entregador foi muito querido, obrigado", "vocês arrasaram na batata ontem", "não sobrou nada da pizza, tava muito boa"]) { assert.equal(handoffReason(said), null, said); assert.equal(onlyPraise(said), true, said) }
  assert.equal(handoffReason("meu marido reclama que eu como sempre o mesmo, me vê um x-tudo"), null)
  for (const said of ["querida, a pizza veio crua", "vocês arrasaram com meu jantar, chegou tudo revirado", "tava muito boa mas faltou a coca", "não faltou nada mas a batata tava murcha", "minha mãe reclamou que a pizza veio fria", "a pizza não durou nem 5 minutos, veio dura", "tudo certo com o pedido? ainda não chegou", "tava tudo certinho só que cobraram a mais"]) assert.equal(onlyPraise(said), false, said)
  for (const said of ["querida, a pizza veio crua", "vocês arrasaram com meu jantar, chegou tudo revirado", "tava muito boa mas faltou a coca", "minha mãe reclamou que a pizza veio fria", "meu pai reclamou, a comida veio gelada"]) assert.equal(handoffReason(said)?.reason, "Reclamação", said)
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
test("the subject calls a person by kinds of word, and not by one sentence", () => {
  const must: [string, string[]][] = [
   [r.allergy, ["minha língua coça quando como abacaxi com queijo", "se eu comer isso eu incho inteiro", "o doutor cortou fritura dela", "ele fez transplante, pode comer maionese?", "tenho gastrite, a calabresa é forte?", "tem corante nesse refri?", "minha filha é alérgica e não pode nem cheiro de amendoim", "a nutri proibiu queijo", "não é alergia, é intolerância mesmo", "não tenho alergia mas passo mal com leite", "dá placas vermelhas em mim se tiver ovo", "tô fazendo quimio, a salada é bem lavada?"]],
   [r.payment, ["a moça aqui já pagou pelo app do banco", "pix saiu daqui, chegou aí?", "minha irmã transferiu agora", "entrou o valor aí?", "fiz um pix de 57 reais pra vocês", "depositei na conta de vocês", "o dinheiro já caiu na conta?", "mandei 45 reais na chave do celular", "o link diz que o pagamento concluiu"]],
   [r.complaint, ["era pra ter chegado 19h30 e nada ainda", "tô no portão esperando faz tempo", "até agora ninguém trouxe a pizza", "cadê a batata que eu pedi?", "falaram 40 min e já são 21h", "o motoboy não apareceu"]],
   [r.cancel, ["desfaz a compra que fiz pelo site", "anula o pedido 512 pfv", "não quero mais a pizza que comprei no app", "cancela a encomenda de ontem"]],
   [r.human, ["tem como eu falar com uma moça aí?", "chama o responsável", "quero alguém que resolva", "me transfere pra um atendente", "passa pro dono", "posso conversar com alguma pessoa?", "chama quem cuida das entregas"]],
  ]
  for (const [reason, all] of must) for (const said of all) assert.equal(handoffReason(said)?.reason, reason, said)
})
test("a subject only named, denied or imagined calls nobody", () => {
  const none = ["quero dois x-tudo e pago no pix quando chegar", "vou mandar o pix agora, qual a chave?", "posso pagar com cartão na entrega?", "meu marido vai pagar no cartão", "manda um x-tudo pra minha menina e um x-egg pra mim", "coloca bastante milho no da moça", "põe pra uma pessoa só", "uma pizza dá pra quantas pessoas?", "fala moço, me vê um x-bacon", "boa noite moça, quero uma pizza", "ainda não decidi, já te falo", "tô esperando minha esposa escolher", "a entrega é na rua do hospital", "entrega no consultório do doutor Paulo", "minha mãe não chegou ainda, depois peço", "cancela a batata", "não quero mais o x-egg", "desisti da batata, põe um guaravita", "falta só a batata", "falta o endereço né? Rua Teste 12", "cadê o cardápio?", "é bot?", "vocês são robô ou gente?", "o caixa aceita débito?", "o pedido é pro gerente do meu trabalho", "não tenho alergia a nada", "sem restrição nenhuma, pode mandar completo", "fiz o cadastro no site", "mandei o endereço, vou pagar no pix", "passei aí ontem e gostei", "dá pra pagar metade no pix e metade no cartão?", "tem troco pra 100?", "fechei com minha esposa, são dois x-tudo", "manda pra casa da minha mãe", "me passa o cardápio", "passa o valor da entrega", "chama no portão quando chegar", "20h tá aberto ainda?", "quero pra retirar às 20h, já pode ir fazendo", "vou querer os 2 de frango", "põe a conta no pix", "o x-tudo saiu do cardápio?", "qual a chave do pix?", "esse valor é com entrega?"]
  for (const said of none) assert.equal(handoffReason(said), null, said)
})
