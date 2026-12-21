import { z } from "zod"
import type { GuideCart } from "../../src/guide.ts"
import { advanceGuide } from "../messaging/guide.ts"
import { ordersChanged } from "../live.ts"
import { method, version } from "./common.ts"
import { forbidden, parse, readJson, type Api } from "./context.ts"
import { inboxAccess } from "./messaging.ts"

const text = (max: number) => z.string().max(max).refine(s => !s.includes("\0") && Buffer.from(s).toString() === s)
const cart: z.ZodType<GuideCart> = z.strictObject({
  menuVersion: version, customerVersion: version.optional(), notes: text(200),
  type: z.enum(["Pickup", "Delivery"]), address: text(240), reference: text(160),
  savedLabel: text(40).optional(), areaId: text(100).optional(), areaVersion: version,
  method: z.union([method, z.literal("")]),
  lines: z.array(z.strictObject({
    id: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/), name: text(160), quantity: z.int().min(1).max(1000),
    productId: text(100), changes: z.record(text(240), text(240)), notes: text(140).optional(),
  })).max(100),
})
const base = { conversationId: z.string().min(1).max(64), version }
const command = z.discriminatedUnion("action", [
  z.strictObject({ ...base, action: z.enum(["save", "review"]), cart }),
  z.strictObject({ ...base, action: z.literal("handoff"), cart: cart.optional() }),
  z.strictObject({ ...base, action: z.enum(["confirm", "accept", "discard"]) }),
])
export type GuideCommand = z.infer<typeof command>

export function registerGuide(app: Api) {
  app.post("/api/messaging/guide", async c => {
    const { actor, access } = inboxAccess(c)
    if (!access["orders.create"] || !access["messaging.reply"]) forbidden()
    const input = parse(command, await readJson(c), "Confira o pedido guiado.")
    const result = await advanceGuide(input, { actor, deviceId: c.var.device.id })
    ordersChanged()
    return c.json(result)
  })
}
