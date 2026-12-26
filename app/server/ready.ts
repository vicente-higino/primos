import type { Prisma } from "../generated/prisma/client.ts"
import { tellMarketplace } from "./ifood/outbox.ts"
import { consume } from "./stock.ts"

type Audit = { actor?: string; deviceId?: string }

/**
 * Finishes the preparation of the whole order, for a kitchen that works on paper only. Callers hold the stock lock and then
 * the order's, and have checked the mode. Returns why it cannot be done, before writing anything.
 *
 * Without `tapped` nobody said when the food was ready: it was handed over or left. An event without `fromStatus` records
 * that, and the Tempos report measures only the others. Stations never had a tap of their own here.
 */
export async function markReady(tx: Prisma.TransactionClient, audit: Audit,
  order: { id: string; status: string; awaitingPix: boolean; heldUntil: Date | null }, tapped: boolean): Promise<string | null> {
  if (order.awaitingPix) return "Aguardando o Pix. O Caixa confirma antes do preparo."
  if (order.heldUntil) return "Pedido agendado. Aguarde o horário da cozinha."
  if (order.status !== "new" && order.status !== "preparing") return "Este pedido já mudou. Confira a fila."
  const { id: orderId, status } = order
  for (const { station } of await tx.stationTask.findMany({ where: { orderId, active: true, status: { not: "ready" } } }))
    await tx.stationTask.update({ where: { orderId_station: { orderId, station } },
      data: { status: "ready", events: { create: { ...audit, toStatus: "ready" } } } })
  await consume(tx, audit as Parameters<typeof consume>[1], orderId)
  await tx.order.update({ where: { id: orderId }, data: { status: "ready",
    events: { create: { ...audit, fromStatus: tapped ? status : null, toStatus: "ready" } } } })
  await tellMarketplace(tx, orderId, "ready")
  return null
}
