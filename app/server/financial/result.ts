import { Prisma } from "../../generated/prisma/client.ts"
import type { ResultLine } from "../../src/financial/model.ts"
import type { ResultGaps, ResultReport, ResultRow, ResultTotals, Statement } from "../../src/financial/reports.ts"
import { sumDays } from "../../src/finance.ts"
import type { Access } from "../../src/permissions.ts"
import { db } from "../db.ts"
import { financeReport } from "../finance.ts"
import { today, type Tx } from "./common.ts"

export const bounds = (from: string, to: string) => Prisma.sql`bounds AS (SELECT ${from}::date::timestamp AT TIME ZONE 'America/Sao_Paulo' AS lo, (${to}::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo' AS hi)`
type Bucket = { line: ResultLine; id: string; name: string; parent: string | null; cents: number }

/** Bills by competence, minus money given back on the day it returned. Each split keeps the classification it was recorded with. */
async function billLines(tx: Tx, from: string, to: string, sees: boolean, center: string | null) {
  const visible = Prisma.sql`${sees ? Prisma.sql`true` : Prisma.sql`NOT b.restricted`} AND ${center ? Prisma.sql`s."costCenterId" = ${center}` : Prisma.sql`true`}`
  return tx.$queryRaw<Bucket[]>`
    WITH part AS (
      SELECT s.line::text AS line, s."categoryId" AS id, s.amount FROM "BillSplit" s JOIN "Bill" b ON b.id = s."billId"
      WHERE b."canceledAt" IS NULL AND b."competenceOn" BETWEEN ${from}::date AND ${to}::date AND ${visible}
      UNION ALL
      SELECT s.line::text, s."categoryId", -r.amount * s.amount / b.total FROM "BillRefund" r JOIN "Bill" b ON b.id = r."billId" JOIN "BillSplit" s ON s."billId" = b.id
      WHERE r."on" BETWEEN ${from}::date AND ${to}::date AND ${visible}
      UNION ALL
      SELECT s.line::text, s."categoryId", r.amount * s.amount / b.total FROM "BillRefund" r JOIN "FinanceEntry" e ON e."reversesId" = r."entryId" JOIN "Bill" b ON b.id = r."billId" JOIN "BillSplit" s ON s."billId" = b.id
      WHERE e."on" BETWEEN ${from}::date AND ${to}::date AND ${visible}
    )
    SELECT p.line, p.id, c.name, g.name AS parent, round(sum(p.amount) * 100)::float8 AS cents FROM part p JOIN "FinanceCategory" c ON c.id = p.id LEFT JOIN "FinanceCategory" g ON g.id = c."parentId"
    GROUP BY p.line, p.id, c.name, g.name, c.position ORDER BY c.position`
}

export async function statement(from: string, to: string, access: Access, center: string | null, tx: Tx): Promise<Statement> {
  const sees = access["finance.personnel"], bills = await billLines(tx, from, to, sees, center)
  const row = (key: string, label: string, cents: number, link?: ResultRow["link"]): ResultRow => ({ key, label, cents, ...(link ? { link } : {}) })
  const of = (line: ResultLine) => bills.filter(b => b.line === line && b.cents !== 0).map(b => row(b.id, b.name, b.cents, { view: "bills", category: b.id }))
  const total = (rows: ResultRow[]) => rows.reduce((sum, r) => sum + r.cents, 0)
  const group = (key: string, label: string, children: ResultRow[], sign = 1): ResultRow => ({ key, label, cents: sign * total(children), children: children.map(c => ({ ...c, cents: sign * c.cents })) })

  // A cost center has expenses only: sales, stock and fees belong to none.
  const whole = !center
  const days = whole ? (await financeReport(from, to, tx)).days : [], sums = sumDays(days)
  const [sales] = !whole ? [null] : await tx.$queryRaw<{ counter: number; delivery: number; dinein: number; pickup: number; fees: number; orders: number }[]>`
    WITH ${bounds(from, to)}, paid AS (
      SELECT o."orderType" AS type, o.source, p."orderId", p.amount, CASE WHEN o.total > 0 THEN p.amount * least(coalesce(d.fee, 0), o.total) / o.total ELSE 0 END AS fee
      FROM "Payment" p JOIN "Order" o ON o.id = p."orderId" LEFT JOIN "Delivery" d ON d."orderId" = o.id, bounds WHERE p."reversedAt" IS NULL AND p."paidAt" >= lo AND p."paidAt" < hi)
    SELECT round(coalesce(sum(amount - fee) FILTER (WHERE type = 'Pickup' AND source = 'Counter'), 0) * 100)::float8 AS counter, round(coalesce(sum(amount - fee) FILTER (WHERE type = 'Delivery'), 0) * 100)::float8 AS delivery,
      round(coalesce(sum(amount - fee) FILTER (WHERE type = 'Dine in'), 0) * 100)::float8 AS dinein, round(coalesce(sum(amount - fee) FILTER (WHERE type = 'Pickup' AND source <> 'Counter'), 0) * 100)::float8 AS pickup,
      round(coalesce(sum(fee), 0) * 100)::float8 AS fees, count(DISTINCT "orderId")::int AS orders FROM paid`
  // What the parts lose to rounding goes to the products, so the total is exactly the existing report's.
  const parts = sales ? [row("vendas-balcao", "Vendas no balcão", sales.counter, { view: "sales" }), row("vendas-entrega", "Entregas", sales.delivery, { view: "sales" }), row("vendas-local", "Consumo no local", sales.dinein, { view: "sales" }),
    row("vendas-retirada", "Retirada", sales.pickup, { view: "sales" }), row("taxas-entrega", "Taxas de entrega", sales.fees, { view: "sales" })] : []
  const loss = sums.gross - total(parts)
  if (loss && parts.length) parts.reduce((a, b) => b.cents > a.cents ? b : a).cents += loss
  const revenue = [...parts.filter(p => p.cents), ...of("otherRevenue")]
  // A sale refunded later keeps its day here, as its payment does: the refund is the deduction of the day it happened.
  // Value given away in offers: added to the gross and taken out below, so what customers paid stays the net revenue.
  const [given] = !whole ? [null] : await tx.$queryRaw<{ offers: number; rewards: number; cashback: number; staff: number; fees: number }[]>`
    WITH ${bounds(from, to)} SELECT coalesce(sum("itemCents") FILTER (WHERE kind IN ('promotion', 'coupon')), 0)::float8 AS offers, coalesce(sum("itemCents") FILTER (WHERE kind = 'reward'), 0)::float8 AS rewards,
      coalesce(sum("itemCents") FILTER (WHERE kind = 'cashback'), 0)::float8 AS cashback, coalesce(sum("itemCents") FILTER (WHERE kind = 'manual'), 0)::float8 AS staff, coalesce(sum("feeCents"), 0)::float8 AS fees
    FROM "BenefitUse", bounds WHERE "usedAt" >= lo AND "usedAt" < hi`
  const benefits = given ? [row("promocoes", "Promoções e cupons", given.offers), row("recompensas", "Recompensas de fidelidade", given.rewards), row("cashback-usado", "Cashback usado", given.cashback), row("descontos-equipe", "Descontos da equipe", given.staff), row("entregas-desconto", "Descontos na entrega", given.fees)].filter(r => r.cents) : []
  if (benefits.length) revenue.push(row("valor-descontos", "Valor dado em descontos", total(benefits)))
  const deductions = [...benefits, ...(sums.refunds ? [row("devolucoes", "Devoluções e cancelamentos", sums.refunds, { view: "sales" })] : []), ...of("deductions")]

  const [stock] = !whole ? [null] : await tx.$queryRaw<{ adjusted: number; returned: number; consumed: number; waste: number; categorized: { id: string | null; name: string | null; cents: number }[] | null }[]>`
    WITH ${bounds(from, to)}, used AS (
      SELECT i."categoryId" AS id, sum(-m.delta * m."unitCost") AS cost FROM "StockMovement" m JOIN "Ingredient" i ON i.id = m."ingredientId", bounds WHERE m.kind IN ('consume', 'return') AND m."createdAt" >= lo AND m."createdAt" < hi GROUP BY 1)
    SELECT (SELECT round(coalesce(sum(-m.delta * m."unitCost"), 0) * 100)::float8 FROM "StockMovement" m, bounds WHERE m.kind IN ('count', 'add', 'remove') AND m."createdAt" >= lo AND m."createdAt" < hi) AS adjusted,
      (SELECT round(coalesce(sum(-m.delta * m."unitCost" - r.value), 0) * 100)::float8 FROM "SupplierReturn" r JOIN "StockMovement" m ON m.id = r."movementId" WHERE r."on" BETWEEN ${from}::date AND ${to}::date) AS returned,
      (SELECT round(coalesce(sum(cost), 0) * 100)::float8 FROM used) AS consumed,
      (SELECT round(coalesce(sum(-m.delta * m."unitCost"), 0) * 100)::float8 FROM "StockMovement" m, bounds WHERE m.kind IN ('waste', 'spoilage') AND m."createdAt" >= lo AND m."createdAt" < hi) AS waste,
      (SELECT jsonb_agg(jsonb_build_object('id', u.id, 'name', c.name, 'cents', round(u.cost * 100)) ORDER BY c.position) FROM used u LEFT JOIN "FinanceCategory" c ON c.id = u.id) AS categorized`
  const consumed = (stock?.categorized ?? []).filter(c => c.cents).map(c => row("stock:" + (c.id ?? "none"), c.id ? c.name + " consumidos" : "Ingredientes consumidos", c.cents, { view: "cmv" }))
  // Rounded once for the whole period. The daily report rounds each day, so over a month it may differ by a few centavos.
  const gap = (stock?.consumed ?? 0) - total(consumed)
  if (gap && consumed.length) consumed.reduce((a, b) => b.cents > a.cents ? b : a).cents += gap
  const cmv = [...consumed, ...(stock?.waste ? [row("perdas", "Desperdício e perdas", stock.waste, { view: "cmv" })] : []), ...(stock?.adjusted ? [row("ajustes", "Diferenças de contagem e ajustes", stock.adjusted, { view: "cmv" })] : []),
    ...(stock?.returned ? [row("devolucao-custo", "Diferença de preço em devoluções", stock.returned, { view: "cmv" })] : []), ...of("directCost")]

  const [drawer] = !whole ? [null] : await tx.$queryRaw<{ difference: number; shortfall: number; credits: number }[]>`
    WITH ${bounds(from, to)}, due AS (
      SELECT s.id, s.received + coalesce((SELECT sum(a.amount) FROM "SettlementAdjustment" a WHERE a."settlementId" = s.id), 0) AS got, sum(p.amount - coalesce(p.fee, 0) - coalesce(c.back, 0)) AS owed
      FROM "Settlement" s JOIN "SettlementItem" i ON i."settlementId" = s.id JOIN "Payment" p ON p.id = i."paymentId" LEFT JOIN (SELECT "paymentId", sum(refund - coalesce("feeRefund", 0)) AS back FROM "OrderCorrection" WHERE "paymentId" IS NOT NULL GROUP BY 1) c ON c."paymentId" = p.id
      WHERE s."canceledAt" IS NULL AND s."receivedOn" BETWEEN ${from}::date AND ${to}::date GROUP BY s.id)
    SELECT (SELECT round(coalesce(sum(expected - counted), 0) * 100)::float8 FROM "CashShift", bounds WHERE "closedAt" >= lo AND "closedAt" < hi) AS difference,
      (SELECT round(coalesce(sum(owed - got) FILTER (WHERE owed > got), 0) * 100)::float8 FROM due) AS shortfall,
      (SELECT round(coalesce(sum(amount), 0) * 100)::float8 FROM "SupplierCredit" WHERE "returnId" IS NULL AND "paymentId" IS NULL AND "entryId" IS NULL AND "on" BETWEEN ${from}::date AND ${to}::date) AS credits`
  const seesFees = access["payments.fees"] || access["finance.results"] || access["finance.close"]
  const variable = [...(sums.fees && seesFees ? [row("taxas-cartao", "Taxas de pagamento", sums.fees, { view: "deposits" })] : []), ...(drawer?.shortfall ? [row("repasses", "Repasses recebidos a menos", drawer.shortfall, { view: "deposits" })] : []),
    ...(sums.couriers ? [row("motoboys-entrega", "Entregadores por entrega", sums.couriers, { view: "couriers" })] : []), ...of("variable")]
  const fixed = [...of("fixed"), ...(drawer?.difference ? [row("diferencas-caixa", "Diferenças de caixa", drawer.difference, { view: "cash" })] : [])], personnel = of("personnel")

  // Interest, fines and discounts belong to the day of the payment, not to the expense they came with.
  const [paid] = !whole ? [null] : await tx.$queryRaw<{ interest: number; fine: number; discount: number; got: number; given: number }[]>`
    SELECT round(coalesce(sum(p.interest) FILTER (WHERE NOT b.receivable), 0) * 100)::float8 AS interest, round(coalesce(sum(p.fine) FILTER (WHERE NOT b.receivable), 0) * 100)::float8 AS fine,
      round(coalesce(sum(p.discount) FILTER (WHERE NOT b.receivable), 0) * 100)::float8 AS discount, round(coalesce(sum(p.interest + p.fine) FILTER (WHERE b.receivable), 0) * 100)::float8 AS got, round(coalesce(sum(p.discount) FILTER (WHERE b.receivable), 0) * 100)::float8 AS given
    FROM "BillPayment" p JOIN "BillInstallment" i ON i.id = p."installmentId" JOIN "Bill" b ON b.id = i."billId" WHERE p."on" BETWEEN ${from}::date AND ${to}::date AND ${sees ? Prisma.sql`true` : Prisma.sql`NOT b.restricted`}`
  const some = (rows: ResultRow[]) => rows.filter(r => r.cents)
  const financialIncome = [...of("financialIncome"), ...some([row("descontos-obtidos", "Descontos obtidos", paid?.discount ?? 0), row("juros-recebidos", "Juros e multas recebidos", paid?.got ?? 0), row("creditos", "Créditos de fornecedores", drawer?.credits ?? 0)])]
  const financialExpense = [...of("financialExpense"), ...some([row("juros-pagos", "Juros pagos em contas", paid?.interest ?? 0), row("multas-pagas", "Multas pagas em contas", paid?.fine ?? 0), row("descontos-dados", "Descontos concedidos", paid?.given ?? 0)])]

  const t: ResultTotals = { gross: total(revenue), deductions: total(deductions), cmv: total(cmv), variable: total(variable), fixed: total(fixed) + total(personnel), financial: total(financialIncome) - total(financialExpense), orders: sales?.orders ?? 0, net: 0, grossProfit: 0, contribution: 0, operating: 0, result: 0 }
  t.net = t.gross - t.deductions; t.grossProfit = t.net - t.cmv; t.contribution = t.grossProfit - t.variable; t.operating = t.contribution - t.fixed; t.result = t.operating + t.financial

  const [extra] = await tx.$queryRaw<{ estimated: number; unbilled: number; personnel: number; online: number; onlineTotal: number; untracked: number }[]>`
    WITH ${bounds(from, to)} SELECT (SELECT count(*)::int FROM "Bill" b WHERE estimated AND "canceledAt" IS NULL AND "competenceOn" BETWEEN ${from}::date AND ${to}::date AND ${sees ? Prisma.sql`true` : Prisma.sql`NOT b.restricted`}) AS estimated,
      (SELECT count(*)::int FROM "Purchase" p WHERE p.closed AND NOT p.billed AND p.received > 0 AND NOT EXISTS (SELECT FROM "PurchaseOrderLine" l WHERE l."purchaseId" = p.id)) AS unbilled,
      (SELECT count(*)::int FROM "Bill" WHERE restricted AND "canceledAt" IS NULL AND "competenceOn" BETWEEN ${from}::date AND ${to}::date) AS personnel,
      (SELECT count(*)::int FROM "Order", bounds WHERE "onlinePaid" AND "canceledAt" IS NULL AND "createdAt" >= lo AND "createdAt" < hi) AS online,
      (SELECT round(coalesce(sum(total), 0) * 100)::float8 FROM "Order", bounds WHERE "onlinePaid" AND "canceledAt" IS NULL AND "createdAt" >= lo AND "createdAt" < hi) AS "onlineTotal",
      (SELECT count(*)::int FROM "Ingredient" i WHERE NOT tracked AND "archivedAt" IS NULL AND "mergedIntoId" IS NULL) AS untracked`
  const gaps: ResultGaps = { withoutStock: sums.withoutStock, uncosted: sums.uncosted, unrated: sums.unrated, unknownFees: sums.unknownFees, estimatedBills: extra.estimated, unbilled: whole ? extra.unbilled : 0, openPeriod: to >= today(), personnel: !sees && extra.personnel > 0,
    online: { orders: extra.online, total: extra.onlineTotal }, untracked: whole ? extra.untracked : 0 }

  const step = (key: string, label: string, cents: number): ResultRow => ({ key, label, cents })
  const rows = [group("gross", "Receita bruta", revenue), group("deductions", "Deduções", deductions, -1), step("net", "Receita líquida", t.net), group("cmv", "Custo das mercadorias vendidas (CMV)", cmv, -1), step("grossProfit", "Lucro bruto", t.grossProfit),
    group("variable", "Despesas variáveis", variable, -1), step("contribution", "Margem de contribuição", t.contribution), group("fixed", "Despesas fixas e operacionais", fixed, -1), group("personnel", "Pessoal", personnel, -1), step("operating", "Resultado operacional", t.operating),
    group("financialIncome", "Receitas financeiras", financialIncome), group("financialExpense", "Despesas financeiras", financialExpense, -1), step("result", "Resultado gerencial do período", t.result)]
  const [moved] = !whole ? [null] : await tx.$queryRaw<{ contribution: number; withdrawal: number; profit: number; adjustment: number; loan: number }[]>`
    SELECT ${Prisma.join((["contribution", "withdrawal", "profit"] as const).map(k => Prisma.sql`round(coalesce(sum(CASE WHEN "toId" IS NOT NULL THEN amount ELSE -amount END) FILTER (WHERE "ownerKind" = ${k}), 0) * 100)::float8 AS ${Prisma.raw(k)}`))},
      round(coalesce(sum(CASE WHEN "toId" IS NOT NULL THEN amount ELSE -amount END) FILTER (WHERE kind = 'adjustment'), 0) * 100)::float8 AS adjustment, round(coalesce(sum(CASE WHEN "toId" IS NOT NULL THEN amount ELSE -amount END) FILTER (WHERE kind = 'loan'), 0) * 100)::float8 AS loan
    FROM "FinanceEntry" WHERE "releasedAt" IS NULL AND "on" BETWEEN ${from}::date AND ${to}::date`
  const outside = some([...of("stock"), ...of("outside")].map(r => ({ ...r, cents: -r.cents })).concat(moved ? [row("emprestimos-recebidos", "Empréstimos recebidos", moved.loan), row("aportes", "Aportes dos sócios", moved.contribution), row("retiradas", "Retiradas dos sócios", moved.withdrawal),
    row("lucros", "Distribuição de lucros", moved.profit), row("ajustes-saldo", "Ajustes de saldo", moved.adjustment)] : []))
  return { from, to, rows, totals: t, gaps, outside }
}

const snapshot = { isolationLevel: "RepeatableRead", timeout: 60_000 } as const
export const inSnapshot = <T>(work: (tx: Tx) => Promise<T>) => db.$transaction(work, snapshot)
export const resultReport = (from: string, to: string, compare: { from: string; to: string } | null, access: Access, center: string | null): Promise<ResultReport> => inSnapshot(async tx => ({ center,
  current: await statement(from, to, access, center, tx), previous: compare ? await statement(compare.from, compare.to, access, center, tx) : null }))
