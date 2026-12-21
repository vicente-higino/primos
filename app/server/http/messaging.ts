import { kinds } from "../messaging/notices.ts"
import { z } from "zod"
import { simulateAssistance } from "../messaging/ai/assist.ts"
import { ordersChanged } from "../live.ts"
import { agents, history, inbox, simulate, startSimulation } from "../messaging/simulator.ts"
import { cursor, key, version } from "./common.ts"
import { forbidden, operator, parse, readJson, type Api, type RequestContext } from "./context.ts"

const conversationId = z.string().min(1).max(64)
const control = { conversationId, version }
const action = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("start") }),
  z.strictObject({ action: z.literal("consent"), ...control, enabled: z.boolean() }),
  z.strictObject({ action: z.literal("switch"), ...control, kind: z.enum([...kinds, "template"] as const), enabled: z.boolean() }),
  z.strictObject({ action: z.literal("outcome"), ...control, outcome: z.enum(["sent", "failed", "limited", "uncertain"]) }),
  z.strictObject({ action: z.enum(["approve", "retry", "deliver", "read"]), ...control, noticeId: key }),
  z.strictObject({ action: z.literal("message"), conversationId, recapId: key.optional(),
    eventId: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
    origin: z.enum(["customer", "phone", "staff", "companion", "web"]),
    kind: z.enum(["text", "photo", "voice", "location"]).default("text"),
    body: z.string().trim().min(1).max(1000).refine(s => !s.includes("\0") && Buffer.from(s).toString() === s) }),
  z.strictObject({ action: z.literal("assign"), ...control, login: z.string().regex(/^[a-z0-9._-]{2,32}$/) }),
  z.strictObject({ action: z.enum(["take", "release", "automatic", "resumeAi", "disconnect", "reconnect", "replay"]), ...control }),
])
export type ChatCommand = Exclude<z.infer<typeof action>, { action: "start" }>

export function inboxAccess(c: RequestContext) {
  const { actor, access } = operator(c, "messaging.view", true)
  if (!access["orders.view"] || c.var.device.station) forbidden()
  return { actor, access }
}

export function registerMessaging(app: Api) {
  app.post("/api/messaging/ai", async c => {
    const { actor, access } = inboxAccess(c)
    if (!access["orders.create"] || !access["messaging.reply"]) forbidden()
    const input = parse(z.strictObject({
      failure: z.enum(["timeout", "limited"]).optional(),
      ...control, messageId: key, menuVersion: version, stockVersion: version, consent: z.literal(true), apply: z.literal(true).optional(),
    }), await readJson(c), "Autorize a análise da mensagem atual.")
    if (input.failure && (input.apply || !access["messaging.recover"])) forbidden()
    const result = await simulateAssistance(input, actor)
    if (input.apply || "paused" in result) ordersChanged()
    return c.json(result)
  })
  app.get("/api/messaging", async c => {
    const { access } = inboxAccess(c)
    return c.json(await inbox(access["orders.create"] && access["messaging.reply"]))
  })
  app.get("/api/messaging/history", async c => {
    inboxAccess(c)
    const query = parse(z.strictObject({ conversationId, before: cursor.unwrap() }), c.req.query())
    return c.json(await history(query.conversationId, query.before))
  })
  app.get("/api/messaging/agents", async c => {
    const { access } = inboxAccess(c)
    if (!access["messaging.assign"] || !access["messaging.reply"]) forbidden()
    return c.json(await agents())
  })
  app.post("/api/messaging", async c => {
    const { actor, access } = inboxAccess(c)
    if (!access["messaging.reply"]) forbidden()
    const input = parse(action, await readJson(c), "Confira a conversa e a mensagem.")
    if (input.action === "start") await startSimulation()
    else {
      if (input.action === "assign" && !access["messaging.assign"]) forbidden()
      if (input.action === "resumeAi" && !access["orders.create"]) forbidden()
      if (input.action === "automatic" && !access["messaging.automate"]) forbidden()
      if (["disconnect", "reconnect", "replay"].includes(input.action) && !access["messaging.recover"]) forbidden()
      if (["switch", "outcome", "retry", "deliver", "read"].includes(input.action) && !access["messaging.automate"]) forbidden()
      if (input.action === "message" && input.recapId) {
        if (!access["orders.create"] || input.origin !== "customer" || input.kind !== "text") forbidden()
      }
      await simulate(input, actor, access["messaging.assign"])
    }
    ordersChanged()
    return c.json({ ok: true })
  })
}
