import type { MenuItem } from "../src/catalog.ts"
import { normalize } from "../src/search.ts"
import { like, takenOff } from "../server/messaging/live/listing.ts"
import { namedIn } from "../server/messaging/live/prices.ts"

/*
 * Finds the words customers use that the agent does not know, from chats exported on the phone. Everything happens on this
 * computer. A word is shown only when it is on the menu, is an everyday one, or was used by several customers, so names
 * and addresses stay out even where the filters below miss them.
 */
export type Said = { who: string; text: string }
const invisible = /[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g
/** Android: "27/12/2026 19:33 - Ana: oi". iPhone: "[27/12/2026, 19:33:10] Ana: oi". A line without a date goes on with the one before. */
const start = /^\[?(\d{1,2}\/\d{1,2}\/\d{2,4}),?(?: às)? (\d{1,2}:\d{2}(?::\d{2})?)(?:\s?[ap]\.?m\.?)?(?:\]| -) (.*)$/i
const empty = /^(<.*(oculta|omitted|omitid).*>|.*(imagem|vídeo|áudio|figurinha|documento|gif) (ocultad[oa]|omitid[oa])|mensagem apagada|você apagou esta mensagem|esta mensagem foi apagada|.*\(arquivo anexado\))$/i

export function readChat(file: string): Said[] {
  const said: Said[] = []
  let open = false
  for (const raw of file.replace(/\r/g, "").replace(/[\u202f\u00a0]/g, " ").split("\n")) {
    const line = raw.replace(invisible, ""), found = start.exec(line)
    if (!found) { if (open && line.trim()) said.at(-1)!.text += "\n" + line; continue }
    const colon = found[3].indexOf(": ")
    // Without a name it is a notice of WhatsApp itself.
    open = colon > 0
    if (open) said.push({ who: found[3].slice(0, colon).trim(), text: found[3].slice(colon + 2) })
  }
  return said.map(m => ({ ...m, text: m.text.replace(/<Mensagem editada>/gi, "").trim() })).filter(m => m.text && !empty.test(m.text))
}

/** Whoever is in nearly every chat. Null when that is nobody, or more than one, and then it has to be told. */
export function restaurantIn(chats: Said[][]): string | null {
  const seen = new Map<string, number>()
  for (const chat of chats) for (const who of new Set(chat.map(m => m.who))) seen.set(who, (seen.get(who) ?? 0) + 1)
  const often = [...seen].filter(([, times]) => times > 1 && times >= chats.length * 0.8)
  return often.length === 1 ? often[0][0] : null
}

const list = (words: string) => words.split(/\s+/).filter(Boolean)
/** Words of any conversation. What is not here and not on the menu is either the restaurant's own or somebody's. */
const everyday = new Set(list(`a o as os um uma uns umas e ou de do da dos das em no na nos nas ao aos por pelo pela para pra pro pros pras com sem que se me te lhe eu tu ele ela nos eles elas vc vcs voce voces meu minha meus minhas seu sua seus suas
  esse essa esses essas isso este esta isto aquele aquela aquilo aqui ai ali la ca onde quando como quanto quantos quanta qual quais quem porque pq mas mais menos muito muita muitos pouco so somente apenas tambem tb tbm ja ainda agora hoje ontem amanha sempre nunca depois antes logo cedo tarde noite dia dias hora horas minuto minutos min
  sim nao n s ok okay blz beleza certo ta tah to tou estou esta estao estava foi era ser sou somos e sao vai vou vamos ir indo vem vir veio ver veja viu tem tinha ter tenho temos quero queria quer querem gostaria pode posso podem poderia fazer faz faco fiz feito manda mandar mandei envia enviar pedir pedi pedido pedidos pede trazer traz leva levar entrega entregar entregam entregas retirar retirada buscar busco pegar pego chegar chega chegou
  bom boa oi ola opa obrigado obrigada obg valeu vlw favor pf pfv pfvr desculpa nada tudo todo toda todos todas cada outro outra outros outras mesmo mesma msm igual novo nova grande pequeno pequena media medio inteira inteiro metade meia meio dois duas tres quatro cinco seis sete oito nove dez
  valor preco custa taxa troco pagar pago pagamento pix cartao credito debito dinheiro real reais conta total chave comprovante cardapio menu lanche lanches pizza pizzas sabor sabores tamanho bebida bebidas refrigerante refri suco agua gelada gelado quente frio fria combo promocao aberto fechado abre fecha funciona horario
  completo completa puro pura simples tirar tira retira coloca colocar bota botar por poe adicionar acrescentar adicional extra separado parte cortar cortada fatia fatias bem passado mal pao carne queijo presunto ovo sal acucar gelo guardanapo sache saches talher copo canudo endereco casa apto ap bloco numero rua bairro perto frente portao telefone nome localizacao`))
const units = /^(\d+([.,]\d+)?(x|un|kg|g|ml|l|cm)?|x\d*|r)$/

/** Words of the menu, as written there. */
export function menuWords(items: MenuItem[]) {
  const names = items.flatMap(i => [i.name, i.category, ...i.removable, ...i.parts.map(p => p.name), ...i.extras.map(e => e.label), ...i.groups.flatMap(g => [g.label, ...g.options.flatMap(o => [o.label, ...o.parts.map(p => p.name)])])])
  return new Set(names.flatMap(tokens).filter(w => w.length > 1))
}
export const tokens = (text: string) => normalize(text).replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean)
/** "kkkk", "nãoooo" and "simmm" are one word each. */
const plain = (word: string) => /^(k{2,}|(ha)+h?|(rs)+)$/.test(word) ? "kk" : word.replace(/(.)\1{2,}/g, "$1")

const digits = /(?:\+?\d[\s().-]?){8,}/g, links = /\b(?:https?:\/\/|www\.)\S+/gi, mail = /\S+@\S+/g
/** From the word that opens an address up to where the message is about something else. */
const address = /\b(rua|r\.|av\.?|avenida|travessa|tv\.?|estrada|estr\.?|beco|praca|praça|rodovia|alameda|condominio|condomínio|residencial|vila|quadra|qd|lote|lt|bloco|bl|apto?|apartamento|casa|cep|proximo|próximo|perto|em frente|ao lado|referencia|referência|bairro|endere[cç]o)\b.*?(?=$|\n|\b(pagar|pago|pagamento|pix|cart[aã]o|cr[eé]dito|d[eé]bito|dinheiro|troco)\b)/gi
const naming = /\b(meu nome (?:é|e)|nome(?: é| e|:)?|me chamo|aqui (?:é|e) (?:o|a)|sou (?:o|a)|falar com|em nome de)\s+[^\s,.!?\n]+(?:\s+[A-ZÀ-Ú][^\s,.!?\n]*)*/gi

/** What can be told apart as personal goes first. What is left is only shown word by word, under the rule of `report`. */
export const hidden = (text: string) => text.replace(links, " [link] ").replace(mail, " [e-mail] ").replace(digits, " [telefone] ").replace(address, " [endereço] ").replace(naming, " [nome] ")
const marks = /\[(link|e-mail|telefone|endereço|nome)\]/g

export type Report = { chats: number; messages: number; words: { word: string; customers: number; times: number; near: string[]; off: number; add: number }[]; samples: string[]; dropped: number }
/** `least`: how many customers must have used a word before it is shown. `places`: words of streets and districts, never shown. */
export function report(chats: Said[][], restaurant: string, items: MenuItem[], places: Set<string>, least = 3): Report {
  const menu = menuWords(items), long = [...menu].filter(w => w.length > 3), names = new Set(chats.flatMap(c => c.map(m => m.who)).flatMap(tokens).filter(w => w.length > 2 && !menu.has(w) && !everyday.has(w)))
  const onMenu = (w: string) => menu.has(w) || (w.length > 3 && long.some(m => like(w, m))), known = (w: string) => everyday.has(w) || units.test(w) || onMenu(w)
  const customers = chats.map(chat => chat.filter(m => m.who !== restaurant).map(m => hidden(m.text))).filter(c => c.length)
  const seen = new Map<string, { who: Set<number>; times: number; off: number; add: number; near: Set<string> }>()
  const split = (text: string) => text.split(/(\[[^\]]+\])|\s+/).filter(Boolean).flatMap(part => part.match(marks) ? [part] : tokens(part).map(plain))
  const all = customers.flatMap((chat, who) => chat.flatMap(text => text.split("\n")).map(line => ({ who, words: split(line) })))
  const sale = items.map(i => ({ ...i, availability: "active" as const, prices: i.prices ?? {} }))
  /** On the menu, but not in what they want it taken off: "sem molho" on a burger, when only the pizza has a molho. */
  const strange = (words: string[]) => {
    const text = words.filter(w => !w.startsWith("[")).join(" "), gone = takenOff(text).map(plain).filter(w => w.length > 3 && !everyday.has(w)), [product, ...others] = gone.length ? namedIn(text, sale) : []
    if (!product?.removable.length || others.length) return new Set<string>()
    const own = [...product.removable, ...product.extras.map(e => e.label), ...product.groups.flatMap(g => [g.label, ...g.options.map(o => o.label)]), product.name].flatMap(tokens)
    return new Set(gone.filter(w => menu.has(w) && !own.includes(w)))
  }
  for (const { who, words } of all) for (const [odd, w] of [strange(words)].flatMap(set => words.map(w => [set.has(w), w] as const))) {
    if (w.startsWith("[") || (known(w) && !odd) || names.has(w) || places.has(w) || w.length < 3 || /\d/.test(w)) continue
    const row = seen.get(w) ?? { who: new Set(), times: 0, off: 0, add: 0, near: new Set() }
    row.who.add(who); row.times++; seen.set(w, row)
  }
  const shown = new Map([...seen].filter(([, row]) => row.who.size >= least))
  const safe = (w: string) => w.startsWith("[") || (known(w) && !names.has(w)) || shown.has(w) ? w : "[?]"
  for (const { words } of all) words.forEach((w, i) => {
    const row = shown.get(w)
    if (!row) return
    const before = words.slice(Math.max(0, i - 3), i)
    if (before.some(b => /^(sem|tira|tirar|retira)$/.test(b))) row.off++
    else if (before.some(b => /^(com|mais|extra|adicional)$/.test(b))) row.add++
    if (row.near.size < 3) row.near.add(words.slice(Math.max(0, i - 4), i + 4).map(safe).join(" "))
  })
  // Only messages that ask for something, each once, in no order that leads back to a chat.
  const orders = [...new Set(all.filter(({ words }) => words.length > 2 && words.some(w => onMenu(w) && !everyday.has(w))).map(({ words }) => words.map(safe).join(" ").replace(/(\[\?\] ?){2,}/g, "[?] ").trim()))]
  const clear = orders.filter(o => (o.match(/\[\?\]/g)?.length ?? 0) <= 2).sort()
  return { chats: customers.length, messages: all.length, dropped: [...seen].length - shown.size, samples: clear.slice(0, 400),
    words: [...shown].map(([word, r]) => ({ word, customers: r.who.size, times: r.times, near: [...r.near], off: r.off, add: r.add })).sort((a, b) => b.customers - a.customers || b.times - a.times) }
}
