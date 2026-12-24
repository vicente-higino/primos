import { useEffect, useEffectEvent, useLayoutEffect, useState, type Dispatch, type RefObject, type SetStateAction } from "react"

/*
 * Browser history for the workspace, so Back and Forward (Alt+←, the mouse back button, the touch back gesture) work:
 * - each view is an entry, with its name in the address hash so a reload stays on it;
 * - a section or filter choice inside a view (useHistoryState) is an entry too, kept across a reload;
 * - an open dialog adds an entry, so Back closes the dialog before it leaves the view;
 * - each entry keeps its scroll position, also across a reload.
 * Entries hold only view names, section and filter choices, random ids and scroll offsets: never customer data,
 * so keep search text out of useHistoryState.
 */

type Params = Record<string, unknown>
// from: the params of the step this one was pushed from, in the same view.
type Entry = { id: string, view?: string, overlays: string[], params?: Params, from?: Params }

const scrollKey = "primos.scroll"
const keptScrolls = 50
const scrolls = new Map<string, number>()
// history.go calls of our own (closing a dialog from its buttons) that have not reached popstate yet.
let pending = 0
let waiting: (() => void)[] = []
let ready = false

function newId() {
  return typeof crypto.randomUUID === "function" ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)
}

function current(): Entry {
  const state: unknown = history.state
  if (state && typeof state === "object" && "id" in state && typeof state.id === "string") {
    const entry = state as Partial<Entry> & { id: string }
    return { id: entry.id, view: typeof entry.view === "string" ? entry.view : undefined, overlays: Array.isArray(entry.overlays) ? entry.overlays : [],
      params: entry.params && typeof entry.params === "object" ? entry.params : undefined,
      from: entry.from && typeof entry.from === "object" ? entry.from : undefined }
  }
  return { id: "", overlays: [] }
}

function setup() {
  if (ready) return
  ready = true
  history.scrollRestoration = "manual"
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(scrollKey) ?? "[]")
    if (Array.isArray(saved)) for (const pair of saved) {
      if (Array.isArray(pair) && typeof pair[0] === "string" && typeof pair[1] === "number") scrolls.set(pair[0], pair[1])
    }
  } catch { /* Storage blocked or damaged: start without saved positions. */ }
  // Dialogs do not survive a reload, so neither do their entries.
  const entry = current()
  history.replaceState({ ...entry, id: entry.id || newId(), overlays: [] } satisfies Entry, "")
  // A reload returns to where the page was.
  const top = scrolls.get(entry.id)
  if (top) restoreScroll(top)
  // Registered before any component listener, so our own steps back stay hidden from them.
  window.addEventListener("popstate", event => {
    if (!pending) return
    event.stopImmediatePropagation()
    if (--pending) return
    const run = waiting
    waiting = []
    for (const step of run) step()
  })
  window.addEventListener("scroll", keepScroll, { passive: true })
  window.addEventListener("pagehide", () => {
    keepScroll()
    try { sessionStorage.setItem(scrollKey, JSON.stringify([...scrolls].slice(-keptScrolls))) } catch { /* Not saved: a reload starts at the top. */ }
  })
}

// The scroll event comes a frame late, so also read the position just before leaving an entry.
function keepScroll() {
  const { id } = current()
  if (id) scrolls.set(id, window.scrollY)
}

/** Runs now, or once our own pending steps back have landed, so it acts on the entry the user will see. */
function settled(step: () => void) {
  if (pending) waiting.push(step)
  else step()
}

function goBack(steps: number) {
  pending++
  history.go(-steps)
}

// Content loads after the view renders, so keep trying until the page is tall enough. Any input stops it.
let stopRestore = () => {}
function restoreScroll(top: number) {
  stopRestore()
  const until = performance.now() + 1500
  let frame = 0
  const stop = () => {
    cancelAnimationFrame(frame)
    for (const type of ["wheel", "touchstart", "keydown", "pointerdown"]) window.removeEventListener(type, stop)
  }
  stopRestore = stop
  for (const type of ["wheel", "touchstart", "keydown", "pointerdown"]) window.addEventListener(type, stop, { passive: true })
  const step = () => {
    window.scrollTo({ top })
    if (Math.abs(window.scrollY - top) <= 1 || performance.now() > until) stop()
    else frame = requestAnimationFrame(step)
  }
  step()
}

/**
 * View state kept in browser history. paths maps each view to its address, as in #/caixa.
 * The third value opens a view at given choices, the params of useHistoryState, as a single step. A view that is
 * already open reads them only when it mounts again, so `shown` must change its key.
 * Turned off (plain state, history untouched) on fixed screens such as terminals.
 */
export function useHistoryView<View extends string>(paths: Record<View, string>, fallback: NoInfer<View>, enabled: boolean): [View, Dispatch<SetStateAction<View>>, (next: View, params: Params, shown: () => void) => void] {
  const parse = (entry: Entry): View | undefined => {
    const name = entry.view ?? location.hash.replace(/^#\/?/, "")
    return (Object.keys(paths) as View[]).find(view => view === entry.view || paths[view] === name)
  }
  const [view, setView] = useState<View>(() => {
    if (!enabled) return fallback
    setup()
    return parse(current()) ?? fallback
  })

  useEffect(() => {
    if (!enabled) return
    setup()
    settled(() => {
      const entry = current()
      if (entry.view === view) return
      const next: Entry = { id: newId(), view, overlays: [] }
      if (entry.view === undefined) {
        // The first view takes over the page's own entry.
        history.replaceState({ ...next, id: entry.id || next.id }, "", "#/" + paths[view])
      } else {
        keepScroll()
        history.pushState(next, "", "#/" + paths[view])
        stopRestore()
        window.scrollTo({ top: 0 })
      }
    })
  }, [view, enabled])

  const popped = useEffectEvent(() => {
    const entry = current()
    const next = parse(entry)
    if (!next) return
    setView(next)
    restoreScroll(scrolls.get(entry.id) ?? 0)
  })
  // Before the screen is painted, so a step taken as soon as it shows is not missed.
  useLayoutEffect(() => {
    if (!enabled) return
    window.addEventListener("popstate", popped)
    return () => window.removeEventListener("popstate", popped)
  }, [enabled])

  // Waits for a dialog that is closing to take its own entry away.
  const open = (next: View, params: Params, shown: () => void) => settled(() => {
    const entry = current()
    if (enabled && (entry.view !== next || !same(entry.params ?? {}, params))) {
      keepScroll()
      history.pushState({ id: newId(), view: next, overlays: [], params } satisfies Entry, "", "#/" + paths[next])
    }
    stopRestore()
    window.scrollTo({ top: 0 })
    setView(next)
    shown()
  })

  return [view, setView, open]
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * State inside a view kept in its history entry, such as a section or a filter: each change is a step Back undoes,
 * and a reload keeps it. A change with replace (a date still being typed, say) updates the entry without a step.
 * Going back to the choice this step came from (a Voltar button, say) steps back instead of adding a step, as Back would.
 * Stored values that fail valid fall back to initial. Never store customer data here.
 */
export function useHistoryState<T>(key: string, initial: T, valid: (value: unknown) => value is T): [T, (next: T, replace?: boolean) => void] {
  const read = (entry: Pick<Entry, "params">) => {
    const value = entry.params?.[key]
    return valid(value) ? value : initial
  }
  const [value, setValue] = useState<T>(() => {
    setup()
    return read(current())
  })
  const popped = useEffectEvent(() => setValue(read(current())))
  useEffect(() => {
    window.addEventListener("popstate", popped)
    return () => window.removeEventListener("popstate", popped)
  }, [])
  const change = (next: T, replace = false) => {
    setValue(next)
    settled(() => {
      const entry = current()
      if (same(read(entry), next)) return
      const params = { ...entry.params, [key]: next }
      if (!replace && entry.from && !entry.overlays.length && same(read({ params: entry.from }), next)) {
        keepScroll()
        goBack(1)
        settled(() => restoreScroll(scrolls.get(current().id) ?? 0))
      } else if (replace || !entry.id) history.replaceState({ ...entry, id: entry.id || newId(), params } satisfies Entry, "")
      else {
        keepScroll()
        // A new step leaves open dialogs behind: they belong to the entry they were opened on.
        const id = newId()
        // The page stays where it is, so the new step starts at the same scroll position.
        scrolls.set(id, window.scrollY)
        history.pushState({ id, view: entry.view, overlays: [], params, from: entry.params ?? {} } satisfies Entry, "")
      }
    })
  }
  return [value, change]
}

/**
 * Gives an open dialog its own history entry: Back sends it the same cancel event as Escape, which its owner may
 * refuse (while saving, say). Closing it any other way removes the entry again.
 */
export function useBackCancels(dialog: RefObject<HTMLDialogElement | null>) {
  useEffect(() => {
    setup()
    const key = newId()
    let mounted = true
    const add = () => {
      const entry = current()
      history.pushState({ ...entry, overlays: [...entry.overlays, key] } satisfies Entry, "")
    }
    settled(() => { if (mounted) add() })
    const popped = () => {
      if (current().overlays.includes(key)) return
      const element = dialog.current
      if (!element?.open) return
      const cancel = new Event("cancel", { cancelable: true })
      element.dispatchEvent(cancel)
      // Refused: keep the dialog and its entry. Otherwise close it as Escape would.
      if (cancel.defaultPrevented) add()
      else if (element.open) element.close()
    }
    window.addEventListener("popstate", popped)
    return () => {
      mounted = false
      window.removeEventListener("popstate", popped)
      settled(() => {
        const { overlays } = current()
        const at = overlays.indexOf(key)
        if (at >= 0) goBack(overlays.length - at)
      })
    }
  }, [dialog])
}
