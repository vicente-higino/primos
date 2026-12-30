import type { OrderSource, RestaurantOrder } from "./domain.ts"

export function elapsedMinutes(date: string, clock: number): number {
  return Math.max(0, Math.floor((clock - new Date(date).getTime()) / 60_000))
}

/** Whole minutes left, or minus the whole minutes since. 0 is the first minute after the time: "Prazo agora". */
export function timeUntil(date: string, clock: number): number {
  const minutes = (Date.parse(date) - clock) / 60_000
  return minutes < 0 ? 0 - Math.floor(-minutes) : Math.ceil(minutes)
}

/** Deadlines warn from this many minutes before. */
export const warningMinutes = 5
/** From this many minutes late, a deadline is critical. */
export const criticalMinutes = 10

/** warning → due (the deadline's own minute) → late → critical. Null while there is time. The same on every screen. */
export type Urgency = "warning" | "due" | "late" | "critical"

export function urgencyLevel(remaining: number): Urgency | null {
  if (remaining <= -criticalMinutes) return "critical"
  if (remaining < 0) return "late"
  if (remaining === 0) return "due"
  return remaining <= warningMinutes ? "warning" : null
}

/** Late counts the critical ones too. At risk goes from the first warning to the deadline's own minute. */
export function deadlineCounts(tickets: { promisedAt: string }[], clock: number) {
  let late = 0, atRisk = 0
  for (const ticket of tickets) {
    const remaining = timeUntil(ticket.promisedAt, clock)
    if (remaining < 0) late++
    else if (urgencyLevel(remaining)) atRisk++
  }
  return { late, atRisk }
}

/** Minutes as a short label: 4 min, 1 h 40, 2 d. */
export function duration(minutes: number) {
  return minutes < 100 ? minutes + " min" : minutes < 1440 ? Math.floor(minutes / 60) + " h " + String(minutes % 60).padStart(2, "0") : Math.floor(minutes / 1440) + " d"
}

export function deadlineText(remaining: number) {
  return remaining < 0 ? duration(-remaining) + " de atraso" : remaining === 0 ? "Prazo agora" : "Prazo em " + duration(remaining)
}

export const lateLabel = (count: number) => count + (count === 1 ? " atrasado" : " atrasados")
export const soonLabel = (count: number) => count + (count === 1 ? " próximo do prazo" : " próximos do prazo")

const menuLabels = new Map([
  ["Smash burger", "Smash burger"],
  ["Chicken sandwich", "Sanduíche de frango"],
  ["Fries", "Batata frita"],
  ["House lemonade", "Limonada da casa"],
  ["Cheeseburger combo", "Combo de cheeseburger"],
])

export function menuLabel(name: string) {
  return menuLabels.get(name) ?? name
}

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" })

export function money(value: number) {
  return currency.format(value)
}

export const sourceLabels: Record<OrderSource, string> = {
  Counter: "Balcão", Kiosk: "Totem", WhatsApp: "WhatsApp", iFood: "iFood", Phone: "Telefone", Online: "Loja online",
}

export const typeLabels: Record<RestaurantOrder["orderType"], string> = {
  "Dine in": "Agora", Pickup: "Levar", Delivery: "Entrega",
}
