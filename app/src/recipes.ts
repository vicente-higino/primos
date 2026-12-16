import type { OrderLine, RestaurantOrder, Station } from "./domain.ts"

export type Choice = "remove" | "add" | "extra"
export type Part = {
  name: string
  amount: number
  unit: "un" | "g" | "ml"
  station: Station
  change?: Choice
}

type Ingredient = Part & { extraPrice?: number; optional?: boolean }
type Product = { name: string; price: number; ingredients: Ingredient[]; stations: Station[] }

function product(name: string, price: number, ingredients: Ingredient[]): Product {
  return { name, price, ingredients, stations: [...new Set(ingredients.map(i => i.station)), "Packing"] }
}

function kitchen(station: Station) {
  return (name: string, amount: number, unit: Part["unit"], extraPrice?: number): Ingredient =>
    ({ station, name, amount, unit, extraPrice })
}

const grill = kitchen("Grill")
const fry = kitchen("Fryer")
const drink = kitchen("Drinks")
const dog = kitchen("HotDog")
const pizza = kitchen("Pizza")

function toppings(make: ReturnType<typeof kitchen>, included: string[]) {
  const portions: [string, number][] = [
    ["Ketchup", 10], ["Maionese", 15], ["Mostarda", 5], ["Milho", 20], ["Ervilha", 15],
    ["Cebola", 10], ["Tomate", 25], ["Pimentão", 10], ["Batata palha", 15], ["Queijo ralado", 10],
  ]
  return portions.map(([name, grams]) => {
    const item = make(name, grams, "g", 1)
    return { ...item, optional: !included.includes(item.name) }
  })
}

const burger = (count: number) => [
  grill("Hambúrguer", count, "un", 5), grill("Pão de hambúrguer", 1, "un"),
  grill("Cheddar", count * 20, "g", 2), ...toppings(grill, ["Cebola", "Ketchup", "Mostarda"]),
]
const fries = [fry("Batata frita", 150, "g")]
const lemonade = [drink("Suco de limão", 50, "ml"), drink("Água", 250, "ml"), drink("Açúcar", 10, "g", 0)]

export const menuItems = [
  product("Smash burger", 32, burger(1)),
  product("Chicken sandwich", 29, [fry("Filé de frango", 1, "un", 5), fry("Pão de hambúrguer", 1, "un"),
    ...toppings(fry, ["Tomate", "Maionese"])]),
  product("Fries", 12, fries),
  product("House lemonade", 9, lemonade),
  product("Cachorro-quente", 15, [dog("Salsicha", 1, "un", 3), dog("Pão de cachorro-quente", 1, "un"),
    ...toppings(dog, ["Ketchup", "Maionese", "Mostarda", "Milho", "Batata palha"])]),
  product("Pizza", 40, [pizza("Disco de pizza", 1, "un"), pizza("Molho de tomate", 80, "g"),
    pizza("Muçarela", 180, "g", 5), ...toppings(pizza, ["Tomate"])]),
  product("Cheeseburger combo", 42, [...burger(2), ...fries, ...lemonade]),
]

export function prepare(item: Product, changes: Record<string, Choice> = {}) {
  let price = item.price
  const parts: Part[] = []
  for (const [key, value] of Object.entries(changes)) {
    const ingredient = item.ingredients.find(i => i.name === key)
    if (ingredient?.extraPrice === undefined ||
        (ingredient.optional ? value !== "add" : value !== "remove" && value !== "extra")) {
      throw new Error("Opção inválida")
    }
  }
  for (const { name, amount, unit, station, extraPrice, optional } of item.ingredients) {
    const change = changes[name]
    if (optional && !change) continue
    if (change === "extra" || change === "add") price += extraPrice ?? 0
    const quantity = change === "remove" ? 0 : change === "extra" ? amount * 2 : amount
    parts.push({ name, unit, station, amount: quantity, ...(change ? { change } : {}) })
  }
  return { price, parts }
}

export function partsFor(line: OrderLine) {
  if (line.parts) return line.parts
  const item = menuItems.find(item => item.name === line.name)
  if (!item) return []
  const noOnion = line.notes === "No onion" || line.notes === "Sem cebola"
  return prepare(item, noOnion && item.ingredients.some(i => i.name === "Cebola" && !i.optional)
    ? { Cebola: "remove" } : {}).parts
}

export function demand(orders: RestaurantOrder[], station?: Station) {
  const totals = new Map<string, number>()
  for (const order of orders) {
    if (!["new", "preparing", "ready"].includes(order.status)) continue
    for (const line of order.lines) {
      for (const part of partsFor(line)) {
        if (!part.amount || (station && station !== "Packing" && part.station !== station)) continue
        const key = part.name + " (" + part.unit + ")"
        totals.set(key, (totals.get(key) ?? 0) + part.amount * line.quantity)
      }
    }
  }
  return [...totals]
}

export type Draft = { id: string; name: string; quantity: number; changes: Record<string, Choice> }

export function draftTotal(lines: Draft[]) {
  return lines.reduce((sum, line) => {
    const item = menuItems.find(item => item.name === line.name)
    return item ? sum + prepare(item, line.changes).price * line.quantity : sum
  }, 0)
}
