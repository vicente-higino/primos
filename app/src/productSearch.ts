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
