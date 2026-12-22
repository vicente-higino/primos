import { Prisma, type Payment, type CashMovement } from "../generated/prisma/client.ts"
import type { MethodTotal } from "../src/cash.ts"
import type { PaymentConfig } from "../src/payments.ts"

type Received = Pick<Payment, "method" | "amount" | "reversedAt">

/** Net receipts per method and the cash that should be in the drawer. Only the "cash" method is physical money. */
export function balance(
  opening: Prisma.Decimal,
  payments: Received[],
  movements: Pick<CashMovement, "kind" | "amount">[],
  refunds: { method: Payment["method"] | null; refund: Prisma.Decimal }[] = [],
) {
  const zero = new Prisma.Decimal(0)
  const totals: Record<string, Prisma.Decimal> & { cash: Prisma.Decimal } = { cash: zero }
  let deposits = zero
  let withdrawals = zero
  let correctionCount = movements.length + refunds.length
  for (const row of refunds) if (row.method) totals[row.method] = (totals[row.method] ?? zero).minus(row.refund)
  for (const row of payments) {
    if (row.reversedAt) correctionCount++
    else totals[row.method] = (totals[row.method] ?? zero).plus(row.amount)
  }
  for (const row of movements) {
    if (row.kind === "deposit") deposits = deposits.plus(row.amount)
    else withdrawals = withdrawals.plus(row.amount)
  }
  return { totals, deposits, withdrawals, correctionCount, expected: opening.plus(totals.cash).plus(deposits).minus(withdrawals) }
}

// The only methods there were before shifts kept their own summary.
const originals = new Set(["cash", "pix", "card"])

/**
 * One line per method. While the shift is open: every method in use plus any that received something. Closing saves
 * this list with the shift, so renaming or archiving a method later never changes a closed shift.
 */
export function methodTotals(config: PaymentConfig, totals: Record<string, Prisma.Decimal>, payments: Received[], open: boolean): MethodTotal[] {
  const counts = new Map<string, number>()
  for (const row of payments) if (!row.reversedAt) counts.set(row.method, (counts.get(row.method) ?? 0) + 1)
  return config.methods.filter(m => totals[m.id] || (open ? m.active : originals.has(m.id)) || m.id === "cash")
    .map(m => ({ method: m.id, name: m.name, category: m.category, amount: totals[m.id]?.toNumber() ?? 0, count: counts.get(m.id) ?? 0 }))
}
