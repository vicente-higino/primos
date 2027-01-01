import { HelpMenuButton } from "./help/Help"
import ThermalPrint from "./ThermalPrint"
import FullscreenButton from "./FullscreenButton"
import { dependencies, kitchenLines, kitchenQueue, lastStation } from "./kitchen"
import { foodWaitingText, stationLoads } from "./kitchenFlow"
import { LoadSummary, useSteadyQueue } from "./KitchenSummary"
import { OrderNote, TicketLine } from "./Ingredients"
import KitchenIngredients from "./KitchenIngredients"
import { SoundButton, useOrderSound } from "./orderSound"
import { pinnedFor, useIngredientList } from "./queuePicks"
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { ApiError, updateStationTask } from "./api"
import type { RestaurantOrder, Station } from "./domain"
import { deadlineText, elapsedMinutes, timeUntil, urgencyLevel } from "./ticketLabels"
import { useStations } from "./useStations"
import { packingStation, type ScreenStations } from "./stations"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { Connection, Notice } from "./Shell"
import { useLive } from "./live"
import { LossButton } from "./KitchenLoss"
import { ProductionButton } from "./ProduceForm"
import { Empty } from "./ui"
import { card } from "./styles"

/** Each level differs in fill, border and words, so none depends on telling two colours apart. */
const urgencyLook = {
  warning: { edge: "border-x-[#c47e08] border-b-[#c47e08] border-t-warning", head: "bg-[#fffae8]", time: "text-warning" },
  due: { edge: "border-x-[#c47e08] border-b-[#c47e08] border-t-warning", head: "bg-[#f8dfae]", time: "text-ink" },
  late: { edge: "border-x-[#cc543d] border-b-[#cc543d] border-t-accent", head: "bg-[#fff0ea]", time: "text-danger" },
  critical: { edge: "border-x-danger border-b-danger border-t-danger", head: "bg-danger text-white", time: "text-white" },
}

/** Drawn again only when its order, the time or the connection changes, not with every touch of a long queue. */
export const Ticket = memo(function Ticket({ order, station, clock, online, supervisor, named = supervisor, readOnly = false, paper = false, pinned }: {
  station: Station; clock: number; online: boolean
  order: RestaurantOrder; supervisor?: boolean; readOnly?: boolean
  /** Nobody taps the stations, so their progress says nothing. */
  paper?: boolean
  /** Shows the station's name, where tickets of several stations share the screen. */
  named?: boolean
  /** Ingredients this station checked for its queue summary; their totals show on each line. */
  pinned?: Set<string>
}) {
  const { stationName } = useStations()
  const [saving, setSaving] = useState(false)
  // Only while the ticket is as it was: a lost answer may have been a success, and then nothing is left to repeat.
  const [error, setError] = useState<{ status: string; text: string }>()
  // Saving disables the button, which drops the keyboard's place; give it back for the next step.
  const action = useRef<HTMLButtonElement>(null)
  const refocus = useRef(false)
  useEffect(() => {
    if (saving || !refocus.current) return
    refocus.current = false
    if (document.activeElement === document.body) action.current?.focus({ preventScroll: true })
  }, [saving])
  const task = order.stationTasks.find(item => item.station === station)
  if (!task || task.status === "ready") return null
  const started = task.status === "preparing"
  const lines = kitchenLines(order.lines, station)
  const waiting = dependencies(order, station).map(name => stationName(name))
  const remaining = timeUntil(order.promisedAt, clock)
  const due = new Date(order.promisedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })

  async function advance() {
    if (saving || !online || waiting.length) return
    refocus.current = document.activeElement === action.current
    setSaving(true)
    const tapped = performance.now()
    setError(undefined)
    try {
      await updateStationTask(order.id, station, started ? "ready" : "preparing", order.revision)
    } catch (reason) {
      setError({ status: task!.status, text: reason instanceof ApiError ? reason.message : "Sem resposta do servidor. Confira a fila antes de tocar de novo." })
    } finally {
      // A quick double tap must not also complete a just-started ticket.
      const remaining = 500 - (performance.now() - tapped)
      if (!started && remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining))
      setSaving(false)
    }
  }

  const urgency = urgencyLevel(remaining)
  const held = !paper && waiting.length > 0
  // The delay of a ticket that waits belongs to the other stations: it says so, without the colours that call for action here.
  const look = urgency && !held ? urgencyLook[urgency] : undefined
  const last = !paper && station !== packingStation && lastStation(order) === station
  const state = held ? foodWaitingText(order, clock, stationName) || "Aguardando outras estações"
    : station === packingStation ? started ? "Embalando" : "Disponível para embalar" : started ? "Em preparo" : "Na fila"
  const ticket = (named ? stationName(station) + " " : "") + "#" + order.number
  const headerInset = look ? "-mx-[15px] -mt-[15px] px-[15px] py-3 max-[540px]:-mx-[13px] max-[540px]:-mt-[13px] short:-mx-[13px] short:-mt-[13px]" : ""
  return <article aria-busy={saving} data-urgency={urgency ?? undefined} data-blocked={held || undefined} className={`${card} self-start border-t-[5px] data-moved:[&_button]:pointer-events-none max-[540px]:p-3.5 short:p-3.5 ${supervisor ? "text-[1.07rem]" : "text-[1.25rem]"} ${look?.edge ?? (held ? "border-dashed border-t-[#59665a]" : "border-t-[#59665a]")}`}>
    <header className={`mb-2.5 flex items-center justify-between gap-3 ${headerInset} ${look?.head ?? ""}`}>
      <Typography variant="h2" className={supervisor ? "text-[1.28rem]" : "text-[1.9rem]"}>{ticket}{!!order.revision && " · Revisado " + order.revision}</Typography>
      <strong className={`text-right text-[1.1rem] ${look?.time ?? ""}`}>
        {urgency ? deadlineText(remaining) : `Prazo ${due}`}
      </strong>
    </header>
    {last && <p className="mb-2 rounded bg-[#e5f4e9] px-2.5 py-1.5 text-base font-bold text-ok">Última estação · Libera o pedido</p>}
    <div className="flex flex-wrap justify-between gap-x-3 text-base text-muted">
      <b className={!paper && !held && station === packingStation && !started ? "text-ok" : ""}>{paper ? "" : state}</b>
      <span>Há {elapsedMinutes(order.createdAt, clock)} min</span>
    </div>
    <OrderNote notes={order.notes} kitchen />
    <ul className="mt-3 border-0 border-t border-dashed border-rule p-0 py-3.5">
      {!lines.length && <li>Conferir alteração · sem novos itens para preparar.</li>}
      {lines.map(line => <TicketLine key={line.id} line={line} station={station} demo={order.id.startsWith("demo-")} kitchen pinned={pinned} />)}
    </ul>
    <ThermalPrint order={order} station={station} />
    {error?.status === task.status && <p className="text-danger" role="alert">{error.text}</p>}
    {!readOnly && <Button ref={action} variant="contained" color={started ? "success" : "primary"} disabled={!online || saving || waiting.length > 0}
      className="mt-3.5 min-h-[60px] flex-col text-[1.1rem] font-bold" onClick={advance}>
      {waiting.length ? `Aguarda ${waiting.join(", ")}` : saving ? "Salvando…" : started ? "Marcar como pronto" : "Iniciar preparo"}
      {!waiting.length && <span className="text-base leading-tight">{ticket}</span>}
    </Button>}
  </article>
})

export default function KitchenDisplay({ notices, screen, orders, stockVersion }: {
  screen: ScreenStations
  orders: RestaurantOrder[]
  /** Reloads the ingredient list when availability or summary picks change on any screen. */
  stockVersion?: number
  notices: ReactNode
}) {
  const { shownOn, screenName } = useStations()
  // The same list while the screen shows the same stations, so its tickets are drawn again only when they change.
  const chosen = shownOn(screen).join("\n"), stations = useMemo(() => chosen.split("\n"), [chosen])
  const several = stations.length > 1
  const title = screenName(screen)
  const { online, clock, connection, demo, retry, paper, seenAt } = useLive()
  // One ticket per station, by deadline. A ticket that still waits for other stations goes last.
  const queue = useMemo(() => kitchenQueue(orders).filter(ticket => stations.includes(ticket.station)), [orders, stations])
  const { tickets, area } = useSteadyQueue(queue)
  const loads = useMemo(() => stationLoads(orders, stations, clock), [orders, stations, clock])
  const ingredients = useIngredientList(online, stockVersion)
  const pinned = useMemo(() => new Map(stations.map(station => [station, pinnedFor(ingredients.list, station)])), [stations, ingredients.list])
  const sound = useOrderSound({ screen: "kds", initial: true,
    tickets: tickets.filter(ticket => !ticket.blocked).map(({ order, station }) => station + ":" + order.id) })
  return <main className="min-h-dvh bg-kitchen px-[clamp(12px,2vw,32px)] pb-6">
    <header className="sticky top-0 z-[1] flex flex-wrap items-center gap-x-5 gap-y-2 border-b-2 border-current bg-kitchen py-3 max-[540px]:static [@media(max-height:520px)]:static">
      {/* The first tap also turns the sound on and narrows its button, so the "?" stays away from it. */}
      <div className="mr-auto flex min-w-0 items-center gap-3">
        <div className="min-w-0">
          <small className="text-xs font-bold tracking-[.09em]">PRIMOS · {demo ? "DEMONSTRAÇÃO" : "COZINHA"}</small>
          <Typography variant="h1" className="leading-[1.1] [overflow-wrap:anywhere]">{title}</Typography>
        </div>
        <HelpMenuButton place="kitchen" icon />
      </div>
      <div className="max-[540px]:order-3 max-[540px]:w-full"><Connection state={connection} /></div>
      <ProductionButton online={online} sign />
      <LossButton online={online} sign />
      <SoundButton sound={sound} />
      <FullscreenButton />
    </header>
    {!online && <Notice severity="error" action={<Button onClick={retry}>Reconectar agora</Button>}>Fila pausada{!!seenAt && " · Dados das " + new Date(seenAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}. Reconectando…</Notice>}
    <LoadSummary loads={loads} paper={paper} brief className="text-base max-[540px]:gap-x-3 max-[540px]:text-[.93rem]" />
    {notices}
    <KitchenIngredients orders={orders} station={several ? stations : stations[0]} online={online} ingredients={ingredients} canEdit large />
    <section {...area} className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] gap-4" aria-label={`Fila de ${title} por prazo`}>
      {tickets.map(({ order, station }) => <Ticket key={order.id + ":" + station} order={order} station={station} named={several}
        clock={clock} online={online} paper={paper} pinned={pinned.get(station)} />)}
      {!tickets.length && <Empty>{online ? several ? "Nenhum pedido pendente nestas estações." : "Nenhum pedido pendente nesta estação." : "Fila indisponível"}</Empty>}
    </section>
  </main>
}
