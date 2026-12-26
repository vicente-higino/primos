import { HelpMenuButton } from "./help/Help"
import ThermalPrint from "./ThermalPrint"
import FullscreenButton from "./FullscreenButton"
import { dependencies, kitchenLines } from "./kitchen"
import { OrderNote, TicketLine } from "./Ingredients"
import KitchenIngredients from "./KitchenIngredients"
import { SoundButton, useOrderSound } from "./orderSound"
import { pinnedFor, useIngredientList } from "./queuePicks"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { updateStationTask } from "./api"
import type { RestaurantOrder, Station } from "./domain"
import { deadlineCounts, elapsedMinutes, timeUntil, urgencyLevel } from "./ticketLabels"
import { useStations } from "./useStations"
import type { ScreenStations } from "./stations"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { Connection, Notice } from "./Shell"
import { useLive } from "./live"
import { LossButton } from "./KitchenLoss"
import { ProductionButton } from "./ProduceForm"
import { Empty, Summary } from "./ui"
import { card } from "./styles"

export function Ticket({ order, station, clock, online, supervisor, named = supervisor, readOnly = false, pinned }: {
  station: Station; clock: number; online: boolean
  order: RestaurantOrder; supervisor?: boolean; readOnly?: boolean
  /** Shows the station's name, where tickets of several stations share the screen. */
  named?: boolean
  /** Ingredients this station checked for its queue summary; their totals show on each line. */
  pinned?: Set<string>
}) {
  const { stationName } = useStations()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(false)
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
    setError(false)
    try {
      await updateStationTask(order.id, station, started ? "ready" : "preparing", order.revision)
    } catch {
      setError(true)
    } finally {
      // A quick double tap must not also complete a just-started ticket.
      const remaining = 500 - (performance.now() - tapped)
      if (!started && remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining))
      setSaving(false)
    }
  }

  const urgency = urgencyLevel(remaining)
  const borderColors = urgency === "late"
    ? "border-x-[#cc543d] border-b-[#cc543d] border-t-accent"
    : urgency === "warning"
      ? "border-x-[#c47e08] border-b-[#c47e08] border-t-warning"
      : "border-t-[#59665a]"
  const headerBg = urgency === "late" ? "bg-[#fff0ea]" : urgency === "warning" ? "bg-[#fffae8]" : ""
  const headerInset = urgency ? "-mx-[15px] -mt-[15px] px-[15px] py-3 max-[540px]:-mx-[13px] max-[540px]:-mt-[13px] short:-mx-[13px] short:-mt-[13px]" : ""
  const timeColor = urgency === "late" ? "text-danger" : urgency === "warning" ? "text-warning" : ""
  return <article aria-busy={saving} className={`${card} border-t-[5px] max-[540px]:p-3.5 short:p-3.5 ${supervisor ? "text-[1.07rem]" : "text-[1.25rem]"} ${borderColors}`}>
    <header className={`mb-2.5 flex items-center justify-between gap-3 ${headerInset} ${headerBg}`}>
      <Typography variant="h2" className={supervisor ? "text-[1.28rem]" : "text-[1.9rem]"}>{named && stationName(station) + " "}#{order.number}{!!order.revision && " · Revisado " + order.revision}</Typography>
      <strong className={`text-right text-base ${timeColor}`}>
        {remaining < 0 ? `${-remaining} min de atraso` : remaining === 0 ? "Prazo agora" : urgency === "warning" ? `Prazo em ${remaining} min` : `Prazo ${due}`}
      </strong>
    </header>
    <div className="flex flex-wrap justify-between gap-3 text-base text-muted">
      <b>{waiting.length ? "Aguardando" : started ? "Em preparo" : "Na fila"}</b>
      <span>Há {elapsedMinutes(order.createdAt, clock)} min</span>
    </div>
    <OrderNote notes={order.notes} kitchen />
    <ul className="mt-3 mb-auto border-0 border-t border-dashed border-rule p-0 py-3.5">
      {!lines.length && <li>Conferir alteração · sem novos itens para preparar.</li>}
      {lines.map(line => <TicketLine key={line.id} line={line} station={station} demo={order.id.startsWith("demo-")} kitchen pinned={pinned} />)}
    </ul>
    <ThermalPrint order={order} station={station} />
    {error && <p className="text-danger" role="alert">Não foi possível atualizar. Confira a fila e tente novamente.</p>}
    {!readOnly && <Button ref={action} variant="contained" color={started ? "success" : "primary"} disabled={!online || saving || waiting.length > 0}
      className="mt-3.5 min-h-[60px] text-[1.1rem] font-bold" onClick={advance}>
      {waiting.length ? `Aguarda ${waiting.join(", ")}` : saving ? "Salvando…" : started ? "Marcar como pronto" : "Iniciar preparo"}
    </Button>}
  </article>
}

export default function KitchenDisplay({ notices, screen, orders, stockVersion }: {
  screen: ScreenStations
  orders: RestaurantOrder[]
  /** Reloads the ingredient list when availability or summary picks change on any screen. */
  stockVersion?: number
  notices: ReactNode
}) {
  const { shownOn, screenName } = useStations()
  const stations = shownOn(screen)
  const several = stations.length > 1
  const title = screenName(screen)
  const { online, clock, connection, demo, retry } = useLive()
  // One ticket per station, by deadline. Orders arrive in that order. Beside other stations, a ticket that still waits for them goes last.
  const tickets = orders.flatMap(order => stations.flatMap(station => {
    const task = order.stationTasks.find(item => item.station === station)
    return task && task.status !== "ready" ? [{ order, station, status: task.status, blocked: dependencies(order, station).length > 0 }] : []
  }))
  if (several) tickets.sort((a, b) => Number(a.blocked) - Number(b.blocked))
  const { late, atRisk } = deadlineCounts(tickets.map(ticket => ticket.order), clock)
  const started = tickets.filter(ticket => ticket.status === "preparing").length
  const ingredients = useIngredientList(online, stockVersion)
  const pinned = new Map(stations.map(station => [station, pinnedFor(ingredients.list, station)]))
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
    {!online && <Notice severity="error" action={<Button onClick={retry}>Reconectar agora</Button>}>Fila pausada. Reconectando…</Notice>}
    <Summary className="text-base max-[540px]:gap-x-3 max-[540px]:text-[.93rem]">
      <b>{tickets.length} na fila</b>
      <span>{started} em preparo</span>
      {atRisk > 0 && <span className="text-warning">{atRisk} em risco</span>}
      {late > 0 && <strong className="text-danger">{late} fora do prazo</strong>}
    </Summary>
    {notices}
    <KitchenIngredients orders={orders} station={several ? stations : stations[0]} online={online} ingredients={ingredients} canEdit large />
    <section className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] gap-4" aria-label={`Fila de ${title} por prazo`}>
      {tickets.map(({ order, station }) => <Ticket key={order.id + ":" + station} order={order} station={station} named={several}
        clock={clock} online={online} pinned={pinned.get(station)} />)}
      {!tickets.length && <Empty>{online ? several ? "Nenhum pedido pendente nestas estações." : "Nenhum pedido pendente nesta estação." : "Fila indisponível"}</Empty>}
    </section>
  </main>
}
