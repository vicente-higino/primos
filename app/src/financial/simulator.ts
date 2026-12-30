// What a price would leave, for the simulator. Only arithmetic: nothing here reads or changes the menu, the stock or a sale.
// Prices are whole centavos. Costs keep fractions, since a gram may cost less than one.

export type SimulatedCosts = {
  /** Ingredients and packaging of one unit. */
  cost: number
  /** Hypothetical expense as a share of the price, such as .12. */
  percent: number
  /** Hypothetical expense of each unit. */
  fixed: number
}
export type SimulatorInput = { current: { price: number; cost: number }; proposed: { price: number; cost: number }; percent: number; fixed: number; /** Share of the price to keep, such as .6. */ target: number | null; volume: number }
export type Outcome = { price: number; cost: number; unit: number; margin: number | null; monthly: number }
export type SimulatorResult = {
  now: Outcome; next: Outcome
  difference: { unit: number; monthly: number }
  /** The least price, in whole centavos, that keeps the target. Null without a target or when no price does. */
  required: number | null
  /** Why no price reaches the target. */
  impossible: boolean
  /** The least price that covers what each unit costs. */
  breakEven: number | null
  /** Units a month that may be lost and still keep today's contribution. Null when the question makes no sense. */
  spare: number | null
  /** Units a month needed beyond the volume to keep today's contribution, when each unit leaves less. */
  extra: number | null
}

/** Binary fractions such as 0.1 + 0.2 must not push a price one centavo up, or a unit down. */
const dust = 1e-6
const up = (value: number) => Math.ceil(value - dust)

/** What one unit leaves after its variable costs, in centavos. */
export const unitContribution = (price: number, { cost, percent, fixed }: SimulatedCosts) => price - cost - fixed - price * percent
/** Share of the price that is left. Null for a free product, where no share exists. */
export const unitMargin = (price: number, costs: SimulatedCosts) => price > 0 ? unitContribution(price, costs) / price : null

/** price − cost − fixed − percent × price = margin × price, so price = (cost + fixed) ÷ (1 − percent − margin), rounded up. */
export function priceFor(target: number, costs: SimulatedCosts): number | null {
  const left = 1 - costs.percent - target
  if (!(left > dust) || !(costs.cost + costs.fixed >= 0)) return null
  const price = up((costs.cost + costs.fixed) / left)
  return Number.isSafeInteger(price) ? price : null
}

export function simulate({ current, proposed, percent, fixed, target, volume }: SimulatorInput): SimulatorResult {
  const outcome = ({ price, cost }: { price: number; cost: number }): Outcome => {
    const unit = unitContribution(price, { cost, percent, fixed })
    return { price, cost, unit, margin: unitMargin(price, { cost, percent, fixed }), monthly: unit * volume }
  }
  const now = outcome(current), next = outcome(proposed), costs = { cost: proposed.cost, percent, fixed }
  const required = target === null ? null : priceFor(target, costs)
  // Keeping a loss, or replacing a gain with a loss, has no volume that answers it.
  const needed = now.monthly > dust && next.unit > dust ? up(now.monthly / next.unit) : null
  return { now, next, difference: { unit: next.unit - now.unit, monthly: next.monthly - now.monthly }, required, impossible: target !== null && required === null, breakEven: priceFor(0, costs),
    spare: needed !== null && needed <= volume ? volume - needed : null, extra: needed !== null && needed > volume ? needed - volume : null }
}

/** A typed percentage, "12,5" → .125. Null while it is not one between 0 and 100. */
export function readPercent(text: string) {
  if (!/^\d{1,3}([.,]\d{1,2})?$/.test(text.trim())) return null
  const value = Number(text.trim().replace(",", "."))
  return value <= 100 ? value / 100 : null
}
