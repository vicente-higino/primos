import { HelpButton } from "./help/Help"
import { useLive } from "./live"
import { useEffect, useEffectEvent, useMemo, useState } from "react"
import type { RestaurantOrder, Station } from "./domain"
import KitchenIngredients from "./KitchenIngredients"
import { LossButton } from "./KitchenLoss"
import { ProductionButton } from "./ProduceForm"
import { pinnedFor, useIngredientList } from "./queuePicks"
import { kitchenQueue } from "./kitchen"
import { kitchenTotals, needsHelp, stationLoads } from "./kitchenFlow"
import { LoadSummary, useSteadyQueue } from "./KitchenSummary"
import { Ticket } from "./KitchenDisplay"
import { SoundButton, useOrderSound } from "./orderSound"
import { lateLabel, soonLabel } from "./ticketLabels"
import { Notice } from "./Shell"
import { useStations } from "./useStations"
import { Empty, FilterButton, FilterGroup, PageHeading, Summary } from "./ui"

export default function KitchenBoard({ orders, canAdvance, canMark = false, canProduce = false, canWaste = false, stockVersion, start, leave }: {
  orders: RestaurantOrder[]
  /** A station another screen asked for; `leave` forgets it, so the next visit starts with all of them. */
  start?: Station
  leave?: () => void
  /** Reloads the ingredient list when availability or summary picks change on any screen. */
  stockVersion?: number
  /** Without kitchen.advance the board is read-only. */
  canAdvance: boolean
  /** ingredients.availability: mark ingredients Esgotado from the kitchen. */
  canMark?: boolean
  /** stock.produce: record batches of what is made here. */
  canProduce?: boolean
  /** stock.waste: record what was lost. */
  canWaste?: boolean
}) {
  const { stations, stationName } = useStations()
  const { online, clock, paper } = useLive()
  const [chosen, setStation] = useState<Station | undefined>(start)
  const left = useEffectEvent(() => leave?.())
  useEffect(() => () => left(), [])
  // A station archived meanwhile falls back to the full queue.
  const station = chosen && stations.includes(chosen) ? chosen : undefined
  const queue = useMemo(() => kitchenQueue(orders), [orders])
  const chosenQueue = useMemo(() => station ? queue.filter(task => task.station === station) : queue, [queue, station])
  const { tickets: visible, area } = useSteadyQueue(chosenQueue, station)
  const sound = useOrderSound({ screen: "kitchen", initial: false, tickets: queue.filter(task => !task.blocked).map(task => task.station + ":" + task.order.id),
    heard: ticket => !station || ticket.startsWith(station + ":") })
  const loads = useMemo(() => stationLoads(orders, stations, clock), [orders, stations, clock])
  const totals = useMemo(() => kitchenTotals(orders, clock), [orders, clock])
  const help = paper ? undefined : needsHelp(loads)
  const selected = useMemo(() => [...new Set(chosenQueue.map(task => task.order))], [chosenQueue])
  const ingredients = useIngredientList(online, stockVersion)
  const pinned = useMemo(() => new Map(stations.map(name => [name, pinnedFor(ingredients.list, name)])), [stations, ingredients.list])
  return <>
    <PageHeading title="Cozinha" help={<HelpButton place="kitchen" />}>
      {help && <strong>Precisa de ajuda · {stationName(help)}</strong>}
      {canProduce && <ProductionButton online={online} />}
      {canWaste && <LossButton online={online} />}
      <SoundButton sound={sound} />
    </PageHeading>
    {paper && <Notice severity="info">Cozinha só com comandas. O Pronto fica em Pedidos e Entregas.</Notice>}
    <FilterGroup label="Filtrar por estação" className="max-[540px]:grid max-[540px]:grid-cols-2">
      {[undefined, ...stations].map((name, index) => {
        const load = loads.find(item => item.station === name)
        // On paper a ticket never leaves its station by itself, so only the order's own deadline counts.
        const late = paper ? 0 : load?.late ?? 0, soon = paper ? 0 : load?.soon ?? 0
        return <FilterButton key={name ?? "all"} pressed={station === name} onClick={() => setStation(name)}
          className={`group min-h-[52px] flex-auto flex-col gap-0 leading-tight max-[540px]:px-1 max-[540px]:py-2 max-[540px]:[overflow-wrap:anywhere] ${index === 0 ? "max-[540px]:col-span-full" : ""}`}>
          <span>{name ? stationName(name) : "Todas"}{" "}<b className="ml-0.5">{load ? load.waiting + load.preparing + (paper ? load.blocked : 0) : totals.active}</b></span>
          {late + soon > 0 && <small className={`font-bold group-aria-pressed:text-white ${late ? "text-danger" : "text-warning"}`}>{late ? lateLabel(late) : soonLabel(soon)}</small>}
        </FilterButton>
      })}
    </FilterGroup>
    {station ? <LoadSummary loads={loads.filter(load => load.station === station)} paper={paper} /> : <Summary>
      <b>{totals.active} {totals.active === 1 ? "pedido" : "pedidos"}</b>
      {!paper && <span>{totals.preparing} em preparo</span>}
      {!paper && totals.single > 0 && <span>{totals.single} {totals.single === 1 ? "aguarda" : "aguardam"} só uma estação</span>}
      {!paper && totals.packable > 0 && <span className="text-ok">{totals.packable} para embalar</span>}
      {totals.soon > 0 && <span className="text-warning">{soonLabel(totals.soon)}</span>}
      {totals.late > 0 && <strong className="text-danger">{lateLabel(totals.late)}</strong>}
    </Summary>}
    <KitchenIngredients key={"ingredients:" + (station ?? "all")} orders={selected} station={station} online={online} ingredients={ingredients} canEdit={canMark} />
    <section {...area} className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,335px),1fr))] gap-4 text-[1.16rem]" aria-label="Tarefas por prazo">
      {visible.map(({ order, station }) => <Ticket key={order.id + ":" + station} order={order}
        station={station} clock={clock} online={online} supervisor paper={paper} readOnly={!canAdvance || paper} pinned={pinned.get(station)} />)}
      {!visible.length && <Empty>{online ? "Nenhuma tarefa pendente." : "Fila indisponível"}</Empty>}
    </section>
  </>
}
