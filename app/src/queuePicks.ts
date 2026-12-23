import { useCallback, useEffect, useState } from "react"
import { ingredientList } from "./api"
import type { IngredientEntry } from "./catalog"
import type { Station } from "./domain"

/** Queue demand key, as recipes.demand names totals: "Hambúrguer (un)". */
export const demandKey = (item: { name: string; unit: string }) => item.name + " (" + item.unit + ")"

/**
 * Loads the ingredient list once per kitchen screen, for the ingredient strip, its dialog and the tickets.
 * Reloads when the stock version moves: availability and summary picks from any screen bump it.
 */
export function useIngredientList(online: boolean, stockVersion?: number) {
  const [list, setList] = useState<IngredientEntry[] | null>(null)
  const reload = useCallback(() => {
    if (online) ingredientList().then(setList).catch(() => undefined)
  }, [online])
  useEffect(reload, [reload, stockVersion])
  return { list, setList, reload }
}

export type IngredientList = ReturnType<typeof useIngredientList>

const uses = (list: Station[], shown: Station | Station[]) => [shown].flat().some(station => list.includes(station))

/** Ingredients a kitchen view works with: the recipe ingredients of its stations, or every one a product uses. */
export function relevantTo(entry: IngredientEntry, shown?: Station | Station[]) {
  return !entry.hidden && (shown ? uses(entry.stations, shown) : entry.products.length > 0)
}

export const amountText = (amount: number, unit: string) => (Math.round(amount * 1000) / 1000) + (unit === "un" ? "" : " " + unit)

/** Demand keys the given stations show in their summary and tickets. Without a station, any station's. */
export function pinnedFor(list: IngredientEntry[] | null, shown?: Station | Station[]) {
  return new Set((list ?? []).filter(entry => !entry.hidden && (shown ? uses(entry.highlight, shown) : entry.highlight.length > 0)).map(demandKey))
}
