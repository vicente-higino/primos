import MenuManager from "./MenuManager"
import type { Menu } from "./catalog"
import { Demand, TicketLine } from "./Ingredients"
import { useEffect, useMemo, useState } from "react"
import type { FormEvent } from "react"
import { advanceOrder as advanceOrderRequest, clearDeviceToken, createOrder as createOrderRequest, watchOrders, getServerHealth, hasDeviceToken, pairDevice, resetDemoOrders, updateStationTask as updateStationRequest } from "./api"
import { MenuPicker } from "./MenuPicker"
import { available, draftTotal, previewLine, type Draft } from "./recipes"
import { stations } from "./domain"
import type { NewRestaurantOrder, OrderSource, OrderStatus, RestaurantOrder, Station, StationTaskStatus } from "./domain"
import { elapsedMinutes, timeUntil, stationNames } from "./ticketLabels"
import "./App.css"
import KitchenDisplay from "./KitchenDisplay"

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
        {lines.map(line => <TicketLine key={line.id} line={line} demo={demo} station={station === "Todas" ? undefined : station} />)}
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
  const [station, setStation] = useState<Station | null>(null)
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
      await pairDevice(pairingCode, deviceName, station)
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
          <label className="field-label">Função desta tela
            <select value={station ?? ""} onChange={event => setStation(stations.find(item => item === event.target.value) ?? null)}>
              <option value="">Painel geral de pedidos</option>
              {stations.map(item => <option key={item} value={item}>KDS · {stationNames[item]}</option>)}
            </select>
          </label>
          {station && <small>Esta tela ficará vinculada à estação {stationNames[station]} até um novo pareamento.</small>}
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
  const [assigned, setAssigned] = useState<Station | null | undefined>(undefined)
  const [orders, setOrders] = useState<RestaurantOrder[]>([])
  const [demo, setDemo] = useState(false)
  const [isPaired, setIsPaired] = useState(hasDeviceToken)
  const [apiState, setApiState] = useState<ConnectionState>("connecting")
  const [apiError, setApiError] = useState("")
  const [refreshKey, setRefreshKey] = useState(0)
  const [savingOrder, setSavingOrder] = useState(false)
  const [activeView, setActiveView] = useState<"orders" | "kitchen" | "menu">("orders")
  const [stationFilter, setStationFilter] = useState<StationFilter>("Todas")
  const [showNewOrder, setShowNewOrder] = useState(false)
  const [customer, setCustomer] = useState("")
  const [source, setSource] = useState<OrderSource>("Counter")
  const [orderType, setOrderType] = useState<RestaurantOrder["orderType"]>("Dine in")
  const [menu, setMenu] = useState<Menu | null>(null)
  const [cartMenu, setCartMenu] = useState<Menu | null>(null)
  const [draft, setDraft] = useState<Draft[]>([])
  const [clock, setClock] = useState(Date.now)
  useEffect(() => {
    if (!isPaired) return
    let stopped = false
    void getServerHealth().then(health => { if (!stopped) setDemo(health.demo) }).catch(() => {
      if (!stopped) setDemo(false)
    })
    const unsubscribe = watchOrders(
      (latest, station, published) => {
        setMenu(published)
        setAssigned(station)
        setOrders(latest)
        setApiState("online")
        setApiError("")
      },
      () => {
        setApiState("offline")
        setApiError("Conexão interrompida. Tentando reconectar ao servidor local…")
      },
      () => {
        clearDeviceToken()
        setMenu(null)
        setDraft([])
        setCartMenu(null)
        setShowNewOrder(false)
        setAssigned(undefined)
        setOrders([])
        setApiState("connecting")
        setIsPaired(false)
      },
    )
    return () => {
      stopped = true
      unsubscribe()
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

  if (assigned === undefined) return <main className="pairing-screen">
    <div role="status">{apiState === "offline" ? apiError : "Carregando a fila…"}
      {apiState === "offline" && <button onClick={() => setRefreshKey(key => key + 1)}>Reconectar</button>}
    </div>
  </main>

  if (assigned) return <KitchenDisplay station={assigned} orders={orders} clock={clock}
    demo={demo} online={apiState === "online"} connection={<Connection state={apiState} />}
    retry={() => setRefreshKey(key => key + 1)} />

  async function advanceOrder(id: string) {
    const current = orders.find((order) => order.id === id)
    if (!current) return
    try {
      await advanceOrderRequest(id, nextStatus(current.status))
      setApiError("")
    } catch (error) {
      setApiError(error instanceof Error ? error.message : "Não foi possível atualizar o pedido.")
    }
  }

  async function updateStation(id: string, station: Station, status: StationTaskStatus) {
    try {
      await updateStationRequest(id, station, status)
      setApiError("")
    } catch (error) {
      setApiError(error instanceof Error ? error.message : "Não foi possível atualizar a estação.")
    }
  }

  if (!menu) return <main role="status">Carregando cardápio…</main>
  const stale = cartMenu !== null && cartMenu.version !== menu.version
  const catalog = (cartMenu ?? menu).items
  const items = catalog.filter(item => available(item, catalog))
    .map(item => ({ ...item, base: item.prices[source] ?? item.base }))
  const incomplete = draft.some(line => previewLine(line, items).missing.length > 0)

  function reviewCart(latest: Menu) {
    const updated: Draft[] = []
    for (const line of draft) {
      const item = latest.items.find(i => i.id === line.productId && available(i, latest.items))
      if (!item) {
        setApiError("Retire o item indisponível antes de atualizar: " + line.name)
        return
      }
      try {
        previewLine(line, latest.items)
      } catch {
        setApiError("As opções mudaram. Retire e adicione novamente o item " + line.name)
        return
      }
      updated.push({ ...line, name: item.name })
    }
    setDraft(updated)
    setCartMenu(latest)
    setApiError("")
  }

  async function createOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!menu || stale) return
    const lines = draft.map(line => ({
      ...line, stations: previewLine(line, items).stations,
    }))
    if (incomplete || savingOrder || apiState !== "online" || !lines.length) return

    const now = new Date()
    const order: NewRestaurantOrder = {
      id: createLocalId(),
      menuVersion: menu.version,
      source,
      customer: customer.trim() || (orderType === "Dine in" ? "Mesa sem identificação" : "Cliente"),
      orderType,
      lines,
      status: "new",
      createdAt: now.toISOString(),
      promisedAt: new Date(now.getTime() + 20 * 60_000).toISOString(),
      total: draftTotal(draft, items),
    }
    setSavingOrder(true)
    try {
      await createOrderRequest(order)
      setShowNewOrder(false)
      setCustomer("")
      setDraft([])
      setCartMenu(null)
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
      await resetDemoOrders()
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
          {menu.canEdit && <button aria-pressed={activeView === "menu"} onClick={() => setActiveView("menu")}>Cardápio</button>}
        </nav>
        <Connection state={apiState} />
      </header>
      {activeView === "menu" && menu.canEdit ? <MenuManager menu={menu} online={apiState === "online"} /> : <main className="queue">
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
        <Demand orders={visibleOrders} station={stationFilter === "Todas" ? undefined : stationFilter} />
        <section className={activeView === "orders" ? "tickets" : "tickets kitchen"} aria-label="Pedidos da fila">
          {visibleOrders.map(order => <OrderCard key={order.id} order={order} station={stationFilter}
            onAdvance={advanceOrder} onUpdateStation={updateStation} disabled={apiState !== "online"} clock={clock} />)}
          {!visibleOrders.length && <p className="empty" role="status">
            {apiState === "connecting" ? "Carregando pedidos…" : apiState === "offline" ? "Fila indisponível" : "Nenhum pedido pendente nesta fila."}
          </p>}
        </section>
        <footer>Protótipo local {demo && <button disabled={apiState !== "online"} onClick={resetDemo}>Restaurar pedidos de demonstração</button>}</footer>
      </main>}

      {showNewOrder && <dialog ref={openDialog} aria-labelledby="new-title" onCancel={event => {
        if (savingOrder) event.preventDefault()
        else setShowNewOrder(false)
      }}><form className="new-order-modal" onSubmit={createOrder}>
        <div className="modal-heading"><h2 id="new-title">Novo pedido</h2><button disabled={savingOrder} type="button" className="modal-close" aria-label="Fechar" onClick={() => setShowNewOrder(false)}>×</button></div>
        <label className="field-label">Nome ou identificação<input autoFocus value={customer} onChange={(event) => setCustomer(event.target.value)} placeholder="Ex.: Mesa 4 ou Ana Souza" /></label>
        <div className="form-row"><label className="field-label">Canal<select value={source} onChange={(event) => setSource(event.target.value as OrderSource)}><option value="Counter">Balcão</option><option value="Kiosk">Totem</option><option value="WhatsApp">WhatsApp</option><option value="iFood">iFood</option><option value="Phone">Telefone</option></select></label><label className="field-label">Tipo<select value={orderType} onChange={(event) => setOrderType(event.target.value as RestaurantOrder["orderType"])}><option value="Dine in">Consumo no local</option><option value="Pickup">Retirada</option><option value="Delivery">Entrega</option></select></label></div>
        {stale && <div className="alert" role="alert">O cardápio mudou. Atualize e confira o total antes de enviar.
          <button type="button" onClick={() => reviewCart(menu)}>Atualizar pedido</button>
        </div>}
        <MenuPicker key={(cartMenu ?? menu).version} menuItems={items} lines={draft} update={lines => {
          setDraft(lines)
          setCartMenu(lines.length ? cartMenu ?? menu : null)
        }} newId={createLocalId} />
        {apiError && <p className="modal-error" role="alert">{apiError}</p>}
        <div className="modal-total"><span>{incomplete ? "A partir de" : "Total"}</span><strong>{money(draftTotal(draft, items))}</strong></div>
        <div className="modal-actions"><button type="button" className="cancel-button" disabled={savingOrder} onClick={() => setShowNewOrder(false)}>Cancelar</button><button type="submit" className="primary" disabled={apiState !== "online" || savingOrder || stale || incomplete || !draft.length}>{savingOrder ? "Salvando…" : "Adicionar à fila"} </button></div>
      </form></dialog>}
    </div>
  )
}

export default App
