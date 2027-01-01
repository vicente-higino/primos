import { useEffect, useLayoutEffect, useRef, useState } from "react"
import type { RestaurantOrder, Station } from "./domain"
import { steady, type StationLoad } from "./kitchenFlow"
import { packingStation } from "./stations"
import { duration, lateLabel, soonLabel } from "./ticketLabels"
import { Summary } from "./ui"

const sum = (loads: StationLoad[], figure: "waiting" | "preparing" | "blocked" | "late" | "soon" | "only" | "items") => loads.reduce((total, load) => total + load[figure], 0)

/** The tickets of one kitchen screen in one line. Blocked ones are apart and never add to the deadlines. */
export function LoadSummary({ loads, paper = false, brief = false, className }: { loads: StationLoad[]; /** On a phone, leave out what the tickets below already say. */ brief?: boolean; /** Only the deadlines are known. */ paper?: boolean; className?: string }) {
  const packing = loads.filter(load => load.station === packingStation), prep = loads.filter(load => load.station !== packingStation)
  const [late, soon, blocked, only] = [sum(loads, "late"), sum(loads, "soon"), sum(loads, "blocked"), sum(loads, "only")]
  const delay = Math.max(0, ...loads.map(load => load.delay)), oldest = Math.max(0, ...loads.map(load => load.oldest ?? 0))
  const extra = brief ? "max-[540px]:hidden" : ""
  return <Summary className={className}>
    {!paper && <>
      {prep.length > 0 && <><b>{sum(prep, "waiting")} na fila</b><span>{sum(prep, "preparing")} em preparo</span><span className={extra}>{sum(prep, "items")} {sum(prep, "items") === 1 ? "item" : "itens"} a preparar</span></>}
      {packing.length > 0 && <><b>{sum(packing, "waiting")} para embalar</b><span>{sum(packing, "preparing")} embalando</span></>}
      {blocked > 0 && <span>{blocked} aguardando outras estações</span>}
      {only > 0 && <span className="font-semibold text-ok">{only} {only === 1 ? "pedido aguarda" : "pedidos aguardam"} só {loads.length > 1 ? "uma destas" : "esta"}</span>}
      {oldest > 0 && <span className={extra}>Mais antigo há {duration(oldest)}</span>}
    </>}
    {soon > 0 && <span className="text-warning">{soonLabel(soon)}</span>}
    {late > 0 && <strong className="text-danger">{lateLabel(late)}{!paper && <span className={extra}> · até {duration(delay)}</span>}</strong>}
  </Summary>
}

/** Tickets stay put for this long after the last touch or key. */
const holdFor = 2500
/** After tickets change places, their buttons wait this long: a tap already on its way was meant for another one. */
const settleFor = 400

type Tasked = { order: RestaurantOrder; station: Station }
const idOf = ({ order, station }: Tasked) => order.id + ":" + station

/**
 * The queue as shown. While somebody uses the list its tickets keep their places, and whatever still has to move, such
 * as the ones after a finished ticket, ignores taps for a moment. `view` is the filter: another one starts afresh.
 */
export function useSteadyQueue<T extends Tasked>(queue: T[], view = "") {
  const [held, setHeld] = useState<{ view: string; ids: string[] }>()
  const tickets = steady(queue, held?.view === view ? held.ids : undefined, idOf)
  const ids = tickets.map(idOf)
  const section = useQueueGuard(ids, view)
  const release = useRef(0)

  function touch() {
    window.clearTimeout(release.current)
    release.current = window.setTimeout(() => setHeld(undefined), holdFor)
    setHeld({ view, ids })
  }
  useEffect(() => () => window.clearTimeout(release.current), [])

  return { tickets, area: { ref: section, onPointerDownCapture: touch, onPointerUpCapture: touch, onKeyDownCapture: touch } }
}

/** Pedidos and Cozinha both replace rows under the operator's finger on a live update.
 * Each visible id corresponds to a direct article. Deliberate changes of filter start fresh. */
export function useQueueGuard(ids: string[], view: string) {
  const section = useRef<HTMLElement>(null)
  const shown = useRef({ view, ids })
  const signature = ids.join("\n")
  const release = useRef(0)
  useEffect(() => () => window.clearTimeout(release.current), [])

  // Before the screen is painted, so no tap can land between the move and the pause.
  useLayoutEffect(() => {
    const before = shown.current, now = signature ? signature.split("\n") : []
    shown.current = { view, ids: now }
    const first = now.findIndex((id, place) => id !== before.ids[place])
    if (before.view === view && (!before.ids.length || first < 0)) return
    const rows = [...section.current?.querySelectorAll(":scope > article") ?? []]
    const clear = () => { for (const row of rows) row.removeAttribute("data-moved") }
    window.clearTimeout(release.current)
    if (before.view !== view) return clear()
    for (const row of rows.slice(first)) row.setAttribute("data-moved", "")
    release.current = window.setTimeout(clear, settleFor)
  }, [signature, view])

  return section
}
