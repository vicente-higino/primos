import type { Prisma } from "../../generated/prisma/client.ts"
import type { UpdateKind } from "../../src/marketplace.ts"

/**
 * Record what iFood must be told, in the transaction that changed the order. The worker sends it later, so an
 * internet failure never blocks the kitchen or a courier. Orders that did not come from iFood are ignored.
 */
export async function tellMarketplace(tx: Prisma.TransactionClient, orderId: string, kind: UpdateKind, reason?: string) {
  const row = await tx.marketplaceOrder.findUnique({ where: { orderId }, select: { id: true, state: true } })
  if (!row || row.state !== (kind === "cancel" ? "canceling" : "accepted")) return
  if (kind === "cancel") return requestCancel(tx, row.id, reason)
  // A second departure after a return is the same dispatch for iFood.
  await tx.marketplaceUpdate.createMany({ data: [{ externalId: row.id, kind, reason }], skipDuplicates: true })
}

/** iFood can refuse a cancellation, so each new request is its own update. */
export async function requestCancel(tx: Prisma.TransactionClient, externalId: string, reason?: string) {
  const earlier = await tx.marketplaceUpdate.count({ where: { externalId, kind: "cancel" } })
  await tx.marketplaceUpdate.create({ data: { externalId, kind: "cancel", reason, ref: earlier ? String(earlier) : "" } })
}
