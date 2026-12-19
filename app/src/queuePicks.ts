import { useCallback, useEffect, useState } from "react"
import { ingredientList } from "./api"
import type { IngredientEntry } from "./catalog"
import type { Station } from "./domain"

/** Queue demand key, as recipes.demand names totals: "Hambúrguer (un)". */
export const demandKey = (item: { name: string; unit: string }) => item.name + " (" + item.unit + ")"

/** Loads the ingredient list once per kitchen screen, for the queue summary and its tickets. */
export function useIngredientList(online: boolean) {
  const [list, setList] = useState<IngredientEntry[] | null>(null)
  const reload = useCallback(() => {
    if (online) ingredientList().then(setList).catch(() => undefined)
  }, [online])
  useEffect(reload, [reload])
  return { list, setList, reload }
}

/** Demand keys a station shows in its summary and tickets. Without a station, any station's. */
export function pinnedFor(list: IngredientEntry[] | null, station?: Station) {
  return new Set((list ?? []).filter(entry => !entry.hidden && (station ? entry.highlight.includes(station) : entry.highlight.length > 0)).map(demandKey))
}
