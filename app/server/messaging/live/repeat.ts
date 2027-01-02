import { randomUUID } from "node:crypto"
import type { WaChat } from "../../../generated/prisma/client.ts"
import { phoneKey } from "../../../src/customers.ts"
import { repeatOrder } from "../../../src/review.ts"
import { normalize } from "../../../src/search.ts"
import { db } from "../../db.ts"
import { sale, type LiveCart } from "./cart.ts"

const set = (words: string) => new Set(words.split(" "))
/** All that may stand in a request to repeat. A product or a number among them makes it something else. */
const around = set("oi ola opa bom boa dia tarde noite tudo bem e eh a o as os de da do que eu quero queria vou querer gostaria pode ser poderia pedir pede fazer faz faca me ve manda mande por favor pf pfv pra para mim gente aqui hoje ai repetir repete repita repeti refazer refaz novamente novo nova dnv denovo mesmo mesma mesmos mesmas msm msma igual igualzinho exatamente coisa coisas pedido pedidos ultimo ultima ult anterior passado passada ontem sempre vez antes compra lanche fiz pedi foi era tal isso esse aquele meu minha meus melhor entao dar da pro la voces vcs vc voce consegue conseguem tem como quando costumo")
const again = /\b(repet\w*|repita|refaz\w*|refazer)\b/, same = /\b(mesm[ao]s?|msm[ao]?|igual\w*)\b/, whole = /\b(coisas?|pedidos?|sempre|vez|ontem|anterior|antes)\b/
/** Speaks of an order from before, and not of the one being put together. */
const earlier = /\b(ultim[ao]|ult|anterior|passad[ao]|sempre|ontem|vez|antes)\b/
function kind(text: string): "earlier" | "same" | null {
  const said = normalize(text).replace(/[^a-z0-9]+/g, " ").trim()
  if (!said || !said.split(" ").every(w => around.has(w))) return null
  if (!again.test(said) && !(same.test(said) && whole.test(said)) && !/\bo de sempre\b/.test(said) && !/\b(ultimo|anterior) pedido\b|\bpedido (anterior|passado|de ontem)\b/.test(said)) return null
  return earlier.test(said) ? "earlier" : "same"
}
/** "Repetir o último pedido", also followed by a change: "o mesmo pedido, mas sem cebola". Null when it is about anything else. */
export function repeatAsk(text: string): { earlier: boolean; rest: string } | null {
  const all = kind(text)
  if (all) return { earlier: all === "earlier", rest: "" }
  const cut = /^(.+?)(?:\s*[,.;\n]\s*(?:mas|so que|só que|porem|porém|e)?\s*|\s+(?:mas|so que|só que|porem|porém)\s+)(.+)$/is.exec(text.trim()), first = cut && kind(cut[1])
  return first ? { earlier: first === "earlier", rest: cut[2].trim() } : null
}

export type Repeated = { cart: LiveCart; day: string; /** No longer sold, or changed since. */ gone: string[] }
/**
 * The last order of this number, at today's menu and prices. The address and the way to pay come back only from an order
 * made in this same chat, where the customer wrote them: saved addresses are never shown to whoever writes.
 */
export async function lastOrder(chat: Pick<WaChat, "id" | "phone">): Promise<Repeated | null> {
  const phone = phoneKey(chat.phone), known = await db.customer.findFirst({ where: { phone, shared: false, mergedIntoId: null, anonymizedAt: null }, select: { id: true } })
  const order = await db.order.findFirst({ where: { canceledAt: null, OR: [{ waQuote: { chatId: chat.id } }, { delivery: { phone } }, { contactPhone: phone }, ...(known ? [{ customerId: known.id }] : [])] }, orderBy: { createdAt: "desc" },
    select: { createdAt: true, orderType: true, lines: { orderBy: { position: "asc" } }, waQuote: { select: { chatId: true, cart: true } } } })
  if (!order) return null
  const { menu, products } = await db.$transaction(tx => sale(tx)), sold = new Set(products.map(p => p.id))
  const { lines, flags, unavailable } = repeatOrder({ lines: order.lines.map(l => ({ id: l.id, productId: l.productId ?? undefined, name: l.name, quantity: l.quantity, notes: l.notes ?? undefined, changes: (l.choices as Record<string, string> | null) ?? undefined, stations: [], parts: [] })) } as unknown as Parameters<typeof repeatOrder>[0], "WhatsApp", { ...menu, canEdit: false }, randomUUID)
  const kept = lines.filter(l => sold.has(l.productId)), old = order.waQuote?.chatId === chat.id ? order.waQuote.cart as unknown as LiveCart : null
  const type = order.orderType === "Delivery" || order.orderType === "Pickup" ? order.orderType : undefined
  return { day: new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" }).format(order.createdAt),
    gone: [...unavailable, ...lines.filter(l => !sold.has(l.productId)).map(l => l.quantity + "× " + l.name), ...flags.filter(f => /^(Saiu do cardápio|Esgotado)/.test(f.text)).map(f => kept.find(l => l.id === f.id)?.name + ": " + f.text.split(" · ")[0].toLowerCase())],
    cart: { lines: kept.map(({ notes, ...l }) => ({ ...l, ...(notes ? { notes } : {}) })), ...(type ? { type } : {}), ...(old?.name ? { name: old.name } : {}), ...(old?.method ? { method: old.method } : {}),
      ...(type === "Delivery" && old?.address ? { address: old.address, ...(old.point ? { point: old.point, pin: "sure" as const } : {}), ...(old.area ? { area: old.area } : {}) } : {}) } }
}

const before = "(?:mesm[oa]s?|msm[oa]?|msg(?= +end)|ultim[oa]|anterior|passad[oa])", spot = "(?:endereco|enderco|endreco|enderec|enderess?o|end|local|lugar)", lead = "(?:(?:entreg\\w*|manda\\w*|leva\\w*|e|eh|pode ser|quero|seria)\\s+)*(?:(?:n[oa]|a?o|pr[oa]|par?a o|para|pra|em|de|d[oa]|meu|nesse)\\s+)*"
const place = new RegExp(`(?<![a-z0-9])${lead}(?:${before}\\s+${spot}(?:\\s+de\\s+(?:sempre|antes|ontem))?|${spot}\\s+(?:(?:e|eh)\\s+)?(?:o\\s+)?(?:${before}|de sempre|de antes|de ontem|d[ao] (?:ultim[oa](?:\\s+(?:vez|pedido|compra))?|outr[oa]\\s+(?:vez|pedido|compra))))(?:\\s+(?:de sempre|d[ao] ultim[oa] (?:vez|pedido)|d[ao] pedido anterior))?(?![a-z0-9])`)
/** "Mesmo endereço" and "último endereço": the one of the last order. What else was written comes back in `rest`. */
export function samePlace(text: string): { rest: string } | null {
  // Each letter keeps its position, so the words around can be cut out of what they wrote.
  const flat = [...text].map(c => { const n = normalize(c); return n.length === 1 ? n : c === " " ? " " : n[0] ?? " " }).join("")
  // "O mesmo que eu falei" is in this conversation, and is read there.
  if (/\bque\s+(eu\s+)?(falei|disse|mandei|passei|escrevi)\b/.test(flat) || /\bnao\b[^,.;\n]*\b(endereco|local|lugar)\b/.test(flat)) return null
  const found = place.exec(flat)
  // "Frango no lugar da outra" and "atum no lugar da última" are instead of it.
  if (!found || /\blugar d[ao] (?:ultim|outr)[oa]$/.test(found[0].trim())) return null
  const letters = [...text], rest = letters.slice(0, found.index).join("") + " " + letters.slice(found.index + found[0].length).join("")
  return { rest: rest.replace(/\s+/g, " ").replace(/\s*,(\s*,)+/g, ",").replace(/^[\s,.;!?]+|[\s,;]+$/g, "").replace(/^[.!?]+$/, "") }
}
/** Where the last delivery of this chat went, written by whoever has this number. Never one saved elsewhere. */
export async function lastPlace(chat: Pick<WaChat, "id">): Promise<Pick<LiveCart, "address" | "point" | "pin" | "area"> | null> {
  const quotes = await db.waQuote.findMany({ where: { chatId: chat.id, orderId: { not: null } }, orderBy: { createdAt: "desc" }, take: 20, select: { cart: true } })
  const old = quotes.map(q => q.cart as unknown as LiveCart).find(cart => cart.type === "Delivery" && cart.address?.street && cart.address.number)
  return old ? { address: old.address, ...(old.point ? { point: old.point, pin: "sure" as const } : {}), ...(old.area ? { area: old.area } : {}) } : null
}
