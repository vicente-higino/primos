import type { Part } from "../../src/recipes.ts"
import { requirements } from "../../src/stock.ts"
import type { Line } from "../../src/crm/engine.ts"
import type { db } from "../db.ts"
import type { Tx } from "./common.ts"

type Costed = Line & { parts?: Part[] }
/** Today's ingredient cost of these lines, per line and in total. `missing` when any ingredient has no cost: then the figure is a floor, not a cost. */
export async function neededCosts(tx: Tx | typeof db, lines: Costed[]) {
  const rows = await tx.ingredient.findMany({ select: { id: true, key: true, unitCost: true, mergedIntoId: true } })
  const byId = new Map(rows.map(r => [r.id, r])), byKey = new Map(rows.map(r => [r.key, r]))
  const each = new Map<string, { cents: number; missing: boolean }>()
  for (const line of lines) {
    let cents = 0, missing = !line.parts?.length
    for (const [ref, amount] of requirements([{ quantity: line.units, parts: line.parts ?? [] }])) {
      let row = ref.startsWith("#") ? byId.get(Number(ref.slice(1))) : byKey.get(ref)
      for (let depth = 0; row?.mergedIntoId && depth < 10; depth++) row = byId.get(row.mergedIntoId)
      if (!row || row.unitCost.isZero()) missing = true
      else cents += amount / 1000 * row.unitCost.toNumber() * 100
    }
    each.set(line.id, { cents: Math.round(cents), missing })
  }
  const all = [...each.values()]
  return { each, cents: all.reduce((sum, c) => sum + c.cents, 0), missing: all.some(c => c.missing) }
}
