import { locate, type DeliveryPlan } from "./areas.ts"
import { cents } from "./cash.ts"
import { forAnother, hasBenefits, noAsk } from "./crm/quoteBody.ts"
import type { Menu, MenuItem } from "./catalog.ts"
import { phoneKey, type Customer } from "./customers.ts"
import type { DeliveryInput } from "./delivery.ts"
import type { OrderSource, RestaurantOrder } from "./domain.ts"
import { previewLine, type Draft } from "./recipes.ts"
import { repeatOrder, type RepeatFlag } from "./review.ts"
import { blankDelivery, blankRemember, blankSale, type Sale } from "./sale.ts"
import type { Terminal } from "./terminals.ts"
import { money } from "./ticketLabels.ts"

/** A line as the operator last saw it: unit price, chosen options and any warning still open. */
export type SavedLine = Draft & { price: number; detail: string; flag?: string }
/**
 * An unfinished order as the server keeps it. A linked customer and a WhatsApp message go by ID only,
 * and the address only while the order is a delivery.
 */
export type SavedSale = {
  source: OrderSource
  orderType: RestaurantOrder["orderType"]
  customer: string
  customerId?: number
  chatMessageId?: number
  delivery?: DeliveryInput
  remember: Sale["remember"]
  notes: string
  benefits?: Omit<import("./crm/model.ts").BenefitRequest, "expectedCents" | "manual">
  lines: SavedLine[]
  /** Products a restore or repeat left out, until the operator dismisses the notice. */
  unavailable?: string[]
}
export type DraftSummary = { id: string; customer: string; orderType: RestaurantOrder["orderType"]; items: number; updatedAt: string }
/** moved: another tab continued it. sent: an order with this id exists. full: too many drafts on this screen. */
export type SaveResult = { state: "saved" | "moved" | "sent" | "full" }
export type OpenedDraft = { seq: number; sale: SavedSale; customer: Customer | null; chat: { id: number; phone: string; body: string } | null }

/** Something worth recovering has been keyed in. */
export function saleStarted({ chat, draft, customer, delivery }: Sale) {
  return !!chat || draft.length > 0 || !!customer || !!delivery.phone || !!delivery.address
}

const priced = (items: MenuItem[], source: OrderSource) => items.map(item => ({ ...item, base: item.prices[source] ?? item.base }))

/** Price and options of a line, compared when it is restored. */
function seen(line: Draft, items: MenuItem[]) {
  try {
    const { price, parts } = previewLine(line, items)
    // Removals for ingredients in falta come and go without the operator, and are reported on their own.
    return { price, detail: [...new Set(parts.flatMap(part => part.instruction && !part.instruction.startsWith("Sem ") ? [part.instruction] : []))].join("\n") }
  } catch { return { price: 0, detail: "" } }
}

export function savedSale(sale: Sale, menu: Menu): SavedSale | null {
  if (!saleStarted(sale)) return null
  const { source, orderType, profile, chat, customer, delivery, remember, notes, draft, repeated, cartMenu, benefits: { manual: _staff, ...benefits } } = sale
  const items = priced((cartMenu ?? menu).items, source)
  const { entrances, ...address } = delivery.draft ?? {}
  return {
    source, orderType, customer: profile ? "" : customer, customerId: profile?.id, chatMessageId: chat?.id, remember, notes, ...(hasBenefits(benefits) ? { benefits } : {}),
    ...(orderType === "Delivery" ? { delivery: { ...delivery, phone: profile || chat ? "" : delivery.phone,
      // The list of entrances is looked up again.
      draft: delivery.draft && { ...delivery.draft, ...address, entrances: undefined, ...(entrances ? { pending: "number" as const, review: undefined } : {}) } } } : {}),
    lines: draft.map(line => ({ ...line, ...seen(line, items), flag: repeated?.flags.find(flag => flag.id === line.id && flag.changes === line.changes)?.text })),
    unavailable: repeated && !repeated.dismissed && repeated.unavailable.length ? repeated.unavailable : undefined,
  }
}

/** The draft against today's menu, customer and delivery areas. Nothing is replaced silently: every difference is flagged. */
export function restoreSale({ sale, customer, chat }: OpenedDraft, menu: Menu, plan: DeliveryPlan, terminal: Terminal | null, newId: () => string): Sale {
  const source = terminal === "Cashier" ? "Counter" : terminal === "Delivery" && sale.source === "Kiosk" ? "Phone" : sale.source
  const orderType = terminal === "Delivery" ? "Delivery" : sale.orderType
  const lines: Draft[] = []
  const flags: RepeatFlag[] = []
  const unavailable = [...sale.unavailable ?? []]
  const warnings: string[] = []
  let now = 0
  for (const line of sale.lines) {
    const result = repeatOrder({ lines: [{ ...line, stations: [] }] }, source, menu, newId)
    unavailable.push(...result.unavailable)
    const [next] = result.lines
    if (!next) continue
    const today = seen(next, result.items)
    const found = result.flags[0]?.text
    const text = [...new Set([line.flag, found,
      today.price !== line.price && "Preço: " + money(line.price) + " → " + money(today.price),
      !found && today.detail !== line.detail && "Opções do produto mudaram"])].filter(Boolean).join(" · ")
    lines.push(next)
    if (text) flags.push({ id: next.id, changes: next.changes, text })
    now += today.price * next.quantity
  }
  if (sale.customerId !== undefined && !customer) warnings.push("Cadastro do cliente não encontrado. Selecione novamente.")
  if (sale.chatMessageId !== undefined && !chat) warnings.push("Conversa do WhatsApp indisponível ou já vinculada a um pedido.")
  let delivery: DeliveryInput = { ...blankDelivery, ...sale.delivery }
  const phone = customer?.phone ?? (chat ? phoneKey(chat.phone) : undefined)
  if (phone !== undefined) delivery.phone = phone
  if ((delivery.areaVersion ?? 0) !== plan.version) {
    const fee = delivery.fee
    delivery = locate(plan, delivery, delivery.point, delivery.areaId)
    if (sale.delivery && cents(fee) !== cents(delivery.fee)) warnings.push("Taxa de entrega: " + money((cents(fee) ?? 0) / 100) + " → " + money((cents(delivery.fee) ?? 0) / 100))
  }
  const before = sale.lines.reduce((sum, line) => sum + Math.round(line.price * 100) * line.quantity, 0) / 100
  const changed = flags.length || unavailable.length || warnings.length
  return {
    ...blankSale, source, orderType, delivery, notes: sale.notes, benefits: customer ? { ...noAsk, ...sale.benefits } : forAnother({ ...noAsk, ...sale.benefits }), remember: sale.remember ?? blankRemember,
    customer: customer?.name ?? sale.customer, profile: customer ?? undefined,
    chat: chat ? { ...chat, phone: phoneKey(chat.phone) } : undefined,
    draft: lines, cartMenu: lines.length ? menu : null,
    repeated: changed ? { id: newId(), before, now: Math.round(now * 100) / 100, unavailable, flags, warnings } : undefined,
  }
}
