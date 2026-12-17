import type { RestaurantOrder } from "./domain.ts"
import type { Menu } from "./catalog.ts"
import { available, previewLine, type Draft } from "./recipes.ts"

// Never invent selections for a historical line. Show anything that needs rebuilding.
export function reviewOrder(order: RestaurantOrder, menu: Menu, newId?: () => string) {
  const items = menu.items.filter(i => available(i, menu.items)).map(i => ({ ...i, base: i.prices[order.source] ?? i.base }))
  const lines: Draft[] = []
  const warnings: string[] = []
  for (const line of order.lines) {
    const item = items.find(i => i.id === line.productId || (!line.productId && i.name === line.name))
    const label = line.quantity + "× " + line.name
    if (!item) {
      warnings.push(label + " indisponível. Escolha um substituto.")
      continue
    }
    const draft = { id: newId?.() ?? line.id, productId: item.id, name: item.name, quantity: line.quantity,
      changes: line.changes ?? {}, notes: line.notes }
    try {
      previewLine(draft, items)
      lines.push(draft)
      if (!line.changes) warnings.push(label + " sem opções salvas. Confira a personalização.")
    } catch {
      warnings.push(label + " com opções alteradas. Selecione o produto novamente.")
    }
  }
  return { items, lines, warnings }
}
