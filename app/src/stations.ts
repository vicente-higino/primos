import type { Station } from "./domain.ts"

export type StationInfo = { id: Station; name: string; archived: boolean }

/** Gathers finished orders. It can be renamed, always comes last and is never archived. */
export const packingStation: Station = "Packing"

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

export type StationCommand =
  | { action: "create"; name: string }
  | { action: "rename"; id: Station; version: number; name: string }
  | { action: "archive"; id: Station; version: number; archived: boolean }
  /** Every station in use except Embalagem, in the new order. */
  | { action: "reorder"; ids: Station[] }
