import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react"
import { ApiError, discardDraft, listDrafts, openDraft, saveDraft, sessionToken } from "./api"
import type { Menu } from "./catalog"
import { savedSale, type DraftSummary } from "./drafts"
import type { Sale } from "./sale"

/** Why this tab no longer has its draft: continued or discarded in another tab, or already an order. */
export type DraftLoss = "moved" | "discarded" | "sent"
type Message = { type: "who" } | { type: "mine" | "discarded"; id: string } | { type: "changed" }
/** `text` is the content the server confirmed, null while it has none. */
type Current = { id: string; seq: number; text: string | null }

/**
 * Keeps the order being keyed in on the server as a draft of this employee on this screen, and lists the ones left
 * behind by a refresh or a closed browser. Nothing about the order is stored in the browser. The draft's id is the
 * order's id, so a repeated submission can never create a second order.
 */
export function useDrafts({ enabled, online, sale, menu, newId, lost, failed }: {
  enabled: boolean; online: boolean; sale: Sale; menu: Menu | null; newId: () => string
  lost: (reason: DraftLoss, id: string) => void; failed: (message: string) => void
}) {
  // One per tab: the server refuses saves and orders from a tab that no longer holds the draft.
  const [holder] = useState(newId)
  const [session] = useState(sessionToken)
  const [first] = useState(newId)
  const [currentId, setCurrentId] = useState(first)
  const current = useRef<Current>({ id: first, seq: 0, text: null })
  const latest = useRef<string | null>(null)
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const discarding = useRef(new Set<string>())
  const channel = useRef<BroadcastChannel>(undefined)
  const held = useRef(new Set<string>())
  const [list, setList] = useState<DraftSummary[]>([])
  const [retries, setRetries] = useState(0)
  const active = enabled && online

  const content = useMemo(() => {
    const saved = enabled && menu ? savedSale(sale, menu) : null
    return saved && JSON.stringify(saved)
  }, [enabled, menu, sale])
  const onLost = useEffectEvent(lost)
  const onFailed = useEffectEvent(failed)
  const [outcome, setOutcome] = useState<{ reason: DraftLoss; id: string } | { message: string }>()
  useEffect(() => {
    if (!outcome) return
    if ("message" in outcome) onFailed(outcome.message)
    else if (outcome.id === current.current.id) onLost(outcome.reason, outcome.id)
  }, [outcome])

  /** Saves what is on screen, one request at a time. False when the server does not have it. */
  const save = useCallback((force = false) => {
    const next = queue.current.then(async () => {
      const draft = current.current
      const text = latest.current
      if (text === draft.text && !(force && text)) return true
      // Another employee signed in from another tab: this content is not theirs.
      if (sessionToken() !== session) return false
      if (text === null) {
        await discardDraft(draft.id)
        draft.text = null
        return true
      }
      try {
        const { state } = await saveDraft(draft.id, { holder, seq: ++draft.seq, sale: JSON.parse(text) })
        if (state === "saved") {
          draft.text = text
          return true
        }
        if (state === "full") setOutcome({ message: "Há muitos pedidos não finalizados. Descarte os que não vai usar." })
        else setOutcome({ reason: state, id: draft.id })
      } catch (error) {
        if (error instanceof ApiError && error.status >= 400 && error.status < 500) setOutcome({ message: error.message })
        else window.setTimeout(() => setRetries(n => n + 1), 3000)
      }
      return false
    }).catch(() => false)
    queue.current = next
    return next
  }, [holder, session])

  useEffect(() => {
    latest.current = content
    if (!active || content === current.current.text) return
    const timer = window.setTimeout(() => void save(), 400)
    return () => window.clearTimeout(timer)
  }, [active, content, retries, save])

  const listing = useRef(0)
  const refresh = useCallback(async () => {
    const turn = ++listing.current
    const answers = held.current = new Set<string>()
    channel.current?.postMessage({ type: "who" } satisfies Message)
    try {
      // Open tabs answer at once. Their drafts are not offered here.
      const [{ drafts }] = await Promise.all([listDrafts(), new Promise(done => setTimeout(done, 150))])
      if (turn === listing.current) setList(drafts.filter(draft => !answers.has(draft.id)))
    } catch { /* The next refresh lists them. */ }
  }, [])

  useEffect(() => {
    if (!enabled) return
    const tabs = channel.current = new BroadcastChannel("primos-drafts")
    let timer: number | undefined
    tabs.onmessage = ({ data }: MessageEvent<Message>) => {
      if (data.type === "who") {
        if (latest.current !== null) tabs.postMessage({ type: "mine", id: current.current.id } satisfies Message)
      } else if (data.type === "changed") {
        // The closing tab's last save may still be on its way.
        window.clearTimeout(timer)
        timer = window.setTimeout(() => void refresh(), 500)
      } else {
        held.current.add(data.id)
        setList(drafts => drafts.filter(draft => draft.id !== data.id))
        if (data.id === current.current.id) setOutcome({ reason: data.type === "mine" ? "moved" : "discarded", id: data.id })
      }
    }
    return () => {
      window.clearTimeout(timer)
      tabs.close()
      channel.current = undefined
    }
  }, [enabled, refresh])

  useEffect(() => {
    if (!active) return
    const start = window.setTimeout(() => void refresh(), 0)
    const shown = () => { if (!document.hidden) void refresh() }
    document.addEventListener("visibilitychange", shown)
    return () => {
      window.clearTimeout(start)
      document.removeEventListener("visibilitychange", shown)
    }
  }, [active, refresh])

  // Closing, refreshing or leaving the tab must not lose the last change.
  useEffect(() => {
    if (!enabled) return
    const flush = () => {
      const draft = current.current
      const text = latest.current
      if (text === null || text === draft.text || discarding.current.has(draft.id) || sessionToken() !== session) return
      // Sent at once, without waiting its turn. What comes next waits for it, or a discard could be overtaken.
      const sent = saveDraft(draft.id, { holder, seq: ++draft.seq, sale: JSON.parse(text) }, true).catch(() => undefined)
      queue.current = Promise.all([queue.current, sent])
    }
    const hidden = () => { if (document.hidden) flush() }
    const leaving = () => {
      flush()
      channel.current?.postMessage({ type: "changed" } satisfies Message)
    }
    document.addEventListener("visibilitychange", hidden)
    window.addEventListener("pagehide", leaving)
    return () => {
      document.removeEventListener("visibilitychange", hidden)
      window.removeEventListener("pagehide", leaving)
    }
  }, [enabled, holder, session])

  /** Starts over with a new id. The caller empties the sale at the same time. */
  const next = useCallback((id = newId(), seq = 0) => {
    current.current = { id, seq, text: null }
    latest.current = null
    setCurrentId(id)
  }, [newId])

  /** Takes over a draft. The order on screen, if any, stays saved as a draft of its own. */
  const open = useCallback(async (id: string) => {
    if (!await save()) throw new Error("Não foi possível guardar o pedido atual. Tente novamente.")
    try {
      const opened = await openDraft(id, holder)
      next(id, opened.seq)
      channel.current?.postMessage({ type: "mine", id } satisfies Message)
      return opened
    } finally { void refresh() }
  }, [holder, next, refresh, save])

  /** Takes its turn among the saves, so none can bring the draft back. True when it was the order on screen. */
  const discard = useCallback((id: string) => {
    discarding.current.add(id)
    const done = queue.current.then(async () => {
      await discardDraft(id)
      const open = id === current.current.id
      if (open) next()
      setList(drafts => drafts.filter(draft => draft.id !== id))
      channel.current?.postMessage({ type: "discarded", id } satisfies Message)
      void refresh()
      return open
    }).finally(() => discarding.current.delete(id))
    queue.current = done.catch(() => undefined)
    return done
  }, [next, refresh])

  const id = useCallback(() => current.current.id, [])
  return { id, holder, save, open, discard, next, list: list.filter(draft => draft.id !== currentId) }
}
