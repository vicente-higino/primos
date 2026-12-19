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

/** Ingredients a kitchen view works with: a station's recipe ingredients, or every one a product uses. */
export function relevantTo(entry: IngredientEntry, station?: Station) {
  return !entry.hidden && (station ? entry.stations.includes(station) : entry.products.length > 0)
}

export const amountText = (amount: number, unit: string) => (Math.round(amount * 1000) / 1000) + (unit === "un" ? "" : " " + unit)

/** Demand keys a station shows in its summary and tickets. Without a station, any station's. */
export function pinnedFor(list: IngredientEntry[] | null, station?: Station) {
  return new Set((list ?? []).filter(entry => !entry.hidden && (station ? entry.highlight.includes(station) : entry.highlight.length > 0)).map(demandKey))
}
