import type { LinkedView } from "../src/store/model.ts"
import { embedded } from "./api.ts"

/*
 * The store opened from a WhatsApp chat. Decided when the page loads, before anything else reads or writes: this tab then
 * keeps everything under its own names and touches nothing of the ordinary store in the same browser.
 */
const mark = "loja-montar"
const saved = () => { try { return sessionStorage.getItem(mark) ?? "" } catch { return "" } }
const secret = !embedded && location.pathname === "/montar" ? /^#([\w-]{43})$/.exec(location.hash)?.[1] ?? "" : ""
// Out of the address and of the history at once. It lasts only while this page is open.
if (secret) history.replaceState(history.state, "", "/montar")

export const linked = !embedded && (location.pathname === "/montar" || !!saved())
let over = false, id = secret ? "" : saved(), view: LinkedView | undefined, number: string | null = null
export const linkedSecret = () => secret
export const linkedNumber = () => number
export const setLinkedNumber = (value: string | null) => { number = value }
export const linkedView = () => view
/** Name of something this tab keeps. */
export const nameOf = (key: string) => linked && !over ? mark + "/" + id + "/" + key : key

const sweep = (storage: Storage, keep: string) => { for (const key of Object.keys(storage)) if (key.startsWith(mark + "/") && !key.startsWith(keep)) storage.removeItem(key) }
/** The invitation is this browser's. What an earlier one left behind goes away. */
export function enter(next: LinkedView) {
  id = next.id; view = next
  try { sessionStorage.setItem(mark, id); sweep(sessionStorage, mark + "/" + id + "/"); sweep(localStorage, mark + "/" + id + "/") } catch { /* It lasts while the page is open. */ }
}
/** The order was sent: nothing of it stays here, and what is kept from now on is the ordinary store's. */
export function end() {
  over = true
  try { sessionStorage.removeItem(mark); sweep(sessionStorage, "\0"); sweep(localStorage, "\0") } catch { /* Nothing was kept. */ }
}
export const ended = () => over
/** Back to the ordinary store in this tab. */
export function leave(path = "/") { end(); location.replace(path) }
