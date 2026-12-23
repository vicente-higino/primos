import assert from "node:assert/strict"
import test from "node:test"
import { isolated } from "./operations.ts"
import { db } from "../server/db.ts"
import { ensureMenu } from "../server/menu.ts"
import { inSnapshot, resultReport } from "../server/financial/result.ts"
import { accountsView } from "../server/financial/setup.ts"
import { cashFlow } from "../server/financial/cashflow.ts"
import { cmvReport } from "../server/financial/cmv.ts"
import { marginReport } from "../server/financial/margins.ts"
import { movementPage } from "../server/financial/movements.ts"
import { installmentPage } from "../server/financial/bills.ts"
import { overview, closingView } from "../server/financial/overview.ts"
import { reconcileView } from "../server/financial/reconcile.ts"
import { forecastReport } from "../server/financial/planning.ts"
import { systemOperator } from "../server/financial/common.ts"

// A fictional year: 36,000 orders with payments, 144,000 stock movements, 12,000 deliveries and 6,000 paid bills. The rows
// go in with plain SQL, since only reading is measured. The clock stands at the end of that year.
const limit = 5000
test("the main financial reports stay quick over a busy year", { skip: !isolated }, async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-22T15:00:00Z") })
  try {
    await ensureMenu()
    await db.$executeRawUnsafe(`INSERT INTO "ServiceState"(id,"lastNumber",origin) VALUES (1,0,'perf') ON CONFLICT DO NOTHING`)
    await db.$executeRawUnsafe(`INSERT INTO "Staff"(login,"roleId","secretHash") VALUES ('perf',1,'x') ON CONFLICT DO NOTHING`)
    await db.$executeRawUnsafe(`UPDATE "PaymentAccount" SET "openingOn"='2026-01-01' WHERE id='drawer'`)
    await db.$executeRawUnsafe(`INSERT INTO "PaymentAccount"(id,name,kind,position,opening,"openingOn") VALUES ('bank','Banco','checking',1,1000,'2026-01-01')`)
    await db.$executeRawUnsafe(`INSERT INTO "CashShift"("openedAt","openedBy",opening,"closedAt","closedBy",counted,expected) SELECT d+interval '13h','perf',100,d+interval '26h','perf',100,100 FROM generate_series('2026-01-01'::timestamptz,'2026-12-20','1 day') d`)
    await db.$executeRawUnsafe(`INSERT INTO "Ingredient"(name,key,unit,"onHand",minimum,"unitCost",tracked) SELECT 'Ing '||g,'un:ing '||g,'un',100000,0,0.5,true FROM generate_series(1,60) g`)
    await db.$executeRawUnsafe(`INSERT INTO "Order"(id,number,source,customer,"orderType",status,"createdAt","promisedAt",total,"updatedAt") SELECT 'p'||g,'P'||g,(ARRAY['Counter','Phone','WhatsApp','Kiosk'])[1+g%4]::"Source",'x',(ARRAY['Pickup','Dine in','Delivery'])[1+g%3],'completed',t,t,45.5,t FROM (SELECT g,'2026-01-01T14:00Z'::timestamptz+(g/102)*interval '1 day'+(g%102)*interval '5 min' t FROM generate_series(1,36000) g) x`)
    await db.$executeRawUnsafe(`INSERT INTO "OrderLine"(id,"orderId",position,name,quantity,parts,stations) SELECT 'l'||g||'-'||n,'p'||g,n,'Item '||(g+n)%40,1,jsonb_build_array(jsonb_build_object('ingredientId',1+(g+n)%60,'amount',1,'station','Grill','name','Ing','unit','un')),ARRAY['Grill'] FROM generate_series(1,36000) g, generate_series(1,2) n`)
    await db.$executeRawUnsafe(`INSERT INTO "Payment"("orderId","shiftId",method,category,"methodName","accountId",fee,net,"settlesOn",amount,tendered,"paidAt","deviceId","recordedBy") SELECT 'p'||g,least(1+g/102,354),m,m::"PaymentCategory",m,CASE WHEN m<>'cash' THEN 'bank' END,CASE m WHEN 'pix' THEN NULL WHEN 'cash' THEN 0 ELSE 1 END,CASE m WHEN 'pix' THEN NULL WHEN 'cash' THEN 45.5 ELSE 44.5 END,CASE WHEN m='credit' THEN (o."createdAt"+interval '30 day')::date END,45.5,45.5,o."createdAt",'d','perf' FROM (SELECT g,(ARRAY['cash','pix','credit'])[1+g%3] m FROM generate_series(1,36000) g) x JOIN "Order" o ON o.id='p'||g`)
    await db.$executeRawUnsafe(`INSERT INTO "StockMovement"("ingredientId","orderId",kind,delta,"reservedDelta",before,"unitCost",reason,"deviceId","createdAt") SELECT (SELECT min(id) FROM "Ingredient")+(g+n)%60,'p'||g,'consume',-1,0,100000,0.5,'','d',o."createdAt" FROM generate_series(1,36000) g CROSS JOIN generate_series(1,4) n JOIN "Order" o ON o.id='p'||g`)
    await db.$executeRawUnsafe(`INSERT INTO "Courier"(name) VALUES ('m')`)
    await db.$executeRawUnsafe(`INSERT INTO "Delivery"("orderId",phone,address,reference,fee,arrival,collection,state,"courierId","courierPay") SELECT id,'x','x','',5,"createdAt",'prepaid','delivered',1,6 FROM "Order" WHERE "orderType"='Delivery'`)
    await db.$executeRawUnsafe(`INSERT INTO "DeliveryEvent"("orderId","courierId",state,actor,"deviceId","createdAt") SELECT id,1,'delivered','x','d',"createdAt" FROM "Order" WHERE "orderType"='Delivery'`)
    await db.$executeRawUnsafe(`INSERT INTO "FinanceEntry"(kind,"on",amount,"fromId",description,actor,"deviceId") SELECT 'bill','2026-01-01'::date+g%354,50,'bank','Conta '||g,'x','d' FROM generate_series(1,6000) g`)
    await db.$executeRawUnsafe(`INSERT INTO "Bill"(description,"issuedOn","competenceOn",total,actor,"deviceId") SELECT 'Conta '||g,'2026-01-01'::date+g%354,'2026-01-01'::date+g%354,50,'x','d' FROM generate_series(1,6000) g`)
    await db.$executeRawUnsafe(`INSERT INTO "BillSplit"("billId",position,"categoryId",amount,"categoryName",line,"cashClass",fixed) SELECT id,0,'limpeza',50,'Limpeza','fixed','operating',true FROM "Bill"`)
    await db.$executeRawUnsafe(`INSERT INTO "BillInstallment"("billId",number,"dueOn",amount) SELECT id,1,"competenceOn",50 FROM "Bill"`)
    await db.$executeRawUnsafe(`INSERT INTO "BillPayment"("installmentId","on",settled,"entryId",actor,"deviceId") SELECT i.id,i."dueOn",50,i.id,'x','d' FROM "BillInstallment" i`)
    await db.$executeRawUnsafe('ANALYZE')
    const who = systemOperator({ actor: "perf", deviceId: "d" }), a = who.access, [from, to] = ["2026-01-01", "2026-12-20"], [mf, mt] = ["2026-11-01", "2026-11-30"]
    const jobs: [string, () => Promise<unknown>][] = [["Resumo", () => overview(who)], ["Contas", accountsView], ["Movimentações, ano", () => movementPage({ from, to }, true)], ["Contas a pagar", () => installmentPage({ receivable: false, view: "all" }, true)], ["DRE, mês comparado", () => resultReport(mf, mt, { from: "2026-10-01", to: "2026-10-31" }, a, null)], ["DRE, ano", () => resultReport(from, to, null, a, null)],
      ["CMV, mês", () => inSnapshot(tx => cmvReport(mf, mt, a, tx))], ["CMV, ano", () => inSnapshot(tx => cmvReport(from, to, a, tx))], ["Rentabilidade, mês", () => inSnapshot(tx => marginReport(mf, mt, null, "source", tx))], ["Rentabilidade, ano", () => inSnapshot(tx => marginReport(from, to, null, "area", tx))], ["Fluxo, 30 dias", () => inSnapshot(tx => cashFlow("2026-12-22", "2027-01-21", {}, tx))], ["Fluxo, ano", () => inSnapshot(tx => cashFlow(from, "2026-12-31", {}, tx))],
      ["Conciliação", () => reconcileView("bank", who)], ["Projeções", () => inSnapshot(tx => forecastReport("2027-01-21", a, tx))], ["Fechamento", () => closingView(mf, who)]]
    for (const [name, work] of jobs) {
      const times: number[] = []
      for (let i = 0; i < 3; i++) { const start = performance.now(); await work(); times.push(Math.round(performance.now() - start)) }
      t.diagnostic(name + ": " + times.join(" / ") + " ms")
      assert.ok(Math.min(...times) < limit, name + " took " + times.join(", ") + " ms")
    }
  } finally { await db.$disconnect() }
})
