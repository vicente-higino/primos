import { db } from "../../db.ts"
import { editable, editableKeys, fill, textKeys, type Moment, type TextChange, type TextKey, type TextRow, type TextsView } from "../../../src/whatsapp/messages.ts"
import { said } from "./texts.ts"
import { words } from "./words.ts"

/*
 * Every sentence of the agent for the team to read, with fictional data. The ones here are fixed: prices, payments, addresses,
 * allergies and the question about AI depend on them being right. A new sentence in words.ts does not compile without its line.
 */
type Fixed = Exclude<keyof typeof words, keyof typeof editable | "reais" | "closed" | "feeRange">
const at = new Date("2026-01-10T19:40:00-03:00").getTime(), street = "Rua das Flores", address = "Rua das Flores, 12, Centro"
const site = "https://loja.exemplo.com.br", pizza = "Pizza Média", burger = "X-Bacon", ways = ["Pix", "Dinheiro", "Cartão"]
const fixed: Record<Fixed, [moment: Moment, when: string, sample: () => string]> = {
  notice: ["start", "Depois do primeiro cumprimento", () => words.notice],
  consent: ["start", "Pergunta antes de usar a IA", () => words.consent],
  consentAgain: ["start", "Cliente não responde se autoriza a IA", () => words.consentAgain],
  onlyOrders: ["start", "Conversa sobre outro assunto", () => words.onlyOrders],
  onlyThis: ["start", "Conversa sobre outro assunto, com pedido aberto", () => words.onlyThis],
  again: ["start", "Falha ao ler a mensagem", () => words.again],
  allergy: ["team", "Cliente fala de alergia ou restrição", () => words.allergy],
  payment: ["team", "Cliente diz que pagou", () => words.payment],

  open: ["hours", "Cliente pergunta se está aberto", () => words.open(at)],
  openUntil: ["hours", "Cliente pergunta até que horas", () => words.openUntil(at)],
  place: ["hours", "Cliente pergunta onde fica", () => words.place(address, "https://www.google.com/maps")],
  fee: ["hours", "Taxa de entrega de uma área", () => words.fee(700, " para Centro")],
  feeAt: ["hours", "Taxa até a localização do cliente", () => words.feeAt(700)],
  fees: ["hours", "Taxa que depende do endereço", () => words.fees(500, 1200)],
  feeWhere: ["hours", "Pede o endereço para ver a taxa", () => words.feeWhere],

  items: ["items", "Pergunta os itens", () => words.items],
  menu: ["items", "Cardápio, sem a loja online", () => words.menu([{ name: "Lanches", items: [burger, "X-Tudo"] }, { name: "Bebidas", items: ["Coca-Cola 2 L"] }])],
  store: ["items", "Cardápio, com a loja online", () => words.store(site)],
  storePaying: ["payment", "Cliente escreve enquanto paga um pedido na loja", () => words.storePaying],
  accepted: ["notices", "Pedido finalizado na loja, aceito", () => words.accepted("1234", 4300, "às 19h40", true, "Pagamento na entrega: Dinheiro")],
  acceptedPix: ["notices", "Pedido finalizado na loja, aceito e esperando o Pix do restaurante", () => words.acceptedPix("1234")],
  refusedStore: ["notices", "Pedido finalizado na loja, recusado", () => words.refusedStore("Um dos produtos acabou.")],
  expiredStore: ["notices", "Pedido finalizado na loja, sem resposta a tempo", () => words.expiredStore],
  received: ["notices", "Pedido iniciado aqui e enviado pela loja, ainda sem resposta", () => words.received],
  invite: ["items", "Link particular para montar o pedido na loja", () => words.invite(site + "/montar")],
  storeClosed: ["items", "Cardápio com o restaurante fechado", () => words.storeClosed(site)],
  prices: ["items", "Preços de uma categoria", () => words.prices("Lanches", [{ name: burger, cents: 2500, from: false }, { name: pizza, cents: 4500, from: true }])],
  asked: ["items", "Cliente pergunta um preço", () => words.asked([{ name: burger, cents: 2500, from: false, out: false }], null)],
  promotions: ["items", "Promoções do WhatsApp", () => words.promotions(["Entrega grátis acima de R$ 80,00"])],
  thisOne: ["items", "Confirma o item", () => words.thisOne(burger)],
  which: ["items", "Mais de um item possível", () => words.which([burger, "X-Tudo"])],
  whichItem: ["items", "Mudança que serve em vários itens", () => words.whichItem([burger, pizza])],
  unknown: ["items", "Item que não está no cardápio", () => words.unknown("lasanha")],
  soldOut: ["items", "Item em falta", () => words.soldOut(burger, ["X-Tudo"])],
  changed: ["items", "Item saiu do cardápio durante o pedido", () => words.changed(burger)],
  refusedItem: ["items", "Item que não pode ser pedido assim", () => words.refusedItem("Escolha até 2 sabores.")],
  choose: ["items", "Falta uma escolha", () => words.choose(pizza, "Sabor", ["Calabresa", "Mussarela"])],
  addon: ["items", "Pergunta qual adicional", () => words.addon(burger, ["Bacon", "Ovo"])],
  optionOut: ["items", "Sabor em falta", () => words.optionOut("Calabresa", pizza, "Sabor", ["Mussarela", "Portuguesa"])],
  addonOut: ["items", "Adicional em falta", () => words.addonOut("Bacon", burger, ["Ovo", "Cheddar"])],
  without: ["items", "Pergunta o que tirar", () => words.without(burger, ["Cebola", "Tomate"])],
  noted: ["items", "Mostra a mudança antes de repetir a pergunta", () => words.noted(["1× " + burger + " · sem cebola", "2× Guaravita"])],
  soFar: ["items", "Cliente pergunta quanto já deu", () => words.soFar(4350)],
  addonPrice: ["items", "Cliente pergunta quanto custa acrescentar", () => words.addonPrice(burger, "Bacon", 600)],
  recipe: ["items", "Cliente pergunta o que vem no item", () => words.recipe(burger, ["Hambúrguer", "Queijo", "Bacon"])],
  timeLater: ["items", "Cliente pergunta quanto demora, com o pedido incompleto", () => words.timeLater],
  sauces: ["items", "Pergunta qual molho tirar", () => words.sauces],
  quantity: ["items", "Pergunta a quantidade", () => words.quantity],
  clarify: ["items", "Confere um detalhe do item", () => words.clarify({ id: "exemplo", name: burger, productId: "", line: "", kind: "ingredient", label: "Cebola" }).body],
  only: ["items", "Lanche só com o que o cliente disse", () => words.only(burger, ["Queijo"])],
  onlyOrAll: ["items", "Pergunta se é completo", () => words.onlyOrAll(burger, ["Queijo"])],
  included: ["items", "Pediu o que o item já tem", () => words.included(burger, "Bacon")],
  topped: ["items", "Pediu mais do que o item já tem", () => words.topped(burger, "Bacon", 1, 1)],
  already: ["items", "Explica o que o item já tem", () => words.already(burger, ["Bacon", "Queijo"])],
  never: ["items", "Pediu sem o que o item não tem", () => words.never(burger, "Cebola")],
  keptMeat: ["items", "Manteve a carne padrão", () => words.keptMeat],
  smallest: ["items", "Pediu pizza pequena", () => words.smallest(pizza)],

  type: ["address", "Pergunta entrega ou retirada", () => words.type],
  street: ["address", "Pergunta o endereço", () => words.street],
  number: ["address", "Falta o número", () => words.number(street)],
  district: ["address", "Rua em mais de um bairro", () => words.district(street, ["Centro", "Jardim"])],
  pin: ["address", "Endereço não encontrado", () => words.pin],
  near: ["address", "Cliente manda a localização", () => words.near(street, "Centro")],
  located: ["address", "Localização sem rua por perto", () => words.located],
  where: ["address", "Localização longe do endereço escrito", () => words.where(address)],
  outside: ["address", "Fora da área de entrega", () => words.outside],
  outsideNow: ["address", "Fora da área, com o restaurante fechado", () => words.outsideNow],
  samePlace: ["address", "Usa o endereço do último pedido", () => words.samePlace(address)],
  noPlace: ["address", "Sem o endereço do último pedido", () => words.noPlace],

  pays: ["payment", "Cliente pergunta como pode pagar", () => words.pays(ways, ways)],
  method: ["payment", "Pergunta a forma de pagamento", () => words.method(ways)],
  methodAt: ["payment", "Pergunta como paga ao receber", () => words.methodAt("na entrega", ["Dinheiro", "Cartão"])],
  card: ["payment", "Pergunta o tipo de cartão", () => words.card(["Débito", "Crédito"])],
  change: ["payment", "Pergunta o troco", () => words.change(4300)],
  short: ["payment", "Dinheiro não cobre o total", () => words.short(4300, 4000)],
  tooMuch: ["payment", "Valor do troco improvável", () => words.tooMuch(4300)],
  bringsChange: ["payment", "Cliente pergunta se tem troco", () => words.bringsChange],
  payPix: ["payment", "Pagar com Pix", () => words.payPix(4300, at)],
  payCard: ["payment", "Pagar com cartão pelo link", () => words.payCard(4300, "https://www.mercadopago.com.br", at)],
  payWaiting: ["payment", "Falta pagar", () => words.payWaiting(4300, at)],
  payChecking: ["payment", "Cliente diz que pagou, e não caiu", () => words.payChecking],
  payReview: ["payment", "Pagamento em análise", () => words.payReview],
  payRefused: ["payment", "Cartão recusado", () => words.payRefused],
  payFailed: ["payment", "Falha ao gerar o pagamento", () => words.payFailed],
  payExpired: ["payment", "Acabou o tempo para pagar", () => words.payExpired],
  payEnded: ["payment", "Pagamento deixou de valer", () => words.payEnded],
  payOther: ["payment", "Cliente quer pagar de outro jeito", () => words.payOther],
  payNone: ["payment", "Nenhum pagamento aberto", () => words.payNone],
  returned: ["payment", "Pagamento devolvido", () => words.returned],

  name: ["order", "Pergunta o nome", () => words.name],
  review: ["order", "Resumo para confirmar", () => words.review(`1× ${burger} · R$ 25,00\nRetirada\nTotal: R$ 25,00`)],
  confirm: ["order", "Pede a confirmação", () => words.confirm],
  estimate: ["order", "Cliente pergunta a previsão", () => words.estimate(at, true)],
  ordered: ["order", "Pedido confirmado", () => words.ordered("1234", 4300, at, true, "Pagamento: Dinheiro")],
  unmade: ["order", "Pedido não pôde ser feito", () => words.unmade("", true)],
  edit: ["order", "Cliente quer mudar o pedido", () => words.edit],
  line: ["order", "Pergunta qual item mudar", () => words.line],
  old: ["order", "Botão de um resumo antigo", () => words.old],
  repriced: ["order", "Algo mudou depois do resumo", () => words.repriced],
  noQuote: ["order", "Confirmação sem resumo", () => words.noQuote],
  guess: ["order", "Confere o que entendeu", () => words.guess([`1× ${burger}`])],
  pair: ["order", "Duas leituras do pedido", () => words.pair([`1× ${burger}`], [`2× ${burger}`])],
  repeated: ["order", "Repetiu o último pedido", () => words.repeated("10/01", [])],
  nothingBefore: ["order", "Sem pedido para repetir", () => words.nothingBefore],
  status: ["order", "Cliente pergunta do pedido", () => words.status("1234", "está em preparo", at)],
  noOrderNow: ["order", "Pergunta do pedido, com o restaurante fechado", () => words.noOrderNow],
  willTell: ["notices", "Cliente pede para ser avisado", () => words.willTell("1234", true)],
}

const keep = 10
/** Everything the agent says and what the team changed in it. Never anything of a customer. */
export async function textsView(canEdit: boolean): Promise<TextsView> {
  const rows: TextRow[] = [
    ...editableKeys.map(key => ({ key, edit: key, moment: editable[key].moment, when: editable[key].when, sample: fill(said(key), editable[key].parts) })),
    ...Object.entries(fixed).map(([key, [moment, when, sample]]) => ({ key, moment, when, sample: sample() })),
  ]
  const changes: Partial<Record<TextKey, TextChange[]>> = {}
  const found = await db.$queryRaw<{ id: number; key: TextKey; text: string; actor: string; at: Date }[]>`
    SELECT id, key, text, actor, "createdAt" AS at FROM (SELECT *, row_number() OVER (PARTITION BY key ORDER BY id DESC) AS n FROM "WaText") t WHERE n <= ${keep} ORDER BY id DESC`
  for (const { id, key, text, actor, at: when } of found) if (textKeys.includes(key)) (changes[key] ??= []).push({ id, text, actor, at: when.toISOString() })
  return { canEdit, rows, changes }
}
