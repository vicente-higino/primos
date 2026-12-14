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

function elapsedMinutes(date: string): number {
  return Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / 60_000))
}

function timeUntil(date: string): number {
  return Math.ceil((new Date(date).getTime() - Date.now()) / 60_000)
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
  disabled,
}: {
  order: RestaurantOrder
  station: StationFilter
  onAdvance: (id: string) => void
  onUpdateStation: (id: string, station: Station, status: StationTaskStatus) => void
  disabled: boolean
}) {
  const minutes = elapsedMinutes(order.createdAt)
  const remaining = timeUntil(order.promisedAt)
  const late = remaining < 0 && order.status !== "ready"
  const lines = station === "Todas" ? order.lines : order.lines.filter((line) => line.stations.includes(station))

  return (
    <article className={`order-card ${late ? "is-late" : ""}`}>
      <div className="order-card-top">
        <div>
          <div className="order-number">#{order.number}</div>
          <div className="order-customer">{order.customer}</div>
        </div>
        <span className={`source-pill source-${order.source.toLowerCase().replace(" ", "-")}`}>
          <span className="source-dot" />{sourceLabels[order.source]}
        </span>
      </div>

      <div className="order-meta">
        <span>{order.orderType === "Dine in" ? "Consumo no local" : order.orderType === "Pickup" ? "Retirada" : "Entrega"}</span>
        <span className={`status-pill status-${order.status}`}>{statusLabels[order.status]}</span>
      </div>

      <div className="ticket-lines">
        {lines.map((line) => (
          <div className="ticket-line" key={line.id}>
            <span className="line-quantity">{line.quantity}×</span>
            <span className="line-name">{line.name}{line.notes && <small>{line.notes}</small>}</span>
          </div>
        ))}
      </div>

      <div className="ticket-stations">
        {order.stationTasks.map((task) => (
          <span className={`station-tag task-${task.status} ${station === task.station ? "station-tag-active" : ""}`} key={task.station}>
            {task.station}<small>{taskStatusLabels[task.status]}</small>
          </span>
        ))}
      </div>

      <div className="order-card-bottom">
        <div className={`time-readout ${late ? "time-late" : ""}`}>
          <span className="clock-icon">◷</span>
          {order.status === "ready" ? `Pronto há ${minutes} min` : late ? `${Math.abs(remaining)} min atrasado` : `${minutes} min · ${remaining} min restantes`}
        </div>
        {station !== "Todas" && (() => {
          const task = order.stationTasks.find((item) => item.station === station)
          if (!task) return null
          const waitingStations = station === "Packing"
            ? order.stationTasks.filter((item) => item.station !== "Packing" && item.status !== "ready").map((item) => item.station)
            : []
          const blocked = waitingStations.length > 0
          const nextTaskStatus: StationTaskStatus = task.status === "pending" ? "preparing" : "ready"
          return task.status === "ready"
            ? <span className="ticket-action-done">Estação concluída ✓</span>
            : <button disabled={disabled || blocked} className={`advance-button advance-primary ${blocked ? "advance-waiting" : ""}`} onClick={() => onUpdateStation(order.id, station, nextTaskStatus)}>
              {blocked ? "Aguardando preparo" : task.status === "pending" ? "Iniciar estação" : "Marcar estação pronta"} <span aria-hidden="true">→</span>
            </button>
        })()}
        {station === "Todas" && order.status !== "completed" && (
          order.status === "ready"
            ? <button disabled={disabled} className="advance-button advance-primary" onClick={() => onAdvance(order.id)}>Finalizar pedido <span aria-hidden="true">→</span></button>
            : <span className="station-progress-label">{order.stationTasks.filter((task) => task.status === "ready").length}/{order.stationTasks.length} estações prontas</span>
        )}
      </div>
      <div className="progress-track"><span className={`progress-fill progress-${order.status}`} /></div>
    </article>
  )
}

function DevicePairing({ onPaired }: { onPaired: () => void }) {
  const [deviceName, setDeviceName] = useState("Cozinha 1")
  const [pairingCode, setPairingCode] = useState("")
  const [serverOnline, setServerOnline] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    let stopped = false
    const checkServer = async () => {
      try {
        await getServerHealth()
        if (!stopped) setServerOnline(true)
      } catch {
        if (!stopped) setServerOnline(false)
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
        <div className="pairing-brand"><div className="brand-mark">P<span>.</span></div><div><strong>PRIMOS</strong><small>OPERAÇÃO LOCAL</small></div></div>
        <div className="pairing-icon">⌘</div>
        <div className="eyebrow">ACESSO AO RESTAURANTE</div>
        <h1>Parear dispositivo</h1>
        <p className="pairing-description">Conecte esta tela ao servidor local para acessar a fila de pedidos.</p>
        <div className={`pairing-server ${serverOnline ? "pairing-server-online" : ""}`}><span className={`online-indicator ${serverOnline ? "" : "offline-indicator"}`} />{serverOnline ? "Servidor local encontrado" : "Aguardando servidor local"}</div>
        <form onSubmit={submitPairing}>
          <label className="field-label">Identificação desta tela<input value={deviceName} maxLength={60} onChange={(event) => setDeviceName(event.target.value)} placeholder="Ex.: Caixa, Cozinha 1" /></label>
          <label className="field-label">Código exibido no servidor<input className="pairing-code-input" value={pairingCode} onChange={(event) => setPairingCode(event.target.value.replace(/\D/g, "").slice(0, 8))} inputMode="numeric" autoComplete="one-time-code" placeholder="00000000" /></label>
          {error && <p className="pairing-error" role="alert">{error}</p>}
          <button className="add-order-button pairing-submit" type="submit" disabled={!serverOnline || pairingCode.length !== 8 || !deviceName.trim() || saving}>{saving ? "Conectando…" : "Conectar dispositivo"}<span>→</span></button>
        </form>
        <div className="pairing-help">No computador do servidor, copie o código de pareamento mostrado no terminal. Um novo código é gerado sempre que o servidor reinicia.</div>
      </section>
      <div className="pairing-footer"><span className="online-indicator"/>Conexão protegida por pareamento local</div>
    </main>
  )
}

function App() {
  const [orders, setOrders] = useState<RestaurantOrder[]>([])
  const [isPaired, setIsPaired] = useState(hasDeviceToken)
  const [apiState, setApiState] = useState<"connecting" | "online" | "offline">("connecting")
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
  const [clock, setClock] = useState(Date.now())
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

  const activeOrders = useMemo(() => orders.filter((order) => order.status !== "completed"), [orders, clock])
  const visibleOrders = useMemo(() => {
    const filtered = activeOrders.filter((order) => stationFilter === "Todas" || order.stationTasks.some((task) => task.station === stationFilter && task.status !== "ready"))
    return filtered.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
  }, [activeOrders, stationFilter])
  const lateCount = activeOrders.filter((order) => timeUntil(order.promisedAt) < 0 && order.status !== "ready").length
  const preparingCount = activeOrders.filter((order) => order.status === "preparing").length
  const readyCount = activeOrders.filter((order) => order.status === "ready").length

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
    if (!lines.length) return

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
      <aside className="sidebar">
        <div className="brand-lockup">
          <div className="brand-mark">P<span>.</span></div>
          <div><strong>PRIMOS</strong><small>OPERAÇÃO</small></div>
        </div>
        <div className="restaurant-switcher"><span className="restaurant-avatar">P</span><span><strong>Restaurante Primos</strong><small>Unidade principal</small></span><span className="chevron">⌄</span></div>
        <div className="nav-caption">RESTAURANTE</div>
        <nav className="main-nav" aria-label="Navegação principal">
          <button className={`nav-item ${activeView === "orders" ? "nav-active" : ""}`} onClick={() => setActiveView("orders")}><span className="nav-icon">▦</span>Pedidos<span className="nav-count">{activeOrders.length}</span></button>
          <button className={`nav-item ${activeView === "kitchen" ? "nav-active" : ""}`} onClick={() => setActiveView("kitchen")}><span className="nav-icon">◫</span>Cozinha</button>
          <button className="nav-item nav-disabled" title="Disponível em uma próxima etapa"><span className="nav-icon">▤</span>Caixa<span className="soon-label">depois</span></button>
          <button className="nav-item nav-disabled" title="Disponível em uma próxima etapa"><span className="nav-icon">◉</span>Estoque<span className="soon-label">depois</span></button>
        </nav>
        <div className="sidebar-bottom">
          <div className="system-status"><span className={`online-indicator ${apiState === "offline" ? "offline-indicator" : ""}`}/><span><strong>{apiState === "online" ? "Servidor local" : apiState === "connecting" ? "Conectando" : "Servidor offline"}</strong><small>{apiState === "online" ? "SQLite conectado" : "Banco local"}</small></span>{apiState === "online" && <span className="status-check">✓</span>}</div>
          <div className="profile-row"><div className="profile-avatar">VH</div><span><strong>Equipe Primos</strong><small>Gerenciador</small></span><button aria-label="Opções do perfil">···</button></div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumbs"><span>Restaurante</span><b>/</b><strong>{activeView === "orders" ? "Pedidos" : "Cozinha"}</strong></div>
          <div className="topbar-actions"><div className="service-status"><span className={`online-indicator ${apiState === "offline" ? "offline-indicator" : ""}`}/>{apiState === "online" ? "API local conectada" : apiState === "connecting" ? "Conectando…" : "API local desconectada"}</div><span className="topbar-divider"/><span className="today-date">{new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "numeric", month: "short" }).format(new Date())}</span><button className="icon-button" aria-label="Notificações">♧<i/></button></div>
        </header>

        <div className="page-content">
          <section className="page-heading">
            <div><div className="eyebrow">{new Intl.DateTimeFormat("pt-BR", { weekday: "long" }).format(new Date()).toUpperCase()} · SERVIÇO DE HOJE</div><h1>{activeView === "orders" ? "Pedidos" : "Painel da cozinha"}<span className="live-badge"><i/> AO VIVO</span></h1><p>Acompanhe os pedidos e mantenha cada estação no ritmo.</p></div>
            <div className="heading-actions"><button className="text-button" disabled={apiState !== "online"} onClick={resetDemo}>Restaurar demonstração</button><button className="add-order-button" disabled={apiState !== "online"} onClick={() => setShowNewOrder(true)}><span>＋</span> Novo pedido</button></div>
          </section>

          {apiError && <div className="api-alert" role="alert"><span>!</span><p>{apiError}</p><button onClick={() => setRefreshKey((current) => current + 1)}>Tentar novamente</button></div>}

          <section className="summary-grid" aria-label="Resumo dos pedidos">
            <div className="summary-card"><div className="summary-label">PEDIDOS ATIVOS <span className="summary-icon icon-orders">▦</span></div><div className="summary-value">{activeOrders.length}<small> pedidos</small></div><div className="summary-foot"><span className="summary-dot dot-neutral"/>Entraram hoje</div></div>
            <div className="summary-card"><div className="summary-label">EM PREPARO <span className="summary-icon icon-preparing">◷</span></div><div className="summary-value">{preparingCount}<small> pedidos</small></div><div className="summary-foot"><span className="summary-dot dot-blue"/>Nas estações</div></div>
            <div className="summary-card"><div className="summary-label">PRONTOS <span className="summary-icon icon-ready">✓</span></div><div className="summary-value">{readyCount}<small> aguardando</small></div><div className="summary-foot"><span className="summary-dot dot-green"/>Retirada ou entrega</div></div>
            <div className={`summary-card ${lateCount ? "summary-alert" : ""}`}><div className="summary-label">FORA DO PRAZO <span className="summary-icon icon-late">!</span></div><div className="summary-value">{lateCount}<small> pedidos</small></div><div className="summary-foot"><span className={`summary-dot ${lateCount ? "dot-red" : "dot-green"}`}/>{lateCount ? "Precisam de atenção" : "Tudo no prazo"}</div></div>
          </section>

          <section className="board-section">
            <div className="board-header">
              <div><h2>{activeView === "orders" ? "Fila de pedidos" : stationFilter === "Todas" ? "Todas as estações" : `Estação · ${stationFilter}`}</h2><p>Os pedidos mais antigos aparecem primeiro.</p></div>
              <div className="board-tools"><div className="filter-select-wrap"><span>⌖</span><select aria-label="Filtrar por estação" value={stationFilter} onChange={(event) => setStationFilter(event.target.value as StationFilter)}><option value="Todas">Todas as estações</option>{stations.map((station) => <option value={station} key={station}>{station}</option>)}</select><span className="select-chevron">⌄</span></div><button className="view-toggle" onClick={() => setActiveView(activeView === "orders" ? "kitchen" : "orders")}><span>▤</span>{activeView === "orders" ? "Visão cozinha" : "Visão pedidos"}</button><button className="more-button" aria-label="Mais opções">···</button></div>
            </div>
            <div className="station-tabs"><button className={stationFilter === "Todas" ? "station-tab active-tab" : "station-tab"} onClick={() => setStationFilter("Todas")}>Todas <span>{activeOrders.length}</span></button>{stations.map((station) => { const count = activeOrders.filter((order) => order.stationTasks.some((task) => task.station === station && task.status !== "ready")).length; return <button className={stationFilter === station ? "station-tab active-tab" : "station-tab"} key={station} onClick={() => setStationFilter(station)}>{station} <span>{count}</span></button> })}</div>
            <div className="order-grid">
              {visibleOrders.map((order) => <OrderCard key={order.id} order={order} station={stationFilter} onAdvance={advanceOrder} onUpdateStation={updateStation} disabled={apiState !== "online"} />)}
              {!visibleOrders.length && <div className="empty-state"><span>{apiState === "connecting" ? "◷" : "✓"}</span><strong>{apiState === "connecting" ? "Carregando pedidos" : "Fila limpa"}</strong><p>{apiState === "connecting" ? "Buscando os pedidos no servidor local." : "Nenhum pedido aguardando nesta visualização."}</p></div>}
            </div>
          </section>

          <footer className="page-footer"><span><span className={`online-indicator ${apiState === "offline" ? "offline-indicator" : ""}`}/>{apiState === "online" ? "Dados salvos no servidor local" : apiState === "connecting" ? "Conectando ao servidor local" : "Servidor local indisponível"}</span><button disabled={apiState !== "online"} onClick={resetDemo}>Reiniciar dados de demonstração</button><span>Protótipo local · v0.2</span></footer>
        </div>
      </main>

      {showNewOrder && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !savingOrder) setShowNewOrder(false) }}><form className="new-order-modal" onSubmit={createOrder}>
        <div className="modal-heading"><div><div className="eyebrow">ENTRADA MANUAL</div><h2>Adicionar pedido</h2><p>O pedido entra na fila da cozinha assim que for salvo.</p></div><button type="button" className="modal-close" aria-label="Fechar" onClick={() => setShowNewOrder(false)}>×</button></div>
        <label className="field-label">Nome ou identificação<input autoFocus value={customer} onChange={(event) => setCustomer(event.target.value)} placeholder="Ex.: Mesa 4 ou Ana Souza" /></label>
        <div className="form-row"><label className="field-label">Canal<select value={source} onChange={(event) => setSource(event.target.value as OrderSource)}><option value="Counter">Balcão</option><option value="Kiosk">Totem</option><option value="WhatsApp">WhatsApp</option><option value="iFood">iFood</option><option value="Phone">Telefone</option></select></label><label className="field-label">Tipo<select value={orderType} onChange={(event) => setOrderType(event.target.value as RestaurantOrder["orderType"])}><option value="Dine in">Consumo no local</option><option value="Pickup">Retirada</option><option value="Delivery">Entrega</option></select></label></div>
        <div className="menu-picker-heading"><span className="field-label">Itens do pedido</span><small>Selecione os itens</small></div>
        <div className="menu-picker">{menuItems.map((item) => <div className="menu-picker-item" key={item.name}><div className="menu-item-info"><strong>{item.name}</strong><small>{money(item.price)} · {item.stations.filter((s) => s !== "Packing").join(" + ")}</small></div><div className="quantity-control"><button type="button" aria-label={`Remover ${item.name}`} onClick={() => updateQuantity(item.name, -1)}>−</button><span>{quantities[item.name] ?? 0}</span><button type="button" aria-label={`Adicionar ${item.name}`} onClick={() => updateQuantity(item.name, 1)}>＋</button></div></div>)}</div>
        {apiError && <p className="modal-error" role="alert">{apiError}</p>}
        <div className="modal-total"><span>Total estimado</span><strong>{money(menuItems.reduce((sum, item) => sum + item.price * (quantities[item.name] ?? 0), 0))}</strong></div>
        <div className="modal-actions"><button type="button" className="cancel-button" disabled={savingOrder} onClick={() => setShowNewOrder(false)}>Cancelar</button><button type="submit" className="add-order-button" disabled={savingOrder || !Object.values(quantities).some((quantity) => quantity > 0)}>{savingOrder ? "Salvando…" : "Adicionar à fila"} <span>→</span></button></div>
      </form></div>}
    </div>
  )
}

export default App
