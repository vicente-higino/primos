import { createReadStream, mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { createInterface } from "node:readline"
import { normalize } from "../src/search.ts"

const root = process.argv[2]
const output = join(root, "cells")
mkdirSync(output, { recursive: true })
const streets = new Map()
const cells = new Map()
const input = createInterface({ input: createReadStream(join(root, "addresses.jsonl")) })
for await (const line of input) {
  const [street, district, city, number, points, source] = JSON.parse(line)
  const key = normalize([street, district, city].join("|"))
  if (!streets.has(key)) {
    const [lng, lat] = points[Math.floor(points.length / 2)]
    streets.set(key, { id: streets.size, street, district, city, point: { lng, lat }, numbers: [] })
  }
  const row = streets.get(key)
  const [lng, lat] = points[0]
  if (Array.isArray(source)) {
    (row.ranges ??= []).push([...source, points])
    continue
  }
  if (number) row.numbers.push([number, lng, lat, source])
  // Store paths once per intersected search cell, with a margin for near-edge taps.
  const xs = points.map(p => p[0]), ys = points.map(p => p[1])
  for (let x = Math.floor((Math.min(...xs) - .002) * 50); x <= Math.floor((Math.max(...xs) + .002) * 50); x++)
    for (let y = Math.floor((Math.min(...ys) - .002) * 50); y <= Math.floor((Math.max(...ys) + .002) * 50); y++) {
      const cell = x + "_" + y
      if (!cells.has(cell)) cells.set(cell, [])
      cells.get(cell).push(JSON.stringify([row.id, number, points]))
    }
}
for (const [key, rows] of cells) writeFileSync(join(output, key + ".json"), "[" + rows.join(",") + "]")
writeFileSync(join(root, "streets.json"), JSON.stringify([...streets.values()]))
console.log("Streets by district:", streets.size, "Reverse search cells:", cells.size)
