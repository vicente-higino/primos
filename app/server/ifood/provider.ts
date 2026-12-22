// The boundary with iFood. Only adapters know the provider's own formats, addresses and credentials.
import { z } from "zod"
import type { UpdateKind } from "../../src/marketplace.ts"
import { point } from "../http/common.ts"

/** `data` is the dispute of DISPUTE and DISPUTE_SETTLED events, still unchecked. */
export type ProviderEvent = { id: string; code: string; orderId: string; data?: unknown }
export type CancelReason = { code: string; label: string }
export type Update = { orderId: string; kind: UpdateKind; reason?: string; disputeId?: string }

export interface MarketplaceProvider {
  /** Events not yet acknowledged. The same event can come back more than once. */
  poll(): Promise<ProviderEvent[]>
  acknowledge(ids: string[]): Promise<void>
  /** Translated order details, still unchecked. */
  order(id: string): Promise<unknown>
  reasons(orderId: string): Promise<CancelReason[]>
  send(update: Update): Promise<void>
}

/** The provider answered and will not accept this update: retrying cannot help. Any other error is retried. */
export class ProviderRefused extends Error {}

const units = z.int().nonnegative().max(99_999_999)
const text = (max: number) => z.string().trim().min(1).max(max)
const time = z.iso.datetime({ offset: true })

export const marketDispute = z.object({ id: text(100), kind: z.literal("cancel"), message: text(500), deadline: time, cancelsOnTimeout: z.boolean() })
export const marketSettlement = z.object({ id: text(100), accepted: z.boolean() })

export const marketDetails = z.object({
  displayId: text(20),
  type: z.enum(["Delivery", "Pickup"]),
  deadline: time,
  scheduledFor: time.optional(),
  customer: z.object({ name: text(120), phone: text(24).optional(), localizer: text(20).optional(), document: text(20).optional() }),
  notes: z.string().max(500).optional(),
  pickupCode: text(20).optional(),
  delivery: z.object({ address: text(240), reference: z.string().max(160), point: point.optional(), feeCents: units, arrival: time }).optional(),
  items: z.array(z.object({
    code: text(100).optional(), name: text(200), quantity: z.int().min(1).max(1000), notes: z.string().max(500).optional(), unitCents: units,
    options: z.array(z.object({ group: z.string().max(200), name: text(200), quantity: z.int().min(1).max(99), unitCents: units })).max(100),
  })).min(1).max(100),
  subtotalCents: units,
  serviceCents: units,
  discounts: z.array(z.object({ cents: units, sponsor: z.enum(["iFood", "Loja"]) })).max(20),
  totalCents: units,
  // iFood's own words. Each one is also the ID of the method that receives it here.
  payment: z.object({ online: z.boolean(), method: z.enum(["pix", "cash", "card"]), brand: text(40).optional(), changeForCents: units.optional() }),
}).refine(o => (o.type === "Delivery") === !!o.delivery, "delivery")
  // The amount to collect depends on these figures agreeing, so a mismatch needs a person.
  .refine(o => o.subtotalCents + o.serviceCents + (o.delivery?.feeCents ?? 0)
    - o.discounts.reduce((sum, d) => sum + d.cents, 0) === o.totalCents, "total")
  .refine(o => o.payment.changeForCents === undefined || (!o.payment.online && o.payment.changeForCents >= o.totalCents), "change")
