import type { RestaurantOrder } from "../domain.ts"
import type { Draft } from "../recipes.ts"
import type { BenefitRequest } from "./model.ts"

export type AskedBenefits = Omit<BenefitRequest, "expectedCents">
export const noAsk: AskedBenefits = { codes: [], rewards: [], choices: [], cashback: 0 }
export type QuoteBody = {
  source: RestaurantOrder["source"]; orderType: RestaurantOrder["orderType"]; method: string | null; areaId: string | null; feeCents: number
  customerId: number | null; newCustomer: boolean; lines: Pick<Draft, "id" | "productId" | "name" | "quantity" | "changes">[]; asked: AskedBenefits; orderId?: string
}
export const quoteLines = (lines: (Pick<Draft, "id" | "name" | "quantity"> & { productId?: string; changes?: Draft["changes"] })[]) =>
  lines.map(({ id, productId, name, quantity, changes }) => ({ id, productId: productId ?? "", name, quantity, changes: changes ?? {} }))
export const hasBenefits = (asked: AskedBenefits) => asked.codes.length > 0 || asked.rewards.length > 0 || asked.choices.length > 0 || asked.cashback > 0 || !!asked.manual
/** Another customer keeps public codes and promotions, never the first one's points, rewards or cashback. */
export const forAnother = ({ codes, choices }: AskedBenefits): AskedBenefits => ({ codes, choices, rewards: [], cashback: 0 })
