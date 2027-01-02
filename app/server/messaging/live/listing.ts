import type { MenuItem } from "../../../src/catalog.ts"
import { normalize } from "../../../src/search.ts"
import { spelled } from "./speech.ts"
import { halfKeys } from "../../../src/recipes.ts"
import type { LiveLine } from "./cart.ts"
import type { Decision } from "./model.ts"
import { spoken } from "./prices.ts"

/**
 * How the customers of this restaurant write, from their own messages (owner, 2026-12-28): "catchup" and "katchup",
 * "parmesão" for the grated cheese and "molho cru" for the molho.
 */
const theirs: [RegExp, string][] = [[/\b(?:4|quatro) queijos?\b/g, "quatro queijos"], [/\b(?:c|k|qu)[ae]t?ch?(?:up|ap|upe|hup)\b|\bk[ae]tch?up\b/g, "ketchup"], [/\bmolhos? (?:de )?(?=ketchup|maionese|mostarda)/g, ""], [/\bmolho cr[ua]a?\b/g, "molho"], [/\bum dos molhos\b/g, ""], [/\bqueijo (?=cheddar\b|catupiry\b)/g, ""], [/\bmolhos? prontos?\b/g, "ketchup mostarda maionese"],
  [/\bqueijo parmes[ao]+\b|\bparmes[ao]+\b/g, "queijo ralado"], [/\b(?:discos?|bifes?|blends?)(?= |$)/g, "carne"], [/\b(dois|duas|tres|quatro|\d) carne\b/g, "$1 carnes"], [/\bqueijo (?:queijo )?ralado\b|\bqueijo ralada\b/g, "queijo ralado"]]
export const flat = (text: string) => theirs.reduce((said, [how, word]) => said.replace(how, word), spelled(text).replace(/[^a-z0-9]+/g, " ").trim()).replace(/\s+/g, " ").trim()
export const wordsOf = (text: string) => flat(text).split(" ").filter(Boolean)
function distance(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}
/** "maio" is maionese, "chedar" is cheddar and "ovos" is ovo. */
export function like(said: string, word: string) {
  if (said === word || said === word + "s" || (said.length >= 4 && word.startsWith(said))) return true
  // One letter apart, and two different things on every burger.
  if (/^m[io]lho$/.test(said) && /^m[io]lho$/.test(word)) return false
  // "Queiju" and "presuntu", as it sounds.
  if (said.length >= 4 && said.replace(/u(s?)$/, "o$1") !== said && like(said.replace(/u(s?)$/, "o$1"), word)) return true
  return said[0] === word[0] && word.length >= 5 && said.length >= 4 && distance(said, word) <= (word.length >= 8 ? 2 : 1)
}
/** Which words of a name were written. Without the first, nothing was. */
function heard(said: string[], label: string) {
  const [first, ...others] = wordsOf(label)
  return first && said.some(w => like(w, first)) ? [first, ...others.filter(o => said.some(w => like(w, o)))] : []
}

/**
 * Whether the customer spoke of an add-on at all. Without this, one the model made up would be charged. "Queijo" where the
 * recipe has "Queijo ralado" is what already comes, and not a "Queijo prato" to pay for.
 */
export function mentioned(product: MenuItem, label: string, text: string) {
  const own = heard(wordsOf(text), label)
  if (!own.length) return false
  if (own.length === wordsOf(label).length || spoken(product.name, label, text).more || (slice(wordsOf(text)) && wordsOf(label)[1] === "prato")) return true
  return ![...product.removable, ...product.parts.map(p => p.name)].some(name => flat(name) !== flat(label) && own.every(w => wordsOf(name).includes(w)))
}
/** Words that ask for something to be left out. Otherwise a removal the model made up would reach the kitchen. */
export const takesOff = (text: string) => /\b(sem|tir\w*|retir\w*|remov\w*|menos|nao|nada|so|somente|apenas|pur[oa]|sec[oa]|simples|tro(?:ca|car|que)|alerg\w*|dispens\w*|fora)\b/.test(flat(text))

const quantities = new Set("um uma dois duas tres quatro cinco seis sete oito nove dez".split(" ")), beside = new Set("com c mais sem e de extra numero n".split(" "))
/** From here on it is about paying or delivering. "Rua do Milho" is no ingredient. */
const elsewhere = /^(rua|r|av|avenida|travessa|estrada|bairro|entreg\w*|pag\w*|cartao|credito|debito|pix|dinheiro|troco|retirad\w*|buscar|nome|endereco)$/
/** The words about each of the items, when they can be told apart. */
export function parts(text: string, count: number): string[] | null {
  const own = goods(text)
  if (count === 1) return [own.join(" ")]
  const cut = cuts(own)
  // Whatever comes before the first quantity is courtesy, in words nobody listed.
  if (count > 1 && cut.length === count + 1 && !quantities.has(cut[0][0]) && !/^\d/.test(cut[0][0])) cut.splice(0, 2, [...cut[0].filter(w => !/^retir/.test(w)), ...cut[1]])
  return shared(own, count) ?? (cut.length === count ? cut.map(c => c.join(" ")) : null)
}
const goods = (text: string) => {
  const all = wordsOf(text), first = all.findIndex(w => dish.test(w) || /^(medias?|familias?|gigantes?)$/.test(w))
  // "Retirada, pix, um x-burguer sem milho": how it goes came first, and the items are what follows it.
  let start = first > 0 && all.slice(0, first).some(w => elsewhere.test(w)) ? first : 0
  if (start && (quantities.has(all[start - 1]) || /^\d{1,2}x?$/.test(all[start - 1]))) start--
  const said = all.slice(start), end = said.findIndex((w, i) => i > 0 && elsewhere.test(w))
  return end < 0 ? said : said.slice(0, end)
}
const opening = new Set("pessoal desce separa prepara solta bota traz arruma arranja chefe fala salve alo ei eai gente moco moca certo blz beleza comer oi oii ola opa bom boa dia tarde noite tudo bem quero queria querer gostaria gostaria vou eu me ve ver manda mandar mande pode poderia fazer faz pedir pedido um favor por pf pfv hoje entao e ok sim de pra mim mais so amigo amiga prima primo anota ai seria serao sao vai ser".split(" ").filter(w => w !== "um"))
/** What "mais um" is followed by when it is one more item, and not more of something in the one before. */
const dish = /^(x|x[a-z]+|xis|pizzas?|big|duplo|hamburguer(es)?|cachorros?|batatas?|guarav\w+|guarana|cocas?|pepsis?|sprites?|fantas?|aguas?|latas?|ice|refri\w*)$/
/** Cut at each quantity, and at "o outro" when asked to. */
function cuts(own: string[], others = false) {
  const cut: string[][] = []
  own.forEach((w, i) => { if (!cut.length || (others && /^outr[oa]s?$/.test(w)) || ((quantities.has(w) || /^\d{1,2}x?$/.test(w)) && !(i > 0 && beside.has(own[i - 1]) && own[i - 1] !== "e" && !(own[i - 1] === "mais" && dish.test(own[i + 1] ?? "")))
    // "Quero duas carnes" is of the sandwich before it.
    && !(i > 0 && /^carnes?$/.test(own[i + 1] ?? ""))
    // "Tira a maionese dos 4", "as duas de frango" and "sem os três molhos" are of what was already said. "Os dois sem milho" is about more than the last item.
    && !(i > 0 && /^[dn]?[oa]s$/.test(own[i - 1]) && /^(?:de|ketchup|maionese|mostarda|molhos?)?$/.test(own[i + 1] ?? ""))
    // "Coca 2 litros" and "guaraná de 1,5" are one drink.
    && !(i > 0 && /^(litros?|l|ml|gramas?|cm)$/.test(own[i + 1] ?? ""))
    && !(i > 0 && /^\d+$/.test(own[i - 1]) && /^\d+$/.test(w)))) cut.push([w]); else cut.at(-1)!.push(w) })
  // "Quero 1 x-duplo": the courtesy before the first quantity is no item.
  if (cut.length > 1 && cut[0].every(w => opening.has(w))) cut.splice(0, 2, [...cut[0], ...cut[1]])
  return cut
}
/** "Dois de linguiça, um sem pimentão e o outro sem cebola": the first words are about both. "Um com molho e outro sem" leaves the last word out. */
function shared(own: string[], count: number) {
  const [head, ...each] = cuts(own, true)
  if (each.length !== count || !each.some(c => /^outr[oa]s?$/.test(c[0])) || !/^(dois|duas|tres|quatro|[2-9]x?|0[2-9])$/.test(head.find(w => !opening.has(w)) ?? "")) return null
  const trimmed = each.map(c => { const last = c.findLastIndex(w => !/^(e|o|a|os|as)$/.test(w)); return c.slice(0, last + 1) })
  const bare = trimmed.findIndex(c => c.at(-1) === "sem"), told = bare < 0 ? -1 : trimmed.findIndex((c, i) => i !== bare && c.includes("com"))
  if (told >= 0) { const at = trimmed[told].indexOf("com"); trimmed[bare].push(...trimmed[told].slice(at + 1)); trimmed[told].splice(at) }
  return trimmed.map(c => [...head, ...c].join(" "))
}
/**
 * The words of each unit of one product, when the items of the whole message cannot be told apart: at each line, quantity
 * and "outro", and where its name comes again. A piece about another product is left out.
 */
export function unitsOf(product: MenuItem, text: string): { words: string[]; quantity: number }[] {
  const first = wordsOf(product.name)[0], names = (w: string) => w === first || w === first + "s"
  return text.split(/\n+|[.;!?](?:\s+|$)/).flatMap(line => cuts(goods(line), true)).flatMap(piece => {
    const again = piece.findIndex((w, i) => names(w) && piece.slice(0, i).some(names))
    return again > 0 ? [piece.slice(0, again), piece.slice(again)] : [piece]
  }).flatMap(piece => {
    const said = piece.slice(Math.max(0, piece.findIndex(w => !opening.has(w)))), count = numbers[said[0]] ?? (/^\d{1,2}x?$/.test(said[0] ?? "") ? parseInt(said[0], 10) : 1)
    const alone = /^(um|uma|1x?|outr[oa]s?)$/.test(said[0] ?? "") && /^(sem|com|complet[oa]|normal)$/.test(said[1] ?? "")
    return said.some(names) || alone || takes.test(said[0] ?? "") ? [{ words: said, quantity: count }] : []
  })
}
/** "Dois de linguiça, um sem isto e o outro sem aquilo" is two, though the first words may look like one more. */
export const sharedAmong = (text: string, count: number) => shared(goods(text), count) !== null
/** "Queijo" asked of a sandwich that has none: neither in it nor something to take for granted. */
export const lacksCheese = (product: MenuItem, part: string) => { const { wanted } = readList(product, part); return (slice(wanted) || wanted.includes("queijo")) && ![...product.removable, ...product.parts.map(p => p.name)].some(name => wordsOf(name)[0] === "queijo" && !(slice(wanted) && wordsOf(name)[1] === "ralado")) }
const numbers: Record<string, number> = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10 }
export function quantityReply(text: string) {
  const count = flat(text).replace(/^(?:quero |sao |faz |so |pode ser )+/, "").replace(/ (?:unidades?|mesmo|por favor)$/, "")
  return Object.hasOwn(numbers, count) ? numbers[count] : (/^\d{1,2}$/.test(count) ? Number(count) : undefined)
}

/**
 * Whether these words take this off in so many words: "sem maionese e ketchup", and not the ketchup of "sem maionese, pode
 * caprichar no ketchup".
 */
export function takenPlainly(product: MenuItem, name: string, text: string) {
  const said = wordsOf(text), known = [...product.removable, ...product.groups.flatMap(g => g.options.flatMap(o => o.parts.map(p => p.name)))].flatMap(wordsOf)
  return said.some((w, i) => {
    if (!like(w, wordsOf(name)[0]) && !(saysRelish([w]) && relishOf(product).includes(name))) return false
    let at = i - 1
    while (at >= 0 && !takes.test(said[at]) && said[at] !== "nao" && (filler.has(said[at]) || known.some(k => like(said[at], k)) || /^(nem|o|a|os|as|e|de|cru|crua)$/.test(said[at]))) at--
    return at >= 0 && (takes.test(said[at]) || said[at] === "nao")
  })
}
/** The words about each item by where its name is, when the quantities do not tell them apart: "aqui são 4 pessoas: dois x-tudo e um x-egg". */
export function partsByName(text: string, products: (MenuItem | undefined)[]): string[] | null {
  const said = goods(text), names = products.map(p => flat(p?.name ?? "").replace(/ \d+ ?(cm|g|ml|l)$/, "").replace(/ \(?20cm\)?$/, "").replaceAll(" ", "")), taken = new Set<number>(), found: number[] = []
  for (const name of names) {
    if (!name) return null
    let at = -1
    for (let i = 0; i < said.length && at < 0; i++) {
      if (taken.has(i)) continue
      let joined = ""
      for (let j = i; j < said.length && joined.length < name.length; j++) { joined += said[j]; if (joined === name || joined === name + "s") { at = i; break } }
    }
    if (at < 0) return null
    taken.add(at)
    found.push(at)
  }
  const start = (at: number) => { let i = at; while (i > 0 && (quantities.has(said[i - 1]) || /^\d{1,2}x?$/.test(said[i - 1]) || /^outr[oa]$/.test(said[i - 1]))) i--; return i }, order = [...found].sort((x, y) => x - y)
  return found.map(at => { const next = order[order.indexOf(at) + 1]; return said.slice(start(at), next === undefined ? undefined : start(next)).join(" ").replace(/ e$/, "") })
}
/** How many of the one thing asked for. "Coca 2 litros" is a size, and not two of them. */
export function quantitySaid(text: string) {
  const said = flat(text).split(" "), at = said.findIndex((w, i) => (Object.hasOwn(numbers, w) || /^\d{1,2}$/.test(w)) && !/^(litros?|l|ml|g|gramas?|cm)$/.test(said[i + 1] ?? ""))
  return at < 0 ? 1 : Math.max(1, numbers[said[at]] ?? Number(said[at]))
}

/** "2 de salsicha completos" never says hot dog, and no other product comes with salsicha. Only for one thing asked for. */
export function byChoice(items: MenuItem[], text: string): { product: MenuItem; group: number; option: number; quantity: number } | null {
  const own = goods(text), cut = cuts(own, true)
  if (cut.length !== 1) return null
  const said = cut[0], first = said.find(w => numbers[w] || /^\d{1,2}x?$/.test(w))
  // A unique size and a whole flavour, with no other unaccounted words.
  const phrase = said.filter(w => !opening.has(w) && w !== "doce" && w !== "a" && w !== first).join(" ")
  const pizzas = items.flatMap(product => product.groups.flatMap((group, g) => !group.halves ? [] : group.options.flatMap((option, o) => {
    const [kind, ...size] = wordsOf(product.name).filter(w => !/^\d+cm$/.test(w))
    const flavour = flat(option.label)
    if (!size.length || ![ [kind, ...size, flavour].join(" "), [kind, flavour, ...size].join(" ") ].includes(phrase)) return []
    return [{ product, group: g + 1, option: o + 1, quantity: first ? numbers[first] ?? parseInt(first, 10) : 1 }]
  })))
  if (pizzas.length === 1) return pizzas[0]
  const found = items.flatMap(product => product.groups.flatMap((group, g) => group.halves || (group.max ?? 1) > 1 ? [] : group.options.flatMap((option, o) => { const name = wordsOf(option.label); return name.length === 1 && name[0].length > 5 && said.some(w => like(w, name[0])) ? [{ product, group: g + 1, option: o + 1 }] : [] })))
  return found.length === 1 && found[0].product.removable.length ? { ...found[0], quantity: first ? numbers[first] ?? parseInt(first, 10) : 1 } : null
}
/** What was asked for, one by one, each from its quantity on. */
export const askedOnes = (text: string) => cuts(goods(text), true).map(c => c.join(" "))
/**
 * The only thing on the menu these words can be, when they say more of a choice than of the product: "um del valle" is a
 * can, and "uma água com gás" is the bottle with that size. Every word has to belong to it.
 */
export function onlyChoice(items: MenuItem[], phrase: string): { product: MenuItem; group: number; option: number; quantity: number } | null {
  const said = wordsOf(phrase).filter(w => !opening.has(w)), count = numbers[said[0]] ?? (/^\d{1,2}x?$/.test(said[0] ?? "") ? parseInt(said[0], 10) : 0), left = (count ? said.slice(1) : said).filter(w => !/^(o|a|os|as|de|do|da|sucos?|refris?|refrigerantes?|bebidas?|latas?|garrafas?)$/.test(w))
  if (!left.some(w => w.length > 2)) return null
  const found = items.flatMap(product => product.groups.length !== 1 || product.groups[0].halves || (product.groups[0].max ?? 1) > 1 || product.groups[0].defaultLabel ? [] : product.groups[0].options.flatMap((o, i) => {
    const own = wordsOf(o.label), names = wordsOf(product.name)
    // "Suco de laranja" is no Fanta. "Suco del valle" has the whole name.
    return !o.stockOut && (!/\bsucos?\b/.test(flat(phrase)) || own.every(n => left.includes(n))) && left.every(w => own.some(n => n === w || (w.length > 3 && like(w, n))) || names.some(n => like(w, n))) && left.some(w => w.length > 2 && !/^(?:sem|com)$/.test(w) && own.includes(w)) ? [{ product, group: 1, option: i + 1, quantity: count || 1 }] : []
  }))
  // "Uma pepsi lata" is not the bottle.
  const kind = found.filter(f => wordsOf(f.product.name).some(w => w.length > 3 && wordsOf(phrase).some(s => like(s, w))))
  return found.length === 1 ? found[0] : kind.length === 1 ? kind[0] : null
}
/** How many different things were asked for, as far as the quantities tell. */
export const askedTimes = (text: string) => cuts(goods(text), true).length
/** "Batata" in the list of a sandwich is the straw one, and not a portion of fries. */
export const friesNamed = (text: string) => /\bbatatas? (fritas?|pequenas?|p|medias?|m|grandes?|g|inteiras?|com (cheddar|catupiry|bacon))\b|\b(porcao|porcoes)\b(?! de (bacon|cheddar|catupiry|ovo|queijo|presunto))|\bfritas\b|\b(uma|duas|\d) batatas?\b/.test(flat(text))
/** Whether every word is something this sandwich has, so there is nothing left to ask about it. */
export function accounted(product: MenuItem, text: string) {
  const own = [...product.removable, ...product.parts.map(p => p.name), ...product.groups.flatMap(g => [g.label, ...g.options.map(o => o.label)]), product.name].flatMap(wordsOf)
  const said = wordsOf(text).filter(w => w.length > 2 && !filler.has(w) && !quantities.has(w) && !/^(com|sem|outr[oa]s?|somente|apenas|carnes?|pao|paes|complet[oa]s?|tir\w*|retir\w*)$/.test(w))
  if (/\b(mais|extras?|dobro|adicional)\b/.test(flat(text))) return false
  return (said.length > 0 || /\b(carnes?|pao)\b/.test(flat(text))) && said.every(w => (saysRelish([w]) && relishOf(product).length > 0) || own.some(o => like(w, o)))
}
const bottled = ["ketchup", "mostarda", "maionese"]
/** "Sem molhos", when both kinds are still in it. Which one they mean is for them to say (owner, 2026-12-28). */
export function whichSauces(product: MenuItem, changes: Record<string, string>, part: string): boolean {
  const still = (names: string[]) => product.removable.some(name => names.includes(wordsOf(name)[0]) && !changes["-" + name])
  return !hasSauce(product) && takenOff(part).includes("molhos") && still(bottled) && still(relish)
}
export const saucesOf = (product: MenuItem, kind: "raw" | "bottled" | "all") => product.removable.filter(name => (kind === "bottled" ? bottled : kind === "raw" ? relish : [...bottled, ...relish]).includes(wordsOf(name)[0]))
/** "Pequena" of a pizza is the smallest there is, when none has that name (owner, 2026-12-28). A small portion of fries is not. */
export function smallest(items: MenuItem[], text: string, about = ""): { text: string; name: string } | null {
  const pizzas = items.filter(i => /\bpizza\b/.test(flat(i.name)) && /\d+ ?cm/.test(flat(i.name))), size = (i: MenuItem) => Number(/(\d+) ?cm/.exec(flat(i.name))![1]), least = [...pizzas].sort((a, b) => size(a) - size(b))[0]
  if (!least || pizzas.some(i => /pequen|broto/.test(flat(i.name)))) return null
  const flavours = new Set(pizzas.flatMap(i => i.groups.filter(g => g.halves).flatMap(g => g.options.flatMap(o => wordsOf(o.label)))).filter(w => w.length > 3)), named = /\b(media|grande|familia|gigante)\b/.exec(flat(least.name))?.[1]
  if (!named) return null
  let done = false
  const next = text.replace(/\b(?:pequen(?:a|inha)|menor)(s?)\b/gi, (word, many: string, at: number) => {
    const ahead = wordsOf(text.slice(at + word.length)).slice(0, 4), behind = wordsOf(text.slice(0, at)).slice(-3)
    if (behind.some(w => /^(batatas?|porcao|coca|refri\w*|fritas?)$/.test(w))) return word
    if (!behind.some(w => /^pizzas?$/.test(w)) && !ahead.some(w => flavours.has(w)) && !/\bpizzas?\b/.test(flat(about))) return word
    done = true
    return named === "media" ? "média" + many : named + many
  })
  return done ? { text: next, name: least.name } : null
}
/** The sandwich that already has what they ask for: "hambúrguer com queijo" is the X-burguer (owner, 2026-12-28). Only when the whole recipe is the same but for that: the bread, the meat and how much of them too, or a hot dog with cheese would be a burger. */
export function alreadyWith(product: MenuItem, items: MenuItem[], part: string): { product: MenuItem; with: string[] } | null {
  if (/\b(mais|extras?|adicional|dobro)\b/.test(flat(part))) return null
  const { wanted, opened, only } = readList(product, part), wants = opened || only ? product.extras.map(e => e.label).filter(name => !product.removable.includes(name) && !/^carnes?$/.test(flat(name)) && (heard(wanted, name).length === wordsOf(name).length || (slice(wanted) && wordsOf(name)[1] === "prato") || (wordsOf(name)[1] === "prato" && wanted.includes("queijo") && !wanted.includes("ralado")))) : []
  if (!wants.length || !product.removable.length || product.groups.length) return null
  const base = (i: MenuItem) => i.parts.filter(p => !i.removable.includes(p.name)).map(p => [p.name, p.amount, p.unit].join()).sort().join("|"), own = base(product)
  const full = [...product.removable, ...wants].sort().join(), same = items.filter(i => i !== product && i.category === product.category && !i.groups.length && own && base(i) === own && [...i.removable].sort().join() === full).sort((a, b) => (a.prices.WhatsApp ?? a.base) - (b.prices.WhatsApp ?? b.base))
  return same.length ? { product: same[0], with: wants } : null
}
/** Whether the customer left this out, in words that can be found. What cannot be read at all is the model's to say. */
export function leftOut(product: MenuItem, items: MenuItem[], name: string, part: string) {
  return namedOut(product, name, part) || (unknownOff(product, items, part) && !silentSauce(part, name))
}
const silentSauce = (part: string, name: string) => { const gone = takenOff(part); return gone.includes("molhos") && !heard(gone, name).length && [...bottled, ...relish].includes(wordsOf(name)[0]) && !saysRelish(gone) }
/** The same, when the words that leave it out are known. Otherwise only the form says which it is. */
export function namedOut(product: MenuItem, name: string, part: string) {
  const gone = takenOff(part)
  if (gone.includes("molhos") && !heard(gone, name).length && [...bottled, ...relish].includes(wordsOf(name)[0]) && !saysRelish(gone)) return false
  return heard(gone, name).length > 0 || (saysRelish(gone) && relishOf(product).includes(name)) || (/\b(salada\w*|verdura\w*|legume\w*|alerg\w*)\b/.test(flat(part)) && (relish.includes(wordsOf(name)[0]) || /^(milho|ervilha|alface)/.test(flat(name)))) || /\bsem nada$/.test(goods(part).join(" "))
}

/**
 * In this restaurant "molho" on a burger or a hot dog is the tomato, onion and pepper (owner, 2026-12-28), and nothing on
 * the menu says so. Where an ingredient has that name, as on a pizza, it is that one.
 */
const relish = ["tomate", "cebola", "pimentao"], saysRelish = (words: string[]) => words.some(w => w === "molho" || w === "vinagrete")
export const hasSauce = (product: MenuItem) => [...product.parts, ...product.groups.flatMap(g => g.options.flatMap(o => o.parts))].some(p => wordsOf(p.name)[0] === "molho")
export function relishOf(product: MenuItem): string[] {
  const names = hasSauce(product) ? [] : product.removable.filter(name => relish.includes(wordsOf(name)[0]))
  return names.length > 1 ? names : []
}
/** What "sem molho" takes off this product, apart from what the same words ask for. Empty when it was not said, or means something else here. */
export const relishOff = (product: MenuItem, text: string) => { const { wanted } = readList(product, text); return saysRelish(takenOff(text)) ? relishOf(product).filter(name => !heard(wanted, name).length) : [] }
/** Whether something else was to be left out that neither the recipe nor the menu knows, so the question still stands. */
export function unknownOff(product: MenuItem, items: MenuItem[], text: string) {
  const known = [...product.removable, ...product.groups.flatMap(g => [g.label, ...g.options.map(o => o.label)]), ...items.map(i => i.name)].flatMap(wordsOf).filter(w => w.length > 3)
  return takenOff(text).some(w => w.length > 3 && !filler.has(w) && !saysRelish([w]) && !takes.test(w) && !known.some(k => like(w, k)))
}

export type Listing = { keep: string[]; remove: string[]; /** One alone may be praise for what already comes. */ sure: boolean }
/**
 * "Linguiça com milho, maionese e batata" asks for those and nothing else (owner decision, 2026-12-27, for every product). It holds for what
 * comes free in the recipe: naming it has no other reason. "X-tudo com bacon e ovo" stays whole, since those are also sold
 * as add-ons, and whatever is sold as one is never taken off here.
 */
export function listed(product: MenuItem, part: string): Listing | null {
  const { said, wanted, opened, only, trailing } = readList(product, part)
  if (said.some((w, i) => /^(tro(?:ca|car|que)|lugar|complet[oa]s?|normal)$/.test(w) || (w === "tudo" && i > 0 && ["com", "c"].includes(said[i - 1])))) return null
  // "Chata com milho, tira por favor".
  if (/\b(?:tira|tirar|tire|retira|retirar)(?: (?:por favor|pf|pfv|ta|ok|ele|ela|isso))*$/.test(flat(part))) return null
  // "Com mais milho" speaks of what comes. After "só", or at the end of a list, "capricha na cebola" changes nothing.
  if (!only && said.some(w => /^(mais|extras?|bastante|muit[oa]|dobro)$/.test(w))) return null
  const sold = (name: string) => product.extras.some(e => flat(e.label) === flat(name)), named = product.removable.filter(name => asked(product, wanted, name)), free = product.removable.filter(name => !sold(name)), some = named.filter(name => !sold(name))
  // "Somente carne e queijo": said in so many words, what is sold as an add-on goes too.
  if (only && (named.length || wanted.some(w => base.test(w)))) {
    const remove = product.removable.filter(name => !named.includes(name))
    return remove.length ? { keep: named, remove, sure: named.length > 0 || !trailing } : null
  }
  // "Molho" is one thing to whoever writes it, though it is three to the kitchen.
  const things = some.filter(name => heard(wanted, name).length > 0).length + (saysRelish(wanted) ? 1 : 0)
  if (!some.length || some.length === free.length || !(things > 1 || opened)) return null
  // "Sem mostarda, com molho": they said what goes, and the rest stays.
  if (things === 1 && takenOff(part).length) return null
  return { keep: product.removable.filter(name => sold(name) || some.includes(name)), remove: free.filter(name => !some.includes(name)), sure: things > 1 }
}
/** What a sandwich is made of, which is never taken off. Named after "só", it means nothing else. */
const base = /^(carnes?|pao|paes|salsichas?|linguicas?|hamburguer|hamburger|queijo)$/
/** "Carne e queijo" is the slice, and not the grated one. */
const slice = (wanted: string[]) => wanted.includes("queijo") && wanted.some(w => /^carnes?$/.test(w)) && !wanted.includes("ralado")
/** Whether a name was written, whole or by the word that tells it. "Queijo" alone is the slice where there is one. */
function asked(product: MenuItem, wanted: string[], name: string) {
  if (saysRelish(wanted) && relishOf(product).includes(name)) return true
  const found = heard(wanted, name)
  if (!found.length || (slice(wanted) && wordsOf(name)[1] === "ralado")) return false
  if (found.length === wordsOf(name).length && (wordsOf(name)[1] !== "prato" || wanted.includes("prato"))) return true
  const others = [...new Set([...product.removable, ...product.extras.map(e => e.label)])].filter(other => other !== name && wordsOf(other)[0] === wordsOf(name)[0])
  if (!others.length) return true
  if (others.some(other => heard(wanted, other).length === wordsOf(other).length)) return false
  return wordsOf(name)[1] === "prato" || !product.removable.includes(others[0])
}
/** What follows "com" and "só", apart from what follows "sem". */
function readList(product: MenuItem, part: string) {
  const all = wordsOf(` ${flat(part)} `.replaceAll(` ${flat(product.name)} `, " ")), cut = all.findIndex((w, i) => i > 1 && /^(caprich\w*|reforc\w*)$/.test(w)), said = cut < 0 ? all : all.slice(0, cut), wanted: string[] = []
  const food = (w: string) => base.test(w) || saysRelish([w]) || product.removable.some(name => like(w, wordsOf(name)[0]))
  let off = false, opened = false, only = false, trailing = false
  said.forEach((w, i) => {
    if (/^(sem|tir\w*|retir\w*|dispens\w*|menos|nao)$/.test(w)) off = true
    else if (/^(com|c)$/.test(w)) { off = false; opened = true }
    else if (/^(so|somente|apenas)$/.test(w)) {
      if (off && takes.test(said[i - 1])) return
      off = false
      // "Só um cachorro de linguiça" counts sandwiches. "Só com linguiça" and "batata palha somente" are about what goes in.
      const next = said.slice(i + 1).find(x => !/^(com|c|o|a|os|as)$/.test(x)), last = said.slice(i + 1).every(x => /^(por|favor|pfv?|mesmo|ta|ok)$/.test(x))
      if (next && food(next)) only = true
      else if (last && wanted.some(food)) { only = true; trailing = true }
    } else if (!off) wanted.push(w)
  })
  return { said, wanted, opened, only, trailing }
}
/** The words without the name of the product, whose bacon nobody takes off. */
const unnamed = (product: MenuItem, text: string) => (" " + flat(text) + " ").replaceAll(" " + flat(product.name) + " ", " ")
/** What was plainly asked to be left out: "sem milho ervilha e catchup". Whatever the same words ask for stays. */
export function plainlyOff(product: MenuItem, part: string): string[] {
  const gone = takenOff(unnamed(product, part)), { wanted } = readList(product, part)
  if (!gone.length) return []
  return product.removable.filter(name => {
    const found = heard(gone, name), alone = !product.removable.some(other => other !== name && wordsOf(other)[0] === wordsOf(name)[0])
    return ((found.length > 0 && (alone || found.length === wordsOf(name).length)) || (saysRelish(gone) && relishOf(product).includes(name))) && !(heard(wanted, name).length && !saysRelish(heard(wanted, name)))
  })
}

const takes = /^(sem|menos|tir\w*|retir\w*|remov\w*|exclu\w*|dispens\w*)$/, gives = /^(com|mais|so|tro(?:ca|car|que)|por|bota|coloca|poe|adicion\w*|acrescent\w*|deixa)$/
/** What they want gone, in their words. "Não quero" counts, and "troca o refri por" does not. */
/** "Pra retirar no balcão um misto" picks the order up. "Pra retirar o ovo" takes something off it. */
const collects = (said: string[], i: number) => said[i] === "retirar" && (/^(?:ai|la|hoje|agora|daqui)$/.test(said[i + 1] ?? "") || /^(?:n[oa] (?:balcao|local|loja|restaurante|caixa)|em \d)/.test(said.slice(i + 1, i + 3).join(" "))
  || (/^(?:pra|para|vou|vamos|quero|posso)$/.test(said[i - 1] ?? "") && (quantities.has(said[i + 1]) || /^\d{1,2}x?$/.test(said[i + 1] ?? "")) && dish.test(said[i + 2] ?? "")))
export function takenOff(text: string): string[] {
  const said = wordsOf(text), gone: string[] = []
  let on = false
  said.forEach((w, i) => {
    if (collects(said, i)) on = false
    else if (takes.test(w) || (/^(quero|precisa|precisava|vai)$/.test(w) && said[i - 1] === "nao")) on = true
    // "Não vai com tomate".
    else if (on && w === "com" && said[i - 1] === "vai" && said[i - 2] === "nao") return
    else if (on && w === "so" && takes.test(said[i - 1])) return
    else if (gives.test(w) || elsewhere.test(w)) on = false
    else if (on) gone.push(w)
  })
  if (!/\btro(ca|car|que|caria)\b/.test(flat(text))) return gone
  // "Troca o x-egg por um x-bacon sem milho": only what is said of what comes in its place.
  const into = /\btro(?:ca|car|que|caria)\b.*?\b(?:por|pelo|pela|pra|para)\b (.*\b(?:sem|tira|menos)\b.*)$/.exec(flat(text))
  return into ? takenOff(into[1]) : []
}
const filler = new Set("nada fatia fatias nele nela neles nelas aquele aquela aqueles aquelas dele dela pouco o a os as um uma de da do das dos e por favor pf pfv pode ser mais nao quero tudo pizza lanche pedido tambem so isso esse essa ai entao".split(" "))
type Group = MenuItem["groups"][number]
/** The option of a group that means nothing, such as "Sem refrigerante", and what it leaves out. */
function none(group: Group) {
  const option = group.halves || (group.max ?? 1) > 1 ? undefined : group.options.find(o => /^sem /i.test(o.label))
  return option && { option, leaves: wordsOf(option.label).slice(1).filter(w => w.length > 3) }
}
/** Options that are counted in each unit, with one that comes when nobody asks: the meats of a burger, the drinks of a pizza. */
export const counted = (group: Group) => !group.halves && (group.max ?? 1) > 1 && (!!group.defaultLabel || group.min === 0)
const usual = (group: Group) => group.options.find(o => o.label === group.defaultLabel)
/** The words that tell an option from the usual one: "picanha", and "guaraná". */
const tells = (group: Group, label: string) => { const common = wordsOf(group.defaultLabel ?? ""); return wordsOf(label).filter(w => w.length > 3 && !common.includes(w)) }
const asks = (group: Group, said: string[]) => group.options.filter(o => o.label !== group.defaultLabel && tells(group, o.label).some(t => said.some(w => like(w, t))))
export const asksOption = (group: Group, text: string) => asks(group, wordsOf(text))
/** "3 carnes" and "com dois hambúrgueres": how many come in each one, as the customer says it. "Mais duas carnes" is on top of the usual. */
export function meatsSaid(group: Group, text: string): number | null {
  const label = wordsOf(group.label)[0], normal = wordsOf(group.defaultLabel ?? "")[0], n = "(\\d|dois|duas|tres|quatro)", said = flat(text)
  const found = new RegExp(`(?<!\\bmais )\\b${n} ${label}s\\b(?!(?: de \\w+)? (?:a mais|extras?|adicionais))`).exec(said) ?? (normal ? new RegExp(`\\b(?:com|bota|coloca|poe|leva) ${n} ${normal}(?:s|es)\\b(?!(?: de \\w+)? (?:a mais|extras?|adicionais))`).exec(said) : null)
  return found ? numbers[found[1]] ?? Number(found[1]) : null
}
/** "3 carnes, duas comuns e uma de picanha": the count of each kind. Null when the words do not add up, and then nothing is guessed. */
function sharesOf(group: Group, own: string, wanted: Group["options"]): Record<string, number> | null {
  const normal = usual(group), total = meatsSaid(group, own), min = group.min ?? 1, max = group.max ?? 1, unit = wordsOf(group.label)[0]
  if (!normal || /^sem /i.test(normal.label)) return null
  const said = flat(own), count = (names: string) => { const found = new RegExp(`\\b(\\d|um|uma|dois|duas|tres|quatro|outr[oa]) (?:d?el[ea]s )?(?:${unit}s? |${wordsOf(normal.label)[0]}(?:es)? )?(?:de |da |do )?(?:${names})\\b`).exec(said); return found ? numbers[found[1]] ?? (/^outr/.test(found[1]) ? 1 : Number(found[1])) : 0 }
  const kinds = [...wanted.map(o => ({ id: o.id!, n: count(tells(group, o.label).join("|")) })), { id: normal.id!, n: count("normal|normais|comum|comuns|tradicional|tradicionais") }].filter(k => k.n), sum = kinds.reduce((all, k) => all + k.n, 0)
  if (wanted.some(o => !kinds.some(k => k.id === o.id))) return null
  if (kinds.length > 1) return (total === null ? sum <= max && (sum === min || new RegExp(`\\b${unit}s?\\b`).test(said)) && sum >= min : sum === total) ? Object.fromEntries(kinds.map(k => [k.id, k.n])) : null
  if (total === null || total < min || total > max || kinds.length !== 1 || kinds[0].n > total) return null
  return kinds[0].n === total || kinds[0].id === normal.id ? { [kinds[0].id]: total } : { [normal.id!]: total - kinds[0].n, [kinds[0].id]: kinds[0].n }
}
/** What a group is called in these words: "carne", and "hambúrguer" where that is the usual one. */
const unitOf = (group: Group) => { const normal = usual(group); return "(?:" + [wordsOf(group.label)[0], ...(!normal || /^sem /i.test(normal.label) ? [] : [wordsOf(normal.label)[0]])].map(w => w + "(?:s|es)?").join("|") + ")" }
const some_ = "(\\d|um|uma|dois|duas|tres|quatro)"
/** "Mais uma carne de frango" and "uma carne extra": on top of what comes. */
const onTop = (group: Group, said: string) => { const unit = unitOf(group); return new RegExp(`\\b(?:mais|extra de|adicional de) (?:${some_} )?${unit}\\b`).exec(said) ?? new RegExp(`\\b(?:${some_} )?${unit}(?: de \\w+| (?:normal|normais|comum|comuns|tradiciona(?:l|is)))? (?:a mais|extras?|adiciona(?:l|is))\\b`).exec(said) }
export const saysOnTop = (group: Group, text: string) => counted(group) && !!group.defaultLabel && !/^sem /i.test(group.defaultLabel) && !!onTop(group, flat(text))
/**
 * How many of each option these words ask for, by id. Null when they say nothing, and then it comes as usual, and "ask" when
 * they name more than fit. The number of sandwiches is never the number of burgers in each.
 */
export function countedIn(product: MenuItem, group: Group, own: string): Record<string, number> | "ask" | null {
  // A drink nobody has to choose has no "Sem refrigerante", so taking it off leaves nothing.
  // "Troca o frango por picanha" asks for the second one.
  // "Troca só uma das carnes por frango" leaves the others.
  const some = /\btro(?:ca|car|que|cando) (?:so |apenas )?(um|uma|1|dois|duas|2) (?:das |dos |de |d[ea]ssas )?(?:carnes|hamburgueres) (?:por|pra|para|pelo|pela) (.+)$/.exec(flat(own)), into = some && asks(group, some[2].split(" "))
  if (some && into!.length === 1 && usual(group)) { const n = numbers[some[1]] ?? Number(some[1]), min = group.min ?? 1; if (n < min) return { [usual(group)!.id!]: min - n, [into![0].id!]: n } }
  if (/\btro(?:ca|car|que|cando)\b/.test(flat(own))) own = /\btro(?:ca|car|que|cando)\b.*?\b(?:por|pelo|pela|pra|para)\b (.+)$/.exec(flat(own))?.[1] ?? own
  const normal = usual(group), min = group.min ?? 1
  const said = (" " + flat(own) + " ").replace(" " + flat(product.name) + " ", " / ").trim(), words = said.split(" "), gone = takenOff(own), bare = !normal || /^sem /i.test(normal.label)
  const named = asks(group, words), wanted = named.filter(o => !tells(group, o.label).some(t => gone.some(w => like(w, t)))), others = group.options.filter(o => o !== normal)
  if (named.length && !wanted.length) return normal ? { [normal.id!]: min } : {}
  const n = some_, unit = unitOf(group), count = (word: string | undefined) => word === undefined ? 1 : numbers[word] ?? Number(word)
  const more = onTop(group, said), twice = min === 1 && new RegExp(`\\b${unit} (?:dupl[oa]|dobrad[oa]|em dobro)\\b`).test(said), all = new RegExp(`\\b${unit} tripl[oa]\\b`).test(said) ? ["", "3"] : twice ? ["", "2"] : new RegExp(`\\bcom ${n} ${unit}\\b`).exec(said) ?? (meatsSaid(group, said) ? ["", String(meatsSaid(group, said))] : null)
  const shares = sharesOf(group, own, wanted)
  if (shares) return shares
  if (wanted.length > 1) return min === wanted.length ? Object.fromEntries(wanted.map(o => [o.id!, 1])) : "ask"
  const [one] = wanted
  if (bare) {
    // "Com refri", when there is only one to choose.
    const drink = one ?? (others.length === 1 && !gone.length && new RegExp(`\\bcom (?:${n} )?${unit}\\b|\\brefri\\b`).test(said) ? others[0] : undefined)
    if (!drink) return null
    const many = new RegExp(`\\b${n} (?:${tells(group, drink.label).join("|")})s?\\b`).exec(said)
    return { [drink.id!]: Math.max(1, count(many?.[1])) }
  }
  if (!normal) return null
  // "Deixa com a carne normal" takes back a dearer one.
  if (!one && !more && new RegExp(`\\b${unit}(?: de sempre)? (?:normal|normais|comum|comuns|tradiciona(?:l|is)|padrao)\\b`).test(said)) return { [normal.id!]: Math.max(min, all ? count(all[1]) : min) }
  if (one) {
    const single = new RegExp(`\\b(?:um|uma|1) (?:${unit} )?(?:de )?(?:${tells(group, one.label).join("|")})\\b`).test(said)
    if (more) return { [normal.id!]: min, [one.id!]: count(more[1]) }
    if (min === 2 && (/\b(meio|meia|metade)\b/.test(said) || new RegExp(`\\b(?:${unit}|outr[oa]) (?:normal|comum|tradicional)\\b`).test(said))) return { [normal.id!]: 1, [one.id!]: 1 }
    if (single && min > 1) return { [normal.id!]: min - 1, [one.id!]: 1 }
    return { [one.id!]: Math.max(min, all ? count(all[1]) : min) }
  }
  if (more) return { [normal.id!]: min + count(more[1]) }
  return all && count(all[1]) > min ? { [normal.id!]: count(all[1]) } : null
}

/** Choices taken off by these words: "tira o refri" on a pizza with "Sem refrigerante". Part of one, such as only the cheddar, is not. */
type Off = { group: string; option: string; words: string[]; /** Of a counted group, what is there now and what comes in its place. */ swap?: { drop: string[]; add?: [string, string] } }
/** The line without that choice. */
export function without(changes: Record<string, string>, { group, option, swap }: Off): Record<string, string> {
  if (!swap) return { ...changes, [group]: option }
  return { ...Object.fromEntries(Object.entries(changes).filter(([key]) => !swap.drop.includes(key))), ...(swap.add ? { [swap.add[0]]: swap.add[1] } : {}) }
}
/** "Tira a carne de picanha" of a burger that has it on top of its own: that one goes and the others stay. What a burger has alone is changed, not taken off. */
function addedOff(product: MenuItem, group: Group, changes: Record<string, string>, text: string, gone: string[]): Off | null {
  const normal = usual(group), min = group.min ?? 1, there = group.options.filter(o => changes["#" + o.id]), total = there.reduce((n, o) => n + Number(changes["#" + o.id]), 0)
  if (!counted(group) || !normal || /^sem /i.test(normal.label) || total <= min) return null
  const named = asks(group, wordsOf(text)), [one] = named, n = Number(one && changes["#" + one.id])
  // Another one named comes in its place, and "tira uma" of two leaves one: both are for the form to say.
  if (named.length !== 1 || !n || (n > 1 && gone.some(w => w in numbers || /^\d+$/.test(w)))) return null
  const own = [...tells(group, one.label), ...wordsOf(group.label), ...wordsOf(normal.label)], words = gone.filter(w => own.some(o => like(w, o)))
  // "Tira o de picanha" and "tira o x-tudo de picanha" are the whole sandwich.
  if (!words.some(w => tells(group, one.label).some(t => like(w, t))) || /\b(?:os?|aqueles?) de\b/.test(flat(text)) || gone.some(w => !own.some(o => like(w, o)) && wordsOf(product.name).includes(w))) return null
  const left = total - n, usually = Number(changes["#" + normal.id] ?? 0)
  return { group: group.label, option: normal.label, words, swap: { drop: ["#" + one.id], ...(left < min ? { add: ["#" + normal.id, String(usually + min - left)] as [string, string] } : {}) } }
}
export function choicesOff(product: MenuItem, changes: Record<string, string>, text: string): Off[] {
  const gone = takenOff(text)
  if (!gone.length) return []
  return product.groups.flatMap((group): Off[] => {
    const added = addedOff(product, group, changes, text, gone)
    if (added) return [added]
    if (counted(group) && (!group.defaultLabel || /^sem /i.test(group.defaultLabel))) {
      const normal = usual(group), there = group.options.filter(o => o !== normal && changes["#" + o.id]), names = [...wordsOf(normal?.label ?? "").slice(1), ...wordsOf(group.label), ...(there.length ? there : group.options).flatMap(o => tells(group, o.label))], words = gone.filter(w => names.some(n => like(w, n)))
      return words.length ? [{ group: group.label, option: normal?.label ?? "", words, swap: { drop: there.map(o => "#" + o.id), ...(normal ? { add: ["#" + normal.id, String(group.min ?? 1)] as [string, string] } : {}) } }] : []
    }
    const found = none(group)
    if (!found) return []
    const now = group.options.find(o => o.label === changes[group.label]), own = now && now !== found.option ? wordsOf(now.label).filter(w => w.length > 3 && !filler.has(w)) : []
    const names = [...new Set([...found.leaves, ...wordsOf(group.label), ...own])], words = gone.filter(w => names.some(n => like(w, n)))
    const inside = found.leaves.length > 1 ? found.leaves.filter(l => !now || wordsOf(now.label).some(w => like(w, l))) : []
    return words.length && inside.every(l => gone.some(w => like(w, l))) ? [{ group: group.label, option: found.option.label, words }] : []
  })
}
/** Whether there is anything to take off. */
export const stillThere = (changes: Record<string, string>) => (c: Off) => c.swap ? c.swap.drop.length > 0 : changes[c.group] !== c.option
/** Never proceed past a request the selected recipe cannot honour. */
export function fixedIngredients(product: MenuItem, changes: Record<string, string>, text: string) {
  // The bacon of "não gosto de maionese, me vê um x-bacon sem" is in the name.
  const gone = takenOff(unnamed(product, text))
  if (!gone.length) return []
  const chosen = product.groups.flatMap(g => g.options.filter(o => Object.values(changes).includes(o.label) || changes["#" + o.id]))
  return [...product.parts, ...chosen.flatMap(o => o.parts)].filter(p => !product.groups.some(g => counted(g) && g.defaultLabel === p.name && asksOption(g, gone.join(" ")).length) && !p.removable && wordsOf(p.name)[0] !== wordsOf(product.name)[0] && !product.removable.includes(p.name) && wordsOf(p.name).every(w => gone.includes(w))).map(p => p.name)
}

export type Detail =
  | { kind: "fixed" | "ingredient"; label: string }
  | { kind: "flavour"; flavours: string[]; current: string[]; without: string[] }
  | { kind: "extra"; label: string; count: number; whole: boolean }
  /** Two readings of the same choice. `drop` is what leaves for either to come in. */
  | { kind: "option"; label: string; options: [Reading, Reading]; drop: string[] }
export type Reading = { title: string; set: Record<string, string> }

/** Check the assembled lines independently of the model's indices. Only count a quantity
 * immediately before a full menu name. Two differently prepared units still count as two. */
export function countMismatches(text: string, named: MenuItem[], lines: LiveLine[]) {
  const said = goods(text), issues: { product: MenuItem; expected: number; actual: number }[] = []
  for (const product of named) {
    const name = flat(product.name).replace(/ \d+ ?cm$/, "").replace(/\s/g, "")
    let expected = 0
    const pieces: number[] = []
    for (const [i, word] of said.entries()) {
      const count = numbers[word] ?? (/^outr[oa]$/.test(word) ? 1 : /^\d{1,2}x?$/.test(word) ? parseInt(word, 10) : 0)
      const from = /^pizzas?$/.test(said[i + 1] ?? "") ? i + 2 : i + 1
      if (count && expected && said[from] === "de" && product.groups.some(g => g.options.some(o => (" " + said.slice(from + 1).join(" ") + " ").startsWith(" " + flat(o.label) + " ")))) { pieces.push(count); continue }
      // "O mesmo, só que sem o bacon" is one more, and "duas sem gás" are of the water before them.
      if (count && expected && /^(sem|com)$/.test(said[i + 1] ?? "") && !product.removable.length && product.groups.some(g => g.options.some(o => (" " + flat(o.label)).endsWith(" " + said.slice(i + 1, i + 3).join(" "))))) { pieces.push(count); continue }
      if (expected && /^mesm[oa]$/.test(word) && /^[oa]$/.test(said[i - 1] ?? "") && /^(?:so )?(?:que )?(?:mas )?(?:sem|com)\b/.test(said.slice(i + 1).join(" "))) { expected++; continue }
      // "Dois normais e mais um sem batata palha" are three.
      if (count && expected && said[i - 1] === "mais" && /^(sem|com|complet[oa]s?|normal|normais)$/.test(said[i + 1] ?? "") && product.removable.length) { expected += count; continue }
      // "Um x-tudo pra mim sem pimentão, um pra ela sem ervilha".
      if (count && expected && product.removable.length && /^(?:pra|para|pro) (?:\w+ ){1,3}?(?:sem|com|complet[oa]|normal)\b/.test(said.slice(i + 1, i + 6).join(" "))) { expected += count; continue }
      if (!count || beside.has(said[i - 1]) && said[i - 1] !== "e" && !(said[i - 1] === "mais" && dish.test(said[i + 1] ?? ""))) continue
      let joined = ""
      // "Uma pizza média de calabresa e uma média de atum".
      const wanted = product.groups.some(g => g.halves) && !/^pizzas?$/.test(said[i + 1] ?? "") ? name.replace(/^pizza/, "") : name
      for (let j = i + 1; j < said.length && joined.length < wanted.length; j++) joined += said[j].length > 3 ? said[j].replace(/s$/, "") : said[j]
      if (joined === wanted) expected += count
    }
    // "Duas pizzas, uma de presunto e outra de bacon" are two. "Uma pizza de presunto e uma de bacon" are two as well.
    const sum = pieces.reduce((n, c) => n + c, 0)
    if (pieces.length < 2 || sum !== expected) expected += sum
    // "Um X-tudo ... aliás faz dois" replaces the earlier count in this same turn.
    if (expected && named.length === 1) {
      const correction = /\b(\w+) (?:na verdade|alias|melhor|digo)$/.exec(said.join(" ").replace(/ (?:por favor|pf|pfv)$/, ""))?.[1].replace(/^(?!(?:um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|\d{1,2})$).*$/, "") || /\b(?:fecha em|fecha com|fica em|ficam|sao) (\w+)(?: (?:tudo|todos|todas))?(?: igua(?:l|is))?$/.exec(said.join(" "))?.[1] || /\b(?:alias|na verdade|corrigindo|opa|ops|digo|quer dizer|melhor|nao|calma) (?:faz |quero |manda |sao |so )?(\w+)(?: mesmo)?(?: vou)?(?: retirar)?$/.exec(said.join(" "))?.[1]
      if (correction) expected = numbers[correction] ?? (/^\d{1,2}$/.test(correction) ? Number(correction) : expected)
    }
    const actual = lines.filter(l => l.productId === product.id).reduce((sum, l) => sum + l.quantity, 0)
    // "Um hambúrguer de frango e um de carne" are the meats of the burger already there.
    if (!actual && lines.some(l => named.some(p => p !== product && p.id === l.productId && p.groups.some(g => counted(g) && wordsOf(g.defaultLabel ?? "")[0] === wordsOf(product.name)[0])))) continue
    // "Um x-bacon, não, um duplo cheddar": given up for the one after it.
    if (!actual && new RegExp(`\\b${flat(product.name).replace(/ \d+ ?cm$/, "")}s? (nao|digo|ops|alias|quer dizer|melhor|na verdade)\\b`).test(flat(text))) continue
    if (expected && actual !== expected) issues.push({ product, expected, actual })
  }
  return issues
}

/** Whether what was chosen already has it. */
const contains = (product: MenuItem, changes: Record<string, string>, extra: MenuItem["extras"][number]) => [...product.parts, ...product.groups.flatMap(g => g.options.filter(o => Object.values(changes).includes(o.label) || changes["#" + o.id]).flatMap(o => o.parts))].some(p => [extra.label, ...extra.parts.map(x => x.name)].some(n => { const [x, y] = [flat(p.name) + " ", flat(n) + " "]; return x.startsWith(y) || y.startsWith(x) }))
/** The flavours these words name, the longest names first in line: "calabresa com alho" is not also calabresa. */
export function flavoursIn(group: MenuItem["groups"][number], text: string) {
  const phrase = " " + flat(text).split(/\b(?:sem|menos|tira|extra|adicional)\b/)[0].trim() + " ", named = group.options.filter(o => phrase.includes(" " + flat(o.label) + " "))
  return named.filter(o => !named.some(other => other !== o && (" " + flat(other.label) + " ").includes(" " + flat(o.label) + " ")))
}
/** The add-ons these words ask for by their whole name, right after "com", "mais" or "bota", and in the list that follows. With `out`, those that ran out. */
export function addedIn(product: MenuItem, text: string, out = false) {
  const said = wordsOf(text), gone = takenOff(text), found = new Set<MenuItem["extras"][number]>()
  let on = false
  for (let i = 0; i < said.length; i++) {
    // "Mais um x-tudo" is one more item.
    if (said[i] === "mais" && /^(um|uma|dois|duas|tres|\d+)$/.test(said[i + 1] ?? "") && !product.extras.some(e => like(said[i + 2] ?? "", wordsOf(e.label)[0]))) { on = false; continue }
    if (/^(com|mais|adicion\w*|acresc\w*|inclu\w*|bot\w+|coloc\w+|poe|pondo)$/.test(said[i])) { on = true; continue }
    if (!on || /^(e|o|a|um|uma|de|extra|adicional)$/.test(said[i])) continue
    const match = product.extras.filter(e => !!e.stockOut === out && wordsOf(e.label).every((w, k) => said[i + k] !== undefined && like(said[i + k], w))).sort((x, y) => wordsOf(y.label).length - wordsOf(x.label).length)[0]
    if (!match) { on = false; continue }
    if (!gone.some(w => like(w, wordsOf(match.label)[0]))) found.add(match)
    i += wordsOf(match.label).length - 1
  }
  return [...found]
}

/**
 * What they named and nothing in the line answers for: "a cebola pode tirar", "quero cheddar nele". What comes anyway may be
 * named after "com". Everything else is asked, because the kitchen would never hear of it.
 */
function loose(product: MenuItem, changes: Record<string, string>, text: string): Detail[] {
  const said = wordsOf(text), gone = takenOff(text), found: Detail[] = []
  if (said.some(w => /^(caprich\w*|tro(ca|car|que|cando)|tudo|completo|completa)$/.test(w)) && !said.some(w => /^(tir\w*|nao)$/.test(w))) return found
  let given = false, bare = 0
  said.forEach((w, i) => {
    if (/^(com|mais|so|somente|apenas|ter|vir|deix\w*|mant\w*)$/.test(w)) { given = true; return }
    if (takes.test(w)) { given = false; return }
    if (w.length < 3 || /^(n[oa]s?|x)$/.test(said[i - 1] ?? "") || said.slice(Math.max(0, i - 2), i).some(x => /^(deix\w*|mant\w*)$/.test(x))) return
    const names = (all: string[]) => all.filter(n => like(w, wordsOf(n)[0]) && (wordsOf(n).length === 1 || !/^batata$/.test(wordsOf(n)[0]) || said[i + 1] === wordsOf(n)[1]))
    const known = (x: string | undefined) => !!x && [...product.removable, ...product.extras.map(e => e.label)].some(n => like(x, wordsOf(n)[0]))
    const own = names(product.removable), extra = product.extras.filter(e => !e.stockOut && names([e.label]).length), against = said.slice(i + 1, i + 4).some((x, k) => /^(nao|tir\w*|retir\w*|fora)$/.test(x) && !(/^(tir|retir)/.test(x) && said.slice(i + k + 2, i + k + 4).some(known))) && !said.slice(i + 1, i + 4).some(x => /^(com|quero)$/.test(x))
    if (own.length) {
      if (own.some(n => changes["-" + n] || changes["+" + n]) || own.length > 1 || (!against && (given || said[i + 1] === "sim")) || (gone.includes(w) && !against)) return
      if (!found.some(f => "label" in f && f.label === own[0])) { found.push({ kind: "ingredient", label: own[0] }); if (!against) bare++ }
    } else if (extra.length === 1 && !changes["+" + extra[0].label] && !gone.includes(w) && !contains(product, changes, extra[0]) && !against && !found.some(f => "label" in f && f.label === extra[0].label)) found.push({ kind: "extra", label: extra[0].label, count: 1, whole: false })
  })
  // Several of them, one after the other, are what goes in, and that is read as a list.
  return bare > 1 ? found.filter(f => f.kind !== "ingredient") : found
}

/** Compare only the words attributable to this item. A street or a payment amount cannot name a topping. */
export function lineMismatches(product: MenuItem, line: LiveLine, own: string): Detail[] {
  const text = goods(own).join(" "), changes = line.changes
  if (!text) return []
  const issues: Detail[] = [], omitted = new Set(plainlyOff(product, text))
  const gone = takenOff(text)
  for (const group of product.groups) {
    const chosen = group.options.filter(o => Object.values(changes).includes(o.label) || changes["#" + o.id])
    for (const part of chosen.flatMap(o => o.parts)) if (part.removable && wordsOf(part.name).every(w => gone.includes(w))) omitted.add(part.name)
    if (!group.halves || !halfKeys.every(key => changes[key])) continue
    // Of "troca o bacon por portuguesa", only what comes in.
    const phrase = " " + text.replace(/^.*\btro(?:ca|car|que)\b.*\b(?:por|pelo|pela)\b/, "").split(/\b(?:sem|menos|tira|extra|adicional)\b/)[0].trim() + " "
    // "Mussarela com calabresa" can name a topping. A flavour itself can also contain "com".
    const selected = halfKeys.map(key => flat(changes[key]))
    const topping = product.extras.find(e => phrase.endsWith(" com " + flat(e.label) + " "))
    const flavourText = topping && selected.some(name => phrase.includes(" " + name + " com " + flat(topping.label) + " "))
      ? phrase.slice(0, -("com " + flat(topping.label) + " ").length) : phrase
    // "Coloca bacon na pizza toda", of one that is not of bacon.
    // One that ran out was refused before, so it is never offered here.
    const named = group.options.filter(o => !o.stockOut && flavourText.includes(" " + flat(o.label) + " ") && !(changes["+" + o.label] && !halfKeys.some(key => changes[key] === o.label)))
    const flavours = named.filter(o => !named.some(other => other !== o && (" " + flat(other.label) + " ").includes(" " + flat(o.label) + " ")))
    // "Uma de calabresa e outra de portuguesa": each has its own, and this is one of them.
    const apart = flavours.length > 1 && changes[halfKeys[0]] === changes[halfKeys[1]] && flavours.some(o => o.label === changes[halfKeys[0]]) && !/\b(meia|meio|metade)\b/.test(text)
      && flavours.every(o => new RegExp(` (?:um|uma|outra|duas|tres|\\d) (?:pizzas? )?(?:\\w+ )?(?:de |sabor )?${flat(o.label)} `).test(phrase))
    if (apart) continue
    if (flavours.some(o => !halfKeys.some(key => changes[key] === o.label)) ||
        (flavours.length === 1 && !/\b(meia|meio|metade|troca\w*)\b/.test(text) && halfKeys.some(key => changes[key] !== flavours[0].label)))
      issues.push({ kind: "flavour", flavours: flavours.map(o => o.label), current: [...new Set(halfKeys.map(k => changes[k]))], without: gone })
  }
  // "Com bacon", of a recipe that has none, and that nothing put in it.
  const names = [flat(product.name), ...product.groups.flatMap(g => g.options.map(o => flat(o.label)))].sort((a, b) => b.length - a.length), bareText = names.reduce((said, name) => said.replaceAll(" " + name + " ", " | "), " " + text + " ")
  if (!product.groups.some(g => g.halves)) issues.push(...loose(product, changes, bareText))
  for (const extra of addedIn(product, bareText)) if (issues.some(i => "label" in i && i.label === extra.label)) continue
  else if (!changes["+" + extra.label] && !contains(product, changes, extra)) issues.push({ kind: "extra", label: extra.label, count: 1, whole: product.groups.some(g => g.halves) })
  for (const label of omitted) if (!changes["-" + label]) issues.push({ kind: "ingredient", label })
  const value_ = (extra: MenuItem["extras"][number]) => changes["+" + extra.label]
  for (const extra of product.extras) {
    // Told already, and never offered.
    if (extra.stockOut) continue
    const label = flat(extra.label), phrase = " " + text + " "
    if (!phrase.includes(" " + label + " extra ") && !phrase.includes(" extra de " + label + " ") && !phrase.includes(" adicional de " + label + " ") && (value_(extra) || product.groups.some(g => counted(g) && [g.label, g.defaultLabel ?? ""].some(n => wordsOf(n)[0] === wordsOf(extra.label)[0])) || !spoken(product.name, extra.label, text).more)) continue
    if (heard(gone, extra.label).length) continue
    const value = changes["+" + extra.label], count = spoken(product.name, extra.label, text).count
    if (issues.some(i => i.kind === "extra" && i.label === extra.label)) continue
    if (!value || (count && /^\d+$/.test(value) && Number(value) !== count)) issues.push({ kind: "extra", label: extra.label, count: count ?? 1, whole: product.groups.some(g => g.halves) })
  }
  return issues
}

/** Everything that may be left out of a product as chosen, for whoever asked to take off something else. */
export function removals(product: MenuItem, changes: Record<string, string> = {}): string[] {
  const chosen = product.groups.flatMap(g => g.options.filter(o => Object.values(changes).includes(o.label) || changes["#" + o.id])), drinks = product.groups.flatMap(g => { const found = none(g); return found && changes[g.label] && changes[g.label] !== found.option.label ? [found.option.label.slice(4)] : [] })
  return [...new Set([...drinks, ...product.removable, ...chosen.flatMap(o => o.parts.filter(p => p.removable).map(p => p.name))])].filter(name => !changes["-" + name])
}
/** "É sem ervilha, não é sem milho": the last words give back what they name, and only the longer rules tell them apart. */
export const takesBack = (text: string) => /\bsem\b.*\b(?:nao (?:e |era |eh |foi )?|(?:em vez|ao inves|no lugar) de )sem\b/.test(normalize(text))
/** The words are all about taking off one thing of one line. Null when there is any doubt, and then the message is read whole. */
export function onlyTakesOff(lines: { id: string; productId: string; quantity: number; changes: Record<string, string> }[], items: MenuItem[], text: string): { line: string; set?: Record<string, string>; /** Choices that leave with it. */ drop?: string[] } | null {
  text = text.replace(/^\s*(?:n[aã]o[,\s]+)?(?:pera|espera|calma)(?: a[ií])?[,\s]+/i, "")
  if (takesBack(text)) return null
  const gone = takenOff(text).filter(w => !filler.has(w)), said = wordsOf(text).filter(w => !takes.test(w) && !filler.has(w))
  if (!gone.length || gone.length !== said.length) return null
  // "A pizza sem cebola", beside a burger that has it too.
  const pie = /\bpizzas?\b/.test(flat(text)), burger = /\b(lanche|sanduiche|hamburguer)s?\b/.test(flat(text))
  if (pie !== burger) lines = lines.filter(l => !!items.find(p => p.id === l.productId)?.groups.some(g => g.halves) === pie)
  // The pizza has a sauce, and the burger next to it has the other molho.
  if (gone.some(w => saysRelish([w])) && lines.some(l => items.some(p => p.id === l.productId && hasSauce(p)))) return null
  const found = lines.flatMap((line): { line: string; set?: Record<string, string>; drop?: string[] }[] => {
    const product = items.find(p => p.id === line.productId)
    if (!product) return []
    if (gone.every(w => saysRelish([w]))) { const names = relishOf(product).filter(name => !line.changes["-" + name]); return names.length ? [{ line: line.id, set: Object.fromEntries(names.map(name => ["-" + name, "remove"])) }] : [] }
    const off = choicesOff(product, line.changes, text).filter(stillThere(line.changes)), names = wordsOf(product.name)
    if (off.length && gone.every(w => off.some(c => c.words.includes(w)))) return [{ line: line.id, set: Object.fromEntries(off.flatMap(c => c.swap ? c.swap.add ? [c.swap.add] : [] : [[c.group, c.option]])), ...(off.some(c => c.swap) ? { drop: off.flatMap(c => c.swap?.drop ?? []) } : {}) }]
    const remove = plainlyOff(product, text)
    if (line.quantity === 1 && remove.length && gone.every(w => remove.some(name => wordsOf(name).some(n => like(w, n)))))
      return [{ line: line.id, set: Object.fromEntries(remove.map(name => ["-" + name, "remove"])) }]
    return line.quantity === 1 && gone.every(w => w.length > 3 && names.some(n => like(w, n))) ? [{ line: line.id }] : []
  })
  return found.length === 1 ? found[0] : null
}

/** A pizza with its one flavour, or its two halves, by their whole names. */
export function pizzaOf(products: MenuItem[], at: number, text: string): Decision["edits"][number] | null {
  const product = products[at - 1], g = product?.groups.findIndex(x => x.halves) ?? -1
  if (g < 0) return null
  const said = " " + flat(text) + " ", named = product.groups[g].options.filter(o => !o.stockOut && said.includes(" " + flat(o.label) + " ")), whole = named.filter(o => !named.some(x => x !== o && flat(x.label).includes(flat(o.label)))), halved = /\b(meia|meio|metade)\b/.test(said)
  if (whole.length !== (halved ? 2 : 1)) return null
  const gone = takenOff(text), without = [...new Set(whole.flatMap(o => o.parts.filter(p => p.removable && gone.some(w => like(w, wordsOf(p.name)[0]))).map(p => p.name)))]
  whole.sort((x, y) => said.indexOf(flat(x.label)) - said.indexOf(flat(y.label)))
  return { op: "add", line: null, product: at, quantity: quantitySaid(text), without, extras: [], note: null, choices: whole.map((o, i) => ({ group: g + 1, option: product.groups[g].options.indexOf(o) + 1, quantity: 1, half: !halved ? "both" as const : i ? "second" as const : "first" as const })) }
}
