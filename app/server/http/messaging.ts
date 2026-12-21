import { z } from "zod"
import { ordersChanged } from "../live.ts"
import { inbox, simulate, startSimulation } from "../messaging/simulator.ts"
import { forbidden, InputError, operator, parse, readJson, type Api, type RequestContext } from "./context.ts"

const action = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("start") }),
  z.strictObject({ action: z.literal("message"), conversationId: z.string().min(1).max(64),
    eventId: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/), origin: z.enum(["customer", "phone", "staff"]),
    body: z.string().trim().min(1).max(1000) }),
])

export function inboxAccess(c: RequestContext) {
  const { actor, access } = operator(c, "messaging.view", true)
  if (!access["orders.view"] || c.var.device.station) forbidden()
  return { actor, access }
}

export function registerMessaging(app: Api) {
  app.get("/api/messaging", async c => {
    inboxAccess(c)
    return c.json(await inbox())
  })
  app.post("/api/messaging", async c => {
    const { actor, access } = inboxAccess(c)
    if (!access["messaging.reply"]) forbidden()
    const input = parse(action, await readJson(c), "Confira a conversa e a mensagem.")
    if (input.action === "start") await startSimulation()
    else {
      const { conversationId, eventId, body, origin } = input
      if (!await simulate({ conversationId, eventId, body, origin }, actor))
        throw new InputError("Conversa ou mensagem inválida. Atualize a lista.", 409)
    }
    ordersChanged()
    return c.json({ ok: true })
  })
}
