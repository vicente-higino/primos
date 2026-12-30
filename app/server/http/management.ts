import { z } from "zod"
import { movementLabels, units } from "../../src/stock.ts"
import { permissionList } from "../../src/permissions.ts"
import { db } from "../db.ts"
import { changeInventory, inventory } from "../inventory.ts"
import { stockForecast } from "../forecast.ts"
import { productionBoard, recordProduction } from "../production.ts"
import { coverageChoices } from "../../src/forecast.ts"
import { changeStockCount, stockCount } from "../stockCount.ts"
import { lossBoard, recordLoss } from "../losses.ts"
import { ordersChanged } from "../live.ts"
import { manage, managerData } from "../manager.ts"
import { approve, approvers, setPin } from "../approval.ts"
import { fullReport } from "../finance.ts"
import { counting, refuseWhileCounting } from "../cash.ts"
import { financialDate, validPeriod } from "../../src/finance.ts"
import { productReport } from "../profit.ts"
import { peakReport } from "../peaks.ts"
import { orderTypes, sources, type ProductReport } from "../../src/analysis.ts"
import { timesReport } from "../times.ts"
import { dayParts, periods, weekParts } from "../../src/times.ts"
import { restoreDemoOrders } from "../orders.ts"
import { cursor, key, station, version } from "./common.ts"
import { forbidden, operator, parse, readJson, type Api, type RequestContext } from "./context.ts"

const login = z.string()
const approversQuery = z.object({ for: z.string().max(80).transform(v => v.split(",")).pipe(z.array(z.enum(["orders.cancel", "orders.refund", "orders.courtesy", "orders.discount", "promotions.override"])).min(1).max(5)) })
const password = z.string().optional()
const roleId = key
const roleName = z.string().max(80)
const courier = z.union([z.strictObject({ id: key }), z.strictObject({ name: z.string().max(80) })]).optional()
const permissions = z.array(z.enum(permissionList)).max(permissionList.length)
const roleVersion = z.number().int().positive()
const management = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add"), login, roleId, password, courier }),
  z.object({ action: z.literal("reset"), login, password }),
  z.object({ action: z.literal("disable"), login }),
  z.object({ action: z.literal("clearPin"), login }),
  z.object({ action: z.literal("role"), login, roleId, courier }),
  z.object({ action: z.literal("createRole"), name: roleName, permissions }),
  z.object({ action: z.literal("updateRole"), id: key, version: roleVersion, name: roleName, permissions }),
  z.object({ action: z.literal("archiveRole"), id: key, version: roleVersion, archived: z.boolean() }),
  z.object({ action: z.literal("deleteRole"), id: key, version: roleVersion }),
  z.object({ action: z.literal("revokeSession"), id: key }),
  z.object({ action: z.literal("revokeDevice"), id: z.string() }),
  z.object({ action: z.literal("approveOutside"), id: z.string(), login: z.string().max(32) }),
  z.object({ action: z.literal("rename"), id: z.string(), name: z.string() }),
  z.object({ action: z.literal("stations"), id: z.string(), stations: z.array(station).min(1).max(24) }),
])
const pinInput = z.object({ secret: z.string().max(128), pin: z.string().regex(/^\d{4,8}$/) })
const query = z.object({
  item: cursor, before: cursor,
  kind: z.string().refine(k => !k || Object.hasOwn(movementLabels, k)).optional(),
})
const financeQuery = z.strictObject({ from: z.iso.date(), to: z.iso.date() })
  .refine(({ from, to }) => validPeriod(from, to, financialDate(Date.now())))
const comparison = { from: z.iso.date(), to: z.iso.date(), compareFrom: z.iso.date().optional(), compareTo: z.iso.date().optional() }
const comparable = ({ from, to, compareFrom, compareTo }: { from: string; to: string; compareFrom?: string; compareTo?: string }) => {
  const today = financialDate(Date.now())
  return validPeriod(from, to, today) && (compareFrom && compareTo ? validPeriod(compareFrom, compareTo, today) : compareFrom === compareTo)
}
const comparedQuery = z.strictObject(comparison).refine(comparable)
const peakQuery = z.strictObject({ ...comparison, source: z.enum(sources).optional(), type: z.enum(orderTypes).optional() }).refine(comparable)
const timesQuery = z.object({
  days: z.enum(["7", "28", "90"]).default("28").transform(value => Number(value) as typeof periods[number]),
  part: z.enum(dayParts).default("all"),
  week: z.enum(weekParts).default("all"),
})
const quantity = z.string().regex(/^\d{1,9}([.,]\d{1,3})?$/)
const cost = z.string().regex(/^\d{1,9}([.,]\d{1,6})?$/)
const total = z.string().regex(/^\d{1,9}([.,]\d{1,2})?$/)
const requestId = z.uuid(), expiresOn = z.iso.date().optional()
const recipe = z.object({ yield: z.number(), parts: z.array(z.object({ id: key, quantity: z.number() })).max(40) })
/** What the person saw when deciding goes in `expected` or `seen`. Orders in between never refuse the rest. */
const stock = z.discriminatedUnion("action", [
  z.object({ action: z.literal("supplier"), requestId, id: key.optional(), seen: version.optional(), name: z.string(), contact: z.string(), active: z.boolean() }),
  // Open a catalog ingredient by id, or register a new one by name and unit.
  z.object({ action: z.literal("opening"), requestId, id: key.optional(), name: z.string().optional(), unit: z.enum(units).optional(), minimum: quantity, cost, quantity, expiresOn }),
  z.object({ action: z.literal("configure"), requestId, id: key, minimum: quantity, cost, reason: z.string(), expected: z.object({ cost: z.number(), minimum: z.number() }) }),
  // Without an id, the general coverage. With one, null returns the ingredient to it.
  z.object({ action: z.literal("coverage"), requestId, id: key.optional(), days: z.literal(coverageChoices).nullable() })
    .refine(body => body.id !== undefined || body.days !== null),
  z.object({ action: z.literal("receipt"), requestId, id: key, seen: version, quantity, reference: z.string(), expiresOn }),
  z.object({ action: z.literal("expiry"), requestId, entries: z.array(z.object({ id: key, expiresOn: z.iso.date().nullable() })).min(1).max(100) }),
  z.object({ action: z.literal("purchase"), requestId, id: key, quantity, supplierId: key, total, reference: z.string() }),
  z.object({ action: z.literal("closePurchase"), requestId, id: key, seen: version, reason: z.string() }),
  // What one batch of an ingredient made here takes and yields. A null yield removes the recipe.
  z.object({ action: z.literal("recipe"), requestId, id: key, yield: quantity.nullable(), parts: z.array(z.object({ id: key, quantity })).max(40), expected: recipe.nullable() }),
  z.object({ action: z.literal("undoProduction"), requestId, id: key, reason: z.string() }),
  z.object({ action: z.literal("count"), requestId, id: key, quantity, expected: z.number(), reason: z.string() }),
  z.object({ action: z.enum(["waste", "spoilage", "add", "remove"]), requestId, id: key, quantity, reason: z.string() }),
])
const count = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), requestId }),
  // A null quantity takes the ingredient off the list.
  z.object({ action: z.literal("line"), requestId, countId: key, id: key, quantity: quantity.nullable() }),
  z.object({ action: z.enum(["apply", "discard"]), requestId, countId: key, seen: version }),
])
const approval = z.object({ login: z.string().max(32), pin: z.string().regex(/^\d{4,8}$/) }).optional()
const batch = z.object({ requestId, id: key, batches: quantity, quantity, recipe, expiresOn, approval })
const loss = z.object({ requestId, id: key, kind: z.enum(["waste", "spoilage"]), quantity, reason: z.string().max(160), approval })

const sections = ["payments.manage", "payments.reconcile", "credit.view", "credit.manage", "printers.manage", "settings.manage", "data.manage", "reports.view", "staff.manage", "devices.manage", "stations.manage", "audit.view"] as const

/** Nobody is signed in on a kitchen screen, so the cook answers for the record with their own PIN. */
async function cook(c: RequestContext, needed: "stock.produce" | "stock.waste", signed: z.infer<typeof approval>) {
  const { station, id: deviceId } = c.var.device
  if (!station) return operator(c, [needed, "stock.manage"], true)
  if (!signed) forbidden()
  return { actor: await approve(signed, needed, "", deviceId, "Confira o usuário e o PIN."), deviceId }
}

function manager(c: RequestContext) {
  const { actor, deviceId, access } = operator(c, [...sections], true)
  return { identity: { login: actor, deviceId, hash: c.var.sessionHash }, access }
}

export function registerManagement(app: Api, demo: boolean) {
  app.get("/api/manager", async c => {
    const { identity, access } = manager(c)
    return c.json(await managerData(identity, access, access["reports.view"] && !!await counting(c.var.staff!)))
  })
  app.post("/api/manager", async c => {
    // manage() re-checks staff.manage or devices.manage inside its transaction.
    const { identity } = manager(c)
    const result = await manage(parse(management, await readJson(c)), identity)
    ordersChanged()
    return c.json(result)
  })
  app.get("/api/manager/finance", async c => {
    const { access, staff } = operator(c, "reports.view", true)
    const { from, to } = parse(financeQuery, c.req.query(), "Escolha até 366 dias, sem datas futuras.")
    await refuseWhileCounting(staff, to)
    return c.json(await fullReport(from, to, access))
  })
  // Contribution per product and orders by hour. Aggregates only, no customer data.
  app.get("/api/manager/products", async c => {
    const { access, staff } = operator(c, "reports.view", true)
    const { from, to, compareFrom, compareTo } = parse(comparedQuery, c.req.query(), "Escolha até 366 dias, sem datas futuras.")
    await refuseWhileCounting(staff, compareTo && compareTo > to ? compareTo : to)
    const report = await productReport(from, to, compareFrom && compareTo ? { from: compareFrom, to: compareTo } : null)
    if (access["payments.fees"]) return c.json(report)
    const bare = <T extends { commission: number; unchargedUnits: number }>(row: T): T => ({ ...row, commission: 0, unchargedUnits: 0 })
    const groups = <T extends Pick<ProductReport, "groups" | "products" | "cells">>(period: T): T => ({ ...period, groups: period.groups.map(group => ({ ...group, processing: null, commission: null })), products: period.products.map(bare), cells: period.cells.map(bare) })
    return c.json({ ...groups(report), processing: null, commission: null, previous: report.previous && groups(report.previous) })
  })
  app.get("/api/manager/peaks", async c => {
    const { staff } = operator(c, "reports.view", true)
    const { from, to, compareFrom, compareTo, source, type } = parse(peakQuery, c.req.query(), "Escolha até 366 dias, sem datas futuras.")
    await refuseWhileCounting(staff, compareTo && compareTo > to ? compareTo : to)
    return c.json(await peakReport({ from, to }, compareFrom && compareTo ? { from: compareFrom, to: compareTo } : null, { source, type }))
  })
  // Planned against actual times from stored order, station and delivery events. Read only, no customer data.
  app.get("/api/manager/times", async c => {
    // Cardápio and Áreas editors read it for their measured-time hints.
    operator(c, ["reports.view", "menu.edit", "delivery.areas"], true)
    return c.json(await timesReport(parse(timesQuery, c.req.query(), "Escolha um período válido.")))
  })
  // Employees who can cancel or refund, or record batches on a kitchen screen, set their own PIN after re-entering their password.
  app.post("/api/pin", async c => {
    const { actor, deviceId } = operator(c, ["orders.cancel", "orders.refund", "orders.courtesy", "stock.produce", "stock.waste"], true)
    const body = parse(pinInput, await readJson(c), "Use um PIN de 4 a 8 números.")
    await setPin(actor, body.secret, body.pin, deviceId)
    ordersChanged()
    return c.json({ ok: true })
  })
  // Whoever may ask for an approval sees who can give it. Never the PIN, the role or the other permissions.
  app.get("/api/approvers", async c => {
    const { actor } = operator(c, ["orders.create", "orders.editOpen", "orders.editAny", "orders.cancel", "orders.refund", "cash.operate", "cash.allShifts"])
    const { for: needed } = parse(approversQuery, c.req.query(), "Escolha o que precisa de aprovação.")
    return c.json(await approvers(needed, actor))
  })
  app.get("/api/inventory", async c => {
    operator(c, "stock.manage", true)
    const { before, kind, item } = parse(query, c.req.query(), "Selecione um registro.", 409)
    return c.json(await inventory(before, kind, item))
  })
  // Estimates from the ledger. Read only: it never records a purchase or a movement.
  app.get("/api/inventory/forecast", async c => {
    operator(c, "stock.manage", true)
    return c.json(await stockForecast())
  })
  // A count of the whole stock, saved as it goes. Balances change only when it is applied.
  app.get("/api/inventory/count", async c => {
    operator(c, "stock.manage", true)
    return c.json(await stockCount())
  })
  app.post("/api/inventory/count", async c => {
    const { actor, deviceId } = operator(c, "stock.manage", true)
    const body = parse(count, await readJson(c), "Confira a quantidade.", 409)
    await changeStockCount(body, { actor, deviceId })
    if (body.action === "apply") ordersChanged()
    return c.json({ ok: true })
  })
  // Cooks record what they make. Quantities only: costs and every other change stay with stock.manage.
  app.get("/api/production", async c => {
    if (!c.var.device.station) operator(c, ["stock.produce", "stock.manage"], true)
    return c.json(await productionBoard())
  })
  app.post("/api/production", async c => {
    if (!c.var.device.station) operator(c, ["stock.produce", "stock.manage"], true)
    const { approval, ...made } = parse(batch, await readJson(c), "Confira as quantidades.", 409)
    const { actor, deviceId } = await cook(c, "stock.produce", approval)
    await recordProduction(made, { actor, deviceId })
    ordersChanged()
    return c.json({ ok: true })
  })
  // What the kitchen lost. Quantities only, like the batches it makes.
  app.get("/api/losses", async c => {
    if (!c.var.device.station) operator(c, ["stock.waste", "stock.manage"], true)
    return c.json(await lossBoard())
  })
  app.post("/api/losses", async c => {
    if (!c.var.device.station) operator(c, ["stock.waste", "stock.manage"], true)
    const { approval, ...lost } = parse(loss, await readJson(c), "Confira a quantidade.", 409)
    const { actor, deviceId } = await cook(c, "stock.waste", approval)
    await recordLoss(lost, { actor, deviceId })
    ordersChanged()
    return c.json({ ok: true })
  })
  app.post("/api/inventory", async c => {
    const { actor, deviceId } = operator(c, "stock.manage", true)
    const body = parse(stock, await readJson(c), "Confira os campos e as casas decimais.", 409)
    await changeInventory(body, { actor, deviceId })
    ordersChanged()
    return c.json({ ok: true })
  })
  app.post("/api/demo/reset", async c => {
    operator(c, "staff.manage", true)
    if (await db.ingredient.count({ where: { tracked: true } })) return c.json({ error: "O controle de estoque impede a restauração." }, 409)
    if (await db.cashShift.count()) return c.json({ error: "O histórico do caixa impede a restauração." }, 409)
    if (!demo) return c.json({ error: "A restauração só está disponível na base de demonstração." }, 403)
    try {
      const orders = await restoreDemoOrders()
      ordersChanged()
      return c.json(orders)
    } catch {
      return c.json({ error: "Não foi possível restaurar os pedidos de demonstração." }, 500)
    }
  })
}
