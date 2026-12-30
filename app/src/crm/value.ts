import type { RfmLimits } from "./reports.ts"

// What customers already left, never what they may leave. Bands follow the limits of the RFM groups.

export type FrequencyBand = "once" | "some" | "often"
export type SpendingBand = "low" | "middle" | "high"
export type ValueBand = `${FrequencyBand}-${SpendingBand}`
export const frequencyBands = ["often", "some", "once"] as const, spendingBands = ["high", "middle", "low"] as const
export const valueBands = frequencyBands.flatMap(f => spendingBands.map(s => `${f}-${s}` as ValueBand))
/** At least the RFM amount is high, and less than half of it is low. */
export function bandOf(orders: number, cents: number, { often, spentCents }: Pick<RfmLimits, "often" | "spentCents">): ValueBand {
  return `${orders >= often ? "often" : orders > 1 ? "some" : "once"}-${cents >= spentCents ? "high" : cents * 2 >= spentCents ? "middle" : "low"}`
}
export type ValueSum = { customers: number; orders: number; netCents: number; /** Only of the orders with every cost known. Null without permission or without any. */ contributionCents: number | null; /** Orders whose cost or fee is not fully known. */ incomplete: number }
export type ValueRow = Omit<ValueSum, "customers"> & { id: number; name: string; band: ValueBand; discountCents: number; /** Average, from three days with purchases. */ daysBetween: number | null; firstOn: string; lastOn: string; relationDays: number; last30: number; last90: number; last365: number }
export type ValueReport = { from: string; to: string; limits: Pick<RfmLimits, "often" | "spentCents">; total: ValueSum; bands: (ValueSum & { band: ValueBand })[]; band: ValueBand | null; /** Null without permission to open customers. */ rows: ValueRow[] | null; more: boolean }
