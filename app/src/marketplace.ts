import type { MenuItem } from "./catalog.ts"
import type { Method } from "./cash.ts"
import { available, halfKeys, prepare, usesHalves, withRemovals, type Choices } from "./recipes.ts"
import { normalize } from "./search.ts"

/** An iFood order after the adapter has translated and checked it. Amounts are in centavos. */
export type MarketItem = {
  /** The product code configured for the item in iFood. */
  code?: string
  name: string
  quantity: number
  notes?: string
  unitCents: number
  options: { group: string; name: string; quantity: number; unitCents: number }[]
}
export type MarketDetails = {
  displayId: string
  type: "Delivery" | "Pickup"
  deadline: string
  scheduledFor?: string
  customer: { name: string; phone?: string; localizer?: string; document?: string }
  notes?: string
  pickupCode?: string
  delivery?: { address: string; reference: string; point?: { lat: number; lng: number }; feeCents: number; arrival: string }
  items: MarketItem[]
  subtotalCents: number
  serviceCents: number
  discounts: { cents: number; sponsor: "iFood" | "Loja" }[]
  totalCents: number
  payment: { online: boolean; method: Method; brand?: string; changeForCents?: number }
}

export type MarketState = "placed" | "accepted" | "canceling" | "canceled" | "unreadable" | "reopened"
export type UpdateKind = "confirm" | "ready" | "dispatch" | "cancel" | "acceptDispute" | "rejectDispute"
export type MarketDispute = {
  id: string
  message: string
  deadline: string
  cancelsOnTimeout: boolean
  state: "open" | "accepting" | "rejecting" | "accepted" | "rejected"
}
export type MarketOrder = {
  id: string
  displayId: string
  state: MarketState
  deadline: string
  receivedAt: string
  issue: string | null
  /** Sent back on acceptance, so an order changed meanwhile is read again first. */
  revision: number
  /** Changed at iFood after it was accepted here. */
  changed: boolean
  disputes: MarketDispute[]
  details: MarketDetails | null
  order: { id: string; number: string; status: string; canceled: boolean; heldUntil: string | null } | null
  updates: { kind: UpdateKind; status: "pending" | "sent" | "failed" }[]
}
export type MarketInbox = { online: boolean; simulatedOffline: boolean; simulatedRefusal: boolean; links: Record<string, string>; orders: MarketOrder[] }
/** Counts for the notice shown on every general screen. */
export type MarketSummary = { placed: number; deadline: string | null; disputes: number; disputeDeadline: string | null; issues: number }

export const exampleKinds = {
  paid: "Entrega paga", cash: "Entrega em dinheiro", pickup: "Retirada", unknown: "Item sem cadastro", scheduled: "Agendado",
} as const
export type ExampleKind = keyof typeof exampleKinds

/** What an iFood change touched, in the words staff see. Empty when nothing they act on is different. */
export function changedParts(before: MarketDetails, after: MarketDetails) {
  const parts: [string, (d: MarketDetails) => unknown][] = [
    ["Itens", d => d.items], ["Observação", d => d.notes], ["Cliente", d => d.customer],
    ["Endereço", d => d.delivery && [d.delivery.address, d.delivery.reference, d.delivery.point]],
    ["Horário", d => [d.scheduledFor, d.delivery?.arrival]], ["Tipo", d => [d.type, d.pickupCode]],
    ["Valor", d => d.totalCents], ["Pagamento", d => d.payment],
  ]
  return parts.filter(([, read]) => stable(read(before)) !== stable(read(after))).map(([label]) => label)
}
/** PostgreSQL returns JSON keys in its own order. */
function stable(value: unknown) {
  return JSON.stringify(value, (_, v) => v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1)) : v)
}

/** What staff chose for one item: a product when none matched, and required options iFood did not send. */
export type ItemPick = { productId?: string; choices: Choices }
export type ItemReview = {
  product?: MenuItem
  matched?: "code" | "name" | "link"
  changes: Choices
  /** Options with no counterpart in the menu: printed as a note, without price, station or stock. */
  unmatched: string[]
  missing: { label: string; options: { label: string; set: Choices }[] }[]
  /** Removable ingredients marked Esgotado: the item goes out without them. */
  without: string[]
  issue?: string
}

export const linkKey = (item: MarketItem) => item.code ?? "nome:" + normalize(item.name)

type Pending = { left: number; group: string; name: string }

function matchOption(product: MenuItem, prefix: string, option: Pending, changes: Choices) {
  const name = normalize(option.name)
  for (const group of product.groups) {
    const choice = group.options.find(o => normalize(o.label) === name)
    if (!choice) continue
    if (group.halves) {
      const named = halfKeys.filter(key => normalize(key) === normalize(option.group))
      if (!named.length && normalize(group.label) !== normalize(option.group)) continue
      for (const key of named.length ? named : halfKeys)
        if (option.left && !(prefix + key in changes)) { changes[prefix + key] = choice.label; option.left-- }
    } else if (normalize(group.label) !== normalize(option.group)) continue
    else if ((group.max ?? 1) > 1) {
      const key = prefix + "#" + choice.id
      if (key in changes) continue
      const count = group.extraPrice === undefined ? 1 : Math.min(option.left, 99)
      changes[key] = String(count)
      option.left -= count
    } else if (!(prefix + group.label in changes)) { changes[prefix + group.label] = choice.label; option.left-- }
    if (!option.left) return
  }
  const extra = product.extras.find(e => normalize(e.label) === name)
  const key = extra && prefix + "+" + extra.label
  if (!key || key in changes) return
  if (usesHalves(product)) { changes[key] = "inteira"; option.left-- }
  else {
    const count = Math.min(option.left, product.limit)
    if (count) { changes[key] = String(count); option.left -= count }
  }
}

/** Every required choice of a product and its components, with the ways to fill it. */
function required(product: MenuItem, items: MenuItem[], changes: Choices, labels: string[]) {
  const scopes = [{ item: product, prefix: "", title: "" }, ...(product.components ?? []).flatMap(c => {
    const child = items.find(i => i.id === c.productId)
    return child ? [{ item: child, prefix: "@" + child.id + ":", title: child.name + " · " }] : []
  })]
  return scopes.flatMap(({ item, prefix, title }) => item.groups.flatMap(group => {
    if (!labels.includes(title + group.label)) return []
    const options = group.options.filter(o => !o.stockOut)
    if (group.halves) return halfKeys.filter(key => !(prefix + key in changes)).map(key => ({
      label: title + key, options: options.map(o => ({ label: o.label, set: { [prefix + key]: o.label } })) }))
    const many = (group.max ?? 1) > 1
    return [{ label: title + group.label, options: options.filter(o => !many || !(prefix + "#" + o.id in changes)).map(o => ({
      label: o.label, set: many ? { [prefix + "#" + o.id]: group.extraPrice === undefined ? "1" : String(group.min ?? 1) } : { [prefix + group.label]: o.label },
    })) }]
  }))
}

/** Match one iFood item to the local menu. Shared by the screen and the accepting transaction. */
export function reviewItem(item: MarketItem, items: MenuItem[], links: Record<string, string>, pick?: ItemPick): ItemReview {
  const find = (id: string | undefined) => id === undefined ? undefined : items.find(i => i.id === id && i.availability !== "archived")
  const named = items.filter(i => i.availability !== "archived" && normalize(i.name) === normalize(item.name))
  const linked = find(pick?.productId ?? links[linkKey(item)])
  const product = linked ?? find(item.code) ?? (named.length === 1 ? named[0] : undefined)
  const review: ItemReview = { product, matched: linked ? "link" : find(item.code) ? "code" : product ? "name" : undefined,
    changes: {}, unmatched: [], missing: [], without: [] }
  if (!product) return { ...review, issue: "Escolha o produto correspondente." }
  for (const option of item.options) {
    const pending: Pending = { left: option.quantity, group: option.group, name: option.name }
    matchOption(product, "", pending, review.changes)
    for (const component of product.components ?? []) {
      const child = items.find(i => i.id === component.productId)
      if (child && pending.left) matchOption(child, "@" + child.id + ":", pending, review.changes)
    }
    if (pending.left) review.unmatched.push((pending.left > 1 ? pending.left + "× " : "") + option.name)
  }
  // Staff can only fill what iFood left open, never replace what the customer chose.
  for (const [key, value] of Object.entries(pick?.choices ?? {})) if (!(key in review.changes)) review.changes[key] = value
  review.without = product.missing ?? []
  if (!available(product, items)) return { ...review, issue: "Produto indisponível no cardápio." }
  try {
    const { missing } = prepare(product, withRemovals(review.changes, review.without), true, items)
    review.missing = required(product, items, review.changes, missing)
    if (missing.length) review.issue = "Escolha " + missing.join(", ") + "."
  } catch { review.issue = "As opções não correspondem ao produto." }
  return review
}

/** The kitchen note: the customer's own text, then options the menu does not have. */
export function itemNotes(item: MarketItem, review: ItemReview) {
  return [item.notes, ...review.unmatched].filter(Boolean).join(" · ") || undefined
}
