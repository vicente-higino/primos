import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { gzipSync } from "node:zlib"
import GeoJSONVT from "geojson-vt"
import pbf from "vt-pbf"

const root = process.argv[2]
const blocks = join(root, "blocks")
const output = join(root, "tiles")
mkdirSync(output, { recursive: true })
let count = 0
for (const name of readdirSync(blocks)) {
  const overview = name === "overview.jsonl"
  const [col, row] = name.replace(".jsonl", "").split("-").map(Number)
  const features = readFileSync(join(blocks, name), "utf8").trim().split("\n").map(line => {
    const [kind, label, points, type] = JSON.parse(line)
    const coordinates = type === "Point" ? points[0] : type === "Polygon" ? [points] : points
    return { type: "Feature", properties: { kind, label }, geometry: { type, coordinates } }
  })
  const maxZoom = overview ? 11 : 15
  const index = new GeoJSONVT({ type: "FeatureCollection", features }, {
    maxZoom, indexMaxZoom: 0, tolerance: 3, extent: 4096, buffer: 64,
  })
  function tile(z, x, y) {
    const data = index.getTile(z, x, y)
    if (!data) return
    if (z >= 9) {
      const visible = data.features.filter(f => {
        switch (f.tags.kind) {
          case "number": return z >= 15
          case "building": return z >= 14
          case "landmark": return z >= 14
          case "river": return z >= 11
          default: return true
        }
      })
      if (visible.length) {
        const bytes = pbf.fromGeojsonVt({ base: { features: visible } }, { version: 2 })
        writeFileSync(join(output, [z,x,y].join("-") + ".pbf.gz"), gzipSync(bytes))
        count++
      }
    }
    if (z < maxZoom) {
      for (const dx of [0,1]) for (const dy of [0,1]) tile(z + 1, x * 2 + dx, y * 2 + dy)
    }
  }
  if (overview) tile(0, 0, 0)
  else tile(12, col, row)
}
if (!count) throw new Error("No tiles generated")
writeFileSync(join(root, "manifest.json"), JSON.stringify({
  bounds: JSON.parse(readFileSync(join(root, "bounds.json"), "utf8")), count, revision: Date.now(),
}))
console.log("Vector tiles:", count)
