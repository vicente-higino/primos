import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import type { AddressMatch, AddressRequest } from "../src/addresses.ts"
import type { Point } from "../src/areas.ts"
import { normalize } from "../src/search.ts"
import { numberKey } from "../src/addresses.ts"

const root = fileURLToPath(new URL("../data/maps/", import.meta.url))
type Range = [number, number, "odd" | "even" | "all", [number,number][]]
type Street = Omit<AddressMatch, "number"> & {
  numbers: [string, number, number, ("entrance" | null)?][]
  ranges?: Range[]
}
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

function interpolate([start,end,mode,path]: Range, number: number) {
  if (start === end || number <= Math.min(start,end) || number >= Math.max(start,end)) return
  if (mode !== "all" && [start,end,number].some(n => n%2 !== (mode === "odd" ? 1 : 0))) return
  const lengths = path.slice(1).map(([x,y],i) =>
    Math.hypot((x-path[i][0])*Math.cos(y*Math.PI/180),y-path[i][1]))
  let remaining = lengths.reduce((sum,n) => sum+n,0) * (number-start)/(end-start)
  for (const [i,length] of lengths.entries()) {
    if (length && remaining <= length) {
      const [x,y] = path[i], [u,v] = path[i+1]
      return { lng:x+(u-x)*remaining/length, lat:y+(v-y)*remaining/length }
    }
    remaining -= length
  }
}

function refine(row: Street, number = ""): AddressMatch {
  const key = numberKey(number)
  if (!key || key === "S/N") return match(row)
  const hits = row.numbers.filter(([n]) => numberKey(n) === key)
  const doors = hits.filter(hit => hit[3] === "entrance")
  const choices = doors.length ? doors : hits
  if (choices.length > 1) return { ...match(row), source:"ambiguous" }
  if (choices.length) {
    const [n,lng,lat,source] = choices[0]
    return { ...match(row,n,{lng,lat}), source:source ?? undefined }
  }
  if (/^\d+$/.test(key)) {
    const estimates = row.ranges?.map(range => interpolate(range, Number(key))).filter(p => !!p)
    if (estimates?.length === 1) return { ...match(row,number,estimates[0]), source:"estimate" }
  }
  return match(row)
}

/** Metres from a point to the closest part of a path. */
function distanceTo(point: Point, path: [number, number][]) {
  const dx = 111320 * Math.cos(point.lat * Math.PI / 180)
  let [x, y] = path[0], best = Infinity
  for (const [lng, lat] of path) {
    const a = (x-point.lng)*dx, b = (y-point.lat)*111320
    const u = (lng-x)*dx, v = (lat-y)*111320
    const t = Math.max(0, Math.min(1, -(a*u+b*v)/(u*u+v*v || 1)))
    best = Math.min(best, Math.hypot(a+t*u, b+t*v))
    x = lng
    y = lat
  }
  return best
}

// Project the tap onto each nearby segment in metres. A tagged house within
// 15 m is a suggestion only. Never extrapolate house numbers along a road.
export function nearest(point: Point, cells: Cell, rows: Street[]) {
  let house: AddressMatch | undefined, road: AddressMatch | undefined
  let bestHouse = 15, bestRoad = 120
  for (const [id, number, path] of cells) {
    if (!rows[id]) continue
    const distance = distanceTo(point, path)
    if (number && distance < bestHouse) {
      bestHouse = distance
      house = match(rows[id], number, point)
    } else if (!number && distance < bestRoad) {
      bestRoad = distance
      road = match(rows[id], "", point)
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

let index: Promise<{ rows: Street[]; search: ReturnType<typeof addressIndex>; districts: Set<string> } | null> | undefined
const loaded = () => index ??= mapFile("streets.json").then(bytes => {
  if (!bytes) return null
  const rows: Street[] = JSON.parse(bytes.toString())
  return { rows, search: addressIndex(rows), districts: new Set(rows.map(row => normalize(row.district))) }
})
/** Recognising the district does not verify a street or locate a house. */
export async function knownDistrict(name: string) {
  return (await loaded())?.districts.has(normalize(name)) ?? false
}
export async function lookup(input: AddressRequest) {
  const map = await loaded()
  return map ? map.search(input) : null
}

export const metresBetween = (a: Point, b: Point) => Math.hypot((a.lng - b.lng) * Math.cos(a.lat * Math.PI / 180), a.lat - b.lat) * 111320
/** Names of the streets with any stretch this close to a point. The distance must be smaller than a cell. */
export async function streetsWithin(point: Point, metres: number) {
  const map = await loaded(), names = new Set<string>()
  if (!map) return names
  const dy = metres / 111320, dx = dy / Math.cos(point.lat * Math.PI / 180)
  const files = new Set([-dx, dx].flatMap(x => [-dy, dy].map(y => Math.floor((point.lng + x) * 50) + "_" + Math.floor((point.lat + y) * 50))))
  for (const file of files) {
    const bytes = await mapFile("cells/" + file + ".json")
    for (const [id, number, path] of bytes ? JSON.parse(bytes.toString()) as Cell : [])
      if (!number && map.rows[id] && !names.has(map.rows[id].street) && distanceTo(point, path) <= metres) names.add(map.rows[id].street)
  }
  return names
}
