// A fictional provider in memory, for tests of the boundary only. No route uses it and it reaches no network.
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto"
import { charge, ProviderDeclined, type Charge, type ChargeRequest, type PaymentProvider, type ProviderDeposit, type ProviderRefund } from "./provider.ts"

/** What happens to the next charge. lost: it goes through and the answer never arrives. down: the provider never receives it. */
export type Outcome = "confirmed" | "waiting" | "refused" | "lost" | "down"

export function simulatedProvider(secret = "segredo-ficticio") {
  const charges = new Map<string, Charge>(), refunds = new Map<string, ProviderRefund>()
  let next: Outcome = "confirmed", offline = false
  const sign = (body: Uint8Array) => createHmac("sha256", secret).update(body).digest("hex")
  const confirm = (row: Charge): Charge => ({ ...row, state: "confirmed", confirmedAt: new Date().toISOString(), reference: "SIM-" + row.id.slice(0, 8) })
  const reach = () => { if (offline) throw new Error("offline") }
  const provider: PaymentProvider & Required<Pick<PaymentProvider, "callback" | "deposits">> = {
    kind: "pix", simulated: true,
    async charge(request: ChargeRequest) {
      reach()
      const known = charges.get(request.key)
      if (known) return known
      if (next === "down") throw new Error("timeout")
      if (next === "refused") throw new ProviderDeclined("Recusado (simulação)")
      const row: Charge = { id: randomUUID(), key: request.key, state: "waiting", amountCents: request.amountCents, payload: "SIMULACAO-SEM-VALOR-" + request.orderNumber }
      charges.set(request.key, next === "waiting" ? row : confirm(row))
      if (next === "lost") throw new Error("connection reset")
      return charges.get(request.key)!
    },
    async find(key) { reach(); return charges.get(key) ?? null },
    async cancel(key) {
      reach()
      const row = charges.get(key)
      if (!row || row.state === "confirmed") throw new ProviderDeclined("Não pode ser cancelado")
      charges.set(key, { ...row, state: "canceled" })
      return charges.get(key)!
    },
    async refund(key, chargeKey, amountCents) {
      reach()
      const known = refunds.get(key)
      if (known) return known
      const row = charges.get(chargeKey)
      const returned = [...refunds.values()].filter(r => r.chargeId === row?.id).reduce((sum, r) => sum + r.amountCents, 0)
      if (row?.state !== "confirmed" || returned + amountCents > row.amountCents) throw new ProviderDeclined("Devolução recusada")
      const refund: ProviderRefund = { id: randomUUID(), key, chargeId: row.id, amountCents, state: "confirmed" }
      refunds.set(key, refund)
      return refund
    },
    callback(body, signature) {
      const expected = Buffer.from(sign(body)), given = Buffer.from(signature)
      if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null
      try { return charge.parse(JSON.parse(Buffer.from(body).toString("utf8"))) } catch { return null }
    },
    async deposits(day): Promise<ProviderDeposit[]> {
      reach()
      return [...charges.values()].filter(c => c.confirmedAt?.slice(0, 10) === day)
        .map(c => ({ reference: c.reference!, grossCents: c.amountCents, feeCents: 0, netCents: c.amountCents, paidOn: day }))
    },
  }
  return { provider, will: (outcome: Outcome) => { next = outcome }, disconnect: (off: boolean) => { offline = off },
    /** The customer pays a waiting charge; returns the signed notice a real provider would send. */
    pay(key: string) {
      charges.set(key, confirm(charges.get(key)!))
      const body = Buffer.from(JSON.stringify(charges.get(key)))
      return { body, signature: sign(body) }
    },
    count: () => charges.size }
}
