import writeExcelFile from "write-excel-file/node"
import { afterCommission, changeOf, channelRows, grossContribution, ingredientCost, lowMargin, margin, netSales, perUnit, scopedProducts, type ProductAmounts, type ProductPeriod, type ProductSales, type ProductScope } from "../../src/analysis.ts"
import { toCsv } from "../../src/csv.ts"
import { billStates, movementKinds, monthEnd, monthName, monthStart, resultLines } from "../../src/financial/model.ts"
import { dimensions, reportNames, targetKinds, type Dimension, type ReportCell, type ReportColumn, type ReportName, type ReportTable, type ResultRow } from "../../src/financial/reports.ts"
import { dateLabel, financialDate } from "../../src/finance.ts"
import type { Access, Permission } from "../../src/permissions.ts"
import { estimateCost } from "../../src/stock.ts"
import { recipeRows } from "../../src/financial/profitability.ts"
import { sourceLabels, typeLabels } from "../../src/ticketLabels.ts"
import { db } from "../db.ts"
import { creditAccounts } from "../payments/credit.ts"
import { allReceivables } from "../payments/receivables.ts"
import { currentMenu } from "../menu.ts"
import { productReport } from "../profit.ts"
import { check, date, dayOf, today, units, type Operator } from "./common.ts"
import { installmentPage, type BillFilter } from "./bills.ts"
import { cashFlow } from "./cashflow.ts"
import { cmvReport } from "./cmv.ts"
import { lossReport } from "./losses.ts"
import { costItems, priceReport } from "./prices.ts"
import { marginReport } from "./margins.ts"
import { movementPage } from "./movements.ts"
import { budget } from "./planning.ts"
import { reconciliations } from "./reconcile.ts"
import { inSnapshot, resultReport } from "./result.ts"

/** What each report shows, so exporting never reveals more than the screens do. */
export const reportNeeds: Record<ReportName, Permission[]> = { expenses: ["finance.view"], income: ["finance.view"], payable: ["finance.view"], receivable: ["finance.view"], statement: ["finance.balances"], flow: ["finance.view", "finance.balances"], result: ["finance.results"], cmv: ["finance.costs"], purchases: ["finance.purchases"],
  fees: ["payments.fees"], reconciliation: ["finance.reconcile"], credit: ["credit.view"], margins: ["finance.results"], products: ["finance.results", "finance.costs"], lowMargin: ["finance.results", "finance.costs"], channels: ["finance.results", "finance.costs"], composition: ["finance.costs"], prices: ["finance.costs"], affected: ["finance.costs"], losses: ["finance.costs"], budget: ["finance.budgets"], adjustments: ["finance.balances"], closing: ["finance.close"] }
export const allowedReport = (access: Access, name: ReportName) => access["finance.export"] && reportNeeds[name].every(p => access[p])

const col = (title: string, type: ReportColumn["type"] = "text"): ReportColumn => ({ title, type })
const max = 50_000
type Built = { columns: ReportColumn[]; rows: ReportCell[][]; notes?: string[]; sum?: number[]; filters?: string[] }
/** Choices of the product screens, so a file has the rows that were on screen. */
export type Narrowed = ProductScope & { compare?: { from: string; to: string } }
const tenth = (value: number | null | undefined) => value == null ? null : Math.round(value * 1000) / 10
const productColumns = [col("Produto"), col("Categoria"), col("Quantidade", "number"), col("Vendas brutas", "money"), col("Descontos", "money"), col("Devoluções", "money"), col("Vendas líquidas", "money"), col("Ingredientes", "money"), col("Embalagens", "money"), col("Custo estimado, dentro dos anteriores", "money"), col("Contribuição bruta", "money"),
  col("Margem %", "percent"), col("Preço médio", "money"), col("Custo médio", "money"), col("Contribuição por unidade", "money"), col("Mudança da margem (p.p.)", "percent"), col("Unidades com custo estimado", "number"), col("Unidades sem custo completo", "number"), col("Comissão do iFood", "money"), col("Contribuição após comissão", "money")]
function productRow(p: ProductSales, before: ProductSales | undefined): ReportCell[] {
  const unit = perUnit(p), cents = (value: number | null | undefined) => value == null ? null : Math.round(value)
  return [p.name, p.category, p.units, p.gross, p.discounts, p.reversals, netSales(p), ingredientCost(p) - p.packaging, p.packaging, p.estimated, grossContribution(p), tenth(margin(p)), cents(unit?.price), cents(unit?.cost), cents(unit?.contribution), tenth(changeOf(p, before)?.margin), p.estimatedUnits, p.missingUnits, ...commissionCells(p)]
}
/** Blank while the commission of these sales is unknown. */
const commissionCells = (p: ProductAmounts) => p.unchargedUnits ? [null, null] : [p.commission, afterCommission(p)]
const scopeNotes = ["Contribuição bruta: vendas líquidas menos ingredientes e embalagens. Não é lucro líquido: taxas, comissões, entregadores, equipe, aluguel e impostos ficam de fora.", "Pedidos pela data do último pagamento. Descontos e devoluções são divididos pelo valor dos itens. Taxas de entrega ficam no pedido.",
  "Custo registrado na data do consumo. O estimado usa o custo de hoje, porque a venda não tem o dela. Sem custo completo, a margem fica em branco e a contribuição é o máximo possível.", "Comissão do iFood estimada pela porcentagem cadastrada no Financeiro, sobre as vendas líquidas. Em branco: vendas sem comissão cadastrada."]
async function products(from: string, to: string, { compare, ...scope }: Narrowed, keep: (row: ProductSales) => boolean = () => true): Promise<Built> {
  const report = await productReport(from, to, compare ?? null), before = new Map(report.previous ? scopedProducts(report.previous as ProductPeriod, scope).map(row => [row.id, row]) : [])
  const filters = [scope.source && "Canal: " + sourceLabels[scope.source], scope.type && "Tipo: " + typeLabels[scope.type], scope.category && "Categoria: " + scope.category, compare && `Comparado com ${dateLabel(compare.from)} a ${dateLabel(compare.to)}`].filter(f => typeof f === "string")
  return { columns: productColumns, rows: scopedProducts(report, scope).filter(keep).map(p => productRow(p, before.get(p.id))), sum: [2, 3, 4, 5, 6, 7, 8, 9, 10, 16, 17, 18], filters,
    notes: [...scopeNotes, ...(report.unpriced.orders ? [`${report.unpriced.orders} pedidos sem preço por produto ficaram de fora: ${br(report.unpriced.total)}.`] : []), ...(report.online.orders ? [`${report.online.orders} pedidos pagos no iFood ficaram de fora: ${br(report.online.total)}.`] : [])] }
}

const build: Record<ReportName, (from: string, to: string, who: Operator, by: Dimension, account?: string, narrowed?: Narrowed) => Promise<Built>> = {
  async expenses(from, to, who) { return bySplit(from, to, who, false) },
  async income(from, to, who) {
    const built = await bySplit(from, to, who, true)
    const rows = await db.payment.findMany({ where: { reversedAt: null, orderId: { not: null }, paidAt: { gte: new Date(from + "T00:00:00-03:00"), lt: new Date(Date.parse(to + "T00:00:00-03:00") + 86_400_000) } }, select: { paidAt: true, amount: true, methodName: true, order: { select: { source: true } } } })
    const days = new Map<string, number>()
    for (const r of rows) { const key = new Date(r.paidAt.getTime() - 3 * 3_600_000).toISOString().slice(0, 10) + "|" + sourceLabels[r.order!.source] + "|" + r.methodName; days.set(key, (days.get(key) ?? 0) + units(r.amount)) }
    return { ...built, rows: [...[...days].sort().map(([key, cents]) => { const [day, source, method] = key.split("|"); return [day, "Vendas · " + source, method, "Vendas", "", "", cents] }), ...built.rows], notes: ["Vendas pela data do pagamento, antes das devoluções. Fiado entra na venda, não quando é pago."] }
  },
  payable: (_f, _t, who) => open({ receivable: false, view: "open" }, who),
  async receivable(_f, _t, who) {
    const own = await open({ receivable: true, view: "open" }, who), deposits = await allReceivables({})
    return { ...own, rows: [...own.rows, ...deposits.map(r => [r.settlesOn, "Repasse · " + r.name + (r.order ? " · #" + r.order : ""), r.account ?? "Sem conta", "Repasses", r.settlesOn < today() ? "Vencida" : "Pendente", r.gross - r.refunded, 0, r.net])], notes: ["Repasses: o valor em aberto já desconta a taxa da operadora."] }
  },
  async statement(from, to, who, _by, account) {
    const { rows } = await movementPage({ from, to, account }, who.access["finance.personnel"], max)
    return { columns: [col("Data", "date"), col("Conta"), col("Tipo"), col("Descrição"), col("Entrada", "money"), col("Saída", "money"), col("Conciliado")], rows: rows.reverse().map(m => [m.on, m.account, movementKinds[m.kind], m.description, m.amount > 0 ? m.amount : null, m.amount < 0 ? -m.amount : null, m.reconciled ? "Sim" : "Não"]), sum: [4, 5] }
  },
  async flow(from, to, who, _by, account) {
    const flow = await inSnapshot(tx => cashFlow(from, to, { account }, tx, who.access["finance.personnel"]))
    return { columns: [col("Data", "date"), col("Entradas confirmadas", "money"), col("Saídas confirmadas", "money"), col("Entradas previstas", "money"), col("Saídas previstas", "money"), col("Saldo", "money")], rows: flow.days.map(d => [d.day, d.in, d.out, d.expectedIn, d.expectedOut, d.balance]), sum: [1, 2, 3, 4],
      notes: ["Saldo inicial de " + br(flow.opening) + ".", ...(flow.started ? ["Saldos iniciais informados no período: " + br(flow.started) + "."] : []), "Transferências entre contas do consolidado não aparecem.", "Previsto é compromisso registrado. Vendas futuras não entram.", ...(flow.missingAccounts ? [flow.missingAccounts + " contas sem saldo inicial ficaram de fora."] : [])] }
  },
  async result(from, to, who) {
    const { current } = await resultReport(from, to, null, who.access, null), { net } = current.totals
    const rows = (r: ResultRow, depth: number): ReportCell[][] => [["  ".repeat(depth) + r.label, r.cents, net > 0 ? Math.round(r.cents / net * 1000) / 10 : null], ...(r.children ?? []).flatMap(c => rows(c, depth + 1))]
    return { columns: [col("Linha"), col("Valor", "money"), col("% da receita líquida", "percent")], rows: [...current.rows.flatMap(r => rows(r, 0)), ...(current.outside.length ? [["Fora do resultado", null, null], ...current.outside.flatMap(r => rows(r, 1))] : [])], notes: gapNotes(current.gaps) }
  },
  async cmv(from, to, who) {
    const r = await inSnapshot(tx => cmvReport(from, to, who.access, tx)), t = r.totals
    return { columns: [col("Ingrediente"), col("Categoria"), col("Estoque inicial", "money"), col("Compras", "money"), col("Produção", "money"), col("Consumo", "money"), col("Perdas", "money"), col("Ajustes", "money"), col("Estoque final", "money")], rows: r.ingredients.map(i => [i.name, i.category, i.opening, i.purchases, i.produced, i.consumed, i.waste, i.adjustments, i.closing]), sum: [2, 3, 4, 5, 6, 7, 8],
      notes: [`CMV pelas receitas ${br(t.consumed)}. CMV pelo estoque ${br(t.actual)}.`, `Devoluções a fornecedores ${br(t.returns)}. Reavaliação de custos ${br(t.revaluation)}.`, "Estoque pelo custo médio ponderado.", ...gapNotes(r.gaps)] }
  },
  async purchases(from, to) {
    const rows = await db.stockMovement.findMany({ where: { kind: "receipt", createdAt: { gte: new Date(from + "T00:00:00-03:00"), lt: new Date(Date.parse(to + "T00:00:00-03:00") + 86_400_000) } }, orderBy: { id: "asc" }, include: { ingredient: true, purchase: { include: { supplier: true } } } })
    return { columns: [col("Data", "date"), col("Fornecedor"), col("Ingrediente"), col("Quantidade", "number"), col("Unidade"), col("Valor", "money"), col("Referência")], rows: rows.flatMap(m => m.purchase ? [[dayOf(new Date(m.createdAt.getTime() - 3 * 3_600_000)), m.purchase.supplier.name, m.ingredient.name, m.delta.toNumber(), m.ingredient.unit, Math.round(m.purchase.total.times(100).times(m.delta).div(m.purchase.quantity).toNumber()), m.reason || m.purchase.reference]] : []), sum: [5] }
  },
  async fees(from, to) {
    const rows = await db.payment.findMany({ where: { reversedAt: null, category: { notIn: ["cash", "customerCredit"] }, paidAt: { gte: new Date(from + "T00:00:00-03:00"), lt: new Date(Date.parse(to + "T00:00:00-03:00") + 86_400_000) } }, include: { order: { select: { number: true } }, refunds: { select: { feeRefund: true } } }, orderBy: { id: "asc" } })
    return { columns: [col("Data", "date"), col("Pedido"), col("Forma"), col("Maquininha"), col("Bruto", "money"), col("Taxa", "money"), col("Líquido", "money"), col("Previsto para", "date")], rows: rows.map(p => { const back = p.refunds.reduce((sum, r) => sum + units(r.feeRefund), 0); return [dayOf(new Date(p.paidAt.getTime() - 3 * 3_600_000)), p.order?.number ?? "Fiado", p.methodName, p.terminalName, units(p.amount), p.fee && units(p.fee) - back, p.net && units(p.net), p.settlesOn && dayOf(p.settlesOn)] }), sum: [4, 5, 6], notes: ["Taxa em branco: nenhuma taxa cadastrada no dia do recebimento."] }
  },
  async reconciliation(from, to, who, _by, account) {
    const { rows } = await reconciliations(account, 0, who.access["finance.personnel"], { from, to })
    return { columns: [col("Data", "date"), col("Conta"), col("Responsável"), col("Extrato", "money"), col("Primos", "money"), col("Diferença", "money"), col("Observação"), col("Situação")], rows: rows.map(r => [financialDate(Date.parse(r.at)), r.account, r.actor, r.lines.reduce((s, l) => s + l.amount, 0), r.movements.reduce((s, m) => s + m.amount, 0), r.difference, r.note, r.undone ? "Desfeita · " + r.undone.reason : r.broken ? "Registro mudou" : "Válida"]) }
  },
  async credit() {
    const rows = await creditAccounts()
    return { columns: [col("Cliente"), col("Dívida", "money"), col("Vencido", "money"), col("Próximo vencimento", "date"), col("Limite", "money"), col("Situação")], rows: rows.map(r => [r.name, r.balance, r.overdue, r.nextDue, r.limit, r.blocked ? "Bloqueado" : "Ativo"]), sum: [1, 2], notes: ["Posição de hoje."] }
  },
  async margins(from, to, _who, by) {
    const r = await inSnapshot(tx => marginReport(from, to, null, by, tx))
    return { columns: [col(dimensions[by]), col("Pedidos", "number"), col("Vendas", "money"), col("Devoluções", "money"), col("Ingredientes", "money"), col("Taxas", "money"), col("Entregadores", "money"), col("Comissão do iFood", "money"), col("Contribuição", "money"), col("Contribuição %", "percent"), col("Pedidos sem custo completo", "number")],
      rows: r.rows.map(m => [m.name, m.orders, m.gross, m.refunds, m.ingredients, m.fees, m.couriers, m.commission, m.contribution, m.gross - m.refunds > 0 ? Math.round(m.contribution / (m.gross - m.refunds) * 1000) / 10 : null, m.missing]), sum: [1, 2, 3, 4, 5, 6, 7, 8, 10], notes: ["Despesas fixas não são rateadas entre pedidos.", ...(r.total.uncharged ? [`${r.total.uncharged} pedidos do iFood sem comissão cadastrada: a contribuição deles é maior do que a real.`] : []), ...(r.more ? ["Só as 500 primeiras linhas."] : [])] }
  },
  products: (from, to, _who, _by, _account, narrowed = {}) => products(from, to, narrowed),
  async lowMargin(from, to, _who, _by, _account, narrowed = {}) {
    const built = await products(from, to, narrowed, row => { const share = margin(row); return grossContribution(row) < 0 || share !== null && share < lowMargin })
    return { ...built, rows: built.rows.sort((a, b) => Number(a[11] ?? -1e9) - Number(b[11] ?? -1e9)), notes: [`Margem abaixo de ${lowMargin * 100}% ou prejuízo. Produtos sem custo completo só entram com prejuízo certo.`, ...scopeNotes] }
  },
  async channels(from, to, _who, _by, _account, narrowed = {}) {
    const report = await productReport(from, to), { source: _s, compare: _c, ...scope } = narrowed, whole = !scope.category && !scope.product
    return { columns: [col("Canal"), col("Pedidos", "number"), col("Unidades", "number"), col("Vendas brutas", "money"), col("Descontos", "money"), col("Devoluções", "money"), col("Vendas líquidas", "money"), col("Ingredientes", "money"), col("Embalagens", "money"), col("Contribuição bruta", "money"), col("Margem dos produtos com custo completo %", "percent"), col("Preço médio", "money"), col("Taxas de pagamento conhecidas", "money"), col("Recebimentos sem taxa cadastrada", "number"), col("Unidades sem custo completo", "number"), col("Comissão do iFood", "money"), col("Contribuição após comissão", "money")],
      rows: channelRows(report, scope).map(({ source, amounts: a, known, figures: f }) => [sourceLabels[source], f.orders, a.units, a.gross, a.discounts, a.reversals, netSales(a), ingredientCost(a) - a.packaging, a.packaging, grossContribution(a), tenth(known.margin), a.units ? Math.round(netSales(a) / a.units) : null, whole ? f.processing?.total ?? null : null, whole ? f.processing?.unknown ?? null : null, a.missingUnits, ...commissionCells(a)]),
      sum: [1, 2, 3, 4, 5, 6, 7, 8, 9, 12, 13, 14, 15], notes: [...scopeNotes, "Taxas de pagamento são do pedido e ficam fora da contribuição."] }
  },
  async composition(from, to) {
    const { stock, items } = await inSnapshot(async tx => ({ ...await costItems(tx), items: (await currentMenu(tx)).items }))
    const rows = items.filter(i => i.availability !== "archived").flatMap(item => {
      try {
        const { parts, price, cost, missing } = estimateCost(item, items, stock)
        return recipeRows(parts, stock).map((r): ReportCell[] => [item.name, r.name, r.packaging ? "Embalagem" : "Ingrediente", r.quantity, r.unit, r.unitCost, r.unitCost === null ? null : Math.round(r.unitCost * r.quantity * 1e4) / 1e4, r.unitCost === null || missing.length || !cost ? null : tenth(r.unitCost * r.quantity / cost), Math.round(price * 100), missing.length ? null : Math.round(cost * 100)])
      } catch { return [] }
    })
    return { columns: [col("Produto"), col("Ingrediente"), col("Tipo"), col("Quantidade", "number"), col("Unidade"), col("Custo por unidade de medida (R$)", "number"), col("Custo no produto (R$)", "number"), col("% do custo", "percent"), col("Preço normal", "money"), col("Custo total", "money")], rows,
      notes: [`Receita e custo médio de hoje, com as opções comuns e a embalagem. Não depende do período escolhido (${dateLabel(from)} a ${dateLabel(to)}).`, "Em branco: ingrediente sem custo cadastrado."] }
  },
  async prices(from, to) {
    const r = await inSnapshot(tx => priceReport(tx, from, to))
    return { columns: [col("Ingrediente"), col("Unidade"), col("Preço anterior (R$)", "number"), col("Data anterior", "date"), col("Fornecedor anterior"), col("Último preço (R$)", "number"), col("Data", "date"), col("Fornecedor"), col("Mudança %", "percent"), col("Custo médio do estoque (R$)", "number"), col("Produtos afetados", "number"), col("Impacto estimado por mês", "money")],
      rows: r.ingredients.map(i => [i.name + (i.made ? " · feito aqui" : ""), i.unit, exact(i.previous?.price), i.previous?.on ?? null, i.previous?.supplier ?? "", exact(i.latest.price), i.latest.on, i.latest.supplier, tenth(i.change), exact(i.average), i.made ? null : i.products.length, i.made || i.change === null ? null : i.monthly]), sum: [11], notes: priceNotes(r) }
  },
  async affected(from, to) {
    const r = await inSnapshot(tx => priceReport(tx, from, to))
    return { columns: [col("Produto"), col("Ingrediente"), col("Mudança do preço %", "percent"), col("Impacto por unidade na receita comum (R$)", "number"), col("Unidades em 30 dias", "number"), col("Impacto estimado por mês", "money")],
      rows: r.ingredients.filter(i => i.change).flatMap(i => i.products.map((p): ReportCell[] => [p.name, i.name, tenth(i.change), exact(p.perUnit), p.units, p.monthly])).sort((a, b) => String(a[0]).localeCompare(String(b[0]), "pt-BR")), sum: [5], notes: [...priceNotes(r), "Impacto por unidade em branco: o ingrediente só entra em alguma opção ou adicional."] }
  },
  async losses(from, to, _who, _by, _account, { compare } = {}) {
    const r = await inSnapshot(tx => lossReport(tx, from, to, compare ?? { from, to }))
    return { columns: [col("Ingrediente"), col("Situação"), col("Quantidade", "number"), col("Unidade"), col("Valor", "money"), col("Registros", "number")], rows: [...r.ingredients.filter(i => i.count).map((i): ReportCell[] => [i.name, "Perda registrada", i.quantity, i.unit, i.cents, i.count]), ...r.differences.map((i): ReportCell[] => [i.name, "Contagem e ajustes", i.quantity, i.unit, i.cents, i.count])], sum: [4],
      notes: ["Pelo custo médio na data. Contagens e ajustes não são perdas registradas: positivo faltou, negativo sobrou.", ...(r.uncosted ? [`${r.uncosted} perdas de ingredientes sem custo cadastrado.`] : [])] }
  },
  async budget(from, _to, who) {
    const { rows, month } = await inSnapshot(tx => budget(monthStart(from), who.access, tx))
    return { columns: [col("Meta"), col("Tipo"), col("Planejado", "money"), col("Realizado", "money"), col("Diferença", "money"), col("Mês anterior", "money")], rows: rows.filter(r => r.kind !== "cmvPercent").map(r => [r.name, targetKinds[r.kind], r.planned, r.actual, r.actual === null ? null : r.actual - r.planned, r.previous]),
      notes: [monthName(month), ...rows.filter(r => r.kind === "cmvPercent").map(r => `CMV máximo ${r.planned / 100}%, realizado ${r.actual === null ? "sem dados" : r.actual / 100 + "%"}.`)] }
  },
  async adjustments(from, to, who) {
    const rows = await db.financeEntry.findMany({ where: { on: { gte: date(from), lte: date(to) }, OR: [{ kind: "adjustment" }, { reversesId: { not: null } }, { releasedAt: { not: null } }] }, orderBy: { id: "asc" }, include: { from: true, to: true } }), sees = who.access["finance.personnel"]
    return { columns: [col("Data", "date"), col("Conta"), col("Descrição"), col("Motivo"), col("Valor", "money"), col("Responsável")], rows: rows.filter(r => sees || !r.restricted).map(r => [dayOf(r.on), [r.from?.name, r.to?.name].filter(Boolean).join(" → "), r.releasedAt ? "Classificação desfeita · " + r.description : r.description, r.releaseReason ?? r.note, r.kind === "transfer" ? units(r.amount) : r.toId ? units(r.amount) : -units(r.amount), r.actor]) }
  },
  async closing(from, to) {
    const rows = await db.financeClosing.findMany({ where: { month: { gte: date(monthStart(from)), lte: date(monthEnd(to)) } }, orderBy: { id: "asc" } })
    const t = (row: typeof rows[number], key: string) => (row.totals as Record<string, number>)[key]
    return { columns: [col("Mês"), col("Responsável"), col("Fechado em", "date"), ...["Receita líquida", "CMV", "Contribuição", "Fixas e pessoal", "Resultado", "Saldo em contas", "A pagar", "Estoque"].map(n => col(n, "money")), col("Avisos", "number"), col("Situação")],
      rows: rows.map(r => [dayOf(r.month).slice(0, 7).split("-").reverse().join("/"), r.actor, dayOf(r.createdAt), t(r, "net"), t(r, "cmv"), t(r, "contribution"), t(r, "fixed"), t(r, "result"), t(r, "funds"), t(r, "payable"), t(r, "stock"), (r.warnings as unknown[]).length, r.reopenedAt ? "Reaberto · " + r.reopenReason : "Fechado"]), notes: ["Valores como estavam no fechamento."] }
  },
}
/** Centavos with fractions as reais, with enough places for a gram. */
const exact = (cents: number | null | undefined) => cents == null ? null : Math.round(cents * 1e4) / 1e6
const priceNotes = (r: Awaited<ReturnType<typeof priceReport>>) => [`Estimativa: a diferença de preço vezes o que os pedidos de ${dateLabel(r.window.from)} a ${dateLabel(r.window.to)} usaram, com as receitas de preparo de hoje.`, "Preço anterior: a última compra antes do período ou, sem ela, a primeira dentro dele. Inclui frete e desconto do pedido de compra. Compras devolvidas por inteiro ficam de fora.", "O preço da compra não é o custo médio do estoque, que mistura várias compras."]
const br = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\u00a0/g, " ")
const gapNotes = (g: Partial<import("../../src/financial/reports.ts").ResultGaps>) => [g.openPeriod && "O período ainda não terminou.", g.withoutStock && `${g.withoutStock} pedidos sem consumo no estoque.`, g.uncosted && `${g.uncosted} movimentos de estoque sem custo.`, g.unrated && `${g.unrated} entregas sem valor de entregador.`, g.unknownFees && `${g.unknownFees} recebimentos sem taxa cadastrada.`,
  g.estimatedBills && `${g.estimatedBills} contas com valor estimado.`, g.unbilled && `${g.unbilled} compras sem conta a pagar.`, g.untracked && `${g.untracked} ingredientes sem controle de estoque.`, g.personnel && "Despesas com pessoal não incluídas: sem permissão."].filter(n => typeof n === "string")

async function bySplit(from: string, to: string, who: Operator, receivable: boolean): Promise<Built> {
  const rows = await db.bill.findMany({ where: { receivable, canceledAt: null, competenceOn: { gte: date(from), lte: date(to) }, ...(who.access["finance.personnel"] ? {} : { restricted: false }) }, orderBy: [{ competenceOn: "asc" }, { id: "asc" }], take: max, include: { supplier: true, customer: true, courier: true, splits: { orderBy: { position: "asc" }, include: { costCenter: true } } } })
  return { columns: [col("Competência", "date"), col("Descrição"), col(receivable ? "Pagador ou forma" : "Beneficiário"), col("Categoria"), col("Centro de custo"), col("Classificação"), col("Valor", "money")], rows: rows.flatMap(b => b.splits.map(s => [dayOf(b.competenceOn), b.description, b.supplier?.name ?? b.customer?.name ?? b.courier?.name ?? b.party, s.categoryName, s.costCenter?.name ?? "", resultLines[s.line], units(s.amount)])), sum: [6],
    notes: receivable ? [] : ["Por competência, pagas ou não.", "Taxas, entregadores por entrega e consumo do estoque são calculados no DRE e não estão aqui."] }
}
async function open(filter: BillFilter, who: Operator): Promise<Built> {
  const { rows, hidden } = await installmentPage(filter, who.access["finance.personnel"], max)
  return { columns: [col("Vencimento", "date"), col("Descrição"), col(filter.receivable ? "Pagador" : "Beneficiário"), col("Categoria"), col("Situação"), col("Valor", "money"), col("Já pago", "money"), col("Em aberto", "money")], rows: rows.map(r => [r.dueOn, r.description + (r.count > 1 ? ` ${r.number}/${r.count}` : ""), r.party, r.category, billStates[r.state], r.amount, r.settled, r.amount - r.settled]), sum: [5, 6, 7],
    notes: ["Posição de hoje.", ...(hidden ? ["Despesas com pessoal não incluídas: sem permissão."] : [])] }
}

export async function reportTable(name: ReportName, from: string, to: string, who: Operator, by: Dimension = "source", account?: string, narrowed?: Narrowed): Promise<ReportTable> {
  check(allowedReport(who.access, name), "Sua função não permite exportar este relatório.")
  const { columns, rows, notes = [], sum = [], filters: chosen = [] } = await build[name](from, to, who, by, account, narrowed)
  const filters = [...chosen, name === "margins" && "Por " + dimensions[by].toLowerCase(), account && "Conta: " + ((await db.paymentAccount.findUnique({ where: { id: account } }))?.name ?? account)].filter(f => typeof f === "string")
  const total = (i: number) => rows.reduce((a, r) => a + (typeof r[i] === "number" ? r[i] : 0), 0)
  return { name, title: reportNames[name], from, to, generatedAt: new Date().toISOString(), filters, columns, rows, notes, totals: sum.length ? columns.map((_, i) => sum.includes(i) ? total(i) : i === 0 ? "Total" : null) : null }
}

/** Period, filters and notes go in the file too, so a sheet read later still says what it is. */
export async function reportFile(table: ReportTable, format: "csv" | "xlsx"): Promise<Buffer> {
  const about = [["Primos · " + table.title], [`Período: ${dateLabel(table.from)} a ${dateLabel(table.to)}`], ["Gerado em: " + new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).format(new Date(table.generatedAt)).replace(",", "")], ...table.filters.map(f => [f])]
  const notes = [...table.notes, "Relatório gerencial, sem valor contábil ou fiscal."].map(n => [n]), body = [...table.rows, ...(table.totals ? [table.totals] : [])]
  const shown = (value: ReportCell, type: ReportColumn["type"]) => value === null ? "" : type === "money" && typeof value === "number" ? value / 100 : type === "date" && typeof value === "string" && /^\d{4}-/.test(value) ? dateLabel(value) : value
  if (format === "csv") return Buffer.from(toCsv([...about, [], table.columns.map(c => c.title), ...body.map(r => r.map((v, i) => shown(v, table.columns[i].type))), [], ...notes]))
  // Text cells are typed as text, so a name that starts with = never runs.
  const cell = (value: ReportCell, type: ReportColumn["type"], bold = false) => { const v = shown(value, type); return v === "" ? null : typeof v === "number" ? { value: v, type: Number, format: type === "money" ? "#,##0.00" : type === "percent" ? "0.0" : "#,##0.###", ...(bold ? { fontWeight: "bold" as const } : {}) } : { value: v, type: String, format: "@", ...(bold ? { fontWeight: "bold" as const } : {}) } }
  const line = (text: string, bold = false) => [cell(text, "text", bold)]
  const data = [...about.map((r, i) => line(r[0], i === 0)), [], table.columns.map(c => cell(c.title, "text", true)), ...table.rows.map(r => r.map((v, i) => cell(v, table.columns[i].type))), ...(table.totals ? [table.totals.map((v, i) => cell(v, table.columns[i].type, true))] : []), [], ...notes.map(n => line(n[0]))]
  return await writeExcelFile(data as never, { sheet: "Relatório", columns: table.columns.map(c => ({ width: c.type === "text" ? 32 : 18 })) } as never).toBuffer() as Buffer
}
