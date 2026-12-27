import type { MenuItem, Option } from "../../../src/catalog.ts"
import { available, halfKeys, prepare, usesHalves } from "../../../src/recipes.ts"
import { normalize } from "../../../src/search.ts"

/** What it costs in the WhatsApp. With something to choose, the least it can cost. */
export function priceOf(item: MenuItem, items: MenuItem[], changes: Record<string, string> = {}) {
  const plain = prepare({ ...item, base: item.prices.WhatsApp ?? item.base }, changes, true, items)
  return { name: item.name, cents: Math.round(plain.price * 100), from: plain.missing.length > 0, out: !available(item, items) || !!item.packagingOut }
}

/** "X-tudos", "x tudo" and "xtudo" are the same words. */
const wordsOf = (text: string) => normalize(text).replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean).map(w => w.length > 3 ? w.replace(/s$/, "") : w)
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
  const best = Math.max(0, ...sale.map(p => score(p.words))), some = best ? sale.filter(p => score(p.words) === best) : []
  return { found: some.length > most ? [] : some.map(p => p.item), left: rest.filter(w => !some.every(p => p.words.includes(w))) }
}
export const namedIn = (text: string, items: MenuItem[]) => match(text, items).found

/** The options whose whole name is there. "Frango com catupiry" is not also "Frango". */
function picked(options: Option[], said: string[]) {
  const named = options.map(option => ({ option, words: wordsOf(option.label).filter(w => !empty.has(w)) })).filter(o => o.words.length && o.words.every(w => said.includes(w)))
  return named.filter(o => !named.some(other => other.words.length > o.words.length && o.words.every(w => other.words.includes(w)))).map(o => o.option)
}

/** What each product named costs, with the flavour and the add-ons named beside it. In doubt about those, only the product. */
export function quoted(text: string, items: MenuItem[]) {
  const { found, left } = match(text, items)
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
      const options = picked(group.options, rest), halves = group.halves && options.length === 2 && said.some(w => /^(meia|meio|metade)$/.test(w))
      if ((options.length !== 1 && !halves) || (!group.halves && (group.max ?? 1) > 1)) continue
      if (group.halves) halfKeys.forEach((key, i) => { changes[key] = (options[i] ?? options[0]).label })
      else changes[group.label] = options[0].label
      chosen.push(...options)
      name += ", " + options.map(o => o.label).join(" e ")
      rest = rest.filter(w => !options.some(o => wordsOf(o.label).includes(w)))
    }
    const extras = picked(item.extras, rest)
    for (const extra of extras) changes["+" + extra.label] = usesHalves(item) ? "inteira" : "1"
    if (extras.length) name += " com " + extras.map(e => e.label).join(" e ")
    chosen.push(...extras)
    if (plain.out || !chosen.length) return [plain]
    if (chosen.some(o => o.stockOut)) return [plain, { ...plain, name, out: true }]
    try { return [{ ...priceOf(item, items, changes), name }] } catch { return [plain] }
  })
}
