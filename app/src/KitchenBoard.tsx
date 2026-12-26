import { HelpButton } from "./help/Help"
import { useLive } from "./live"
import { useState } from "react"
import type { RestaurantOrder, Station } from "./domain"
import KitchenIngredients from "./KitchenIngredients"
import { LossButton } from "./KitchenLoss"
import { ProductionButton } from "./ProduceForm"
import { pinnedFor, useIngredientList } from "./queuePicks"
import { kitchenQueue } from "./kitchen"
import { Ticket } from "./KitchenDisplay"
import { SoundButton, useOrderSound } from "./orderSound"
import { deadlineCounts } from "./ticketLabels"
import { Notice } from "./Shell"
import { useStations } from "./useStations"
import { Empty, FilterButton, FilterGroup, PageHeading, Summary } from "./ui"

export default function KitchenBoard({ orders, canAdvance, canMark = false, canProduce = false, canWaste = false, stockVersion }: {
  orders: RestaurantOrder[]  /** Reloads the ingredient list when availability or summary picks change on any screen. */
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
  const [chosen, setStation] = useState<Station>()
  // A station archived meanwhile falls back to the full queue.
  const station = chosen && stations.includes(chosen) ? chosen : undefined
  const queue = kitchenQueue(orders)
  const visible = queue.filter(task => !station || task.station === station)
  const sound = useOrderSound({ screen: "kitchen", initial: false, tickets: queue.filter(task => !task.blocked).map(task => task.station + ":" + task.order.id),
    heard: ticket => !station || ticket.startsWith(station + ":") })
  const workload = stations.map(name => {
    const tasks = queue.filter(task => task.station === name)
    return { name, total: tasks.length, available: tasks.filter(task => !task.blocked).length }
  })
  const peak = Math.max(...workload.map(item => item.available))
  const busiest = workload.filter(item => item.available === peak)
  const { late, atRisk } = deadlineCounts(visible.map(task => task.order), clock)
  const blocked = visible.filter(task => task.blocked).length
  const started = visible.filter(task => task.status === "preparing").length
  const selected = [...new Set(visible.map(task => task.order))]
  const ingredients = useIngredientList(online, stockVersion)
  const pinned = new Map(stations.map(name => [name, pinnedFor(ingredients.list, name)]))
  return <>
    <PageHeading title="Cozinha" help={<HelpButton place="kitchen" />}>
      {peak > 1 && busiest.length < stations.length && <strong>Maior carga disponível · {busiest.map(item => stationName(item.name)).join(", ")} ({peak})</strong>}
      {canProduce && <ProductionButton online={online} />}
      {canWaste && <LossButton online={online} />}
      <SoundButton sound={sound} />
    </PageHeading>
    {paper && <Notice severity="info">Cozinha só com comandas. O Pronto fica em Pedidos e Entregas.</Notice>}
    <FilterGroup label="Filtrar por estação" className="max-[540px]:grid max-[540px]:grid-cols-2">
      {[undefined, ...stations].map((name, index) => <FilterButton key={name ?? "all"} pressed={station === name}
        count={name ? workload.find(item => item.name === name)?.total : queue.length} onClick={() => setStation(name)}
        className={`min-h-[52px] flex-auto max-[540px]:px-1 max-[540px]:py-2 max-[540px]:[overflow-wrap:anywhere] ${index === 0 ? "max-[540px]:col-span-full" : ""}`}>
        {name ? stationName(name) : "Todas"}
      </FilterButton>)}
    </FilterGroup>
    <Summary>
      <span>{visible.length - blocked - started} na fila</span>
      <span>{started} em preparo</span>
      {blocked > 0 && <span>{blocked} aguardando outras estações</span>}
      {atRisk > 0 && <span className="text-warning">{atRisk} em risco</span>}
      {late > 0 && <strong className="text-danger">{late} fora do prazo</strong>}
    </Summary>
    <KitchenIngredients key={"ingredients:" + (station ?? "all")} orders={selected} station={station} online={online} ingredients={ingredients} canEdit={canMark} />
    <section className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,335px),1fr))] gap-4 text-[1.16rem]" aria-label="Tarefas por prazo">
      {visible.map(({ order, station }) => <Ticket key={order.id + ":" + station} order={order}
        station={station} clock={clock} online={online} supervisor readOnly={!canAdvance || paper} pinned={pinned.get(station)} />)}
      {!visible.length && <Empty>{online ? "Nenhuma tarefa pendente." : "Fila indisponível"}</Empty>}
    </section>
  </>
}
