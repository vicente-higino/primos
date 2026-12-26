import type { Station } from "./domain.ts"

export type StationInfo = { id: Station; name: string; archived: boolean }

/** Gathers finished orders. It can be renamed, always comes last and is never archived. */
export const packingStation: Station = "Packing"

/** A kitchen screen's first station and any others it also shows. */
export type ScreenStations = { station: Station | null; otherStations?: Station[] }

/** Every station a dedicated kitchen screen shows and may change. Empty for any other screen. */
export function screenStations({ station, otherStations = [] }: ScreenStations): Station[] {
  return station ? [station, ...otherStations] : []
}

/** Seeded by the migration. The server's list replaces it as soon as a screen connects. */
export const defaultStations: StationInfo[] = [
  ["Grill", "Chapa"], ["Fryer", "Fritura"], ["Drinks", "Bebidas"],
  ["HotDog", "Cachorro-quente"], ["Pizza", "Pizza"], [packingStation, "Embalagem"],
].map(([id, name]) => ({ id, name, archived: false }))

/** One row of Gestão → Estações, with what still depends on it. */
export type ManagedStation = StationInfo & {
  version: number
  products: string[]
  screens: string[]
  printers: string[]
  /** Orders not finished yet that use the station. */
  orders: number
}

/** Gestão → Estações: the stations and how the kitchen follows orders. */
export type StationsView = { stations: ManagedStation[]; /** No kitchen screens, slips only. */ paper: boolean; /** Stations in use without a printer that puts slips on paper. */ unprinted: string[] }

export type StationCommand =
  | { action: "paper"; paper: boolean }
  | { action: "create"; name: string }
  | { action: "rename"; id: Station; version: number; name: string }
  | { action: "archive"; id: Station; version: number; archived: boolean }
  /** Every station in use except Embalagem, in the new order. */
  | { action: "reorder"; ids: Station[] }
