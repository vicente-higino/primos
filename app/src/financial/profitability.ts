import { changeOf, grossContribution, ingredientCost, lowMargin, margin, netSales, perUnit, type ProductCell, type ProductSales } from "../analysis.ts"
import type { MenuItem, Option } from "../catalog.ts"
import { channelItems, channels } from "../channelPrices.ts"
import type { OrderSource } from "../domain.ts"
import { extraCount, halfKeys, usesHalves, type Choices, type Part } from "../recipes.ts"
import { estimateCost, standardChoices, stockEntry, type CostItem, type Unit } from "../stock.ts"
import { sourceLabels } from "../ticketLabels.ts"

// Rules that turn costs and sales into something to act on. Pure: the server and the screens use the same ones. Amounts in centavos.

/** Quantities for one unit of `item`, with what is made here opened into what is bought. Nothing is counted at both levels. */
export function boughtUse(parts: readonly Pick<Part, "ingredientId" | "name" | "unit" | "amount" | "change">[], stock: readonly CostItem[]) {
  const use = new Map<number, number>()
  for (const part of parts) {
    const entry = part.amount && part.change !== "remove" ? stockEntry(stock, part) : undefined
    if (entry) addUse(use, entry, part.amount, stock)
  }
  return use
}
/** Adds a quantity of one ingredient, or of what its recipe takes. */
export function addUse(use: Map<number, number>, item: CostItem, quantity: number, stock: readonly CostItem[], depth = 0) {
  if (!item.recipe || item.recipe.yield <= 0 || depth > 10) { use.set(item.id, (use.get(item.id) ?? 0) + quantity); return }
  for (const part of item.recipe.parts) {
    const used = stockEntry(stock, { ingredientId: part.id, name: "", unit: "un" })
    if (used) addUse(use, used, quantity * part.quantity / item.recipe.yield, stock, depth + 1)
  }
}
/** Every bought ingredient a product may take, options, add-ons, packaging and combo items included. */
export function mayUse(item: MenuItem, items: MenuItem[], stock: readonly CostItem[]): Set<number> {
  const all = [item, ...(item.components ?? []).flatMap(c => items.find(i => i.id === c.productId) ?? [])]
  return new Set(boughtUse(all.flatMap(i => [...i.parts, ...i.packaging ?? [], ...i.extras.flatMap(o => o.parts), ...i.groups.flatMap(g => g.options.flatMap(o => o.parts))]), stock).keys())
}

// ---- One product at today's prices

export type RecipeRow = { key: string; ref: Pick<Part, "ingredientId" | "name" | "unit">; name: string; unit: Unit; quantity: number; /** Reais for one unit of measure. Null when nobody registered it. */ unitCost: number | null; packaging: boolean; component?: string }
/** The recipe of an estimate, one row for each ingredient, the most expensive first. */
export function recipeRows(parts: readonly Part[], stock: readonly CostItem[]): RecipeRow[] {
  const rows = new Map<string, RecipeRow>()
  for (const part of parts) {
    if (!part.amount || part.change === "remove") continue
    const entry = stockEntry(stock, part), key = [entry?.id ?? part.name + part.unit, part.packaging ? "p" : ""].join(":"), row = rows.get(key)
    if (row) row.quantity = Math.round((row.quantity + part.amount) * 1000) / 1000
    else rows.set(key, { key, ref: part, name: entry?.name ?? part.name, unit: part.unit, quantity: part.amount, unitCost: entry?.unitCost || null, packaging: !!part.packaging })
  }
  return [...rows.values()].sort((a, b) => (b.unitCost ?? 0) * b.quantity - (a.unitCost ?? 0) * a.quantity || a.name.localeCompare(b.name, "pt-BR"))
}

/**
 * What one more choice brings and costs over the usual product. `extra` and `more` add something, `swap` replaces the usual
 * choice, and `flavour` is the whole pizza of one flavour, since its price is not an addition.
 */
export type OptionMargin = { key: string; group: string; label: string; kind: "extra" | "more" | "swap" | "flavour"; /** What it adds to the price and to the cost. For a flavour, the whole pizza. */ price: number; cost: number; contribution: number; margin: number | null; missing: string[]; /** The product with this choice. */ whole: number }
export function optionMargins(item: MenuItem, items: MenuItem[], stock: readonly CostItem[]): OptionMargin[] {
  let base: Choices, usual: ReturnType<typeof estimateCost>
  try { base = standardChoices(item, items); usual = estimateCost(item, items, stock, base) } catch { return [] }
  const rows: OptionMargin[] = []
  const add = (option: Option, group: string, kind: OptionMargin["kind"], key: string, choices: Choices) => {
    let next: typeof usual
    try { next = estimateCost(item, items, stock, choices) } catch { return }
    const used = option.parts.filter(p => p.amount), unknown = used.filter(p => !stockEntry(stock, p)?.unitCost).map(p => p.name)
    if (!used.length && kind !== "swap" && option.price > 0) unknown.push("Receita sem ingredientes")
    // What the replaced choice cost is part of the difference too.
    const missing = kind === "flavour" ? next.missing : [...new Set([...unknown, ...kind === "swap" ? usual.missing.filter(name => !next.missing.includes(name)) : []])]
    const from = kind === "flavour" ? { price: 0, cost: 0 } : usual, price = Math.round((next.price - from.price) * 100), cost = (next.cost - from.cost) * 100
    rows.push({ key, group, label: option.label, kind, price, cost, contribution: price - cost, margin: missing.length || price <= 0 ? null : (price - cost) / price, missing, whole: (next.price - next.cost) * 100 })
  }
  for (const group of item.groups) {
    const min = group.min ?? 1, max = group.max ?? 1
    for (const option of group.options) {
      if (group.halves) { add(option, group.label, "flavour", halfKeys[0] + "=" + option.label, { ...base, ...Object.fromEntries(halfKeys.map(half => [half, option.label])) }); continue }
      if (max === 1) {
        const usually = base[group.label] ?? group.defaultLabel ?? (min === 1 && group.options.length === 1 ? group.options[0].label : undefined)
        if (option.label !== usually) add(option, group.label, usually === undefined ? "more" : "swap", group.label + "=" + option.label, { ...base, [group.label]: option.label })
        continue
      }
      const key = "#" + option.id, taken = group.options.filter(o => base["#" + o.id]), count = taken.reduce((sum, o) => sum + Number(base["#" + o.id]), 0)
      if (count < max && (group.extraPrice !== undefined || !base[key])) add(option, group.label, "more", key, { ...base, [key]: String(Number(base[key] ?? 0) + 1) })
      if (taken.length && !base[key]) {
        const { ["#" + taken[0].id]: replaced, ...rest } = base
        add(option, group.label, "swap", key + "=", { ...rest, [key]: replaced })
      }
    }
  }
  const one = usesHalves(item) ? "inteira" : "1"
  for (const extra of item.extras) add(extra, "Adicionais", "extra", "+" + extra.label, { ...base, ["+" + extra.label]: one })
  return rows
}
/** Costs more than it charges. A free choice that costs a little more is part of the product, unless the whole product loses. */
export const losesMoney = (row: OptionMargin) => !row.missing.length && (row.cost - row.price >= .5 && (row.kind !== "swap" || row.price > 0) || row.whole <= -.5 && row.cost > 0)
/** How many times an order line took a choice, by the keys of optionMargins. Those inside combos belong to the combo. */
export function countChoices(item: Pick<MenuItem, "groups" | "extras" | "halfExtras" | "limit"> & { name: string }, choices: Choices): [key: string, count: number][] {
  const halves = new Map<string, number>()
  const list = Object.entries(choices).flatMap(([key, value]): [string, number][] => {
    if (key.startsWith("-") || key.startsWith("@")) return []
    if ((halfKeys as readonly string[]).includes(key)) { halves.set(value, (halves.get(value) ?? 0) + .5); return [] }
    if (key.startsWith("#")) return [[key, Number(value) || 0]]
    if (!key.startsWith("+")) return [[key + "=" + value, 1]]
    try { const count = extraCount(item as MenuItem, value); return [[key, usesHalves(item as MenuItem) ? count / 2 : count]] } catch { return [] }
  })
  return [...list, ...[...halves].map(([label, count]): [string, number] => [halfKeys[0] + "=" + label, count])]
}

// ---- Purchase prices

export type PurchasePoint = { on: string; /** Centavos for one unit of measure, with fractions. */ price: number; supplier: string }
export type AffectedProduct = { id: string; name: string; /** Today's usual recipe. Null when only some choice takes it. */ perUnit: number | null; /** Units and cost of the sales window, for 30 days. */ units: number; monthly: number }
export type PriceChange = { id: number; name: string; unit: Unit; /** Up to six, the newest first. A made ingredient has batches here, not purchases. */ history: PurchasePoint[]; latest: PurchasePoint
  /** The last one before the period, or the first inside it. Null after a first purchase, which is no increase. */ previous: PurchasePoint | null; made: boolean; /** Of the stock now, which mixes several purchases. */ average: number | null; change: number | null; relevant: boolean; products: AffectedProduct[]; monthly: number }
export type PriceReport = { from: string; to: string; window: { from: string; to: string }; threshold: number; ingredients: PriceChange[]; monthly: number }
/** Centavos for one unit of measure between the two prices. */
export const priceDelta = (row: Pick<PriceChange, "latest" | "previous">) => row.previous ? row.latest.price - row.previous.price : 0

// ---- Menu groups

export const menuClasses = {
  star: { label: "Alta venda e alta contribuição", advice: "Manter em destaque" },
  popular: { label: "Alta venda e baixa contribuição", advice: "Revisar custos ou preço" },
  hidden: { label: "Baixa venda e alta contribuição", advice: "Avaliar maior divulgação" },
  weak: { label: "Baixa venda e baixa contribuição", advice: "Revisar permanência no cardápio" },
} as const
export type MenuClass = keyof typeof menuClasses
export const menuRules = { /** Of the average share of a product, the usual cut of this method. */ popularity: .7, products: 3, unitsEach: 10, days: 14, newDays: 28 }
export type Classified = { row: ProductSales; class: MenuClass; unit: number; /** Average contribution of a unit in its category. */ average: number; /** Units that make a product popular in its category. */ cut: number }
export type Unclassified = { row: ProductSales; reason: "cost" | "new" | "few" | "off" }
/**
 * Compares each product with those of its own category: units against 70% of the average product, and what a unit leaves against
 * the category's average unit. Left out: unknown or partial costs, products first sold less than 28 days before the end, those off
 * the menu, and categories with fewer than three products or ten units for each.
 */
export function classifyMenu(rows: ProductSales[], period: { from: string; to: string }, first: Record<string, string>): { groups: Classified[]; left: Unclassified[]; short: boolean } {
  const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000) + 1
  if (days(period.from, period.to) < menuRules.days) return { groups: [], left: [], short: true }
  const groups: Classified[] = [], left: Unclassified[] = [], by = new Map<string, ProductSales[]>()
  for (const row of rows) {
    const reason = !row.category ? "off" : row.missingUnits || !row.units ? "cost" : !first[row.id] || days(first[row.id], period.to) <= menuRules.newDays ? "new" : null
    if (reason) left.push({ row, reason })
    else by.set(row.category, [...by.get(row.category) ?? [], row])
  }
  for (const list of by.values()) {
    const units = list.reduce((sum, row) => sum + row.units, 0)
    if (list.length < menuRules.products || units < list.length * menuRules.unitsEach) { left.push(...list.map(row => ({ row, reason: "few" as const }))); continue }
    const average = list.reduce((sum, row) => sum + grossContribution(row), 0) / units, cut = units / list.length * menuRules.popularity
    for (const row of list) {
      const unit = grossContribution(row) / row.units, sells = row.units >= cut, earns = unit >= average
      groups.push({ row, unit, average, cut, class: sells ? earns ? "star" : "popular" : earns ? "hidden" : "weak" })
    }
  }
  return { groups, left, short: false }
}

// ---- What needs attention

export const attentionRules = { /** Points of margin lost. */ fall: .05, /** Units in both periods before a change means something. */ units: 10, /** Of the sales that leave the restaurant. */ packaging: .1, /** Of the average unit of its category, for what sells well. */ popular: .6, staleDays: 90, days: 30 }
export type AttentionKind = "loss" | "option" | "low" | "falling" | "dearer" | "ingredient" | "popular" | "packaging" | "gaps" | "optionGaps" | "stale"
export type AttentionItem = { id: string; kind: "product" | "ingredient"; name: string; detail: string; cents: number | null }
export type AttentionAlert = { kind: AttentionKind; tone: "danger" | "warning" | "info"; title: string; why: string; /** What the figure means, over 30 days. Null when sales cannot tell. */ cents: number | null; measure: string; items: AttentionItem[] }
export type AttentionReport = { from: string; to: string; before: { from: string; to: string }; totals: { contribution: number; /** Of the products with complete costs, which are this share of the sales. */ margin: number | null; share: number; change: number | null; missing: number; net: number }
  counts: { low: number; loss: number; ingredients: number; gaps: number }; alerts: AttentionAlert[]; /** Where most money is. */ top: { name: string; cents: number; kind: AttentionKind } | null }

const percent = (value: number) => value.toLocaleString("pt-BR", { style: "percent", maximumFractionDigits: 1 })
const reais = (cents: number) => "R$ " + (cents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const some = (count: number, one: string, many: string) => count === 1 ? "1 " + one : count + " " + many

export type AttentionInput = {
  products: ProductSales[]; cells: ProductCell[]; before: ProductSales[]; first: Record<string, string>; period: { from: string; to: string }
  /** Units taken of each choice in the period, by product and key of optionMargins. */
  picks: ReadonlyMap<string, ReadonlyMap<string, number>>
  menu: MenuItem[]; stock: readonly CostItem[]; prices: PriceChange[]; costRise: number
  /** Share of the price iFood keeps today. Missing while nobody registered it. */
  commission?: number
  /** Ingredients on the menu whose cost nobody updated, with the day it was. */
  stale: { id: number; name: string; on: string }[]
}
/** One alert for each kind of problem, with everything it is about inside, the largest amount first. */
export function attention(input: AttentionInput): AttentionAlert[] {
  const { products, cells, menu, stock, prices, costRise, picks, commission = 0 } = input, before = new Map(input.before.map(row => [row.id, row])), alerts: AttentionAlert[] = []
  const byMoney = (items: AttentionItem[]) => items.sort((a, b) => (b.cents ?? -1) - (a.cents ?? -1) || a.name.localeCompare(b.name, "pt-BR"))
  const total = (items: AttentionItem[]) => items.some(i => i.cents !== null) ? Math.round(items.reduce((sum, i) => sum + (i.cents ?? 0), 0)) : null
  const add = (kind: AttentionKind, tone: AttentionAlert["tone"], items: AttentionItem[], title: string, why: string, measure = "") => { if (items.length) alerts.push({ kind, tone, title, why, measure, cents: total(items), items: byMoney(items) }) }
  const product = (row: Pick<ProductSales, "id" | "name">, detail: string, cents: number | null): AttentionItem => ({ id: row.id, kind: "product", name: row.name, detail, cents })
  const sold = (id: string, source?: OrderSource) => cells.filter(c => c.id === id && (!source || c.source === source)).reduce((sum, c) => sum + c.units, 0)
  const active = menu.filter(item => item.availability !== "archived")

  // Today's price against today's cost, in every channel that charges something else.
  const now = new Map<string, { detail: string[]; cents: number }>(), choices = new Map<string, { name: string; products: Set<string>; detail: string; cents: number; id: string }>(), blank = new Map<string, { products: Set<string>; id: string }>()
  const priced = new Map(channels.map(source => [source, channelItems(menu, source)]))
  for (const item of active) {
    let normal: ReturnType<typeof estimateCost>
    try { normal = estimateCost(item, menu, stock) } catch { continue }
    const found = channels.flatMap(source => {
      const items = priced.get(source)!, own = items.find(i => i.id === item.id)!
      const { price } = estimateCost(own, items, stock)
      return { source, own, items, price, kept: source === "iFood" ? price * (1 - commission) : price }
    })
    if (!normal.missing.length) {
      const losing = found.filter(c => normal.cost - c.kept >= .005)
      if (losing.length) {
        const usual = normal.cost - normal.price >= .005, cents = losing.reduce((sum, c) => sum + sold(item.id, c.source) * (normal.cost - c.kept) * 100, 0)
        now.set(item.id, { cents, detail: [usual ? `Preço ${reais(normal.price * 100)}, custo ${reais(normal.cost * 100)}` : "", ...losing.filter(c => !usual || c.kept !== normal.price).map(c => `${sourceLabels[c.source]}: preço ${reais(c.price * 100)}${c.kept < c.price ? `, ${reais(c.kept * 100)} após a comissão` : ""}, custo ${reais(normal.cost * 100)}`)].filter(Boolean) })
      }
    }
    const seen = new Set<string>()
    const elsewhere = (source: OrderSource) => item.prices[source] !== undefined || [...item.groups.flatMap(g => g.options), ...item.extras].some(o => o.prices?.[source] !== undefined)
    for (const [where, own, items] of [["", item, menu] as const, ...found.filter(c => elsewhere(c.source)).map(c => [sourceLabels[c.source], c.own, c.items] as const)]) for (const row of optionMargins(own, items, stock)) {
      if (row.missing.length && !where && (row.kind === "extra" || row.kind === "more")) { const old = blank.get(row.label) ?? { products: new Set<string>(), id: item.id }; old.products.add(item.name); blank.set(row.label, old) }
      const mark = row.key + row.price
      // The normal price already said it, and a product that loses by itself is in the first alert.
      if (!losesMoney(row) || seen.has(mark) || now.has(item.id) && row.kind !== "extra" && row.kind !== "more") continue
      seen.add(mark)
      const source = where ? channels.find(c => sourceLabels[c] === where) : undefined, name = row.kind === "flavour" ? `${item.name}, ${row.label}` : row.label, key = [name, row.price, Math.round(row.cost), where].join("|")
      const units = source ? null : picks.get(item.id)?.get(row.key) ?? 0, old = choices.get(key) ?? { id: item.id, name, products: new Set<string>(), cents: 0, detail: `${where && where + ": "}${row.kind === "flavour" || row.price > 0 ? "cobra " + reais(row.price) : "não cobra"}, custa ${reais(row.cost)}` }
      old.products.add(item.name)
      if (units) old.cents += units * Math.max(0, row.cost - row.price)
      choices.set(key, old)
    }
  }
  const names = (list: Set<string>) => list.size > 1 ? some(list.size, "produto", "produtos") : [...list][0]
  const selling = [...now].map(([id, { detail, cents }]) => product({ id, name: menu.find(i => i.id === id)!.name }, detail.join(". "), cents || null))
  add("loss", "danger", selling, some(selling.length, "produto está com preço abaixo do custo", "produtos estão com preço abaixo do custo"), "Cada venda tira dinheiro, antes de qualquer outra despesa. Preço e custo de hoje, com embalagem e, no iFood, a comissão cadastrada.", "perdidos nas vendas do período, com o preço e o custo de hoje")
  const options = [...choices.values()].map(o => product({ id: o.id, name: o.name }, `${o.detail} · ${names(o.products)}`, o.cents || null))
  add("option", "danger", options, some(options.length, "opção ou adicional custa mais do que cobra", "opções ou adicionais custam mais do que cobram"), "Quanto mais essa escolha sai, menos o pedido deixa.", "perdidos nas escolhas do período")

  // What the sales of the period left.
  const lost = products.filter(row => !now.has(row.id) && row.units && grossContribution(row) < 0)
  const low = products.filter(row => { const share = margin(row); return !now.has(row.id) && row.units && share !== null && share >= 0 && share < lowMargin })
  const short = [...lost, ...low].map(row => product(row, margin(row) === null ? `Contribuição de ${reais(grossContribution(row))}` : `Margem de ${percent(margin(row)!)}`, Math.max(0, ingredientCost(row) / (1 - lowMargin) - netSales(row))))
  add("low", lost.length ? "danger" : "warning", short, short.length === 1 ? `${short[0].name} está com ${short[0].detail.toLowerCase()}` : `${short.length} produtos venderam com margem abaixo de ${percent(lowMargin)}`, "Sobra pouco para taxas, equipe e aluguel. Pelas vendas e pelos custos do período.", `faltaram para ${percent(lowMargin)} de margem`)
  const compared = products.filter(row => row.units >= attentionRules.units && (before.get(row.id)?.units ?? 0) >= attentionRules.units).map(row => ({ row, old: before.get(row.id)!, change: changeOf(row, before.get(row.id))! }))
  const falling = compared.filter(c => c.change.margin !== null && c.change.margin <= -attentionRules.fall)
  add("falling", "warning", falling.map(({ row, old, change }) => product(row, `Margem caiu de ${percent(margin(old)!)} para ${percent(margin(row)!)}${change.cost !== null && change.cost >= .01 ? `, custo subiu ${percent(change.cost)}` : ""}`, -change.margin! * netSales(row))),
    falling.length === 1 ? `A margem de ${falling[0].row.name} caiu` : `${falling.length} produtos perderam margem`, "O mesmo faturamento passou a deixar menos dinheiro.", "a menos do que com a margem anterior")
  const dearer = compared.filter(c => !falling.includes(c) && c.change.cost !== null && c.change.cost >= costRise / 100)
  add("dearer", "warning", dearer.map(({ row, old, change }) => product(row, `Custo por unidade subiu ${percent(change.cost!)}`, (perUnit(row)!.cost! - perUnit(old)!.cost!) * row.units)),
    dearer.length === 1 ? `O custo de ${dearer[0].row.name} aumentou ${percent(dearer[0].change.cost!)}` : `O custo de ${dearer.length} produtos aumentou`, "Se continuar, a margem cai mesmo sem mexer no preço.", "a mais em custos do que no período anterior")

  const rises = prices.filter(row => row.relevant && row.change! > 0)
  add("ingredient", "warning", rises.map(row => ({ id: String(row.id), kind: "ingredient", name: row.name, detail: `Subiu ${percent(row.change!)} · ${some(row.products.length, "produto afetado", "produtos afetados")}`, cents: row.monthly || null })),
    rises.length === 1 ? `O aumento de ${rises[0].name} afeta ${some(rises[0].products.length, "produto", "produtos")}` : `${rises.length} ingredientes subiram ${costRise}% ou mais`, "O custo médio do estoque sobe aos poucos, conforme o que foi comprado mais caro entra em uso.", "a mais por mês, estimado pelas vendas recentes")

  const popular = classifyMenu(products, input.period, input.first).groups.filter(g => g.class === "popular" && g.unit <= g.average * attentionRules.popular && !now.has(g.row.id) && !short.some(i => i.id === g.row.id))
  add("popular", "info", popular.map(g => product(g.row, `Deixa ${reais(g.unit)} por unidade; a média de ${g.row.category} é ${reais(g.average)}`, (g.average - g.unit) * g.row.units)), popular.length === 1 ? `${popular[0].row.name} vende bem e deixa pouco` : `${popular.length} produtos vendem bem e deixam pouco`, "Como saem muito, uma mudança pequena de preço ou de receita pesa bastante.", "a mais se deixassem a média da categoria")
  const packed = products.flatMap(row => {
    const out = cells.filter(c => c.id === row.id && c.type !== "Dine in"), sales = out.reduce((sum, c) => sum + netSales(c), 0), share = sales > 0 ? row.packaging / sales : 0
    return row.packaging > 0 && share >= attentionRules.packaging ? [product(row, `Embalagem leva ${percent(share)} do que entra em entregas e retiradas`, row.packaging)] : []
  })
  add("packaging", "info", packed, some(packed.length, "produto gasta muito com embalagem", "produtos gastam muito com embalagem"), "Vale comparar embalagens ou cobrar por ela.", "gastos com embalagem")

  // What nobody can judge yet.
  const gaps = products.filter(row => row.units && row.missingUnits)
  add("gaps", "warning", gaps.map(row => {
    const item = menu.find(i => i.id === row.id)
    let missing: string[] = []
    try { if (item) missing = estimateCost(item, menu, stock).missing } catch { /* A combo with an item off sale. */ }
    return product(row, `${some(row.missingUnits, "unidade", "unidades")} sem custo completo, ${reais(netSales(row))} em vendas${missing.length ? " · falta " + missing.slice(0, 3).join(", ") + (missing.length > 3 ? ` e mais ${missing.length - 3}` : "") : ""}`, null)
  }), some(gaps.length, "produto vendido sem custo completo", "produtos vendidos sem custo completo"), "Sem o custo de todos os ingredientes, a margem não pode ser calculada.")
  const uncosted = [...blank].map(([name, o]) => product({ id: o.id, name }, names(o.products), null))
  add("optionGaps", "info", uncosted, some(uncosted.length, "adicional está sem custo cadastrado", "adicionais estão sem custo cadastrado"), "Não dá para saber se o preço cobrado cobre o que é servido.")
  add("stale", "info", input.stale.map(row => ({ id: String(row.id), kind: "ingredient", name: row.name, detail: `Último custo em ${row.on.split("-").reverse().join("/")}`, cents: null })), some(input.stale.length, "ingrediente com custo antigo", "ingredientes com custo antigo"), `Mais de ${attentionRules.staleDays} dias sem compra nem correção. O preço de hoje pode ser outro.`)

  const tones = { danger: 0, warning: 1, info: 2 }
  // Money first. Opportunities come after problems, whatever they could bring.
  return alerts.sort((a, b) => Number(a.tone === "info") - Number(b.tone === "info") || (b.cents ?? -1) - (a.cents ?? -1) || tones[a.tone] - tones[b.tone])
}


