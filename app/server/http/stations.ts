import { z } from "zod"
import { ordersChanged } from "../live.ts"
import type { StationsView } from "../../src/stations.ts"
import { changeStations, managedStations, paperKitchen, unprintedStations } from "../stations.ts"
import { station, version } from "./common.ts"
import { operator, parse, readJson, type Api } from "./context.ts"

const name = z.string().transform(value => value.trim().replace(/\s+/g, " ")).pipe(z.string().min(2).max(30))
const command = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("paper"), paper: z.boolean() }),
  z.strictObject({ action: z.literal("create"), name }),
  z.strictObject({ action: z.literal("rename"), id: station, version, name }),
  z.strictObject({ action: z.literal("archive"), id: station, version, archived: z.boolean() }),
  z.strictObject({ action: z.literal("reorder"), ids: z.array(station).min(1).max(24) }),
])

const view = async (): Promise<StationsView> => ({ stations: await managedStations(), paper: await paperKitchen(), unprinted: await unprintedStations() })

export function registerStations(app: Api) {
  app.get("/api/stations", async c => {
    operator(c, "stations.manage", true)
    return c.json(await view())
  })
  app.post("/api/stations", async c => {
    const { actor, deviceId } = operator(c, "stations.manage", true)
    await changeStations(parse(command, await readJson(c), "Confira o nome da estação."), { actor, deviceId })
    ordersChanged()
    return c.json(await view())
  })
}
