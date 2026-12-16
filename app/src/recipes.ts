import type { OrderLine, RestaurantOrder, Station } from "./domain.ts"
import type { Product, Portion, MenuItem } from "./catalog.ts"

export type Part = Portion & {
  change?: "remove" | "add" | "extra" // Older order snapshots
  instruction?: string
}
export type Choices = Record<string, string>
export type Draft = { productId: string; id: string; name: string; quantity: number; changes: Choices; notes?: string }

export function productFor(items: MenuItem[], id: string) {
  const item = items.find(item => item.id === id)
  if (!item) throw new Error("Produto desconhecido")
  return item
}

// Half placement belongs to the recipe even if the preparation station changes.
export function usesHalves(item: Product) {
  return item.groups.some(group => group.label === "1ª metade")
}

export function extraCount(item: Product, value: string) {
  if (usesHalves(item)) {
    if (value === "inteira") return 2
    if (value === "1ª metade" || value === "2ª metade") return 1
  } else if (/^[1-7]$/.test(value)) return Number(value)
  throw new Error("Adicional inválido")
}

// Missing selections use the minimum displayed price in previews only.
export function prepare(item: Product, changes: Choices = {}, preview = false) {
  let price = item.base
  const pending = new Set(Object.keys(changes))
  const parts: Part[] = []
  const missing: string[] = []
  const instruction = (text: string, station = item.station) =>
    parts.push({ station, name: text, amount: 0, unit: "un", instruction: text })
  for (const part of item.parts) {
    const key = "-" + part.name
    if (!pending.has(key)) parts.push(part)
    else {
      if (!item.removable.includes(part.name) || changes[key] !== "remove") throw new Error("Remoção inválida")
      pending.delete(key)
      instruction("Sem " + part.name.toLowerCase())
    }
  }
  for (const group of item.groups) {
    const value = changes[group.label] ?? group.defaultLabel ?? (group.options.length === 1 ? group.options[0].label : undefined)
    const choice = group.options.find(option => option.label === value)
    if (!choice) {
      if (!preview || pending.has(group.label)) throw new Error("Seleção obrigatória")
      price += Math.min(...group.options.map(option => option.price))
      missing.push(group.label)
      continue
    }
    pending.delete(group.label)
    price += choice.price
    parts.push(...choice.parts)
    const station = choice.parts[0]?.station ?? item.station
    instruction(group.label + ": " + choice.label, station)
  }
  let extraTotal = 0
  for (const extra of item.extras) {
    const key = "+" + extra.label
    if (!pending.delete(key)) continue
    const value = changes[key]
    if (typeof value !== "string") throw new Error("Adicional inválido")
    const count = extraCount(item, value)
    extraTotal += count
    if (extraTotal > item.limit) throw new Error("Limite de adicionais excedido")
    price += extra.price * count
    parts.push(...extra.parts.map(p => ({ ...p, amount: p.amount * count })))
    instruction(usesHalves(item) ? "+ " + extra.label + " · " + value : "+ " + count + "× " + extra.label)
  }
  if (pending.size) throw new Error("Opção inválida")
  const stations = [...new Set<Station>([item.station, ...parts.map(p => p.station), "Packing"])]
  return { price: Math.round(price * 100) / 100, parts, stations, missing, extraTotal }
}

export function previewLine(line: Draft, items: MenuItem[]) {
  return prepare(productFor(items, line.productId), line.changes, true)
}

export function draftTotal(lines: Draft[], items: MenuItem[]) {
  return lines.reduce((sum, line) => sum + previewLine(line, items).price * line.quantity, 0)
}

// Historical pre-snapshot estimates. These names are never available for sale.
function legacyParts(line: OrderLine): Part[] {
  const parts: Part[] = []
  function add(station: Station, name: string, amount = 1, unit: Part["unit"] = "un") {
    parts.push({ station, name, amount, unit })
  }
  const combo = line.name === "Cheeseburger combo"
  if (line.name === "Smash burger" || combo) {
    add("Grill", "Hambúrguer", combo ? 2 : 1)
    add("Grill", "Pão de hambúrguer")
    add("Grill", "Cheddar", combo ? 40 : 20, "g")
    if (!["No onion", "Sem cebola"].includes(line.notes ?? "")) add("Grill", "Cebola", 10, "g")
    add("Grill", "Ketchup", 10, "g")
    add("Grill", "Mostarda", 5, "g")
  }
  if (line.name === "Chicken sandwich") {
    add("Fryer", "Filé de frango")
    add("Fryer", "Pão de hambúrguer")
    add("Fryer", "Tomate", 25, "g")
    add("Fryer", "Maionese", 15, "g")
  }
  if (line.name === "Fries" || combo) add("Fryer", "Batata frita", 150, "g")
  if (line.name === "House lemonade" || combo) {
    add("Drinks", "Suco de limão", 50, "ml")
    add("Drinks", "Água", 250, "ml")
    add("Drinks", "Açúcar", 10, "g")
  }
  if (line.name === "Cachorro-quente") {
    add("HotDog", "Salsicha")
    add("HotDog", "Pão de cachorro-quente")
    for (const [name, grams] of Object.entries({ Ketchup: 10, Maionese: 15, Mostarda: 5, Milho: 20, "Batata palha": 15 }))
      add("HotDog", name, grams, "g")
  }
  if (line.name === "Pizza") {
    add("Pizza", "Disco de pizza")
    add("Pizza", "Molho de tomate", 80, "g")
    add("Pizza", "Muçarela", 180, "g")
    add("Pizza", "Tomate", 25, "g")
  }
  return parts
}

export function partsFor(line: OrderLine) {
  return line.parts ?? legacyParts(line)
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
