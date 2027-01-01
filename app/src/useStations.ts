import { useContext, useMemo } from "react"
import type { Station } from "./domain"
import { LiveContext } from "./live"
import { defaultStations, screenStations, type ScreenStations } from "./stations"

/** Stations in kitchen order, without archived ones, and the current name of any station, archived included. */
export function useStations() {
  const list = useContext(LiveContext)?.stations ?? defaultStations
  return useMemo(() => {
    const names = new Map(list.map(s => [s.id, s.name]))
    const stationName = (id: Station) => names.get(id) ?? id
    /** A kitchen screen's stations, in kitchen order. */
    const shownOn = (screen: ScreenStations) => {
      const position = (id: Station) => list.findIndex(s => s.id === id)
      return screenStations(screen).sort((a, b) => position(a) - position(b))
    }
    return {
      /** Archived ones too. */
      all: list,
      stations: list.filter(s => !s.archived).map(s => s.id),
      stationName, shownOn,
      /** "Chapa + Fritura" */
      screenName: (screen: ScreenStations) => shownOn(screen).map(stationName).join(" + "),
    }
  }, [list])
}
