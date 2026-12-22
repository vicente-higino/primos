import { Prisma, type Payment } from "../generated/prisma/client.ts"

// Latest first, so a return unwinds the additional payment before the original.
export const activeReceipts = {
  where: { reversedAt: null }, orderBy: { id: "desc" },
  select: { id: true, method: true, shiftId: true, orderId: true, amount: true, paidAt: true, recordedBy: true,
    refunds: { select: { refund: true } } },
} satisfies Prisma.PaymentFindManyArgs

type ActiveReceipt = Prisma.PaymentGetPayload<typeof activeReceipts>

export function receiptSummary(payments: ActiveReceipt[]) {
  let collected = new Prisma.Decimal(0)
  const parts = payments.map(({ id, method, amount, refunds }) => {
    const remaining = refunds.reduce((sum, r) => sum.minus(r.refund), amount)
    collected = collected.plus(remaining)
    return { id, method, remaining: remaining.toNumber() }
  })
  const latest = parts[0]
  const receipt = latest && { ...latest, remaining: collected.toNumber(), parts: parts.length > 1 ? parts : undefined }
  return { collected, receipt }
}

/**
 * Corrects a wrong payment method: the original stays, reversed and audited, linked to a receipt of the same amount
 * and time in the new method. Call after locking the shift and the order and checking the drawer's cash.
 */
export async function replaceReceipt(tx: Prisma.TransactionClient, payment: Pick<Payment, "id" | "orderId" | "amount" | "paidAt" | "shiftId">,
  change: { method: Payment["method"]; tendered: Prisma.Decimal; reason: string; actor: string; deviceId: string }) {
  const { method, tendered, reason, actor, deviceId } = change
  await tx.payment.update({ where: { id: payment.id }, data: {
    reversedAt: new Date(), reversedBy: actor, reversalReason: reason, reversalDevice: deviceId,
  } })
  return tx.payment.create({ data: { orderId: payment.orderId, shiftId: payment.shiftId, amount: payment.amount, paidAt: payment.paidAt,
    method, tendered, recordedBy: actor, deviceId, replacesId: payment.id } })
}

/** Call after locking the order, in the same transaction as handoff or dispatch. Money paid to iFood has no receipt here. */
export async function fullyPaid(tx: Prisma.TransactionClient, orderId: string, total: Prisma.Decimal) {
  const { onlinePaid } = await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { onlinePaid: true } })
  if (onlinePaid) return true
  const payments = await tx.payment.findMany({ ...activeReceipts, where: { orderId, reversedAt: null } })
  return !!payments.length && receiptSummary(payments).collected.gte(total)
}
