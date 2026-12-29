import { db } from "./db.ts"
import type { Prisma } from "../generated/prisma/client.ts"
import type { MenuItem } from "../src/catalog.ts"
import { channelItems } from "../src/channelPrices.ts"
import type { MarketDetails } from "../src/marketplace.ts"
import { prepare, type Choices, type Part } from "../src/recipes.ts"
import { requirements } from "../src/stock.ts"
import { share, type ProductReport, type ProductSales } from "../src/analysis.ts"
import { currentMenu } from "./menu.ts"
import { read, type Pricing } from "./crm/pricing.ts"

type Tx = Prisma.TransactionClient
type Sale = { id: string; paid: number; refunded: number; courtesy: number; processing: number; unknownFees: number }
type Used = { orderId: string; ingredientId: number; cost: number; uncosted: boolean }
const cents = (value: Prisma.Decimal) => Math.round(value.toNumber() * 100)
const batchSize = 300

const select = {
  id: true, source: true, total: true, menuVersion: true, canceledAt: true,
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
export async function productReport(from: string, to: string): Promise<ProductReport> {
  return db.$transaction(tx => build(from, to, tx), { isolationLevel: "RepeatableRead", timeout: 60_000 })
}

async function build(from: string, to: string, tx: Tx): Promise<ProductReport> {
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
    SELECT o.id, round(coalesce(g.amount, 0) * 100)::float8 AS courtesy, round(r.processing * 100)::float8 AS processing, r.unknown::int AS "unknownFees", round(r.paid * 100)::float8 AS paid, round(r.refunded * 100)::float8 AS refunded, r.paid + coalesce(g.amount, 0) >= o.total AS complete,
      o."canceledAt" IS NOT NULL AS canceled
    FROM receipts r JOIN "Order" o ON o.id = r."orderId" LEFT JOIN gifts g ON g."orderId" = o.id, bounds
    WHERE r.at >= lo AND r.at < hi ORDER BY r.at, o.id`
  const [online] = await tx.$queryRaw<{ orders: number; total: number }[]>`
    SELECT count(*)::int AS orders, round(coalesce(sum(total), 0) * 100)::float8 AS total FROM "Order"
    WHERE "onlinePaid" AND "canceledAt" IS NULL
      AND "createdAt" >= ${from}::date::timestamp AT TIME ZONE 'America/Sao_Paulo'
      AND "createdAt" < (${to}::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo'`
  // Given away whole, so without a receipt: outside the products, by the day of the gift.
  const [free] = await tx.$queryRaw<{ orders: number; total: number }[]>`
    SELECT count(DISTINCT c."orderId")::int AS orders, round(coalesce(sum(c.amount), 0) * 100)::float8 AS total FROM "Courtesy" c
    WHERE c."revokedAt" IS NULL AND NOT EXISTS (SELECT FROM "Payment" p WHERE p."orderId" = c."orderId" AND p."reversedAt" IS NULL)
      AND c."createdAt" >= ${from}::date::timestamp AT TIME ZONE 'America/Sao_Paulo'
      AND c."createdAt" < (${to}::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo'`
  const sales = found.filter(sale => sale.complete)
  const report: ProductReport = { from, to, products: [], orders: sales.length, received: 0, refunded: 0, fees: 0,
    unpriced: { orders: 0, total: 0 }, looseCost: 0, partial: found.filter(sale => !sale.complete && !sale.canceled).length, online, free,
    processing: { total: sales.reduce((sum, sale) => sum + sale.processing, 0), unknown: sales.reduce((sum, sale) => sum + sale.unknownFees, 0) } }

  const ingredients = await tx.ingredient.findMany({ select: { id: true, key: true, unitCost: true, mergedIntoId: true } })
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

  const rows = new Map<string, ProductSales>()
  const names = new Map((await currentMenu(tx)).items.map(item => [item.id, item.name]))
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

    for (const { id, paid, refunded, courtesy } of batch) {
      const order = orders.get(id)!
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

      const targets = order.lines.map((line, i) => {
        const key = productKey(line)
        let row = rows.get(key)
        if (!row) rows.set(key, row = { id: key, name: line.name, units: 0, canceled: 0, gross: 0, discounts: 0, reversals: 0,
          recorded: 0, estimated: 0, estimatedUnits: 0, missingUnits: 0, approximateUnits: 0 })
        // Sales come in payment order, so an archived product keeps its latest name.
        row.name = names.get(key) ?? line.name
        row[canceled ? "canceled" : "units"] += line.quantity
        row.gross += values[i]
        row.discounts += discounts[i]
        row.reversals += reversals[i]
        if (approximate) row.approximateUnits += line.quantity
        return row
      })
      report.looseCost += addCosts(order, targets, usedBy.get(id) ?? [], resolve, merged)
    }
  }
  report.looseCost = Math.round(report.looseCost)
  report.products = [...rows.values()].map(row => ({ ...row, recorded: Math.round(row.recorded), estimated: Math.round(row.estimated) }))
    .sort((a, b) => b.units - a.units || a.name.localeCompare(b.name, "pt-BR"))
  return report
}

type Cost = { id: number; unitCost: Prisma.Decimal }
/** Shares the order's stock cost among its lines by recipe quantity. Returns the cost no line accounts for. */
function addCosts(order: Row, targets: ProductSales[], used: Used[], resolve: (ref: string) => Cost | undefined, merged: (id: number) => number) {
  const recorded = new Map<number, { cost: number; uncosted: boolean }>()
  for (const row of used) {
    const id = merged(row.ingredientId)
    const old = recorded.get(id)
    recorded.set(id, { cost: (old?.cost ?? 0) + row.cost, uncosted: row.uncosted || !!old?.uncosted })
  }
  const needs = order.lines.map(line => {
    const need = new Map<number, number>()
    let missing = false
    for (const [ref, amount] of requirements([{ quantity: line.quantity, parts: Array.isArray(line.parts) ? line.parts as Part[] : [] }])) {
      const item = resolve(ref)
      if (item) need.set(item.id, (need.get(item.id) ?? 0) + amount)
      else missing = true
    }
    return { need, missing: missing || !need.size }
  })
  const totals = new Map<number, number>()
  for (const { need } of needs) for (const [id, amount] of need) totals.set(id, (totals.get(id) ?? 0) + amount)
  for (const [i, line] of order.lines.entries()) {
    const row = targets[i]
    let { missing } = needs[i]
    let estimated = false
    for (const [id, amount] of needs[i].need) {
      const own = recorded.get(id)
      if (own && own.cost !== 0) row.recorded += own.cost * amount / totals.get(id)!
      if (own && !own.uncosted) continue
      // A canceled order that never left the kitchen used nothing.
      if (!own && order.canceledAt) continue
      const now = resolve("#" + id)!.unitCost.toNumber()
      if (now > 0 && !(own && own.cost !== 0)) {
        row.estimated += amount / 1000 * now * 100
        estimated = true
      } else missing = true
    }
    if (order.canceledAt) continue
    if (estimated) row.estimatedUnits += line.quantity
    if (missing) row.missingUnits += line.quantity
  }
  return [...recorded].reduce((sum, [id, { cost }]) => totals.has(id) ? sum : sum + cost, 0)
}
