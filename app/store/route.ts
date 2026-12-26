import { useEffect, useSyncExternalStore } from "react"
import { embedded } from "./api.ts"

// Addresses of the store with Back and Forward, and the scroll position of each step.
type Step = { key: number; path: string }
const listeners = new Set<() => void>(), scrolls = new Map<number, number>()
let inner: Step[] = [{ key: 0, path: "/" }]
let current: Step = embedded ? inner[0] : { key: (history.state as Step | null)?.key ?? 0, path: location.pathname + location.search }
let next = Math.max(current.key, Date.now())
const tell = () => { for (const l of listeners) l() }
if (!embedded) {
  history.scrollRestoration = "manual"
  history.replaceState({ key: current.key }, "")
  addEventListener("popstate", () => { scrolls.set(current.key, scrollY); current = { key: (history.state as Step | null)?.key ?? 0, path: location.pathname + location.search }; tell() })
}
export function go(path: string, replace = false) {
  scrolls.set(current.key, scrollY)
  const step = { key: replace ? current.key : ++next, path: path.split("#")[0] }
  if (embedded) inner = replace ? [...inner.slice(0, -1), step] : [...inner, step]
  else if (replace) history.replaceState({ key: step.key }, "", path); else history.pushState({ key: step.key }, "", path)
  if (replace) scrolls.delete(step.key)
  current = step
  tell()
}
/** Back when there is a step of ours to go to, otherwise the given page. */
export function back(fallback = "/") {
  if (embedded) { if (inner.length > 1) { inner = inner.slice(0, -1); current = inner.at(-1)!; tell() } else go(fallback, true) }
  else if (current.key) history.back()
  else go(fallback, true)
}
/** The next customer starts from the menu, with nothing to go back to. Only where the steps are kept here. */
export function restart() { inner = [{ key: ++next, path: "/" }]; current = inner[0]; scrolls.clear(); tell() }
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
export const useStep = () => useSyncExternalStore(subscribe, () => current)
/** New pages start at the top. Going back returns to where the customer was. */
export function useScroll(key: number) { useEffect(() => { scrollTo(0, scrolls.get(key) ?? 0) }, [key]) }
