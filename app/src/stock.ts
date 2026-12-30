import type { CatalogIngredient, MenuItem, Portion, Option } from "./catalog.ts"
import type { OrderLine } from "./domain.ts"
import { cheapestOption, halfKeys, packagingFor, prepare, type Choices } from "./recipes.ts"
import { normalize } from "./search.ts"
import { money } from "./ticketLabels.ts"

export const units = ["un", "g", "ml", "porção"] as const
export type Unit = typeof units[number]

/** Usual reasons for a loss, one tap each. */
export const lossReasons = { waste: ["Queimou", "Caiu", "Pedido errado", "Sobrou"], spoilage: ["Venceu", "Estragou", "Embalagem danificada"] } as const
/** The larger unit people weigh and buy in. Balances always stay in g and ml. */
export const larger: Partial<Record<Unit, string>> = { g: "kg", ml: "L" }

/** Cost per unit: always cents, with up to six decimals for grams and millilitres. */
export const unitPrice = (value: number) => "R$ " + value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 6 })
/** Units and portions in cents; a gram or millilitre costs too little for that. */
export const priceOf = (value: number, unit: string) => unit === "g" || unit === "ml" ? unitPrice(Math.round(value * 1e6) / 1e6) : money(value)
/** Cost by kg or L where there is one, which is how prices are known. */
export const perUnit = (cost: number, unit: Unit) => larger[unit] ? unitPrice(Math.round(cost * 1e6) / 1000) + "/" + larger[unit] : unitPrice(cost) + "/" + unit
/** The same for a cost worked out from a total, without the digits that only come from dividing. */
export const roundedUnit = (cost: number, unit: Unit) => { const places = larger[unit] ? 1e5 : cost < .1 ? 1e4 : 100; return perUnit(Math.round(cost * places) / places, unit) }
export type StockItem = {
  id: number; name: string; key: string; unit: Unit; version: number
  onHand: number; reserved: number; minimum: number; unitCost: number
  /** Out of the Ingredientes list. */
  hidden?: boolean
  /** Made in the restaurant: what one batch takes and yields. */
  recipe?: Recipe | null
}
/** What a cost calculation needs to know about an ingredient. */
export type CostItem = Pick<StockItem, "id" | "name" | "key" | "unit" | "unitCost" | "recipe">
export type Recipe = { yield: number; parts: { id: number; quantity: number }[] }
/** What whoever records batches sees: quantities, never costs. */
export type ProductionItem = Pick<StockItem, "id" | "name" | "unit" | "onHand"> & { yield: number; parts: (Pick<StockItem, "id" | "name" | "unit" | "onHand"> & { quantity: number })[] }
export type ProductionBoard = { items: ProductionItem[]; latest: { id: number; name: string; unit: Unit; quantity: number; actor: string; createdAt: string; undone: boolean }[] }
export type Production = {
  id: number; ingredientId: number; batches: number; expected: number; quantity: number; cost: number; actor: string; createdAt: string
  undone: { at: string; actor: string; reason: string } | null
}
export type Supplier = { id: number; version: number; name: string; contact: string; active: boolean }
export type Purchase = {
  id: number; ingredientId: number; supplierId: number; total: number; reference: string
  quantity: number; received: number; closed: boolean; version: number; actor: string; createdAt: string
}
/** What the kitchen sees to record a loss: quantities, never costs. */
export type LossBoard = { items: Pick<StockItem, "id" | "name" | "unit" | "onHand">[]; latest: { id: number; name: string; unit: Unit; quantity: number; reason: string; actor: string; createdAt: string }[] }
/** Packaging for leftovers of a table: quantities, never costs. What the order's own products use comes first. */
export type LeftoverBoard = { items: { id: number; name: string; free: number }[]; used: { name: string; quantity: number }[] }
/** What entered with a date and should still be there, if the oldest is always used first. */
export type Expiry = { id: number; ingredientId: number; on: string; left: number }
/** Dates this close ask for attention. */
export const expirySoonDays = 3
/** Whole days from today to a date, both YYYY-MM-DD. Negative once it passed. */
export const daysUntil = (day: string, today: string) => Math.round((Date.parse(day) - Date.parse(today)) / 86_400_000)
export function expiryText(day: string, today: string) {
  const days = daysUntil(day, today)
  return days < -1 ? "Venceu há " + -days + " dias" : days === -1 ? "Venceu ontem" : days === 0 ? "Vence hoje" : days === 1 ? "Vence amanhã" : "Vence em " + days + " dias"
}
/** The open count of the whole stock and the latest ones applied. */
export type StockCountLine = { id: number; name: string; unit: Unit; quantity: number; expected: number; cost: number; actor: string
  /** Counted again in Saldos since, so its difference no longer applies. */
  again: boolean }
export type StockCountView = {
  open: { id: number; version: number; actor: string; createdAt: string; lines: StockCountLine[] } | null
  latest: { id: number; actor: string; closedAt: string; lines: number }[]
}
export const movementLabels = {
  opening:"Cadastro", configure:"Custo e mínimo", reserve:"Reserva", release:"Liberação",
  consume:"Consumo", receipt:"Recebimento", waste:"Desperdício", spoilage:"Validade / perda",
  add:"Ajuste de entrada", remove:"Ajuste de saída", count:"Contagem física", return:"Devolução de pedido",
  supplierReturn:"Devolução ao fornecedor", produce:"Produção", use:"Uso na produção",
}
export type MovementKind = keyof typeof movementLabels
export type StockMovement = {
  id: number; ingredientId: number; kind: MovementKind; before: number; delta: number; reservedDelta: number
  unitCost: number; actor: string | null; createdAt: string; reason: string; orderNumber?: string; purchaseId: number | null; productionId: number | null
}
export type Inventory = {
  expiries: Expiry[]
  version: number; items: StockItem[]; catalog: CatalogIngredient[]; suppliers: Supplier[]; purchases: Purchase[]
  /** The latest batches, newest first. */
  productions: Production[]
  movements: StockMovement[]; more: boolean
}

export const amountText = (n: number) => n.toFixed(6).replace(/\.?0+$/, "").replace(".", ",")
export const parseAmount = (s: string) => Number(s.replace(",", "."))
/** The same amount typed in another unit. What is not a number yet stays as it is. */
export function scaled(value: string, by: number, digits: number) {
  const n = parseAmount(value)
  return by === 1 || !value.trim() || !Number.isFinite(n) ? value : amountText(Number((n * by).toFixed(digits)))
}

export const ingredientKey = (name: string, unit: string) => unit + ":" + normalize(name).replace(/\s+/g," ")
/** Stock reference of a portion: its catalog ID, or name and unit for order snapshots older than the catalog. */
export const stockRef = (p: Pick<Portion,"ingredientId"|"name"|"unit">) =>
  p.ingredientId === undefined ? ingredientKey(p.name,p.unit) : "#"+p.ingredientId
export const stockRefs = (i: Pick<StockItem,"id"|"key">) => ["#"+i.id, i.key]
/** Thousandths of one stock row needed, whichever reference the lines used. */
export const neededOf = (need: Map<string,number>, i: Pick<StockItem,"id"|"key">) =>
  stockRefs(i).reduce((sum,ref) => sum+(need.get(ref) ?? 0), 0)
export function refTargets(need: Map<string,number>) {
  const refs = [...need.keys()]
  return { ids:refs.filter(r => r.startsWith("#")).map(r => Number(r.slice(1))), keys:refs.filter(r => !r.startsWith("#")) }
}
export const availableQuantity = (i: Pick<StockItem,"onHand"|"reserved">) => Math.round((i.onHand-i.reserved)*1000)/1000

// Aggregate in thousandths so repeated portions have exact reservation quantities.
export function requirements(lines: Pick<OrderLine,"quantity"|"parts">[]) {
  const result = new Map<string, number>()
  for (const line of lines) for (const p of line.parts ?? []) {
    if (!p.amount || p.change === "remove") continue
    const key = stockRef(p)
    const amount = (result.get(key) ?? 0) + Math.round(p.amount*1000)*line.quantity
    if (!Number.isSafeInteger(amount)) throw new Error("Quantidade fora do limite.")
    result.set(key,amount)
  }
  return result
}

/**
 * Cost of a unit at the current cost of what it takes, through every recipe on the way.
 * `missing` names what has no cost, which makes the figure partial.
 */
export function costToday(item: CostItem, items: CostItem[], recipe = item.recipe, depth = 0): { cost: number; missing: string[] } {
  if (!recipe || depth > 10) return { cost:item.unitCost, missing:item.unitCost ? [] : [item.name] }
  const missing = new Set<string>()
  let cost = 0
  for (const part of recipe.parts) {
    const used = items.find(i => i.id === part.id)
    if (!used) continue
    const unit = costToday(used,items,used.recipe,depth+1)
    unit.missing.forEach(name => missing.add(name))
    cost += unit.cost*part.quantity
  }
  return { cost:recipe.yield > 0 ? cost/recipe.yield : 0, missing:[...missing] }
}

/** Catalog IDs the menu's recipes and packaging use. */
export function recipeIngredients(items: MenuItem[]) {
  const ids = new Set<number>()
  for (const i of items) for (const p of [...i.parts,...i.packaging ?? [],...i.extras.flatMap(e => e.parts),
    ...i.groups.flatMap(g => g.options.flatMap(o => o.parts))]) {
    if (p.amount && p.ingredientId !== undefined) ids.add(p.ingredientId)
  }
  return ids
}

/** Removable base ingredients marked Esgotado. The product stays on sale without them. */
export function missingRemovals(item: Pick<MenuItem,"parts"|"removable"|"groups"|"extras">, out: Set<number>) {
  const isOut = (p: Portion) => p.ingredientId !== undefined && out.has(p.ingredientId)
  const base = item.removable.filter(label => item.parts.some(p => p.name === label && isOut(p)))
  const options = [...item.groups.flatMap(g => g.options), ...item.extras].flatMap(o => o.parts.filter(p => p.removable && isOut(p)).map(p => p.name))
  return [...new Set([...base, ...options])]
}
export const usesOut = (p: Portion, out: Set<number>) => p.amount > 0 && p.ingredientId !== undefined && out.has(p.ingredientId)

// Derive stock badges on the response only. Never overwrite published availability.
// `out` holds ingredients marked Esgotado: they block like an empty stock, except removable ones.
export function withAvailability(items: MenuItem[], balances: Map<string,number>, out = new Set<number>()) {
  if (!balances.size && !out.size) return items
  function shortage(parts: Portion[], quantity = 1) {
    if (parts.some(p => usesOut(p,out))) return true
    for (const [key,required] of requirements([{quantity,parts}])) {
      const available = balances.get(key)
      if (available !== undefined && Math.round(available*1000) < required) return true
    }
    return false
  }
  // Removable option ingredients marked Esgotado go out without them, so they do not block the option.
  const needed = (parts: Portion[]) => parts.filter(p => !(p.removable && usesOut(p,out)))
  const flag = (o: Option) => ({...o,stockOut:shortage(needed(o.parts))})
  return items.map(item => {
    const missing = missingRemovals(item,out)
    const base = item.parts.filter(p => !missing.includes(p.name))
    const groups = [...item.groups]
    for (const c of item.components ?? []) {
      const child = items.find(i => i.id === c.productId)
      if (!child) continue
      base.push(...child.parts.map(p => ({ ...p, amount:p.amount*c.quantity })))
      groups.push(...child.groups.map(g => ({ ...g,options:g.options.map(o => ({ ...o,
        parts:o.parts.map(p => ({...p,amount:p.amount*c.quantity})) })) })))
    }
    // Include compulsory choices and common ingredients in the product minimum.
    let stockOut = shortage(base)
    for (const group of groups) {
      const min = group.min ?? 1
      if (!min) continue
      const usable = group.options.filter(o => !shortage([...base,...needed(o.parts)]))
      if (group.extraPrice !== undefined && min > 1) {
        // One available type may cover the whole group. Count capacity before considering mixed choices.
        const used = requirements([{ quantity: 1, parts: base }])
        const recipes = usable.map(o => needed(o.parts))
        let capacity = 0
        for (const parts of recipes) {
          let units = min
          for (const [key, amount] of requirements([{ quantity: 1, parts }])) {
            const balance = balances.get(key)
            if (balance !== undefined) units = Math.min(units, Math.floor((Math.round(balance * 1000) - (used.get(key) ?? 0)) / amount))
          }
          capacity += units
          if (capacity >= min) break
        }
        if (capacity < min) { stockOut = true; break }
        // Reserve the common minimum, even when several options use the same ingredient.
        for (const p of recipes[0]) {
          const key = stockRef(p)
          const least = Math.min(...recipes.map(parts => parts.find(q => stockRef(q) === key)?.amount ?? 0))
          if (least) base.push({ ...p, amount: least * min })
        }
        continue
      }
      if (usable.length < min) { stockOut = true; break }
      if (usable.length === min) base.push(...usable.flatMap(o => needed(o.parts)))
    }
    return { ...item, ...(missing.length ? {missing} : {}), ...(shortage(packagingFor(item,items)) ? {packagingOut:true} : {}), stockOut:stockOut || shortage(base), extras:item.extras.map(flag),
      groups:item.groups.map(g => ({...g,options:g.options.map(flag)})) }
  })
}

// Price the standard variant, choosing the lowest priced required options without defaults.
export function standardChoices(item: MenuItem, items: MenuItem[]): Choices {
  const choices: Choices = {}
  for (const group of item.groups) {
    if (group.extraPrice !== undefined && (group.max ?? 1) > 1) {
      const option = group.options.find(o => o.label === group.defaultLabel) ?? cheapestOption(group)
      if (option && (group.min ?? 1) > 0) choices["#" + option.id] = String(group.min ?? 1)
      continue
    }
    if (group.defaultLabel) continue
    const options = [...group.options].sort((a,b) => a.price-b.price).slice(0,group.min ?? 1)
    if (group.halves) { for (const key of halfKeys) choices[key] = options[0]?.label; continue }
    for (const o of options) {
      if ((group.max ?? 1) > 1) choices["#"+o.id]="1"
      else choices[group.label]=o.label
    }
  }
  for (const component of item.components ?? []) {
    const child = items.find(i => i.id === component.productId)
    if (child) for (const [k,v] of Object.entries(standardChoices(child,items))) choices["@"+child.id+":"+k]=v
  }
  return choices
}

const indexes = new WeakMap<readonly CostItem[], Map<string, CostItem>>()
/** The stock row a portion takes from. Each list is indexed once, since a menu asks for it thousands of times. */
export function stockEntry(stock: readonly CostItem[], part: Parameters<typeof stockRef>[0]) {
  let index = indexes.get(stock)
  if (!index) indexes.set(stock,index = new Map(stock.flatMap(i => stockRefs(i).map(ref => [ref,i] as const))))
  return index.get(stockRef(part))
}

/**
 * Cost of one unit with these choices at the average cost in stock today. `missing` names what has no cost, zero included,
 * and a product without a recipe: then cost, profit and margin are partial. Without `packed` it is served at a table.
 */
export function estimateCost(item: MenuItem, items: MenuItem[], stock: readonly CostItem[], choices = standardChoices(item,items), packed = true) {
  const {parts:made,price} = prepare(item,choices,false,items)
  const parts = [...made,...packed ? packagingFor(item,items) : []]
  const missing = new Set<string>()
  let cost = 0
  if (!made.some(p => p.amount)) missing.add("Receita sem ingredientes")
  for (const p of parts) {
    if (!p.amount) continue
    const entry = stockEntry(stock,p)
    if (!entry?.unitCost) missing.add(p.name+" ("+p.unit+")")
    else cost += entry.unitCost*p.amount
  }
  const profit = price-cost
  return { missing:[...missing], price, cost, profit, margin: price ? profit*100/price : null, parts }
}
