// The boundary with Pix, card terminal, TEF and voucher providers. Only mercadoPago.ts, for the online
// store, and point.ts, for the card machines, connect to one, both off by default (owner decisions, 2026-12-24 and 2026-12-27). Recording payments by hand must keep working without
// internet. An adapter is added only with the owner's provider and approval, its keys declared in src/settings.ts, and never
// with card numbers, CVV, tracks or PINs, which these shapes cannot carry.
import { z } from "zod"

export const providerKinds = ["pix", "terminal", "tef", "voucher"] as const
const units = z.int().positive().max(99_999_999)
const text = (max: number) => z.string().trim().min(1).max(max)

/** `key` is made here and sent again on a retry, so a provider never charges twice for one attempt. */
export type ChargeRequest = { key: string; orderNumber: string; amountCents: number; method: string; /** The provider's id of the card machine. */ terminal?: string; /** How long the customer may take to pay. */ minutes?: number
  /** By card, typed only on the provider's own page, which returns the customer to `back`. */ card?: { installments: number; back?: string } }

/**
 * waiting: the customer has not paid. unknown: nobody can tell yet, so it must be asked again and never charged again.
 * Only confirmed may become a receipt.
 */
export const chargeStates = ["waiting", "confirmed", "refused", "canceled", "expired", "unknown"] as const
export const charge = z.object({
  id: text(100), key: text(100), state: z.enum(chargeStates), amountCents: units,
  /** Pix copy-and-paste text, shown as a QR code. */
  payload: z.string().max(2000).optional(),
  /** The provider's page where the card is typed, and whether it still examines what was paid there. */
  url: z.url().max(2000).optional(), review: z.boolean().optional(),
  /** Provider's own number for the operation, for finding it in their portal. */
  reference: text(100).optional(), /** What already went back to the customer. */ refundedCents: z.int().nonnegative().optional(), /** The customer's bank asked for the money back. */ disputed: z.boolean().optional(), confirmedAt: z.iso.datetime({ offset: true }).optional(), expiresAt: z.iso.datetime({ offset: true }).optional(),
}).refine(c => (c.state === "confirmed") === !!c.confirmedAt, "confirmation")
export type Charge = z.infer<typeof charge>

export const providerRefund = z.object({ id: text(100), key: text(100), chargeId: text(100), amountCents: units, state: z.enum(["pending", "confirmed", "refused"]) })
export type ProviderRefund = z.infer<typeof providerRefund>

/** One line of a provider's statement. `reference` finds the payment; a doubtful one is left for a person. */
export const providerDeposit = z.object({ reference: text(100), grossCents: units, feeCents: z.int().nonnegative(), netCents: z.int(), paidOn: z.iso.date() })
  .refine(d => d.grossCents - d.feeCents === d.netCents, "net")
export type ProviderDeposit = z.infer<typeof providerDeposit>

export type Notice = { id: string; request: string; signature: string }

export interface PaymentProvider {
  readonly kind: typeof providerKinds[number]
  readonly simulated: boolean
  charge(request: ChargeRequest): Promise<Charge>
  /** Asked after a lost answer, by the key made here, since the provider's `id` may never have arrived. */
  find(key: string, id?: string): Promise<Charge | null>
  cancel(key: string, id?: string): Promise<Charge>
  refund(key: string, chargeKey: string, amountCents: number, id?: string): Promise<ProviderRefund>
  /** For a provider that signs what it sends: checks the exact bytes received before reading them. Null when it does not match. */
  callback?(body: Uint8Array, signature: string): Charge | null
  /** For one that signs only the operation's number: that number, which must then be asked about. Null when it does not match. */
  notice?(notice: Notice): string | null
  deposits?(day: string): Promise<ProviderDeposit[]>
}

/** The provider answered and will not do it. Any other error leaves the result unknown. */
export class ProviderDeclined extends Error {}

/**
 * Charges once and settles what happened. After any failure it asks by key and never charges again by itself: with no
 * certain answer the state is unknown, and the operator decides after checking the machine or the bank.
 */
export async function chargeOnce(provider: Pick<PaymentProvider, "charge" | "find">, request: ChargeRequest): Promise<Charge> {
  const checked = (value: unknown) => {
    const result = charge.safeParse(value)
    // Another key or amount is some other operation, whatever its state says.
    return result.success && result.data.key === request.key && result.data.amountCents === request.amountCents ? result.data : null
  }
  const unknown: Charge = { id: request.key, key: request.key, state: "unknown", amountCents: request.amountCents }
  try { return checked(await provider.charge(request)) ?? unknown }
  catch (error) {
    if (error instanceof ProviderDeclined) return { ...unknown, state: "refused" }
    try { return checked(await provider.find(request.key)) ?? unknown } catch { return unknown }
  }
}
