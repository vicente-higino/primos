import { z } from "zod"
import { chatFilters, exampleLimit, mistakeKinds, type ChatFilter, type MistakeKind, type WhatsappCommand, type WhatsappOrder } from "../../src/whatsapp/model.ts"
import { limits, type AnswerCommand } from "../../src/whatsapp/answers.ts"
import { textKeys } from "../../src/whatsapp/messages.ts"
import { ordersChanged } from "../live.ts"
import { counting } from "../cash.ts"
import { readConfig } from "../messaging/live/config.ts"
import { correct } from "../messaging/live/correct.ts"
import { answersView, readyAnswers, saveAnswer, tryQuestion } from "../messaging/live/answers.ts"
import { textsView } from "../messaging/live/catalog.ts"
import { command, setStopped } from "../messaging/live/inbox.ts"
import { correction, examples, takeExamples, markMistake, performance, reviewCorrection } from "../messaging/live/performance.ts"
import { loadTexts, saveText } from "../messaging/live/texts.ts"
import { chatProfile, conversation, inbox } from "../messaging/live/view.ts"
import { key, version } from "./common.ts"
import { forbidden, parse, readJson, type Api } from "./context.ts"
import { inboxAccess } from "./messaging.ts"

/** `endPayment`: whoever sends it was told that a payment is open. */
const chat = { chatId: key }, outboundId = key, endPayment = z.literal(true).optional()
const input: z.ZodType<WhatsappCommand> = z.discriminatedUnion("action", [
  z.strictObject({ action: z.enum(["take", "mute"]), ...chat, version, endPayment }),
  z.strictObject({ action: z.enum(["release", "resume", "unmute", "settle"]), ...chat, version }),
  z.strictObject({ action: z.literal("assign"), ...chat, version, login: z.string().regex(/^[a-z0-9._-]{2,32}$/), endPayment }),
  z.strictObject({ action: z.literal("reply"), ...chat, id: z.uuid(), body: z.string().trim().min(1).max(1000).refine(s => !s.includes("\0") && Buffer.from(s).toString() === s), endPayment }),
  z.strictObject({ action: z.literal("discard"), ...chat, outboundId, endPayment }),
  z.strictObject({ action: z.literal("approve"), ...chat, outboundId, body: z.string().trim().min(1).max(4000).refine(s => !s.includes("\0") && Buffer.from(s).toString() === s).optional() }),
  z.strictObject({ action: z.enum(["arrived", "resend"]), ...chat, outboundId }),
  z.strictObject({ action: z.literal("erase"), ...chat, version }),
  z.strictObject({ action: z.literal("discardDraft"), ...chat, version }),
])

const words = (max: number) => z.string().trim().max(max).refine(s => !/[\p{Cc}]/u.test(s))
const order: z.ZodType<WhatsappOrder> = z.strictObject({ ...chat, version, send: z.enum(["customer", "kitchen", "draft"]), type: z.enum(["Delivery", "Pickup"]).nullable(), area: words(80).min(1).nullable(), method: words(80).min(1).nullable(),
  lines: z.array(z.strictObject({ id: words(80).min(1), productId: words(100).min(1), name: words(120), quantity: z.int().min(1).max(60), changes: z.record(z.string().max(120), z.string().max(120)), notes: words(100).optional() })).min(1).max(40),
  address: z.strictObject({ street: words(90), number: words(12), complement: words(60), district: words(60), reference: words(120), city: words(60) }).nullable(), point: z.strictObject({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).nullable(), tender: z.string().regex(/^(\d{1,4}([.,]\d{1,2})?)?$/), name: words(40) })

const written = (max: number) => z.string().max(max).refine(s => Buffer.from(s).toString() === s)
/** Loose here: what is wrong with an answer is said by its own rules. */
const answer: z.ZodType<AnswerCommand> = z.strictObject({ id: z.uuid(), title: written(200), phrases: z.array(written(200)).max(limits.phrases * 2), text: written(2000), active: z.boolean(), seen: z.number().int().min(0).max(2_147_483_647) })

/** One message of the customer in each line. */
const example = z.string().trim().max(exampleLimit).refine(s => !/[\p{Cc}]/u.test(s.replaceAll("\n", "")))
const mistake = z.enum(Object.keys(mistakeKinds) as [MistakeKind, ...MistakeKind[]])
const filter = z.enum(Object.keys(chatFilters) as [ChatFilter, ...ChatFilter[]]).default("all")
/** Where a page ended, as `next` says it: a moment and a chat. */
const after = z.string().regex(/^\d{1,15}\.\d{1,10}$/).transform(text => { const [at, id] = text.split(".").map(Number); return { at: new Date(at), id } }).refine(({ id }) => key.safeParse(id).success).optional()

/** Conversations with real customers. The simulation keeps its own routes, which exist only in a demonstration. */
export function registerWhatsapp(app: Api, demo: boolean) {
  app.get("/api/whatsapp", async c => {
    const { actor, access } = inboxAccess(c)
    return c.json(await inbox(demo, { actor, assign: access["messaging.assign"] && access["messaging.reply"], mayMatch: access["orders.create"], ...parse(z.strictObject({ filter, after }), c.req.query()) }))
  })
  // Names and phones stay out of the address, as in the search of Clientes. It reads only, so a demonstration may too.
  app.post("/api/whatsapp/search", async c => {
    const { actor, access } = inboxAccess(c)
    const { text, after: from } = parse(z.strictObject({ text: words(80).min(1), after }), await readJson(c), "Confira a busca.")
    return c.json(await inbox(demo, { actor, assign: access["messaging.assign"] && access["messaging.reply"], mayMatch: access["orders.create"], find: text, after: from }))
  })
  app.get("/api/whatsapp/chat", async c => {
    const { access } = inboxAccess(c)
    const query = parse(z.strictObject({ id: z.string().transform(Number).pipe(key), before: z.iso.datetime().optional() }), c.req.query())
    const found = await conversation(query.id, access["orders.create"], query.before ? new Date(query.before) : undefined)
    return found ? c.json(found) : c.json({ error: "Conversa não encontrada." }, 404)
  })
  app.get("/api/whatsapp/profile", async c => {
    const { access } = inboxAccess(c)
    const query = parse(z.strictObject({ id: z.string().transform(Number).pipe(key), offset: z.coerce.number().int().min(0).max(1_000_000).default(0) }), c.req.query())
    const found = await chatProfile(query.id, query.offset, access["orders.create"], access["customers.insights"] && !await counting(c.var.staff!))
    return found ? c.json(found) : c.json({ error: "Perfil indisponível." }, 404)
  })
  // Counts, cost and what the team corrected, for whoever controls the agent.
  app.get("/api/whatsapp/performance", async c => {
    if (!inboxAccess(c).access["messaging.automate"]) forbidden()
    return c.json(await performance(Number(parse(z.strictObject({ days: z.enum(["7", "30", "90"]).default("7") }), c.req.query()).days)))
  })
  app.get("/api/whatsapp/examples", async c => {
    if (!inboxAccess(c).access["messaging.automate"]) forbidden()
    const { only } = parse(z.strictObject({ only: z.literal("new").optional() }), c.req.query())
    return c.json(await examples(!only), 200, { "Content-Disposition": 'attachment; filename="whatsapp-learned.json"' })
  })
  app.post("/api/whatsapp/examples", async c => {
    if (demo || !inboxAccess(c).access["messaging.automate"]) forbidden()
    await takeExamples(parse(z.strictObject({ taken: z.array(key).min(1).max(5_000) }), await readJson(c)).taken)
    return c.json({ ok: true })
  })
  app.get("/api/whatsapp/correction", async c => {
    if (!inboxAccess(c).access["messaging.automate"]) forbidden()
    const { id } = parse(z.strictObject({ id: z.string().regex(/^\d+$/).transform(Number).pipe(key) }), c.req.query())
    const found = await correction(id)
    return found ? c.json(found) : c.json({ error: "Esta correção não existe mais." }, 404)
  })
  app.post("/api/whatsapp/correction", async c => {
    const { actor, access } = inboxAccess(c)
    if (demo || !access["messaging.automate"]) forbidden()
    await reviewCorrection(parse(z.strictObject({ id: key, verdict: z.enum(["agent", "customer", "other"]), kind: mistake.optional(), example }), await readJson(c), "Confira o exemplo."), actor)
    ordersChanged()
    return c.json({ ok: true })
  })
  // Only whoever controls the agent says that something was its mistake.
  app.post("/api/whatsapp/mistake", async c => {
    const { actor, access } = inboxAccess(c)
    if (demo || !access["messaging.automate"]) forbidden()
    await markMistake(parse(z.strictObject({ ...chat, kind: mistake, example }), await readJson(c), "Confira o exemplo."), actor)
    ordersChanged()
    return c.json({ ok: true })
  })
  // What the agent says, for whoever controls it. A demonstration only shows it.
  app.get("/api/whatsapp/texts", async c => {
    if (!inboxAccess(c).access["messaging.automate"]) forbidden()
    await loadTexts()
    return c.json(await textsView(!demo))
  })
  app.post("/api/whatsapp/texts", async c => {
    const { actor, access } = inboxAccess(c)
    if (demo || !access["messaging.automate"]) forbidden()
    // The rules of each text are said by the server, in words for whoever wrote it.
    await saveText(parse(z.strictObject({ key: z.enum(textKeys), text: z.string().max(2000).refine(s => Buffer.from(s).toString() === s), seen: z.number().int().min(0).max(2_147_483_647) }), await readJson(c), "Confira o texto."), { actor, deviceId: c.var.device.id })
    return c.json(await textsView(true))
  })
  // Only what may be put in a reply. Writing them is still for whoever controls the agent.
  app.get("/api/whatsapp/ready", async c => {
    if (!inboxAccess(c).access["messaging.reply"]) forbidden()
    return c.json(await readyAnswers())
  })
  app.get("/api/whatsapp/answers", async c => {
    if (!inboxAccess(c).access["messaging.automate"]) forbidden()
    return c.json(await answersView(!demo))
  })
  app.post("/api/whatsapp/answers", async c => {
    const { actor, access } = inboxAccess(c)
    if (demo || !access["messaging.automate"]) forbidden()
    await saveAnswer(parse(answer, await readJson(c), "Confira a resposta."), { actor, deviceId: c.var.device.id })
    return c.json(await answersView(true))
  })
  // Sends and keeps nothing, so a demonstration may too.
  app.post("/api/whatsapp/answers/try", async c => {
    if (!inboxAccess(c).access["messaging.automate"]) forbidden()
    return c.json(await tryQuestion(parse(z.strictObject({ text: words(200).min(1) }), await readJson(c), "Escreva a pergunta.").text))
  })
  app.post("/api/whatsapp", async c => {
    const { actor, access } = inboxAccess(c)
    if (demo || !access["messaging.reply"]) forbidden()
    const body = parse(input, await readJson(c), "Confira a conversa e a mensagem.")
    if (body.action === "assign" && !access["messaging.assign"]) forbidden()
    if ((body.action === "resume" || body.action === "unmute") && !access["messaging.automate"]) forbidden()
    // The order behind an answer is accepted by whoever may register orders.
    if ((body.action === "approve" || body.action === "discardDraft") && !access["orders.create"]) forbidden()
    if ((body.action === "arrived" || body.action === "resend") && !access["messaging.recover"]) forbidden()
    if (body.action === "erase" && !access["customers.consent"]) forbidden()
    await command(body, { actor, assign: access["messaging.assign"] }, await readConfig())
    ordersChanged()
    return c.json({ ok: true })
  })
  // What the agent took down, corrected by the team. Registering it is making an order, and so is putting it before the customer.
  app.post("/api/whatsapp/order", async c => {
    const { actor, access } = inboxAccess(c)
    if (demo || !access["messaging.reply"] || !access["orders.create"]) forbidden()
    const body = parse(order, await readJson(c), "Confira o pedido.")
    if (body.send === "customer" && !access["messaging.automate"]) forbidden()
    return c.json(await correct(body, { actor, deviceId: c.var.device.id, assign: access["messaging.assign"] }, await readConfig()))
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
