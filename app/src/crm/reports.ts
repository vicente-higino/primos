import type { Counted } from "./model.ts"

/** Null means there is not enough data for the figure. Formulas are in docs/crm.md. */
export type Totals = {
  identified: number; newCustomers: number; returning: number; active: number; inactive: number; recovered: number
  orders: number; netCents: number; ticketCents: number | null; frequency: number | null; daysBetween: number | null
  newCents: number; returningCents: number; anonymousOrders: number; anonymousCents: number
  repeatRate: number | null; secondRate: number | null; retention: number | null
  topShare: number | null; participation: number | null
}
export type Cohort = { month: string; customers: number; /** Share that bought again in each later month. Null while that month is not over. */ months: (number | null)[] }
export type Insights = {
  from: string; to: string; current: Totals; previous: Totals | null
  series: { day: string; newCustomers: number; returning: number; netCents: number }[]
  cohorts: Cohort[]; origins: Counted[]; segments: { id: number; name: string; customers: number; netCents: number }[]
  /** Average received per customer who first bought at least a year ago, in their first year. History, not a forecast. */
  yearValue: { customers: number; cents: number } | null
  loyalty: { enrolled: number; points: number; pointsUsed: number; rewards: number; cashbackEarned: number; cashbackUsed: number; cashbackOpen: number }
}

export const rfmGroups = { best: "Melhores clientes", loyal: "Clientes fiéis", fresh: "Novos clientes", promising: "Clientes promissores", attention: "Precisam de atenção", risk: "Em risco de abandono", lost: "Clientes inativos" } as const
export type RfmGroup = keyof typeof rfmGroups
export type RfmLimits = { days: number; recent: number; stale: number; often: number; spentCents: number; minimum: number }
export type RfmRow = { id: number; name: string; recency: number; frequency: number; monetary: number; group: RfmGroup; why: string }
export type RfmReport = { limits: RfmLimits; customers: number; enough: boolean; groups: { group: RfmGroup; customers: number; netCents: number }[]; rows: RfmRow[] }

/** The first rule that fits, in this order. `why` states it with the customer's own numbers. */
export function rfmGroup({ recency, frequency, monetary, first }: { recency: number; frequency: number; monetary: number; first: number }, l: RfmLimits): { group: RfmGroup; why: string } {
  const often = frequency >= l.often, big = monetary >= l.spentCents, seen = `última compra há ${recency} dias, ${frequency} ${frequency === 1 ? "compra" : "compras"} no período`
  const because = (group: RfmGroup, why: string) => ({ group, why: `${why}: ${seen}` })
  if (recency > l.stale) return often || big ? because("risk", "Comprava bem e parou") : because("lost", "Sem comprar há muito tempo")
  if (recency <= l.recent) {
    if (often && big) return because("best", "Compra sempre e gasta bem")
    if (often) return because("loyal", "Compra sempre")
    if (first <= l.recent) return because("fresh", "Primeira compra recente")
    return because("promising", "Voltou há pouco")
  }
  return because("attention", often || big ? "Bom cliente, começando a espaçar" : "Começando a espaçar")
}

export type OfferResult = {
  key: string; name: string; kind: string; orders: number; customers: number; newCustomers: number
  grossCents: number; discountCents: number; deliveryCents: number; netCents: number
  /** Null without permission to see costs. */
  ingredientsCents: number | null; feesCents: number | null; couriersCents: number | null; contributionCents: number | null; margin: number | null; ticketCents: number
  /** Ingredients of items that went out for free or at a discount above their price share. */
  freeCostCents: number | null
  pointsUsed: number; pointsGiven: number; cashbackGiven: number; cashbackUsed: number
  /** Customers who bought again within 30 days, of those whose 30 days are over. */
  repeat: { returned: number; customers: number } | null
  budgetCents: number | null; missingCosts: number
}
export type Results = {
  from: string; to: string; rows: OfferResult[]
  total: { orders: number; discountCents: number; deliveryCents: number; cashbackUsed: number; netCents: number; contributionCents: number | null; missingCosts: number }
  previous: { orders: number; discountCents: number; netCents: number } | null
  /** Orders of the same channels and types without any benefit, in the same period. A comparison, never proof of what a promotion caused. */
  others: { orders: number; ticketCents: number | null; margin: number | null; benefitTicketCents: number | null }
  promise: { cashbackCents: number; pendingCents: number; points: number }
}
export type Overview = {
  identified: number; newCustomers: number; returning: number; inactive: number; nearReward: number; expiringCents: number; campaigns: number; couponsToday: number; spentMonthCents: number | null; salesMonthCents: number | null; retention: number | null; reviews: number
  segments: { inactive: number | null }
}
