import { totem } from "./api.ts"
import { linked, nameOf } from "./linked.ts"
import type { AskedReward } from "./types.ts"
import type { OrderKind } from "../src/store/config.ts"
import type { CartLine, Place, SubmitInput } from "../src/store/model.ts"

// What stays in this browser. The cart holds products and choices only: no name, phone or address.
export type KeptLine = CartLine & { name: string; /** Unit price the customer last saw. */ cents: number; /** The chat it came from has a note about it. */ noted?: true }
export type Cart = { lines: KeptLine[]; kind: OrderKind | null; codes: string[]; rewards: AskedReward[]; cashback: number }
export const emptyCart: Cart = { lines: [], kind: null, codes: [], rewards: [], cashback: 0 }
export type Person = { name: string; phone: string; place: Place | null; remember: boolean }
/** An order on its way: kept from before the first try until there is an answer. */
export type Sending = { id: string; token: string; at: number }
export type Known = { token: string; code: string; at: number }

const read = <T>(where: () => Storage, key: string, valid: (value: T) => boolean, fallback: T): T => {
  // The next person at the Totem is someone else.
  if (totem) return fallback
  try { const value = JSON.parse(where().getItem(nameOf(key)) ?? "null") as T; return value && valid(value) ? value : fallback } catch { return fallback }
}
const write = (where: () => Storage, key: string, value: unknown) => { if (totem) return; try { if (value === null) where().removeItem(nameOf(key)); else where().setItem(nameOf(key), JSON.stringify(value)) } catch { /* Blocked storage: it lasts while the page is open. */ } }
const local = () => localStorage, tab = () => sessionStorage
const line = (l: KeptLine) => typeof l?.id === "string" && typeof l.productId === "string" && Number.isInteger(l.quantity) && l.quantity > 0 && !!l.changes && typeof l.changes === "object" && typeof l.name === "string"

export const loadCart = () => ({ ...emptyCart, ...read<Cart>(local, "loja-carrinho", c => Array.isArray(c.lines) && c.lines.every(line), emptyCart) })
export const saveCart = (cart: Cart) => write(local, "loja-carrinho", cart.lines.length || cart.kind || linked ? cart : null)
/** The items of the chat, unless this browser already changed them. How many there are. */
export function startLinkedCart(lines: KeptLine[]) {
  const kept = read<Cart | null>(local, "loja-carrinho", c => !!c && Array.isArray(c.lines) && c.lines.every(line), null)
  if (!kept) write(local, "loja-carrinho", { ...emptyCart, lines })
  return (kept?.lines ?? lines).length
}
/** The return to the chat being sent, kept from before the first try, and whether it arrived. */
export type Return = { key: string; body: string; sent: boolean }
export const loadReturn = () => read<Return | null>(tab, "loja-volta", r => !!r && typeof r.key === "string", null)
export const saveReturn = (value: Return) => write(tab, "loja-volta", value)
const nobody: Person = { name: "", phone: "", place: null, remember: false }
/** Kept while the tab is open, or on this device when the customer asks. */
export const loadPerson = () => ({ ...nobody, ...read<Person>(tab, "loja-dados", () => true, read<Person>(local, "loja-dados", () => true, nobody)) })
export const savePerson = (person: Person) => { write(tab, "loja-dados", person); write(local, "loja-dados", person.remember ? person : null) }
export const loadSending = () => read<Sending | null>(local, "loja-envio", s => !!s && typeof s.token === "string", null)
export const saveSending = (value: Sending | null) => write(local, "loja-envio", value)
/** The exact content, to send the same again. It has personal data, so it leaves with the tab. */
export const loadContent = () => read<SubmitInput | null>(tab, "loja-conteudo", () => true, null)
export const saveContent = (value: SubmitInput | null) => write(tab, "loja-conteudo", value)
/** A code by e-mail on its way. It leaves with the tab, or when its time ends. */
export type Code = { attempt: string; email: string; change: boolean; until: number; again: number; name: string; phone: string }
export const loadCode = (change: boolean) => { const c = read<Code | null>(tab, "loja-codigo", v => !!v && typeof v.attempt === "string" && typeof v.email === "string", null); return c && c.change === change && c.until > Date.now() ? c : null }
export const saveCode = (value: Code | null) => write(tab, "loja-codigo", value)
export const loadKnown = () => read<Known[]>(local, "loja-pedidos", Array.isArray, [])
export const tokenOf = (code: string) => loadKnown().find(o => o.code === code)?.token ?? ""
/** The customer wants notices on this device, for this order and the next ones. */
export const loadNotices = () => read<boolean>(local, "loja-avisos", v => v === true, false)
export const saveNotices = (on: boolean) => write(local, "loja-avisos", on || null)
export const addKnown = (order: Known) => write(local, "loja-pedidos", [order, ...loadKnown().filter(o => o.token !== order.token)].slice(0, 8))
/** The order whose card page was opened, to find it on the way back. The provider never gets its secret. */
export const loadLeft = () => read<string>(local, "loja-cartao", t => typeof t === "string", "")
export const saveLeft = (token: string | null) => write(local, "loja-cartao", token)
export const forgetKnown = () => write(local, "loja-pedidos", null)
export type Table = { visit: string; table: string; until: string }
export const loadTable = () => { const t = read<Table | null>(tab, "loja-mesa", v => !!v && typeof v.visit === "string", null); return t && Date.parse(t.until) > Date.now() ? t : null }
export const saveTable = (value: Table | null) => write(tab, "loja-mesa", value)
export const loadDraft = (id: string) => read<{ changes: Record<string, string>; quantity: number; notes: string } | null>(tab, "loja-escolha-" + id, d => !!d && typeof d.changes === "object", null)
export const saveDraft = (id: string, value: object | null) => write(tab, "loja-escolha-" + id, value)
/** The invitation to install was closed on this device. It does not come back. */
export const loadInviteClosed = () => read<boolean>(local, "loja-convite", v => v === true, false)
export const closeInvite = () => write(local, "loja-convite", true)
export const loadLiked = () => read<string[]>(local, "loja-favoritos", Array.isArray, [])
export const saveLiked = (ids: string[]) => write(local, "loja-favoritos", ids.length ? ids : null)
export const loadSearches = () => read<string[]>(local, "loja-buscas", Array.isArray, [])
export const addSearch = (text: string) => write(local, "loja-buscas", [text, ...loadSearches().filter(s => s !== text)].slice(0, 5))
