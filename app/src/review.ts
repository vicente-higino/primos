import type { Access } from "./permissions.ts"
import type { RestaurantOrder } from "./domain.ts"
import type { Menu } from "./catalog.ts"
import { available, previewLine, type Draft } from "./recipes.ts"

/** Orders that can still be cancelled: not closed, and any delivery not yet on its way or delivered. */
export function canCancelOrder(order: RestaurantOrder) {
  // While iFood still has the order open, it is canceled on the iFood screen with one of iFood's reasons.
  if (order.marketplace && !order.marketplace.canceled) return false
  return !order.canceled && order.status !== "completed"
    && (!order.delivery || ["waiting", "assigned", "returned"].includes(order.delivery.state))
}

/** Completed orders with part of the payment still refundable. */
export function canRefundOrder(order: RestaurantOrder) {
  return !order.canceled && order.status === "completed" && !!order.receipt?.remaining
}

/** Anyone who can refund, or edit open orders and ask for counter approval. */
export function mayRequestRefund(access: Access) {
  return access["orders.refund"] || access["orders.editOpen"]
}

/** Anyone who can cancel, or edit open orders and ask for counter approval. */
export function mayRequestCancel(access: Access) {
  return access["orders.cancel"] || access["orders.editOpen"]
}

export function canEditOrder(order: RestaurantOrder, access: Access) {
  return !order.canceled && order.status !== "completed" && !order.marketplace
    && (!order.delivery || ["waiting", "assigned", "returned"].includes(order.delivery.state))
    && (access["orders.editAny"] || (access["orders.editOpen"] && order.status === "new" && !order.paid && !order.receipt))
}

// Never invent selections for a historical line. Show anything that needs rebuilding.
export function reviewOrder(order: { source: RestaurantOrder["source"]; lines: Omit<RestaurantOrder["lines"][number], "stations">[] }, menu: Menu, newId?: () => string, editing = false) {
  // Existing tickets may own the last available stock. The transaction checks only the delta.
  const catalog = editing ? menu.items.map(i => ({ ...i, stockOut: false })) : menu.items
  const items = catalog.filter(i => available(i, catalog)).map(i => ({ ...i, base: i.prices[order.source] ?? i.base }))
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
