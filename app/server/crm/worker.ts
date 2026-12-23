import { db } from "../db.ts"
import { ordersChanged } from "../live.ts"
import { flag, lockCrm, today } from "./common.ts"
import { reviewTier, tierProgram, toReview } from "./tiers.ts"
import { expire } from "./wallet.ts"

/** Writes off what expired and reviews tiers. Every step can run again without changing anything twice. */
export async function dailyCrm() {
  for (;;) if (!await db.$transaction(async tx => { await lockCrm(tx); return expire(tx, null, 200) }, { timeout: 60_000 })) break
  const program = await tierProgram(db)
  if (program) for (const id of await toReview(program)) await db.$transaction(async tx => { await lockCrm(tx); await reviewTier(tx, id, program) })
  await signals()
}
/** Patterns worth a look. Each names what happened, never who is to blame. */
async function signals() {
  const day = today(), month = day.slice(0, 7)
  const refunds = await db.$queryRaw<{ id: number; n: number }[]>`SELECT o."customerId" AS id, count(DISTINCT o.id)::int AS n FROM "OrderCorrection" c JOIN "Order" o ON o.id = c."orderId" WHERE c.refund > 0 AND o."customerId" IS NOT NULL AND c."createdAt" > ${new Date()}::timestamptz - interval '30 days'
    AND EXISTS (SELECT FROM "WalletEntry" w WHERE w."orderId" = o.id AND w.kind = 'reversal') GROUP BY 1 HAVING count(DISTINCT o.id) >= 3`
  const manual = await db.$queryRaw<{ actor: string; n: number; cents: number }[]>`SELECT actor, count(*)::int AS n, sum("itemCents")::float8 AS cents FROM "BenefitUse" WHERE kind = 'manual' AND state <> 'released' AND "createdAt" >= ${day}::date::timestamp AT TIME ZONE 'America/Sao_Paulo' GROUP BY 1 HAVING count(*) >= 10`
  await db.$transaction(async tx => {
    for (const r of refunds) await flag(tx, `refunds:${r.id}:${month}`, "Reembolsos", `${r.n} pedidos com benefícios reembolsados em 30 dias`, { customerId: r.id })
    for (const r of manual) await flag(tx, `manual:${r.actor}:${day}`, "Descontos da equipe", `${r.actor} deu ${r.n} descontos hoje, somando R$ ${(r.cents / 100).toFixed(2).replace(".", ",")}`)
  })
}
let timer: NodeJS.Timeout | undefined
export function startCrm() {
  // A failed pass, as during a restore, is made up by the next one.
  const run = () => void dailyCrm().then(ordersChanged).catch(error => console.error("CRM review failed:", error instanceof Error ? error.message : error))
  if (timer) return
  setTimeout(run, 20_000).unref()
  timer = setInterval(run, 60 * 60_000).unref()
}
