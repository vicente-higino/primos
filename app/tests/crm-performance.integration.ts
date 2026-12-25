import assert from "node:assert/strict"
import test from "node:test"
import { card, cashback, crm, points, promotion, reward, today, when } from "./crm-tools.ts"
import { isolated } from "./operations.ts"
import { db } from "../server/db.ts"
import { findByPhone, findCustomers } from "../server/customers.ts"
import { couponPage } from "../server/crm/coupons.ts"
import { customerStats, timeline } from "../server/crm/history.ts"
import { insights, overview, results, rfm } from "../server/crm/insights.ts"
import { duplicates } from "../server/crm/merge.ts"
import { customerPage, profile } from "../server/crm/profiles.ts"
import { membersOf, segmentList } from "../server/crm/segments.ts"
import { dailyCrm } from "../server/crm/worker.ts"
import { everyItem } from "../src/crm/offers.ts"
import { suggestions } from "../src/crm/segments.ts"
import { addDays } from "../src/payments.ts"
import { accessFrom, permissionList } from "../src/permissions.ts"

// Years of a busy restaurant, all fictional: 10,000 customers, 100,000 orders, 120,000 ledger rows, 20,000 coupons and 100
// promotions. Rows go in with plain SQL, since reading and selling are what is measured. Limits are generous for slow PCs.
test("customers, offers and balances stay quick over years of orders", { skip: !isolated, timeout: 170_000 }, async t => {
  const x = await crm(), { offer, run } = x, access = accessFrom(permissionList), day = today(), sql = (text: string) => db.$executeRawUnsafe(text)
  try {
    const program = await offer("points", "Pontos", points()), back = await offer("cashback", "Cashback", cashback())
    const prize = await offer("reward", "Mimo", reward({ kind: "amount", cents: 500, of: everyItem }, { points: 50 })), stamps = await offer("card", "Cartão", card(prize, { needed: 10 }))
    await offer("tiers", "Níveis", { period: "days", days: 365, graceDays: 10, levels: [{ id: "ouro", name: "Ouro", tone: "ok", spentCents: 0, orders: 5, points: 150, cashback: 0, benefits: "" }] })
    const vip = await run("saveSegment", { name: "VIP", rules: suggestions.find(s => s.name === "Clientes VIP")!.rules })
    const codes = await offer("promotion", "Cupons", promotion({ kind: "amount", cents: 300, of: everyItem }, { trigger: "code" }))
    const base = promotion({ kind: "percent", percent: 500, of: everyItem })
    await sql(`INSERT INTO "Offer"(kind,name,status,version,actor) SELECT 'promotion','Promoção '||g,'active',1,'x' FROM generate_series(1,99) g`)
    const rules = [when({ kind: "weekday", in: [1, 2, 3, 4, 5, 6, 7] }, { kind: "subtotal", min: 2_000 }), when({ kind: "tier", in: ["ouro"] }), when({ kind: "segment", in: [vip] }), when({ kind: "items", of: { ...everyItem, categories: ["Pizzas"] }, units: 2 }), when({ kind: "away", days: 30 })]
    for (const [i, r] of rules.entries()) await db.$executeRaw`INSERT INTO "OfferVersion"("offerId",version,definition,actor) SELECT id,1,${JSON.stringify({ ...base, rules: r, combine: i % 2 ? "together" : "group", group: "g" + i, limits: i === 1 ? { perCustomer: 3, budget: 500_000 } : {} })}::jsonb || CASE WHEN id % 4 = 0 THEN jsonb_build_object('startsOn', ${addDays(day, 5)}::text) ELSE '{}' END,'x' FROM "Offer" WHERE name LIKE 'Promoção %' AND id % 5 = ${i}`
    const first = x.plain[0], line = JSON.stringify([{ ...first.parts[0], amount: 1 }])
    await sql(`INSERT INTO "Customer"(name,"searchName",phone,addresses,actor,"updatedAt","registeredAt","birthDay","birthMonth",email,origin) SELECT n,lower(n),'219'||lpad(g::text,8,'0'),'[{"label":"Casa","address":"Rua Fictícia, 1","reference":""}]','x',now(),now()-g*interval '2 hour',1+g%28,1+g%12,'c'||g||'@exemplo.com',(ARRAY['Google','Instagram',NULL])[1+g%3] FROM (SELECT g,(ARRAY['Ana','Bruno','Carla','Davi','Elisa'])[1+g%5]||' '||(ARRAY['Souza','Lima','Alves'])[1+g%3]||' '||g AS n FROM generate_series(1,10000) g) x`)
    const [{ low }] = await db.$queryRaw<{ low: number }[]>`SELECT min(id) AS low FROM "Customer"`
    // One customer in ten thousand has 3,000 orders. A tenth of the sales are anonymous.
    await sql(`INSERT INTO "Order"(id,number,source,customer,"customerId","orderType",status,"createdAt","promisedAt",total,discount,"updatedAt") SELECT 'p'||g,'P'||g,(ARRAY['Counter','Phone','WhatsApp','Kiosk'])[1+g%4]::"Source",'x',CASE WHEN g%10=0 THEN NULL WHEN g<=3300 THEN ${low} ELSE ${low}+(g*7919)%10000 END,(ARRAY['Pickup','Dine in','Delivery'])[1+g%3],'completed',t,t,45.5,CASE WHEN g%10=1 THEN 5 ELSE 0 END,t FROM (SELECT g, now()-interval '1 hour'-(100000-g)*interval '16 min' t FROM generate_series(1,100000) g) x`)
    await sql(`INSERT INTO "OrderLine"(id,"orderId",position,name,"productId",quantity,parts,stations) SELECT 'l'||g||'-'||n,'p'||g,n,'${first.name.replaceAll("'", "''")}',CASE WHEN n=1 THEN '${first.id}' ELSE '${x.plain[1].id}' END,1,'${line.replaceAll("'", "''")}',ARRAY['Grill'] FROM generate_series(1,100000) g, generate_series(1,2) n`)
    await sql(`INSERT INTO "Payment"("orderId","shiftId",method,category,"methodName",amount,tendered,fee,net,"paidAt","deviceId","recordedBy") SELECT id,1,'pix','pix','Pix',total,total,0,total,"createdAt",'d','gerente' FROM "Order" WHERE id LIKE 'p%'`)
    await sql(`INSERT INTO "Courier"(name) VALUES ('Entregador')`)
    await sql(`INSERT INTO "Delivery"("orderId",phone,address,reference,fee,arrival,collection,state,"areaId","courierId") SELECT id,'x','Rua Fictícia, 1','',5,"createdAt",'prepaid','delivered','default',(SELECT min(id) FROM "Courier") FROM "Order" WHERE id LIKE 'p%' AND "orderType"='Delivery'`)
    await sql(`INSERT INTO "WalletEntry"("customerId",currency,"offerId","offerVersion",kind,amount,"orderId",key,actor,"createdAt","availableAt","expiresOn") SELECT "customerId",'points',${program},1,'earn',45,id,'e'||id,'x',"createdAt","createdAt",("createdAt"+interval '4 year')::date FROM "Order" WHERE id LIKE 'p%' AND "customerId" IS NOT NULL`)
    await sql(`INSERT INTO "WalletEntry"("customerId",currency,"offerId","offerVersion",kind,amount,"orderId",key,actor,"createdAt","availableAt","expiresOn") SELECT "customerId",'cashback',${back},1,'earn',200,id,'c'||id,'x',"createdAt","createdAt",("createdAt"+interval '1 year')::date FROM "Order" WHERE id LIKE 'p%5' AND "customerId" IS NOT NULL`)
    await sql(`INSERT INTO "WalletEntry"("customerId",currency,"offerId","offerVersion",kind,amount,key,actor) SELECT ${low}+g,'stamps',${stamps},1,'earn',9,'s'||g,'x' FROM generate_series(0,9999) g`)
    await sql(`INSERT INTO "WalletEntry"("customerId",currency,"offerId","offerVersion",kind,amount,"orderId",key,actor,"createdAt") SELECT "customerId",'points',"offerId",1,'redeem',-20,"orderId",'r'||id,'x',"createdAt" FROM "WalletEntry" WHERE currency='points' AND id%5=0`)
    await sql(`INSERT INTO "WalletSplit"("outId","lotId",amount) SELECT o.id,l.id,20 FROM "WalletEntry" o JOIN "WalletEntry" l ON l.key='e'||o."orderId" WHERE o.key LIKE 'r%' AND o.kind='redeem'`)
    await sql(`INSERT INTO "BenefitUse"("orderId","customerId",kind,name,"offerId","offerVersion","itemCents",actor,state,"createdAt","usedAt") SELECT id,"customerId",'promotion','Antiga',${codes}+1+(length(id)*7+ascii(right(id,2)))%99,1,500,'x','used',"createdAt","createdAt" FROM "Order" WHERE id LIKE 'p%' AND discount>0`)
    await sql(`INSERT INTO "Coupon"(code,"offerId",batch,"maxUses",actor) SELECT 'LOTE'||lpad(g::text,8,'0'),${codes},'Lote '||g%20,1,'x' FROM generate_series(1,20000) g`)
    await sql(`INSERT INTO "TierEntry"("customerId","offerId",tier,name,reason,actor) SELECT ${low}+g,(SELECT id FROM "Offer" WHERE kind='tiers'),'ouro','Ouro','x','x' FROM generate_series(0,9999,3) g`)
    await sql("ANALYZE")

    const heavy = low, light = low + 4_321, ask = (customerId: number | undefined, more = {}) => async () => { const r = await x.quote({ customerId, items: [[0, 2], [1, 1]], ...more }); assert.equal(r.status, 200, r.error) }
    let code = 100, buyer = low + 20
    await run("adjust", { customerId: light, currency: "points", amount: 5_000, reason: "Teste" })
    // The screens a cashier waits for have the short limit.
    const jobs: [string, number, () => Promise<unknown>][] = [
      ["Telefone digitado", 100, () => findByPhone("21900004321")], ["Busca por nome no pedido", 200, () => findCustomers("carla lima 43", 0)], ["Preço, anônimo, 100 promoções", 600, ask(undefined)], ["Preço, cliente comum", 800, ask(light)], ["Preço, cliente com 3.000 pedidos", 1_500, ask(heavy)], ["Cupom de um lote de 20.000", 800, ask(light, { ask: { codes: ["LOTE00000007"] } })],
      ["Venda com cupom", 1_500, async () => { const r = await x.place({ items: [[0, 1]], ask: { codes: ["LOTE" + String(++code).padStart(8, "0")] } }); assert.equal(r.status, 201, r.error) }], ["Resgate de pontos", 1_500, async () => { const r = await x.place({ customerId: light, items: [[0, 1]], ask: { rewards: [{ offerId: prize }] } }); assert.equal(r.status, 201, r.error) }],
      ["Dez vendas ao mesmo tempo", 6_000, async () => { const all = await Promise.all(Array.from({ length: 10 }, () => x.place({ customerId: ++buyer, items: [[0, 1]] }))); for (const r of all) assert.equal(r.status, 201, r.error) }],
      ["Lista de clientes", 1_500, () => customerPage({}, 0, access)], ["Lista por gasto", 3_000, () => customerPage({ sort: "spent" }, 0, access)], ["Busca por telefone", 1_500, () => customerPage({ search: "2190000432" }, 0, access)], ["Perfil comum", 1_500, () => profile(light, access)], ["Perfil com 3.000 pedidos", 3_000, () => profile(heavy, access)], ["Números do cliente, 3.000 pedidos", 3_000, () => customerStats(heavy, access)],
      ["Histórico, 3.000 pedidos", 1_500, () => timeline(heavy, {}, access)], ["Histórico, busca", 3_000, () => timeline(heavy, { search: "p99" }, access)], ["Cupons", 1_500, () => couponPage({ status: "active" })], ["Segmentos sugeridos, todos", 20_000, async () => { for (const s of suggestions) await membersOf(db, s.rules) }], ["Segmento de um cliente", 500, () => membersOf(db, suggestions[4].rules, light)], ["Tela de segmentos", 3_000, segmentList],
      ["Indicadores, ano comparado", 15_000, () => insights(addDays(day, -364), day, { from: addDays(day, -730), to: addDays(day, -365) })], ["RFM", 3_000, rfm], ["Resultados, ano", 10_000, () => results(addDays(day, -364), day, "offer", null, access)], ["Visão geral", 6_000, () => overview(access)], ["Cadastros repetidos", 5_000, duplicates], ["Revisão diária, 10.000 níveis a mudar", 60_000, dailyCrm], ["Revisão diária, sem mudanças", 3_000, dailyCrm],
    ]
    const slow: string[] = []
    for (const [name, limit, work] of jobs) {
      const times: number[] = [], rounds = limit >= 20_000 ? 1 : 3
      for (let i = 0; i < rounds; i++) { const start = performance.now(); await work(); times.push(Math.round(performance.now() - start)) }
      t.diagnostic(`${name}: ${times.join(" / ")} ms`)
      if (Math.min(...times) > limit) slow.push(`${name} ${times.join(", ")} ms, limit ${limit}`)
    }
    const sent = JSON.stringify((await x.quote({ customerId: heavy, items: [[0, 1]] })).data).length, page = JSON.stringify(await customerPage({}, 0, access)).length
    globalThis.gc?.()
    const { heapUsed, rss } = process.memoryUsage()
    t.diagnostic(`Resposta do preço ${Math.round(sent / 1024)} KB · página de clientes ${Math.round(page / 1024)} KB · heap ${Math.round(heapUsed / 1e6)} MB · processo ${Math.round(rss / 1e6)} MB`)
    assert.ok(sent < 60_000 && page < 60_000, "a screen never receives the whole book")
    assert.deepEqual(slow, [])
    await x.reconcile()
  } finally { await x.close() }
})
