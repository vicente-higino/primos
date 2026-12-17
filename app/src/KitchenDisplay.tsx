import FullscreenButton from "./FullscreenButton"
import { dependencies } from "./kitchen"
import { Demand, TicketLine } from "./Ingredients"
import { useState, type ReactNode } from "react"
import { updateStationTask } from "./api"
import type { RestaurantOrder, Station } from "./domain"
import { elapsedMinutes, stationNames, timeUntil } from "./ticketLabels"
import "./KitchenDisplay.css"

type Screen = {
  station: Station
  clock: number
  online: boolean
}

export function Ticket({ order, station, clock, online, supervisor }: Screen & { order: RestaurantOrder; supervisor?: boolean }) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(false)
  const task = order.stationTasks.find(item => item.station === station)
  if (!task || task.status === "ready") return null
  const started = task.status === "preparing"
  const waiting = dependencies(order, station).map(name => stationNames[name])
  const remaining = timeUntil(order.promisedAt, clock)
  const due = new Date(order.promisedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })

  async function advance() {
    if (saving || !online || waiting.length) return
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

  return <article aria-busy={saving} className={`ticket kds-ticket ${remaining < 0 ? "overdue" : ""}`}>
    <header>
      <h2>{supervisor && stationNames[station] + " "}#{order.number}{!!order.revision && " · Revisado " + order.revision}</h2>
      <strong className={remaining < 0 ? "late" : ""}>
        {remaining < 0 ? `${-remaining} min de atraso` : remaining === 0 ? "Prazo agora" : `Prazo ${due}`}
      </strong>
    </header>
    <div className="kds-meta">
      <b>{waiting.length ? "Aguardando" : started ? "Em preparo" : "Na fila"}</b>
      <span>Há {elapsedMinutes(order.createdAt, clock)} min</span>
    </div>
    <ul>
      {order.lines.filter(line => line.stations.includes(station)).map(line => <TicketLine key={line.id} line={line} station={station} demo={order.id.startsWith("demo-")} />)}
    </ul>
    {error && <p className="late" role="alert">Não foi possível atualizar. Confira a fila e tente novamente.</p>}
    <button disabled={!online || saving || waiting.length > 0} className={started ? "finish" : "primary"}
      onClick={advance}>
      {waiting.length ? `Aguarda ${waiting.join(", ")}` : saving ? "Salvando…" : started ? "Marcar como pronto" : "Iniciar preparo"}
    </button>
  </article>
}

export default function KitchenDisplay({ notices, station, orders, clock, online, connection, demo, retry }: Screen & {
  orders: RestaurantOrder[]
  notices: ReactNode
  connection: ReactNode
  demo: boolean
  retry: () => void
}) {
  const late = orders.filter(order => timeUntil(order.promisedAt, clock) < 0).length
  const started = orders.filter(order => order.stationTasks.some(task =>
    task.station === station && task.status === "preparing")).length
  return <main className="kds">
    <header className="kds-bar">
      <div>
        <small>PRIMOS · {demo ? "DEMONSTRAÇÃO" : "COZINHA"}</small>
        <h1>{stationNames[station]}</h1>
      </div>
      {connection}
      <FullscreenButton />
    </header>
    {!online && <div className="alert" role="alert">
      Fila pausada. Reconectando… <button onClick={retry}>Reconectar agora</button>
    </div>}
    <div className="summary">
      <b>{orders.length} na fila</b>
      <span>{started} em preparo</span>
      {late > 0 && <strong className="late">{late} fora do prazo</strong>}
    </div>
    {notices}
    <Demand orders={orders} station={station} />
    <section className="tickets" aria-label={`Fila de ${stationNames[station]} por prazo`}>
      {orders.map(order => <Ticket key={order.id} order={order} station={station} clock={clock} online={online} />)}
      {!orders.length && <p role="status" className="empty">{online ? "Nenhum pedido pendente nesta estação." : "Fila indisponível"}</p>}
    </section>
  </main>
}
