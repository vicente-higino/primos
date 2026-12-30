import { grossContribution, knownMargin, netSales, sumProducts, verdict } from "../../src/analysis.ts"
import { attention, attentionRules, mayUse, type AttentionReport } from "../../src/financial/profitability.ts"
import { addDays } from "../../src/payments.ts"
import { currentMenu } from "../menu.ts"
import { productReportIn, readSales } from "../profit.ts"
import { rateOn } from "../../src/financial/reports.ts"
import { commissionRates } from "./commission.ts"
import { settings, today, type Tx } from "./common.ts"
import { costItems, priceReport, staleCosts } from "./prices.ts"

/** The last 30 days, today included, against the 30 before, with today's prices and costs beside them. Reads only. */
export async function attentionReport(tx: Tx): Promise<AttentionReport> {
  const to = today(), from = addDays(to, -(attentionRules.days - 1)), before = { from: addDays(from, -attentionRules.days), to: addDays(from, -1) }
  const sales = await readSales(tx, { from, to }), report = await productReportIn(tx, { from, to }, before, sales), { items } = await currentMenu(tx), { stock } = await costItems(tx), prices = await priceReport(tx, from, to), { costRise } = await settings(tx)
  const used = new Set(items.filter(item => item.availability !== "archived").flatMap(item => [...mayUse(item, items, stock)]))
  const alerts = attention({ products: report.products, cells: report.cells, before: report.previous!.products, first: report.first, period: { from, to }, picks: sales.picks, menu: items, stock, prices: prices.ingredients, costRise, commission: rateOn(await commissionRates(tx), to)?.percent, stale: await staleCosts(tx, used) })
  const total = sumProducts(report.products), { margin: old } = knownMargin(report.previous!.products), { margin: now, share } = knownMargin(report.products), count = (kind: string) => alerts.find(a => a.kind === kind)?.items.length ?? 0
  const top = alerts.flatMap(a => a.items.map(i => ({ name: i.name, cents: i.cents ?? 0, kind: a.kind }))).sort((a, b) => b.cents - a.cents)[0]
  return { from, to, before, alerts, totals: { contribution: grossContribution(total), net: netSales(total), margin: now, share, change: now === null || old === null ? null : now - old, missing: total.missingUnits },
    counts: { low: report.products.filter(row => row.units && verdict(row) === "low").length, loss: count("loss"), ingredients: prices.ingredients.filter(row => row.relevant && row.change! > 0).length, gaps: count("gaps") }, top: top?.cents ? top : null }
}
