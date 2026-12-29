import { normalize } from "../../../src/search.ts"
import { feeAsk } from "./fees.ts"

const set = (words: string) => new Set(words.split(" "))
const courtesy = "oi ola opa bom boa dia tarde noite tudo bem e eh o a os as um uma de do da dos das no na nos nas em ai aqui la por favor pf pfv me diz fala saber gostaria queria quero poderia pode voces vcs vc voce restaurante loja lanchonete pizzaria estabelecimento"
const place = set("onde endereco localizacao localizados localizado")
/** All that may stand in a question about where the restaurant is. "Meu endereço" and "onde está meu pedido" are about something else. */
const aroundPlace = set(courtesy + " onde endereco localizacao localizados localizado qual fica ficam esta estao sao ta tao manda mande mandar envia enviar passa passar tem seu exato certo mesmo pra para eu buscar retirar ir chegar como faco faz mapa maps google rua bairro que")
const money = set("maquininha maquininhas maquina pix cartao cartoes credito debito dinheiro vr va vale refeicao alimentacao ticket alelo sodexo pluxee visa master mastercard elo amex pagamento pagamentos pagar")
/** "O entregador traz troco?", and not "troco pra 50?". */
export const asksChange = (text: string) => /[?？]/u.test(text) && !/\d/.test(text) && /\b(traz|trazem|leva|levam|tem|vem com|vai com|anda com|consegue|da)\b.*\btroco\b/.test(normalize(text))
const accepts = /^(aceita[mn]?|recebe[mn]?|pega[mn]?|trabalha[mn]?|quais|formas?|meios?|opcoes|leva[mn]?|traz(?:em)?)$/, may = /^(posso|passa[mn]?|tem|da|como|consigo|qual)$/
const aroundMoney = set(courtesy + " " + [...money].join(" ") + " pra para posso passa passam tem da como consigo quais qual sao forma formas meio meios opcoes aceita aceitam recebe recebem pega pegam trabalha trabalham com so tambem ou eu entrega retirada hora receber ja agora online entregador entregadores motoboy moto leva levam traz trazem ele")

const hour = /^(horas?|horarios?|fecham?|abrem?|abert[oa]s?|funcionam?|funcionamento|atendem?)$/
const aroundHours = set(courtesy + " ate que quando qual quais ficam fica funcionam funciona atendem atende abre abrem fecha fecham aberto abertos aberta horas hora horario horarios funcionamento hoje ainda esta estao ta tao vao vai com")
export type Info = { where: boolean; pay: boolean; /** Until when it is open. */ hours?: true; /** What the delivery costs, beside something else. */ fee?: true; /** What else they wrote. */ rest: string }
type Kind = "where" | "pay" | "hours" | "fee"
function kind(text: string, asked?: string): Kind | null {
  const said = normalize(text).replace(/[^a-z0-9]+/g, " ").trim().split(" "), whole = (words: Set<string>) => said.every(w => words.has(w))
  // While a location is awaited, "localização" is about theirs.
  if (said.some(w => place.has(w)) && whole(aroundPlace) && !(["pin", "near", "where"].includes(asked ?? "") && !said.includes("onde"))) return "where"
  // "Posso pagar no pix?" after "Como vai pagar?" chooses it.
  if (said.some(w => money.has(w)) && whole(aroundMoney) && !said.join(" ").includes("pode ser") && said.some(w => accepts.test(w) || (asked !== "payment" && may.test(w)))) return "pay"
  if (said.some(w => hour.test(w)) && said.some(w => /^(horas?|horarios?|quando|ate)$/.test(w)) && whole(aroundHours)) return "hours"
  return null
}

/** A question about where the restaurant is or how to pay, told apart from an order in the same message. */
export function infoAsk(text: string, asked?: string): Info | null {
  // "Passa no débito" chooses a payment. "Passa no débito?" asks about acceptance.
  if (!/[?？]/u.test(text) && /\bpassa (?:no |o )?(?:debito|credito)\b/.test(normalize(text))) return null
  const all = kind(text, asked)
  const told = (kinds: (Kind | null)[], rest: string): Info => ({ where: kinds.includes("where"), pay: kinds.includes("pay"), ...(kinds.includes("hours") ? { hours: true as const } : {}), ...(kinds.includes("fee") ? { fee: true as const } : {}), rest })
  if (all) return told([all], "")
  // "Quanto é a entrega e aceita cartão?" is two questions, only when each half is one by itself.
  const either = (part: string) => kind(part, asked) ?? (feeAsk(part)?.place === "" ? "fee" as const : null)
  const halves = text.split(/\s*[?!.,\n]+\s*(?:e\s+)?|\s+e\s+/i).filter(part => part.trim() && !/^\s*(oi+|ol[aá]|opa|bom dia|boa tarde|boa noite)\s*$/i.test(part)), both = halves.map(either)
  if (halves.length > 1 && both.every(Boolean) && new Set(both).size > 1) return told(both, "")
  const parts = text.split(/(?<=[.!?])\s+|\n+/).filter(part => part.trim()), kinds = parts.map(part => kind(part, asked))
  if (!kinds.some(Boolean)) return null
  const rest = parts.filter((part, i) => !kinds[i] && !/^\s*(oi+|ol[aá]|opa|bom dia|boa tarde|boa noite)[\s,.!?]*$/i.test(part)).join("\n")
  return told(kinds, rest)
}
