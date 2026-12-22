import type { Category } from "./payments.ts"

/** Money a provider still holds, or has already paid. All amounts are centavos. */
export type Receivable = {
  id: number; order: string | null; paidAt: string; method: string; name: string; category: Category
  terminal: string | null; accountId: string | null; account: string | null
  gross: number; refunded: number; fee: number
  /** What should arrive: gross, minus refunds and the fee, plus any fee given back. Negative when a refund outgrew it. */
  net: number
  settlesOn: string
}
export const receivableViews = { overdue: "Atrasados", today: "Hoje", upcoming: "Próximos" } as const
export type ReceivableView = keyof typeof receivableViews
export type ReceivableTotals = { count: number; gross: number; fees: number; net: number }
export type ReceivableFilter = { method?: string; terminal?: string; account?: string; from?: string; to?: string }
export type ReceivablePage = {
  today: string; totals: Record<ReceivableView, ReceivableTotals>; rows: Receivable[]; more: boolean
  filters: { methods: Choice[]; terminals: Choice[]; accounts: Choice[] }
}
type Choice = { id: string; name: string }

export type SettlementRow = {
  id: number; accountId: string | null; account: string | null; receivedOn: string; note: string; actor: string; at: string
  /** Net agreed when it was recorded, and the same payments' net now. A later refund makes them differ. */
  expected: number; due: number
  received: number; adjustments: { amount: number; on: string; reason: string; actor: string; at: string }[]
  /** Received with adjustments, minus what those payments are worth now. Zero when it all agrees. */
  difference: number
  canceled: { by: string; reason: string; at: string } | null
  payments: { id: number; order: string | null; name: string; terminal: string | null; paidAt: string; net: number }[]
}
export type SettlementPage = { rows: SettlementRow[]; more: boolean; totals: { received: number; difference: number; open: number } }
export type SettlementCommand =
  | { action: "settle"; requestId?: string; paymentIds: number[]; expectedCents: number; receivedCents: number; receivedOn: string; note: string }
  | { action: "adjust"; requestId?: string; id: number; amountCents: number; on: string; reason: string }
  | { action: "cancel"; requestId?: string; id: number; reason: string }

export const noAccount = "none"
