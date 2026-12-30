import { agentHours, whatsappSummary } from "../messaging/live/view.ts"
import { restaurantPoint } from "../../src/settings.ts"
import { settingValues } from "../settings.ts"
import { onlineSummary } from "../store/inbox.ts"
import type { RestaurantOrder } from "../../src/domain.ts"
import { kitchenLines } from "../../src/kitchen.ts"
import { screenStations } from "../../src/stations.ts"
import { kitchenLoad } from "../load.ts"
import { deliveryPlan } from "../areas.ts"
import { drawer, leftCash } from "../cash.ts"
import { paymentConfig } from "../payments/config.ts"
import { db } from "../db.ts"
import { listOrders, stationQueue } from "../orders.ts"
import { failedSlips } from "../printing/slips.ts"
import { paperKitchen, stationList } from "../stations.ts"
import { summary } from "../ifood/intake.ts"
import { programsOn } from "../crm/quote.ts"
import type { Api } from "./context.ts"

export function kitchenView(order: RestaurantOrder) {
  return { ...order, lines: kitchenLines(order.lines), contactPhone: undefined, preferredMethod: undefined, customerId: undefined, corrections: undefined, receipt: undefined, courtesy: undefined, benefits: undefined, customer: "", total: 0, paid: undefined, onlinePaid: undefined, delivery: undefined }
}

export function courierView(order: RestaurantOrder): RestaurantOrder {
  const { delivery } = order
  return { ...order, pix: undefined, contactPhone: undefined, preferredMethod: undefined, customerId: undefined, corrections: undefined, receipt: undefined, benefits: undefined,
    lines: [], stationTasks: [], delivery: delivery && { ...delivery, events: [], courierPay: undefined } }
}

export function registerQueue(app: Api) {
  app.on("GET", ["/api/orders", "/api/queue"], async c => {
    const { device: { station: assigned, otherStations, terminal }, staff, access } = c.var
    const kitchen = screenStations(c.var.device)
    const stockVersion = (await db.serviceState.findUniqueOrThrow({where:{id:1}})).stockVersion
    if (terminal === "Kiosk") {
      const { version } = await db.menuRevision.findFirstOrThrow({ orderBy: { version: "desc" }, select: { version: true } })
      return c.json({ terminal, version, stockVersion, offers: (await programsOn()).offers })
    }
    const visible = assigned || access?.["orders.view"] || access?.["kitchen.view"] || access?.["delivery.own"]
    const rows = !visible ? [] : assigned ? await stationQueue(...kitchen) : await listOrders(terminal === "Delivery")
    // Courier screen: only this courier's open deliveries, without order history, receipts or other customers.
    const own = staff && !access?.["orders.view"] && access?.["delivery.own"]
      ? await db.courier.findUnique({ where: { login: staff.login } }) : null
    const orders = own ? rows.filter(o => !o.canceled && o.status !== "completed" && o.delivery?.courierId === own.id
        && ["assigned", "dispatched", "failed"].includes(o.delivery.state)).map(courierView)
      : staff && !access?.["orders.view"] && (!access?.["kitchen.view"] || access["delivery.own"]) ? []
      : staff && !access?.["orders.view"] ? rows.filter(o => !o.canceled && !o.heldUntil && (o.status === "new" || o.status === "preparing")).map(kitchenView) : rows
    if (c.req.path === "/api/orders") return c.json(orders)
    const version = assigned || !access?.["orders.view"] ? null : (await db.menuRevision.findFirstOrThrow({
      orderBy: { version: "desc" }, select: { version: true },
    })).version
    const cash = (access?.["cash.operate"] || access?.["cash.allShifts"]) && staff ? await drawer(staff) : null
    const left = staff && (access?.["cash.operate"] || access?.["cash.allShifts"]) && (!cash || cash.closedAt) ? await leftCash() : null
    const couriers = own ? [{ id: own.id, name: own.name, active: own.active }] : access?.["orders.view"] ? (await db.courier.findMany({ orderBy: { name: "asc" } }))
      .map(({ archivedAt, payPerDelivery, login, ...courier }) => ({ ...courier, archived: archivedAt !== null, pay: payPerDelivery?.toNumber() ?? null,
        login: access["delivery.couriers"] ? login : undefined })) : []
    const changes = !visible || (!access?.["orders.view"] && access?.["delivery.own"]) ? [] : await db.orderCorrection.findMany({
      where: { action: { in: ["cancel", "edit"] }, createdAt: { gt: new Date(Date.now() - 300000) },
        order: assigned ? { heldUntil: null, stationTasks: { some: { station: { in: kitchen } } } } : terminal === "Delivery" ? { delivery: { isNot: null } } : {} },
      select: { action: true, order: { select: { number: true, orderType: true } } },
      orderBy: { id: "desc" }, take: 12,
    })
    const notices = changes.map(c => ({ delivery: c.order.orderType === "Delivery",
      message: "#" + c.order.number + (c.action === "cancel" ? " cancelado" : " revisado") }))
    const lowStock = access?.["orders.view"] && !terminal
      ? (await db.ingredient.findMany({where:{tracked:true},select:{onHand:true,reserved:true,minimum:true}}))
        .filter(i => i.onHand.minus(i.reserved).lte(i.minimum)).length : 0
    const plan = access?.["orders.view"] ? await deliveryPlan() : undefined
    // Minutes of open work per station, for the deadline preview in Novo pedido. No customer data.
    const load = !assigned && access?.["orders.create"] ? await kitchenLoad() : undefined
    const marketplace = access?.["orders.view"] && !terminal && !assigned ? await summary() : undefined
    // Names for the methods to collect or receive with. Kitchen screens never show money.
    const onlineOrders = access?.["online.view"] && !terminal && !assigned ? await onlineSummary() : undefined
    const whatsapp = access?.["orders.view"] && access["messaging.view"] && !terminal && !assigned ? await whatsappSummary() : undefined
    const agent = !assigned && (cash || access?.["cash.operate"] || access?.["cash.allShifts"] || (access?.["orders.view"] && access["messaging.view"])) ? await agentHours() : undefined
    const payments = access?.["orders.view"] || access?.["orders.create"] || access?.["reports.view"] || own || cash ? await paymentConfig() : undefined
    // Whether orders have anything to ask about offers or balances. While both are off nothing changes in Novo pedido.
    const programs = !assigned && access?.["orders.create"] ? await programsOn() : undefined
    // The courier screen keeps unsent steps apart by registration. This id opens nothing.
    const restaurant = own ? restaurantPoint((await settingValues()).RESTAURANT_POINT) : undefined
    // Without kitchen screens a lost slip is an order nobody makes, so everyone who follows orders is told. With screens
    // they are told only of slips in doubt (owner decision, 2026-12-30).
    const paper = await paperKitchen()
    const slips = !assigned && access?.["orders.view"] ? await failedSlips(paper) : undefined
    return c.json({ paper, slips, restaurant, device: own ? c.var.device.id : undefined, payments, marketplace, onlineOrders, whatsapp, agent, stations: await stationList(), station: assigned, otherStations, terminal, orders, version, staff, cash, left, couriers, notices, plan, stockVersion, lowStock, load, programs })
  })
}
