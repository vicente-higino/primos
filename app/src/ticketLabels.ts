import type { Station, OrderSource, RestaurantOrder } from "./domain.ts"

export function elapsedMinutes(date: string, clock: number): number {
  return Math.max(0, Math.floor((clock - new Date(date).getTime()) / 60_000))
}

export function timeUntil(date: string, clock: number): number {
  const minutes = (Date.parse(date) - clock) / 60_000
  return minutes < 0 ? Math.floor(minutes) : Math.ceil(minutes)
}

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

export const stationNames: Record<Station, string> = {
  Grill: "Chapa", Fryer: "Fritura", Drinks: "Bebidas",
  HotDog: "Cachorro-quente", Pizza: "Pizza", Packing: "Embalagem",
}

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" })

export function money(value: number) {
  return currency.format(value)
}

export const sourceLabels: Record<OrderSource, string> = {
  Counter: "Balcão", Kiosk: "Totem", WhatsApp: "WhatsApp", iFood: "iFood", Phone: "Telefone",
}

export const typeLabels: Record<RestaurantOrder["orderType"], string> = {
  "Dine in": "Consumo no local", Pickup: "Retirada", Delivery: "Entrega",
}
