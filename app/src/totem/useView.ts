import { useCallback, useEffect, useState } from "react"
import { previewPictures } from "../../store/api"
import { fileAddress, request } from "../api"
import type { StoreView } from "../store/model"

/** Photos need the device's credential, so an address alone does not open them. Each one is fetched once. */
async function loadPictures(view: StoreView, more: () => void) {
  const ids = [view.logo, view.cover, ...view.categories.map(c => c.picture), ...view.items.flatMap(i => i.pictures ?? [])].flatMap(p => p && !previewPictures.has(p.id) ? [p.id] : []), left = [...new Set(ids)]
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let id = left.shift(); id; id = left.shift()) try { previewPictures.set(id, await fileAddress("/api/totem/images/" + id)); more() } catch { /* Without it the product is drawn, and the next menu asks again. */ }
  }))
}

/** The store's menu for the Totem, read again whenever `key` changes: the menu, the stock or the customer. */
export function useView(key: string, online: boolean) {
  const [view, setView] = useState<StoreView>(), [attempt, setAttempt] = useState(0)
  // A new object, so pages already open show the photos that arrived.
  const more = useCallback(() => setView(v => v && { ...v }), [])
  useEffect(() => {
    if (!online) return
    const controller = new AbortController()
    let again = 0
    request<StoreView>("/api/totem", { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]) }).then(next => { setView(next); void loadPictures(next, more) }, () => {
      if (!controller.signal.aborted) again = window.setTimeout(() => setAttempt(n => n + 1), 3_000)
    })
    return () => { controller.abort(); clearTimeout(again) }
  }, [key, online, attempt, more])
  return view
}
