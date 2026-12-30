import { db } from "./db.ts"
import { Prisma } from "../generated/prisma/client.ts"
import type { MenuItem } from "../src/catalog.ts"
import { channelItems } from "../src/channelPrices.ts"
import type { MarketDetails } from "../src/marketplace.ts"
import { prepare, type Choices, type Part } from "../src/recipes.ts"
import { requirements } from "../src/stock.ts"
import { share, sumFigures, sumProducts, type IngredientShare, type OrderGroup, type ProductAmounts, type ProductCell, type ProductDetail, type ProductPeriod, type ProductReport } from "../src/analysis.ts"
import { countChoices } from "../src/financial/profitability.ts"
import { currentMenu } from "./menu.ts"
import { commissionOf, rateJoin, uncharged } from "./financial/commission.ts"
import { read, type Pricing } from "./crm/pricing.ts"

type Tx = Prisma.TransactionClient
type Sale = { id: string; source: Row["source"]; type: OrderGroup["type"]; paid: number; refunded: number; courtesy: number; processing: number; unknownFees: number; commission: number; uncharged: boolean; onDelivery: boolean }
type Used = { orderId: string; ingredientId: number; cost: number; uncosted: boolean }
const cents = (value: Prisma.Decimal) => Math.round(value.toNumber() * 100)
const batchSize = 300
export type Range = { from: string; to: string }

const select = {
  id: true, source: true, orderType: true, total: true, menuVersion: true, canceledAt: true,
  delivery: { select: { fee: true } }, pricing: { select: { data: true } }, marketplace: { select: { details: true } },
  lines: { orderBy: { position: "asc" }, select: { id: true, productId: true, name: true, quantity: true, choices: true, parts: true } },
} satisfies Prisma.OrderSelect
type Row = Prisma.OrderGetPayload<{ select: typeof select }>
type Line = Row["lines"][number]

/** Published menus, kept only while the orders being read need them. */
class Menus {
  #tx: Tx
  #items = new Map<number, MenuItem[]>()
  /** The same menus as each channel sold them. */
  #sold = new Map<string, MenuItem[]>()
  #prices = new Map<string, number | null>()
  constructor(tx: Tx) { this.#tx = tx }
  async load(versions: Set<number>) {
    for (const version of this.#items.keys()) if (!versions.has(version)) this.#items.delete(version)
    const missing = [...versions].filter(version => !this.#items.has(version))
    for (const row of await this.#tx.menuRevision.findMany({ where: { version: { in: missing } }, select: { version: true, items: true } }))
      this.#items.set(row.version, row.items as MenuItem[])
    this.#prices.clear()
    this.#sold.clear()
  }
  #in(version: number, source: Row["source"]) {
    const key = version + " " + source, menu = this.#items.get(version)
    const items = this.#sold.get(key) ?? (menu && channelItems(menu, source))
    if (items) this.#sold.set(key, items)
    return items
  }
  /** Unit price in centavos under a published menu, or null when that menu cannot price the line. */
  price(version: number, source: Row["source"], line: Line) {
    const key = JSON.stringify([version, source, line.productId, line.choices])
    const known = this.#prices.get(key)
    if (known !== undefined) return known
    let price: number | null = null
    const items = this.#in(version, source)
    const item = items?.find(item => item.id === line.productId)
    if (items && item) {
      try { price = Math.round(prepare(item, (line.choices ?? {}) as Choices, false, items).price * 100) }
      catch { /* The options no longer match this revision. */ }
    }
    this.#prices.set(key, price)
    return price
  }
}

/**
 * What each line sold for. Lines keep no price, so it is worked out from the menu the order was accepted under
 * and checked against the order total. Null when the lines cannot be told apart.
 */
function lineValues(order: Row, subtotal: number, versions: number[], menus: Menus): { values: number[]; approximate: boolean } | null {
  const { lines, source } = order
  if (!lines.length) return null
  const prices = lines.map(line => {
    for (const version of versions) {
      const price = line.productId ? menus.price(version, source, line) : null
      if (price !== null) return price * line.quantity
    }
    return null
  })
  if (prices.some(price => price === null)) {
    if (new Set(lines.map(productKey)).size > 1) return null
    return { values: share(subtotal, lines.map(line => line.quantity)), approximate: lines.length > 1 }
  }
  const values = prices as number[]
  if (values.reduce((a, b) => a + b, 0) === subtotal) return { values, approximate: false }
  // An addition after a price change keeps the earlier price of the first items. Share out what was really charged.
  return { values: share(subtotal, values), approximate: lines.length > 1 }
}

/** An order with benefits keeps each line's own price and share of the discounts. */
function benefitValues(order: Row, data: Pricing) {
  const rows = order.lines.map(line => data.priced.lines.find(l => l.id === line.id))
  if (rows.some(r => !r)) return null
  return { values: rows.map(r => r!.gross), approximate: false, off: rows.map(r => r!.discount + r!.cashback) }
}

/** iFood sets its own prices and is the only origin of its discounts. Its items match the order lines one by one. */
function marketValues(order: Row, details: MarketDetails) {
  const values = details.items.map(item => item.quantity * (item.unitCents + item.options.reduce((sum, o) => sum + o.quantity * o.unitCents, 0)))
  const exact = values.length === order.lines.length && values.reduce((a, b) => a + b, 0) === details.subtotalCents
  return { values: exact ? values : share(details.subtotalCents, order.lines.map(line => line.quantity)), approximate: !exact,
    discount: details.discounts.reduce((sum, d) => sum + d.cents, 0), fees: details.serviceCents + (details.delivery?.feeCents ?? 0) }
}

const productKey = (line: Pick<Line, "productId" | "name">) => line.productId ?? "name:" + line.name

/**
 * Products of the orders whose payment was completed in the period. Reversed receipts never count.
 * An order belongs whole to the São Paulo day of its last receipt, with its refunds and costs, whenever those happened.
 */
export async function productReport(from: string, to: string, compare: Range | null = null): Promise<ProductReport> {
  return db.$transaction(tx => productReportIn(tx, { from, to }, compare), snapshot)
}
const snapshot = { isolationLevel: "RepeatableRead", timeout: 60_000 } as const

export async function productReportIn(tx: Tx, range: Range, compare: Range | null, sales?: Sales): Promise<ProductReport> {
  const { period } = sales ?? await readSales(tx, range), { items } = await currentMenu(tx), previous = compare && (await readSales(tx, compare)).period
  // By creation, the day the customer first asked for it.
  const first = await tx.$queryRaw<{ id: string; on: string }[]>`SELECT l."productId" AS id, to_char(min(o."createdAt") AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') AS "on"
    FROM "OrderLine" l JOIN "Order" o ON o.id = l."orderId" WHERE l."productId" IS NOT NULL AND o."canceledAt" IS NULL GROUP BY 1`
  const sold = new Set(period.products.filter(row => row.units).map(row => row.id))
  return { ...period, ...sumFigures(period.groups), previous, first: Object.fromEntries(first.map(row => [row.id, row.on])),
    unsold: items.filter(item => item.availability === "active" && !sold.has(item.id)).map(({ id, name, category }) => ({ id, name, category })) }
}

/** One product with every ingredient behind its cost. Reads only the orders that have it, and gives the same row as the report. */
export async function productDetail(id: string, range: Range, compare: Range | null): Promise<ProductDetail | null> {
  return db.$transaction(async tx => {
    const part = async (period: Range) => {
      const { period: { products, cells }, ingredients } = await readSales(tx, period, id), row = products.find(p => p.id === id)
      return { row, found: { from: period.from, to: period.to, amounts: sumProducts(row ? [row] : []), cells: cells.filter(c => c.id === id), ingredients } }
    }
    const now = await part(range), before = compare && await part(compare), item = (await currentMenu(tx)).items.find(i => i.id === id), row = now.row ?? before?.row
    if (!item && !row) return null
    return { id, name: item?.name ?? row!.name, category: item?.category ?? "", ...now.found, previous: before && before.found }
  }, snapshot)
}

/** Rounds each part so that they add up to the rounded total. */
function settled(values: number[]) {
  let before = 0, given = 0
  return values.map(value => { before += value; const part = Math.round(before) - given; given += part; return part })
}
export type Sales = { period: ProductPeriod; ingredients: IngredientShare[]; /** Units of each choice, by product and key of optionMargins. */ picks: Map<string, Map<string, number>> }
type Known = Record<"processing" | "commission", { total: number; unknown: number }>
type Use = Omit<IngredientShare, "id" | "name" | "unit">

/** Sales of a period by product, channel and order type. With `product`, only its orders, and the ingredients of its cost. */
export async function readSales(tx: Tx, { from, to }: Range, product?: string): Promise<Sales> {
  const having = product === undefined ? Prisma.empty : Prisma.sql`AND EXISTS (SELECT FROM "OrderLine" l WHERE l."orderId" = o.id AND ${product.startsWith("name:") ? Prisma.sql`l."productId" IS NULL AND l.name = ${product.slice(5)}` : Prisma.sql`l."productId" = ${product}`})`
  const found = await tx.$queryRaw<(Sale & { complete: boolean; canceled: boolean })[]>`
    WITH bounds AS (
      SELECT ${from}::date::timestamp AT TIME ZONE 'America/Sao_Paulo' AS lo,
        (${to}::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo' AS hi
    ), receipts AS (
      SELECT p."orderId", max(p."paidAt") AS at, sum(p.amount) AS paid,
        sum(coalesce((SELECT sum(c.refund) FROM "OrderCorrection" c WHERE c."paymentId" = p.id), 0)) AS refunded,
        sum(coalesce(p.fee, 0) - coalesce((SELECT sum(c."feeRefund") FROM "OrderCorrection" c WHERE c."paymentId" = p.id), 0)) AS processing,
        count(*) FILTER (WHERE p.fee IS NULL AND p.category NOT IN ('cash', 'customerCredit')) AS unknown
      FROM "Payment" p
      WHERE p."reversedAt" IS NULL AND p."orderId" IN
        (SELECT q."orderId" FROM "Payment" q, bounds WHERE q."reversedAt" IS NULL AND q."paidAt" >= lo AND q."paidAt" < hi)
      GROUP BY p."orderId"
    ), gifts AS (SELECT "orderId", sum(amount) AS amount FROM "Courtesy" WHERE "revokedAt" IS NULL GROUP BY 1)
    SELECT o.id, o.source::text AS source, o."orderType" AS type, round(coalesce(g.amount, 0) * 100)::float8 AS courtesy, round(r.processing * 100)::float8 AS processing, r.unknown::int AS "unknownFees", round(r.paid * 100)::float8 AS paid, round(r.refunded * 100)::float8 AS refunded, r.paid + coalesce(g.amount, 0) >= o.total AS complete,
      o."canceledAt" IS NOT NULL AS canceled, ${commissionOf(Prisma.sql`r.paid`, Prisma.sql`r.refunded`)}::float8 AS commission, ${uncharged(Prisma.sql`r.paid`, Prisma.sql`r.refunded`)} AS uncharged, coalesce(h.delivery, false) AS "onDelivery"
    FROM receipts r JOIN "Order" o ON o.id = r."orderId" LEFT JOIN gifts g ON g."orderId" = o.id LEFT JOIN "Delivery" d ON d."orderId" = o.id ${rateJoin} CROSS JOIN bounds
    WHERE r.at >= lo AND r.at < hi ${having} ORDER BY r.at, o.id`
  type Outside = Pick<OrderGroup, "source" | "type"> & { orders: number; total: number }
  const online = product !== undefined ? [] : await tx.$queryRaw<Outside[]>`
    SELECT source::text AS source, "orderType" AS type, count(*)::int AS orders, round(coalesce(sum(total), 0) * 100)::float8 AS total FROM "Order"
    WHERE "onlinePaid" AND "canceledAt" IS NULL
      AND "createdAt" >= ${from}::date::timestamp AT TIME ZONE 'America/Sao_Paulo'
      AND "createdAt" < (${to}::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo' GROUP BY 1, 2`
  // Given away whole, so without a receipt: outside the products, by the day of the gift.
  const free = product !== undefined ? [] : await tx.$queryRaw<Outside[]>`
    SELECT o.source::text AS source, o."orderType" AS type, count(DISTINCT c."orderId")::int AS orders, round(coalesce(sum(c.amount), 0) * 100)::float8 AS total FROM "Courtesy" c JOIN "Order" o ON o.id = c."orderId"
    WHERE c."revokedAt" IS NULL AND NOT EXISTS (SELECT FROM "Payment" p WHERE p."orderId" = c."orderId" AND p."reversedAt" IS NULL)
      AND c."createdAt" >= ${from}::date::timestamp AT TIME ZONE 'America/Sao_Paulo'
      AND c."createdAt" < (${to}::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo' GROUP BY 1, 2`
  const sales = found.filter(sale => sale.complete)
  const groups = new Map<string, OrderGroup & Known>()
  const groupOf = ({ source, type }: Pick<OrderGroup, "source" | "type">) => {
    const key = source + "|" + type, old = groups.get(key)
    if (old) return old
    const group = { source, type, ...sumFigures([]), processing: { total: 0, unknown: 0 }, commission: { total: 0, unknown: 0 } }
    groups.set(key, group)
    return group
  }
  for (const sale of found) if (!sale.complete && !sale.canceled) groupOf(sale).partial++
  for (const { orders, total, ...place } of online) groupOf(place).online = { orders, total }
  for (const { orders, total, ...place } of free) groupOf(place).free = { orders, total }

  const ingredients = await tx.ingredient.findMany({ select: { id: true, key: true, name: true, unit: true, unitCost: true, mergedIntoId: true } })
  const byId = new Map(ingredients.map(row => [row.id, row]))
  const byKey = new Map(ingredients.map(row => [row.key, row]))
  // Orders keep the ingredient they were sold with. After a merge both names are the same stock row.
  const merged = (id: number) => {
    for (let depth = 0; depth < 10; depth++) { const next = byId.get(id)?.mergedIntoId; if (next == null) break; id = next }
    return id
  }
  const resolve = (ref: string) => {
    const row = ref.startsWith("#") ? byId.get(Number(ref.slice(1))) : byKey.get(ref)
    return row && byId.get(merged(row.id))
  }

  const cells = new Map<string, ProductCell>(), names = new Map<string, string>(), uses = new Map<string, Use & { id: number }>(), picks: Sales["picks"] = new Map()
  const listed = new Map((await currentMenu(tx)).items.map(item => [item.id, item]))
  const menus = new Menus(tx)
  for (let start = 0; start < sales.length; start += batchSize) {
    const batch = sales.slice(start, start + batchSize)
    const ids = batch.map(sale => sale.id)
    const orders = new Map((await tx.order.findMany({ where: { id: { in: ids } }, select })).map(order => [order.id, order]))
    const edits = await tx.$queryRaw<{ orderId: string; version: number }[]>`
      SELECT "orderId", (before->>'menuVersion')::int AS version FROM "OrderCorrection"
      WHERE "orderId" = ANY(${ids}) AND action = 'edit' AND before->>'menuVersion' IS NOT NULL ORDER BY revision DESC`
    const versionsOf = (order: Row) => [...new Set([order.menuVersion, ...edits.filter(edit => edit.orderId === order.id).map(edit => edit.version)])]
      .filter(version => version !== null)
    await menus.load(new Set([...orders.values()].flatMap(versionsOf)))
    const movements = await tx.$queryRaw<Used[]>`
      SELECT "orderId", "ingredientId", sum(-delta * "unitCost" * 100)::float8 AS cost, bool_or("unitCost" = 0) AS uncosted
      FROM "StockMovement" WHERE "orderId" = ANY(${ids}) AND kind IN ('consume', 'return') AND delta <> 0
      GROUP BY 1, 2`
    const usedBy = new Map<string, Used[]>()
    for (const row of movements) usedBy.set(row.orderId, [...usedBy.get(row.orderId) ?? [], row])

    for (const { id, paid, refunded, courtesy, processing, unknownFees, commission, uncharged, onDelivery } of batch) {
      const order = orders.get(id)!, place = { source: order.source, type: order.orderType as OrderGroup["type"] }, report = groupOf(place)
      report.orders++
      report.processing.total += processing
      report.processing.unknown += unknownFees
      report.commission.total += commission
      report.commission.unknown += Number(uncharged)
      const total = cents(order.total)
      const canceled = !!order.canceledAt
      report.received += paid
      report.refunded += refunded
      // An order edited down refunds the items it lost. They are off the order, so only what is missing from the current total counts.
      const reversal = Math.max(0, total - courtesy - (paid - refunded))
      const market = order.marketplace?.details ? marketValues(order, order.marketplace.details as unknown as MarketDetails) : null
      const fees = market ? market.fees : order.delivery ? cents(order.delivery.fee) : 0
      const benefit = !market && order.pricing ? benefitValues(order, read(order.pricing.data)) : null
      const priced = market ?? benefit ?? lineValues(order, total - fees, versionsOf(order), menus)
      if (!priced) {
        report.unpriced.orders++
        report.unpriced.total += total - reversal
        continue
      }
      const { values, approximate } = priced
      // A partial Cortesia comes off the items like a discount, and off the delivery fee once they are free.
      const off = benefit?.off ?? values.map(() => 0)
      const gift = Math.min(courtesy, values.reduce((a, b, i) => a + b - off[i], 0))
      report.fees += fees - (courtesy - gift)
      const discounts = share((market?.discount ?? 0) + gift, values.map((v, i) => v - off[i])).map((d, i) => d + off[i])
      // A refund names no item, so it is shared by value, the fee included.
      const reversals = share(reversal, [...values.map((value, i) => Math.max(0, value - discounts[i])), fees])
      report.fees -= reversals.at(-1)!
      // The part on the delivery fee stays with the order, as the fee does.
      const kept = share(commission, [...values.map((value, i) => Math.max(0, value - discounts[i] - reversals[i])), onDelivery ? Math.max(0, fees - (courtesy - gift) - reversals.at(-1)!) : 0])

      const targets = order.lines.map((line, i) => {
        const key = productKey(line), cell = [key, place.source, place.type].join("|")
        let row = cells.get(cell)
        if (!row) cells.set(cell, row = { id: key, ...place, ...sumProducts([]) })
        // Sales come in payment order, so an archived product keeps its latest name.
        const item = listed.get(key)
        names.set(key, item?.name ?? line.name)
        if (item && !canceled) for (const [choice, count] of countChoices(item, (line.choices ?? {}) as Choices)) {
          const taken = picks.get(key) ?? new Map<string, number>()
          picks.set(key, taken.set(choice, (taken.get(choice) ?? 0) + count * line.quantity))
        }
        row[canceled ? "canceled" : "units"] += line.quantity
        row.gross += values[i]
        row.discounts += discounts[i]
        row.reversals += reversals[i]
        row.commission += kept[i]
        if (uncharged && !canceled) row.unchargedUnits += line.quantity
        if (approximate) row.approximateUnits += line.quantity
        return row
      })
      const note = (line: Line, id: number, use: Use) => {
        if (product === undefined || productKey(line) !== product) return
        const key = id + (use.packaging ? "p" : ""), old = uses.get(key)
        uses.set(key, old ? { ...old, quantity: old.quantity + use.quantity, cost: old.cost + use.cost, estimated: old.estimated + use.estimated, missing: old.missing || use.missing } : { id, ...use })
      }
      report.looseCost += addCosts(order, targets, usedBy.get(id) ?? [], resolve, merged, note)
    }
  }
  // Costs are rounded once for each product. Its channels share that total, so every filter and file adds up to the same figure.
  const byProduct = new Map<string, ProductCell[]>()
  for (const cell of cells.values()) byProduct.set(cell.id, [...byProduct.get(cell.id) ?? [], cell])
  for (const list of byProduct.values()) for (const key of ["recorded", "estimated", "packaging"] as const) settled(list.map(cell => cell[key])).forEach((value, i) => { list[i][key] = value })
  const loose = [...groups.values()]
  settled(loose.map(group => group.looseCost)).forEach((value, i) => { loose[i].looseCost = value })
  const products = [...byProduct].map(([id, list]) => ({ id, name: names.get(id)!, category: listed.get(id)?.category ?? "", ...sumProducts(list) }))
    .sort((a, b) => b.units - a.units || a.name.localeCompare(b.name, "pt-BR"))
  const spent = [...uses.values()].sort((a, b) => b.cost - a.cost), kept = settled(spent.map(use => use.cost - use.estimated)), guesses = settled(spent.map(use => use.estimated))
  return { period: { from, to, products, cells: [...cells.values()], groups: loose }, picks,
    ingredients: spent.map((use, i) => ({ ...use, name: byId.get(use.id)!.name, unit: byId.get(use.id)!.unit, quantity: Math.round(use.quantity * 1000) / 1000, cost: kept[i] + guesses[i], estimated: guesses[i] })) }
}

type Cost = { id: number; unitCost: Prisma.Decimal }
/** Shares the order's stock cost among its lines by recipe quantity. Returns the cost no line accounts for. */
function addCosts(order: Row, targets: ProductAmounts[], used: Used[], resolve: (ref: string) => Cost | undefined, merged: (id: number) => number, note: (line: Line, id: number, use: Use) => void) {
  const recorded = new Map<number, { cost: number; uncosted: boolean }>()
  for (const row of used) {
    const id = merged(row.ingredientId)
    const old = recorded.get(id)
    recorded.set(id, { cost: (old?.cost ?? 0) + row.cost, uncosted: row.uncosted || !!old?.uncosted })
  }
  const needs = order.lines.map(line => {
    const need = new Map<number, number>(), boxes = new Map<number, number>(), parts = Array.isArray(line.parts) ? line.parts as Part[] : []
    let missing = false
    for (const [list, only] of [[need, parts], [boxes, parts.filter(part => part.packaging)]] as const) for (const [ref, amount] of requirements([{ quantity: line.quantity, parts: only }])) {
      const item = resolve(ref)
      if (item) list.set(item.id, (list.get(item.id) ?? 0) + amount)
      else missing = true
    }
    return { need, boxes, missing: missing || !need.size }
  })
  const totals = new Map<number, number>()
  for (const { need } of needs) for (const [id, amount] of need) totals.set(id, (totals.get(id) ?? 0) + amount)
  for (const [i, line] of order.lines.entries()) {
    const row = targets[i]
    let { missing } = needs[i]
    let estimated = false
    for (const [id, amount] of needs[i].need) {
      const own = recorded.get(id)
      // A canceled order that never left the kitchen used nothing.
      if (!own && order.canceledAt) continue
      const kept = own && own.cost !== 0 ? own.cost * amount / totals.get(id)! : 0
      let guess = 0, gap = false
      if (!own || own.uncosted) {
        const now = resolve("#" + id)!.unitCost.toNumber()
        if (now > 0 && !kept) guess = amount / 1000 * now * 100
        else gap = true
      }
      row.recorded += kept
      row.estimated += guess
      if (guess) estimated = true
      if (gap) missing = true
      const box = (needs[i].boxes.get(id) ?? 0) / amount
      row.packaging += (kept + guess) * box
      for (const [part, packaging] of [[1 - box, false], [box, true]] as const) if (part > 0) note(line, id, { packaging, quantity: amount / 1000 * part, cost: (kept + guess) * part, estimated: guess * part, missing: gap })
    }
    if (order.canceledAt) continue
    if (estimated) row.estimatedUnits += line.quantity
    if (missing) row.missingUnits += line.quantity
  }
  return [...recorded].reduce((sum, [id, { cost }]) => totals.has(id) ? sum : sum + cost, 0)
}
