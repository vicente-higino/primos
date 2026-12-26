import { z } from "zod"
import { addressParts } from "../entrances.ts"
import { inboxAccess } from "./messaging.ts"
import { acceptsOrder } from "../../src/terminals.ts"
import { db } from "../db.ts"
import { ordersChanged } from "../live.ts"
import { changeOrder, correctOrder, customerOrders, ordersOnDay, saveOrder, searchOrders, stationView } from "../orders.ts"
import { screenStations } from "../../src/stations.ts"
import { key, method, money, paidWith, point, source, station, version } from "./common.ts"
import { forbidden, operator, parse, readJson, type Api } from "./context.ts"
import { kitchenView } from "./queue.ts"
import { settleSlip } from "../printing/slips.ts"
import { authorizeDiscount, benefitRequest, discountApproval, withCodes } from "./crm.ts"
import { approve } from "../approval.ts"
import { leftoverBoard, recordLeftover } from "../packaging.ts"
import { paidOnline, pixSoon } from "../store/charges.ts"
import { saveTotemOrder } from "../store/totem.ts"
import { cleanName } from "../../src/totem/model.ts"

const orderId = z.string().min(1).max(100)
const timestamp = z.string().refine(value => Number.isFinite(Date.parse(value)))
const status = z.enum(["new", "preparing", "ready", "completed"])
const delivery = z.object({
  draft: addressParts.optional(),
  reschedule: z.boolean().optional(),
  areaId: z.string().optional(), areaVersion: version.optional(), point: point.optional(),
  phone: z.string(), address: z.string(), reference: z.string(), fee: money, minutes: z.int(),
  collection: z.union([method, z.literal("prepaid")]), tendered: z.union([money, z.literal("")]),
})

// Price, recipe parts and station tasks are computed again inside the transaction.
export const orderNote = z.string().max(200)
const order = z.object({
  notes: orderNote.optional(), chatMessageId: key.optional(),
  draftHolder: z.string().min(1).max(64).optional(),
  id: orderId, number: z.string().min(1).max(30).optional(), source, customer: z.string().max(160),
  customerId: key.optional(), customerVersion: version.optional(), menuVersion: version.optional(),
  orderType: z.enum(["Dine in", "Pickup", "Delivery"]), status: z.literal("new"),
  createdAt: timestamp, promisedAt: timestamp, total: z.number().nonnegative(), delivery: delivery.optional(),
  remember: z.object({ label: z.string().max(40) }).optional(),
  payment: z.object({ ...paidWith, tendered: z.union([money, z.literal("")]) }).optional(),
  benefits: benefitRequest.optional(), approval: discountApproval,
  lines: z.array(z.object({
    id: z.string().min(1), name: z.string().min(1), productId: z.string().optional(),
    quantity: z.int().min(1).max(1000), stations: z.array(station).min(1), notes: z.string().max(140).optional(),
    changes: z.record(z.string(), z.string()).optional(),
  })).min(1).max(100),
})
const snapshot = {
  orderId, status, revision: version, paymentId: key.nullable(), deliveryVersion: version.nullable(),
  paymentIds: z.array(key).optional(), requestId: z.uuid().optional(),
  reason: z.string(), shiftId: key.optional(), confirmed: z.boolean().optional(),
}
// A second employee's login and PIN, when the requester lacks the cancel or refund permission.
const approval = z.object({ login: z.string().max(32), pin: z.string().regex(/^\d{4,8}$/) }).optional()
const correction = z.discriminatedUnion("action", [
  z.object({ ...snapshot, action: z.literal("cancel"), approval,
    // Units of each line that went back to stock unused, when the order was already prepared.
    returns: z.array(z.object({ lineId: z.string().max(100), quantity: z.int().positive().max(1000) })).max(100).optional() }),
  z.object({ ...snapshot, action: z.literal("refund"), amount: money, approval }),
  z.object({
    ...snapshot, action: z.literal("edit"), order: order.optional(), total: z.number().optional(),
    cashReceived: money.optional(), terminalId: paidWith.terminalId, methodConfirmed: z.boolean().optional(), details: z.object({
      customer: z.string(), phone: z.string(), method: method.nullable(), delivery: delivery.optional(), notes: orderNote.optional(),
    }).optional(),
  }),
])
const orderPath = z.object({ id: orderId })
const stationPath = orderPath.extend({ station })
const orderUpdate = z.object({ status, revision: version.optional() })
const leftover = z.strictObject({ requestId: z.uuid(), id: key, quantity: z.int().min(1).max(100) })
const ticketUpdate = orderUpdate.extend({ status: z.enum(["preparing", "ready"]) })
const slip = z.strictObject({ id: key, action: z.enum(["again", "printed"]) })
const historyQuery = z.object({
  day: z.iso.date().refine(day => day >= "2020-01-01" && Date.parse(day) <= Date.now(), "out of range"),
  offset: z.coerce.number().int().nonnegative().max(1_000_000).optional(),
})
const orderSearch = z.object({ query: z.string().trim().min(1).max(120), offset: z.int().nonnegative().max(1_000_000).default(0) })
const customerPath = z.object({ id: z.coerce.number().pipe(key) })

export function registerOrders(app: Api, demo: boolean) {
  // Closed orders of an earlier service day; the live list only carries the current one.
  app.get("/api/orders/history", async c => {
    operator(c, "orders.view")
    const { day, offset } = parse(historyQuery, c.req.query(), "Escolha um dia válido.")
    return c.json(await ordersOnDay(day, c.var.device.terminal === "Delivery", offset ?? 0))
  })
  // A POST keeps names and phones out of addresses and logs.
  app.post("/api/orders/search", async c => {
    operator(c, "orders.view")
    const { query, offset } = parse(orderSearch, await readJson(c), "Digite um número, nome ou telefone.")
    return c.json(await searchOrders(query, c.var.device.terminal === "Delivery", offset))
  })
  // Same scope as the customer lookup in POST /api/customers.
  app.get("/api/customers/:id/orders", async c => {
    operator(c, "orders.create")
    const { id } = parse(customerPath, c.req.param(), "Cliente inválido.")
    return c.json(await customerOrders(id, c.var.device.terminal === "Delivery"))
  })
  app.post("/api/orders", async c => {
    const { device: { terminal }, audit, access } = c.var
    const kiosk = terminal === "Kiosk"
    if (!kiosk && !access?.["orders.create"]) forbidden()
    const { approval: pin, ...sale } = parse(order, await readJson(c), "Confira os itens do pedido.")
    if (sale.chatMessageId !== undefined) {
      if (!demo || sale.source !== "WhatsApp") forbidden()
      inboxAccess(c)
    }
    // Online orders enter only through the store, with what the customer agreed to.
    if (sale.source === "Online") forbidden()
    if (terminal && !acceptsOrder(terminal, sale)) forbidden()
    if (kiosk && (sale.customerId !== undefined || sale.remember || sale.payment)) forbidden()
    // It sends back the total it showed, with the automatic promotions. It can ask for nothing else.
    const asks = sale.benefits
    if (kiosk && asks && (asks.codes.length || asks.rewards.length || asks.choices.length || asks.cashback || asks.manual)) forbidden()
    // Pix and card can be recorded by anyone who takes orders. Cash puts money in the drawer, so it needs drawer access.
    if (sale.payment?.method === "cash" && !access?.["cash.operate"] && !access?.["cash.allShifts"]) forbidden()
    if (kiosk) {
      sale.customer = cleanName(sale.customer) || "Totem"
      sale.createdAt = new Date().toISOString()
    }
    const { approvedBy, unlimited } = await authorizeDiscount(c, sale.benefits?.manual, pin)
    const saved = await withCodes(c, sale.benefits?.codes, () => kiosk ? saveTotemOrder(sale, audit) : saveOrder({ ...sale, discountApproval: approvedBy, discountUnlimited: unlimited }, audit, false, access ?? undefined, undefined, terminal))
    ordersChanged()
    return c.json(kiosk ? { number: saved.number, total: saved.total, follow: "follow" in saved ? saved.follow : null } : saved, 201)
  })

  app.patch("/api/orders/:id/status", async c => {
    const { access, device: { terminal } } = c.var
    const { id } = parse(orderPath, c.req.param(), "Pedido inválido.")
    const { status, revision } = parse(orderUpdate, await readJson(c), "Situação do pedido inválida.")
    // Pronto for the whole order, in a kitchen without screens, also belongs to whoever sends the deliveries.
    if (!access?.["orders.create"] && !(status === "ready" && access?.["delivery.dispatch"])) forbidden()
    if (terminal === "Delivery" && (status !== "ready" || !await db.delivery.count({ where: { orderId: id } }))) forbidden()
    const result = await changeOrder(id, { status }, c.var.audit, revision)
    if ("error" in result) return c.json({ error: result.error }, result.statusCode)
    ordersChanged()
    return c.json(access["orders.create"] || access["orders.view"] ? result.order : kitchenView(result.order))
  })

  // A kitchen slip that did not come out, for a kitchen without screens.
  app.post("/api/slips", async c => {
    const { actor, deviceId } = operator(c, "orders.create")
    await settleSlip(parse(slip, await readJson(c), "Comanda inválida."), { actor, deviceId })
    ordersChanged()
    return c.json({ ok: true })
  })

  // A table takes the rest home. Quantities only, never costs.
  app.get("/api/orders/:id/packaging", async c => {
    operator(c, "orders.create", true)
    return c.json(await leftoverBoard(parse(orderPath, c.req.param(), "Pedido inválido.").id))
  })
  app.post("/api/orders/:id/packaging", async c => {
    const { actor, deviceId } = operator(c, "orders.create", true)
    const { id } = parse(orderPath, c.req.param(), "Pedido inválido.")
    await recordLeftover(id, parse(leftover, await readJson(c), "Confira a quantidade."), { actor, deviceId })
    ordersChanged()
    return c.json({ ok: true })
  })

  app.patch("/api/orders/:id/stations/:station", async c => {
    const { access, audit } = c.var
    const assigned = screenStations(c.var.device)
    if (!assigned.length && !access?.["kitchen.advance"]) forbidden()
    const { id, station } = parse(stationPath, c.req.param(), "Estação inválida.")
    if (assigned.length && !assigned.includes(station)) forbidden()
    const { status, revision } = parse(ticketUpdate, await readJson(c), "Situação do preparo inválida.")
    const result = await changeOrder(id, { station, status }, audit, revision)
    if ("error" in result) return c.json({ error: result.error }, result.statusCode)
    ordersChanged()
    return c.json(assigned.length ? stationView(result.order, assigned) : !access?.["orders.view"] ? kitchenView(result.order) : result.order)
  })

  app.post("/api/corrections", async c => {
    const { access, actor, deviceId } = operator(c, ["orders.editOpen", "orders.editAny", "orders.cancel", "orders.refund"])
    const { terminal } = c.var.device
    const body = parse(correction, await readJson(c), "Confira os itens do pedido.")
    // Dedicated Caixa and Delivery terminals may cancel and refund too, by permission or counter approval.
    // Delivery terminals stay limited to delivery orders and cannot touch the cash drawer (below).
    let approvedBy: string | undefined, mayRefund = access["orders.refund"]
    if (body.action === "edit") {
      if (!access["orders.editOpen"] && !access["orders.editAny"]) forbidden()
    } else {
      // Canceling what was paid by Pix online also sends the money back.
      const needed = body.action === "refund" ? ["orders.refund" as const] : ["orders.cancel" as const, ...(await paidOnline(body.orderId) ? ["orders.refund" as const] : [])]
      for (const permission of needed) if (!access[permission]) {
        if (!body.approval) forbidden()
        approvedBy = await approve(body.approval, permission, actor, deviceId)
        if (permission === "orders.refund") mayRefund = true
      }
    }
    if (terminal === "Delivery" && body.shiftId !== undefined) forbidden()
    // Cancel and refund were authorized above, by permission or approval; edits beyond new unpaid orders need editAny.
    await correctOrder(body, { actor, deviceId }, body.action === "edit" ? access["orders.editAny"] : true,
      body.action === "edit" ? body.order : undefined, terminal === "Delivery", approvedBy, mayRefund)
    pixSoon()
    ordersChanged()
    return c.json({ ok: true })
  })
}
