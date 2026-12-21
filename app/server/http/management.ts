import { z } from "zod"
import { movementLabels, units } from "../../src/stock.ts"
import { permissionList } from "../../src/permissions.ts"
import { db } from "../db.ts"
import { changeInventory, inventory } from "../inventory.ts"
import { ordersChanged } from "../live.ts"
import { manage, managerData } from "../manager.ts"
import { setPin } from "../approval.ts"
import { financeReport } from "../finance.ts"
import { financialDate, validPeriod } from "../../src/finance.ts"
import { timesReport } from "../times.ts"
import { dayParts, periods, weekParts } from "../../src/times.ts"
import { restoreDemoOrders } from "../orders.ts"
import { cursor, key, version } from "./common.ts"
import { operator, parse, readJson, type Api, type RequestContext } from "./context.ts"
import type { PairingCode } from "./pairing.ts"

const login = z.string()
const password = z.string().optional()
const roleId = key
const roleName = z.string().max(80)
const permissions = z.array(z.enum(permissionList)).max(permissionList.length)
const roleVersion = z.number().int().positive()
const management = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add"), login, roleId, password }),
  z.object({ action: z.literal("reset"), login, password }),
  z.object({ action: z.literal("disable"), login }),
  z.object({ action: z.literal("clearPin"), login }),
  z.object({ action: z.literal("role"), login, roleId }),
  z.object({ action: z.literal("createRole"), name: roleName, permissions }),
  z.object({ action: z.literal("updateRole"), id: key, version: roleVersion, name: roleName, permissions }),
  z.object({ action: z.literal("archiveRole"), id: key, version: roleVersion, archived: z.boolean() }),
  z.object({ action: z.literal("deleteRole"), id: key, version: roleVersion }),
  z.object({ action: z.literal("revokeSession"), id: key }),
  z.object({ action: z.literal("revokeDevice"), id: z.string() }),
  z.object({ action: z.literal("rename"), id: z.string(), name: z.string() }),
])
const pinInput = z.object({ secret: z.string().max(128), pin: z.string().regex(/^\d{4,8}$/) })
const query = z.object({
  item: cursor, before: cursor,
  kind: z.string().refine(k => !k || Object.hasOwn(movementLabels, k)).optional(),
})
const financeQuery = z.strictObject({ from: z.iso.date(), to: z.iso.date() })
  .refine(({ from, to }) => validPeriod(from, to, financialDate(Date.now())))
const timesQuery = z.object({
  days: z.enum(["7", "28", "90"]).default("28").transform(value => Number(value) as typeof periods[number]),
  part: z.enum(dayParts).default("all"),
  week: z.enum(weekParts).default("all"),
})
const quantity = z.string().regex(/^\d{1,9}([.,]\d{1,3})?$/)
const cost = z.string().regex(/^\d{1,9}([.,]\d{1,6})?$/)
const total = z.string().regex(/^\d{1,9}([.,]\d{1,2})?$/)
const stock = z.discriminatedUnion("action", [
  z.object({ action: z.literal("supplier"), version, id: key.optional(), name: z.string(), contact: z.string(), active: z.boolean() }),
  // Open a catalog ingredient by id, or register a new one by name and unit.
  z.object({ action: z.literal("opening"), version, id: key.optional(), name: z.string().optional(), unit: z.enum(units).optional(), minimum: quantity, cost, quantity }),
  z.object({ action: z.literal("configure"), version, id: key, minimum: quantity, cost, reason: z.string() }),
  z.object({ action: z.literal("receipt"), version, id: key, quantity, reference: z.string() }),
  z.object({ action: z.literal("purchase"), version, id: key, quantity, supplierId: key, total, reference: z.string() }),
  z.object({ action: z.literal("closePurchase"), version, id: key, reason: z.string() }),
  z.object({ action: z.enum(["count", "waste", "spoilage", "add", "remove"]), version, id: key, quantity, reason: z.string() }),
])

const sections = ["printers.manage", "settings.manage", "reports.view", "staff.manage", "devices.manage", "audit.view"] as const

function manager(c: RequestContext) {
  const { actor, deviceId, access } = operator(c, [...sections], true)
  return { identity: { login: actor, deviceId, hash: c.var.sessionHash }, access }
}

export function registerManagement(app: Api, demo: boolean, pairing: PairingCode) {
  app.get("/api/manager", async c => {
    const { identity, access } = manager(c)
    return c.json(await managerData(identity, access))
  })
  app.post("/api/manager", async c => {
    // manage() re-checks staff.manage or devices.manage inside its transaction.
    const { identity } = manager(c)
    const result = await manage(parse(management, await readJson(c)), identity)
    ordersChanged()
    return c.json(result)
  })
  app.get("/api/manager/finance", async c => {
    operator(c, "reports.view", true)
    const { from, to } = parse(financeQuery, c.req.query(), "Escolha até 366 dias, sem datas futuras.")
    return c.json(await financeReport(from, to))
  })
  // Planned against actual times from stored order, station and delivery events. Read only, no customer data.
  app.get("/api/manager/times", async c => {
    // Cardápio and Áreas editors read it for their measured-time hints.
    operator(c, ["reports.view", "menu.edit", "delivery.areas"], true)
    return c.json(await timesReport(parse(timesQuery, c.req.query(), "Escolha um período válido.")))
  })
  // Shows this server session's pairing code on a general screen. POST because every reveal is audited.
  app.post("/api/manager/pairing", async c => {
    const { actor, deviceId } = operator(c, "devices.manage", true)
    await db.managementEvent.create({ data: { actor, deviceId, action: "Código de pareamento exibido", target: "Pareamento", detail: "Gestão · Dispositivos" } })
    ordersChanged()
    return c.json({ pairingCode: pairing.current() })
  })
  // Replaces the code until the next restart. Screens already paired keep working; the old code stops at once.
  app.post("/api/manager/pairing/rotate", async c => {
    const { actor, deviceId } = operator(c, "devices.manage", true)
    await db.managementEvent.create({ data: { actor, deviceId, action: "Código de pareamento trocado", target: "Pareamento", detail: "Gestão · Dispositivos" } })
    const pairingCode = pairing.rotate()
    ordersChanged()
    return c.json({ pairingCode })
  })
  // Employees who can cancel or refund set their own counter-approval PIN after re-entering their password.
  app.post("/api/pin", async c => {
    const { actor, deviceId } = operator(c, ["orders.cancel", "orders.refund"], true)
    const body = parse(pinInput, await readJson(c), "Use um PIN de 4 a 8 números.")
    await setPin(actor, body.secret, body.pin, deviceId)
    return c.json({ ok: true })
  })
  app.get("/api/inventory", async c => {
    operator(c, "stock.manage", true)
    const { before, kind, item } = parse(query, c.req.query(), "Selecione um registro.", 409)
    return c.json(await inventory(before, kind, item))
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
      return c.json({ error: "Could not restore demo orders" }, 500)
    }
  })
}
