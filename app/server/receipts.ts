import { Prisma } from "../generated/prisma/client.ts"

// Latest first, so a return unwinds the additional payment before the original.
export const activeReceipts = {
  where: { reversedAt: null }, orderBy: { id: "desc" },
  select: { id: true, method: true, methodName: true, terminalId: true, terminalName: true, shiftId: true, orderId: true, amount: true, paidAt: true, recordedBy: true, charge: { select: { id: true } },
    refunds: { select: { refund: true } } },
} satisfies Prisma.PaymentFindManyArgs

type ActiveReceipt = Prisma.PaymentGetPayload<typeof activeReceipts>

export function receiptSummary(payments: ActiveReceipt[]) {
  let collected = new Prisma.Decimal(0)
  const parts = payments.map(({ id, method, methodName, terminalName, amount, refunds, charge }) => {
    const remaining = refunds.reduce((sum, r) => sum.minus(r.refund), amount)
    collected = collected.plus(remaining)
    return { id, method, name: methodName, terminal: terminalName ?? undefined, remaining: remaining.toNumber(), ...(charge ? { online: true } : {}) }
  })
  const latest = parts[0]
  const receipt = latest && { ...latest, remaining: collected.toNumber(), parts: parts.length > 1 ? parts : undefined }
  return { collected, receipt }
}

export const activeCourtesies = { where: { revokedAt: null }, select: { amount: true } } satisfies Prisma.CourtesyFindManyArgs
export const courtesyTotal = (rows: { amount: Prisma.Decimal }[]) => rows.reduce((sum, row) => sum.plus(row.amount), new Prisma.Decimal(0))

/** Nothing left to receive. A free order needs a receipt or a Cortesia, never just a zero total. */
export const settled = (total: Prisma.Decimal, collected: Prisma.Decimal, courtesy: Prisma.Decimal, receipts: number) =>
  (receipts > 0 || courtesy.gt(0)) && collected.plus(courtesy).gte(total)

/** Call after locking the order, in the same transaction as handoff or dispatch. Money paid to iFood has no receipt here. */
export async function fullyPaid(tx: Prisma.TransactionClient, orderId: string, total: Prisma.Decimal) {
  const { onlinePaid, courtesies } = await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { onlinePaid: true, courtesies: activeCourtesies } })
  if (onlinePaid) return true
  const payments = await tx.payment.findMany({ ...activeReceipts, where: { orderId, reversedAt: null } })
  return settled(total, receiptSummary(payments).collected, courtesyTotal(courtesies), payments.length)
}
