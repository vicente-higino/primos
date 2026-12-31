import assert from "node:assert/strict"
import test from "node:test"
import { differences, pageOf, returnedCents, statusOf, type ChargeFact, type Lookup, type OnlinePayment, type RefundFact } from "../src/onlinePayments.ts"

const charge = (part: Partial<ChargeFact> = {}): ChargeFact => ({ state: "confirmed", review: false, cents: 5_000, problem: null, disputed: false, refunds: [], ...part })
const refund = (part: Partial<RefundFact> = {}): RefundFact => ({ cents: 5_000, state: "confirmed", correction: true, stuck: false, ...part })
const seen = (part: Partial<Lookup> = {}): Lookup => ({ state: "confirmed", cents: 5_000, refundedCents: 0, disputed: false, ...part })

test("each charge has one situation", () => {
  const label = (c: Partial<ChargeFact>) => { const { group, label } = statusOf(charge(c)); return [group, label] }
  assert.deepEqual(label({}), ["paid", "Pago"])
  assert.deepEqual(label({ state: "creating" }), ["waiting", "Aguardando"])
  assert.deepEqual(label({ state: "waiting", review: true }), ["waiting", "Em análise"])
  assert.deepEqual(["refused", "canceled", "expired", "failed"].map(state => statusOf(charge({ state: state as "failed" })).group), Array(4).fill("unpaid"))
  assert.deepEqual(label({ refunds: [refund()] }), ["returned", "Devolvido"])
  assert.deepEqual(label({ refunds: [refund({ cents: 1_000 })] }), ["returned", "Devolvido em parte"])
  assert.deepEqual(label({ refunds: [refund({ state: "pending" })] }), ["returned", "Devolvendo"])
  for (const part of [{ state: "refused" }, { state: "review" }, { state: "pending", stuck: true }] as const) assert.equal(label({ refunds: [refund(part)] })[0], "attention")
  assert.deepEqual(label({ problem: "Pago mais de uma vez" }), ["attention", "Pago mais de uma vez"])
  assert.equal(label({ problem: "Pago mais de uma vez", refunds: [refund({ correction: false })] })[0], "returned")
})

test("only money that went back is counted as returned", () => {
  assert.equal(returnedCents(charge({ refunds: [refund({ cents: 1_000 }), refund({ cents: 500, state: "manual" }), refund({ state: "pending" }), refund({ state: "refused" })] })), 1_500)
  // Settling a dispute outside does not say who kept the money.
  const dispute = charge({ problem: "Contestado", disputed: true, refunds: [refund({ state: "manual", correction: false })] })
  assert.equal(returnedCents(dispute), 0); assert.deepEqual(statusOf(dispute), { group: "paid", label: "Contestação resolvida" })
})

test("compares with Mercado Pago", () => {
  assert.deepEqual(differences(charge(), seen()), [])
  assert.deepEqual(differences(charge({ state: "failed" }), seen({ state: "canceled" })), [])
  assert.match(differences(charge(), seen({ refundedCents: 2_000 }))[0], /^Devolvido: R\$ 0,00 no Primos e R\$ 20,00/)
  assert.match(differences(charge({ refunds: [refund()] }), seen())[0], /^Devolvido/)
  // By hand or still being sent: either answer is right.
  for (const state of ["manual", "pending"] as const) for (const refundedCents of [0, 5_000]) assert.deepEqual(differences(charge({ refunds: [refund({ state })] }), seen({ refundedCents })), [])
  assert.match(differences(charge({ refunds: [refund({ state: "refused" })] }), seen({ refundedCents: 5_000 }))[0], /^Devolvido/)
  assert.match(differences(charge({ state: "waiting" }), seen())[0], /não confirmado no Primos/)
  assert.match(differences(charge(), seen({ state: "canceled" }))[0], /não no Mercado Pago/)
  assert.match(differences(charge(), seen({ disputed: true }))[0], /contestou/)
  assert.match(differences(charge(), seen({ cents: 4_000 }))[0], /^Valor/)
  assert.equal(differences(charge(), seen({ state: "unknown" })).length, 1)
})

test("filters, counts and adds up", () => {
  const row = (id: string, part: Partial<OnlinePayment> = {}): OnlinePayment => ({ id, at: "2026-12-31T12:00:00.000Z", origin: "store", kind: "pix", cents: 1_000, returned: 0, status: { group: "paid", label: "Pago" }, code: "C" + id, order: id, customer: "José", reference: "PAY" + id, ...part })
  const all = [row("1"), row("2", { origin: "totem", kind: "card", returned: 400, status: { group: "returned", label: "Devolvido em parte" } }), row("3", { status: { group: "unpaid", label: "Vencido" }, order: null }), row("4", { origin: "whatsapp", customer: "Ana" })]
  const none = { group: "all", origin: "all", kind: "all", search: "" } as const, ids = (part: object, offset = 0, size = 50) => pageOf(all, { ...none, ...part }, offset, size).rows.map(r => r.id)
  const page = pageOf(all, { ...none, group: "paid" }, 0, 1)
  assert.deepEqual([page.received, page.returned, page.more, page.rows.length], [3_000, 400, true, 1])
  assert.deepEqual(page.counts, { all: 4, paid: 2, returned: 1, waiting: 0, unpaid: 1, attention: 0 })
  assert.deepEqual(ids({ search: "jose" }), ["1", "2", "3"]); assert.deepEqual(ids({ search: "#4" }), ["4"]); assert.deepEqual(ids({ search: "pay2" }), ["2"]); assert.deepEqual(ids({ search: "c3" }), ["3"])
  assert.deepEqual(ids({ origin: "totem" }), ["2"]); assert.deepEqual(ids({ kind: "pix", group: "unpaid" }), ["3"]); assert.deepEqual(ids({}, 3, 2), ["4"])
})
