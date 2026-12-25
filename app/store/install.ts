import { useSyncExternalStore } from "react"
import { preview } from "./api.ts"

// Whether the store can become an app on this device. Chrome, Edge and Samsung offer it once, soon after the page opens.
type Offer = Event & { prompt: () => Promise<unknown> }
let offer: Offer | null = null
const listeners = new Set<() => void>(), change = (next: Offer | null) => { offer = next; for (const l of listeners) l() }
if (!preview) {
  addEventListener("beforeinstallprompt", event => { event.preventDefault(); change(event as Offer) })
  addEventListener("appinstalled", () => change(null))
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
export const useOffer = () => useSyncExternalStore(subscribe, () => offer)
/** The browser's own question. It works once for each offer. */
export function install() { const now = offer; change(null); void now?.prompt() }

const installed = () => matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true
/** An iPad says it is a Mac, but no Mac has a touch screen. */
const apple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || /Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1
/** On iPhone and iPad only the person can install, from the browser's menu, and only the installed app receives notices. */
export const installByHand = () => !preview && apple() && !installed()
