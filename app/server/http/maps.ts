import { z } from "zod"
import { lookup, mapFile } from "../maps.ts"
import { point } from "./common.ts"
import { confirmed, locality, remember, withKnownCep } from "../entrances.ts"
import { cepPattern, numberKey } from "../../src/addresses.ts"
import { onlineLookup, reverseWithGoogle, setOnlineLookup, withGoogle } from "../geocoder.ts"
import { operator, parse, readJson, type Api } from "./context.ts"

const component = z.string().regex(/^\d{1,5}$/).transform(Number)
const tile = z.object({ z: component.pipe(z.int().min(9).max(15)), x: component, y: component })
const number = z.string().max(24)
const address = z.discriminatedUnion("action", [
  z.object({ action: z.literal("search"), query: z.string().trim().min(3).max(240), number: number.optional() }),
  z.object({ action: z.literal("reverse"), point }),
  z.object({ action: z.literal("number"), match: locality, number, cep: z.string().regex(cepPattern).optional() }),
  z.object({ action:z.literal("save"), match:locality, number:number.trim().min(1),
    label:z.string().trim().min(1).max(60), point }),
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

const online = z.object({ enabled: z.boolean() })

export function registerAddresses(app: Api) {
  // Entregas → Áreas: whether the optional Google lookup is configured and switched on. No key is returned.
  app.get("/api/addresses/online", async c => {
    operator(c, "delivery.areas", true)
    return c.json(await onlineLookup())
  })
  app.post("/api/addresses/online", async c => {
    const { actor, deviceId } = operator(c, "delivery.areas", true)
    return c.json(await setOnlineLookup(parse(online, await readJson(c)).enabled, actor, deviceId))
  })
  app.post("/api/addresses", async c => {
    const { actor, deviceId } = operator(c, "orders.create")
    const body = parse(address, await readJson(c))
    if (body.action === "save") {
      if (!body.match.city.trim() || !body.match.district.trim() || numberKey(body.number) === "S/N")
        return c.json({ error:"Informe rua, bairro, município e número para salvar a entrada." },400)
      await remember(body.match, body.number, body.label, body.point, actor, deviceId)
      return c.json({ ok:true })
    }
    const rows = await lookup(body)
    // A map tap on a street with no tagged house nearby may take Google's nearest number on that street.
    if (body.action === "reverse") return c.json(await reverseWithGoogle(rows, body.point))
    if (!body.number) return c.json(rows)
    const known = rows && await confirmed(rows,body.number)
    if (!known || body.action !== "number") return c.json(known)
    // Staff and learned positions first, with the CEP of an earlier delivery. Google only fills
    // a position or CEP the local data lacks, for a chosen street, never while search is typed in.
    return c.json(await withGoogle(await withKnownCep(known, body.number), body.number, body.cep))
  })
}
