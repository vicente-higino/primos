import type { Prisma, Payment } from "../../generated/prisma/client.ts"
import type { RestaurantOrder, Station, OrderLine } from "../../src/domain.ts"
import { printLabels, type Trigger } from "../../src/printing.ts"
import { menuLabel, typeLabels, money } from "../../src/ticketLabels.ts"
import { itemBlocks, kitchenLines, pizzaSide } from "../../src/kitchen.ts"
import { paperKitchen, stationNames } from "../stations.ts"
import { config, rootOf } from "../crm/common.ts"
import { expected, read } from "../crm/pricing.ts"
import { balance } from "../crm/wallet.ts"
import { slipAddress } from "../store/slips.ts"
import { big, pair, rule, strong } from "./layout.ts"
import { isDeepStrictEqual } from "node:util"

type Tx = Prisma.TransactionClient
type Ticket = { kind: Trigger; number: string; orderId?: string; token: string | number; station?: Station; lines: string[]; qr?: string | null }
export const timestamp = (date: Date | string) => new Date(date).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).replace(",", "")
/** "30/12 20:10", or only "20:10" on the same day as `from`. */
function clock(date: string, from?: string) {
  const [day, time] = timestamp(date).split(" ")
  return from && timestamp(from).startsWith(day) ? time : day.slice(0, 5) + " " + time
}

// The route and immutable text are recorded with the sale. The worker never reads a later order to build a slip.
export async function enqueue(tx: Tx, tickets: Ticket[]) {
  if (!tickets.length) return
  const state = await tx.serviceState.findUnique({ where: { id: 1 }, select: { origin: true } })
  const footer = state?.origin === "demo" ? "DEMONSTRAÇÃO · SEM VALOR FISCAL" : "SEM VALOR FISCAL"
  const all = await tx.printer.findMany(), paper = await paperKitchen(tx)
  const nameOf = await stationNames(tx)
  const jobs = tickets.flatMap(({ kind, number, orderId, token, station, lines, qr }) => {
    const routes = all.filter(p => p.triggers.includes(kind) && (!station || p.stations.includes(station))), active = routes.filter(p => p.enabled)
    // On paper a slip is the only way the kitchen learns of an order, so with every printer paused it waits there and
    // Pedidos warns, instead of never existing. The virtual one keeps nothing for anybody.
    const matches = active.length || !paper || !station ? active : routes.filter(p => p.target !== "virtual")
    const dedicated = matches.filter(p => p.id !== 1)
    const label = [printLabels[kind], station && nameOf(station), "#" + number].filter(Boolean).join(" · ")
    const title = [printLabels[kind], station && nameOf(station)].filter(Boolean).join(" · ").toUpperCase()
    const content = [...(station ? [] : ["PRIMOS"]), strong(title), big("#" + number), ...lines, rule, footer].join("\n")
    return (dedicated.length ? dedicated : matches).map(p => ({
      event: JSON.stringify([kind, orderId, token, station]), kind, orderId, station, printerId: p.id, target: p.target, label, content, qr,
    }))
  })
  if (jobs.length) await tx.printJob.createMany({ data: jobs, skipDuplicates: true })
}

/** The kitchen reads items and notes first, so they are bold there. */
function itemLines(lines: OrderLine[], station?: Station, mark = strong) {
  return lines.flatMap(line => {
    const side = pizzaSide(line, station)
    // Changes sit one step further in than the combo item they belong to.
    const details = side ? ["Com " + line.name, ...side.changes].map(text => "  " + text) : itemBlocks(line, station).flatMap(({ name, changes }) =>
      [...(name ? ["  " + name] : []), ...changes.map(text => (name ? "    " : "  ") + text)])
    return [mark(line.quantity * (side?.amount ?? 1) + "x " + (side?.name ?? menuLabel(line.name))),
      ...details, ...(line.notes ? [mark("  OBS: " + line.notes)] : [])]
  })
}

/** The table or name typed in the order, only for whoever packs. A delivery has its own slip with the customer. */
const whoOf = (order: RestaurantOrder) => order.orderType === "Delivery" ? "" : order.customer.trim()

function header(order: RestaurantOrder, station: Station) {
  const who = station === "Packing" && whoOf(order)
  return [strong(typeLabels[order.orderType]), ...(who ? [big(who)] : []), ...(order.marketplace ? [strong("iFood #" + order.marketplace.displayId)] : []),
    "Entrada " + clock(order.createdAt), strong("Prazo " + clock(order.promisedAt, order.createdAt)),
    ...(order.revision ? ["Revisão " + order.revision] : []), ...(order.notes ? [strong("OBS: " + order.notes)] : []), rule]
}

function sameItem(a: OrderLine, b: OrderLine) {
  return a.name === b.name && a.productId === b.productId && (a.notes ?? "") === (b.notes ?? "")
    && isDeepStrictEqual(a.parts, b.parts) && isDeepStrictEqual(a.changes, b.changes)
}

// Match the previous order even while it is still in preparation. Printing the whole revised ticket
// as an addition could make the station prepare its previous quantities twice.
function difference(next: OrderLine[], previous: OrderLine[]) {
  const left = previous.map(line => ({ ...line }))
  return next.flatMap(line => {
    let quantity = line.quantity
    for (const old of left) if (quantity && old.quantity && sameItem(line, old)) {
      const used = Math.min(quantity, old.quantity)
      old.quantity -= used
      quantity -= used
    }
    return quantity ? [{ ...line, quantity }] : []
  })
}

/** Not known to be on paper. What replaces one of these also replaces it if it did come out. */
const unsettled = ["pending", "retry", "failed", "uncertain"]

export async function kitchenTickets(tx: Tx, order: RestaurantOrder, before?: RestaurantOrder) {
  const tickets: Ticket[] = []
  const paper = await paperKitchen(tx)
  const { id: orderId, number, revision = 0 } = order
  const stations = new Set([...order.stationTasks, ...before?.stationTasks ?? []].map(t => t.station))
  // On paper whoever packs has every order's slip, so a cancellation must reach them too.
  if (paper && order.canceled) stations.add("Packing")
  for (const station of stations) {
    const base = { station, number, orderId, token: revision }
    if (order.canceled) {
      tickets.push({ ...base, kind: "cancel", lines: [big("CANCELADO"), strong("NÃO PREPARAR"), "Revisão " + revision] })
      continue
    }
    // Lines keep Embalagem in their route even when the order has no packing ticket.
    const items = (from: RestaurantOrder) => from.stationTasks.some(t => t.station === station)
      ? from.lines.filter(l => l.stations.includes(station)) : []
    const next = items(order)
    if (!before) {
      tickets.push({ ...base, kind: "kitchen", lines: [...header(order, station), ...itemLines(next, station)] })
      continue
    }
    const old = items(before)
    const added = difference(next, old)
    const removed = difference(old, next)
    if (!removed.length && added.length && order.notes === before.notes) {
      tickets.push({ ...base, kind: "addition", lines: [...header(order, station), strong("ACRESCENTAR SOMENTE"), ...itemLines(added, station)] })
    } else if (removed.length || added.length || order.notes !== before.notes || station === "Packing") {
      const remaining = kitchenLines(next, station)
      tickets.push({ ...base, kind: "correction", lines: [...header(order, station), strong("SUBSTITUI A COMANDA ANTERIOR"),
        ...(!next.length ? ["SEM ITENS NESTA ESTAÇÃO"] : remaining.length ? itemLines(remaining, station) : ["Sem novos itens. Conferir."])] })
    }
  }
  // Pending revisions superseded by a replacement or cancellation must not print after recovery.
  const replaced = tickets.filter(t => t.kind === "correction" || t.kind === "cancel").map(t => t.station!)
  if (replaced.length) await tx.printJob.updateMany({
    where: { orderId, station: { in: replaced }, status: { in: unsettled },
      kind: { in: ["kitchen", "addition", "correction", "packing"] } },
    data: { status: "obsolete", note: "Substituído pela revisão " + revision },
  })
  await enqueue(tx, tickets)
  // With screens this slip comes out when the order is ready. On paper it goes with the others, to pack by.
  if (!paper || order.canceled) return
  const revised = before && (difference(order.lines, before.lines).length > 0 || difference(before.lines, order.lines).length > 0 || order.notes !== before.notes || whoOf(order) !== whoOf(before))
  if (before && !revised) return
  if (before) await tx.printJob.updateMany({ where: { orderId, kind: "packing", status: { in: unsettled } },
    data: { status: "obsolete", note: "Substituído pela revisão " + revision } })
  await packingTicket(tx, order, !!before)
}

/** The online store at the end of a slip, as set in Loja online → Links e QR. Never on iFood orders, whose customers are iFood's. */
async function storeCode(tx: Tx, order: RestaurantOrder, kind: "receipt" | "packing") {
  const qr = order.source === "iFood" || order.marketplace ? null : await slipAddress(tx, kind)
  return { qr, line: qr ? ["Peça online · " + new URL(qr).host] : [] }
}

export async function packingTicket(tx: Tx, order: RestaurantOrder, replaces = false) {
  const { qr, line } = await storeCode(tx, order, "packing")
  return enqueue(tx, [{ kind: "packing", orderId: order.id, number: order.number, token: order.revision ?? 0, station: "Packing", qr,
    lines: [...header(order, "Packing"), ...(replaces ? [strong("SUBSTITUI A CONFERÊNCIA ANTERIOR")] : []), strong("CONFERIR · NÃO PREPARAR"), ...itemLines(order.lines), rule, ...line] }])
}

/** What was taken off, by name. Points and rewards are named without any note about the customer. */
export function benefitLines(order: RestaurantOrder, names = true) {
  const b = order.benefits
  if (!b) return []
  return [pair("Valor sem descontos", money((Math.round(order.total * 100) + Math.round((b.discount + b.fee + b.cashback) * 100)) / 100)),
    ...b.items.filter(i => i.amount > 0).map(i => pair(i.kind === "cashback" ? "Cashback usado" : names ? i.name : "Desconto", "-" + money(i.amount)))]
}

/** Points of this order and the balance, when the owner turned them on in Promoções → Limites. */
async function pointLines(tx: Tx, order: RestaurantOrder) {
  const settings = await config(tx), row = settings.printPoints && order.customerId !== undefined ? await tx.orderPricing.findUnique({ where: { orderId: order.id } }) : null
  if (!row) return { names: settings.printOffers, lines: [] }
  const { points } = await expected(tx, read(row.data)), { available } = await balance(tx, (await rootOf(tx, order.customerId!))!, "points")
  return { names: settings.printOffers, lines: points || available ? [rule, pair("Pontos deste pedido", String(points)), pair("Saldo de pontos", String(available))] : [] }
}

const cashLines = (payment: Payment) => payment.method !== "cash" ? [] : [pair("Dinheiro", money(payment.tendered.toNumber())),
  strong(pair("Troco", money(payment.tendered.minus(payment.amount).toNumber())))]

export async function receiptTicket(tx: Tx, order: RestaurantOrder, payment: Payment) {
  const extra = await pointLines(tx, order), { qr, line } = await storeCode(tx, order, "receipt")
  const label = payment.methodName + (payment.terminalName ? " · " + payment.terminalName : "")
  return enqueue(tx, [{ kind: "receipt", orderId: order.id, number: order.number, token: payment.id, qr,
    lines: ["Recebimento " + payment.id, timestamp(payment.paidAt), rule, ...itemLines(order.lines, undefined, text => text), rule,
      ...benefitLines(order, extra.names), strong(pair("Total do pedido", money(order.total))), ...(order.courtesy ? [pair("Cortesia", money(order.courtesy))] : []),
      pair("Nesta via · " + label, money(payment.amount.toNumber())), ...cashLines(payment), ...extra.lines, rule, ...line] }])
}

/** Money for a Fiado debt, with what is left of it. */
export function repaymentTicket(tx: Tx, payment: Payment, customer: string, debt: Prisma.Decimal) {
  return enqueue(tx, [{ kind: "receipt", number: "F" + payment.id, token: payment.id,
    lines: [strong("PAGAMENTO DE FIADO"), timestamp(payment.paidAt), customer, rule, pair(payment.methodName, money(payment.amount.toNumber())),
      ...cashLines(payment), strong(pair("Dívida restante", money(debt.toNumber())))] }])
}
