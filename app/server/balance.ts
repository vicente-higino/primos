import { Prisma, type Payment, type CashMovement } from "../generated/prisma/client.ts"

export function balance(
  opening: Prisma.Decimal,
  payments: Pick<Payment, "method" | "amount" | "reversedAt">[],
  movements: Pick<CashMovement, "kind" | "amount">[],
  refunds: { method: Payment["method"] | null; refund: Prisma.Decimal }[] = [],
) {
  const totals = { cash: new Prisma.Decimal(0), pix: new Prisma.Decimal(0), card: new Prisma.Decimal(0) }
  let deposits = new Prisma.Decimal(0)
  let withdrawals = new Prisma.Decimal(0)
  let correctionCount = movements.length + refunds.length
  for (const row of refunds) if (row.method) totals[row.method] = totals[row.method].minus(row.refund)
  for (const row of payments) {
    if (row.reversedAt) correctionCount++
    else totals[row.method] = totals[row.method].plus(row.amount)
  }
  for (const row of movements) {
    if (row.kind === "deposit") deposits = deposits.plus(row.amount)
    else withdrawals = withdrawals.plus(row.amount)
  }
  return { totals, deposits, withdrawals, correctionCount, expected: opening.plus(totals.cash).plus(deposits).minus(withdrawals) }
}
