import type { MenuItem } from "../../../src/catalog.ts"
import { available, prepare } from "../../../src/recipes.ts"
import { normalize } from "../../../src/search.ts"

/** What it costs in the WhatsApp. With something to choose, the least it can cost. */
export function priceOf(item: MenuItem, items: MenuItem[]) {
  const plain = prepare({ ...item, base: item.prices.WhatsApp ?? item.base }, {}, true, items)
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

/** The products a question names, in the customer's own words. Whole names first, and otherwise what shares its telling words. */
export function namedIn(text: string, items: MenuItem[]) {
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
  if (whole.length) return whole.length > most ? [] : items.filter(i => whole.includes(i))
  const telling = said.filter(w => w.length > 2 && !empty.has(w)), score = (words: string[]) => telling.some(w => !sizes.has(w) && words.includes(w)) ? telling.filter(w => words.includes(w)).length : 0
  const best = Math.max(0, ...sale.map(p => score(p.words))), some = best ? sale.filter(p => score(p.words) === best).map(p => p.item) : []
  return some.length > most ? [] : some
}
