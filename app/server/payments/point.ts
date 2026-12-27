import { z } from "zod"
import { machineName, type PointMachine } from "../../src/machineCharge.ts"
import { caller, cents, mercadoPago } from "./mercadoPago.ts"
import { ProviderDeclined, type Charge, type PaymentProvider } from "./provider.ts"

/*
 * Mercado Pago's card machines (Point) through the same Orders API (owner request, 2026-12-27). It sends the amount, the
 * order's number and the kind of card, never the customer's data, and nothing about a card comes back. A machine takes
 * charges only in the integrated mode ("PDV"), which a manager turns on for each one.
 */
const order = z.object({
  id: z.string().min(1).max(100), external_reference: z.string(), status: z.string(), last_updated_date: z.iso.datetime({ offset: true }).nullish().catch(null),
  transactions: z.object({ payments: z.array(z.object({ id: z.string().min(1).max(100), amount: cents, paid_amount: cents.nullish() })).min(1) }),
})
const states: Record<string, Charge["state"]> = { created: "waiting", at_terminal: "waiting", action_required: "waiting", processed: "confirmed", refunded: "confirmed", failed: "refused", canceled: "canceled", expired: "expired" }

function read(value: unknown): Charge {
  const row = order.parse(value), [payment] = row.transactions.payments, known = states[row.status] ?? "unknown"
  // Less than what was asked is not this charge paid.
  const state = known === "confirmed" && payment.paid_amount != null && payment.paid_amount < payment.amount ? "unknown" : known
  return { id: row.id, key: row.external_reference, amountCents: payment.amount, state, reference: payment.id,
    // Its guide says this state never changes: only the machine's own screen tells how it ended.
    ...(row.status === "action_required" ? { review: true } : {}), ...(row.status === "refunded" ? { refundedCents: payment.amount } : {}),
    ...(state === "confirmed" ? { confirmedAt: row.last_updated_date ?? new Date().toISOString() } : {}) }
}

export type PointProvider = Pick<PaymentProvider, "charge" | "find" | "cancel" | "notice">
export function point(token: string, secret?: string): PointProvider {
  const call = caller(token), one = async (id: string) => read(await call("GET", "/v1/orders/" + encodeURIComponent(id)))
  return {
    // The same signature as the store's, for the same application.
    notice: mercadoPago({ token, email: "", secret }).notice,
    async charge({ key, orderNumber, amountCents, method, terminal, minutes = 10 }) {
      try {
        return read(await call("POST", "/v1/orders", key, { type: "point", external_reference: key, expiration_time: `PT${minutes}M`, description: "Pedido " + orderNumber,
          transactions: { payments: [{ amount: (amountCents / 100).toFixed(2) }] },
          config: { point: { terminal_id: terminal }, ...(method ? { payment_method: { default_type: method } } : {}) } }))
      } catch (error) {
        // The machine still holds an earlier charge, so this one was not made. Any other conflict stays unknown.
        if (error instanceof Error && error.message.includes("already_queued")) throw new ProviderDeclined(error.message)
        throw error
      }
    },
    async find(key, id) {
      if (id) return one(id)
      const day = 86_400_000, query = new URLSearchParams({ begin_date: new Date(Date.now() - day).toISOString(), end_date: new Date(Date.now() + day).toISOString(), external_reference: key })
      const { data } = z.object({ data: z.array(z.object({ id: z.string(), external_reference: z.string().nullish() })) }).parse(await call("GET", "/v1/orders?" + query))
      const row = data.find(r => r.external_reference === key)
      return row ? one(row.id) : null
    },
    /** An answer still "waiting" means the machine has not let it go: newer ones cancel by themselves, the others only on their own keys. */
    async cancel(key, id) {
      if (!id) throw new Error("Charge not found yet")
      try { await call("POST", `/v1/orders/${encodeURIComponent(id)}/cancel`, "cancel-" + key, undefined, { "x-allow-cancelable-status": "at_terminal" }) }
      catch (error) { if (!(error instanceof ProviderDeclined) && !(error instanceof Error && error.message.startsWith("Mercado Pago answered 409"))) throw error }
      return one(id)
    },
  }
}

const listed = z.object({ data: z.object({ terminals: z.array(z.object({ id: z.string().min(1).max(100), operating_mode: z.string().nullish() })).max(200) }) })
/** The machines in the account of this key. */
export async function pointMachines(token: string): Promise<Omit<PointMachine, "terminalId">[]> {
  const { data } = listed.parse(await caller(token)("GET", "/terminals/v1/list?limit=50&offset=0"))
  return data.terminals.map(({ id, operating_mode: mode }) => ({ id, ...machineName(id), mode: mode === "PDV" ? "integrated" : mode === "STANDALONE" ? "alone" : "unknown" }))
}
/** Takes effect when the machine is turned off and on again. */
export async function setPointMode(token: string, id: string, integrated: boolean) {
  await caller(token)("PATCH", "/terminals/v1/setup", undefined, { terminals: [{ id, operating_mode: integrated ? "PDV" : "STANDALONE" }] })
}
