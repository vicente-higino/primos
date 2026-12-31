import type { Access } from "./permissions.ts"
import type { RestaurantOrder } from "./domain.ts"
import type { Menu, MenuItem } from "./catalog.ts"
import { channelItems } from "./channelPrices.ts"
import { available, componentChoices, draftTotal, halfKeys, previewLine, type Choices, type Draft } from "./recipes.ts"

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
  const items = channelItems(catalog.filter(i => available(i, catalog)), order.source)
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

/** Points at one repeated line until the operator changes its choices. */
export type RepeatFlag = { id: string; changes: Choices; text: string }

/** Choices of this line, its combo items included, that are sold out today. */
function soldOutChoices(item: MenuItem, changes: Choices, items: MenuItem[]): string[] {
  const chosen = item.groups.flatMap(group => {
    const labels = group.halves ? halfKeys.map(key => changes[key] ?? group.defaultLabel)
      : [changes[group.label] ?? group.defaultLabel ?? ((group.min ?? 1) === 1 && group.options.length === 1 ? group.options[0].label : undefined)]
    return group.options.filter(option => !group.halves && (group.max ?? 1) > 1 ? changes["#" + option.id] : labels.includes(option.label))
  })
  const extras = item.extras.filter(extra => changes["+" + extra.label])
  return [...[...chosen, ...extras].filter(option => option.stockOut).map(option => option.label),
    ...(item.components ?? []).flatMap(component => {
      const child = items.find(i => i.id === component.productId)
      return child ? soldOutChoices(child, componentChoices(changes, child.id), items) : []
    })]
}

function choiceText(key: string, value: string) {
  const name = key.replace(/^@[^:]+:/, "")
  return name.startsWith("+") ? "+ " + name.slice(1) : name.startsWith("-") ? "Sem " + name.slice(1).toLowerCase()
    : name.startsWith("#") ? "uma opção escolhida" : name + ": " + value
}

/**
 * An earlier order as a new draft at today's menu. Unavailable products are left out and listed. A choice that no longer
 * exists is dropped, never replaced, and the line is flagged; required choices left open must still be made before sending.
 */
export function repeatOrder(order: Pick<RestaurantOrder, "lines">, source: RestaurantOrder["source"], menu: Menu, newId: () => string) {
  const items = channelItems(menu.items.filter(i => available(i, menu.items)), source)
  const lines: Draft[] = []
  const flags: RepeatFlag[] = []
  const unavailable: string[] = []
  for (const line of order.lines) {
    const item = items.find(i => i.id === line.productId || (!line.productId && i.name === line.name))
    if (!item) { unavailable.push(line.quantity + "× " + line.name); continue }
    const draft: Draft = { id: newId(), productId: item.id, name: item.name, quantity: line.quantity, changes: {}, notes: line.notes }
    const dropped: string[] = []
    for (const [key, value] of Object.entries(line.changes ?? {})) {
      const next = { ...draft, changes: { ...draft.changes, [key]: value } }
      try { previewLine(next, items); draft.changes = next.changes }
      catch { dropped.push(choiceText(key, value)) }
    }
    const out = soldOutChoices(item, draft.changes, items)
    const removed = (item.missing ?? []).filter(name => !draft.changes["-" + name])
    const text = [dropped.length && "Saiu do cardápio: " + [...new Set(dropped)].join(", "),
      out.length && "Esgotado: " + [...new Set(out)].join(", "), removed.length && "Em falta: " + removed.join(", "),
      !line.changes && "Pedido antigo sem opções salvas"].filter(Boolean).join(" · ")
    lines.push(draft)
    if (text) flags.push({ id: draft.id, changes: draft.changes, text })
  }
  return { items, lines, flags, unavailable, subtotal: draftTotal(lines, items) }
}

/** The latest distinct orders worth repeating, newest first. Canceled ones do not count. */
export function recentOrders(orders: RestaurantOrder[], count: number) {
  return distinct(orders).slice(0, count).map(({ order }) => order)
}

/** What the customer may want again: the latest distinct orders, then the one made most often when it is not among them. */
export function usualOrders(orders: RestaurantOrder[], count: number): { order: RestaurantOrder; times: number }[] {
  const all = distinct(orders), latest = all.slice(0, count)
  const usual = all.reduce<typeof all[number] | undefined>((best, each) => each.times > (best?.times ?? 1) ? each : best, undefined)
  return usual && !latest.includes(usual) ? [...latest, usual] : latest
}

/** Each different set of items once, as its latest order, with how many times it was made. */
function distinct(orders: RestaurantOrder[]) {
  const found = new Map<string, { order: RestaurantOrder; times: number }>()
  for (const order of orders) {
    if (order.canceled) continue
    const key = JSON.stringify(order.lines.map(line => JSON.stringify([line.productId ?? line.name, line.quantity, line.notes ?? "",
      Object.entries(line.changes ?? {}).sort(([a], [b]) => a < b ? -1 : 1)])).sort())
    const known = found.get(key)
    if (known) known.times++
    else found.set(key, { order, times: 1 })
  }
  return [...found.values()]
}
