import { cepPattern } from "./addresses.ts"
import { cents, type Method } from "./cash.ts"

export const states = {
  waiting: "Sem entregador", assigned: "Atribuído", dispatched: "Em rota",
  failed: "Tentativa falhou", returned: "Retornou", delivered: "Entregue",
}
export type DispatchState = keyof typeof states
export type Courier = { id: number; name: string; active: boolean; archived?: boolean; pay?: number | null; login?: string | null }
export type DeliveryInput = {
  manualFee?: boolean
  draft?: import("./addresses.ts").AddressDraft
  reschedule?: boolean
  areaId?: string; areaVersion?: number; point?: import("./areas.ts").Point
  phone: string; address: string; reference: string; fee: string; minutes: number
  /** "prepaid", or the method planned for the door. */
  collection: Method; tendered: string
  /** New orders only: already paid with this method. Collection stays prepaid; cash uses tendered as the amount received. */
  paid?: Method
  paidTerminal?: string
  paidConfirmed?: boolean
}
export type Delivery = Pick<DeliveryInput, "phone" | "address" | "reference" | "collection" | "draft"> & {
  areaVersion?: number | null; areaId?: string | null; areaName?: string | null; latitude?: number | null; longitude?: number | null; estimatedMinutes?: number | null
  fee: number; arrival: string; state: DispatchState; version: number
  courierId: number | null; tendered: number | null
  changeFloat?: number | null; courierPay?: number | null
  /** Code the courier types to reach the customer on iFood's phone line. */
  localizer?: string | null
  events: { id: number; state: DispatchState; courierId: number | null; actor: string; reason: string | null; createdAt: string }[]
}
export type DeliveryCommand =
  | { action: "add"; name: string }
  | { action: "availability"; courierId: number; active: boolean }
  | { action: "rename"; courierId: number; name: string }
  | { action: "archive"; courierId: number; archived: boolean }
  | { action: "pay"; courierId: number; amount: string }
  | { action: "login"; courierId: number; login: string }
  | { action: "batch"; step: "assign" | "depart" | "undo" | "unassign"; courierId?: number; orders: { orderId: string; version: number; changeFloat?: string }[] }
  | { action: "assign" | "depart" | "deliver" | "fail" | "return"; orderId: string; version: number;
      courierId?: number; reason?: string; tendered?: string; changeFloat?: string }

/** A step from the courier's own screen. id makes sending it again safe; owner is who confirmed it, on which device. */
export type CourierStep = { id: string; owner: { login: string; device: string }
  action: "deliver" | "fail" | "return"; orderId: string; version: number; reason?: string; tendered?: string
  /** Milliseconds since the courier confirmed it, by the phone's own clock. A wrong clock does not matter, only what passed. */
  age?: number }
/** Why the server will never apply a courier's step. After any other failure it keeps waiting on the phone. */
export type ConflictCode = "reassigned" | "canceled" | "stale" | "refused"

/** The courier leaves when the order is due (or now, if that has passed), then travels the area's minutes. */
export function arrivalTime(readyAt: number, travelMinutes: number, now = Date.now()) {
  return new Date(Math.max(now, readyAt) + travelMinutes * 60_000)
}

export function deliveryIssue(input: DeliveryInput, subtotal: number) {
  return placeIssue(input) || collectionIssue(input, subtotal)
}

/** Phone, address, route and fee: the delivery form before payment. */
export function placeIssue(input: DeliveryInput) {
  if (input.draft?.pending) return "Aguarde a localização do endereço."
  if (input.draft?.review) return "Confira o endereço e confirme o ponto de entrega."
  if (input.draft?.cep && !cepPattern.test(input.draft.cep)) return "Confira o CEP: são 8 números."
  if (typeof input.phone !== "string" || !/^[+()\d -]{8,24}$/.test(input.phone) || input.phone.replace(/\D/g, "").length < 8)
    return "Confira o telefone da entrega."
  if (typeof input.address !== "string" || input.address.trim().length < 4 || input.address.length > 240
    || typeof input.reference !== "string" || input.reference.length > 160) return "Confira o endereço e a referência."
  if (!Number.isInteger(input.minutes) || input.minutes < 1 || input.minutes > 1440) return "Informe um trajeto de 1 a 1440 minutos."
  const fee = cents(input.fee)
  if (fee === null || fee > 999999) return "Confira a taxa de entrega."
  return ""
}

/** Already paid, or collected on delivery with optional change. */
export function collectionIssue(input: DeliveryInput, subtotal: number) {
  // Whether each method is in use, and for this kind of order, is checked against the settings by the server.
  if (input.paid !== undefined && (input.collection !== "prepaid" || typeof input.paid !== "string" || !input.paid || input.paid === "prepaid"))
    return "Escolha como o pedido foi pago."
  const fee = cents(input.fee) ?? 0
  if (typeof input.collection !== "string" || !input.collection) return "Escolha a forma de recebimento."
  if ((input.collection === "cash" || input.paid === "cash") && (typeof input.tendered !== "string" || (input.tendered !== "" && (cents(input.tendered) ?? -1) < Math.round(subtotal * 100) + fee)))
    return input.paid ? "O valor recebido deve cobrir o pedido e a taxa." : "O valor para troco deve cobrir o pedido e a taxa."
  return ""
}

export function canCollect(delivery?: Delivery) {
  return !delivery || delivery.collection === "prepaid" || delivery.state === "delivered"
}

type Job = { status: string; paid?: boolean; delivery: Pick<Delivery, "state" | "collection" | "arrival" | "events"> }

/** What the dispatcher does next: 0 needs a courier, 1 can leave, 2 failed attempt, 3 waits for the kitchen, 4 on the road, 5 settlement. */
export function nextStep({ status, paid, delivery: job }: Job) {
  const packed = status === "ready"
  if (job.state === "delivered") return 5
  if (job.state === "dispatched") return 4
  if (job.state === "failed") return 2
  if (!packed) return 3
  if (job.state === "assigned") return job.collection === "prepaid" && !paid ? 3 : 1
  return 0
}

export function byNextStep<T extends Job>(a: T, b: T) {
  return nextStep(a) - nextStep(b) || Date.parse(a.delivery.arrival) - Date.parse(b.delivery.arrival)
}

/** The dispatcher's groups, in the order of byNextStep. */
export const stages = [
  ["assign", "Sem entregador"], ["leave", "Prontos para sair"], ["failed", "Tentativa falhou"], ["payment", "Aguardam pagamento"],
  ["kitchen", "Na cozinha"], ["road", "Em rota"], ["settle", "Para acerto"],
] as const

export function stageOf(job: Job): typeof stages[number][0] {
  // Packed and assigned, but a prepaid order still needs its payment.
  if (nextStep(job) === 3) return job.status === "ready" ? "payment" : "kitchen"
  return (["assign", "leave", "failed", "kitchen", "road", "settle"] as const)[nextStep(job)]
}

/** A courier can be chosen, or changed, until the order leaves. */
export function canAssign(state: DispatchState) {
  return state === "waiting" || state === "assigned" || state === "returned"
}

/** What a courier already has, as a short label for choosing between them. */
export function courierLoad(orders: { status: string; delivery: Pick<Delivery, "state" | "courierId"> }[], courierId: number) {
  const own = orders.filter(o => o.status !== "completed" && o.delivery.courierId === courierId).map(o => o.delivery.state)
  const road = own.filter(state => state === "dispatched" || state === "failed").length
  const ready = own.filter(state => state === "assigned").length
  return road ? road + " em rota" : ready ? ready + " para sair" : "livre"
}

/** When the courier last left with the order. */
export function departedAt(job: Pick<Delivery, "events">) {
  return job.events.findLast(event => event.state === "dispatched")?.createdAt
}

/** Delivered, unpaid orders a courier still has to hand over, oldest promise first. */
export function courierSettlement<T extends { paid?: boolean; status: string; canceled?: boolean; delivery?: Pick<Delivery, "state" | "collection" | "courierId" | "arrival"> }>(orders: T[], courierId: number) {
  return orders.filter(o => o.delivery && !o.paid && !o.canceled && o.status !== "completed" && o.delivery.courierId === courierId
    && o.delivery.state === "delivered" && o.delivery.collection !== "prepaid")
    .sort((a, b) => Date.parse(a.delivery!.arrival) - Date.parse(b.delivery!.arrival))
}
