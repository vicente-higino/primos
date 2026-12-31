import { z } from "zod"
import { validPeriod } from "../../src/finance.ts"
import type { Permission } from "../../src/permissions.ts"
import { orderKinds, pauses, rejections, textFields, type Pause, type Rejection, type StoreConfig, type TextField } from "../../src/store/config.ts"
import { figures, layers, marks, tops, type Figure, type Look, type Top } from "../../src/store/drawing.ts"
import { dayOf } from "../../src/store/hours.ts"
import { pixKey } from "../../src/store/pix.ts"
import { ordersChanged } from "../live.ts"
import { createLinkCode, unlink } from "../store/accounts.ts"
import { storeView } from "../store/catalog.ts"
import { addImage, archiveImage, deleteImage, fileLimit, imageFile, imageList } from "../store/images.ts"
import { admin, inbox } from "../store/inbox.ts"
import { archiveLink, linkList, saveLink, storePath } from "../store/links.ts"
import { decideReturn, pixSoon } from "../store/charges.ts"
import { accept, annotate, extend, reject } from "../store/orders.ts"
import { chargeLater } from "../store/pix.ts"
import { feedback, indicators, reviewFeedback } from "../store/reports.ts"
import { discardDraft, publish, rollback, saveDraft, schedule, sections, setExtra, setManual, setOpen, setPause, setToday, unschedule } from "../store/state.ts"
import { answerCall, archiveTable, closeTable, openTable, saveTable, tableList } from "../store/tables.ts"
import { counting, refuseWhileCounting } from "../cash.ts"
import { key, method } from "./common.ts"
import { forbidden, InputError, operator, parse, readBounded, readJson, type Api, type RequestContext } from "./context.ts"

const text = (max: number) => z.string().max(max), id = z.string().regex(/^[\w-]{1,64}$/), day = z.union([z.literal(""), z.iso.date()]), cents = z.int().min(0).max(10_000_000), count = z.int().min(0).max(1_000)
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), span = { from: time, to: time }, period = z.strictObject({ days: z.array(z.int().min(1).max(7)).min(1).max(7), ...span })
const picture = z.strictObject({ id: z.uuid(), alt: text(160), x: z.int().min(0).max(100), y: z.int().min(0).max(100) })
const social = (host: string) => z.union([z.literal(""), z.string().max(200).regex(new RegExp(`^https://(www\\.)?${host}/[\\w./-]+$`))])
/** Plain text only. The store never renders what is typed here as markup, and refuses odd control characters. */
const prose = (max: number) => z.string().max(max).regex(/^[^\p{Cc}\p{Co}]*$/u).or(z.string().max(max).refine(v => !/[^\P{Cc}\n]/u.test(v)))
const dates = { startsOn: day, endsOn: day }
const kinds = <T extends z.ZodType>(item: T) => z.strictObject({ delivery: item, pickup: item, table: item })
const tint = z.string().regex(/^#[\da-f]{6}$/), figure = z.strictObject({ figure: z.enum(Object.keys(figures) as [Figure, ...Figure[]]), color: tint.optional() }), look = z.strictObject({ as: z.enum(["none", ...Object.keys(layers), ...Object.keys(marks)] as [Look["as"], ...Look["as"][]]), color: tint, top: z.enum(Object.keys(tops) as [Top, ...Top[]]).optional() })
/** Each part of the configuration. Nothing outside these shapes is saved, and none of them is ever run. */
const parts: { [K in keyof StoreConfig]: z.ZodType<StoreConfig[K]> } = {
  name: text(60), description: text(200), legalName: text(120), document: z.union([z.literal(""), z.string().regex(/^[\d./-]{11,18}$/)]), phone: text(24), whatsapp: z.union([z.literal(""), z.string().regex(/^\d{10,13}$/)]), email: z.union([z.literal(""), z.email().max(120)]), address: text(200),
  instagram: social("instagram\\.com"), facebook: social("facebook\\.com"), color: z.string().regex(/^#[\da-f]{6}$/), logo: picture.nullable(), cover: picture.nullable(),
  announcement: z.strictObject({ text: text(200).min(1), ...dates }).nullable(), banners: z.array(z.strictObject({ picture, title: text(80), path: z.string().regex(storePath), ...dates })).max(8),
  texts: z.strictObject(Object.fromEntries(Object.keys(textFields).map(k => [k, prose(8_000)])) as unknown as Record<TextField, z.ZodType<string>>), faq: z.array(z.strictObject({ question: text(160).min(1), answer: prose(1_500).refine(v => !!v.trim()) })).max(40),
  kinds: kinds(z.boolean()), hours: z.array(period).max(30), pickupHours: z.array(period).max(30).nullable(), special: z.array(z.strictObject({ day: z.iso.date(), spans: z.array(z.strictObject(span)).max(6), note: text(80) })).max(100).refine(list => new Set(list.map(s => s.day)).size === list.length),
  cutoffMinutes: z.int().min(0).max(240), schedule: z.strictObject({ on: z.boolean(), leadMinutes: z.int().min(0).max(2_880), days: z.int().min(0).max(30), slotMinutes: z.int().min(10).max(240), perSlot: count }), prepMinutes: z.int().min(1).max(240).nullable(), keepDays: z.int().min(7).max(1_825),
  limits: z.strictObject({ active: count, interval: z.int().min(5).max(240), perInterval: count, deliveryPerInterval: count, pickupPerInterval: count, units: count, totalCents: cents }), minimumCents: cents,
  areas: z.record(id, z.strictObject({ off: z.boolean().optional(), minimumCents: cents.optional() })), payments: kinds(z.array(method).max(40)), pix: z.strictObject({ on: z.boolean(), key: text(80), name: text(25), city: text(15), method: z.union([z.literal(""), method]), minutes: z.int().min(5).max(120) }).refine(p => !p.key || !!pixKey(p.key)), card: z.strictObject({ on: z.boolean(), method: z.union([z.literal(""), method]), installments: z.int().min(1).max(12), minutes: z.int().min(15).max(120) }), acceptance: z.strictObject({ automatic: z.boolean(), /** Off for a screen opened before it existed. */ fromWhatsApp: z.boolean().default(false), minutes: z.int().min(2).max(60) }),
  categories: z.array(z.strictObject({ name: text(80).min(1), hidden: z.boolean().optional(), description: text(200).optional(), picture: picture.optional(), drawing: figure.optional() })).max(200),
  products: z.record(id, z.strictObject({ hidden: z.boolean().optional(), featured: z.boolean().optional(), not: z.array(z.enum(orderKinds)).max(3).optional(), description: text(400).optional(), aliases: text(200).optional(), labels: z.array(text(40).min(1)).max(8).optional(), pictures: z.array(picture).max(6).optional(), hours: z.array(period).max(14).optional(), position: z.int().min(0).max(10_000).optional(), suggest: z.array(id).max(8).optional(), drawing: figure.optional(), layers: z.array(z.int().min(0).max(999_999_999)).max(200).optional() })),
  drawings: z.strictObject({ on: z.boolean(), looks: z.record(z.string().regex(/^[1-9]\d{0,8}$/), look).refine(all => Object.keys(all).length <= 2_000) }),
  recommend: z.strictObject({ on: z.boolean(), history: z.boolean() }), slips: z.strictObject({ receipt: z.boolean(), packing: z.boolean(), link: z.string().regex(/^[a-z\d]{0,16}$/) }), feedback: z.boolean(), indexed: z.boolean(),
}
const names: Partial<Record<keyof StoreConfig, string>> = { whatsapp: "Use o WhatsApp só com números, com DDD.", instagram: "Use um endereço https://instagram.com/….", facebook: "Use um endereço https://facebook.com/….", document: "Confira o CNPJ.", email: "Confira o e-mail.", hours: "Confira os horários.", special: "Confira as datas especiais.", color: "Escolha uma cor.", pix: "Confira a chave Pix e os dados de quem recebe." }

export function registerStore(app: Api) {
  const who = (c: RequestContext, permission: Permission | Permission[]) => { const { actor, deviceId } = operator(c, permission, true); return { actor, deviceId } }
  const anyStore = ["store.publish", "store.sales", "store.hours", "store.products", "store.content", "store.images", "store.delivery", "store.links"] satisfies Permission[]
  const changed = <T>(c: RequestContext, value: T) => { ordersChanged(); return c.json(value as object) }
  const body = async <T>(c: RequestContext, schema: z.ZodType<T>, message?: string) => parse(schema, await readJson(c), message)

  // ---- Pedidos online
  const orderId = z.strictObject({ id: z.uuid() }), minutes = z.int().min(0).max(120)
  app.get("/api/online", async c => { who(c, "online.view"); return c.json(await inbox(c.req.query("mais") === "1", c.var.access?.["orders.refund"])) })
  app.post("/api/online/accept", async c => { const by = who(c, "online.accept"), { id: order, ...input } = await body(c, orderId.extend({ delay: minutes.optional(), agreed: z.boolean().optional() })); if (input.delay && !c.var.access?.["online.times"]) forbidden(); const done = await accept(order, input, by); pixSoon(); return changed(c, done) })
  // Also for whoever works only at the Caixa, where the Pix is looked for.
  app.post("/api/online/charge-later", async c => { const { actor, deviceId } = operator(c, ["online.accept", "cash.operate"]), input = await body(c, z.strictObject({ orderId: z.string().max(64), revision: z.int().min(0) })); await chargeLater(input.orderId, input.revision, { actor, deviceId }, c.var.device.terminal === "Delivery"); pixSoon(); return changed(c, { ok: true }) })
  // Every refund is someone's decision (owner decision, 2026-12-24).
  app.post("/api/online/pix-return", async c => { const by = who(c, "orders.refund"), input = await body(c, z.discriminatedUnion("kind", [z.strictObject({ kind: z.literal("charge"), id: z.uuid(), send: z.boolean() }), z.strictObject({ kind: z.literal("refund"), id: z.string().regex(/^[1-9]\d{0,8}$/), send: z.boolean() })])); await decideReturn(input, by); pixSoon(); return changed(c, { ok: true }) })
  app.post("/api/online/reject", async c => { const by = who(c, "online.reject"), input = await body(c, orderId.extend({ reason: z.enum(Object.keys(rejections) as [Rejection, ...Rejection[]]), message: text(200), note: text(200) })); await reject(input.id, input.reason, input.message, input.note, by); pixSoon(); return changed(c, { ok: true }) })
  app.post("/api/online/issue", async c => { const by = who(c, "online.accept"), input = await body(c, orderId.extend({ issue: text(200) })); await annotate(input.id, input.issue, by); return changed(c, { ok: true }) })
  app.post("/api/online/extend", async c => { const by = who(c, "online.accept"), input = await body(c, orderId.extend({ minutes: z.int().min(1).max(30) })); await extend(input.id, input.minutes, by); return changed(c, { ok: true }) })
  app.post("/api/online/pause", async c => { const by = who(c, "online.pause"), input = await body(c, z.strictObject({ pause: z.enum(Object.keys(pauses) as [Pause, ...Pause[]]).nullable(), until: z.iso.datetime().nullable() })); await setPause(by, input.pause, input.until ? new Date(input.until) : null); return changed(c, { ok: true }) })
  app.post("/api/online/today", async c => { const by = who(c, "online.pause"), input = await body(c, z.strictObject({ action: z.enum(["close", "open", "normal"]), kinds: z.array(z.enum(orderKinds)).max(3), to: z.iso.datetime().nullable() }).refine(v => v.action !== "open" || v.to)); await setToday(by, input.action, input.kinds, input.to ? new Date(input.to) : null); return changed(c, { ok: true }) })
  app.post("/api/online/extra", async c => { const by = who(c, "online.times"), input = await body(c, z.strictObject({ prep: minutes, travel: minutes })); await setExtra(by, input.prep, input.travel); return changed(c, { ok: true }) })
  app.post("/api/online/manual", async c => { const by = who(c, "online.accept"), { until } = await body(c, z.strictObject({ until: z.iso.datetime().nullable() })); await setManual(by, until ? new Date(until) : null); return changed(c, { ok: true }) })
  app.get("/api/online/tables", async c => { who(c, ["online.view", "store.links"]); return c.json(await tableList()) })
  const table = z.discriminatedUnion("action", [z.strictObject({ action: z.literal("open"), id: key }), z.strictObject({ action: z.literal("close"), id: key }), z.strictObject({ action: z.literal("answer"), id: key }), z.strictObject({ action: z.literal("save"), id: key.nullable(), name: text(30) }), z.strictObject({ action: z.literal("archive"), id: key, archived: z.boolean() })])
  app.post("/api/online/tables", async c => {
    const input = await body(c, table), by = who(c, input.action === "save" || input.action === "archive" ? "store.links" : "online.accept")
    if (input.action === "open") await openTable(by, input.id)
    else if (input.action === "close") await closeTable(by, input.id)
    else if (input.action === "answer") await answerCall(by, input.id)
    else if (input.action === "save") await saveTable(by, input.id, input.name)
    else await archiveTable(by, input.id, input.archived)
    return changed(c, await tableList())
  })

  // ---- Gestão → Loja online
  app.get("/api/online/store", async c => { who(c, anyStore); return c.json(await admin()) })
  app.get("/api/online/preview", async c => { who(c, anyStore); return c.json(await storeView(true)) })
  const version = z.int().min(0)
  app.post("/api/online/store/draft", async c => {
    const { section, values, draftVersion } = await body(c, z.strictObject({ section: z.enum(Object.keys(sections) as [string, ...string[]]), values: z.record(z.string().max(30), z.unknown()), draftVersion: version }))
    const by = who(c, sections[section].needs), clean: Partial<StoreConfig> = {}
    for (const [name, value] of Object.entries(values)) {
      if (!(sections[section].keys as string[]).includes(name)) throw new InputError()
      Object.assign(clean, { [name]: parse(parts[name as keyof StoreConfig] as z.ZodType<unknown>, value, names[name as keyof StoreConfig]) })
    }
    await saveDraft(by, section, clean, draftVersion)
    return c.json(await admin())
  })
  app.post("/api/online/store/publish", async c => { const by = who(c, "store.publish"), input = await body(c, z.strictObject({ draftVersion: version, note: text(120) })); await publish(by, input.draftVersion, input.note); return changed(c, await admin()) })
  app.post("/api/online/store/schedule", async c => { const by = who(c, "store.publish"), input = await body(c, z.strictObject({ draftVersion: version, note: text(120), at: z.iso.datetime() })); await schedule(by, input.draftVersion, input.note, new Date(input.at)); return changed(c, await admin()) })
  app.post("/api/online/store/unschedule", async c => { const by = who(c, "store.publish"); await body(c, z.strictObject({})); await unschedule(by); return changed(c, await admin()) })
  app.post("/api/online/store/rollback", async c => { const by = who(c, "store.publish"), input = await body(c, z.strictObject({ version: key, draftVersion: version })); await rollback(by, input.version, input.draftVersion); return changed(c, await admin()) })
  app.post("/api/online/store/discard", async c => { const by = who(c, "store.publish"), input = await body(c, z.strictObject({ draftVersion: version })); await discardDraft(by, input.draftVersion); return c.json(await admin()) })
  app.post("/api/online/store/open", async c => { const by = who(c, "store.publish"), { accepting } = await body(c, z.strictObject({ accepting: z.boolean() })); await setOpen(by, accepting); return changed(c, await admin()) })

  app.get("/api/online/images", async c => { who(c, ["store.images", "store.content", "store.products"]); return c.json(await imageList()) })
  app.get("/api/online/images/:id", async c => {
    who(c, anyStore)
    const { id: image } = parse(z.object({ id: z.uuid() }), c.req.param()), file = await imageFile(image, Number(c.req.query("w")) || 320)
    return file ? c.body(new Uint8Array(file.data), 200, { "content-type": file.type, "cache-control": "private, max-age=3600" }) : c.notFound()
  })
  // The three widths in one body: four bytes of length before each.
  app.post("/api/online/images", async c => {
    const by = who(c, "store.images"), { name } = parse(z.object({ name: text(120).default("Foto") }), c.req.query()), data = await readBounded(c.req.raw.body, 3 * (fileLimit + 4), "A foto ficou grande demais."), files: Buffer[] = []
    for (let at = 0; at < data.length;) { const size = at + 4 <= data.length ? data.readUInt32BE(at) : 0; if (!size || at + 4 + size > data.length || files.length === 3) throw new InputError("Envie a foto de novo."); files.push(data.subarray(at + 4, at + 4 + size)); at += 4 + size }
    return c.json({ id: await addImage(by, name, files) }, 201)
  })
  app.post("/api/online/images/archive", async c => { const by = who(c, "store.images"), input = await body(c, z.strictObject({ id: z.uuid(), archived: z.boolean() })); await archiveImage(by, input.id, input.archived); return c.json(await imageList()) })
  app.post("/api/online/images/delete", async c => { const by = who(c, "store.images"), input = await body(c, z.strictObject({ id: z.uuid() })); await deleteImage(by, input.id); return c.json(await imageList()) })

  const links = async (c: RequestContext) => { const rows = await linkList(), shown = c.var.access?.["store.analytics"] && !await counting(c.var.staff!); return rows.map(r => shown ? r : { ...r, revenueCents: null, discountCents: null }) }
  app.get("/api/online/links", async c => { who(c, "store.links"); return c.json(await links(c)) })
  app.post("/api/online/links", async c => {
    const by = who(c, "store.links"), input = await body(c, z.discriminatedUnion("action", [z.strictObject({ action: z.literal("save"), code: z.string().max(16).nullable(), name: text(60), path: text(100), campaignId: key.nullable() }), z.strictObject({ action: z.literal("archive"), code: z.string().max(16), archived: z.boolean() })]))
    if (input.action === "save") await saveLink(by, input); else await archiveLink(by, input.code, input.archived)
    return c.json(await links(c))
  })

  const range = (c: RequestContext) => { const { from, to } = parse(z.object({ from: z.iso.date(), to: z.iso.date() }).refine(p => validPeriod(p.from, p.to, dayOf(Date.now()))), c.req.query(), "Escolha até 366 dias, sem datas futuras."); return { from, to } }
  app.get("/api/online/indicators", async c => { who(c, "store.analytics"); const { from, to } = range(c); await refuseWhileCounting(c.var.staff!, to); return c.json(await indicators(from, to)) })
  app.get("/api/online/feedback", async c => { who(c, "store.feedback"); const { from, to } = range(c); return c.json(await feedback(from, to)) })
  app.post("/api/online/feedback", async c => { const by = who(c, "store.feedback"); await reviewFeedback(by, (await body(c, orderId)).id); return c.json({ ok: true }) })

  app.post("/api/online/customers/code", async c => { const by = who(c, "store.customers"); return c.json(await createLinkCode(by, (await body(c, z.strictObject({ customerId: key }))).customerId)) })
  app.post("/api/online/customers/unlink", async c => { const by = who(c, "store.customers"); await unlink(by, (await body(c, z.strictObject({ customerId: key }))).customerId); return c.json({ ok: true }) })
}
