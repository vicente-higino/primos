import { Prisma } from "../generated/prisma/client.ts"
import { addDays, forecast, historyDays, nextService, type DayUse, type ForecastView, type Seller, type ServiceCalendar } from "../src/forecast.ts"
import { serviceDate, serviceDayHour } from "../src/orderQueue.ts"
import { ingredientKey, recipeIngredients, type Unit } from "../src/stock.ts"
import { db } from "./db.ts"
import { currentMenu } from "./menu.ts"
import { expiries } from "./stock.ts"
import { serviceDay } from "./orders.ts"

const local = (column: Prisma.Sql) => Prisma.sql`(${column} AT TIME ZONE 'America/Sao_Paulo') - make_interval(hours => ${serviceDayHour})`
const dayOf = (column: Prisma.Sql) => Prisma.sql`to_char(${local(column)}, 'YYYY-MM-DD')`

/** Reads the stock ledger and recent service days. Never writes, and returns no order or customer data. */
export async function stockForecast(now = new Date()): Promise<ForecastView> {
  const today = serviceDate(now.getTime())
  const since = addDays(today, -historyDays)
  const { start: from } = await serviceDay(now, since)
  const { start: midnight } = await serviceDay(now, today)
  return db.$transaction(async tx => {
    const { stockVersion, stockCoverage } = await tx.serviceState.findUniqueOrThrow({ where: { id: 1 } })
    const { items: products } = await currentMenu(tx)
    const rows = await tx.ingredient.findMany({ orderBy: { name: "asc" }, include: { recipe: { select: { ingredientId: true } } } })
    const purchases = await tx.purchase.findMany({ where: { closed: false }, select: { ingredientId: true, quantity: true, received: true } })
    // Who sold it last, among suppliers in use, and otherwise who lists it.
    const sold = await tx.purchase.findMany({ where: { supplier: { active: true } }, distinct: ["ingredientId"], orderBy: { id: "desc" }, select: { ingredientId: true, supplier: true } })
    const offers = await tx.supplierItem.findMany({ where: { supplier: { active: true } }, orderBy: { supplierId: "asc" }, include: { supplier: true } })
    const sellerOf = (id: number): Seller | null => {
      const supplier = sold.find(p => p.ingredientId === id)?.supplier ?? offers.find(o => o.ingredientId === id)?.supplier
      const offer = supplier && offers.find(o => o.ingredientId === id && o.supplierId === supplier.id)
      return supplier ? { id: supplier.id, name: supplier.name, leadDays: supplier.leadDays, pack: offer && offer.perPack.gt(1) ? { unit: offer.unit, size: offer.perPack.toNumber() } : null } : null
    }
    const opened = await tx.$queryRaw<{ id: number; day: string }[]>`
      SELECT i.id, ${dayOf(Prisma.sql`m."createdAt"`)} AS day FROM "Ingredient" i
      CROSS JOIN LATERAL (SELECT "createdAt" FROM "StockMovement" WHERE "ingredientId" = i.id ORDER BY id LIMIT 1) m
      WHERE i.tracked`
    // A return belongs to the day the order consumed it, even when the cancellation came later, and an undone batch to the day it was recorded.
    const moved = await tx.$queryRaw<{ id: number; day: string; used: Prisma.Decimal; lost: Prisma.Decimal; adjusted: Prisma.Decimal }[]>`
      WITH ledger AS (
        SELECT m."ingredientId" AS id, m.kind, m.delta, CASE WHEN m.kind = 'use' THEN coalesce((
          SELECT p."createdAt" FROM "Production" p WHERE p.id = m."productionId"), m."createdAt") WHEN m.kind = 'return' THEN coalesce((
          SELECT max(c."createdAt") FROM "StockMovement" c WHERE c."orderId" = m."orderId" AND c."ingredientId" = m."ingredientId"
            AND c.kind = 'consume' AND c.id < m.id), m."createdAt") ELSE m."createdAt" END AS at
        FROM "StockMovement" m
        WHERE m."createdAt" >= ${from} AND m."createdAt" <= ${now} AND m.kind IN ('consume', 'return', 'use', 'waste', 'spoilage', 'count', 'remove')
      )
      SELECT id, ${dayOf(Prisma.sql`at`)} AS day,
        coalesce(-sum(delta) FILTER (WHERE kind IN ('consume', 'return', 'use')), 0) AS used,
        coalesce(-sum(delta) FILTER (WHERE kind IN ('waste', 'spoilage')), 0) AS lost,
        coalesce(sum(abs(delta)) FILTER (WHERE kind IN ('count', 'remove')), 0) AS adjusted
      FROM ledger WHERE at >= ${from} GROUP BY 1, 2`
    // Days with service, and how long after the day began their last order came in.
    const served = await tx.$queryRaw<{ day: string; last: number }[]>`
      SELECT ${dayOf(Prisma.sql`"createdAt"`)} AS day, extract(epoch FROM max(${local(Prisma.sql`"createdAt"`)})::time)::float8 AS last
      FROM "Order" WHERE "createdAt" >= ${from} AND "createdAt" < ${midnight} AND "canceledAt" IS NULL GROUP BY 1 ORDER BY 1`
    const earlier = await tx.order.findFirst({ where: { createdAt: { lt: from }, canceledAt: null }, select: { id: true } })

    const lasts = served.map(row => row.last).sort((a, b) => a - b)
    const calendar: ServiceCalendar = { today, served: served.map(row => row.day),
      first: earlier ? since : served[0]?.day ?? today,
      over: lasts.length > 0 && (now.getTime() - midnight.getTime()) / 1000 > lasts[Math.floor(lasts.length / 2)] }

    // History recorded under an ingredient that was merged counts for the one that replaced it, always in the same unit.
    const byId = new Map(rows.map(row => [row.id, row]))
    const root = (id: number) => {
      let row = byId.get(id)
      for (let depth = 0; row && row.mergedIntoId !== null && depth < 10; depth++) row = byId.get(row.mergedIntoId)
      return row?.id ?? id
    }
    const days = new Map<number, Record<string, DayUse>>()
    for (const row of moved) {
      const id = root(row.id)
      const own = days.get(id) ?? {}
      const day = own[row.day] ?? { used: 0, lost: 0, adjusted: 0 }
      own[row.day] = { used: day.used + row.used.toNumber(), lost: day.lost + row.lost.toNumber(), adjusted: day.adjusted + row.adjusted.toNumber() }
      days.set(id, own)
    }

    const selling = products.filter(item => item.availability !== "archived")
    const inRecipes = recipeIngredients(selling)
    // What a dough takes is in use while a product uses the dough, through every recipe on the way. The set grows as it is read.
    for (const id of inRecipes) for (const part of byId.get(id)?.recipe ?? []) inRecipes.add(part.ingredientId)
    const untracked = rows.filter(row => !row.tracked && inRecipes.has(row.id))
    const tracked = rows.filter(row => row.tracked && row.mergedIntoId === null)
    const dated = await expiries(tx)
    return {
      version: stockVersion, coverage: stockCoverage, today, next: nextService(calendar),
      items: tracked.map(row => forecast({
        id: row.id, name: row.name, unit: row.unit as Unit, onHand: row.onHand.toNumber(), reserved: row.reserved.toNumber(), minimum: row.minimum.toNumber(),
        incoming: purchases.filter(p => p.ingredientId === row.id).reduce((total, p) => total.plus(p.quantity).minus(p.received), new Prisma.Decimal(0)).toNumber(),
        coverageDays: row.coverageDays, opened: opened.find(o => o.id === row.id)?.day ?? today, days: days.get(row.id) ?? {},
        inRecipes: inRecipes.has(row.id), recipeYield: row.recipeYield?.toNumber() ?? null, supplier: sellerOf(row.id),
        otherUnits: untracked.filter(other => ingredientKey(other.name, "") === ingredientKey(row.name, "")).map(other => other.unit as Unit),
      }, calendar, stockCoverage)),
      expiries: dated.flatMap(e => {
        const item = tracked.find(row => row.id === e.ingredientId)
        return item && item.archivedAt === null ? [{ id: item.id, name: item.name, on: e.on }] : []
      }),
      gaps: { untracked: untracked.map(row => row.name + " (" + row.unit + ")"),
        withoutRecipe: selling.filter(item => !item.components?.length && !recipeIngredients([item]).size).map(item => item.name) },
    }
  }, { isolationLevel: "RepeatableRead" })
}
