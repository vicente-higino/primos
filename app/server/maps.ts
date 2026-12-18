import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import type { AddressMatch, AddressRequest } from "../src/addresses.ts"
import type { Point } from "../src/areas.ts"
import { normalize } from "../src/search.ts"

const root = fileURLToPath(new URL("../data/maps/", import.meta.url))
type Street = Omit<AddressMatch, "number"> & { numbers: [string, number, number][] }
type Cell = [number, string, [number, number][]][]

export async function mapFile(name: string) {
  try { return await readFile(join(root, name)) }
  catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return null
    throw error
  }
}

function match(row: Street, number = "", point = row.point): AddressMatch {
  const { id, street, district, city } = row
  return { id, street, district, city, number, point }
}

function refine(row: Street, number = "") {
  const found = number && row.numbers.find(([n]) => normalize(n) === normalize(number))
  return found ? match(row, found[0], { lng: found[1], lat: found[2] }) : match(row)
}

// Project the tap onto each nearby segment in metres. A tagged house within
// 15 m is a suggestion only. Never extrapolate house numbers along a road.
export function nearest(point: Point, cells: Cell, rows: Street[]) {
  const dx = 111320 * Math.cos(point.lat * Math.PI / 180)
  let house: AddressMatch | undefined, road: AddressMatch | undefined
  let bestHouse = 15, bestRoad = 120
  for (const [id, number, path] of cells) {
    if (!rows[id]) continue
    let [x, y] = path[0]
    for (const [lng, lat] of path) {
      const a = (x-point.lng)*dx, b = (y-point.lat)*111320
      const u = (lng-x)*dx, v = (lat-y)*111320
      const t = Math.max(0, Math.min(1, -(a*u+b*v)/(u*u+v*v || 1)))
      const distance = Math.hypot(a+t*u, b+t*v)
      if (number && distance < bestHouse) {
        bestHouse = distance
        house = match(rows[id], number, point)
      } else if (!number && distance < bestRoad) {
        bestRoad = distance
        road = match(rows[id], "", point)
      }
      x = lng
      y = lat
    }
  }
  return house ?? road
}

const tokens = (text: string) => normalize(text).replace(/[^a-z0-9]+/g," ").trim()
export function addressIndex(rows: Street[]) {
  const keys = rows.map(row => ({
    name: tokens(row.street), full: tokens([row.street, row.district, row.city].join(" ")),
  }))
  return async (input: AddressRequest) => {
    if (input.action === "number") {
      // Row IDs change on every import. Only refine within the selected locality.
      const { street, district, city } = input.match
      const row = rows.find(r => r.street === street && r.district === district && r.city === city)
      return row ? [refine(row, input.number)] : []
    }
    if (input.action === "reverse") {
      const { lng, lat } = input.point
      const bytes = await mapFile("cells/" + Math.floor(lng * 50) + "_" + Math.floor(lat * 50) + ".json")
      const result = bytes && nearest(input.point, JSON.parse(bytes.toString()), rows)
      return result ? [result] : []
    }
    const query = tokens(input.query)
    if (query.length < 3) return []
    const words = query.split(" ")
    const candidates: { value: AddressMatch; rank: number }[] = []
    keys.forEach(({ name, full }, id) => {
      if (!words.every(word => full.includes(word))) return
      const value = refine(rows[id], input.number)
      const distance = Math.hypot(value.point.lng + 43.323, value.point.lat + 22.81)
      const rank = (value.number ? -10 : 0) + (name === query ? 0 : name.includes(query) ? 1 : 2) + distance
      candidates.push({ value, rank })
    })
    return candidates.sort((a,b) => a.rank-b.rank).slice(0,8).map(c => c.value)
  }
}

let index: Promise<ReturnType<typeof addressIndex> | null> | undefined
export async function lookup(input: AddressRequest) {
  index ??= mapFile("streets.json").then(bytes => bytes && addressIndex(JSON.parse(bytes.toString())))
  const search = await index
  return search ? search(input) : null
}
