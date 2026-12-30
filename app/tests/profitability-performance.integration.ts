import assert from "node:assert/strict"
import test from "node:test"
import { isolated } from "./operations.ts"
import { db } from "../server/db.ts"
import { attentionReport } from "../server/financial/attention.ts"
import { lossReport } from "../server/financial/losses.ts"
import { priceReport } from "../server/financial/prices.ts"
import { inSnapshot } from "../server/financial/result.ts"
import { currentMenu, ensureMenu } from "../server/menu.ts"
import { productDetail, productReport } from "../server/profit.ts"
import { grossContribution, ingredientCost, sumProducts } from "../src/analysis.ts"
import { packagingFor, prepare } from "../src/recipes.ts"
import { standardChoices } from "../src/stock.ts"

// A fictional year on the restaurant's own menu: 36,000 orders of two lines each, with real choices, recipes and packaging, about
// 360,000 stock movements and a purchase of every ingredient each week. Rows go in with plain SQL, since only reading is measured.
const limit = 5000, orders = 36_000
test("product profitability stays quick over a busy year", { skip: !isolated }, async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-22T15:00:00Z") })
  const sql = (text: string, ...values: unknown[]) => db.$executeRawUnsafe(text, ...values)
  try {
    await ensureMenu()
    await sql(`INSERT INTO "ServiceState"(id,"lastNumber",origin) VALUES (1,0,'perf') ON CONFLICT DO NOTHING`)
    await sql(`INSERT INTO "Staff"(login,"roleId","secretHash") VALUES ('perf',1,'x') ON CONFLICT DO NOTHING`)
    await sql(`UPDATE "Ingredient" SET "onHand"=100000, "unitCost"=0.5, tracked=true`)
    const menu = await currentMenu(), sold = menu.items.map((item, n) => { const choices = standardChoices(item, menu.items); return { n, id: item.id, name: item.name, station: item.station, choices, price: prepare(item, choices, false, menu.items).price, parts: [...prepare(item, choices, false, menu.items).parts, ...packagingFor(item, menu.items)] } }), count = sold.length
    await sql(`CREATE TABLE perf_line AS SELECT * FROM jsonb_to_recordset($1::jsonb) AS x(n int, id text, name text, station text, choices jsonb, price numeric, parts jsonb)`, JSON.stringify(sold))
    await sql(`CREATE TABLE perf_part AS SELECT l.n, (p->>'ingredientId')::int AS ingredient, sum((p->>'amount')::numeric) AS amount FROM perf_line l CROSS JOIN LATERAL jsonb_array_elements(l.parts) p WHERE p->>'ingredientId' IS NOT NULL AND (p->>'amount')::numeric > 0 GROUP BY 1, 2`)
    await sql(`INSERT INTO "CashShift"("openedAt","openedBy",opening,"closedAt","closedBy",counted,expected) VALUES ('2026-01-01','perf',0,'2026-12-21','perf',0,0)`)
    await sql(`INSERT INTO "Order"(id,number,source,customer,"orderType",status,"createdAt","promisedAt",total,"menuVersion","updatedAt") SELECT 'p'||g,'P'||g,(ARRAY['Counter','Phone','WhatsApp','Online'])[1+g%4]::"Source",'x',(ARRAY['Pickup','Dine in','Delivery'])[1+g%3],'completed',t,t,a.price+b.price,${menu.version},t FROM (SELECT g,'2026-01-01T14:00Z'::timestamptz+(g/102)*interval '1 day'+(g%102)*interval '5 min' t FROM generate_series(1,${orders}) g) x JOIN perf_line a ON a.n=g%${count} JOIN perf_line b ON b.n=(g*7+3)%${count}`)
    await sql(`INSERT INTO "OrderLine"(id,"orderId",position,"productId",name,quantity,choices,parts,stations) SELECT 'l'||g||'-'||k,'p'||g,k,l.id,l.name,1,l.choices,l.parts,ARRAY[l.station] FROM generate_series(1,${orders}) g, generate_series(1,2) k JOIN perf_line l ON true WHERE l.n=CASE k WHEN 1 THEN g%${count} ELSE (g*7+3)%${count} END`)
    await sql(`INSERT INTO "Payment"("orderId","shiftId",method,category,"methodName",amount,tendered,"paidAt","deviceId","recordedBy") SELECT id,1,'pix','pix','Pix',total,total,"createdAt",'d','perf' FROM "Order"`)
    await sql(`INSERT INTO "StockMovement"("ingredientId","orderId",kind,delta,"reservedDelta",before,"unitCost",reason,"deviceId","createdAt") SELECT p.ingredient,'p'||g,'consume',-sum(p.amount),0,100000,0.4+0.2*g/${orders},'','d',o."createdAt" FROM generate_series(1,${orders}) g JOIN "Order" o ON o.id='p'||g JOIN perf_part p ON p.n=g%${count} OR p.n=(g*7+3)%${count} GROUP BY 1, 2, g, o."createdAt"`)
    await sql(`INSERT INTO "StockMovement"("ingredientId",kind,delta,"reservedDelta",before,"unitCost",reason,"deviceId","createdAt") SELECT (SELECT min(id) FROM "Ingredient")+g%30,'waste',-1,0,100,0.5,(ARRAY['Caiu','Queimou'])[1+g%2],'d','2026-01-01T12:00Z'::timestamptz+g*interval '3 hour' FROM generate_series(1,2800) g`)
    await sql(`INSERT INTO "Supplier"(name,contact) VALUES ('Perf','')`)
    await sql(`INSERT INTO "Purchase"("ingredientId","supplierId",quantity,received,total,reference,actor,closed) SELECT i.id,(SELECT id FROM "Supplier" WHERE name='Perf'),100,100,40+w,'w'||w,'perf',true FROM "Ingredient" i, generate_series(0,49) w`)
    await sql(`INSERT INTO "StockMovement"("ingredientId","purchaseId",kind,delta,"reservedDelta",before,"unitCost",reason,"deviceId","createdAt") SELECT "ingredientId",id,'receipt',100,0,0,0.5,'','d','2026-01-02T12:00Z'::timestamptz+substr(reference,2)::int*interval '7 day' FROM "Purchase"`)
    await sql("ANALYZE")
    const [{ moves }] = await db.$queryRaw<{ moves: number }[]>`SELECT count(*)::int AS moves FROM "StockMovement"`
    t.diagnostic(`${count} products, ${orders} orders, ${moves} movements`)
    const year = { from: "2026-01-01", to: "2026-12-20" }, month = { from: "2026-11-01", to: "2026-11-30" }, october = { from: "2026-10-01", to: "2026-10-31" }, pizza = menu.items.find(i => i.groups.some(g => g.halves))!.id
    const report = await productReport(year.from, year.to), whole = sumProducts(report.products), [raw] = await db.$queryRaw<{ cost: number; paid: number }[]>`SELECT (SELECT sum(-delta * "unitCost") * 100 FROM "StockMovement" WHERE kind = 'consume')::float8 AS cost, (SELECT sum(amount) * 100 FROM "Payment")::float8 AS paid`
    assert.ok(Math.abs(ingredientCost(whole) - raw.cost) < count, "the year adds up to the stock")
    assert.equal(whole.gross, Math.round(raw.paid))
    const detail = (await productDetail(pizza, year, null))!, row = report.products.find(p => p.id === pizza)!
    assert.equal(grossContribution(detail.amounts), grossContribution(row))
    const bytes = JSON.stringify(await productReport(year.from, year.to, year)).length
    t.diagnostic(`a year compared with another: ${Math.round(bytes / 1024)} KB for the screen`)
    const jobs: [string, number, () => Promise<unknown>][] = [["Produtos, mês comparado", 2000, () => productReport(month.from, month.to, october)], ["Produtos, ano", 3 * limit, () => productReport(year.from, year.to)], ["Detalhe, mês comparado", 2000, () => productDetail(pizza, month, october)], ["Detalhe, ano", limit, () => productDetail(pizza, year, null)],
      ["Precisam de atenção", 3000, () => inSnapshot(attentionReport)], ["Preços, mês", 2000, () => inSnapshot(tx => priceReport(tx, month.from, month.to))], ["Preços, ano", 2000, () => inSnapshot(tx => priceReport(tx, year.from, year.to))], ["Perdas, ano", 2000, () => inSnapshot(tx => lossReport(tx, year.from, year.to, year))]]
    for (const [name, most, work] of jobs) {
      const times: number[] = []
      for (let i = 0; i < 2; i++) { const start = performance.now(); await work(); times.push(Math.round(performance.now() - start)) }
      t.diagnostic(name + ": " + times.join(" / ") + " ms")
      assert.ok(Math.min(...times) < most, name + " took " + times.join(", ") + " ms")
    }
  } finally { await db.$disconnect() }
})
