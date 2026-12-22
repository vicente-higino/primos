import type { MenuItem, Option } from "./catalog.ts"
import { matchesAll, normalize } from "./search.ts"
import type { Station } from "./domain.ts"

const money = (amount: number) => amount.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
const priceTexts = (price: number) => [money(price), price.toFixed(2).replace(".", ",")]
const optionTexts = (o: Option) => [o.label, ...o.parts.map(p => p.name), ...priceTexts(o.price)]

/**
 * Produtos search: every word must match somewhere in the product: name, category, stations, recipes, options, add-ons,
 * combo items, prices and states (disponível, esgotado, arquivado, sem estoque, combo).
 */
export function matchesProduct(item: MenuItem, items: MenuItem[], terms: string[], stationName: (id: Station) => string) {
  if (!terms.length) return true
  const components = (item.components ?? []).map(c => items.find(p => p.id === c.productId)?.name)
  return matchesAll([item.name, item.category, stationName(item.station), ...(item.routes ?? []).map(s => stationName(s)),
    ...item.parts.map(p => p.name), ...item.groups.flatMap(g => [g.label, ...g.options.flatMap(optionTexts)]),
    ...item.extras.flatMap(optionTexts), ...components, ...priceTexts(item.base),
    item.availability === "active" ? "disponível" : item.availability === "soldOut" ? "esgotado" : "arquivado",
    item.stockOut && "sem estoque", !!item.components?.length && "combo", !!item.extras.length && "adicionais",
  ], terms)
}

/** Where words not found in the name or category matched, as short labels: "Receita: Cebola", "Recheio: Calabresa", "Adicional: Bacon". */
export function productHits(item: MenuItem, terms: string[]) {
  const outer = normalize(item.name + " " + item.category)
  const inner = terms.filter(term => !outer.includes(term))
  if (!inner.length) return []
  const has = (texts: string[]) => inner.some(term => normalize(texts.join(" ")).includes(term))
  return [
    ...item.parts.filter(p => has([p.name])).map(p => "Receita: " + p.name),
    ...item.groups.flatMap(g => g.options.filter(o => has([o.label, ...o.parts.map(p => p.name)])).map(o => g.label + ": " + o.label)),
    ...item.extras.filter(o => has([o.label, ...o.parts.map(p => p.name)])).map(o => "Adicional: " + o.label),
  ]
}

const words = (text: string) => normalize(text).split(/[^\p{L}\p{N}½]+/u).filter(Boolean)
const subsequence = (term: string, word: string) => {
  let at = 0
  for (const letter of word) if (letter === term[at]) at++
  return at === term.length
}
// Above this score a term matched only by skipping letters, as in "chdr" for Cheddar.
const loose = 100

/** How well one typed word fits the product: lower is better, undefined when it does not match. */
function termScore(term: string, item: MenuItem) {
  const name = words(item.name)
  const joined = name.join("")
  if (name.includes(term)) return 0
  if (joined.startsWith(term) || name.some(word => word.startsWith(term))) return 1
  if (term.length > 1 && name.map(word => word[0]).join("").startsWith(term)) return 2
  if (term.length > 1 && joined.includes(term)) return 3
  if (words(item.category).some(word => word.startsWith(term))) return 5
  if (item.groups.some(group => group.options.some(option => optionHas(option, term)))) return 6
  return term.length > 2 && name.some(word => word[0] === term[0] && subsequence(term, word)) ? loose : undefined
}

const optionHas = (option: Option, term: string) => {
  const label = words(option.label)
  return label[0] !== "sem" && term.length > 1 && label.some(word => word.startsWith(term))
}

export type Found = { item: MenuItem; /** The choice the words named, such as Coca for Lata. */ choice?: { group: string; label: string; set: boolean } }

/**
 * Novo pedido search, best match first. Every word must match the name (whole, start, initials or inside), the category
 * or a choice such as a flavour. Accents, hyphens and spaces do not matter. Skipped letters count only when nothing else matches.
 */
export function findProducts(items: MenuItem[], query: string): Found[] {
  const terms = words(query)
  if (!terms.length) return []
  const found = items.flatMap(item => {
    const scores = terms.map(term => termScore(term, item))
    if (scores.some(score => score === undefined)) return []
    const inner = terms.filter((_, index) => scores[index] === 6)
    // Name the choice only when the words leave a single one, so nothing is guessed for the operator.
    const hits = !inner.length ? [] : item.groups.flatMap(group => group.options
      .filter(option => inner.every(term => optionHas(option, term))).map(option => ({ group, option })))
    const [hit] = hits
    const choice = hits.length === 1 ? { group: hit.group.label, label: hit.option.label,
      set: !hit.group.halves && (hit.group.max ?? 1) === 1 && !hit.option.stockOut } : undefined
    return [{ item, choice, score: scores.reduce<number>((sum, score) => sum + (score ?? 0), 0) }]
  })
  const strict = found.filter(match => match.score < loose)
  return (strict.length ? strict : found).sort((a, b) => a.score - b.score).map(({ item, choice }) => ({ item, choice }))
}
