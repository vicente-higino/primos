import { cepPattern } from "./addresses.ts"
import { cents, type Method } from "./cash.ts"

export const states = {
  waiting: "Sem motoboy", assigned: "Atribuído", dispatched: "Em rota",
  failed: "Tentativa falhou", returned: "Retornou", delivered: "Entregue",
}
export type DispatchState = keyof typeof states
export type Courier = { id: number; name: string; active: boolean }
export type DeliveryInput = {
  manualFee?: boolean
  draft?: import("./addresses.ts").AddressDraft
  reschedule?: boolean
  areaId?: string; areaVersion?: number; point?: import("./areas.ts").Point
  phone: string; address: string; reference: string; fee: string; minutes: number
  collection: "prepaid" | Method; tendered: string
  /** New orders only: already paid with this method. Collection stays prepaid; cash uses tendered as the amount received. */
  paid?: Method
}
export type Delivery = Pick<DeliveryInput, "phone" | "address" | "reference" | "collection" | "draft"> & {
  areaVersion?: number | null; areaId?: string | null; areaName?: string | null; latitude?: number | null; longitude?: number | null; estimatedMinutes?: number | null
  fee: number; arrival: string; state: DispatchState; version: number
  courierId: number | null; tendered: number | null
  events: { id: number; state: DispatchState; courierId: number | null; actor: string; reason: string | null; createdAt: string }[]
}
export type DeliveryCommand =
  | { action: "add"; name: string }
  | { action: "availability"; courierId: number; active: boolean }
  | { action: "assign" | "depart" | "deliver" | "fail" | "return"; orderId: string; version: number;
      courierId?: number; reason?: string; tendered?: string }

/** The courier leaves when the order is due (or now, if that has passed), then travels the area's minutes. */
export function arrivalTime(readyAt: number, travelMinutes: number, now = Date.now()) {
  return new Date(Math.max(now, readyAt) + travelMinutes * 60_000)
}

export function deliveryIssue(input: DeliveryInput, subtotal: number) {
  if (input.draft?.pending) return "Aguarde a localização do endereço."
  if (input.draft?.review) return "Confira o endereço e confirme o ponto de entrega."
  if (input.draft?.cep && !cepPattern.test(input.draft.cep)) return "Confira o CEP: são 8 números."
  if (typeof input.phone !== "string" || !/^[+()\d -]{8,24}$/.test(input.phone) || input.phone.replace(/\D/g, "").length < 8)
    return "Confira o telefone da entrega."
  if (typeof input.address !== "string" || input.address.trim().length < 4 || input.address.length > 240
    || typeof input.reference !== "string" || input.reference.length > 160) return "Confira o endereço e a referência."
  if (!Number.isInteger(input.minutes) || input.minutes < 1 || input.minutes > 1440) return "Informe um trajeto de 1 a 1440 minutos."
  if (input.paid !== undefined && (input.collection !== "prepaid" || !["cash", "pix", "card"].includes(input.paid)))
    return "Escolha como o pedido foi pago."
  const fee = cents(input.fee)
  if (fee === null || fee > 999999) return "Confira a taxa de entrega."
  if (!["prepaid", "cash", "pix", "card"].includes(input.collection)) return "Escolha a forma de recebimento."
  if ((input.collection === "cash" || input.paid === "cash") && (typeof input.tendered !== "string" || (input.tendered !== "" && (cents(input.tendered) ?? -1) < Math.round(subtotal * 100) + fee)))
    return input.paid ? "O valor recebido deve cobrir o pedido e a taxa." : "O valor para troco deve cobrir o pedido e a taxa."
  return ""
}

export function canCollect(delivery?: Delivery) {
  return !delivery || delivery.collection === "prepaid" || delivery.state === "delivered"
}
