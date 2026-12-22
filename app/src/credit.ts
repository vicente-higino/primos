export type CreditKind = "sale" | "repayment" | "reversal" | "refund" | "adjustment"
export const creditLabels: Record<CreditKind, string> = { sale: "Compra", repayment: "Pagamento", reversal: "Estorno", refund: "Devolução", adjustment: "Ajuste" }
/** Amounts in centavos. Positive is owed by the customer. */
export type CreditEntry = { id: number; kind: CreditKind; amount: number; paymentId: number | null; dueOn: string | null
  reason: string; actor: string; at: string; order?: string; method?: string }
export type CreditTerms = { limit: number; dueDays: number; blocked: boolean; version: number }
export type CreditSummary = { balance: number; overdue: number; nextDue: string | null; available: number }
export type CreditAccount = CreditTerms & CreditSummary & { customerId: number; name: string; phone: string }
export type CreditStatement = CreditAccount & { entries: CreditEntry[] }
export type CreditCommand =
  | { action: "terms"; customerId: number; version?: number; limit: string; dueDays: number }
  | { action: "block"; customerId: number; version: number; blocked: boolean }
  | { action: "adjust"; customerId: number; requestId?: string; amountCents: number; expectedDebtCents: number; reason: string }

/**
 * What a ledger adds up to on a day. Money received pays the oldest purchase first, and a refund or reversal lowers
 * its own purchase. An adjustment has no due date, so it is never overdue by itself.
 */
export function creditSummary(entries: Pick<CreditEntry, "kind" | "amount" | "paymentId" | "dueOn">[], limit: number, today: string): CreditSummary {
  const purchases = new Map<number, { left: number; dueOn: string }>()
  for (const e of entries) if (e.kind === "sale") purchases.set(e.paymentId!, { left: e.amount, dueOn: e.dueOn! })
  let balance = 0, credit = 0
  for (const e of entries) {
    balance += e.amount
    if (e.kind === "sale") continue
    const own = e.paymentId === null ? undefined : purchases.get(e.paymentId)
    if (own) own.left += e.amount
    else credit -= e.amount
  }
  let overdue = 0, nextDue: string | null = null
  for (const purchase of [...purchases.values()].sort((a, b) => a.dueOn.localeCompare(b.dueOn))) {
    const paid = Math.min(purchase.left, Math.max(0, credit))
    credit -= paid
    const left = purchase.left - paid
    if (left <= 0) continue
    nextDue ??= purchase.dueOn
    if (purchase.dueOn < today) overdue += left
  }
  return { balance, overdue, nextDue, available: Math.max(0, limit - balance) }
}
