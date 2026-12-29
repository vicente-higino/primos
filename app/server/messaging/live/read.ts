import type { MenuItem } from "../../../src/catalog.ts"
import type { LiveCart } from "./cart.ts"
import { knownDistrict } from "../../maps.ts"
import { leaves, numberOf } from "./change.ts"
import { counted, countedIn, countMismatches, flat, wordsOf } from "./listing.ts"
import type { Decision } from "./model.ts"
import { initialChoices } from "../../../src/recipes.ts"
import { priceOf, quoted } from "./prices.ts"
import { courtesy, howItGoes, spelled } from "./speech.ts"

const set = (words: string) => new Set(words.split(" "))
/** Before the first item, and between two of them. */
const opening = set("comer oi oii fala pessoal bora hj p ola opa oie eae eai bom boa dia tarde noite tudo bem gente prima primo amigo amiga moco moca me mim ve ver manda mandar mande faz fazer faca anota separa queria quero querer gostaria vou eu ai por favor pf pfv pfvr pra para pedir de um uma e o a os as mais | com voces vcs vc hoje so")
const adding = set("tambem coloca acrescenta adiciona bota poe inclui"), breaks = /^(\||e|mais|com|sem|extra)$/
const sized = / \(?\d+ ?(cm|g|ml|l)\)?$/

type Edit = Decision["edits"][number]
type Pick = Edit["choices"][number]
/** Of the pizzas of a size, those with nothing else in the name that was not said: "pizza média" is not the sweet one. */
const sized_ = (all: MenuItem[], word: string | undefined, words: string[]) => {
  const own = (p: MenuItem) => wordsOf(p.name).slice(1).filter(w => !/\d/.test(w)), found = all.filter(p => own(p).some(w => w === word || w + "s" === word)), plain = found.filter(p => own(p).every(w => w === word || w + "s" === word || words.includes(w)))
  // "Pizza doce de chocolate", when there is one size of it.
  if (!plain.length) return found
  const full = plain.filter(p => own(p).length === Math.max(...plain.map(x => own(x).length)))
  return full.length === 1 ? full : plain
}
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

/** Only a direct answer to the address prompt. Leave directions, complements and mixed orders intact for the model. */
export async function plainAddress(text: string): Promise<Decision | null> {
  const match = /^((?:rua|avenida|travessa|alameda|estrada) [\p{L}'-]+(?: [\p{L}'-]+){0,7}),? +(\d{1,6}), +([\p{L}'-]+(?: [\p{L}'-]+){0,6})\.?$/iu.exec(text.trim())
  if (!match) return null
  const [, street, number, district] = match
  if (street.length > 90 || district.length > 60 || !Number(number)) return null
  // In "Rua das Flores apto 42", 42 is not the house number.
  if (/\b(ap|apt|apto|apartamento|bloco|casa|quadra|lote|andar|porta[o]?|fundos|loja|esquina|perto|sem|com|mais|quero|tira|coloca|pix|troco|nao|muda|cancela|entrega)\b/.test(flat(street))) return null
  if (!await knownDistrict(district)) return null
  return { intent: "order", edits: [], type: "Delivery", address: { street, number, district, complement: null, reference: null }, payment: null, change: null, name: null, doubt: null, category: null }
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
export function plainOrder(text: string, items: MenuItem[], more = false): (Decision & { /** The same order with each preparation on its own, for the checks that follow. */ said?: string }) | null {
  text = text.replace(/^(?:oi+|olá),? tudo bem\?[ ,]+/i, "").replace(/^e a[ií] beleza[,! ]+/i, "")
    .replace(/^pode (?:me )?mandar (?=(?:um|uma|dois|duas|tr[eê]s|\d{1,2})\s)/i, "manda ")
    .replace(/^(?:al[oô]|ah),\s+/i, "").replace(/\bprepara (?=(?:um|uma|dois|duas|tr[eê]s|\d+) )/i, "faz ")
    .replace(/\bs[oó] que sem /i, "sem ").replace(/[ ,]+obrigad[oa][.!]*$/i, "")
  if (/[?？]/u.test(text)) return null
  let split = false, unclear = false
  // "Eu gostaria de fazer um pedido: um x-tudo", "queria um lanche, o x-tudo".
  const words = spelled(text).replace(/\b(?:eu )?(?:gostaria de|queria|quero|vou) (?:fazer|pedir) (?:um|meu|o meu) pedido\b/g, " ").replace(/\b(?:um|uns) lanches?\b(?=[ ,:]+(?:o|um|uma) )/g, " ").replace(/\b(?:n?um|n?uma) d(?:eles|elas)\b/g, "um deles").replace(/[,;.!+\n]+/g, " | ").replace(/[^a-z0-9|]+/g, " ").trim().split(" ").filter(Boolean), edits: Edit[] = []
  if (more && !words.some(w => adding.has(w))) return null
  let at = 0, added = false, item: MenuItem | undefined, tail: string[] = []
  const skip = (test: RegExp) => { while (at < words.length && test.test(words[at])) at++ }
  while (at < words.length) {
    const start = at
    if (edits.length && item && (several(edits.at(-1)!, item) || another(item))) continue
    // "X-bacon e x-egg, o x-egg com cheddar" speaks of the one already said.
    if (/^(o|a)$/.test(words[at]) && edits.length) {
      const again = product(at + 1), same = again && edits.filter(e => e.product === items.indexOf(again.item) + 1)
      if (again && same?.length) {
        if (same.length > 1 || same[0].quantity !== 1 || again.choices.length) return null
        at += 1 + again.size
        const before = at
        if (!details(same[0], again.item) || at === before) return null
        split = true
        continue
      }
    }
    // "Um" may be the quantity, so it is tried before being passed over.
    const count = /^outr[oa]$/.test(words[at]) && edits.length ? 1 : numberOf(words[at]?.replace(/^(\d+)x$/, "$1")), from = count === undefined ? at : at + 1
    let quantity = count ?? 1
    const list = quantity > 1 && pizzas(from, quantity)
    if (list) { edits.push(...list.edits); at = list.at; item = undefined; split = true; continue }
    const read = product(from)
    if (read) {
      if (quantity > 30) return null
      item = read.item; at = from + read.size
      // "X-tudo, 2 unidades".
      const after = words[at] === "|" ? at + 1 : at
      if (count === undefined && numberOf(words[after]) && /^(unidades?|un)$/.test(words[after + 1] ?? "")) { quantity = numberOf(words[after])!; at = after + 2 }
      edits.push({ op: "add", line: null, product: items.indexOf(item) + 1, quantity, without: [], choices: read.choices, extras: [], note: null })
      if (!details(edits.at(-1)!, item)) return null
      continue
    }
    // "Quero uma e um x-tudo": one of what they asked about before, which only the conversation tells.
    if (/^(uma|dois|duas|tres|quatro)$/.test(words[at]) && /^(e|\|)$/.test(words[at + 1] ?? "")) return null
    if (opening.has(words[at]) || (more && adding.has(words[at])) || (added && words[at] === "tambem")) { added ||= adding.has(words[at]); at++; continue }
    tail = words.slice(start)
    break
  }
  if (!edits.length || unclear) return null
  const go = tail.length ? howItGoes(tail.filter(w => w !== "|").join(" ")) : { type: undefined }
  // Glue passed over just before it, such as "no pix", is no reason to doubt.
  if (!go) return null
  // What was split still has to add up to what they asked for.
  if (split && /\boutr[oa]\b/.test(words.join(" ")) && countMismatches(text, [...new Set(edits.map(e => items[e.product! - 1]))], edits.map(e => ({ id: "", productId: items[e.product! - 1].id, name: "", quantity: e.quantity!, changes: {} }))).some(m => m.expected > 1 && m.actual > m.expected)) return null
  return { intent: "order", edits, type: go.type ?? null, address: null, payment: null, change: null, name: null, doubt: null, category: null, ...(split ? { said: edits.map(told).join(" e ") + (tail.length ? ", " + tail.filter(w => w !== "|").join(" ") : "") } : {}) }

  function told(edit: Edit) {
    const p = items[edit.product! - 1], chosen = edit.choices.map(c => { const g = p.groups[c.group - 1], label = flat(g.options[c.option - 1].label); return g.halves ? (c.half === "both" ? "de " : c.half === "first" ? "metade " : "e metade ") + label : counted(g) ? (c.quantity > (g.min ?? 1) || edit.choices.filter(x => x.group === c.group).length > 1 ? "com " + c.quantity + " " + label : "de " + label) : label })
    return [edit.quantity, flat(p.name).replace(sized, ""), ...chosen, ...(edit.without.length ? ["sem " + edit.without.map(flat).join(" e ")] : []), ...edit.extras.map(x => "com " + flat(p.extras[x.extra - 1].label) + " extra")].join(" ")
  }
  /** "Um sem cebola e outro com cheddar", of the two just said. */
  function several(edit: Edit, p: MenuItem): boolean {
    const back = at
    let left = edit.quantity!, found = false
    if (left < 2) return false
    const made: Edit[] = []
    for (;;) {
      const here = at
      // "Dois x-tudo e um sem cebola" may well be three.
      if (!made.length && words[at] === "e" && !words.slice(at, at + 4).some(w => /^d(eles|elas)$/.test(w))) { unclear ||= numberOf(words[at + 1]) !== undefined && /^(sem|com|complet[oa]s?|normal|normais)$/.test(words[at + 2] ?? ""); break }
      skip(/^(\||e|sendo|mas|so|em|de|o|a|no|na)$/)
      const n = /^(outr|primeir|segund|terceir|ultim)[oa]$/.test(words[at] ?? "") ? 1 : words[at] === "metade" && !made.length && left % 2 === 0 && !p.groups.some(g => g.halves) ? left / 2 : numberOf(words[at])
      if (n === undefined || n > left || (n === left && !made.length)) { at = here; break }
      at++
      if (/^(deles|delas)$/.test(words[at] ?? "")) at++
      const one: Edit = { ...edit, quantity: n, without: [...edit.without], choices: [...edit.choices], extras: [...edit.extras] }, from = at
      if (/^(complet[oa]s?|normal|normais)$/.test(words[at] ?? "")) at++
      else if (!details(one, p) || at === from) { at = here; break }
      made.push(one); left -= n; found = true
      if (!left) break
    }
    if (!found) { at = back; return false }
    split = true
    edits.pop()
    if (left) edits.push({ ...edit, quantity: left })
    edits.push(...made)
    return true
  }
  /** "Duas latas de pepsi e uma de fanta uva": another of the same, by what is chosen in it. */
  function another(p: MenuItem): boolean {
    const last = edits.at(-1)!, back = at
    skip(/^(\||e|mais)$/)
    // "Um x-tudo de frango e outro de carne normal". Beside a burger that was counted, "outro" may be the meat.
    const one_ = /^outr[oa]$/.test(words[at] ?? ""), others = one_ ? 1 : (last.choices.length || last.without.length || last.extras.length) && /^(normal|normais|complet[oa]s?|tradiciona(l|is))$/.test(words[at + 1] ?? "") ? numberOf(words[at]) : undefined
    if (others && !product(at + 1) && !p.groups.some(g => g.halves)) {
      const one: Edit = { op: "add", line: null, product: items.indexOf(p) + 1, quantity: others, without: [], choices: [], extras: [], note: null }
      if (words.slice(0, back).some(w => /^hamburguer/.test(w)) && !wordsOf(p.name).some(w => /^hamburguer/.test(w))) { unclear = true; at = back; return false }
      const from = ++at, plain = /^(?:(?:de|com) (?:(?:a|o) )?)?(?:(?:carne|hamburguer) )?(?:normal|normais|comum|tradicional|tradicionais|complet[oa]s?)\b/.exec(words.slice(at).join(" "))
      if (plain) at += plain[0].split(" ").length
      if ((plain || details(one, p)) && at > from && (at === words.length || breaks.test(words[at]))) { split = true; edits.push(one); return true }
      at = back
      return false
    }
    const n = numberOf(words[at]), g = p.groups.findIndex(x => !x.halves && (x.max ?? 1) === 1 && last.choices.some(c => p.groups[c.group - 1] === x))
    const chosen = n !== undefined && g >= 0 && words[at + 1] === "de" ? only(longest(words, at + 2, p.groups[g].options.filter(o => !o.stockOut), o => [flat(o.label)])) : null
    if (!chosen) { at = back; return false }
    at += 2 + chosen.size
    split = true
    edits.push({ op: "add", line: null, product: items.indexOf(p) + 1, quantity: n!, without: [], choices: [{ group: g + 1, option: p.groups[g].options.indexOf(chosen.one) + 1, quantity: 1, half: "both" }], extras: [], note: null })
    return details(edits.at(-1)!, p)
  }
  /** "Duas pizzas médias, uma de calabresa e uma de mussarela". */
  function pizzas(i: number, total: number): { edits: Edit[]; at: number } | null {
    const all = items.filter(p => p.groups.some(g => g.halves)), kind = wordsOf(all[0]?.name ?? "")[0]
    // "Três médias: calabresa, mussarela e atum".
    const unsaid = words[i]?.endsWith("s") && all.some(p => wordsOf(p.name).slice(1).some(w => w + "s" === words[i])) ? 1 : 0
    if (!unsaid && (!kind || words[i]?.replace(/s$/, "") !== kind)) return null
    i -= unsaid
    const size = sized_(all, words[i + 1], words)
    if (size.length !== 1) return null
    const [p] = size, g = p.groups.findIndex(x => x.halves), made: Edit[] = []
    let next = i + 2, left = total
    const flavour = (at: number) => only(longest(words, at, p.groups[g].options.filter(o => !o.stockOut), o => [flat(o.label)]))
    const listed: number[] = []
    for (let at = next; listed.length < total;) { while (/^(\||e|de|sendo)$/.test(words[at] ?? "")) at++; const one = flavour(at); if (!one) break; listed.push(p.groups[g].options.indexOf(one.one) + 1); at += one.size; if (listed.length === total && !/^(meia|meio|metade)$/.test(words[next] ?? "")) return { edits: listed.map(option => ({ op: "add", line: null, product: items.indexOf(p) + 1, quantity: 1, without: [], choices: [{ group: g + 1, option, quantity: 1, half: "both" }], extras: [], note: null })), at } }
    while (left > 0) {
      while (/^(\||e|sendo)$/.test(words[next] ?? "")) next++
      const n = /^outr[oa]$/.test(words[next] ?? "") ? 1 : numberOf(words[next])
      if (!n || n > left) return null
      const at = next + (words[next + 1] === "de" ? 2 : 1), chosen = only(longest(words, at, p.groups[g].options.filter(o => !o.stockOut), o => [flat(o.label)]))
      if (!chosen) return null
      made.push({ op: "add", line: null, product: items.indexOf(p) + 1, quantity: n, without: [], choices: [{ group: g + 1, option: p.groups[g].options.indexOf(chosen.one) + 1, quantity: 1, half: "both" }], extras: [], note: null })
      left -= n; next = at + chosen.size
    }
    return made.length > 1 ? { edits: made, at: next } : null
  }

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
      const size = sized_(sizes, words[next], words)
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
  /** "De frango", "com uma carne a mais", "as duas carnes de picanha": the longest run of words that says which and how many. */
  function meats(edit: Edit, p: MenuItem): boolean {
    for (const [i, g] of p.groups.entries()) {
      if (!counted(g) || edit.choices.some(c => c.group === i + 1)) continue
      const own = new Set([...wordsOf(g.label), ...g.options.flatMap(o => wordsOf(o.label))].filter(w => w.length > 3)), fits = (w: string) => /^(com|de|a|as|o|os|um|uma|dois|duas|tres|quatro|\d|e|outra|mais|extras?|adiciona(l|is)|normal|normais|junto|todas?)$/.test(w) || own.has(w) || own.has(w.replace(/(es|s)$/, ""))
      let end = at
      while (end < words.length && end - at < 9 && fits(words[end])) end++
      for (; end > at; end--) {
        const run = words.slice(at, end)
        if (/^(e|com|de|a|as|o|os|um|uma|mais)$/.test(run.at(-1)!) && run.slice(-2).join(" ") !== "a mais" || !run.some(w => own.has(w) || own.has(w.replace(/(es|s)$/, "")))) continue
        // "Dois x-tudo, um de frango" is one of the two. "Uma carne de frango" is in each.
        if ((g.min ?? 1) === 1 && run.some((w, k) => k > 0 && w !== "de" && numberOf(w) !== undefined && run[k - 1] === "e")) continue
        const lead = run.findIndex(w => numberOf(w) !== undefined || /^outr[oa]$/.test(w))
        if (lead >= 0 && lead <= 1 && edit.quantity! > 1 && !new RegExp("^" + wordsOf(g.label)[0] + "s?$|^hamburguer(es)?$").test(run[lead + 1] ?? "")) return false
        // "E outra normal" and "a normal" add nothing: the rest is as it comes.
        const counts = countedIn(p, g, flat(p.name) + " " + run.join(" "))
        if (!counts || counts === "ask" || !Object.keys(counts).length) continue
        // The words of the next item are its own.
        if (run.some((w, k) => k > 0 && numberOf(w) !== undefined && product(at + k + 1))) continue
        edit.choices.push(...Object.entries(counts).map(([id, quantity]) => ({ group: i + 1, option: g.options.findIndex(o => o.id === id) + 1, quantity, half: "both" as const })))
        at = end
        return true
      }
    }
    return false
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
      if (meats(edit, p)) continue
      const told = /^(com|coloca|bota|poe|joga|adiciona|acrescenta)$/.test(words[at] ?? "") ? 1 : 0, extra = only(longest(words, at + told, p.extras.filter(e => !e.stockOut), e => [flat(e.label)]))
      if (extra && !p.removable.some(name => wordsOf(name)[0] === wordsOf(extra.one.label)[0]) || extra && words[at + told + extra.size] === "extra") {
        const end = at + told + extra!.size, paid = words[end] === "extra"
        if (told || paid) { edit.extras.push({ extra: p.extras.indexOf(extra!.one) + 1, quantity: 1, half: "both" }); at = end + (paid ? 1 : 0); continue }
      }
      if (told && words[at] !== "com") { at = back; return true }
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

/** "Um x-tudo", "e uma guaravita", "a guaravita pode ser guaraviton": the lines that are an order, and those that change it. */
export function firstThenChange(text: string, items: MenuItem[]): { first: Decision; said: string; rest: string } | null {
  const lines = text.split("\n").map(l => l.trim()).filter(Boolean)
  for (let n = lines.length - 1; n > 0; n--) {
    const said = lines.slice(0, n).join("\n"), read = plainOrder(said, items)
    if (read) { const { said: apart, ...first } = read; return { first, said: apart ?? said, rest: lines.slice(n).join("\n") } }
  }
  return null
}
/** "Quanto tá o x-tudo de picanha?" and then "quero um", as one order. Only when the question is about a single thing on the menu. */
export function asksThenOrders(text: string, items: MenuItem[]): string | null {
  const lines = text.split("\n").map(l => l.trim()).filter(Boolean), last = lines.at(-1) ?? ""
  if (lines.length < 2 || !/[?？]/u.test(lines.slice(0, -1).join(" "))) return null
  const wants = /^(?:entao )?(?:quero|queria|manda|me ve|ve|vou querer|pode mandar|faz|me manda) (um|uma|\d{1,2}|dois|duas|tres|quatro)(?: dess[ea]s?| entao| pra mim| por favor)*[.! ]*$/.exec(spelled(last))
  if (!wants) return null
  const asked = spelled(lines.slice(0, -1).join(" ")).replace(/[?？.!,]+/g, " ").replace(/\s+/g, " ").trim().replace(/^(?:(?:oi+|ola|opa|bom dia|boa tarde|boa noite) )+/, "")
    .replace(/^(?:quanto (?:ta|esta|custa|e|fica|sai)|qnto (?:ta|custa|e)|qual (?:o )?(?:valor|preco) d|o que (?:vem|tem) n|(?:voces |vcs )?tem) ?(?:[oa] )?/, "")
  const whole = wants[1] + " " + asked
  return plainOrder(whole, items)?.edits.length === 1 ? whole : null
}
