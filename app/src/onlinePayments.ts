import type { PixReturn } from "./store/admin.ts"
import { matchesAll, searchTerms } from "./search.ts"

// Pix and cards paid through Mercado Pago in the online store, at the Totem and in WhatsApp (owner request, 2026-12-31).
// All amounts are integer centavos.
export const origins = { store: "Loja online", totem: "Totem", whatsapp: "WhatsApp" } as const
export type Origin = keyof typeof origins
export const kinds = { pix: "Pix", card: "Cartão" } as const
export type Kind = keyof typeof kinds
export const groups = { all: "Todos", paid: "Pagos", returned: "Devolvidos", waiting: "Aguardando", unpaid: "Não pagos", attention: "Atenção" } as const
export type Group = keyof typeof groups

export type RefundState = "pending" | "confirmed" | "refused" | "review" | "manual"
export type RefundFact = { cents: number; state: RefundState; /** Belongs to a correction of the order. */ correction: boolean; /** Without an answer for long enough to need a person. */ stuck: boolean }
export type ChargeFact = { state: "creating" | "waiting" | "confirmed" | "refused" | "canceled" | "expired" | "failed"; review: boolean; cents: number; problem: string | null; disputed: boolean; refunds: RefundFact[] }
export type Status = { group: Exclude<Group, "all">; label: string }

const sum = (rows: RefundFact[]) => rows.reduce((total, r) => total + r.cents, 0)
/** What went back. A dispute settled outside does not say that the money left. */
export const returnedCents = (c: ChargeFact) => sum(c.refunds.filter(r => r.state === "confirmed" || (r.state === "manual" && (r.correction || !c.disputed))))
export function statusOf(c: ChargeFact): Status {
  if (c.state === "creating" || c.state === "waiting") return { group: "waiting", label: c.review ? "Em análise" : "Aguardando" }
  if (c.state !== "confirmed") return { group: "unpaid", label: c.state === "refused" ? "Recusado" : c.state === "expired" ? "Vencido" : c.state === "canceled" ? "Cancelado" : "Não gerado" }
  // The same cases as Pagamentos para devolver.
  if (c.problem && !c.refunds.some(r => !r.correction)) return { group: "attention", label: c.problem }
  if (c.refunds.some(r => r.state === "refused" || r.state === "review" || r.stuck)) return { group: "attention", label: "Devolução com problema" }
  if (c.refunds.some(r => r.state === "pending")) return { group: "returned", label: "Devolvendo" }
  const back = returnedCents(c)
  if (back) return { group: "returned", label: back < c.cents ? "Devolvido em parte" : "Devolvido" }
  return { group: "paid", label: c.disputed ? "Contestação resolvida" : "Pago" }
}

/** What Mercado Pago answers now. */
export type Lookup = { state: "waiting" | "confirmed" | "refused" | "canceled" | "expired" | "unknown"; cents: number; refundedCents: number; disputed: boolean }
export const lookupLabels: Record<Lookup["state"], string> = { waiting: "Aguardando", confirmed: "Pago", refused: "Recusado", canceled: "Cancelado", expired: "Vencido", unknown: "Situação não reconhecida" }
const real = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\u00a0/g, " ")
/** Where Primos and Mercado Pago disagree. Empty when they match. */
export function differences(ours: ChargeFact, theirs: Lookup): string[] {
  const list: string[] = [], paid = ours.state === "confirmed"
  if (theirs.state === "unknown") return ["O Mercado Pago respondeu uma situação que o Primos não reconhece."]
  if (theirs.cents !== ours.cents) list.push(`Valor: ${real(ours.cents)} no Primos e ${real(theirs.cents)} no Mercado Pago.`)
  if (paid !== (theirs.state === "confirmed")) list.push(paid ? "Pago no Primos, mas não no Mercado Pago." : "Pago no Mercado Pago, mas não confirmado no Primos.")
  if (theirs.disputed && !ours.disputed) list.push("O cliente contestou este pagamento no banco.")
  // One settled by hand may have gone by the provider or not, and one being sent may have arrived.
  const least = sum(ours.refunds.filter(r => r.state === "confirmed")), most = least + sum(ours.refunds.filter(r => r.state === "manual" || r.state === "pending"))
  if (theirs.refundedCents < least || theirs.refundedCents > most) list.push(`Devolvido: ${real(least)} no Primos e ${real(theirs.refundedCents)} no Mercado Pago.`)
  return list
}

export type OnlinePayment = {
  id: string; at: string; origin: Origin; kind: Kind; cents: number; returned: number; status: Status
  /** Code of the request, which exists before any order. */
  code: string; order: string | null; customer: string
  /** The provider's number of the payment. */
  reference: string | null
}
export type OnlinePaymentFilter = { from: string; to: string; group: Group; origin: Origin | "all"; kind: Kind | "all"; search: string }
export type OnlinePaymentPage = {
  rows: OnlinePayment[]; more: boolean
  /** Of everything that matches the period, origin, kind and search, whatever the situation shown. */
  counts: Record<Group, number>; received: number; returned: number
  /** Needs a person now, whatever the filters say. */
  attention: number
  /** Those, for whoever may refund. Empty for the others. */
  returns: PixReturn[]
}
export type OnlinePaymentDetail = OnlinePayment & {
  createdAt: string; confirmedAt: string | null; expiresAt: string
  /** The provider's number of the operation, which holds the payment. */
  operation: string | null
  orderId: string | null
  /** Null without permission, or while no payment was recorded. */
  money: { account: string | null; fee: number | null; settlesOn: string | null } | null
  refunds: { id: number; cents: number; state: RefundState; by: string; at: string; finishedAt: string | null }[]
  /** Other attempts to pay the same request. */
  others: { id: string; at: string; kind: Kind; cents: number; status: Status }[]
  events: { action: string; detail: string; actor: string; at: string }[]
}
export type OnlinePaymentCheck = { lookup: Lookup | null; differences: string[]; at: string }

/** Filters the payments of a period and adds them up. */
export function pageOf(all: OnlinePayment[], { group, origin, kind, search }: Omit<OnlinePaymentFilter, "from" | "to">, offset: number, size: number): Omit<OnlinePaymentPage, "attention" | "returns"> {
  const terms = searchTerms(search)
  const found = all.filter(p => (origin === "all" || p.origin === origin) && (kind === "all" || p.kind === kind)
    && matchesAll([p.order ? "#" + p.order : "", p.code, p.customer, p.reference ?? ""], terms))
  const counts = { all: found.length, paid: 0, returned: 0, waiting: 0, unpaid: 0, attention: 0 }
  let received = 0, returned = 0
  for (const p of found) {
    counts[p.status.group]++
    if (p.status.group !== "waiting" && p.status.group !== "unpaid") { received += p.cents; returned += p.returned }
  }
  const shown = group === "all" ? found : found.filter(p => p.status.group === group)
  return { rows: shown.slice(offset, offset + size), more: shown.length > offset + size, counts, received, returned }
}
