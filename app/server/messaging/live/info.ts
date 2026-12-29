import { normalize } from "../../../src/search.ts"

const set = (words: string) => new Set(words.split(" "))
const courtesy = "oi ola opa bom boa dia tarde noite tudo bem e eh o a os as um uma de do da dos das no na nos nas em ai aqui la por favor pf pfv me diz fala saber gostaria queria quero poderia pode voces vcs vc voce restaurante loja lanchonete pizzaria estabelecimento"
const place = set("onde endereco localizacao localizados localizado")
/** All that may stand in a question about where the restaurant is. "Meu endereço" and "onde está meu pedido" are about something else. */
const aroundPlace = set(courtesy + " onde endereco localizacao localizados localizado qual fica ficam esta estao sao ta tao manda mande mandar envia enviar passa passar tem seu exato certo mesmo pra para eu buscar retirar ir chegar como faco faz mapa maps google rua bairro que")
const money = set("pix cartao cartoes credito debito dinheiro vr va vale refeicao alimentacao ticket alelo sodexo pluxee visa master mastercard elo amex pagamento pagamentos pagar")
const accepts = /^(aceita[mn]?|recebe[mn]?|pega[mn]?|trabalha[mn]?|quais|formas?|meios?|opcoes)$/, may = /^(posso|passa[mn]?|tem|da|como|consigo|qual)$/
const aroundMoney = set(courtesy + " " + [...money].join(" ") + " pra para posso passa passam tem da como consigo quais qual sao forma formas meio meios opcoes aceita aceitam recebe recebem pega pegam trabalha trabalham com so tambem ou eu entrega retirada hora receber maquininha maquina ja agora online")

export type Info = { where: boolean; pay: boolean; /** What else they wrote. */ rest: string }
function kind(text: string, asked?: string): "where" | "pay" | null {
  const said = normalize(text).replace(/[^a-z0-9]+/g, " ").trim().split(" "), whole = (words: Set<string>) => said.every(w => words.has(w))
  // While a location is awaited, "localização" is about theirs.
  if (said.some(w => place.has(w)) && whole(aroundPlace) && !(["pin", "near", "where"].includes(asked ?? "") && !said.includes("onde"))) return "where"
  // "Posso pagar no pix?" after "Como vai pagar?" chooses it.
  if (said.some(w => money.has(w)) && whole(aroundMoney) && !said.join(" ").includes("pode ser") && said.some(w => accepts.test(w) || (asked !== "payment" && may.test(w)))) return "pay"
  return null
}

/** A question about where the restaurant is or how to pay, told apart from an order in the same message. */
export function infoAsk(text: string, asked?: string): Info | null {
  const all = kind(text, asked)
  if (all) return { where: all === "where", pay: all === "pay", rest: "" }
  const parts = text.split(/(?<=[.!?])\s+|\n+/).filter(part => part.trim()), kinds = parts.map(part => kind(part, asked))
  if (!kinds.some(Boolean)) return null
  const rest = parts.filter((part, i) => !kinds[i] && !/^\s*(oi+|ol[aá]|opa|bom dia|boa tarde|boa noite)[\s,.!?]*$/i.test(part)).join("\n")
  return { where: kinds.includes("where"), pay: kinds.includes("pay"), rest }
}
