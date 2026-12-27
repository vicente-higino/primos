import { timeText } from "../../../src/store/hours.ts"
import { money } from "../../../src/ticketLabels.ts"

export const reais = (cents: number) => money(cents / 100).replace(/\u00a0/g, " ")
const list = (items: string[]) => items.length < 2 ? items.join("") : items.slice(0, -1).join(", ") + " ou " + items.at(-1)
const some = (items: string[], max = 12) => items.slice(0, max).join(", ") + (items.length > max ? " e outros" : "")

/** An answer the customer gives with a tap. The id says what it means, so an old button never means something new. */
export type Choice = { id: string; title: string }
export const taps = {
  human: { id: "human", title: "Falar com atendente" }, menu: { id: "menu:", title: "Ver cardápio" }, agree: { id: "ai:yes", title: "Sim, pode anotar" },
  delivery: { id: "type:Delivery", title: "Entrega" }, pickup: { id: "type:Pickup", title: "Retirada" }, exact: { id: "change:exact", title: "Sem troco" },
  confirm: (quote: string): Choice[] => [{ id: "ok:" + quote, title: "Confirmar pedido" }, { id: "edit:" + quote, title: "Mudar pedido" }, taps.human],
  pay: (methods: { id: string; name: string }[]): Choice[] => methods.map(m => ({ id: "pay:" + m.id, title: m.name })),
  /** Reads as if the customer had written it. Too many to show stay in the text. */
  say: (texts: string[]): Choice[] | undefined => texts.length <= 10 ? texts.map(title => ({ id: "say:" + title.slice(0, 190), title })) : undefined,
  category: (names: string[]): Choice[] | undefined => names.length <= 10 ? names.map(title => ({ id: "menu:" + title.slice(0, 190), title })) : undefined,
} satisfies Record<string, Choice | ((...args: never[]) => Choice[] | undefined)>

/** Everything the agent can say. The model never writes a word of it. */
export const words = {
  notice: "Aqui é o atendente virtual do restaurante. Se preferir, chame uma pessoa da equipe quando quiser.",
  consent: "Oi! Aqui é o atendente virtual do restaurante. Anoto o seu pedido com a ajuda de uma inteligência artificial, da OpenAI, que lê o que você escreve aqui. Pode ser?",
  consentAgain: "Só preciso saber se posso anotar o pedido por aqui, com a ajuda da inteligência artificial.",
  consentThanks: "Obrigado! O que vai ser hoje?",
  refused: "Sem problema. Alguém da equipe responde por aqui.",
  greeting: "Oi! O que vai ser hoje? Pode escrever tudo de uma vez: os itens, se é entrega ou retirada e a forma de pagamento.",
  handoff: "Certo, vou chamar alguém da equipe. A resposta vem por aqui mesmo.",
  allergy: "Para a sua segurança, quem responde sobre alergia ou restrição alimentar é a equipe. Já estou chamando.",
  payment: "Quem confere pagamento é a equipe. Já estou chamando.",
  file: "Recebi o arquivo, mas não consigo abrir por aqui. Vou chamar alguém da equipe.",
  audio: "Ainda não consigo ouvir áudio. Pode escrever o pedido, por favor?",
  trouble: "Não consegui continuar por aqui. Vou chamar alguém da equipe.",
  lost: "Para não errar o seu pedido, vou chamar alguém da equipe.",
  onlyOrders: "Por aqui só consigo ajudar com o pedido. O que você quer pedir?",
  items: "O que você vai querer? Escreva os itens e as quantidades.",
  discarded: "Tudo bem, descartei o que tinha anotado. Nenhum pedido foi feito.",
  noQuote: "Ainda não há um resumo para confirmar.",
  type: "É para entrega ou retirada?",
  street: "Qual é o endereço da entrega? Preciso da rua, do número e do bairro.",
  number: (street: string) => `Qual é o número na ${street}?`,
  district: (street: string, districts: string[]) => `Encontrei ${street} em mais de um bairro. Qual é o seu: ${list(districts)}?`,
  pin: "Não encontrei esse endereço com certeza. Pode mandar a localização? Toque no clipe de anexo, em Localização e em \"Enviar localização atual\". Se não estiver em casa agora, chame a equipe.",
  outside: "Ainda não entregamos nesse endereço. Quer retirar aqui? Se for outro endereço, é só escrever.",
  borderline: "Esse endereço fica no limite entre duas áreas de entrega. Vou chamar alguém da equipe para confirmar a taxa.",
  method: (names: string[]) => `Como vai pagar: ${list(names)}?`,
  card: (names: string[]) => `O cartão é ${list(names)}?`,
  change: (total: number) => `O total é ${reais(total)}. Precisa de troco para quanto?`,
  short: (total: number, given: number) => `O total é ${reais(total)}, e ${reais(given)} não cobre. Faltam ${reais(total - given)}. Vai pagar com quanto?`,
  tooMuch: (total: number) => `O total é ${reais(total)}. Com que nota você vai pagar?`,
  name: "Qual nome coloco no pedido?",
  which: (names: string[]) => `Qual deles: ${list(names)}?`,
  unknown: (text: string) => `Não encontrei "${text}" no cardápio. Quer escolher outra opção?`,
  choose: (product: string, group: string, options: string[]) => `No item ${product}, falta escolher ${group.toLowerCase()}. Temos: ${some(options, 40)}.`,
  addon: (product: string, options: string[]) => options.length ? `Em ${product} dá para acrescentar: ${some(options)}. Qual você quer?` : `Em ${product} não dá para acrescentar nada. Deixo como é?`,
  without: (product: string, options: string[]) => options.length ? `De ${product} dá para tirar: ${some(options, 14)}. O que eu tiro?` : `De ${product} não dá para tirar nada. Deixo como é?`,
  line: "Qual item do pedido você quer mudar?",
  quantity: "Quantas unidades?",
  changed: (name: string) => `${name} não está mais disponível. O que coloco no lugar?`,
  refusedItem: (reason: string) => `${reason} O que prefere mudar?`,
  large: "Para um pedido desse tamanho, quem combina é a equipe. Já estou chamando.",
  menu: (groups: { name: string; items: string[] }[]) => "Hoje temos:\n" + groups.map(g => `*${g.name}*: ${some(g.items, 14)}`).join("\n") + "\n\nO que você vai querer?",
  prices: (name: string, items: { name: string; cents: number; from: boolean }[]) => `*${name}*\n` + items.map(i => `${i.name} · ${i.from ? "a partir de " : ""}${reais(i.cents)}`).join("\n") + "\n\nO que você vai querer?",
  closed: (when: string | null) => "Estamos fechados agora." + (when ? ` Abrimos ${when}.` : " Mande a mensagem de novo quando abrirmos."),
  open: (until: number | null) => "Estamos abertos" + (until ? " até " + timeText(until) : "") + ". O que você vai querer?",
  status: (number: string, state: string) => `O pedido #${number} ${state}.`,
  noOrder: "Não encontrei pedido em andamento feito por aqui. Quer fazer um? Se já pediu de outro jeito, a equipe pode ajudar.",
  review: (summary: string) => `Confira o seu pedido:\n${summary}\n\nPosso confirmar?`,
  confirm: "Posso confirmar o pedido?",
  edit: "O que você quer mudar? É só escrever, como \"tira a cebola\" ou \"mais uma Coca\".",
  old: "Esse resumo ficou para trás. Este é o pedido como está agora.",
  repriced: "Alguma coisa mudou desde o resumo. Confira de novo antes de confirmar.",
  ready: (number: string) => `Seu pedido #${number} está pronto para retirar!`,
  departed: (number: string) => `Seu pedido #${number} saiu para entrega!`,
  ordered: (number: string, total: number, when: number, delivery: boolean, pay: string) =>
    `Pedido confirmado! O número é *#${number}*.\nTotal: ${reais(total)}\n${delivery ? "Previsão de entrega" : "Previsão para retirar"}: ${timeText(when)}\n${pay}\n\nPara mudar ou cancelar, fale com a equipe.`,
}
