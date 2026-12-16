import { useEffect, useMemo, useRef, useState } from "react"
import type { FormEvent } from "react"
import { advanceOrder as advanceOrderRequest, ApiError, clearDeviceToken, createOrder as createOrderRequest, getOrders, getServerHealth, hasDeviceToken, pairDevice, resetDemoOrders, updateStationTask as updateStationRequest } from "./api"
import { menuItems, stations } from "./domain"
import type { NewRestaurantOrder, OrderSource, OrderStatus, RestaurantOrder, Station, StationTaskStatus } from "./domain"
import "./App.css"

type StationFilter = "Todas" | Station

const statusLabels: Record<OrderStatus, string> = {
  new: "Novo pedido",
  preparing: "Em preparo",
  ready: "Pronto",
  completed: "Concluído",
}

const sourceLabels: Record<OrderSource, string> = {
  Counter: "Balcão",
  WhatsApp: "WhatsApp",
  iFood: "iFood",
  Kiosk: "Totem",
  Phone: "Telefone",
}

function elapsedMinutes(date: string, clock: number): number {
  return Math.max(0, Math.floor((clock - new Date(date).getTime()) / 60_000))
}

function timeUntil(date: string, clock: number): number {
  return Math.ceil((new Date(date).getTime() - clock) / 60_000)
}

function money(value: number): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value)
}

function createLocalId(): string {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `order-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

function nextStatus(status: OrderStatus): OrderStatus {
  if (status === "new") return "preparing"
  if (status === "preparing") return "ready"
  return "completed"
}

const taskStatusLabels: Record<StationTaskStatus, string> = { pending: "Aguardando", preparing: "Em preparo", ready: "Concluída" }

const menuLabels = new Map([
  ["Smash burger", "Smash burger"],
  ["Chicken sandwich", "Sanduíche de frango"],
  ["Fries", "Batata frita"],
  ["House lemonade", "Limonada da casa"],
  ["Cheeseburger combo", "Combo de cheeseburger"],
])

function menuLabel(name: string) {
  return menuLabels.get(name) ?? name
}

function OrderCard({
  order,
  station,
  onAdvance,
  onUpdateStation,
  clock,
  disabled,
}: {
  order: RestaurantOrder
  station: StationFilter
  onAdvance: (id: string) => void
  onUpdateStation: (id: string, station: Station, status: StationTaskStatus) => void
  clock: number
  disabled: boolean
}) {
  const demo = order.id.startsWith("demo-")
  const minutes = elapsedMinutes(order.createdAt, clock)
  const remaining = timeUntil(order.promisedAt, clock)
  const late = remaining < 0 && order.status !== "ready"
  const lines = station === "Todas" ? order.lines : order.lines.filter((line) => line.stations.includes(station))

  const task = order.stationTasks.find(item => item.station === station)
  const waiting = station === "Packing" ? order.stationTasks
    .filter(item => item.station !== "Packing" && item.status !== "ready")
    .map(item => stationNames[item.station]) : []
  const next = task?.status === "pending" ? "preparing" : "ready"

  return (
    <article className={late ? "ticket overdue" : "ticket"}>
      <header>
        <h2>#{order.number}</h2>
        <strong className={late ? "late" : order.status}>
          {order.status === "ready" ? "Pronto" : late ? `${-remaining} min de atraso` : remaining === 0 ? "Prazo agora" : `${remaining === 1 ? "Falta" : "Faltam"} ${remaining} min`}
        </strong>
      </header>
      <strong>{demo && order.customer === "Walk-in" ? "Balcão" : demo ? order.customer.replace(/^Table /, "Mesa ") : order.customer}</strong>
      <div className="meta">
        {sourceLabels[order.source]} · {order.orderType === "Dine in" ? "No local" : order.orderType === "Pickup" ? "Retirada" : "Entrega"}
      </div>
      <ul>
        {lines.map(line => <li key={line.id}>
          <b>{line.quantity}×</b>
          <div>{menuLabel(line.name)}{line.notes && <strong className="note">{demo && line.notes === "No onion" ? "Sem cebola" : line.notes}</strong>}</div>
        </li>)}
      </ul>
      <div className="tasks">
        {order.stationTasks.map(item => <div key={item.station} className={item.status}>
          {stationNames[item.station]} <span>{taskStatusLabels[item.status]}</span>
        </div>)}
      </div>
      <div className="timing">
        <b>{order.status === "ready" ? money(order.total) : statusLabels[order.status]}</b> <span>Recebido há {minutes} min</span>
      </div>
      {station !== "Todas" && task && task.status !== "ready" && (
        <button className="primary" disabled={disabled || waiting.length > 0}
          onClick={() => onUpdateStation(order.id, station, next)}>
          {waiting.length ? `Aguarda ${waiting.join(", ")}` : next === "preparing" ? "Iniciar preparo" : "Marcar como pronto"}
        </button>
      )}
      {station === "Todas" && order.status === "ready" &&
        <button className="primary" disabled={disabled} onClick={() => onAdvance(order.id)}>Finalizar pedido</button>}
    </article>
  )
}

const stationNames: Record<Station, string> = {
  Grill: "Chapa", Fryer: "Fritura", Drinks: "Bebidas", Packing: "Embalagem",
}
const stationOptions: StationFilter[] = ["Todas", ...stations]
type ConnectionState = "connecting" | "online" | "offline"

function Brand() {
  return <strong className="brand">PRIMOS<span>.</span></strong>
}

function Connection({ state }: { state: ConnectionState }) {
  return <span className={`connection ${state}`} role="status">
    {state === "online" ? "Servidor conectado" : state === "connecting" ? "Conectando…" : "Servidor indisponível"}
  </span>
}

function DevicePairing({ onPaired }: { onPaired: () => void }) {
  const [deviceName, setDeviceName] = useState("Cozinha 1")
  const [pairingCode, setPairingCode] = useState("")
  const [connection, setConnection] = useState<ConnectionState>("connecting")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    let stopped = false
    const checkServer = async () => {
      try {
        await getServerHealth()
        if (!stopped) setConnection("online")
      } catch {
        if (!stopped) setConnection("offline")
      }
    }
    void checkServer()
    const interval = window.setInterval(() => void checkServer(), 5_000)
    return () => {
      stopped = true
      window.clearInterval(interval)
    }
  }, [])

  async function submitPairing(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setError("")
    try {
      await pairDevice(pairingCode, deviceName)
      onPaired()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível parear o dispositivo.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="pairing-screen">
      <section className="pairing-card">
        <header><Brand /><Connection state={connection} /></header>
        <h1>Conectar esta tela</h1>
        <p>Digite o código de oito dígitos que aparece no terminal do servidor do restaurante.</p>
        <form onSubmit={submitPairing}>
          <label className="field-label">Identificação desta tela<input value={deviceName} maxLength={60} onChange={(event) => setDeviceName(event.target.value)} placeholder="Ex.: Caixa, Cozinha 1" /></label>
          <label className="field-label">Código de pareamento<input className="pairing-code-input" value={pairingCode} onChange={(event) => setPairingCode(event.target.value.replace(/\D/g, "").slice(0, 8))} inputMode="numeric" autoComplete="one-time-code" required minLength={8} /></label>
          {error && <p className="pairing-error" role="alert">{error}</p>}
          <button className="primary pairing-submit" type="submit" disabled={connection !== "online" || pairingCode.length !== 8 || !deviceName.trim() || saving}>{saving ? "Conectando…" : "Conectar dispositivo"}</button>
        </form>
        <small>O código muda quando o servidor reinicia.</small>
      </section>
    </main>
  )
}

function openDialog(dialog: HTMLDialogElement | null) {
  dialog?.showModal()
  return () => dialog?.close()
}

function App() {
  const [orders, setOrders] = useState<RestaurantOrder[]>([])
  const [demo, setDemo] = useState(false)
  const [isPaired, setIsPaired] = useState(hasDeviceToken)
  const [apiState, setApiState] = useState<ConnectionState>("connecting")
  const [apiError, setApiError] = useState("")
  const [refreshKey, setRefreshKey] = useState(0)
  const [savingOrder, setSavingOrder] = useState(false)
  const [activeView, setActiveView] = useState<"orders" | "kitchen">("orders")
  const [stationFilter, setStationFilter] = useState<StationFilter>("Todas")
  const [showNewOrder, setShowNewOrder] = useState(false)
  const [customer, setCustomer] = useState("")
  const [source, setSource] = useState<OrderSource>("Counter")
  const [orderType, setOrderType] = useState<RestaurantOrder["orderType"]>("Dine in")
  const [quantities, setQuantities] = useState<Record<string, number>>({})
  const [clock, setClock] = useState(Date.now)
  const dataRevision = useRef(0)

  useEffect(() => {
    if (!isPaired) return
    let stopped = false
    const refresh = async () => {
      const startedAtRevision = dataRevision.current
      try {
        const latest = await getOrders()
        if (!stopped && startedAtRevision === dataRevision.current) {
          setOrders(latest)
          setApiState("online")
          setApiError("")
        }
      } catch (error) {
        if (!stopped) {
          if (error instanceof ApiError && error.status === 401) {
            clearDeviceToken()
            setIsPaired(false)
            return
          }
          setApiState("offline")
          setApiError("Não foi possível conectar ao servidor local. Os pedidos não podem ser alterados enquanto ele estiver indisponível.")
        }
      }
    }
    void getServerHealth().then(health => { if (!stopped) setDemo(health.demo) }).catch(() => {
      if (!stopped) setDemo(false)
    })
    void refresh()
    const interval = window.setInterval(() => void refresh(), 5_000)
    return () => {
      stopped = true
      window.clearInterval(interval)
    }
  }, [isPaired, refreshKey])
  useEffect(() => {
    const interval = window.setInterval(() => setClock(Date.now()), 30_000)
    return () => window.clearInterval(interval)
  }, [])

  const activeOrders = useMemo(() => orders.filter((order) => order.status !== "completed"), [orders])
  const visibleOrders = useMemo(() => {
    const filtered = activeOrders.filter((order) => stationFilter === "Todas" || order.stationTasks.some((task) => task.station === stationFilter && task.status !== "ready"))
    return filtered.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
  }, [activeOrders, stationFilter])
  const lateCount = visibleOrders.filter((order) => timeUntil(order.promisedAt, clock) < 0 && order.status !== "ready").length
  const preparingCount = visibleOrders.filter((order) => order.status === "preparing").length
  const readyCount = visibleOrders.filter((order) => order.status === "ready").length

  if (!isPaired) return <DevicePairing onPaired={() => { setIsPaired(true); setRefreshKey((current) => current + 1) }} />

  async function advanceOrder(id: string) {
    const current = orders.find((order) => order.id === id)
    if (!current) return
    try {
      const updated = await advanceOrderRequest(id, nextStatus(current.status))
      dataRevision.current += 1
      setOrders((all) => all.map((order) => order.id === id ? updated : order))
      setApiError("")
    } catch (error) {
      setApiError(error instanceof Error ? error.message : "Não foi possível atualizar o pedido.")
    }
  }

  async function updateStation(id: string, station: Station, status: StationTaskStatus) {
    try {
      const updated = await updateStationRequest(id, station, status)
      dataRevision.current += 1
      setOrders((all) => all.map((order) => order.id === id ? updated : order))
      setApiError("")
    } catch (error) {
      setApiError(error instanceof Error ? error.message : "Não foi possível atualizar a estação.")
    }
  }

  function updateQuantity(itemName: string, amount: number) {
    setQuantities((current) => ({ ...current, [itemName]: Math.max(0, (current[itemName] ?? 0) + amount) }))
  }

  async function createOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const lines = menuItems.flatMap((item) => {
      const quantity = quantities[item.name] ?? 0
      return quantity ? [{ id: createLocalId(), name: item.name, quantity, stations: item.stations }] : []
    })
    if (savingOrder || apiState !== "online" || !lines.length) return

    const now = new Date()
    const order: NewRestaurantOrder = {
      id: createLocalId(),
      source,
      customer: customer.trim() || (orderType === "Dine in" ? "Mesa sem identificação" : "Cliente"),
      orderType,
      lines,
      status: "new",
      createdAt: now.toISOString(),
      promisedAt: new Date(now.getTime() + 20 * 60_000).toISOString(),
      total: lines.reduce((sum, line) => sum + line.quantity * (menuItems.find((item) => item.name === line.name)?.price ?? 0), 0),
    }
    setSavingOrder(true)
    try {
      const saved = await createOrderRequest(order)
      dataRevision.current += 1
      setOrders((current) => [saved, ...current])
      setShowNewOrder(false)
      setCustomer("")
      setQuantities({})
      setActiveView("orders")
      setStationFilter("Todas")
      setApiError("")
    } catch (error) {
      setApiError(error instanceof Error ? error.message : "Não foi possível salvar o pedido.")
    } finally {
      setSavingOrder(false)
    }
  }

  async function resetDemo() {
    if (!window.confirm("Os pedidos atuais serão substituídos pelos pedidos de demonstração. Continuar?")) return
    try {
      const demo = await resetDemoOrders()
      dataRevision.current += 1
      setOrders(demo)
      setStationFilter("Todas")
      setApiError("")
    } catch (error) {
      setApiError(error instanceof Error ? error.message : "Não foi possível restaurar a demonstração.")
    }
  }

  return (
    <div className="app-shell">
      <header className="bar">
        <Brand />
        <nav aria-label="Visualização">
          <button aria-pressed={activeView === "orders"} onClick={() => { setActiveView("orders"); setStationFilter("Todas") }}>Pedidos</button>
          <button aria-pressed={activeView === "kitchen"} onClick={() => setActiveView("kitchen")}>Cozinha</button>
        </nav>
        <Connection state={apiState} />
      </header>
      <main className="queue">
        <div className="heading">
          <h1>{activeView === "orders" ? "Fila de pedidos" : "Cozinha"}</h1>
          <button className="primary" disabled={apiState !== "online"} onClick={() => setShowNewOrder(true)}>Novo pedido</button>
        </div>
        {apiError && <div className="alert" role="alert">{apiError}
          <button onClick={() => setRefreshKey(key => key + 1)}>Tentar novamente</button>
        </div>}
        <div className="stations" role="group" aria-label="Filtrar por estação">
          {stationOptions.map(name => {
            const count = name === "Todas" ? activeOrders.length : activeOrders.filter(order =>
              order.stationTasks.some(task => task.station === name && task.status !== "ready")).length
            return <button key={name} aria-pressed={stationFilter === name} onClick={() => setStationFilter(name)}>
              {name === "Todas" ? "Todas" : stationNames[name]} <b>{count}</b>
            </button>
          })}
        </div>
        <div className="summary">
          <span>{visibleOrders.length} na fila</span>
          <span>{preparingCount} em preparo</span>
          <span>{readyCount} {readyCount === 1 ? "pronto" : "prontos"}</span>
          {lateCount > 0 && <strong className="late">{lateCount} fora do prazo</strong>}
        </div>
        <section className={activeView === "orders" ? "tickets" : "tickets kitchen"} aria-label="Pedidos da fila">
          {visibleOrders.map(order => <OrderCard key={order.id} order={order} station={stationFilter}
            onAdvance={advanceOrder} onUpdateStation={updateStation} disabled={apiState !== "online"} clock={clock} />)}
          {!visibleOrders.length && <p className="empty" role="status">
            {apiState === "connecting" ? "Carregando pedidos…" : apiState === "offline" ? "Fila indisponível" : "Nenhum pedido pendente nesta fila."}
          </p>}
        </section>
        <footer>Protótipo local {demo && <button disabled={apiState !== "online"} onClick={resetDemo}>Restaurar pedidos de demonstração</button>}</footer>
      </main>

      {showNewOrder && <dialog ref={openDialog} aria-labelledby="new-title" onCancel={event => {
        if (savingOrder) event.preventDefault()
        else setShowNewOrder(false)
      }}><form className="new-order-modal" onSubmit={createOrder}>
        <div className="modal-heading"><h2 id="new-title">Novo pedido</h2><button disabled={savingOrder} type="button" className="modal-close" aria-label="Fechar" onClick={() => setShowNewOrder(false)}>×</button></div>
        <label className="field-label">Nome ou identificação<input autoFocus value={customer} onChange={(event) => setCustomer(event.target.value)} placeholder="Ex.: Mesa 4 ou Ana Souza" /></label>
        <div className="form-row"><label className="field-label">Canal<select value={source} onChange={(event) => setSource(event.target.value as OrderSource)}><option value="Counter">Balcão</option><option value="Kiosk">Totem</option><option value="WhatsApp">WhatsApp</option><option value="iFood">iFood</option><option value="Phone">Telefone</option></select></label><label className="field-label">Tipo<select value={orderType} onChange={(event) => setOrderType(event.target.value as RestaurantOrder["orderType"])}><option value="Dine in">Consumo no local</option><option value="Pickup">Retirada</option><option value="Delivery">Entrega</option></select></label></div>
        <div className="menu-picker-heading"><span className="field-label">Itens do pedido</span></div>
        <div className="menu-picker">{menuItems.map((item) => <div className="menu-picker-item" key={menuLabel(item.name)}><div className="menu-item-info"><strong>{menuLabel(item.name)}</strong><small>{money(item.price)} · {item.stations.filter((s) => s !== "Packing").map(s => stationNames[s]).join(" + ")}</small></div><div className="quantity-control"><button type="button" aria-label={`Remover ${menuLabel(item.name)}`} onClick={() => updateQuantity(item.name, -1)}>−</button><span>{quantities[item.name] ?? 0}</span><button type="button" aria-label={`Adicionar ${menuLabel(item.name)}`} onClick={() => updateQuantity(item.name, 1)}>＋</button></div></div>)}</div>
        {apiError && <p className="modal-error" role="alert">{apiError}</p>}
        <div className="modal-total"><span>Total estimado</span><strong>{money(menuItems.reduce((sum, item) => sum + item.price * (quantities[item.name] ?? 0), 0))}</strong></div>
        <div className="modal-actions"><button type="button" className="cancel-button" disabled={savingOrder} onClick={() => setShowNewOrder(false)}>Cancelar</button><button type="submit" className="primary" disabled={apiState !== "online" || savingOrder || !Object.values(quantities).some((quantity) => quantity > 0)}>{savingOrder ? "Salvando…" : "Adicionar à fila"} </button></div>
      </form></dialog>}
    </div>
  )
}

export default App
