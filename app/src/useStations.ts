import { useContext, useMemo } from "react"
import type { Station } from "./domain"
import { LiveContext } from "./live"
import { defaultStations } from "./stations"

/** Stations in kitchen order, without archived ones, and the current name of any station, archived included. */
export function useStations() {
  const list = useContext(LiveContext)?.stations ?? defaultStations
  return useMemo(() => {
    const names = new Map(list.map(s => [s.id, s.name]))
    return {
      stations: list.filter(s => !s.archived).map(s => s.id),
      stationName: (id: Station) => names.get(id) ?? id,
    }
  }, [list])
}
