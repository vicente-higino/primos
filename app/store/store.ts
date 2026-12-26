import { createContext, useContext } from "react"
import type { OrderKind } from "../src/store/config.ts"
import { nextOpening, openWindow, timeText, whenText } from "../src/store/hours.ts"
import type { KindState, StoreAccountView, StoreItem, StoreView } from "../src/store/model.ts"
import { minimumCharge, prepare } from "../src/recipes.ts"
import type { Cart, KeptLine, Table } from "./keep.ts"
export { phoneText } from "../src/store/phone.ts"

export type Store = {
  view: StoreView; /** The menu came from this device, without an answer from the restaurant. */ kept: boolean
  now: number; cart: Cart; kind: OrderKind | null; change: (next: Partial<Cart> | ((cart: Cart) => Partial<Cart>)) => void
  add: (line: KeptLine) => void; say: (text: string, undo?: () => void) => void
  account: StoreAccountView | null | undefined; setAccount: (view: StoreAccountView | null) => void
  table: Table | null; setTable: (table: Table | null) => void
  liked: string[]; like: (id: string) => void; reload: () => Promise<void>
  /** On the restaurant's Totem: nobody signs in, nothing is delivered and the next customer is another person. */
  totem?: { leave: () => void }
}
export const StoreContext = createContext<Store | null>(null)
export function useStore() { const value = useContext(StoreContext); if (!value) throw new Error("Outside the store"); return value }

const real = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" })
export const money = (cents: number) => real.format(cents / 100).replace(/\u00a0/g, " ")
export const lineCents = (item: StoreItem, changes: Record<string, string>, items: StoreItem[]) => { try { return Math.round(prepare(item, changes, true, items).price * 100) } catch { return null } }
/** The least the product costs, and whether a choice can raise it. */
export function startingPrice(item: StoreItem) {
  const from = Math.round((item.base + item.groups.reduce((sum, g) => sum + minimumCharge(g), 0)) * 100)
  return { cents: from, varies: item.groups.some(g => (g.min ?? 1) > 0 && new Set(g.options.map(o => o.price)).size > 1) }
}
export const serviceLabels = { table: "Comer aqui", pickup: "Para levar" } as const
export const defaultKind = (view: StoreView, table: Table | null): OrderKind | null => table && view.kinds.table ? "table" : (["delivery", "pickup"] as const).find(k => view.kinds[k]?.now) ?? (["delivery", "pickup"] as const).find(k => view.kinds[k]) ?? null

const hoursNow = (view: StoreView) => (["delivery", "pickup"] as const).filter(k => view.kinds[k]).map(k => view.hours[k])
/**
 * Without an answer from the restaurant, only the published hours can tell a fault from a closed day. What a copy says
 * about being open now, or paused, is from another moment.
 */
export const shouldBeOpen = (view: StoreView, now: number) => view.accepting && hoursNow(view).some(h => openWindow(h, now))
const opensNext = (view: StoreView, now: number) => hoursNow(view).flatMap(h => nextOpening(h, now) ?? []).sort((a, b) => a - b)[0] ?? null

/** One line about whether the store takes orders, from the hours it published. */
export function statusText(view: StoreView, now: number, kept = false): { open: boolean; text: string; detail: string } {
  if (!view.accepting) return { open: false, text: "Só consulta", detail: "Pedidos pela internet estão desligados no momento." }
  if (kept) {
    const next = opensNext(view, now)
    return shouldBeOpen(view, now) ? { open: false, text: "Sem receber pedidos no momento", detail: "Tente de novo em alguns minutos." } : { open: false, text: "Fechado", detail: next === null ? "" : "Abre " + whenText(next, now) + "." }
  }
  const states = Object.entries(view.kinds).filter(([k]) => k !== "table") as [OrderKind, KindState][], open = states.filter(([, s]) => s.now)
  if (open.length === states.length && open.length) return { open: true, text: "Aberto agora", detail: closing(open.map(([, s]) => s)) }
  if (open.length) return { open: true, text: open[0][0] === "pickup" ? "Disponível apenas para retirada" : "Disponível apenas para entrega", detail: states.find(([, s]) => !s.now)![1].reason === "paused" ? (open[0][0] === "pickup" ? "Entregas indisponíveis no momento." : "Retiradas indisponíveis no momento.") : closing(open.map(([, s]) => s)) }
  const later = states.some(([, s]) => s.later), paused = states.find(([, s]) => s.reason === "paused")?.[1], next = states.flatMap(([, s]) => s.opensAt ? [Date.parse(s.opensAt)] : []).sort((a, b) => a - b)[0]
  if (paused) return { open: false, text: "Pedidos pausados temporariamente", detail: paused.until ? "Voltamos " + whenText(Date.parse(paused.until), now) + "." : "" }
  if (states.some(([, s]) => s.reason === "full")) return { open: false, text: later ? "Disponível apenas para agendamento" : "Cozinha no limite agora", detail: "Tente em alguns minutos." }
  return { open: false, text: later ? "Disponível apenas para agendamento" : "Fechado", detail: next ? "Abre " + whenText(next, now) + "." : "" }
}
const closing = (states: KindState[]) => { const end = states.flatMap(s => s.closesAt ? [Date.parse(s.closesAt)] : []).sort((a, b) => a - b)[0]; return end && end - Date.now() < 20 * 3_600_000 ? "Até " + timeText(end) + "." : "" }
export const newId = () => crypto.randomUUID?.() ?? "10000000-1000-4000-8000-100000000000".replace(/[018]/g, c => (+c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> +c / 4).toString(16))
export function newToken() { const bytes = crypto.getRandomValues(new Uint8Array(32)); return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "") }
export const minutesText = (minutes: number) => minutes < 60 ? minutes + " min" : Math.floor(minutes / 60) + "h" + (minutes % 60 ? String(minutes % 60).padStart(2, "0") : "")
