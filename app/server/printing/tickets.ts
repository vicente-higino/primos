import type { Prisma, Payment } from "../../generated/prisma/client.ts"
import type { RestaurantOrder, Station, OrderLine } from "../../src/domain.ts"
import { printLabels, typedTriggers, type OrderType, type Trigger } from "../../src/printing.ts"
import { menuLabel, typeLabels, money } from "../../src/ticketLabels.ts"
import { itemBlocks, kitchenLines, packingWork, pizzaSide } from "../../src/kitchen.ts"
import { paperKitchen, stationNames } from "../stations.ts"
import { config, rootOf } from "../crm/common.ts"
import { expected, read } from "../crm/pricing.ts"
import { balance } from "../crm/wallet.ts"
import { activeCourtesies, activeReceipts, courtesyTotal, receiptSummary } from "../receipts.ts"
import { slipAddress } from "../store/slips.ts"
import { big, pair, rule, strong } from "./layout.ts"
import { isDeepStrictEqual } from "node:util"

type Tx = Prisma.TransactionClient
type Ticket = { kind: Trigger; number: string; orderId?: string; token: string | number; station?: Station; lines: string[]; qr?: string | null
  /** What is being sold to eat in, to take away or to deliver. Only slips to prepare, pack or check have it. */
  type?: OrderType; revision?: number
  /** One slip for several stations, already addressed: the printer, what it answers for and the stations on paper. */
  joined?: { printer: number; covers: Station[]; shown: Station[] } }
export const timestamp = (date: Date | string) => new Date(date).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).replace(",", "")
/** "30/12 20:10", or only "20:10" on the same day as `from`. */
function clock(date: string, from?: string) {
  const [day, time] = timestamp(date).split(" ")
  return from && timestamp(from).startsWith(day) ? time : day.slice(0, 5) + " " + time
}

/** Which printers a slip comes out of. */
async function routing(tx: Tx) {
  const printers = await tx.printer.findMany({ orderBy: { id: "asc" } }), paper = await paperKitchen(tx)
  const route = (kind: Trigger, type?: OrderType, station?: Station) => {
    const routes = printers.filter(p => p.triggers.includes(kind) && (!station || p.stations.includes(station))
      && (!type || !typedTriggers.includes(kind) || p.orderTypes.includes(type))), active = routes.filter(p => p.enabled)
    // On paper a slip is the only way the kitchen learns of an order, so with every printer paused it waits there and
    // Pedidos warns, instead of never existing. The virtual one keeps nothing for anybody.
    const matches = active.length || !paper || !(station || kind === "order") ? active : routes.filter(p => p.target !== "virtual")
    const dedicated = matches.filter(p => p.id !== 1)
    return dedicated.length ? dedicated : matches
  }
  return { printers, route }
}
/** These go in one slip on a printer that joins its stations. The checklist to pack always has its own. */
const joinable: Trigger[] = ["kitchen", "addition", "correction", "cancel"]

// The route and immutable text are recorded with the sale. The worker never reads a later order to build a slip.
export async function enqueue(tx: Tx, tickets: Ticket[]) {
  if (!tickets.length) return
  const state = await tx.serviceState.findUnique({ where: { id: 1 }, select: { origin: true } })
  const footer = state?.origin === "demo" ? "DEMONSTRAÇÃO · SEM VALOR FISCAL" : "SEM VALOR FISCAL"
  const { printers, route } = await routing(tx)
  const nameOf = await stationNames(tx)
  const jobs = tickets.flatMap(({ kind, number, orderId, token, station, lines, qr, type, revision, joined }) => {
    const to = joined ? printers.filter(p => p.id === joined.printer) : route(kind, type, station).filter(p => !(station && p.joined && joinable.includes(kind)))
    const where = joined ? joined.shown.map(nameOf).join(" + ") : station && nameOf(station)
    const label = [printLabels[kind], where, "#" + number].filter(Boolean).join(" · ")
    const title = [printLabels[kind], where].filter(Boolean).join(" · ").toUpperCase()
    const stations = joined?.covers ?? []
    const content = [...(where ? [] : ["PRIMOS"]), strong(title), big("#" + number), ...lines, rule, footer].join("\n")
    return to.map(p => ({
      event: JSON.stringify([kind, orderId, token, joined ? stations : station]), kind, orderId, station, stations, revision, printerId: p.id, target: p.target, label, content, qr,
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

function header(order: RestaurantOrder, station?: Station) {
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
  const paper = await paperKitchen(tx), nameOf = await stationNames(tx)
  const { id: orderId, number, revision = 0, orderType: type } = order
  const stations = [...new Set([...order.stationTasks, ...before?.stationTasks ?? []].map(t => t.station))]
  // On paper whoever packs has every order's slip, so a cancellation must reach them too.
  if (paper && order.canceled && !stations.includes("Packing")) stations.push("Packing")
  // Lines keep Embalagem in their route even when the order has no packing ticket. Beside other stations it lists only
  // its own items, since the others already have the rest.
  const items = (from: RestaurantOrder, station: Station, alone: boolean) => from.stationTasks.some(t => t.station === station)
    ? from.lines.filter(l => l.stations.includes(station) && (alone || station !== "Packing" || packingWork(l))) : []

  /** What one piece of paper tells these stations, or nothing when nothing changed for them. */
  function slip(group: Station[], joined: boolean): { kind: Trigger; lines: string[]; shown: Station[] } | undefined {
    if (order.canceled) return { kind: "cancel", shown: group, lines: [big("CANCELADO"), strong("NÃO PREPARAR"), "Revisão " + revision] }
    const alone = group.length === 1
    const work = group.map(station => {
      const next = items(order, station, alone), old = before ? items(before, station, alone) : []
      return { station, next, added: difference(next, old), removed: difference(old, next) }
    })
    const top = header(order, alone ? group[0] : undefined)
    const body = (pick: (w: typeof work[number]) => OrderLine[]) => work.flatMap(w => {
      const lines = pick(w)
      return lines.length ? [{ station: w.station, lines: [...(joined && !alone ? [rule, strong(nameOf(w.station).toUpperCase())] : []), ...itemLines(lines, w.station)] }] : []
    })
    const make = (kind: Trigger, parts: ReturnType<typeof body>, intro: string[] = [], empty: string[] = []) =>
      ({ kind, shown: parts.length ? parts.map(p => p.station) : group, lines: [...top, ...intro, ...(parts.length ? parts.flatMap(p => p.lines) : empty)] })
    if (!before) return make("kitchen", body(w => w.next))
    const added = work.some(w => w.added.length), removed = work.some(w => w.removed.length), notes = order.notes !== before.notes
    if (!removed && added && !notes) return make("addition", body(w => w.added), [strong("ACRESCENTAR SOMENTE")])
    if (removed || added || notes || (alone && group[0] === "Packing"))
      return make("correction", body(w => kitchenLines(w.next, w.station)), [strong("SUBSTITUI A COMANDA ANTERIOR")],
        [work.some(w => w.next.length) ? "Sem novos itens. Conferir." : alone ? "SEM ITENS NESTA ESTAÇÃO" : "SEM ITENS PARA PREPARAR"])
  }

  const base = { number, orderId, token: revision, type, revision }
  const tickets: Ticket[] = stations.flatMap(station => {
    const made = slip([station], false)
    return made ? [{ ...base, station, kind: made.kind, lines: made.lines }] : []
  })
  const replaced = tickets.filter(t => t.kind === "correction").map(t => t.station!)
  // A printer that joins its stations gets one slip for those it serves in this order.
  const { printers, route } = await routing(tx), all = await tx.station.findMany({ select: { id: true }, orderBy: { id: "asc" } })
  const covered: Station[][] = []
  for (const printer of printers.filter(p => p.joined)) {
    let left = stations
    for (const kind of order.canceled ? ["cancel"] as const : before ? ["correction", "addition"] as const : ["kitchen"] as const) {
      const here = (station: Station) => route(kind, type, station).some(p => p.id === printer.id), group = left.filter(here)
      const made = group.length ? slip(group, true) : undefined
      if (made?.kind !== kind) continue
      left = left.filter(s => !group.includes(s))
      // Everything it would print for an order like this, so a correction also replaces a slip from when there were more stations.
      const covers = all.map(s => s.id).filter(here)
      if (kind === "correction") covered.push(covers)
      tickets.push({ ...base, kind, lines: made.lines, joined: { printer: printer.id, covers, shown: made.shown } })
    }
  }
  // Pending revisions superseded by a replacement or cancellation must not print after recovery.
  const retire = (where: Prisma.PrintJobWhereInput) => tx.printJob.updateMany({ where: { AND: [{ orderId, status: { in: unsettled } }, where] },
    data: { status: "obsolete", note: "Substituído pela revisão " + revision } })
  const work = ["kitchen", "addition", "correction"]
  if (order.canceled) await retire({ kind: { in: ["order", "packing", ...work] } })
  else if (before) {
    await retire({ kind: "order" })
    if (replaced.length) await retire({ station: { in: replaced }, kind: { in: [...work, "packing"] } })
    // Only the same stations: another printer that shares some of them may have had nothing to correct.
    for (const stations of covered) await retire({ kind: { in: work }, stations: { equals: stations } })
  }
  await enqueue(tx, [...tickets, await orderTicket(tx, order, !!before)])
  // With screens this slip comes out when the order is ready. On paper it goes with the others, to pack by.
  if (!paper || order.canceled) return
  const revised = before && (difference(order.lines, before.lines).length > 0 || difference(before.lines, order.lines).length > 0 || order.notes !== before.notes || whoOf(order) !== whoOf(before))
  if (before && !revised) return
  if (before) await retire({ kind: "packing" })
  await packingTicket(tx, order, !!before)
}

/** The whole order for the counter or for whoever delivers, with what is left to receive. Read from the saved rows. */
async function orderTicket(tx: Tx, order: RestaurantOrder, replaces: boolean): Promise<Ticket> {
  const revision = order.revision ?? 0
  const base = { kind: "order" as const, orderId: order.id, number: order.number, token: revision, type: order.orderType, revision }
  if (order.canceled) return { ...base, lines: [big("CANCELADO"), strong(typeLabels[order.orderType]), ...(whoOf(order) ? [whoOf(order)] : []), "Revisão " + revision] }
  const { delivery, payments, courtesies, total, onlinePaid, contactPhone } = await tx.order.findUniqueOrThrow({ where: { id: order.id },
    select: { delivery: true, payments: activeReceipts, courtesies: activeCourtesies, total: true, onlinePaid: true, contactPhone: true } })
  const due = order.paid || onlinePaid ? 0 : Math.max(0, total.minus(receiptSummary(payments).collected).minus(courtesyTotal(courtesies)).toNumber())
  const door = delivery && delivery.collection !== "prepaid", planned = door ? delivery.collection : order.preferredMethod
  const method = due && planned ? await tx.paymentMethod.findUnique({ where: { id: planned }, select: { receiptName: true } }) : null
  const change = door && planned === "cash" && delivery.tendered?.gt(due) ? delivery.tendered : null
  return { ...base, lines: [...header(order, "Packing"), ...(replaces ? [strong("SUBSTITUI O PEDIDO ANTERIOR")] : []),
    ...itemLines(order.lines), rule,
    ...(delivery ? [...(order.customer.trim() ? [strong(order.customer.trim())] : []), delivery.phone, ...(delivery.localizer ? ["Localizador iFood " + delivery.localizer] : []),
      strong(delivery.address), delivery.reference, strong("Até " + clock(delivery.arrival.toISOString(), order.createdAt)), rule] : contactPhone ? [contactPhone, rule] : []),
    ...(delivery ? [pair("Taxa inclusa", money(delivery.fee.toNumber()))] : []), strong(pair("Total", money(total.toNumber()))),
    ...(!due ? [strong(onlinePaid ? "PAGO NO IFOOD" : "PAGO")] : [strong(pair([door ? "Cobrar na entrega" : "A receber", method?.receiptName].filter(Boolean).join(" · "), money(due)))]),
    ...(change ? [pair("Dinheiro", money(change.toNumber())), strong(pair("Troco", money(change.minus(due).toNumber())))] : [])] }
}

/** The online store at the end of a slip, as set in Loja online → Links e QR. Never on iFood orders, whose customers are iFood's. */
async function storeCode(tx: Tx, order: RestaurantOrder, kind: "receipt" | "packing") {
  const qr = order.source === "iFood" || order.marketplace ? null : await slipAddress(tx, kind)
  return { qr, line: qr ? ["Peça online · " + new URL(qr).host] : [] }
}

export async function packingTicket(tx: Tx, order: RestaurantOrder, replaces = false) {
  const { qr, line } = await storeCode(tx, order, "packing")
  return enqueue(tx, [{ kind: "packing", orderId: order.id, number: order.number, token: order.revision ?? 0, revision: order.revision ?? 0, type: order.orderType, station: "Packing", qr,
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
