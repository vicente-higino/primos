import type { MenuItem } from "../../../src/catalog.ts"
import type { LiveCart } from "./cart.ts"
import { leaves, numberOf } from "./change.ts"
import { flat, wordsOf } from "./listing.ts"
import type { Decision } from "./model.ts"
import { initialChoices } from "../../../src/recipes.ts"
import { priceOf, quoted } from "./prices.ts"
import { courtesy, howItGoes, spelled } from "./speech.ts"

const set = (words: string) => new Set(words.split(" "))
/** Before the first item, and between two of them. */
const opening = set("oi oii fala pessoal bora hj p ola opa oie eae eai bom boa dia tarde noite tudo bem gente prima primo amigo amiga moco moca me mim ve ver manda mandar mande faz fazer faca anota separa queria quero querer gostaria vou eu ai por favor pf pfv pfvr pra para pedir de um uma e o a os as mais | com voces vcs vc hoje so")
const adding = set("tambem coloca acrescenta adiciona bota poe inclui"), breaks = /^(\||e|mais|com|sem|extra)$/
const sized = / \(?\d+ ?(cm|g|ml|l)\)?$/

type Edit = Decision["edits"][number]
type Pick = Edit["choices"][number]
/** Reads one name from here on, however it is spaced: "x tudo", "xtudo" and "x-tudos". The words it took, or zero. */
function taken(words: string[], at: number, name: string) {
  const wanted = name.replaceAll(" ", "")
  let joined = ""
  for (let i = at; i < words.length && joined.length <= wanted.length; i++) { joined += words[i]; if (joined === wanted || joined === wanted + "s" || joined.replace(/s$/, "") === wanted.replace(/s$/, "")) return i - at + 1; if (joined.endsWith("s")) joined = joined.slice(0, -1) }
  return 0
}
const longest = <T>(words: string[], at: number, all: T[], names: (one: T) => string[]) => all.flatMap(one => names(one).map(name => ({ one, size: taken(words, at, name) }))).filter(m => m.size).sort((a, b) => b.size - a.size)
/** The only one that fits best. Two as good as each other are for somebody else to tell apart. */
const only = <T>(found: { one: T; size: number }[]) => found.length && !found.some(f => f.one !== found[0].one && f.size === found[0].size) ? found[0] : null

/** A standard meat choice is already on the line. Only acknowledge its exact count per sandwich. */
export function confirmsRecipe(cart: LiveCart, text: string, items: MenuItem[]) {
  const said = flat(text)
  const type = /^(?:o |pode ser (?:o )?)?(?:normal|tradicional)(?: mesmo)?$/.test(said)
  const meat = /^(?:carne de |(?:os )?(\d+|dois|duas) (?:de )?)?hamburguer(?:es)?(?: normal| normais| os dois)?$/.exec(said)
  const regular = /^(\d+|duas) carnes normais$/.exec(said)
  if (!type && !meat && !regular) return false
  const count = numberOf(meat?.[1] ?? regular?.[1])
  return cart.lines.some(line => items.find(p => p.id === line.productId)?.groups.some(group => {
    const option = group.options.find(o => o.label === group.defaultLabel)
    return flat(group.label) === "carne" && option && (!meat || flat(option.label) === "hamburguer")
      && (!count || count === (group.min ?? 1)) && line.changes["#" + option.id] === String(group.min ?? 1)
  }))
}

/** Give each explicitly different preparation its own line before quantities and removals are checked. */
export function preparedOrder(text: string, items: MenuItem[]) {
  if (/[?？]/u.test(text)) return text
  const said = flat(text).replace(/^(?:(?:oi+|ola|opa|fala|pessoal|boa|bom|dia|tarde|noite|faz|quero|queria|me|ve|manda|separa) )+/, "")
  const pair = /^(?:2|dois|duas) (.+?) (?:um(?:a)? (?:normal|complet[oa]) e (?:o |a )?outr[oa] sem|(?:mas )?so (?:o meu|a minha|um|uma) sem|tira de (?:um|uma) so) (.+)$/.exec(said)
  if (pair) {
    const candidates = items.filter(p => flat(p.name) === pair[1])
    if (candidates.length === 1 && leaves(candidates[0], pair[2].split(" "))) return "1 " + pair[1] + " e 1 " + pair[1] + " sem " + pair[2]
  }
  return text.replace(/\b(?:mais uma por[cç][aã]o extra de|(?:capricha )?com (?:um )?(?:extra|adicional) de|quero acrescentar) ([\p{L}]+(?: prato)?)(?: extra)?(?=\s*(?:$|[,!]))/giu, "com $1 extra")
    .replace(/\b(complet[oa]|normal)\s+e\s+(?:mais\s+)?(?=(?:um|uma|1)\s)/gi, "e ")
}

/**
 * An order written plainly needs no model: a quantity, the name on the menu, what goes out or comes extra, and how it is
 * delivered and paid. One word that is not understood and the answer is null. What it reads goes through the same checks as
 * the model's form. `more`: there is an order already, so it has to say that it adds.
 */
export function plainOrder(text: string, items: MenuItem[], more = false): Decision | null {
  if (/[?？]/u.test(text)) return null
  const words = spelled(text).replace(/[,;.!+\n]+/g, " | ").replace(/[^a-z0-9|]+/g, " ").trim().split(" ").filter(Boolean), edits: Edit[] = []
  if (more && !words.some(w => adding.has(w))) return null
  let at = 0, added = false, item: MenuItem | undefined, tail: string[] = []
  const skip = (test: RegExp) => { while (at < words.length && test.test(words[at])) at++ }
  while (at < words.length) {
    const start = at
    // "Um" may be the quantity, so it is tried before being passed over.
    const quantity = numberOf(words[at]?.replace(/^(\d+)x$/, "$1")) ?? 1, from = numberOf(words[at]?.replace(/^(\d+)x$/, "$1")) === undefined ? at : at + 1
    const read = product(from)
    if (read) {
      if (quantity > 30) return null
      item = read.item; at = from + read.size
      edits.push({ op: "add", line: null, product: items.indexOf(item) + 1, quantity, without: [], choices: read.choices, extras: [], note: null })
      if (!details(edits.at(-1)!, item)) return null
      continue
    }
    if (opening.has(words[at]) || (more && adding.has(words[at])) || (added && words[at] === "tambem")) { added ||= adding.has(words[at]); at++; continue }
    tail = words.slice(start)
    break
  }
  if (!edits.length) return null
  const go = tail.length ? howItGoes(tail.filter(w => w !== "|").join(" ")) : { type: undefined }
  // Glue passed over just before it, such as "no pix", is no reason to doubt.
  if (!go) return null
  return { intent: "order", edits, type: go.type ?? null, address: null, payment: null, change: null, name: null, doubt: null, category: null }

  function product(i: number): { item: MenuItem; size: number; choices: Pick[] } | null {
    const names = (p: MenuItem) => [flat(p.name), flat(p.name).replace(sized, "")]
    const found = only(longest(words, i, items, names))
    // "Pizza média" is a size, and the flavour may come before it.
    const halves = items.filter(p => p.groups.some(g => g.halves)), kind = words[i]?.replace(/s$/, "")
    if (halves.some(p => wordsOf(p.name)[0] === kind)) return pizza(i, halves)
    if (found) {
      const { one: item, size } = found, group = item.groups.find(g => !g.defaultLabel && (g.min ?? 1) > 0)
      if (!group) return { item, size, choices: [] }
      if (group.halves || (group.max ?? 1) > 1) return null
      const next = i + size, skipped = /^(de|sabor)$/.test(words[next] ?? "") ? 1 : 0, chosen = only(longest(words, next + skipped, group.options.filter(o => !o.stockOut), o => [flat(o.label)]))
      // Without it the server asks, and the rest of the words still have to be understood.
      return { item, size: size + (chosen ? skipped + chosen.size : 0), choices: chosen ? [{ group: item.groups.indexOf(group) + 1, option: group.options.indexOf(chosen.one) + 1, quantity: 1, half: "both" }] : [] }
    }
    // "Coca em lata", "guaraná lata".
    const drinks = items.flatMap(p => p.groups.length === 1 && !p.groups[0].halves && p.groups[0].min !== 0 ? p.groups[0].options.filter(o => !o.stockOut).flatMap(o => { const size = taken(words, i, flat(o.label)), next = i + size, gap = /^(em|de|na)$/.test(words[next] ?? "") ? 1 : 0, own = size ? taken(words, next + gap, flat(p.name)) : 0; return own ? [{ one: { p, o }, size: size + gap + own }] : [] }) : [])
    const drink = drinks.length === 1 ? drinks[0] : null
    return drink && { item: drink.one.p, size: drink.size, choices: [{ group: 1, option: drink.one.p.groups[0].options.indexOf(drink.one.o) + 1, quantity: 1, half: "both" }] }
  }
  function pizza(i: number, sizes: MenuItem[]): { item: MenuItem; size: number; choices: Pick[] } | null {
    let next = i + 1, chosen: MenuItem | undefined, first: string | undefined, second: string | undefined
    const labels = [...new Set(sizes.flatMap(p => p.groups.filter(g => g.halves).flatMap(g => g.options.filter(o => !o.stockOut).map(o => o.label))))]
    for (let guard = 0; guard < 12 && next < words.length; guard++) {
      const size = sizes.filter(p => wordsOf(p.name).slice(1).some(w => !/\d/.test(w) && w === words[next]))
      if (!chosen && size.length === 1) { chosen = size[0]; next++; continue }
      if (/^(de|sabor|tamanho)$/.test(words[next]) || (/^(meia|meio|metade|e)$/.test(words[next]) && !second && (words[next] !== "e" || /^(meia|meio|metade)$/.test(words[next + 1] ?? "")))) { next++; continue }
      const flavour = only(longest(words, next, labels, l => [flat(l)]))
      if (!flavour || second) break
      if (first) { if (!words.slice(i, next).some(w => /^(meia|meio|metade)$/.test(w))) break; second = flavour.one } else first = flavour.one
      next += flavour.size
    }
    if (!chosen || !first) return null
    const halved = words.slice(i, next).some(w => /^(meia|meio|metade)$/.test(w)), g = chosen.groups.findIndex(each => each.halves), option = (label: string) => chosen.groups[g].options.findIndex(o => o.label === label) + 1
    if (halved !== !!second || !option(first) || (second && !option(second))) return null
    const choices: Pick[] = second ? [{ group: g + 1, option: option(first), quantity: 1, half: "first" }, { group: g + 1, option: option(second), quantity: 1, half: "second" }] : [{ group: g + 1, option: option(first), quantity: 1, half: "both" }]
    return { item: chosen, size: next - i, choices }
  }
  /** "Sem cebola e milho", "com cheddar", "bacon extra" and "sem refri", up to the next item. */
  function details(edit: Edit, p: MenuItem): boolean {
    for (;;) {
      const back = at
      skip(/^(\||e)$/)
      if (words[at] === "sem") {
        const drink = p.groups.findIndex(g => g.options.some(o => /^sem refri/i.test(o.label)))
        if (drink >= 0 && /^refri\w*$/.test(words[at + 1] ?? "")) { edit.choices.push({ group: drink + 1, option: p.groups[drink].options.findIndex(o => /^sem refri/i.test(o.label)) + 1, quantity: 1, half: "both" }); at += 2; continue }
        let end = at + 1, best = 0, names: string[] = []
        while (end < words.length && end - at < 12 && !/^(\||com|extra)$/.test(words[end]) && numberOf(words[end]) === undefined) { end++; const found = leaves(p, words.slice(at + 1, end)); if (found && !/^(e|nem|sem|o|a|de)$/.test(words[end - 1])) { best = end; names = found } }
        if (!best) return false
        edit.without.push(...names.filter(n => !edit.without.includes(n)))
        at = best
        // "Sem cebola, milho e ervilha" goes on after the comma.
        while (words[at] === "|" || words[at] === "e") { const more = leaves(p, words.slice(at + 1, at + 2)); if (!more || product(at + 1)) break; edit.without.push(...more.filter(n => !edit.without.includes(n))); at += 2 }
        continue
      }
      const told = words[at] === "com" ? 1 : 0, extra = only(longest(words, at + told, p.extras.filter(e => !e.stockOut), e => [flat(e.label)]))
      if (extra && !p.removable.some(name => wordsOf(name)[0] === wordsOf(extra.one.label)[0]) || extra && words[at + told + extra.size] === "extra") {
        const end = at + told + extra!.size, paid = words[end] === "extra"
        if (told || paid) { edit.extras.push({ extra: p.extras.indexOf(extra!.one) + 1, quantity: 1, half: "both" }); at = end + (paid ? 1 : 0); continue }
      }
      if (told) return false
      if (words[at] !== undefined && !breaks.test(words[at])) at = back
      return true
    }
  }
}

const pricing = set("quanto qto qnt qnto quantos custa custam cust sai fica ta esta tao sao preco precos valor valores qual quais cada saber so gostaria queria oi ola opa bom boa dia tarde noite tudo bem gente me diz fala eh e o a os as do da de dos das um uma no na por favor pf pfv ai voces vcs vc ne pra para em gostaria seu |")
/** Only what something on the menu costs. Anything else in the words and it is read whole. */
/** A price-only question can list several quantities. Require a complete parse before summing. */
function quoteList(text: string, items: MenuItem[]) {
  const said = spelled(text).replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim()
  if (!/\b(?:quanto|qto|valor|total|preco|custa)\b/.test(said) || /\b(?:entrega|taxa|troco|pago|pix|ou|cada|manda|quero|nao|retirar)\b/.test(said)) return
  const list = said.replace(/^(?:(?:oi+|ola|opa|boa|noite|dia|tarde|fala|pessoal|bom|gente|por favor) )*/, "")
    .replace(/^(?:quanto (?:fica|sai|custa)|qto fica|qual (?:o )?(?:total|valor|preco)|(?:me )?da (?:o )?valor|(?:queria |gostaria )?(?:so )?(?:saber )?(?:o )?preco) /, "")
    .replace(/^(?:(?:se eu (?:pedir|levar)|de|do|da|para|pra) )+/, "").replace(/ (?:fica|sai|custa) quanto$/, "")
  if (!list.includes(" e ")) return
  const order = plainOrder(list, items)
  if (!order || order.edits.length < 2 || order.type || order.edits.some(e => e.without.length || e.extras.length || e.choices.length)) return
  return order.edits.map(edit => {
    const product = items[edit.product! - 1]
    return { ...priceOf(product, items, initialChoices(product, items)), subtotal: true, ...(edit.quantity! > 1 ? { count: edit.quantity! } : {}) }
  })
}

export function priceAsk(text: string, items: MenuItem[]) {
  const list = quoteList(text, items)
  if (list) return list
  const said = spelled(text), words = said.replace(/[^a-z0-9]+/g, " ").trim().split(" ")
  if (!/\b(quanto|qto|qnto|qnt|precos?|valor(es)?|custam?)\b/.test(said) || /\b(entrega\w*|frete|taxa|total|nao)\b/.test(said)) return null
  // "Quanto custa o x-tudo, quero um" also asks for one.
  if (/\b(quero|manda|mandar|me ve|vou querer|pode)\b|\b(queria|gostaria)\b(?! (de )?saber)/.test(said) || (numberOf(words.find(w => !/^(oi|ola|opa|boa?|dia|tarde|noite|e)$/.test(w))) ?? 0) > 0) return null
  const found = quoted(text, items)
  if (!found.length) return null
  const names = new Set(items.filter(p => found.some(f => f.name.startsWith(p.name))).flatMap(p => [...wordsOf(p.name), wordsOf(p.name).join(""), ...p.groups.flatMap(g => g.options.flatMap(o => wordsOf(o.label))), ...p.extras.flatMap(e => wordsOf(e.label))]))
  return words.every(w => pricing.has(w) || courtesy.has(w) || /^(com|extra|meia|meio|metade|x)$/.test(w) || [...names].some(n => n === w || n + "s" === w || n === "x" + w)) ? found : null
}
