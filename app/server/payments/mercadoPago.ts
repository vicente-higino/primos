import { createHmac, timingSafeEqual } from "node:crypto"
import { z } from "zod"
import { ProviderDeclined, type Charge, type PaymentProvider } from "./provider.ts"

/*
 * Pix and cards through Mercado Pago's Orders API, for the online store (owner decisions, 2026-12-24). Cards are typed only on
 * Mercado Pago's own page and never pass through here. It sends the amount, the order's code and the restaurant's own e-mail, never the customer's name, phone or address. The answer of a lookup is the only
 * thing that says money arrived: a notice only says which operation to look up.
 */
const home = "https://api.mercadopago.com"
/** Tests answer from a server of their own, and never reach the provider. */
const base = () => process.env.PRIMOS_TEST === "1" ? process.env.PRIMOS_MERCADO_PAGO_URL ?? "http://127.0.0.1:9" : home

export const cents = z.union([z.string().regex(/^\d{1,9}(\.\d{1,2})?$/), z.number().nonnegative()]).transform(value => Math.round(Number(value) * 100))
const date = z.iso.datetime({ offset: true })
const order = z.object({
  id: z.string().min(1).max(100), external_reference: z.string(), status: z.string(), status_detail: z.string().nullish(), total_amount: cents,
  last_updated_date: date.nullish().catch(null), checkout_url: z.string().max(2_000).nullish(),
  transactions: z.object({
    payments: z.array(z.object({ id: z.string().min(1).max(100), status: z.string().nullish(), paid_amount: cents.nullish(), date_of_expiration: date.nullish().catch(null),
      payment_method: z.object({ qr_code: z.string().max(2_000).nullish() }).nullish() })).nullish(),
    refunds: z.array(z.object({ amount: cents, status: z.string().nullish() })).nullish(),
  }).nullish(),
})
/** Only a page of the provider. A customer is never sent anywhere else. */
const page = (text?: string | null) => { try { const url = new URL(text ?? ""); return (url.protocol === "https:" && /(^|\.)mercadopago\.com(\.br)?$/.test(url.hostname)) || (process.env.PRIMOS_TEST === "1" && url.hostname === "127.0.0.1") ? url.href : undefined } catch { return undefined } }
type Order = z.infer<typeof order>

/** Everything not known for certain stays "unknown", which is asked again and never taken for a payment. */
function read(row: Order): Charge {
  // A page waiting for its card has no payment yet, and one tried twice has two.
  const payments = row.transactions?.payments ?? [], payment = payments.find(p => p.status === "processed" || p.status === "refunded") ?? payments.at(-1), detail = row.status_detail ?? "", paid = row.status === "processed" || row.status === "refunded" || row.status === "charged_back"
  const state: Charge["state"] = paid ? "confirmed" : row.status === "action_required" || row.status === "created" || row.status === "processing" ? "waiting"
    : detail === "expired" ? "expired" : row.status === "canceled" ? "canceled" : row.status === "failed" ? "refused" : "unknown"
  // Less than what was asked is not this charge paid.
  const whole = !paid || payment?.paid_amount == null || payment.paid_amount >= row.total_amount
  const refunds = (row.transactions?.refunds ?? []).filter(r => !["failed", "canceled", "rejected"].includes(r.status ?? "")).reduce((sum, r) => sum + r.amount, 0)
  const refunded = row.status === "refunded" || detail === "refunded" ? row.total_amount : refunds
  return { id: row.id, key: row.external_reference, amountCents: row.total_amount, state: whole ? state : "unknown", ...(payment ? { reference: payment.id } : {}),
    ...(payment?.payment_method?.qr_code ? { payload: payment.payment_method.qr_code } : {}), ...(page(row.checkout_url) ? { url: page(row.checkout_url) } : {}), ...(row.status === "processing" ? { review: true } : {}), ...(payment?.date_of_expiration ? { expiresAt: payment.date_of_expiration } : {}),
    ...(refunded ? { refundedCents: refunded } : {}), ...(row.status === "charged_back" ? { disputed: true } : {}),
    ...(paid && whole ? { confirmedAt: row.last_updated_date ?? new Date().toISOString() } : {}) }
}

/** Its explanation of a refusal: the codes and the fields it names. An address of e-mail in it is left out, and nothing else of the answer is kept. */
const refusal = z.object({ errors: z.array(z.object({ code: z.string(), details: z.array(z.string()).nullish().catch(null) })) })
function why(body: unknown) {
  const { data } = refusal.safeParse(body)
  return data ? (": " + data.errors.map(e => [e.code, ...(e.details ?? [])].join(" ")).join("; ")).replace(/[^\s"'<>]+@[^\s"'<>]+/g, "[e-mail]").replace(/[\r\n]+/g, " ").slice(0, 500) : ""
}

/** A clear refusal is ProviderDeclined. Anything else, such as no internet, a wrong key or a busy provider, leaves the result unknown. */
export const caller = (token: string) => async (method: "GET" | "POST" | "PATCH", path: string, key?: string, body?: object, headers?: Record<string, string>): Promise<unknown> => {
  const ask = () => fetch(base() + path, { method, redirect: "error", signal: AbortSignal.timeout(8_000),
    headers: { authorization: "Bearer " + token, accept: "application/json", ...(body ? { "content-type": "application/json" } : {}), ...(key ? { "x-idempotency-key": key } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) })
  // A connection left open since the last question may be gone. Asking again changes nothing, sending again might.
  const response = await (method === "GET" ? ask().catch(ask) : ask())
  if (!response.ok) {
    const text = "Mercado Pago answered " + response.status + why(await response.json().catch(() => null))
    // 402: the operation was made and failed, so nobody can pay it.
    if (![400, 402, 404, 422].includes(response.status)) throw new Error(text)
    // Written here, since whoever asked only learns that it was refused.
    console.error(`${text} (${method} ${path.split("?")[0]})`)
    throw new ProviderDeclined(text)
  }
  return response.json()
}

export function mercadoPago({ token, email, secret }: { token: string; email: string; secret?: string }): PaymentProvider {
  const call = caller(token)
  const one = async (id: string) => read(order.parse(await call("GET", "/v1/orders/" + encodeURIComponent(id))))
  /** The number may never have arrived, so it is searched by the reference made here. */
  async function find(key: string, id?: string) {
    if (id) return one(id)
    const day = 86_400_000, query = new URLSearchParams({ begin_date: new Date(Date.now() - 20 * day).toISOString(), end_date: new Date(Date.now() + day).toISOString(), external_reference: key })
    const { data } = z.object({ data: z.array(z.object({ id: z.string(), external_reference: z.string().nullish() })) }).parse(await call("GET", "/v1/orders?" + query))
    const row = data.find(r => r.external_reference === key)
    return row ? one(row.id) : null
  }
  const known = async (key: string, id?: string) => {
    const row = await find(key, id)
    if (!row) throw new Error("Charge not found yet")
    return row
  }
  return {
    kind: "pix", simulated: false, find,
    async charge({ key, orderNumber, amountCents, minutes = 30, card }) {
      const amount = (amountCents / 100).toFixed(2), expiration_time = `PT${Math.max(30, Math.ceil(minutes))}M`
      if (card) return read(order.parse(await call("POST", "/v1/orders", key, { type: "online", processing_mode: "manual", external_reference: key, total_amount: amount, expiration_time, payer: { email },
        items: [{ title: "Pedido " + orderNumber, quantity: 1, unit_price: amount }],
        config: { ...(card.back ? { online: { success_url: card.back, failure_url: card.back, pending_url: card.back, auto_return: "all" } } : {}),
          // Its guide also names "wallet", which the real service refuses (2026-12-24).
          payment_method: { not_allowed_types: ["ticket", "atm", "bank_transfer", "account_money", "digital_currency"], max_installments: card.installments } } })))
      return read(order.parse(await call("POST", "/v1/orders", key, { type: "online", processing_mode: "automatic", external_reference: key, description: "Pedido " + orderNumber, total_amount: amount, payer: { email },
        transactions: { payments: [{ amount, payment_method: { id: "pix", type: "bank_transfer" }, expiration_time }] } })))
    },
    async cancel(key, id) {
      const row = await known(key, id)
      if (row.state !== "waiting") return row
      await call("POST", `/v1/orders/${encodeURIComponent(row.id)}/cancel`, "cancel-" + key)
      return one(row.id)
    },
    async refund(key, chargeKey, amountCents, id) {
      const row = await known(chargeKey, id)
      if (row.state !== "confirmed" || !row.reference) throw new ProviderDeclined("Not paid")
      const whole = amountCents === row.amountCents && !row.refundedCents
      const { status } = z.object({ status: z.string() }).parse(await call("POST", `/v1/orders/${encodeURIComponent(row.id)}/refund`, key, whole ? undefined : { transactions: [{ id: row.reference, amount: (amountCents / 100).toFixed(2) }] }))
      return { id: key, key, chargeId: row.id, amountCents, state: status === "processed" || status === "refunded" ? "confirmed" : "pending" }
    },
    /** The signature covers the operation's number, not the rest of the notice. */
    notice({ id, request, signature }) {
      const parts = new Map(signature.split(",").map(part => part.split("=", 2).map(t => t.trim()) as [string, string])), ts = parts.get("ts"), given = Buffer.from(parts.get("v1") ?? "", "hex")
      if (!secret || !ts || given.length !== 32) return null
      // The provider signs the number in lower case, whatever the case it sends.
      return [id.toLowerCase(), id].some(value => timingSafeEqual(given, createHmac("sha256", secret).update(`id:${value};${request ? `request-id:${request};` : ""}ts:${ts};`).digest())) ? id : null
    },
  }
}

/** Reads the account of a key, so a wrong one is noticed before a customer needs it. */
export async function checkAccount(token: string) {
  const response = await fetch(base() + "/users/me", { redirect: "error", signal: AbortSignal.timeout(8_000), headers: { authorization: "Bearer " + token } })
  if (!response.ok) { await response.body?.cancel(); throw new Error("Mercado Pago answered " + response.status) }
  return z.object({ nickname: z.string().max(200).nullish(), site_id: z.string().nullish() }).parse(await response.json())
}
