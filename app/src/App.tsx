import CustomerBook from "./CustomerBook"
import { OrderCorrection, type CorrectionAction, type Correct } from "./OrderCorrection"
import { nextLabel, rememberMode, sameAddress, savedAddress, type Customer, type Address } from "./customers"
import { PhoneMatch, RememberCustomer, SavedAddresses } from "./CustomerLink"
import usePhoneMatch from "./usePhoneMatch"
import { reviewOrder } from "./review"
import FullscreenButton from "./FullscreenButton"
import Kiosk from "./Kiosk"
import { terminals, terminalLabels, type Terminal } from "./terminals"
import DeliveryBoard from "./DeliveryBoard"
import { areaIssue, initialPlan } from "./areas"
import { locate } from "./areas"
import DeliveryFields from "./DeliveryFields"
import { arrivalTime, deliveryIssue, type DeliveryInput, type Courier } from "./delivery"
import { cents } from "./cash"
import StockBoard from "./StockBoard"
import ManagerPanel from "./ManagerPanel"
import CashBoard from "./CashBoard"
import type { Drawer } from "./cash"
import StaffLogin from "./StaffLogin"
import { permissions, type Employee } from "./staff"
import { canOpenManagement } from "./permissions"
import PinButton from "./PinDialog"
import MenuManager from "./MenuManager"
import type { Menu } from "./catalog"
import OrdersBoard from "./OrdersBoard"
import { money, stationNames, sourceLabels, typeLabels } from "./ticketLabels"
import KitchenBoard from "./KitchenBoard"
import { useEffect, useMemo, useRef, useState } from "react"
import type { FormEvent } from "react"
import { ApiError, type QueueNotice, logout, advanceOrder as advanceOrderRequest, clearDeviceToken, createOrder as createOrderRequest, watchOrders, getServerHealth, hasDeviceToken, pairDevice, resetDemoOrders } from "./api"
import { MenuPicker } from "./MenuPicker"
import { available, draftTotal, prepMinutes, previewLine, type Draft } from "./recipes"
import { stations } from "./domain"
import type { NewRestaurantOrder, OrderSource, RestaurantOrder, Station } from "./domain"
import Alert from "@mui/material/Alert"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { Brand, ChoiceGroup, Field, Modal, ScreenCard, SelectField } from "./ui"
import { actionLine, entryForm, reviewContent } from "./styles"
import { Connection, Notice, Operator, Page, PageFooter, TerminalTitle, TopBar, ViewNav, type ConnectionState, type NavItem } from "./Shell"
import KitchenDisplay from "./KitchenDisplay"

function createLocalId(): string {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `order-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}


function DevicePairing({ onPaired }: { onPaired: () => void }) {
  const [station, setStation] = useState<Station | Terminal | null>(null)
  const [deviceName, setDeviceName] = useState("Tela 1")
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

  return <ScreenCard header={<><Brand /><Connection state={connection} /></>}>
    <Typography variant="h1">Conectar esta tela</Typography>
    <p className="mt-2 mb-6 short:mb-3">Digite o código de oito dígitos que aparece no terminal do servidor do restaurante.</p>
    <form onSubmit={submitPairing} className="grid grid-cols-[minmax(0,1fr)] gap-[18px] short:gap-3">
      <Field label="Identificação desta tela" value={deviceName} placeholder="Ex.: Caixa, Cozinha 1"
        onChange={(event) => setDeviceName(event.target.value)} input={{ maxLength: 60 }} />
      <SelectField label="Função desta tela" value={station ?? ""}
        hint={station && "Esta tela ficará vinculada à função selecionada até um novo pareamento."}
        onChange={event => setStation([...stations, ...terminals].find(item => item === event.target.value) ?? null)}>
        <option value="">Painel geral de pedidos</option>
        <optgroup label="Atendimento">
          {terminals.map(item => <option key={item} value={item}>{terminalLabels[item]}</option>)}
        </optgroup>
        <optgroup label="Cozinha">
          {stations.map(item => <option key={item} value={item}>KDS · {stationNames[item]}</option>)}
        </optgroup>
      </SelectField>
      <Field label="Código de pareamento" autoComplete="one-time-code" required value={pairingCode}
        onChange={(event) => setPairingCode(event.target.value.replace(/\D/g, "").slice(0, 8))}
        input={{ inputMode: "numeric", enterKeyHint: "go", minLength: 8, className: "text-2xl tracking-[.22em]" }} />
      {error && <Alert severity="error">{error}</Alert>}
      <Button type="submit" variant="contained" color="primary"
        disabled={connection !== "online" || pairingCode.length !== 8 || !deviceName.trim() || saving}>
        {saving ? "Conectando…" : "Conectar dispositivo"}
      </Button>
    </form>
    <small className="mt-4 block text-muted">O código muda quando o servidor reinicia.</small>
  </ScreenCard>
}

// Most frequent first. Totem stays available on general screens for orders keyed in on behalf of the kiosk.
const channels = ["Counter", "Phone", "WhatsApp", "iFood", "Kiosk"] as const
const orderTypes = ["Dine in", "Pickup", "Delivery"] as const
const blankRemember = { on: true, label: "" }
const blankDelivery: DeliveryInput = {
  address: "", reference: "", phone: "", minutes: 45, fee: "0", collection: "prepaid", tendered: "",
}

function App() {
  const [plan, setPlan] = useState(initialPlan)
  const [delivery, setDelivery] = useState(blankDelivery)
  const [couriers, setCouriers] = useState<Courier[]>([])
  const [cash, setCash] = useState<Drawer | null>(null)
  const [selectedOrder, setSelectedOrder] = useState("")
  const [locked, setLocked] = useState(false)
  const [staff, setStaff] = useState<Employee | null>(null)
  const [terminal, setTerminal] = useState<Terminal | null>(null)
  const [assigned, setAssigned] = useState<Station | null | undefined>(undefined)
  const [lowStock,setLowStock] = useState(0)
  const [notices, setNotices] = useState<QueueNotice[]>([])
  const [change, setChange] = useState<{ order: RestaurantOrder; action: CorrectionAction }>()
  const [changedNumber, setChangedNumber] = useState("")
  const correct: Correct = (order, action) => { setChangedNumber(""); setChange({ order, action }) }
  useEffect(() => {
    if (!changedNumber) return
    const timer = window.setTimeout(() => setChangedNumber(""), 4500)
    return () => window.clearTimeout(timer)
  }, [changedNumber])
  const [orders, setOrders] = useState<RestaurantOrder[]>([])
  const [demo, setDemo] = useState(false)
  const [isPaired, setIsPaired] = useState(hasDeviceToken)
  const [apiState, setApiState] = useState<ConnectionState>("connecting")
  const [apiError, setApiError] = useState("")
  const [refreshKey, setRefreshKey] = useState(0)
  const [savingOrder, setSavingOrder] = useState(false)
  const [lastCreated, setLastCreated] = useState("")
  const [activeView, setActiveView] = useState<"orders" | "kitchen" | "cash" | "menu" | "manager" | "delivery" | "stock">("orders")
  const [showNewOrder, setShowNewOrder] = useState(false)
  const [book, setBook] = useState(false)
  const [profile, setProfile] = useState<Customer>()
  const [proposal, setProposal] = useState<{ previous: RestaurantOrder; customer?: Customer; address?: Address }>()
  const repeat = proposal?.previous
  const [customer, setCustomer] = useState("")
  const [remember, setRemember] = useState(blankRemember)
  const [source, setSource] = useState<OrderSource>("Counter")
  const [orderType, setOrderType] = useState<RestaurantOrder["orderType"]>("Dine in")
  const [menu, setMenu] = useState<Menu | null>(null)
  const [cartMenu, setCartMenu] = useState<Menu | null>(null)
  const [draft, setDraft] = useState<Draft[]>([])
  const submitting = useRef(false)
  const pendingId = useRef("")

  function confirmOrder(id: string) {
    if (pendingId.current !== id) return
    pendingId.current = ""
    setLastCreated(id)
    setShowNewOrder(false)
    setProfile(undefined)
    setProposal(undefined)
    setCustomer("")
    setRemember(blankRemember)
    setDelivery(blankDelivery)
    setDraft([])
    setCartMenu(null)
    setSelectedOrder(id)
    setActiveView(view => view === "cash" ? "cash" : "orders")
    setApiError("")
  }

  const [clock, setClock] = useState(Date.now)
  useEffect(() => {
    if (!isPaired) return
    let stopped = false
    void getServerHealth().then(health => { if (!stopped) setDemo(health.demo) }).catch(() => {
      if (!stopped) setDemo(false)
    })
    const unsubscribe = watchOrders(
      (latest, station, published, employee, drawer, drivers, mode, changes, low, latestPlan) => {
        setLowStock(low)
        setPlan(latestPlan ?? initialPlan)
        setNotices(changes)
        setTerminal(mode)
        setCouriers(drivers)
        setCash(drawer)
        setStaff(employee)
        setMenu(published)
        setAssigned(station)
        setOrders(latest)
        // The stream can confirm a committed sale even if its POST response was lost.
        if (pendingId.current && latest.some(order => order.id === pendingId.current)) {
          confirmOrder(pendingId.current)
        }
        setApiState("online")
        setApiError("")
      },
      () => {
        setApiState("offline")
        setApiError("Conexão interrompida. Tentando reconectar ao servidor local…")
      },
      () => setLocked(true),
      () => {
        pendingId.current = ""
        setTerminal(null)
        setActiveView("orders")
        setLastCreated("")
        setChange(undefined)
        setChangedNumber("")
        setSelectedOrder("")
        setProfile(undefined)
        setProposal(undefined)
        setBook(false)
        setCustomer("")
        setRemember(blankRemember)
        setDelivery(blankDelivery)
        setSource("Counter")
        setOrderType("Dine in")
        setStaff(null)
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
  const phoneMatch = usePhoneMatch(delivery.phone, showNewOrder && orderType === "Delivery" && !profile && apiState === "online")

  const activeOrders = useMemo(() => orders.filter((order) => !order.canceled && order.status !== "completed"), [orders])
  if (!isPaired) return <DevicePairing onPaired={() => { setIsPaired(true); setRefreshKey((current) => current + 1) }} />

  if (locked) return <StaffLogin />
  if (assigned === undefined) return <ScreenCard>
    <div role="status" className="flex flex-wrap items-center gap-3">{apiState === "offline" ? apiError : "Carregando a fila…"}
      {apiState === "offline" && <Button onClick={() => setRefreshKey(key => key + 1)}>Reconectar</Button>}
    </div>
  </ScreenCard>

  const updates = (deliveryOnly = false) => {
    const messages = notices.filter(n => !deliveryOnly || n.delivery).map(n => n.message)
    return messages.length > 0 && <Notice severity="info">Alterações recentes · {messages.join(" · ")}</Notice>
  }
  if (assigned) return <KitchenDisplay notices={updates()} station={assigned} orders={orders} clock={clock}
    demo={demo} online={apiState === "online"} connection={<Connection state={apiState} />}
    retry={() => setRefreshKey(key => key + 1)} stockVersion={menu?.stockVersion} />

  async function advanceOrder(id: string) {
    const current = orders.find((order) => order.id === id)
    if (current?.status !== "ready") return
    try {
      await advanceOrderRequest(id, "completed", current.revision)
      setApiError("")
    } catch (error) {
      setApiError(error instanceof Error ? error.message : "Não foi possível atualizar o pedido.")
    }
  }

  if (terminal === "Kiosk" && menu) return <Kiosk menu={menu} online={apiState === "online"} newId={createLocalId} />
  if (!staff) return <ScreenCard><p role="status">Carregando acesso…</p></ScreenCard>
  const access = permissions(staff)
  const cashier = access["cash.operate"] || access["cash.allShifts"]
  const operator = <Operator name={staff.login} role={staff.role.name} logout={logout}>
    {!terminal && (access["orders.cancel"] || access["orders.refund"]) && <PinButton />}
  </Operator>
  // Roles without the order queue get the customer-free kitchen board, or nothing to do on this screen.
  if (!access["orders.view"]) return <div>
    <TopBar><Brand /><Connection state={apiState} />{operator}</TopBar>
    <Page>
      {apiState !== "online" && <Notice severity="error">{apiError}</Notice>}
      {updates()}
      {access["kitchen.view"] ? <KitchenBoard orders={activeOrders} online={apiState === "online"} clock={clock} canAdvance={access["kitchen.advance"]} canMark={access["ingredients.availability"]} stockVersion={menu?.stockVersion} />
        : <Notice severity="info">Sua função não inclui telas de operação. Peça a um gerente para revisar as permissões em Gestão · Funções.</Notice>}
      <PageFooter />
    </Page>
  </div>
  if (!menu) return <ScreenCard><p role="status">Carregando cardápio…</p></ScreenCard>
  const counter = terminal === "Cashier"
  const dispatch = terminal === "Delivery"
  function startSale() {
    if (plan.version && delivery.areaVersion === undefined) setDelivery(locate(plan,delivery))
    if (!draft.length && !customer && !delivery.phone && !delivery.address) {
      setSource(dispatch ? "Phone" : "Counter")
      setOrderType(dispatch ? "Delivery" : "Dine in")
    }
    setShowNewOrder(true)
  }
  // Link a profile without losing payment details already entered. A saved address brings back its map pin.
  function linkCustomer(c: Customer, address?: Address) {
    const base = { ...delivery, phone: c.phone }
    const input = address ? { ...base, address: address.address, reference: address.reference, draft: undefined } : base
    const point = address ? address.point : delivery.point
    setDelivery(plan.version ? locate(plan, input, point) : { ...input, point })
    setCustomer(c.name)
    setProfile(c)
    setRemember(blankRemember)
  }
  function otherAddress() {
    const input = { ...delivery, address: "", reference: "", draft: undefined }
    setDelivery(plan.version ? locate(plan, input) : { ...input, point: undefined })
  }
  function unlinkCustomer() {
    setProfile(undefined); setCustomer(""); setRemember(blankRemember)
    setDelivery(plan.version ? locate(plan,{ ...blankDelivery, collection: delivery.collection, tendered: delivery.tendered, paid: delivery.paid })
      : { ...blankDelivery, collection: delivery.collection, tendered: delivery.tendered, paid: delivery.paid })
  }
  function selectCustomer(c: Customer, address?: Address, previous?: RestaurantOrder) {
    if (!menu || pendingId.current) return
    if (previous) { setProposal({ previous, customer:c, address }); return }
    linkCustomer(c, address)
    if (address) setOrderType("Delivery")
    setBook(false)
    setShowNewOrder(true)
  }
  function acceptRepeat() {
    if (!proposal || !menu || !repeating || pendingId.current) return
    const { previous, customer:c, address } = proposal
    const info = { ...blankDelivery, phone:c?.phone ?? previous.delivery?.phone ?? "",
      address:c ? address?.address ?? "" : previous.delivery?.address ?? "",
      reference:c ? address?.reference ?? "" : previous.delivery?.reference ?? "" }
    const job = previous.delivery
    const point = job?.address === info.address && job?.latitude != null && job.longitude != null
      ? { lat: job.latitude, lng: job.longitude } : undefined
    const repeated = { ...info, draft: job?.address === info.address ? job.draft : undefined }
    const pin = point ?? (c ? address?.point : undefined)
    setDelivery(plan.version ? locate(plan,repeated,pin) : { ...repeated, point: pin })
    setRemember(blankRemember)
    setCustomer(c?.name ?? previous.customer)
    setProfile(c)
    setSource(previous.source)
    setOrderType(previous.orderType)
    setDraft(repeating.lines.map(line => ({ ...line, id:createLocalId() })))
    setCartMenu(menu)
    setProposal(undefined)
    setBook(false)
    setShowNewOrder(true)
  }
  const repeating = repeat ? reviewOrder(repeat, menu) : null
  const stale = cartMenu !== null && (cartMenu.version !== menu.version ||
    (cartMenu.stockVersion !== menu.stockVersion && draft.some(line =>
      !menu.items.some(item => item.id === line.productId && available(item, menu.items)))))
  const catalog = (stale && cartMenu ? cartMenu : menu).items
  const items = catalog.filter(item => available(item, catalog))
    .map(item => ({ ...item, base: item.prices[source] ?? item.base }))
  const subtotal = draftTotal(draft, items)
  const shipping = orderType === "Delivery"
  const total = (Math.round(subtotal * 100) + (shipping ? cents(delivery.fee) ?? 0 : 0)) / 100
  const saveMode = shipping ? rememberMode(profile, delivery, phoneMatch) : null
  const usedLabels = (profile?.addresses ?? []).map(a => a.label.trim().toLowerCase())
  const addressLabel = remember.label.trim() || nextLabel(profile?.addresses ?? [])
  const rememberIssue = !saveMode || !remember.on ? ""
    : saveMode === "new" && !customer.trim() ? "Informe o nome do cliente para salvar o cadastro."
    : saveMode !== "update" && usedLabels.includes(addressLabel.toLowerCase()) ? "Já existe um endereço com este nome no cadastro. Escolha outro nome."
    : ""
  // New deliveries start with no payment choice: "prepaid" without Já pago means none was made.
  const unpaidChoice = shipping && delivery.collection === "prepaid" && !delivery.paid ? "Escolha o recebimento: já pago ou na entrega." : ""
  const issue = shipping ? deliveryIssue(delivery, subtotal) || areaIssue(plan,delivery) || rememberIssue || unpaidChoice : ""
  const prep = prepMinutes(draft, items)
  const arrival = arrivalTime(clock + prep * 60000, delivery.minutes, clock).toLocaleTimeString("pt-BR", {hour:"2-digit", minute:"2-digit"})
  const readyAt = new Date(clock + prep * 60000).toLocaleTimeString("pt-BR", {hour:"2-digit", minute:"2-digit"})
  const area = plan.areas.find(a => a.id === delivery.areaId)?.name ?? "Padrão da loja"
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
    if (issue) { setApiError(issue); return }
    if (incomplete || submitting.current || savingOrder || apiState !== "online" || !lines.length) return

    const now = new Date()
    const order: NewRestaurantOrder = {
      id: pendingId.current || createLocalId(),
      menuVersion: menu.version,
      source,
      customerId: profile?.id, customerVersion: profile?.version,
      customer: customer.trim() || (orderType === "Dine in" ? "Mesa sem identificação" : "Cliente"),
      orderType,
      lines,
      status: "new",
      createdAt: now.toISOString(),
      promisedAt: new Date(now.getTime() + prep * 60_000).toISOString(),
      total, delivery: shipping ? delivery : undefined,
      remember: saveMode && remember.on ? { label: addressLabel } : undefined,
      payment: shipping && delivery.paid ? { method: delivery.paid, tendered: delivery.paid === "cash" ? delivery.tendered : "" } : undefined,
    }
    submitting.current = true
    pendingId.current = order.id
    setSavingOrder(true)
    try {
      await createOrderRequest(order)
      confirmOrder(order.id)
    } catch (error) {
      if (pendingId.current !== order.id) return
      if (error instanceof ApiError && error.status >= 400 && error.status < 500) pendingId.current = ""
      setApiError(error instanceof Error ? error.message : "Não foi possível salvar o pedido.")
    } finally {
      submitting.current = false
      setSavingOrder(false)
    }
  }

  async function resetDemo() {
    if (!window.confirm("Os pedidos atuais serão substituídos pelos pedidos de demonstração. Continuar?")) return
    try {
      await resetDemoOrders()
      setApiError("")
    } catch (error) {
      setApiError(error instanceof Error ? error.message : "Não foi possível restaurar a demonstração.")
    }
  }

  const views = ([
    { view: "orders", label: "Pedidos" },
    access["kitchen.view"] && { view: "kitchen", label: "Cozinha" },
    { view: "delivery", label: "Entregas" },
    cashier && { view: "cash", label: "Caixa", open: () => setSelectedOrder("") },
    menu.canEdit && { view: "menu", label: "Cardápio" },
    access["stock.manage"] && { view: "stock", label: "Estoque" },
    canOpenManagement(access) && { view: "manager", label: "Gestão" },
  ] satisfies (NavItem<typeof activeView> | false)[]).filter(item => item !== false)

  return (
    <div>
      <TopBar terminal={!!terminal}>
        <Brand />
        {terminal ? <TerminalTitle>{terminalLabels[terminal]}</TerminalTitle>
          : <ViewNav items={views} active={activeView} select={setActiveView} />}
        {terminal && <FullscreenButton />}
        <Connection state={apiState} />
        {operator}
      </TopBar>
      {!terminal && activeView === "menu" && menu.canEdit ? <MenuManager menu={menu} online={apiState === "online"} /> : <Page>
        {apiError && (activeView !== "kitchen" || apiState === "offline") && <Notice severity="error"
          action={<Button onClick={() => setRefreshKey(key => key + 1)}>Tentar novamente</Button>}>{apiError}</Notice>}
        {!terminal && lowStock > 0 && activeView !== "stock" && <Notice severity="warning"
          action={access["stock.manage"] && <Button onClick={() => setActiveView("stock")}>Ver estoque</Button>}>
          Estoque baixo · {lowStock} {lowStock === 1 ? "ingrediente" : "ingredientes"} no mínimo ou abaixo.
        </Notice>}
        {(terminal || (activeView === "cash" && cashier)) && access["orders.create"] && <div className="float-right mb-3 ml-4 max-[760px]:float-none max-[760px]:mb-3.5 max-[760px]:ml-0">
          <Button variant="contained" color="primary" className="min-w-[170px] max-[760px]:w-full" onClick={startSale}>
            {draft.length || customer || delivery.phone || delivery.address ? "Continuar pedido" : dispatch ? "Nova entrega" : "Novo pedido"}
          </Button>
        </div>}
        {changedNumber && <Notice severity="success">Alteração registrada · #{changedNumber}</Notice>}
        {activeView === "kitchen" && updates()}
        {(dispatch || activeView === "delivery") && updates(true)}
        {dispatch || activeView === "delivery"
          ? <DeliveryBoard correct={correct} plan={plan} newId={createLocalId} orders={orders.filter(o => !o.canceled)} couriers={couriers} access={access} areas={!terminal && access["delivery.areas"]} online={apiState === "online"} clock={clock}
              receive={!dispatch && cashier ? id => { setSelectedOrder(id); setActiveView("cash") } : undefined} />
          : !terminal && access["stock.manage"] && activeView === "stock"
          ? <StockBoard menu={menu} online={apiState === "online"}/>
          : canOpenManagement(access) && activeView === "manager"
          ? <ManagerPanel orders={activeOrders} staff={staff} drawer={cash} online={apiState === "online"} clock={clock}
              open={view => setActiveView(view)} />
          : counter || (cashier && activeView === "cash")
          ? <CashBoard correct={correct} key={selectedOrder} dedicated={counter} couriers={couriers} orders={activeOrders}
              finished={orders.filter(o => o.status === "completed")} staff={staff} drawer={cash} online={apiState === "online"} initialOrder={selectedOrder} />
          : access["kitchen.view"] && activeView === "kitchen"
          ? <KitchenBoard orders={activeOrders} clock={clock} online={apiState === "online"} canAdvance={access["kitchen.advance"]} canMark={access["ingredients.availability"]} stockVersion={menu?.stockVersion} />
          : <OrdersBoard correct={correct} reorder={previous => setProposal({previous})} customers={() => setBook(true)} key={lastCreated} access={access}
              history={orders.filter(o => o.canceled || o.status === "completed")} orders={activeOrders} clock={clock} online={apiState === "online"}
              receive={cashier ? id => { setSelectedOrder(id); setActiveView("cash") } : undefined}
              create={() => { if (plan.version && delivery.areaVersion === undefined) setDelivery(locate(plan,delivery)); setShowNewOrder(true) }} finish={advanceOrder} />}
        <PageFooter>{!terminal && access["staff.manage"] && !cash && !menu.stockVersion && activeView === "orders" && demo
          && <Button variant="text" className="underline" disabled={apiState !== "online"} onClick={resetDemo}>Restaurar pedidos de demonstração</Button>}</PageFooter>
      </Page>}

      {change && <OrderCorrection {...change} plan={plan} menu={menu} newId={createLocalId} online={apiState === "online"}
        deliveryOnly={dispatch} shiftId={cash && !cash.closedAt ? cash.id : undefined}
        needsApproval={change.action !== "edit" && !access[change.action === "cancel" ? "orders.cancel" : "orders.refund"]}
        close={done => { if (done) setChangedNumber(change.order.number); setChange(undefined) }} />}
      {showNewOrder && <Modal variant="workspace" aria-labelledby="new-title" onCancel={event => {
        if (savingOrder) event.preventDefault()
        else setShowNewOrder(false)
      }}><form noValidate className={entryForm} onKeyDown={event => {
        if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault()
      }} onSubmit={createOrder}>
        <MenuPicker startDetails={dispatch || !!profile} key={(cartMenu ?? menu).version} menuItems={items} lines={draft} update={lines => {
          setDraft(lines)
          setCartMenu(lines.length ? cartMenu ?? menu : null)
        }} newId={createLocalId} total={total} fee={shipping ? (cents(delivery.fee) ?? 0) / 100 : null}
          summary={[customer.trim(), sourceLabels[source], typeLabels[orderType], shipping && delivery.paid && "Já pago", !shipping && draft.length > 0 && "Pronto ~" + readyAt, shipping && !issue && (plan.version ? area + " · " : "") + "Chegada ~" + arrival].filter(Boolean).join(" · ")}
          issue={issue} saving={savingOrder} blocked={apiState !== "online" || stale}
          close={() => setShowNewOrder(false)}
          notice={<>
            {stale && <Notice severity="warning" role="alert"
              action={<Button type="button" onClick={() => reviewCart(menu)}>Atualizar pedido</Button>}>O cardápio mudou. Confira o total após atualizar.</Notice>}
            {apiError && <p className="mb-2 text-danger" role="alert">{apiError}</p>}
          </>}>
          <div className={actionLine}>
            <Button type="button" onClick={() => setBook(true)} disabled={savingOrder}>{profile ? "Trocar cliente" : "Buscar cliente"}</Button>
            {profile && <Button type="button" disabled={savingOrder} onClick={unlinkCustomer}>Desvincular</Button>}
          </div>
          <Field label="Nome ou identificação" readOnly={!!profile} value={customer} onChange={(event) => setCustomer(event.target.value)} placeholder="Ex.: Mesa 4 ou Ana Souza" />
          {!counter && <ChoiceGroup label="Canal" value={source} change={setSource} disabled={savingOrder}
            options={channels.filter(id => !dispatch || id !== "Kiosk").map(id => [id, sourceLabels[id]] as const)} />}
          {!dispatch && <ChoiceGroup label="Tipo" value={orderType} change={setOrderType} disabled={savingOrder}
            options={orderTypes.map(id => [id, typeLabels[id]] as const)} />}
          {shipping && <DeliveryFields plan={plan} value={delivery} update={setDelivery} total={total} takesCash={cashier}
            customer={profile ? <SavedAddresses title={`Endereços de ${profile.name}`} addresses={profile.addresses} disabled={savingOrder}
                selected={a => sameAddress(a.address, delivery.address)} choose={a => linkCustomer(profile, a)}
                other={{ pressed: !!delivery.address.trim() && !savedAddress(profile, delivery.address), choose: otherAddress }} />
              : phoneMatch && <PhoneMatch customer={phoneMatch} disabled={savingOrder}
                use={() => linkCustomer(phoneMatch, delivery.address.trim() ? undefined : phoneMatch.addresses[0])} />}
            save={saveMode && <RememberCustomer mode={saveMode} name={profile?.name ?? customer.trim()} on={remember.on} label={remember.label}
              suggested={nextLabel(profile?.addresses ?? [])} used={usedLabels} change={setRemember} problem={rememberIssue} disabled={savingOrder} />} />}
        </MenuPicker>
      </form></Modal>}
      {book && <CustomerBook orders={orders} online={apiState === "online"} close={() => setBook(false)}
        initial={profile ?? phoneMatch ?? undefined} select={selectCustomer} seed={{ name:customer, phone:delivery.phone, addresses:delivery.address
          ? [{ label:"Casa", address:delivery.address, reference:delivery.reference, ...(delivery.point ? { point: delivery.point } : {}) }] : [] }} />}
      {repeat && repeating && <Modal aria-labelledby="repeat-title" onCancel={() => setProposal(undefined)}>
        <div className={reviewContent}>
          <Typography variant="h2" id="repeat-title">Repetir #{repeat.number}</Typography>
          {!!draft.length && <strong className="text-danger">Ao continuar, o rascunho atual será substituído.</strong>}
          <p>Pedido anterior · {money(repeat.total)}. Confira os preços de hoje e as opções antes de enviar.</p>
          {repeating.lines.map(line => <p key={line.id}>{line.quantity}× {line.name} · {money(previewLine(line,repeating.items).price*line.quantity)}
            {line.notes && " · " + line.notes}</p>)}
          {repeating.warnings.map((w,i) => <strong key={i} className="text-danger">{w}</strong>)}
          <strong>Itens disponíveis · {money(draftTotal(repeating.lines,repeating.items))}</strong>
          {repeat.orderType === "Delivery" && <p>Confirme endereço, taxa e recebimento em Dados.</p>}
          <div className={actionLine}>
            <Button onClick={() => setProposal(undefined)}>Voltar</Button>
            <Button variant="contained" color="primary" disabled={savingOrder || apiState !== "online"} onClick={acceptRepeat}>Revisar no pedido</Button>
          </div>
        </div>
      </Modal>}
    </div>
  )
}

export default App
