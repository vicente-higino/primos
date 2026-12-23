import { requirements } from "../../src/stock.ts"
import type { Tx } from "./common.ts"

/** Whether the stock can cover these ingredients now. Untracked ones are assumed to be there, as when selling. */
export async function tracked(tx: Tx, need: Map<string, number>) {
  const rows = await tx.ingredient.findMany({ where: { OR: [{ key: { in: [...need.keys()] } }, { id: { in: [...need.keys()].filter(k => k.startsWith("#")).map(k => Number(k.slice(1))) } }] }, select: { id: true, key: true, tracked: true, available: true, onHand: true, reserved: true } })
  return rows.every(r => r.available && (!r.tracked || r.onHand.minus(r.reserved).times(1000).gte(need.get("#" + r.id) ?? need.get(r.key) ?? 0)))
}
export { requirements }
