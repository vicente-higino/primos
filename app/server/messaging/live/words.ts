import type { Check } from "./cart.ts"
import { nameOf, said } from "./texts.ts"
import { timeText } from "../../../src/store/hours.ts"
import { money } from "../../../src/ticketLabels.ts"

export const reais = (cents: number) => money(cents / 100).replace(/\u00a0/g, " ")
const list = (items: string[]) => items.length < 2 ? items.join("") : items.slice(0, -1).join(", ") + " ou " + items.at(-1)
const each = (items: string[], small = true) => items.map(i => small ? i.toLowerCase() : i).join(", ").replace(/, ([^,]*)$/, " e $1")
const both = (items: string[]) => items.map(i => i.toLowerCase()).join(" e ")
const some = (items: string[], max = 12) => items.slice(0, max).join(", ") + (items.length > max ? " e outros" : "")

/** An answer the customer gives with a tap. The id says what it means, so an old button never means something new. */
export type Choice = { id: string; title: string }
export const taps = {
  human: { id: "human", title: "Falar com atendente" }, build: { id: "build:", title: "Montar pedido" }, menu: { id: "menu:", title: "Ver cardápio" }, agree: { id: "ai:yes", title: "Sim, pode anotar" },
  delivery: { id: "type:Delivery", title: "Entrega" }, pickup: { id: "type:Pickup", title: "Retirada" }, exact: { id: "change:exact", title: "Sem troco" },
  confirm: (quote: string, ahead = false): Choice[] => [{ id: "ok:" + quote, title: ahead ? "Confirmar e pagar" : "Confirmar pedido" }, { id: "edit:" + quote, title: "Mudar pedido" }, taps.human],
  pay: (methods: { id: string; name: string }[]): Choice[] => methods.map(m => ({ id: "pay:" + m.id, title: m.name })),
  /** Any of the ways to pay the courier or at the counter. Which one is asked next. */
  /** The one reading there is, when the message by itself was not understood. */
  guess: (key: string): Choice[] => [{ id: "pair:" + key + ":2", title: "Isso mesmo" }, { id: "pair:" + key + ":0", title: "Não é isso" }, taps.human],
  /** Which of two readings of the whole order is theirs. The id says which two, so an old button chooses nothing. */
  pair: (key: string): Choice[] => [{ id: "pair:" + key + ":1", title: "Opção 1" }, { id: "pair:" + key + ":2", title: "Opção 2" }, { id: "pair:" + key + ":0", title: "Nenhuma das duas" }],
  door: (title: string): Choice => ({ id: "pay:door", title }),
  /** Under a code or a link to pay. The id says which request, so an old button never cancels a newer one. */
  paying: (id: string): Choice[] => [{ id: "paid:" + id, title: "Já paguei" }, { id: "stop:" + id, title: "Mudar pedido" }, taps.human],
  again: (id: string): Choice => ({ id: "again:" + id, title: "Tentar de novo" }), otherPay: (id: string): Choice => ({ id: "other:" + id, title: "Pagar de outro jeito" }),
  /** About a location they sent. The id says which one, so a button under an older location decides nothing. */
  near: (at: string): Choice[] => [{ id: "near:" + at, title: "Sim, é nessa rua" }, { id: "elsewhere:" + at, title: "É outra rua" }, taps.human],
  where: (at: string): Choice[] => [{ id: "here:" + at, title: "Na localização" }, { id: "written:" + at, title: "No endereço escrito" }, taps.human],
  /** Reads as if the customer had written it. Too many to show stay in the text. */
  say: (texts: string[]): Choice[] | undefined => texts.length <= 10 ? texts.map(title => ({ id: "say:" + title.slice(0, 190), title })) : undefined,
  category: (names: string[]): Choice[] | undefined => names.length <= 10 ? names.map(title => ({ id: "menu:" + title.slice(0, 190), title })) : undefined,
} satisfies Record<string, Choice | ((...args: never[]) => Choice | Choice[] | undefined)>

/** Everything the agent can say. The model never writes a word of it. What `said` gives may have been changed by the team, so nothing may recognise a message by its text: see `marks`. */
/** Starts the key of messages the agent looks for later. */
export const marks = { consent: "consent:", greeting: "greeting:", invite: "invite:" }
const whoIs = () => { const agent = nameOf("agentName"), place = nameOf("restaurantName"); return `Aqui é ${agent ? agent + ", atendente virtual" : "o atendente virtual"} do restaurante${place ? " " + place : ""}.` }
const reviewTitle = "Confira o seu pedido:"
export const words = {
  reais,
  get notice() { return whoIs() + " Se preferir, chame uma pessoa da equipe quando quiser." },
  get consent() { return "Oi! " + whoIs() + " Posso anotar o seu pedido por aqui?" },
  consentAgain: "Só preciso saber se posso anotar o seu pedido por aqui.",
  get consentThanks() { return said("consentThanks") },
  get refused() { return said("refused") },
  get greeting() { return said("greeting") },
  get handoff() { return said("handoff") },
  allergy: "Para a sua segurança, quem responde sobre alergia ou restrição alimentar é a equipe. Já estou chamando.",
  payment: "Quem confere pagamento é a equipe. Já estou chamando.",
  get file() { return said("file") },
  get audio() { return said("audio") },
  get trouble() { return said("trouble") },
  get lost() { return said("lost") },
  onlyOrders: "Por aqui só consigo ajudar com o pedido. O que você quer pedir?",
  onlyThis: "Por aqui só consigo ajudar com o pedido.",
  items: "O que você vai querer? Escreva os itens e as quantidades.",
  get discarded() { return said("discarded") },
  noQuote: "Ainda não há um resumo para confirmar.",
  type: "É para entrega ou retirada?",
  street: "Qual é o endereço da entrega? Preciso da rua, do número e do bairro.",
  number: (street: string) => `Qual é o número na ${street}?`,
  district: (street: string, districts: string[]) => `Encontrei ${street} em mais de um bairro. Qual é o seu: ${list(districts)}?`,
  pin: "Não encontrei esse endereço com certeza. Pode mandar a localização? Toque no clipe de anexo, em Localização e em \"Enviar localização atual\". Se não estiver em casa agora, chame a equipe.",
  near: (street: string, district: string) => `Recebi a sua localização, perto de ${street}${district ? ", " + district : ""}. É nessa rua? Se for, me diz só o número.`,
  located: "Recebi a sua localização. Falta o endereço: qual é a rua, o número e o bairro?",
  where: (address: string) => `A localização que você mandou fica longe de ${address}. Onde eu entrego?`,
  place: (address: string, map: string) => `Ficamos em ${address.trim().replace(/[.\s]+$/, "")}.\nNo mapa: ${map}`,
  pays: (delivery: string[], pickup: string[]) => {
    const all = (names: string[]) => names.map(n => n.toLowerCase()).join(", ").replace(/, ([^,]*)$/, " e $1")
    if (!delivery.length || !pickup.length || delivery.join() === pickup.join()) return `Aceitamos ${all(delivery.length ? delivery : pickup)}.`
    return `Na entrega, aceitamos ${all(delivery)}.\nNa retirada, ${all(pickup)}.`
  },
  outsideNow: "Ainda não entregamos nesse endereço.",
  outside: "Ainda não entregamos nesse endereço. Quer retirar aqui? Se for outro endereço, é só escrever.",
  get borderline() { return said("borderline") },
  method: (names: string[]) => `Como vai pagar: ${list(names)}?`,
  methodAt: (where: string, names: string[]) => `Como vai pagar ${where}: ${list(names)}?`,
  card: (names: string[]) => `O cartão é ${list(names)}?`,
  change: (total: number) => `O total é ${reais(total)}. Precisa de troco para quanto?`,
  short: (total: number, given: number) => `O total é ${reais(total)}, e ${reais(given)} não cobre. Faltam ${reais(total - given)}. Vai pagar com quanto?`,
  tooMuch: (total: number) => `O total é ${reais(total)}. Com que nota você vai pagar?`,
  name: "Qual nome coloco no pedido?",
  thisOne: (name: string) => `É ${name} que você quer?`,
  which: (names: string[]) => `Qual deles: ${list(names)}?`,
  unknown: (text: string, near: string[] = []) => `Não encontrei "${text}" no cardápio. ` + (near.length ? `Temos ${each(near, false)}. Quer algum?` : "Quer escolher outra opção?"),
  soldOut: (name: string, near: string[]) => `${name} está em falta hoje. ` + (near.length ? `Temos ${each(near, false)}. Quer trocar?` : "Quer escolher outra opção?"),
  /** A change that fits several items. */
  whichItem: (names: string[]) => `Em qual item: ${list(names)}?`,
  get nothingNoted() { return said("nothingNoted") },
  again: "Tive um problema para ler a sua última mensagem. Pode mandar de novo, por favor?",
  get greetingAgain() { return said("greetingAgain") },
  choose: (product: string, group: string, options: string[]) => `No item ${product}, falta escolher ${group.toLowerCase()}. Temos: ${some(options, 40)}.`,
  addon: (product: string, options: string[]) => options.length ? `Em ${product} dá para acrescentar: ${some(options)}. Qual você quer?` : `Em ${product} não dá para acrescentar nada. Deixo como é?`,
  optionOut: (option: string, product: string, group: string, options: string[]) => `${option} está em falta hoje. ` + words.choose(product, group, options),
  /** The item goes in without it. They see it before the summary, and may still change their mind. */
  addonOut: (addon: string, product: string, others: string[]) => `${addon} está em falta hoje, então anotei ${product} sem esse adicional.` + (others.length ? ` Se quiser outro, temos ${each(others.slice(0, 6))}.` : ""),
  clarify: (check: Check) => {
    const { name } = check
    const ask = (body: string, yes: string, no?: string) => ({
      body, choices: [{ id: "clarify:" + check.id + ":yes", title: yes },
        ...(no ? [{ id: "clarify:" + check.id + ":no", title: no }] : []), taps.human],
    })
    switch (check.kind) {
      case "quantity":
        if (!check.actual) return ask(`Faltou incluir ${name}. Quer acrescentar ${check.expected} ${check.expected === 1 ? "unidade" : "unidades"} com a receita normal ou deixar de fora?`, "Incluir " + check.expected, "Não incluir")
        if (check.split) return ask(`Anotei ${check.actual} unidades de ${name} com preparos separados. Mantenho essas quantidades ou chamo a equipe para ajustar?`, "Manter " + check.actual)
        return ask(`Quantas unidades de ${name} você quer ao todo?`, String(check.expected), String(check.actual))
      case "flavour": {
        const requested = check.flavours.join(" e "), current = check.current.join(" e ")
        if (check.flavours.length > 2) return {
          body: `Entendi mais de dois sabores para ${name}. Prefere manter ${current} ou falar com a equipe?`,
          choices: [{ id: "clarify:" + check.id + ":no", title: "Manter como está" }, taps.human],
        }
        return ask(`Para ${name}, qual opção você prefere?\n1. ${requested}\n2. ${current}`, "Primeira opção", "Segunda opção")
      }
      case "option": {
        const [first, second] = check.options
        return ask(`Em ${name}, qual ${check.label.toLowerCase()} você quer?\n1. ${first.title}\n2. ${second.title}`, "Primeira opção", "Segunda opção")
      }
      case "extra":
        return ask(`Para ${name}, prefere incluir ${check.count}× ${check.label} extra${check.whole ? " na pizza inteira" : ""} ou deixar sem esse adicional?`, "Incluir adicional", "Sem adicional")
      case "ingredient":
        return ask(`Você prefere ${name} com ou sem ${check.label.toLowerCase()}?`, "Tirar ingrediente", "Manter ingrediente")
      case "fixed":
        return ask(`A receita de ${name} inclui ${check.label.toLowerCase()}. Não consigo retirar por aqui. Posso manter esse ingrediente ou você prefere conferir com a equipe?`, "Manter ingrediente")
    }
  },
  without: (product: string, options: string[]) => options.length ? `De ${product} dá para tirar: ${some(options, 14)}. O que eu tiro?` : `De ${product} não dá para tirar nada. Deixo como é?`,
  line: "Qual item do pedido você quer mudar?",
  quantity: "Quantas unidades?",
  changed: (name: string) => `${name} não está mais disponível. O que coloco no lugar?`,
  refusedItem: (reason: string) => `${reason} O que prefere mudar?`,
  get large() { return said("large") },
  menu: (groups: { name: string; items: string[] }[]) => "Hoje temos:\n" + groups.map(g => `*${g.name}*: ${some(g.items, 14)}`).join("\n") + "\n\nO que você vai querer?",
  /** Before any offer: the summary shows what is left of it. */
  fee: (cents: number, where = "") => cents ? `A entrega${where} custa ${reais(cents)}.` : `A entrega${where} é grátis.`,
  feeAt: (cents: number) => cents ? `A entrega até a sua localização custa ${reais(cents)}.` : "A entrega até a sua localização é grátis.",
  fees: (from: number, to: number) => `A entrega vai de ${from ? reais(from) : "grátis"} a ${reais(to)}, conforme o endereço.`,
  feeRange: ({ from, to }: { from: number; to: number }): string => from === to ? words.fee(from) : words.fees(from, to),
  feeWhere: "Me diz a rua, o número e o bairro que eu vejo o valor certo.",
  asked: (items: { name: string; cents: number; from: boolean; out: boolean; count?: number; subtotal?: boolean; included?: string[] }[], url: string | null, closed = false) => items.map(i => i.out ? `${i.name} · em falta agora` : `${i.name} · ${i.from ? "a partir de " : ""}${reais(i.cents)}${i.count ? ` · Total para ${i.count}: ${i.from ? "a partir de " : ""}${reais(i.cents * i.count)}` : ""}${i.included ? ` (já vem com ${both(i.included)})` : ""}`).join("\n")
    + (items.length > 1 && items.every(i => i.subtotal && !i.out) ? "\nSubtotal dos itens: " + (items.some(i => i.from) ? "a partir de " : "") + reais(items.reduce((sum, i) => sum + i.cents * (i.count ?? 1), 0)) : "")
    + (closed ? "" : items.every(i => i.out) ? "\n\nQuer escolher outra opção?" : "\n\nQuer pedir? É só escrever o item e a quantidade.") + (url ? `\nO cardápio completo está aqui:\n${url}` : ""),
  keptMeat: "Mantive a carne padrão e os demais detalhes dos lanches. Para incluir outro lanche, escreva “mais um” e o nome.",
  /** What the draft has now, when a change comes before the question already open is answered. */
  noted: (lines: string[]) => `Anotado:\n${lines.map(l => "• " + l).join("\n")}`,
  soFar: (cents: number) => `Por enquanto, os itens somam ${reais(cents)}. O total certo aparece no resumo.`,
  addonPrice: (product: string, addon: string, cents: number) => `Em ${product}, ${addon.toLowerCase()} a mais custa ${reais(cents)}. Se quiser, é só escrever "coloca ${addon.toLowerCase()}".`,
  recipe: (name: string, parts: string[]) => `${name} vem com ${each(parts)}.`,
  timeLater: "A previsão aparece assim que o pedido estiver completo.",
  sauces: "Sem quais molhos: o molho cru, que é tomate, cebola e pimentão, ou os prontos, que são ketchup, mostarda e maionese?",
  smallest: (name: string) => `A nossa menor pizza é a ${name}, então anotei essa.`,
  /** They asked it without something it never has. */
  never: (product: string, name: string) => `${product} já vem sem ${name.toLowerCase()}.`,
  already: (product: string, parts: string[]) => `Anotei ${product}, que já vem com ${each(parts)}.`,
  get noPromo() { return said("noPromo") },
  promotions: (descriptions: string[]) => descriptions.length
    ? "Promoções no WhatsApp:\n" + descriptions.map(text => "• " + text).join("\n") + "\nSe o pedido atender às condições, o desconto aparece no resumo."
    : "Não tenho promoção para anunciar aqui. Se houver desconto automático para o seu pedido, ele aparece no resumo.",
  only: (product: string, kept: string[]) => `${product} ${kept.length ? "só com " + each(kept) : "sem nenhum acompanhamento"}. Se quiser completo, escreva "completo".`,
  onlyOrAll: (product: string, kept: string[]) => `${product}: ${kept.length ? "só com " + each(kept) : "sem nenhum acompanhamento"} ou completo?`,
  included: (product: string, part: string) => `${product} já vem com ${part.toLowerCase()}. Se quiser mais, escreva "${part.toLowerCase()} extra".`,
  topped: (product: string, part: string, own: number, paid: number) => `${product} já vem com ${own} de ${part.toLowerCase()}, então somei mais ${paid}.`,
  store: (url: string) => `Nosso cardápio, com os preços, está aqui:\n${url}\n\nDepois é só escrever aqui o que você vai querer.`,
  storePaying: "Seu pedido na loja está esperando o pagamento. Termine por lá, na mesma página.",
  received: "Recebemos seu pedido. Estamos aguardando a confirmação do restaurante.",
  /** `url` is private: see `WaOutbound.sealed`. */
  invite: (url: string) => `Monte seu pedido por aqui:\n${url}\n\nEste link é pessoal e funciona no primeiro navegador que abrir, por até 2 horas. Não encaminhe para outras pessoas.`,
  storeClosed: (url: string) => `Enquanto isso, veja o nosso cardápio:\n${url}`,
  prices: (name: string, items: { name: string; cents: number; from: boolean }[]) => `*${name}*\n` + items.map(i => `${i.name} · ${i.from ? "a partir de " : ""}${reais(i.cents)}`).join("\n") + "\n\nO que você vai querer?",
  closed: (when: string | null) => when ? said("closedUntil", { quando: when }) : said("closedLater"),
  openUntil: (until: number | null) => "Estamos abertos" + (until ? " até " + timeText(until) : "") + ".",
  open: (until: number | null) => "Estamos abertos" + (until ? " até " + timeText(until) : "") + ". O que você vai querer?",
  estimate: (when: number, delivery: boolean) => `Se confirmar agora, a previsão ${delivery ? "de entrega" : "para retirar"} é ${timeText(when)}. O pedido ainda não foi confirmado.`,
  status: (number: string, state: string, when?: number) => `O pedido #${number} ${state}.` + (when ? ` Previsão: ${timeText(when)}.` : ""),
  noOrderNow: "Não encontrei pedido em andamento feito por aqui.",
  get noOrder() { return said("noOrder") },
  review: (summary: string) => `${reviewTitle}\n${summary}\n\nPosso confirmar?`,
  confirm: "Posso confirmar o pedido?",
  /** To "o entregador traz troco?". It is asked for once they choose cash. */
  bringsChange: "Pagando em dinheiro, eu pergunto para quanto você precisa de troco.",
  guess: (lines: string[]) => `Entendi assim:\n${lines.map(l => "• " + l).join("\n")}\n\nEstá certo?`,
  pair: (first: string[], second: string[]) => `Só para não errar, qual é o seu pedido?\n\n*Opção 1*\n${first.map(l => "• " + l).join("\n")}\n\n*Opção 2*\n${second.map(l => "• " + l).join("\n")}`,
  repeated: (day: string, gone: string[]) => `Trouxe o seu pedido de ${day}, com os preços de hoje.` + (gone.length ? `\nNão deu para repetir tudo: ${gone.join("; ")}.` : ""),
  samePlace: (address: string) => `Entrega em ${address}, como da última vez.`,
  noPlace: "Não tenho mais o endereço do seu último pedido por aqui. Qual é a rua, o número e o bairro?",
  nothingBefore: "Não encontrei um pedido anterior deste número. O que você vai querer? Escreva os itens e as quantidades.",
  willTell: (number: string, delivery: boolean) => `Pode deixar: aviso por aqui quando o pedido #${number} ${delivery ? "sair para entrega" : "estiver pronto"}.`,
  get corrected() { return said("corrected") },
  edit: "O que você quer mudar? É só escrever, como \"tira a cebola\" ou \"mais uma Coca\".",
  old: "Esse resumo ficou para trás. Este é o pedido como está agora.",
  repriced: "Alguma coisa mudou desde o resumo. Confira de novo antes de confirmar.",
  payPix: (total: number, until: number) => `Para pagar ${reais(total)}, copie o código Pix da próxima mensagem e cole no aplicativo do seu banco, em Pix copia e cola. Vale até ${timeText(until)}.\n\nAssim que o pagamento cair, confirmo o pedido por aqui. Não precisa mandar comprovante.`,
  payCard: (total: number, url: string, until: number) => `Para pagar ${reais(total)} com cartão, abra a página segura do Mercado Pago:\n${url}\n\nVale até ${timeText(until)}. Nunca envie os dados do cartão por aqui. Assim que for aprovado, confirmo o pedido.`,
  payWaiting: (total: number, until: number) => `Falta só o pagamento de ${reais(total)}, até ${timeText(until)}. Assim que ele cair, confirmo o pedido por aqui.`,
  payChecking: "Acabei de conferir e o pagamento ainda não apareceu. Às vezes leva um minuto. Assim que ele cair, confirmo o pedido por aqui.",
  payReview: "O Mercado Pago está analisando o pagamento. Assim que ele responder, eu aviso por aqui.",
  payRefused: "O cartão não foi aprovado. Você pode tentar outro cartão no mesmo link ou pagar de outro jeito.",
  payFailed: "Não consegui gerar o pagamento agora. Nada foi cobrado. O que você prefere?",
  payExpired: "O tempo para pagar acabou, e o pedido não foi feito. O que você prefere?",
  payEnded: "O código ou link de pagamento que mandei deixou de valer. Se você já pagou, está tudo certo: o pedido segue.",
  payOther: "Quer pagar de outro jeito? O código ou link que mandei deixa de valer.",
  payNone: "Não encontrei um pagamento aberto por aqui. Se você já pagou, a equipe confere para você.",
  returned: "O pagamento chegou depois que o pedido já tinha sido encerrado. Devolvi o valor inteiro pelo Mercado Pago, e ele volta para a sua conta ou o seu cartão.",
  unmade: (why: string, back: boolean) => `Não consegui fazer o pedido${why ? ": " + why.replace(/[.\s]+$/, "") : ""}.` + (back ? " O valor inteiro está sendo devolvido pelo Mercado Pago." : ""),
  /** Of an order finished in the store. The first of these two only when nobody answers it at once. */
  accepted: (number: string, total: number, when: string, delivery: boolean, pay: string) => `Pedido confirmado! O número é *#${number}*.\nTotal: ${reais(total)}\n${delivery ? "Previsão de entrega" : "Previsão para retirar"}: ${when}\n${pay}\n\n${said("orderedEnd")}`,
  acceptedPix: (number: string) => `Pedido *#${number}* confirmado. Falta o pagamento do Pix para começar o preparo. O código está na página do pedido, na loja.`,
  refusedStore: (why: string) => "Não conseguimos aceitar seu pedido." + (why ? " " + why : ""),
  expiredStore: "O prazo terminou e seu pedido não foi confirmado.",
  ready: (number: string) => said("ready", { numero: number }),
  departed: (number: string) => said("departed", { numero: number }),
  ordered: (number: string, total: number, when: number, delivery: boolean, pay: string) =>
    `Pedido confirmado! O número é *#${number}*.\nTotal: ${reais(total)}\n${delivery ? "Previsão de entrega" : "Previsão para retirar"}: ${timeText(when)}\n${pay}\n\n${said("orderedEnd")}`,
}

/** What a message says ahead of the summary, such as the answer about a price. */
export const beforeSummary = (body: string) => body.split(reviewTitle)[0]
/** What "Não encontrei" is about, in the customer's words, or nothing. */
export const missingName = (body: string) => /(?:^|\n)Não encontrei "(.+)" no cardápio/.exec(body)?.[1] ?? ""
/** An answer that only asks for it to be said again. */
export const vague = (body: string) => body.endsWith(words.items) || body.endsWith(words.line) || /(^|\n)(Não encontrei ".+" no cardápio|(Em|De) .+ (não )?dá para (acrescentar|tirar))/.test(body)
