import type { BillSeries } from "../../generated/prisma/client.ts"
import { addMonths, adjusted, monthStart, occurrence, type BillInput, type Rule, type SeriesView } from "../../src/financial/model.ts"
import { addDays } from "../../src/payments.ts"
import { money } from "../../src/ticketLabels.ts"
import { db } from "../db.ts"
import { br, by, check, date, dayOf, record, systemOperator, today, type Operator, type Tx } from "./common.ts"
import { createBill } from "./bills.ts"

type Template = Omit<BillInput, "issuedOn" | "competenceOn" | "installments">
export type SeriesInput = { bill: BillInput; rule: Rule; competenceBack: number }

/** Enough ahead for a yearly projection without thousands of rows for daily commitments. */
const ahead = { day: 95, week: 190, month: 400, year: 800 } as const
const ruleOf = (row: BillSeries): Rule => ({ frequency: row.frequency, interval: row.interval, startsOn: dayOf(row.startsOn), endsOn: row.endsOn && dayOf(row.endsOn), count: row.count, adjust: row.adjust, firstNumber: row.firstNumber })

function check1(rule: Rule) {
  check(Number.isInteger(rule.interval) && rule.interval >= 1 && rule.interval <= 366, "Confira o intervalo.")
  check(rule.count === null || (rule.count >= 1 && rule.count <= 600), "Use de 1 a 600 repetições.")
  check(!rule.endsOn || rule.endsOn >= rule.startsOn, "O fim deve ser depois do início.")
}

/** Writes the occurrences missing up to the horizon. Safe to run at any time and twice: each number exists once. */
async function extend(tx: Tx, who: Operator, id: number, now = today()) {
  await tx.$queryRaw`SELECT id FROM "BillSeries" WHERE id = ${id} FOR UPDATE`
  const series = await tx.billSeries.findUniqueOrThrow({ where: { id } })
  if (series.endedAt) return 0
  const existing = new Set((await tx.bill.findMany({ where: { seriesId: id, occurrence: { gte: series.firstNumber } }, select: { occurrence: true } })).map(b => b.occurrence))
  const rule = ruleOf(series), template = series.template as unknown as Template, limit = addDays(now, ahead[rule.frequency])
  let created = 0
  for (let number = series.firstNumber; ; number++) {
    const day = occurrence(rule, number)
    if (!day || day > limit) return created
    if (existing.has(number)) continue
    const dueOn = adjusted(day, rule.adjust), competenceOn = series.competenceBack ? monthStart(addMonths(day, -series.competenceBack)) : day
    // The month may have been closed while this computer was off. Then the commitment belongs to the present.
    const closed = await tx.financeClosing.count({ where: { month: date(monthStart(competenceOn)), reopenedAt: null } })
    await createBill(tx, who, { ...template, estimated: series.estimated, issuedOn: day < now ? day : now, competenceOn: closed ? now : competenceOn, installments: [{ dueOn, cents: template.splits.reduce((sum, s) => sum + s.cents, 0) }] }, { seriesId: id, occurrence: number })
    created++
  }
}

export async function createSeries(tx: Tx, who: Operator, { bill, rule, competenceBack }: SeriesInput) {
  check1(rule)
  const { issuedOn: _i, competenceOn: _c, installments: _p, ...template } = bill
  const row = await tx.billSeries.create({ data: { ...by(who), template, frequency: rule.frequency, interval: rule.interval, startsOn: date(rule.startsOn), endsOn: rule.endsOn ? date(rule.endsOn) : null, count: rule.count, adjust: rule.adjust,
    estimated: bill.estimated, competenceBack } })
  await extend(tx, who, row.id)
  const restricted = !!await tx.bill.count({ where: { seriesId: row.id, restricted: true } })
  await record(tx, who, "Recorrência criada", "R" + row.id + " · " + bill.description, money(bill.splits.reduce((s, x) => s + x.cents, 0) / 100) + " · a partir de " + br(rule.startsOn), restricted)
  return row.id
}

/** Projections nobody touched. Anything paid, changed, canceled or with a document stays. */
const untouched = (seriesId: number, from: number) => ({ seriesId, occurrence: { gte: from }, customized: false, canceledAt: null, installments: { every: { payments: { none: {} }, scheduledOn: null } }, files: { none: {} }, refunds: { none: {} } })

async function locked(tx: Tx, who: Operator, id: number, version: number) {
  await tx.$queryRaw`SELECT id FROM "BillSeries" WHERE id = ${id} FOR UPDATE`
  const series = await tx.billSeries.findUnique({ where: { id } })
  check(series && !series.endedAt && series.version === version, "A recorrência mudou. Confira e tente novamente.")
  check(who.access["finance.personnel"] || !await tx.bill.count({ where: { seriesId: id, restricted: true } }), "Sua função não permite ver despesas com pessoal.")
  return series
}
/** Occurrence a change starts at: the one chosen, or the next one not due yet. */
async function start(tx: Tx, id: number, from: number | null) {
  if (from !== null) return from
  const next = await tx.bill.findFirst({ where: { seriesId: id, installments: { some: { dueOn: { gte: date(today()) } } } }, orderBy: { occurrence: "asc" }, select: { occurrence: true } })
  const last = await tx.bill.findFirst({ where: { seriesId: id }, orderBy: { occurrence: "desc" }, select: { occurrence: true } })
  return next?.occurrence ?? (last?.occurrence ?? 0) + 1
}

export async function changeSeries(tx: Tx, who: Operator, input: SeriesInput & { id: number; version: number; from: number | null }) {
  const series = await locked(tx, who, input.id, input.version), { rule, bill } = input
  check1(rule)
  const number = await start(tx, series.id, input.from)
  const { issuedOn: _i, competenceOn: _c, installments: _p, ...template } = bill
  const { count } = await tx.bill.deleteMany({ where: untouched(series.id, number) })
  await tx.billSeries.update({ where: { id: series.id }, data: { template, frequency: rule.frequency, interval: rule.interval, startsOn: date(rule.startsOn), firstNumber: number, endsOn: rule.endsOn ? date(rule.endsOn) : null,
    count: rule.count, adjust: rule.adjust, estimated: bill.estimated, competenceBack: input.competenceBack, version: { increment: 1 } } })
  await extend(tx, who, series.id)
  await record(tx, who, "Recorrência alterada", "R" + series.id + " · " + bill.description, `a partir da ocorrência ${number} · ${count} previsões refeitas`, !!await tx.bill.count({ where: { seriesId: series.id, restricted: true } }))
}

export async function endSeries(tx: Tx, who: Operator, id: number, version: number, from: number | null) {
  await locked(tx, who, id, version)
  const restricted = !!await tx.bill.count({ where: { seriesId: id, restricted: true } })
  const { count } = await tx.bill.deleteMany({ where: untouched(id, await start(tx, id, from)) })
  await tx.billSeries.update({ where: { id }, data: { endedAt: new Date(), version: { increment: 1 } } })
  await record(tx, who, "Recorrência encerrada", "R" + id, count + " previsões retiradas", restricted)
}

export async function seriesList(who: Operator): Promise<SeriesView[]> {
  const rows = await db.billSeries.findMany({ orderBy: { id: "desc" }, include: { bills: { where: { canceledAt: null, installments: { some: { dueOn: { gte: date(today()) } } } }, orderBy: { occurrence: "asc" }, take: 1, include: { splits: true, installments: true, supplier: true, courier: true } } } })
  const hidden = new Set((await db.bill.findMany({ where: { restricted: true, seriesId: { not: null } }, distinct: ["seriesId"], select: { seriesId: true } })).map(b => b.seriesId))
  const suppliers = new Map((await db.supplier.findMany({ select: { id: true, name: true } })).map(s => [s.id, s.name]))
  const categories = new Map((await db.financeCategory.findMany({ select: { id: true, name: true } })).map(c => [c.id, c.name]))
  return rows.filter(r => who.access["finance.personnel"] || !hidden.has(r.id)).map(r => {
    const t = r.template as unknown as BillInput, next = r.bills[0]
    return { id: r.id, version: r.version, description: t.description, party: (t.supplierId && suppliers.get(t.supplierId)) || t.party, total: t.splits.reduce((sum, s) => sum + s.cents, 0), category: t.splits.map(s => categories.get(s.categoryId)).join(", "),
      rule: ruleOf(r), estimated: r.estimated, ended: !!r.endedAt, next: r.endedAt || !next ? null : dayOf(next.installments[0].dueOn), template: t }
  })
}

let extendedOn = ""
/** Once a day, on the first use: a computer that was off catches up without missing or repeating a commitment. */
export async function extendAll(force = false) {
  const now = today()
  if (extendedOn === now && !force) return
  for (const { id, actor, deviceId } of await db.billSeries.findMany({ where: { endedAt: null }, select: { id: true, actor: true, deviceId: true } })) {
    try { await db.$transaction(tx => extend(tx, systemOperator({ actor, deviceId }), id, now), { timeout: 30_000 }) }
    catch (error) { console.error("Recurring bill not extended:", id, error instanceof Error ? error.message : error) }
  }
  extendedOn = now
}
