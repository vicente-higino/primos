import { z } from "zod"
import { lookup, mapFile } from "../maps.ts"
import { point } from "./common.ts"
import { operator, parse, readJson, type Api } from "./context.ts"

const component = z.string().regex(/^\d{1,5}$/).transform(Number)
const tile = z.object({ z: component.pipe(z.int().min(9).max(15)), x: component, y: component })
const number = z.string().max(24)
const address = z.discriminatedUnion("action", [
  z.object({ action: z.literal("search"), query: z.string().trim().min(3).max(240), number: number.optional() }),
  z.object({ action: z.literal("reverse"), point }),
  z.object({ action: z.literal("number"), match: z.object({
    street: z.string().max(240), district: z.string().max(240), city: z.string().max(240),
  }), number }),
])

// Base tiles contain public OSM data only. Never mix order pins or area polygons into them.
export function registerBaseMap(app: Api) {
  app.get("/api/map/info", async c => {
    const data = await mapFile("manifest.json")
    return c.json(data ? JSON.parse(data.toString()) : null)
  })
  app.get("/api/map/tiles/:z/:x/:y", async c => {
    const { z, x, y } = parse(tile, c.req.param())
    const bytes = await mapFile("tiles/" + [z,x,y].join("-") + ".pbf.gz")
    if (!bytes) return c.body(null, 204)
    return c.body(bytes, 200, {
      "content-type": "application/vnd.mapbox-vector-tile",
      "content-encoding": "gzip", "cache-control": "public, max-age=86400",
    })
  })
}

export function registerAddresses(app: Api) {
  app.post("/api/addresses", async c => {
    operator(c, "sell")
    return c.json(await lookup(parse(address, await readJson(c))))
  })
}
