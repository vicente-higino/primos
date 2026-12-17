import { useState } from "react"
import { stations, type RestaurantOrder, type Station } from "./domain"
import { Demand } from "./Ingredients"
import { kitchenQueue } from "./kitchen"
import { Ticket } from "./KitchenDisplay"
import { stationNames, timeUntil } from "./ticketLabels"

export default function KitchenBoard({ orders, online, clock }: {
  orders: RestaurantOrder[]; online: boolean; clock: number
}) {
  const [station, setStation] = useState<Station>()
  const queue = kitchenQueue(orders)
  const visible = queue.filter(task => !station || task.station === station)
  const workload = stations.map(name => {
    const tasks = queue.filter(task => task.station === name)
    return { name, total: tasks.length, available: tasks.filter(task => !task.blocked).length }
  })
  const peak = Math.max(...workload.map(item => item.available))
  const busiest = workload.filter(item => item.available === peak)
  const late = visible.filter(task => timeUntil(task.order.promisedAt, clock) < 0).length
  const blocked = visible.filter(task => task.blocked).length
  const started = visible.filter(task => task.status === "preparing").length
  const selected = [...new Set(visible.map(task => task.order))]
  return <>
    <div className="heading">
      <h1>Cozinha</h1>
      {peak > 1 && busiest.length < stations.length && <strong>Maior carga disponível · {busiest.map(item => stationNames[item.name]).join(", ")} ({peak})</strong>}
    </div>
    <div className="stations kitchen-filters" role="group" aria-label="Filtrar por estação">
      <button aria-pressed={!station} onClick={() => setStation(undefined)}>Todas <b>{queue.length}</b></button>
      {workload.map(({ name, total }) => <button key={name} aria-pressed={station === name} onClick={() => setStation(name)}>
        {stationNames[name]} <b>{total}</b>
      </button>)}
    </div>
    <div className="summary">
      <span>{visible.length - blocked - started} na fila</span>
      <span>{started} em preparo</span>
      {blocked > 0 && <span>{blocked} aguardando outras estações</span>}
      {late > 0 && <strong className="late">{late} fora do prazo</strong>}
    </div>
    <Demand key={station ?? "all"} orders={selected} station={station} />
    <section className="tickets kitchen" aria-label="Tarefas por prazo">
      {visible.map(({ order, station }) => <Ticket key={order.id + ":" + station} order={order}
        station={station} clock={clock} online={online} supervisor />)}
      {!visible.length && <p className="empty" role="status">{online ? "Nenhuma tarefa pendente." : "Fila indisponível"}</p>}
    </section>
  </>
}
