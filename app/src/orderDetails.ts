import { areaIssue, quote, type DeliveryPlan } from "./areas.ts"
import type { Method } from "./cash.ts"
import { deliveryIssue, type DeliveryInput } from "./delivery.ts"
import type { RestaurantOrder } from "./domain.ts"

export type OrderDetails = {
  customer: string
  phone: string
  method: Method | null
  delivery?: DeliveryInput
  /** Note for the whole order; older clients leave it out, which keeps the saved one. */
  notes?: string
}

/** Orders without a name used to be saved with these texts. They now have none. */
export const customerName = (saved: string) => saved === "Mesa sem identificação" || saved === "Cliente" ? "" : saved

/** "#12 · Ana", or only the number when nobody gave a name. */
export const orderTitle = ({ number, customer }: Pick<RestaurantOrder, "number" | "customer">) => "#" + number + (customer && " · " + customer)

export function orderDetails(order: RestaurantOrder): OrderDetails {
  const job = order.delivery
  return {
    customer: order.customer, phone: order.contactPhone ?? "", notes: order.notes ?? "",
    method: order.receipt?.method ?? order.preferredMethod ?? null,
    delivery: job && {
      draft: job.draft,
      phone: job.phone, address: job.address, reference: job.reference,
      // The full fee: what an offer takes off it is worked out again.
      fee: (job.fee + (order.benefits?.fee ?? 0)).toFixed(2).replace(".", ","), minutes: job.estimatedMinutes ?? 45,
      collection: job.collection, tendered: job.tendered === null || job.tendered === order.total
        ? "" : job.tendered.toFixed(2).replace(".", ","),
      areaVersion: job.areaVersion ?? 0, areaId: job.areaId ?? "default",
      point: job.latitude != null && job.longitude != null ? { lat: job.latitude, lng: job.longitude } : undefined,
    },
  }
}

type Destination = { address: string; latitude?: number | null; longitude?: number | null; areaId?: string | null }

export function moved(input: DeliveryInput, original: Destination) {
  return input.address.trim() !== original.address || (original.latitude ?? undefined) !== input.point?.lat
    || (original.longitude ?? undefined) !== input.point?.lng || (original.areaId ?? "default") !== (input.areaId ?? "default")
}

export function detailsIssue(details: OrderDetails, original: Destination | null | undefined, subtotal: number, plan: DeliveryPlan) {
  const { customer, phone, method, delivery } = details
  if (typeof customer !== "string" || customer.length > 160) return "Confira o nome ou identificação."
  if (typeof phone !== "string" || (phone && (!/^[+()\d -]{8,24}$/.test(phone) || phone.replace(/\D/g,"").length < 8)))
    return "Confira o telefone."
  if (method !== null && (typeof method !== "string" || !method)) return "Confira a forma de pagamento."
  if (!original) return delivery === undefined ? "" : "Pedido sem entrega."
  if (!delivery) return "Preencha os dados da entrega."
  const issue = deliveryIssue(delivery, subtotal)
  if (issue || !moved(delivery, original)) return issue
  // A new address needs a current area. A manual fee applies only to this order.
  const suggested = quote(plan, delivery.point, delivery.areaId)
  return areaIssue(plan, { ...delivery, fee: (suggested.feeCents / 100).toFixed(2) })
}
