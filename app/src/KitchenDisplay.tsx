import { Demand, Modifiers } from "./Ingredients"
import { useEffect, useState, type ReactNode } from "react"
import { updateStationTask } from "./api"
import type { RestaurantOrder, Station } from "./domain"
import { elapsedMinutes, menuLabel, stationNames, timeUntil } from "./ticketLabels"
import "./KitchenDisplay.css"

type Screen = {
  station: Station
  clock: number
  online: boolean
}

function FullscreenButton() {
  const [full, setFull] = useState(Boolean(document.fullscreenElement))
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const sync = () => setFull(Boolean(document.fullscreenElement))
    document.addEventListener("fullscreenchange", sync)
    return () => document.removeEventListener("fullscreenchange", sync)
  }, [])
  if (!document.fullscreenEnabled) return null
  async function toggle() {
    try {
      if (full) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }
  return <>
    <button onClick={toggle}>{full ? "Sair da tela cheia" : "Tela cheia"}</button>
    {failed && <span role="alert">Tela cheia indisponível neste navegador.</span>}
  </>
}

function Ticket({ order, station, clock, online }: Screen & { order: RestaurantOrder }) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(false)
  const task = order.stationTasks.find(item => item.station === station)
  if (!task || task.status === "ready") return null
  const started = task.status === "preparing"
  const waiting = station === "Packing" ? order.stationTasks
    .filter(item => item.station !== station && item.status !== "ready")
    .map(item => stationNames[item.station]) : []
  const remaining = timeUntil(order.promisedAt, clock)
  const due = new Date(order.promisedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })

  async function advance() {
    setSaving(true)
    setError(false)
    try {
      await updateStationTask(order.id, station, started ? "ready" : "preparing")
    } catch {
      setError(true)
    } finally {
      setSaving(false)
    }
  }

  return <article className={`ticket kds-ticket ${remaining < 0 ? "overdue" : ""}`}>
    <header>
      <h2>#{order.number}</h2>
      <strong className={remaining < 0 ? "late" : ""}>
        {remaining < 0 ? `${-remaining} min de atraso` : remaining === 0 ? "Prazo agora" : `Prazo ${due}`}
      </strong>
    </header>
    <div className="kds-meta">
      <b>{waiting.length ? "Aguardando" : started ? "Em preparo" : "Na fila"}</b>
      <span>Há {elapsedMinutes(order.createdAt, clock)} min</span>
    </div>
    <ul>
      {order.lines.map(line => <li key={line.id}>
        <b>{line.quantity}×</b>
        <div>{menuLabel(line.name)}<Modifiers line={line} station={station} />
          {line.notes && <strong className="note">{order.id.startsWith("demo-") && line.notes === "No onion" ? "Sem cebola" : line.notes}</strong>}
        </div>
      </li>)}
    </ul>
    {error && <p className="late" role="alert">Não foi possível atualizar. Confira a fila e tente novamente.</p>}
    <button disabled={!online || saving || waiting.length > 0} className={started ? "finish" : "primary"}
      onClick={advance}>
      {waiting.length ? `Aguarda ${waiting.join(", ")}` : saving ? "Salvando…" : started ? "Marcar como pronto" : "Iniciar preparo"}
    </button>
  </article>
}

export default function KitchenDisplay({ station, orders, clock, online, connection, demo, retry }: Screen & {
  orders: RestaurantOrder[]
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
    <Demand orders={orders} station={station} />
    <section className="tickets" aria-label={`Fila de ${stationNames[station]} por prazo`}>
      {orders.map(order => <Ticket key={order.id} order={order} station={station} clock={clock} online={online} />)}
      {!orders.length && <p role="status" className="empty">{online ? "Nenhum pedido pendente nesta estação." : "Fila indisponível"}</p>}
    </section>
  </main>
}
