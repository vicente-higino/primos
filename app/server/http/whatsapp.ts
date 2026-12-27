import { z } from "zod"
import type { WhatsappCommand } from "../../src/whatsapp/model.ts"
import { ordersChanged } from "../live.ts"
import { readConfig } from "../messaging/live/config.ts"
import { command, setStopped } from "../messaging/live/inbox.ts"
import { conversation, inbox } from "../messaging/live/view.ts"
import { key, version } from "./common.ts"
import { forbidden, parse, readJson, type Api } from "./context.ts"
import { inboxAccess } from "./messaging.ts"

const chat = { chatId: key }, outboundId = key
const input: z.ZodType<WhatsappCommand> = z.discriminatedUnion("action", [
  z.strictObject({ action: z.enum(["take", "release", "resume", "mute", "unmute"]), ...chat, version }),
  z.strictObject({ action: z.literal("assign"), ...chat, version, login: z.string().regex(/^[a-z0-9._-]{2,32}$/) }),
  z.strictObject({ action: z.literal("reply"), ...chat, id: z.uuid(), body: z.string().trim().min(1).max(1000).refine(s => !s.includes("\0") && Buffer.from(s).toString() === s) }),
  z.strictObject({ action: z.enum(["approve", "discard", "arrived", "resend"]), ...chat, outboundId }),
  z.strictObject({ action: z.literal("erase"), ...chat, version }),
])

/** Conversations with real customers. The simulation keeps its own routes, which exist only in a demonstration. */
export function registerWhatsapp(app: Api, demo: boolean) {
  app.get("/api/whatsapp", async c => {
    const { access } = inboxAccess(c)
    return c.json(await inbox(demo, access["messaging.assign"] && access["messaging.reply"]))
  })
  app.get("/api/whatsapp/chat", async c => {
    inboxAccess(c)
    const query = parse(z.strictObject({ id: z.string().transform(Number).pipe(key), before: z.iso.datetime().optional() }), c.req.query())
    const found = await conversation(query.id, query.before ? new Date(query.before) : undefined)
    return found ? c.json(found) : c.json({ error: "Conversa não encontrada." }, 404)
  })
  app.post("/api/whatsapp", async c => {
    const { actor, access } = inboxAccess(c)
    if (demo || !access["messaging.reply"]) forbidden()
    const body = parse(input, await readJson(c), "Confira a conversa e a mensagem.")
    if (body.action === "assign" && !access["messaging.assign"]) forbidden()
    if ((body.action === "resume" || body.action === "unmute") && !access["messaging.automate"]) forbidden()
    // The order behind an answer is accepted by whoever may register orders.
    if (body.action === "approve" && !access["orders.create"]) forbidden()
    if ((body.action === "arrived" || body.action === "resend") && !access["messaging.recover"]) forbidden()
    if (body.action === "erase" && !access["customers.consent"]) forbidden()
    await command(body, { actor, assign: access["messaging.assign"] }, await readConfig())
    ordersChanged()
    return c.json({ ok: true })
  })
  // Whoever answers customers may stop it. Starting again is for whoever controls it.
  app.post("/api/whatsapp/stop", async c => {
    const { actor, access } = inboxAccess(c), { stopped } = parse(z.strictObject({ stopped: z.boolean() }), await readJson(c))
    if (demo || !(stopped ? access["messaging.reply"] || access["messaging.automate"] : access["messaging.automate"])) forbidden()
    await setStopped(stopped, { actor, deviceId: c.var.device.id })
    ordersChanged()
    return c.json({ ok: true })
  })
}
