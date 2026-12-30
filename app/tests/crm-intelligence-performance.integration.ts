import assert from "node:assert/strict"
import test from "node:test"
import { card, cashback, crm, points, promotion, reward, today } from "./crm-tools.ts"
import { seedHistory } from "./crm-history.ts"
import { isolated } from "./operations.ts"
import { audiences } from "../server/crm/audiences.ts"
import { avoidFor, forgetBaskets, opportunities, suggestionRules } from "../server/crm/baskets.ts"
import { customerStats } from "../server/crm/history.ts"
import { insights, overview, results } from "../server/crm/insights.ts"
import { loyaltyResults } from "../server/crm/loyalty.ts"
import { customerPage } from "../server/crm/profiles.ts"
import { customerValue, lifeCounts, second } from "../server/crm/retention.ts"
import { currentMenu } from "../server/menu.ts"
import { db } from "../server/db.ts"
import { everyItem } from "../src/crm/offers.ts"
import { pickSuggestions } from "../src/crm/suggest.ts"
import { channelItems } from "../src/channelPrices.ts"
import { addDays } from "../src/payments.ts"
import { accessFrom, permissionList } from "../src/permissions.ts"

// 6,000 fictional customers, 40,000 orders of 18 months over six menu revisions, with their stock, offers and points.
test("customer intelligence stays quick over 40,000 orders", { skip: !isolated, timeout: 170_000 }, async t => {
  const x = await crm(), access = accessFrom(permissionList), day = today(), sql = (text: string) => db.$executeRawUnsafe(text)
  try {
    const { orders, lines, first } = await seedHistory({ customers: 6_000, orders: 40_000, revisions: 6 })
    assert.ok(orders >= 36_000 && lines >= 100_000, `${orders} orders, ${lines} lines`)
    const program = await x.offer("points", "Pontos", points()), prize = await x.offer("reward", "Mimo", reward({ kind: "amount", cents: 500, of: everyItem }, { points: 50 })), offer = await x.offer("promotion", "Desconto", promotion({ kind: "amount", cents: 100, of: everyItem }))
    await x.offer("cashback", "Cashback", cashback()); await x.offer("card", "Cartão", card(prize))
    await sql(`INSERT INTO "WalletEntry"("customerId",currency,"offerId","offerVersion",kind,amount,"orderId",key,actor,"createdAt","availableAt","expiresOn") SELECT "customerId",'points',${program},1,'earn',40,id,'e'||id,'x',"createdAt","createdAt",("createdAt"+interval '1 year')::date FROM "Order" WHERE id ~ '^h[0-9]+$' AND "customerId" IS NOT NULL`)
    await sql(`UPDATE "Order" SET discount=1 WHERE id ~ '^h[0-9]*[05]$'`)
    await sql(`INSERT INTO "BenefitUse"("orderId","customerId",kind,name,"offerId","offerVersion","itemCents",actor,state,"createdAt","usedAt") SELECT id,"customerId",'promotion','Desconto',${offer},1,100,'x','used',"createdAt","createdAt" FROM "Order" WHERE id ~ '^h[0-9]*[05]$'`)
    await sql("ANALYZE")
    t.diagnostic(`${orders} pedidos, ${lines} itens, 6.000 clientes`)
    const month = [addDays(day, -29), day] as const, year = [addDays(day, -364), day] as const, before = { from: addDays(day, -59), to: addDays(day, -30) }
    const jobs: [string, number, () => Promise<unknown>][] = [
      ["Indicadores, 30 dias comparados", 4_000, () => insights(...month, before)], ["Momentos dos clientes", 3_000, () => lifeCounts(db)], ["Segunda compra, ano", 3_000, () => second(...year)], ["Valor, ano", 5_000, () => customerValue(...year, null, 0, access)],
      ["Lista: demorando para voltar", 2_500, () => customerPage({ group: "late" }, 0, access)], ["Perfil: hábitos", 800, () => customerStats(first, access)], ["Oportunidades, primeira leitura", 6_000, () => { forgetBaskets(); return opportunities(access) }], ["Oportunidades, já lidas", 1_000, () => opportunities(access)],
      ["Fidelidade, trimestre", 4_000, () => loyaltyResults(addDays(day, -89), day, access)], ["Públicos sugeridos", 6_000, () => audiences(access)], ["Resultados, ano", 6_000, () => results(...year, "offer", null, access)], ["Gestão, resumo", 5_000, () => overview(access)],
      // What a cashier could notice. Both are asked outside the order, and the choice itself is made on the screen.
      ["Regras do Novo pedido", 300, suggestionRules], ["Restrições do cliente", 150, () => avoidFor(first)],
    ]
    const version = (await x.get<{ config: { version: number } }>("lists")).config.version
    await x.run("suggestions", { version, on: true })
    const slow: string[] = []
    for (const [name, limit, work] of jobs) {
      const times: number[] = []
      for (let i = 0; i < 2; i++) { const start = performance.now(); await work(); times.push(Math.round(performance.now() - start)) }
      t.diagnostic(`${name}: ${times.join(" / ")} ms`)
      if (Math.min(...times) > limit) slow.push(`${name} ${times.join(", ")} ms, limit ${limit}`)
    }
    const rules = await suggestionRules(), { items } = await currentMenu(), sold = channelItems(items, "Counter"), cart = [items[1], items[13]].map(i => ({ productId: i.id })), start = performance.now()
    for (let i = 0; i < 1_000; i++) pickSuggestions(cart, rules, sold, true, { all: false, products: [] })
    const each = (performance.now() - start) / 1_000
    t.diagnostic(`Escolher no pedido: ${each.toFixed(3)} ms · regras ${Math.round(JSON.stringify(rules).length / 1024)} KB · oportunidades ${Math.round(JSON.stringify(await opportunities(access)).length / 1024)} KB`)
    assert.ok(each < 2, "choosing happens at every change of the order")
    // The seed puts fries with sandwiches and large bottles with pizzas, and those are what is found.
    const found = await opportunities(access), category = (id: string) => items.find(i => i.id === id)!.category
    assert.ok(found.pairs.some(p => category(p.from) === "Sanduíches" && category(p.to) === "Batata frita"))
    assert.ok(!found.pairs.some(p => category(p.to) === "Doces"), "sweets fall anywhere, so nothing suggests them")
    assert.ok(found.extras.length > 0)
    assert.deepEqual(slow, [])
  } finally { await x.close() }
})
