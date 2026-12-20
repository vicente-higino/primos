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
import { areaIssue, locate } from "./areas"
import DeliveryFields, { Collection } from "./DeliveryFields"
import { arrivalTime, collectionIssue, placeIssue } from "./delivery"
import { cents } from "./cash"
import StockBoard from "./StockBoard"
import { PrinterAlert } from "./PrinterPanel"
import ManagerPanel from "./ManagerPanel"
import CashBoard from "./CashBoard"
import { canOperateShift, permissions } from "./staff"
import { canOpenManagement } from "./permissions"
import PinButton from "./PinDialog"
import MenuManager from "./MenuManager"
import type { Menu } from "./catalog"
import OrdersBoard from "./OrdersBoard"
import { money, stationNames, sourceLabels, typeLabels } from "./ticketLabels"
import KitchenBoard from "./KitchenBoard"
import CourierScreen from "./CourierScreen"
import { useEffect, useEffectEvent, useMemo, useReducer, useRef, useState } from "react"
import type { FormEvent } from "react"
import { ApiError, logout, advanceOrder as advanceOrderRequest, createOrder as createOrderRequest, getServerHealth, hasDeviceToken, pairDevice, resetDemoOrders } from "./api"
import { MenuPicker } from "./MenuPicker"
import { available, draftTotal, prepMinutes, previewLine, type Draft } from "./recipes"
import { kitchenDelay } from "./times"
import { stations } from "./domain"
import type { NewRestaurantOrder, RestaurantOrder, Station } from "./domain"
import LiveProvider from "./LiveProvider"
import { useLive } from "./live"
import { blankDelivery, blankRemember, blankSale, saleReducer } from "./sale"
import Alert from "@mui/material/Alert"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { Brand, ChoiceGroup, Field, Modal, ScreenCard, SelectField } from "./ui"
import { actionLine, entryForm, reviewContent } from "./styles"
import { Connection, Notice, Operator, Page, PageFooter, TerminalTitle, TopBar, ViewNav, type ConnectionState, type NavItem } from "./Shell"
import KitchenDisplay from "./KitchenDisplay"
import { useHistoryView } from "./navigation"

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
    <form onSubmit={submitPairing} className="grid grid-cols-[minmax(0,1fr)] gap-[18px] short:gap-3">
      <Field label="Identificação desta tela" value={deviceName} placeholder="Ex.: Caixa, Cozinha 1"
        onChange={(event) => setDeviceName(event.target.value)} input={{ maxLength: 60 }} />
      <SelectField label="Função desta tela" value={station ?? ""}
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
  </ScreenCard>
}

// Most frequent first. Totem stays available on general screens for orders keyed in on behalf of the kiosk.
const channels = ["Counter", "Phone", "WhatsApp", "iFood", "Kiosk"] as const
const orderTypes = ["Dine in", "Pickup", "Delivery"] as const
// Addresses of the workspace views, as in #/caixa.
const viewPaths = { orders: "pedidos", kitchen: "cozinha", delivery: "entregas", cash: "caixa", menu: "cardapio", stock: "estoque", manager: "gestao" } as const

function App() {
  const [paired, setPaired] = useState(hasDeviceToken)
  if (!paired) return <DevicePairing onPaired={() => setPaired(true)} />
  // Unpairing unmounts the workspace, so no sale, dialog or view outlives the pairing.
  return <LiveProvider unpaired={() => setPaired(false)}><Workspace /></LiveProvider>
}

function Workspace() {
  const { orders, station: assigned, menu, staff, cash, couriers, terminal, notices, lowStock, plan, load,
    connection, online, error: apiError, setError: setApiError, clock, demo, retry } = useLive()
  const [sale, updateSale] = useReducer(saleReducer, blankSale)
  const { customer, profile, remember, source, orderType, delivery, draft, notes, cartMenu } = sale
  const [selectedOrder, setSelectedOrder] = useState("")
  const [change, setChange] = useState<{ order: RestaurantOrder; action: CorrectionAction }>()
  const [doneMessage, setDoneMessage] = useState("")
  // Set when Pedidos sent this order to the Caixa (Receber e finalizar, Salvar e receber): once paid, return to Pedidos, completing it first if asked.
  const [afterPay, setAfterPay] = useState<{ id: string; finish: boolean }>()
  const correct: Correct = (order, action) => { setDoneMessage(""); setChange({ order, action }) }
  useEffect(() => {
    if (!doneMessage) return
    const timer = window.setTimeout(() => setDoneMessage(""), 4500)
    return () => window.clearTimeout(timer)
  }, [doneMessage])
  const [savingOrder, setSavingOrder] = useState(false)
  const [lastCreated, setLastCreated] = useState("")
  const [activeView, setActiveView] = useHistoryView(viewPaths, "orders", !terminal && !assigned)
  const [showNewOrder, setShowNewOrder] = useState(false)
  const [book, setBook] = useState(false)
  const [proposal, setProposal] = useState<{ previous: RestaurantOrder; customer?: Customer; address?: Address }>()
  const repeat = proposal?.previous
  const submitting = useRef(false)
  const pendingId = useRef("")
  // Salvar e receber: open the Caixa on the order once its save is confirmed.
  const receiveAfterSave = useRef(false)

  function confirmOrder(id: string) {
    if (pendingId.current !== id) return
    pendingId.current = ""
    const receive = receiveAfterSave.current
    receiveAfterSave.current = false
    if (receive) setAfterPay({ id, finish: false })
    setLastCreated(id)
    setShowNewOrder(false)
    setProposal(undefined)
    updateSale("sent")
    setSelectedOrder(id)
    setActiveView(view => view === "cash" || receive ? "cash" : "orders")
    setApiError("")
  }
  // The stream can confirm a committed sale even if its POST response was lost.
  const confirmed = useEffectEvent(confirmOrder)
  useEffect(() => {
    const id = pendingId.current
    if (id && orders.some(order => order.id === id)) confirmed(id)
  }, [orders])
  const phoneMatch = usePhoneMatch(delivery.phone, showNewOrder && orderType === "Delivery" && !profile && online)

  const activeOrders = useMemo(() => orders.filter((order) => !order.canceled && order.status !== "completed"), [orders])

  const updates = (deliveryOnly = false) => {
    const messages = notices.filter(n => !deliveryOnly || n.delivery).map(n => n.message)
    return messages.length > 0 && <Notice severity="info">Alterações recentes · {messages.join(" · ")}</Notice>
  }
  if (assigned) return <KitchenDisplay notices={updates()} station={assigned} orders={orders} stockVersion={menu?.stockVersion} />

  async function advanceOrder(id: string) {
    const current = orders.find((order) => order.id === id)
    if (current?.status !== "ready") return false
    try {
      await advanceOrderRequest(id, "completed", current.revision)
      setApiError("")
      return true
    } catch (error) {
      setApiError(error instanceof Error ? error.message : "Não foi possível atualizar o pedido.")
      return false
    }
  }
  // Recording the payment leaves the revision unchanged, so the order can be completed right after.
  async function returnAfterPay(id: string, finish: boolean) {
    setAfterPay(undefined)
    const number = orders.find(order => order.id === id)?.number
    if (finish && !await advanceOrder(id)) return
    setDoneMessage((finish ? "Pagamento registrado e pedido finalizado · #" : "Pagamento registrado · #") + number)
    setSelectedOrder("")
    setActiveView("orders")
    // Back at the top of the queue, where the confirmation shows.
    window.scrollTo({ top: 0 })
  }

  if (terminal === "Kiosk" && menu) return <Kiosk menu={menu} newId={createLocalId} />
  if (!staff) return <ScreenCard><p role="status">Carregando acesso…</p></ScreenCard>
  const access = permissions(staff)
  const cashier = access["cash.operate"] || access["cash.allShifts"]
  const operator = <Operator name={staff.login} role={staff.role.name} logout={logout}>
    {!terminal && (access["orders.cancel"] || access["orders.refund"]) && <PinButton />}
  </Operator>
  // Roles without the order queue get the customer-free kitchen board, or nothing to do on this screen.
  if (!access["orders.view"]) return <div>
    <TopBar><Brand /><Connection state={connection} />{operator}</TopBar>
    <Page>
      {!online && <Notice severity="error">{apiError}</Notice>}
      {updates()}
      {access["delivery.own"] ? <CourierScreen orders={activeOrders} />
        : access["kitchen.view"] ? <KitchenBoard orders={activeOrders} canAdvance={access["kitchen.advance"]} canMark={access["ingredients.availability"]} stockVersion={menu?.stockVersion} />
        : <Notice severity="info">Sua função não inclui telas de operação.</Notice>}
      <PageFooter />
    </Page>
  </div>
  if (!menu) return <ScreenCard><p role="status">Carregando cardápio…</p></ScreenCard>
  const counter = terminal === "Cashier"
  const dispatch = terminal === "Delivery"
  function startSale() {
    if (plan.version && delivery.areaVersion === undefined) updateSale({ delivery: locate(plan,delivery) })
    if (!draft.length && !customer && !delivery.phone && !delivery.address) {
      updateSale({ source: dispatch ? "Phone" : "Counter", orderType: dispatch ? "Delivery" : "Dine in" })
    }
    setShowNewOrder(true)
  }
  // Link a profile without losing payment details already entered. A saved address brings back its map pin.
  function linkCustomer(c: Customer, address?: Address) {
    const base = { ...delivery, phone: c.phone }
    const input = address ? { ...base, address: address.address, reference: address.reference, draft: undefined } : base
    const point = address ? address.point : delivery.point
    updateSale({ delivery: plan.version ? locate(plan, input, point) : { ...input, point }, customer: c.name, profile: c, remember: blankRemember })
  }
  function otherAddress() {
    const input = { ...delivery, address: "", reference: "", draft: undefined }
    updateSale({ delivery: plan.version ? locate(plan, input) : { ...input, point: undefined } })
  }
  function unlinkCustomer() {
    const kept = { ...blankDelivery, collection: delivery.collection, tendered: delivery.tendered, paid: delivery.paid }
    updateSale({ profile: undefined, customer: "", remember: blankRemember, delivery: plan.version ? locate(plan, kept) : kept })
  }
  function selectCustomer(c: Customer, address?: Address, previous?: RestaurantOrder) {
    if (!menu || pendingId.current) return
    if (previous) { setProposal({ previous, customer:c, address }); return }
    linkCustomer(c, address)
    if (address) updateSale({ orderType: "Delivery" })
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
    updateSale({
      delivery: plan.version ? locate(plan,repeated,pin) : { ...repeated, point: pin },
      remember: blankRemember, customer: c?.name ?? previous.customer, profile: c,
      source: previous.source, orderType: previous.orderType,
      draft: repeating.lines.map(line => ({ ...line, id:createLocalId() })), cartMenu: menu,
    })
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
  // Salvar e receber: counter, pickup and table orders saved outside the Caixa by whoever runs the open drawer.
  const canReceiveNow = !terminal && activeView !== "cash" && !shipping && !!cash && !cash.closedAt && canOperateShift(staff, cash.openedBy)
  const total = (Math.round(subtotal * 100) + (shipping ? cents(delivery.fee) ?? 0 : 0)) / 100
  const saveMode = shipping ? rememberMode(profile, delivery, phoneMatch) : null
  const usedLabels = (profile?.addresses ?? []).map(a => a.label.trim().toLowerCase())
  const addressLabel = remember.label.trim() || nextLabel(profile?.addresses ?? [])
  const rememberIssue = !saveMode || !remember.on ? ""
    : saveMode === "new" && !customer.trim() ? "Informe o nome do cliente para salvar o cadastro."
    : saveMode !== "update" && usedLabels.includes(addressLabel.toLowerCase()) ? "Já existe um endereço com este nome no cadastro. Escolha outro nome."
    : ""
  // New deliveries start with no payment choice: "prepaid" without Já pago means none was made.
  const unpaidChoice = shipping && delivery.collection === "prepaid" && !delivery.paid ? "Escolha o recebimento." : ""
  // Recebimento is the last step, so its problems stay there instead of sending the operator back to the address.
  const issue = shipping ? placeIssue(delivery) || areaIssue(plan,delivery) || rememberIssue : ""
  const paymentIssue = shipping ? unpaidChoice || collectionIssue(delivery, subtotal) : ""
  // Preview of the server's rule: Preparo plus the open work at the busiest station on the order's route, capped.
  const busy = kitchenDelay(load, draft.flatMap(line => { try { return previewLine(line, items).stations } catch { return [] } }))
  const prep = prepMinutes(draft, items) + busy
  const arrival = Math.round((arrivalTime(clock + prep * 60000, delivery.minutes, clock).getTime() - clock) / 60000)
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
    updateSale({ draft: updated, cartMenu: latest })
    setApiError("")
  }

  async function createOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!menu || stale) return
    const lines = draft.map(line => ({
      ...line, stations: previewLine(line, items).stations,
    }))
    if (issue || paymentIssue) { setApiError(issue || paymentIssue); return }
    if (incomplete || submitting.current || savingOrder || !online || !lines.length) return

    const now = new Date()
    const order: NewRestaurantOrder = {
      id: pendingId.current || createLocalId(),
      menuVersion: menu.version,
      source,
      customerId: profile?.id, customerVersion: profile?.version,
      customer: customer.trim() || (orderType === "Dine in" ? "Mesa sem identificação" : "Cliente"),
      orderType,
      lines,
      ...(notes.trim() ? { notes: notes.trim() } : {}),
      status: "new",
      createdAt: now.toISOString(),
      promisedAt: new Date(now.getTime() + prep * 60_000).toISOString(),
      total, delivery: shipping ? delivery : undefined,
      remember: saveMode && remember.on ? { label: addressLabel } : undefined,
      payment: shipping && delivery.paid ? { method: delivery.paid, tendered: delivery.paid === "cash" ? delivery.tendered : "" } : undefined,
    }
    submitting.current = true
    pendingId.current = order.id
    receiveAfterSave.current = canReceiveNow && (event.nativeEvent as SubmitEvent).submitter?.getAttribute("name") === "receive"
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
    cashier && { view: "cash", label: "Caixa", open: () => { setSelectedOrder(""); setAfterPay(undefined) } },
    menu.canEdit && { view: "menu", label: "Cardápio" },
    access["stock.manage"] && { view: "stock", label: "Estoque" },
    canOpenManagement(access) && { view: "manager", label: "Gestão" },
  ] satisfies (NavItem<typeof activeView> | false)[]).filter(item => item !== false)

  return (
    <div>
      <TopBar terminal={!!terminal}>
        <Brand />
        {terminal ? <TerminalTitle>{terminalLabels[terminal]}</TerminalTitle>
          : <ViewNav items={views} active={views.some(item => item.view === activeView) ? activeView : "orders"} select={setActiveView} />}
        {terminal && <FullscreenButton />}
        <Connection state={connection} />
        {operator}
      </TopBar>
      {!terminal && activeView === "menu" && menu.canEdit ? <MenuManager menu={menu} /> : <Page>
        {apiError && (activeView !== "kitchen" || connection === "offline") && <Notice severity="error"
          action={<Button onClick={retry}>Tentar novamente</Button>}>{apiError}</Notice>}
        {!terminal && online && access["printers.manage"] && activeView !== "manager" && <PrinterAlert />}
        {!terminal && lowStock > 0 && activeView !== "stock" && <Notice severity="warning"
          action={access["stock.manage"] && <Button onClick={() => setActiveView("stock")}>Ver estoque</Button>}>
          Estoque baixo · {lowStock} {lowStock === 1 ? "ingrediente" : "ingredientes"} no mínimo ou abaixo.
        </Notice>}
        {(terminal || (activeView === "cash" && cashier)) && access["orders.create"] && <div className="float-right mb-3 ml-4 max-[760px]:float-none max-[760px]:mb-3.5 max-[760px]:ml-0">
          <Button variant="contained" color="primary" className="min-w-[170px] max-[760px]:w-full" onClick={startSale}>
            {draft.length || customer || delivery.phone || delivery.address ? "Continuar pedido" : dispatch ? "Nova entrega" : "Novo pedido"}
          </Button>
        </div>}
        {doneMessage && <Notice severity="success">{doneMessage}</Notice>}
        {activeView === "kitchen" && updates()}
        {(dispatch || activeView === "delivery") && updates(true)}
        {dispatch || activeView === "delivery"
          ? <DeliveryBoard correct={correct} plan={plan} newId={createLocalId} orders={orders.filter(o => !o.canceled)} couriers={couriers} access={access} areas={!terminal && access["delivery.areas"]}
              receive={!dispatch && cashier ? id => { setSelectedOrder(id); setActiveView("cash") } : undefined} />
          : !terminal && access["stock.manage"] && activeView === "stock"
          ? <StockBoard menu={menu}/>
          : canOpenManagement(access) && activeView === "manager"
          ? <ManagerPanel orders={activeOrders} staff={staff} drawer={cash}
              open={view => setActiveView(view)} />
          : counter || (cashier && activeView === "cash")
          ? <CashBoard correct={correct} key={selectedOrder} dedicated={counter} couriers={couriers} orders={activeOrders}
              finished={orders.filter(o => o.status === "completed")} staff={staff} drawer={cash} initialOrder={selectedOrder}
              afterPay={!counter && afterPay?.id === selectedOrder ? afterPay : undefined} paid={returnAfterPay} />
          : access["kitchen.view"] && activeView === "kitchen"
          ? <KitchenBoard orders={activeOrders} canAdvance={access["kitchen.advance"]} canMark={access["ingredients.availability"]} stockVersion={menu?.stockVersion} />
          : <OrdersBoard correct={correct} reorder={previous => setProposal({previous})} customers={() => setBook(true)} key={lastCreated} access={access}
              history={orders.filter(o => o.canceled || o.status === "completed")} orders={activeOrders}
              receive={cashier ? (id, finish) => { setSelectedOrder(id); setAfterPay(finish ? { id, finish } : undefined); setActiveView("cash") } : undefined}
              openDelivery={() => setActiveView("delivery")}
              create={() => { if (plan.version && delivery.areaVersion === undefined) updateSale({ delivery: locate(plan,delivery) }); setShowNewOrder(true) }} finish={advanceOrder} />}
        <PageFooter>{!terminal && access["staff.manage"] && !cash && !menu.stockVersion && activeView === "orders" && demo
          && <Button variant="text" className="underline" disabled={!online} onClick={resetDemo}>Restaurar pedidos de demonstração</Button>}</PageFooter>
      </Page>}

      {change && <OrderCorrection {...change} plan={plan} menu={menu} newId={createLocalId}
        deliveryOnly={dispatch} shiftId={cash && !cash.closedAt ? cash.id : undefined}
        needsApproval={change.action !== "edit" && !access[change.action === "cancel" ? "orders.cancel" : "orders.refund"]}
        close={done => { if (done) setDoneMessage("Alteração registrada · #" + change.order.number); setChange(undefined) }} />}
      {showNewOrder && <Modal variant="workspace" aria-labelledby="new-title" onCancel={event => {
        if (savingOrder) event.preventDefault()
        else setShowNewOrder(false)
      }}><form noValidate className={entryForm} onKeyDown={event => {
        if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault()
      }} onSubmit={createOrder}>
        <MenuPicker startDetails={dispatch || !!profile} key={(cartMenu ?? menu).version} menuItems={items} lines={draft}
          update={lines => updateSale({ draft: lines, cartMenu: lines.length ? cartMenu ?? menu : null })} newId={createLocalId} total={total} fee={shipping ? (cents(delivery.fee) ?? 0) / 100 : null}
          summary={[customer.trim(), sourceLabels[source], typeLabels[orderType], shipping && delivery.paid && "Já pago", draft.length > 0 && busy > 0 && "Cozinha cheia +" + busy + " min", !shipping && draft.length > 0 && "Pronto em ~" + prep + " min", shipping && !issue && (plan.version ? area + " · " : "") + "Chegada em ~" + arrival + " min"].filter(Boolean).join(" · ")}
          note={{ value: notes, change: notes => updateSale({ notes }) }}
          issue={issue} saving={savingOrder} blocked={!online || stale} receiveLabel={canReceiveNow ? "Salvar e receber" : undefined}
          close={() => setShowNewOrder(false)}
          checkout={shipping ? { title: "Recebimento", issue: paymentIssue, content: <Collection value={delivery}
            update={delivery => updateSale({ delivery })} total={total} takesCash={cashier} /> } : undefined}
          notice={<>
            {stale && <Notice severity="warning" role="alert"
              action={<Button type="button" onClick={() => reviewCart(menu)}>Atualizar pedido</Button>}>O cardápio mudou. Confira o total após atualizar.</Notice>}
            {apiError && <p className="mb-2 text-danger" role="alert">{apiError}</p>}
          </>}>
          <div className={actionLine}>
            <Button type="button" onClick={() => setBook(true)} disabled={savingOrder}>{profile ? "Trocar cliente" : "Buscar cliente"}</Button>
            {profile && <Button type="button" disabled={savingOrder} onClick={unlinkCustomer}>Desvincular</Button>}
          </div>
          <Field label="Nome ou identificação" readOnly={!!profile} value={customer} onChange={(event) => updateSale({ customer: event.target.value })} placeholder="Ex.: Mesa 4 ou Ana Souza" />
          {!counter && <ChoiceGroup label="Canal" value={source} change={source => updateSale({ source })} disabled={savingOrder}
            options={channels.filter(id => !dispatch || id !== "Kiosk").map(id => [id, sourceLabels[id]] as const)} />}
          {!dispatch && <ChoiceGroup label="Tipo" value={orderType} change={orderType => updateSale({ orderType })} disabled={savingOrder}
            options={orderTypes.map(id => [id, typeLabels[id]] as const)} />}
          {shipping && <DeliveryFields plan={plan} value={delivery} update={delivery => updateSale({ delivery })} total={total}
            customer={profile ? <SavedAddresses title={`Endereços de ${profile.name}`} addresses={profile.addresses} disabled={savingOrder}
                selected={a => sameAddress(a.address, delivery.address)} choose={a => linkCustomer(profile, a)}
                other={{ pressed: !!delivery.address.trim() && !savedAddress(profile, delivery.address), choose: otherAddress }} />
              : phoneMatch && <PhoneMatch customer={phoneMatch} disabled={savingOrder}
                use={() => linkCustomer(phoneMatch, delivery.address.trim() ? undefined : phoneMatch.addresses[0])} />}
            save={saveMode && <RememberCustomer mode={saveMode} name={profile?.name ?? customer.trim()} on={remember.on} label={remember.label}
              suggested={nextLabel(profile?.addresses ?? [])} used={usedLabels} change={remember => updateSale({ remember })} problem={rememberIssue} disabled={savingOrder} />} />}
        </MenuPicker>
      </form></Modal>}
      {book && <CustomerBook orders={orders} close={() => setBook(false)}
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
          <div className={actionLine}>
            <Button onClick={() => setProposal(undefined)}>Voltar</Button>
            <Button variant="contained" color="primary" disabled={savingOrder || !online} onClick={acceptRepeat}>Revisar no pedido</Button>
          </div>
        </div>
      </Modal>}
    </div>
  )
}

export default App
