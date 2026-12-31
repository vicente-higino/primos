import type { MenuItem, Option } from "../../../src/catalog.ts"
import { channelItems, inChannel } from "../../../src/channelPrices.ts"
import { available, halfKeys, initialChoices, prepare, usesHalves } from "../../../src/recipes.ts"
import { counted, countedIn } from "./listing.ts"
import { spelled } from "./speech.ts"

/** What it costs in the WhatsApp. With something to choose, the least it can cost. */
export function priceOf(item: MenuItem, items: MenuItem[], changes: Record<string, string> = {}) {
  // The usual meat comes without being chosen, unless another was.
  const chosen = item.groups.filter(g => g.options.some(o => changes["#" + o.id])).flatMap(g => g.options.map(o => "#" + o.id)), usual = Object.fromEntries(Object.entries(initialChoices(item, items)).filter(([key]) => !chosen.includes(key)))
  const plain = prepare(inChannel(item, "WhatsApp"), { ...usual, ...changes }, true, item.components?.length ? channelItems(items, "WhatsApp") : [])
  return { name: item.name, cents: Math.round(plain.price * 100), from: plain.missing.length > 0, out: !available(item, items) || !!item.packagingOut }
}

/** "X-tudos", "x tudo" and "xtudo" are the same words. */
const wordsOf = (text: string) => spelled(text).replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean).map(w => w.length > 3 ? w.replace(/s$/, "") : w)
/** In names such as "Suco de laranja", these say nothing about which product it is. */
const empty = new Set("de do da dos das com sem e o a os as um uma no na ao para pra por quanto custa cada preco valor".split(" "))
/** Alone they name nothing, but they tell one pizza from another. */
const sizes = new Set("grande media medio pequena pequeno gigante familia broto".split(" "))
/** More than this is a question about the menu, not about a product. */
const most = 6

/** The products a question names, in the customer's own words, and the words left. Whole names first, and otherwise what shares its telling words. */
function match(text: string, items: MenuItem[]): { found: MenuItem[]; left: string[] } {
  const said = wordsOf(text), sale = items.filter(i => i.availability !== "archived").map(item => ({ item, words: wordsOf(item.name) })).filter(p => p.words.length)
  // The longest first: "X-tudo duplo" is not also a question about "X-tudo".
  const left: (string | null)[] = [...said], whole: MenuItem[] = []
  for (const { item, words } of [...sale].sort((a, b) => b.words.join("").length - a.words.join("").length)) {
    const name = words.join("")
    for (let at = 0; at < left.length; at++) {
      let size = 0, joined = ""
      while (at + size < left.length && left[at + size] !== null && joined.length < name.length) joined += left[at + size++]
      if (joined !== name) continue
      left.fill(null, at, at + size)
      whole.push(item)
      break
    }
  }
  const rest = left.filter(w => w !== null)
  if (whole.length) return { found: whole.length > most ? [] : items.filter(i => whole.includes(i)), left: whole.length > 1 ? [] : rest }
  const telling = said.filter(w => w.length > 2 && !empty.has(w)), score = (words: string[]) => telling.some(w => !sizes.has(w) && words.includes(w)) ? telling.filter(w => words.includes(w)).length : 0
  const best = Math.max(0, ...sale.map(p => score(p.words))), tied = best ? sale.filter(p => score(p.words) === best) : [], unsaid = (p: typeof sale[number]) => p.words.filter(w => !said.includes(w) && !/\d/.test(w)).length, least = Math.min(...tied.map(unsaid))
  // "Pizza média" is not the sweet one, which has one word more.
  const some = tied.filter(p => unsaid(p) === least)
  return { found: some.length > most ? [] : some.map(p => p.item), left: rest.filter(w => !some.every(p => p.words.includes(w))) }
}
export const namedIn = (text: string, items: MenuItem[]) => match(text, items).found

const numbers: Record<string, number> = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4 }
const flat = (value: string) => spelled(value).replace(/[^a-z0-9]+/g, " ").trim()
/** How the customer spoke of an add-on: how many, and whether as more than what comes. The rest of the message says nothing about it. */
export function spoken(product: string, label: string, text: string) {
  const [first, ...others] = flat(label).split(" "), name = first + "s?" + (others.length ? "(?: " + others.join(" ") + ")?" : "")
  const near = new RegExp("\\b(?:(extra|mais|adicional|adicion(?:a|e|ar|ando)|acrescent(?:a|e|ar|ando)|coloc(?:a|ar|ando)|bot(?:a|ar|ando)|poe|pondo|dobro|dobra|duplo|reforca) (?:(?:de|o|a|porcao|pouco) )*)?(?:([2-9]|um|uma|dois|duas|tres|quatro) )?(?:(?:de|porcao|porcoes|fatias?) )*"
    + name + "\\b( extras?\\b| a mais\\b| adiciona(?:l|is)\\b| em dobro\\b| dobrado\\b| reforcado\\b)?", "g")
  // "Duplo cheddar" is a name there, not a second portion.
  const all = [...` ${flat(text)} `.replaceAll(` ${flat(product)} `, " / ").matchAll(near)], more = all.find(m => m[1] || m[3]), best = more ?? all.find(m => m[2])
  return { more: !!more, count: best?.[2] ? numbers[best[2]] ?? Number(best[2]) : null }
}

/** The recipe as chosen, for each half of a pizza. Other products have the same in both. */
function recipes(item: MenuItem, changes: Record<string, string>) {
  return halfKeys.map(half => [...item.parts, ...item.groups.flatMap(g => g.options.filter(o => g.halves ? changes[half] === o.label
    : (g.max ?? 1) > 1 ? changes["#" + o.id] : (changes[g.label] ?? g.defaultLabel) === o.label).flatMap(o => o.parts))])
}
/** "Ovo" and "Ovo ralado" are the same ingredient to a customer. "Pão de hambúrguer" is not "Hambúrguer". */
const same = (a: string, b: string) => { const [x, y] = [flat(a) + " ", flat(b) + " "]; return x.startsWith(y) || y.startsWith(x) }
/**
 * How many of an add-on are paid for, and how many the recipe has. "X-tudo com bacon" is the X-tudo as it comes, "bacon
 * extra" is one more, and "com 2 bacons" is one more than the one it has. Nobody pays for what is included without
 * having asked for more of it.
 */
export function paidExtra(item: MenuItem, extra: Option, changes: Record<string, string>, text: string, asked: number | null, half: "both" | "first" | "second" = "both") {
  const said = spoken(item.name, extra.label, text), lists = recipes(item, changes).filter((_, i) => half === "both" || i === (half === "first" ? 0 : 1))
  const own = !extra.parts.length ? 0 : Math.min(...lists.flatMap(parts => extra.parts.map(part => {
    const mine = parts.filter(p => same(p.name, part.name))
    return mine.length ? Math.max(1, Math.floor(mine.reduce((sum, p) => sum + (p.unit === part.unit ? p.amount : 0), 0) / part.amount)) : 0
  })))
  if (!own || said.more) return { paid: asked ?? said.count ?? 1, own }
  return { paid: said.count ? Math.max(0, said.count - own) : 0, own }
}

/** The options whose whole name is there. "Frango com catupiry" is not also "Frango". */
function picked(options: Option[], said: string[]) {
  const named = options.map(option => ({ option, words: wordsOf(option.label).filter(w => !empty.has(w)) })).filter(o => o.words.length && o.words.every(w => said.includes(w)))
  return named.filter(o => !named.some(other => other.words.length > o.words.length && o.words.every(w => other.words.includes(w)))).map(o => o.option)
}

/** A count only belongs to the product immediately after it, never to the extras or a street number. */
function priceCount(text: string, name: string) {
  const said = flat(text).split(" "), product = wordsOf(name).join("")
  for (let i = 0; i < said.length; i++) {
    const count = numbers[said[i]] ?? (/^[2-9]$/.test(said[i]) ? Number(said[i]) : 0)
    if (count > 1 && wordsOf(said.slice(i + 1).join(" ")).join("").startsWith(product)) return count
  }
  return 1
}

/** "Quanto fica se eu colocar mais uma carne?", of an item already in the order: what it adds to the price. */
export function addonAsk(text: string, lines: { productId: string; changes: Record<string, string> }[], items: MenuItem[]): { product: string; addon: string; cents: number } | null {
  const said = flat(text), cut = /\b(?:mais|acrescent\w*|adicion\w*|coloc\w*|bot\w*|por|poe|extra(?: de)?|com)\b(.+)$/.exec(said)
  if (!cut || !/\b(quanto|qto|qnto|valor|preco|custa\w*)\b/.test(said) || /\b(entrega\w*|taxa|frete|sem|tir\w*|troc\w*)\b/.test(said)) return null
  const own = [...lines].reverse().flatMap(line => { const item = items.find(i => i.id === line.productId); return item ? [{ item, line }] : [] })
  // With the name of a product it is the price of that one, whole.
  if (items.some(i => ` ${said} `.includes(` ${flat(i.name).replace(/ \d+ ?(cm|g|ml|l)$/, "")} `))) return null
  for (const { item, line } of own) {
    const wanted: Record<string, string> = {}, label: string[] = [], rest = cut[1].split(" ").filter(Boolean)
    for (const e of item.extras) if (!e.stockOut && !line.changes["+" + e.label] && wordsOf(e.label).every(w => wordsOf(cut[1]).includes(w))) { wanted["+" + e.label] = usesHalves(item) ? "inteira" : "1"; label.push(e.label) }
    if (!label.length) for (const g of item.groups) {
      if (!counted(g) || !rest.some(w => w.replace(/s$/, "") === flat(g.label))) continue
      const counts = countedIn(item, g, "mais uma " + flat(g.label))
      if (counts && counts !== "ask") { for (const [id, n] of Object.entries(counts)) wanted["#" + id] = String(n); label.push(g.label) }
    }
    if (label.length !== 1) continue
    try { const cents = priceOf(item, items, { ...line.changes, ...wanted }).cents - priceOf(item, items, line.changes).cents; if (cents > 0) return { product: item.name, addon: label[0], cents } } catch { return null }
  }
  return null
}

const aroundRecipe = new Set("oi ola boa bom dia tarde noite o a os as que q quais qual e eh vem vai tem leva sao no na do da de dos das nos nas com ingrediente ingredientes composto feito pizza sabor lanche me diz fala saber queria por favor pf voces vcs esse essa nele nela dele dela completo tudo".split(" "))
/** "O que vem no x-duplo?", "o x-tudo vem com ovo?" and "o que leva a portuguesa?". Only what the menu has, and only when nothing else is asked. */
export function recipeAsk(text: string, items: MenuItem[]): { name: string; parts: string[] } | null {
  const said = flat(text)
  if (!/\b(vem|vai|leva|tem|ingredientes?)\b/.test(said) || !/[?？]|\bo que\b|\bquais\b/.test(text.toLowerCase()) || /\b(quanto|preco|valor|quero|manda|coloca|tira|sem|troca|mais)\b/.test(said)) return null
  const named = namedIn(text, items), one = named.length === 1 && named[0].removable.length ? named[0] : undefined
  const flavours = one ? [] : items.flatMap(i => i.groups.filter(g => g.halves).flatMap(g => g.options)).filter((o, at, all) => ` ${said} `.includes(` ${flat(o.label)} `) && all.findIndex(x => x.label === o.label) === at), flavour = flavours.filter(o => !flavours.some(x => x !== o && flat(x.label).includes(flat(o.label))))
  const label = one?.name ?? (flavour.length === 1 ? flavour[0].label : null)
  if (!label) return null
  const parts = one ? [...one.groups.filter(g => counted(g) && g.defaultLabel && !/^sem /i.test(g.defaultLabel)).map(g => ((g.min ?? 1) > 1 ? g.min + "× " : "") + g.defaultLabel), ...one.removable] : [...new Set(flavour[0].parts.map(p => p.name))].filter(n => !/massa|embalagem|caixa/i.test(n))
  if (parts.length < 2) return null
  // "Tem x-tudo?" is not about what goes in it.
  if (!/\bo que\b|\bquais\b|\bingredientes?\b/.test(said) && !said.split(" ").some(w => parts.flatMap(wordsOf).includes(w) && !wordsOf(label).includes(w)) && !items.some(i => i.removable.some(n => said.includes(flat(n))))) return null
  const known = new Set([...wordsOf(label), wordsOf(label).join(""), ...items.flatMap(i => i.removable).flatMap(wordsOf), ...parts.flatMap(wordsOf), ...items.filter(i => i.groups.some(g => g.halves)).flatMap(i => wordsOf(i.name))])
  return said.split(" ").every(w => aroundRecipe.has(w) || known.has(w) || known.has(w.replace(/s$/, ""))) ? { name: label, parts } : null
}

/** What each product named costs, with the flavour and the add-ons named beside it. In doubt about those, only the product. */
export function quoted(text: string, items: MenuItem[]): (ReturnType<typeof priceOf> & { included?: string[]; count?: number })[] {
  const matched = match(text, items), left = matched.found.length ? matched.left : wordsOf(text)
  let { found } = matched
  // "A média metade calabresa metade portuguesa" only names a size. Both flavours must be on that pizza.
  if (!found.length && left.some(w => /^(meia|meio|metade)$/.test(w))) {
    const pizzas = items.filter(item => item.availability !== "archived" && wordsOf(item.name).some(w => sizes.has(w) && left.includes(w))
      && item.groups.some(g => g.halves && picked(g.options, left).length === 2))
    if (pizzas.length === 1) found = pizzas
  }
  // "Sem bacon" asks for no bacon.
  const said: string[] = []
  let without = false
  for (const word of left) {
    if (word === "sem") without = true
    else if (["com", "mais", "e"].includes(word)) without = false
    else if (!without) said.push(word)
  }
  return found.flatMap(item => {
    const plain = priceOf(item, items), changes: Record<string, string> = {}, chosen: Option[] = []
    let rest = said, name = item.name
    for (const group of item.groups) {
      // "X-tudo de picanha" costs what that meat costs.
      const counts = counted(group) ? countedIn(item, group, text) : null
      if (counts && counts !== "ask") {
        const asked = group.options.filter(o => counts[o.id!])
        for (const o of asked) changes["#" + o.id] = String(counts[o.id!])
        name += asked.filter(o => o.label !== group.defaultLabel).map(o => ", " + o.label).join("")
        chosen.push(...asked)
        rest = rest.filter(w => !asked.some(o => wordsOf(o.label).includes(w)))
      }
      const options = picked(group.options, rest), halves = group.halves && options.length === 2 && said.some(w => /^(meia|meio|metade)$/.test(w))
      if ((options.length !== 1 && !halves) || (!group.halves && (group.max ?? 1) > 1)) continue
      if (group.halves) halfKeys.forEach((key, i) => { changes[key] = (options[i] ?? options[0]).label })
      else changes[group.label] = options[0].label
      chosen.push(...options)
      name += ", " + options.map(o => o.label).join(" e ")
      rest = rest.filter(w => !options.some(o => wordsOf(o.label).includes(w)))
    }
    const named = picked(item.extras, rest).map(extra => ({ extra, paid: paidExtra(item, extra, changes, text, null).paid })), included = named.filter(e => !e.paid).map(e => e.extra.label), extras = named.filter(e => e.paid)
    const count = found.length === 1 ? priceCount(text, item.name) : 1
    const plus = { ...(included.length ? { included } : {}), ...(count > 1 ? { count } : {}) }
    for (const { extra, paid } of extras) changes["+" + extra.label] = usesHalves(item) ? "inteira" : String(paid)
    if (extras.length) name += " com " + extras.map(({ extra, paid }) => (paid > 1 && !usesHalves(item) ? paid + "× " : "") + extra.label).join(" e ")
    chosen.push(...extras.map(e => e.extra))
    if (plain.out || !chosen.length) return [{ ...plain, ...plus }]
    if (chosen.some(o => o.stockOut)) return [{ ...plain, ...plus }, { ...plain, name, out: true }]
    try { return [{ ...priceOf(item, items, changes), name, ...plus }] } catch { return [plain] }
  })
}
