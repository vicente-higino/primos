// A fictional iFood kept in this process's memory. No credentials, addresses or network calls.
// It behaves like the documented service where that matters: events repeat until acknowledged, orders left
// unconfirmed are canceled at the deadline, and dispatch is refused before ready.
import { randomInt, randomUUID } from "node:crypto"
import type { ExampleKind, MarketDetails, MarketItem } from "../../src/marketplace.ts"
import { ProviderRefused, type CancelReason, type MarketplaceProvider, type ProviderEvent } from "./provider.ts"

type SimulatedOrder = { details: unknown; deadline: number; confirmed: boolean; ready: boolean; closed: boolean }
const orders = new Map<string, SimulatedOrder>()
let events: ProviderEvent[] = []
let offline = false

const confirmMinutes = 8
const cancelReasons: CancelReason[] = [
  { code: "item", label: "Item indisponível" }, { code: "courier", label: "Sem motoboy" },
  { code: "area", label: "Fora da área" }, { code: "internal", label: "Problema na loja" },
]

function reach() {
  if (offline) throw new Error("Sem conexão com o iFood.")
}
function emit(code: string, orderId: string) { events.push({ id: randomUUID(), code, orderId }) }
function close(id: string, order: SimulatedOrder) {
  if (order.closed) return
  order.closed = true
  emit("CANCELLED", id)
}

export const simulator: MarketplaceProvider = {
  async poll() {
    reach()
    for (const [id, order] of orders) if (!order.confirmed && order.deadline <= Date.now()) close(id, order)
    return [...events]
  },
  async acknowledge(ids) {
    reach()
    events = events.filter(event => !ids.includes(event.id))
  },
  async order(id) {
    reach()
    const order = orders.get(id)
    if (!order) throw new Error("Pedido simulado não encontrado.")
    return order.details
  },
  async reasons() {
    reach()
    return cancelReasons
  },
  async send({ orderId, kind, reason }) {
    reach()
    const order = orders.get(orderId)
    // Orders of an earlier server session: the simulation forgot them, the local records did not.
    if (!order) return
    if (order.closed) throw new ProviderRefused("Pedido encerrado.")
    if (kind === "confirm") order.confirmed = true
    else if (kind === "cancel") {
      if (!cancelReasons.some(r => r.code === reason)) throw new ProviderRefused("Motivo inválido.")
      close(orderId, order)
    } else if (!order.confirmed || (kind === "dispatch" && !order.ready)) throw new ProviderRefused("Etapa fora de ordem.")
    else if (kind === "ready") order.ready = true
  },
}

export const isOffline = () => offline
export function setOffline(value: boolean) { offline = value }

export function customerCancels(id: string) {
  const order = orders.get(id)
  if (!order || order.closed) return false
  close(id, order)
  return true
}

/** Queue one order as iFood would. Tests pass their own details. */
export function place(details: unknown, deadline = Date.now() + confirmMinutes * 60_000) {
  const id = randomUUID()
  orders.set(id, { details, deadline, confirmed: false, ready: false, closed: false })
  emit("PLACED", id)
  return id
}

/** Test support: hand out an already acknowledged kind of event again. */
export const repeat = emit

const item = (name: string, reais: number, extra: Partial<MarketItem> = {}): MarketItem =>
  ({ name, quantity: 1, unitCents: Math.round(reais * 100), options: [], ...extra })

export function example(kind: ExampleKind, now = Date.now()): MarketDetails {
  const burger = item("X-tudo", 21, { quantity: 2, notes: "Um deles sem cebola", options: [{ group: "Adicionais", name: "Bacon", quantity: 1, unitCents: 600 }] })
  const dog = item("Cachorro quente (20cm)", 21, { options: [{ group: "Recheio", name: "Salsicha", quantity: 1, unitCents: 0 }] })
  const items = kind === "unknown" ? [item("Lanche especial do app", 24, { code: "APP-ESPECIAL", options: [{ group: "Molhos", name: "Molho verde", quantity: 1, unitCents: 200 }] })]
    : kind === "pickup" ? [dog] : kind === "cash" ? [item("Big primo", 32), dog] : [burger]
  const subtotalCents = items.reduce((sum, i) => sum + i.quantity * (i.unitCents + i.options.reduce((s, o) => s + o.quantity * o.unitCents, 0)), 0)
  const pickup = kind === "pickup"
  const feeCents = pickup ? 0 : 600
  const serviceCents = 99
  const discounts = kind === "cash" ? [{ cents: 800, sponsor: "iFood" as const }] : []
  const totalCents = subtotalCents + feeCents + serviceCents - discounts.reduce((s, d) => s + d.cents, 0)
  const name = { paid: "Lia Teste", cash: "Caio Teste", pickup: "Nina Teste", unknown: "Davi Teste" }[kind]
  return {
    displayId: String(randomInt(1000, 10000)), type: pickup ? "Pickup" : "Delivery",
    deadline: new Date(now + confirmMinutes * 60_000).toISOString(),
    customer: { name, phone: "0800 000 0000", localizer: String(randomInt(10_000_000, 100_000_000)), ...(kind === "paid" ? { document: "000.000.000-00" } : {}) },
    ...(pickup ? { pickupCode: String(randomInt(1000, 10000)) } : { delivery: {
      address: "Rua de Teste, 20 · Jardim América", reference: "Portão azul", feeCents, arrival: new Date(now + 50 * 60_000).toISOString() } }),
    items, subtotalCents, serviceCents, discounts, totalCents,
    payment: kind === "cash" ? { online: false, method: "cash", changeForCents: 10_000 } : { online: true, method: "card", brand: "Visa" },
  }
}
