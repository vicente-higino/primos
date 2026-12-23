import { z } from "zod"
import { discardDraft, listDrafts, openDraft, saveDraft } from "../drafts.ts"
import { key, method, point, source, version } from "./common.ts"
import { InputError, operator, parse, readJson, type Api, type RequestContext } from "./context.ts"

// Half-typed values are expected here. The order itself is checked again when it is sent.
const text = (limit: number) => z.string().max(limit)
const street = z.object({ street: text(240), city: text(120), district: text(120) })
const delivery = z.object({
  phone: text(24), address: text(500), reference: text(160), fee: text(20), minutes: z.number().min(0).max(100_000),
  collection: z.union([method, z.literal("prepaid")]), tendered: text(20), paid: method.optional(),
  paidTerminal: text(40).optional(), paidConfirmed: z.boolean().optional(),
  manualFee: z.boolean().optional(), areaId: text(100).optional(), areaVersion: version.optional(), point: point.optional(),
  draft: z.object({ text: text(500), number: text(40), extra: text(160), match: street.optional(), cep: text(20).optional(),
    pending: z.enum(["reverse", "number"]).optional(), review: text(200).optional(), label: text(100).optional(), correctionLabel: text(100).optional() }).optional(),
})
const sale = z.object({
  // What was asked for, never a price: the offers are read again when the draft is continued.
  benefits: z.object({ codes: z.array(text(40)).max(5), rewards: z.array(z.object({ offerId: key, grantId: key.optional() })).max(5), choices: z.array(key).max(5), cashback: z.int().min(0).max(99_999_999) }).optional(),
  source, orderType: z.enum(["Dine in", "Pickup", "Delivery"]), customer: text(160), customerId: key.optional(), chatMessageId: key.optional(),
  delivery: delivery.optional(), remember: z.object({ on: z.boolean(), label: text(40) }), notes: text(200),
  unavailable: z.array(text(200)).max(100).optional(),
  lines: z.array(z.object({
    id: z.string().min(1).max(100), productId: z.string().min(1).max(100), name: text(200), quantity: z.int().min(1).max(1000),
    changes: z.record(text(300), text(200)), notes: text(140).optional(), price: z.number().nonnegative(), detail: text(5000), flag: text(2000).optional(),
  })).max(100),
})
const holder = z.string().min(1).max(64)
const path = z.object({ id: z.string().min(1).max(100) })
const save = z.object({ holder, seq: z.int().positive().max(2147483647), sale })

export function registerDrafts(app: Api, demo: boolean) {
  const owner = (c: RequestContext) => {
    const { actor, deviceId } = operator(c, "orders.create")
    return { login: actor, deviceId }
  }
  app.get("/api/drafts", async c => c.json({ drafts: await listDrafts(owner(c)) }))
  app.put("/api/drafts/:id", async c => {
    const who = owner(c)
    const { id } = parse(path, c.req.param())
    const body = parse(save, await readJson(c), "Não foi possível guardar o pedido.")
    return c.json(await saveDraft(who, id, body.holder, body.seq, body.sale))
  })
  app.post("/api/drafts/:id/open", async c => {
    const who = owner(c)
    const { id } = parse(path, c.req.param())
    const body = parse(z.object({ holder }), await readJson(c))
    const { access, device } = c.var
    const opened = await openDraft(who, id, body.holder, demo && !device.terminal && !!access?.["messaging.view"] && access["orders.view"])
    if (!opened) throw new InputError("Este pedido já foi enviado, descartado ou expirou.", 409)
    return c.json(opened)
  })
  app.delete("/api/drafts/:id", async c => {
    await discardDraft(owner(c), parse(path, c.req.param()).id)
    return c.json({ ok: true })
  })
}
