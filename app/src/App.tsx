import Messaging from "./Messaging"
import IfoodBoard, { MarketAlert } from "./IfoodBoard"
import OnlineAlert from "./store/OnlineAlert"
import AgentClosed from "./whatsapp/AgentClosed"
import WhatsappAlert from "./whatsapp/WhatsappAlert"
import PixAlert from "./store/PixAlert"
import CustomerBook from "./CustomerBook"
import { OrderCorrection, type CorrectionAction, type Correct } from "./OrderCorrection"
import { phoneKey, nextLabel, rememberMode, sameAddress, savedAddress, type Customer, type Address } from "./customers"
import { PhoneMatch, RememberCustomer, RepeatNotice, RepeatOrders, SavedAddresses } from "./CustomerLink"
import usePhoneMatch from "./usePhoneMatch"
import useCustomerOrders from "./useCustomerOrders"
import { repeatOrder, usualOrders } from "./review"
import ScreenGuard from "./ScreenGuard"
import FullscreenButton from "./FullscreenButton"
import Kiosk from "./Kiosk"
import StaffLogin from "./StaffLogin"
import DedicatedButton from "./DedicatedButton"
import { terminalLabels } from "./terminals"
import DeliveryBoard from "./DeliveryBoard"
import { areaIssue, locate } from "./areas"
import DeliveryFields, { Collection } from "./DeliveryFields"
import { paidWith, payingIssue } from "./PaymentFields"
import { usePayments } from "./usePayments"
import { arrivalTime, collectionIssue, placeIssue } from "./delivery"
import { cents } from "./cash"
import StockBoard from "./StockBoard"
import FeatureSearch from "./FeatureSearch"
import { deliveryTabs, menuTabs, stockTabs, viewPaths, type Feature, type StockStart } from "./features"
import { PrinterAlert } from "./PrinterPanel"
import type { Focus, Section } from "./financial/context"
import ManagerPanel from "./ManagerPanel"
import CashBoard, { ReceiveDialog } from "./CashBoard"
import PendingPayment from "./PendingPayment"
import { canOperateShift, permissions } from "./staff"
import { accessFrom, canOpenCustomers, canOpenFinance, canOpenManagement, canOpenPromotions } from "./permissions"
import PasswordButton from "./PasswordDialog"
import PinButton from "./PinDialog"
import MenuManager from "./MenuManager"
import type { Menu } from "./catalog"
import OrdersBoard, { OrderDialog } from "./OrdersBoard"
import { money, sourceLabels, typeLabels } from "./ticketLabels"
import KitchenBoard from "./KitchenBoard"
import CourierScreen from "./CourierScreen"
import { Fragment, lazy, Suspense, useEffect, useEffectEvent, useMemo, useReducer, useRef, useState } from "react"
import type { FormEvent, ReactNode } from "react"
import { noSuggestions, pickSuggestions } from "./crm/suggest"
import { useAvoid } from "./crm/useAvoid"
import { ApiError, request, frequentProducts, suggestionRules, logout, advanceOrder as advanceOrderRequest, createOrder as createOrderRequest, hasDeviceToken, watchDevice, resetDemoOrders } from "./api"
import { MenuPicker } from "./MenuPicker"
import { ManageShortcuts, PinShortcut } from "./ShortcutCards"
import { addShortcut, readyShortcut, readyShortcuts, type MenuShortcuts, type ReadyShortcut } from "./shortcuts"
import { saleItems } from "./channelPrices"
import { available, draftTotal, linePreview, prepMinutes, previewLine, takesPackaging, withoutPackaging, type Draft } from "./recipes"
import { kitchenDelay } from "./times"
import { ticketStations } from "./kitchen"
import { awaitsCounterHandoff } from "./orderQueue"
import type { NewRestaurantOrder, RestaurantOrder } from "./domain"
import LiveProvider from "./LiveProvider"
import { useLive } from "./live"
import DraftNotice from "./DraftNotice"
import { restoreSale, saleStarted } from "./drafts"
import { useDrafts, type DraftLoss } from "./useDrafts"
import { blankDelivery, blankRemember, blankSale, saleReducer, type Sale } from "./sale"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { isTable } from "./phrases"
import { TableButtons } from "./QuickFill"
import { Brand, ChoiceGroup, Field, Modal, ScreenCard, Loading } from "./ui"
import { actionLine, entryForm, reviewContent } from "./styles"
import { Connection, Notice, Operator, Page, PageFooter, Screen, TerminalTitle, TopBar, ViewNav, type NavItem } from "./Shell"
import KitchenDisplay from "./KitchenDisplay"
import OrderBenefits from "./crm/OrderBenefits"
import ApprovalFields, { discountNeeds } from "./crm/ApprovalFields"
import BenefitsDialog from "./crm/BenefitsDialog"
import { quoteLines, type QuoteBody } from "./crm/quoteBody"
import useQuote from "./crm/useQuote"
import type { CustomerSection, Focus as CrmFocus, PromotionSection } from "./crm/context"
import { useHistoryView } from "./navigation"
import { HelpMenuButton, HelpProvider } from "./help/Help"

function createLocalId(): string {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `order-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}


// Most frequent first. Totem stays available on general screens for orders keyed in on behalf of the kiosk.
const channels = ["Counter", "Phone", "WhatsApp", "iFood", "Kiosk"] as const
const orderTypes = ["Dine in", "Pickup", "Delivery"] as const
const FinanceBoard = lazy(() => import("./financial/FinanceBoard"))
const CustomersBoard = lazy(() => import("./crm/CustomersBoard"))
const PromotionsBoard = lazy(() => import("./crm/PromotionsBoard"))
const OnlineBoard = lazy(() => import("./store/OnlineBoard"))
const WhatsappBoard = lazy(() => import("./whatsapp/WhatsappBoard"))

function App() {
  const [registered, setRegistered] = useState(hasDeviceToken)
  useEffect(watchDevice, [])
  if (!registered) return <StaffLogin />
  // Losing the registration unmounts the workspace, so no sale, dialog or view outlives it.
  return <LiveProvider revoked={() => setRegistered(false)}><Workspace /></LiveProvider>
}

// A fixed kitchen screen has nobody signed in: what it may do is the same on all of them.
const kitchenOnly = [{ view: "kitchen", label: "Cozinha" }] as const
const kitchenAccess = accessFrom(["kitchen.view", "kitchen.advance", "ingredients.availability", "stock.produce"])

function Workspace() {
  const { orders, station: assigned, otherStations, menu, staff, cash, couriers, terminal, notices, lowStock, plan, load, programs, onlineOrders, whatsapp,
    paper, connection, online, error: apiError, setError: setApiError, clock, demo, version, retry } = useLive()
  const { methodsFor, plansFor } = usePayments()
  const [sale, updateSale] = useReducer(saleReducer, blankSale)
  const { customer, profile, remember, source, orderType, delivery, draft, notes, repeated, cartMenu, benefits, method: payMethod } = sale
  const [selectedOrder, setSelectedOrder] = useState("")
  const [change, setChange] = useState<{ order: RestaurantOrder; action: CorrectionAction }>()
  const [doneMessage, setDoneMessage] = useState("")
  // Delivery screen: the delivery being received in place, without leaving Entregas.
  const [receiving, setReceiving] = useState("")
  // Set when Pedidos sent this order to the Caixa (Receber e finalizar, Pagar): once paid, return to Pedidos, completing it first if asked.
  const [afterPay, setAfterPay] = useState<{ id: string; finish: boolean }>()
  const correct: Correct = (order, action) => { setDoneMessage(""); setChange({ order, action }) }
  useEffect(() => {
    if (!doneMessage) return
    const timer = window.setTimeout(() => setDoneMessage(""), 4500)
    return () => window.clearTimeout(timer)
  }, [doneMessage])
  const [savingOrder, setSavingOrder] = useState(false)
  const [lastCreated, setLastCreated] = useState("")
  const [requestedView, setActiveView, openAt] = useHistoryView(viewPaths, "orders", !terminal && !assigned)
  // A dedicated Caixa or Delivery screen has its own work and Pedidos, outside the browser history.
  const [listing, setListing] = useState(false)
  // What the search opened last. The visit makes a screen that is already open start again there.
  const [visit, setVisit] = useState(0)
  const [found, setFound] = useState<Feature>()
  if (found && found.view !== requestedView) setFound(undefined)
  // A product another screen asked to see in Cardápio.
  const [menuProduct, setMenuProduct] = useState<string>()
  if (menuProduct && requestedView !== "menu") setMenuProduct(undefined)
  const [stockStart, setStockStart] = useState<StockStart>()
  // The order or station a row of Gestão asked the next screen to show.
  const [find, setFind] = useState<string>()
  const forget = () => setFind(undefined)
  const [financeStart, setFinanceStart] = useState<{ section: Section; focus?: Focus }>()
  const [crmStart, setCrmStart] = useState<{ section: CustomerSection | PromotionSection; focus?: CrmFocus }>()
  // Someone else's login and PIN for a discount. Kept only until the order is sent.
  const [approval, setApproval] = useState<{ login: string; pin: string }>()
  const [rebate, setRebate] = useState<RestaurantOrder>()
  const [showNewOrder, setShowNewOrder] = useState(false)
  const [book, setBook] = useState(false)
  const [proposal, setProposal] = useState<{ previous: RestaurantOrder; customer?: Customer; address?: Address }>()
  const repeat = proposal?.previous
  const [frequent, setFrequent] = useState<string[]>([])
  const [suggestions, setSuggestions] = useState(noSuggestions)
  const [combinations, setCombinations] = useState<MenuShortcuts>({ shortcuts: [], canPin: false })
  const [pinning, setPinning] = useState<"pin" | "manage">()
  const submitting = useRef(false)
  const pendingId = useRef("")
  // A submission that got no answer. Its content stays locked until the same order is sent again and answered.
  const [unconfirmed, setUnconfirmed] = useState<NewRestaurantOrder>()
  const [draftMessage, setDraftMessage] = useState("")
  const takesOrders = !assigned && !!staff && permissions(staff)["orders.create"]
  const drafts = useDrafts({ enabled: takesOrders, online, sale, menu, newId: createLocalId, lost: draftLost, failed: setDraftMessage })
  // Pagar: open the Caixa on the order once its save is confirmed.
  const receiveAfterSave = useRef(false)
  // Entregas starts orders as Telefone and Entrega. Pedidos gets its own last choice back.
  const beforeDelivery = useRef<Pick<Sale, "source" | "orderType">>(undefined)

  /** Empties the form without touching what the server has. */
  function leaveSale(message: string) {
    pendingId.current = ""
    receiveAfterSave.current = false
    setUnconfirmed(undefined)
    setShowNewOrder(false)
    setBook(false)
    setProposal(undefined)
    drafts.next()
    updateSale("clear")
    setDraftMessage(message)
  }
  function draftLost(reason: DraftLoss, id: string) {
    if (reason === "sent" && pendingId.current === id) confirmOrder(id)
    else leaveSale(reason === "sent" ? "Este pedido já estava salvo. Confira em Pedidos."
      : reason === "moved" ? "O pedido foi aberto em outra aba." : "O pedido foi descartado em outra aba.")
  }
  async function resumeDraft(id: string) {
    if (!menu) return
    if (pendingId.current) { setDraftMessage("Confira o pedido pendente antes de continuar outro."); return }
    try {
      const opened = await drafts.open(id)
      updateSale(restoreSale(opened, menu, plan, terminal, createLocalId))
      setDraftMessage("")
      setDoneMessage("")
      setShowNewOrder(true)
    } catch (error) { setDraftMessage(error instanceof Error ? error.message : "Não foi possível abrir o pedido.") }
  }
  async function discardSale(id: string) {
    try {
      if (await drafts.discard(id)) updateSale("clear")
      setDraftMessage("")
    } catch { setDraftMessage("Não foi possível descartar o pedido. Tente novamente.") }
  }
  async function leave() {
    await Promise.race([drafts.save(), new Promise(done => setTimeout(done, 1500))])
    logout()
  }

  function confirmOrder(id: string) {
    if (pendingId.current !== id) return
    pendingId.current = ""
    const receive = receiveAfterSave.current
    receiveAfterSave.current = false
    if (receive) setAfterPay({ id, finish: false })
    setLastCreated(id)
    setShowNewOrder(false)
    setProposal(undefined)
    setUnconfirmed(undefined)
    setApiError("")
    drafts.next()
    setApproval(undefined)
    updateSale("clear")
    setSelectedOrder(id)
    setListing(false)
    const stay = (terminal === "Delivery" || requestedView === "delivery") && orderType === "Delivery"
    if (stay) setDoneMessage("Entrega adicionada à fila.")
    setActiveView(view => view === "cash" || receive ? "cash" : view === "messaging" || stay ? view : "orders")
    setApiError("")
  }
  // The stream can confirm a committed sale even if its POST response was lost.
  const confirmed = useEffectEvent(() => {
    const id = drafts.id()
    const order = orders.find(order => order.id === id)
    if (!order) return
    if (pendingId.current) confirmOrder(id)
    // Sent before a refresh and saved only after the draft was continued.
    else leaveSale("Este pedido já estava salvo como #" + order.number + ". Confira os itens.")
  })
  useEffect(() => confirmed(), [orders])
  const { match: phoneMatch, others: household } = usePhoneMatch(delivery.phone, showNewOrder && orderType === "Delivery" && !profile && online)

  // Several people share this number: nobody's orders are offered until somebody says who is asking.
  const customerNow = profile ?? (household.length ? undefined : phoneMatch)
  const lastOrders = usualOrders(useCustomerOrders(customerNow?.id, showNewOrder && online && !sale.chat), 2)
  // Read ahead of time, so Novo pedido opens with its products already in place, and never while it is open.
  useEffect(() => {
    if (!takesOrders || !online || showNewOrder) return
    const controller = new AbortController()
    void frequentProducts(controller.signal).then(({ products, ...rest }) => {
      if (controller.signal.aborted) return
      setFrequent(products)
      setCombinations(rest)
    })
      // Without the list the menu opens on its first category.
      .catch(() => undefined)
    // Without them the order is keyed in as always.
    void suggestionRules(controller.signal).then(rules => { if (!controller.signal.aborted) setSuggestions(rules) }).catch(() => undefined)
    return () => controller.abort()
  }, [takesOrders, online, lastCreated, showNewOrder])
  const avoid = useAvoid(profile?.id, showNewOrder && online && suggestions.on)

  const activeOrders = useMemo(() => orders.filter((order) => !order.canceled && order.status !== "completed"), [orders])

  const updates = (deliveryOnly = false) => {
    const messages = notices.filter(n => !deliveryOnly || n.delivery).map(n => n.message)
    return messages.length > 0 && <Notice severity="info">Alterações recentes · {messages.join(" · ")}</Notice>
  }
  // The server prices the order only while something could change it: an offer in force, or a program for a known customer.
  const asksPrice = showNewOrder && takesOrders && !unconfirmed && draft.length > 0 && !!menu && (!!programs?.offers || (!!programs?.loyalty && !!profile))
  const pricedItems = (cartMenu ?? menu)?.items ?? []
  const missingChoice = asksPrice && draft.some(line => { try { return previewLine(line, pricedItems).missing.length > 0 } catch { return true } })
  const door = orderType === "Delivery"
  const quoteBody: QuoteBody | null = asksPrice && !missingChoice ? { source, orderType, method: (door ? delivery.paid ?? (delivery.collection === "prepaid" ? null : delivery.collection) : payMethod) || null,
    areaId: door ? delivery.areaId ?? null : null, feeCents: door ? cents(delivery.fee) ?? 0 : 0, customerId: profile?.id ?? null, newCustomer: door && !profile && remember.on && phoneMatch === null && !!customer.trim(), lines: quoteLines(draft), asked: benefits } : null
  const quoted = useQuote(quoteBody, online)
  if (assigned) return <HelpProvider views={kitchenOnly} access={kitchenAccess} account={false}>
    <KitchenDisplay notices={updates()} screen={{ station: assigned, otherStations }} orders={orders} stockVersion={menu?.stockVersion} />
  </HelpProvider>

  async function advanceOrder(id: string) {
    const current = orders.find((order) => order.id === id)
    if (!current || !awaitsCounterHandoff(current, paper)) return false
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
  async function returnAfterPay(id: string, finish: boolean, summary: string) {
    setAfterPay(undefined)
    if (finish && !await advanceOrder(id)) return
    setDoneMessage((finish ? "Pagamento registrado e pedido finalizado · " : "Pagamento registrado · ") + summary)
    setSelectedOrder("")
    setActiveView("orders")
    setListing(true)
    // Back at the top of the queue, where the confirmation shows.
    window.scrollTo({ top: 0 })
  }

  if (terminal === "Kiosk" && menu) return <Kiosk menu={menu} offers={!!programs?.offers} />
  if (!staff) return <ScreenCard><Loading>Carregando acesso…</Loading></ScreenCard>
  const access = permissions(staff)
  const cashier = access["cash.operate"] || access["cash.allShifts"]
  const views = ([
    access["orders.view"] && { view: "orders", label: "Pedidos" },
    !terminal && access["online.view"] && !!onlineOrders?.on && { view: "online", label: "Pedidos online", group: "Canais", count: online ? onlineOrders.waiting : 0 },
    demo && !terminal && access["orders.view"] && { view: "ifood", label: "iFood", group: "Canais" },
    (demo || !!whatsapp?.on) && !terminal && access["orders.view"] && access["messaging.view"] && { view: "messaging", label: "WhatsApp", group: "Canais", count: online && !demo ? whatsapp?.needs ?? 0 : 0 },
    !access["orders.view"] && access["delivery.own"] && { view: "courier", label: "Minhas entregas" },
    access["kitchen.view"] && (access["orders.view"] || !access["delivery.own"]) && { view: "kitchen", label: "Cozinha" },
    access["orders.view"] && { view: "delivery", label: "Entregas" },
    access["orders.view"] && cashier && { view: "cash", label: "Caixa", open: () => { setSelectedOrder(""); setAfterPay(undefined) } },
    !!menu?.canEdit && access["menu.edit"] && { view: "menu", label: "Cardápio", group: "Produtos" },
    !!menu && access["stock.manage"] && { view: "stock", label: "Estoque", group: "Produtos" },
    canOpenFinance(access) && { view: "finance", label: "Financeiro", group: "Administração", open: () => setFinanceStart(undefined) },
    canOpenCustomers(access) && { view: "customers", label: "Clientes", group: "Clientes e ofertas", open: () => setCrmStart(undefined) },
    canOpenPromotions(access) && { view: "promotions", label: "Promoções", group: "Clientes e ofertas", open: () => setCrmStart(undefined) },
    canOpenManagement(access) && { view: "manager", label: "Gestão", group: "Administração" },
  ] satisfies (NavItem<typeof requestedView> | false)[]).filter(item => item !== false)
  const home = terminal === "Cashier" ? "cash" : terminal === "Delivery" ? "delivery" : undefined
  const activeView = home ? listing ? "orders" : home : views.find(item => item.view === requestedView)?.view ?? views[0]?.view ?? "orders"
  const choose = !terminal && views.length > 1
  // A fixed screen has only its own view and Pedidos, whatever else the person may open elsewhere.
  const helped = views.filter(item => home ? item.view === home || item.view === "orders" : access["orders.view"] || (item.view !== "menu" && item.view !== "stock"))
  const help = (content: ReactNode) => <HelpProvider views={helped} access={access}>{content}</HelpProvider>
  if (choose && requestedView === "screens") return help(<ScreenCard header={<><Brand /><Button onClick={() => void leave()}>Sair</Button></>}>
    <Typography variant="h1">Escolha uma tela</Typography>
    <p className="mb-5 break-words text-muted">{staff.login} · {staff.role.name}</p>
    <nav aria-label="Telas disponíveis" className="grid grid-cols-2 gap-3">
      {views.map(item => <Button key={item.view} className="min-h-16 last:odd:col-span-2"
        onClick={() => { item.open?.(); setActiveView(item.view) }}>{item.label}</Button>)}
    </nav>
    {access["devices.manage"] && <DedicatedButton online={online} />}
    {!online && <Notice severity="error">{apiError}</Notice>}
    <small className="mt-4 block text-muted">Protótipo local</small>
  </ScreenCard>)
  const operator = <Operator name={staff.login} role={staff.role.name} logout={() => void leave()}>
    {choose && <Button onClick={() => setActiveView("screens")}>Trocar tela</Button>}
    {!terminal && (access["orders.cancel"] || access["orders.refund"] || access["orders.courtesy"] || access["stock.produce"] || access["stock.waste"]) && <PinButton />}
    <PasswordButton />
    <HelpMenuButton place={activeView} />
  </Operator>
  const editProduct = menu?.canEdit ? (id: string) => { setActiveView("menu"); setMenuProduct(id) } : undefined
  const finance = <ScreenGuard><Suspense fallback={<Loading page>Abrindo o Financeiro…</Loading>}><FinanceBoard access={access} start={financeStart} edit={editProduct} leave={view => { if (views.some(v => v.view === view)) setActiveView(view) }} /></Suspense></ScreenGuard>
  const openCrm = (section: CustomerSection | PromotionSection, focus?: CrmFocus) => {
    setCrmStart({ section, focus })
    setActiveView(view => view === "customers" ? "promotions" : "customers")
  }
  const crmBoard = (view: "customers" | "promotions") => {
    const Shown = view === "customers" ? CustomersBoard : PromotionsBoard
    return <ScreenGuard><Suspense fallback={<Loading page>{view === "customers" ? "Abrindo clientes…" : "Abrindo promoções…"}</Loading>}><Shown key={view} access={access} start={crmStart} leave={openCrm} menu={menu?.canEdit ? () => setActiveView("menu") : undefined} /></Suspense></ScreenGuard>
  }
  // Only the sections each role may open, for whoever has a part of Gestão.
  const searches = !terminal && canOpenManagement(access)
  const search = (offered: typeof views) => searches && <FeatureSearch views={offered} access={access} go={feature => openAt(feature.view, feature.params ?? {}, () => {
    setSelectedOrder("")
    setAfterPay(undefined)
    setFinanceStart(undefined)
    setCrmStart(undefined)
    setStockStart(stockTabs.find(tab => feature.view === "stock" && tab === feature.tab))
    setFound(feature)
    setVisit(n => n + 1)
  })} />
  // The server scopes these snapshots to the courier or the kitchen.
  if (!access["orders.view"]) return help(<Screen>
    <TopBar><Brand /><Connection state={connection} compact={searches} />{search(views.filter(item => item.view !== "menu" && item.view !== "stock"))}{operator}</TopBar>
    <Page>
      {!online && apiError && <Notice severity="error">{apiError}</Notice>}
      {updates()}
      <Fragment key={visit}>{activeView === "finance" && canOpenFinance(access) ? finance
        : (activeView === "customers" && canOpenCustomers(access)) || (activeView === "promotions" && canOpenPromotions(access)) ? crmBoard(activeView)
        : activeView === "manager" && canOpenManagement(access) ? <ManagerPanel orders={activeOrders} staff={staff} drawer={cash} open={(view, _section, find) => { setFind(find); setActiveView(view) }} />
        : access["delivery.own"] ? <CourierScreen orders={activeOrders} />
        : access["kitchen.view"] ? <KitchenBoard start={find} leave={forget} canWaste={!terminal && (access["stock.waste"] || access["stock.manage"])} orders={activeOrders} canAdvance={access["kitchen.advance"]} canMark={access["ingredients.availability"]} canProduce={!terminal && (access["stock.produce"] || access["stock.manage"])} stockVersion={menu?.stockVersion} />
        : <Notice severity="info">Sua função não inclui telas de operação.</Notice>}</Fragment>
    </Page>
    <PageFooter version={version} />
  </Screen>)
  if (!menu) return <ScreenCard><Loading>Carregando cardápio…</Loading></ScreenCard>
  const counter = terminal === "Cashier"
  const dispatch = terminal === "Delivery"
  const forDelivery = dispatch || activeView === "delivery"
  const started = saleStarted(sale)
  function startSale() {
    if (plan.version && delivery.areaVersion === undefined) updateSale({ delivery: locate(plan,delivery) })
    if (!started) {
      if (forDelivery) {
        beforeDelivery.current ??= { source, orderType }
        updateSale({ source: "Phone", orderType: "Delivery" })
      } else {
        updateSale(activeView === "cash" || terminal ? { source: "Counter", orderType: "Dine in" } : beforeDelivery.current ?? {})
        beforeDelivery.current = undefined
      }
    }
    setDoneMessage("")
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
    const kept = { ...blankDelivery, collection: delivery.collection, tendered: delivery.tendered, paid: delivery.paid, paidTerminal: delivery.paidTerminal, paidConfirmed: delivery.paidConfirmed }
    if (sale.chat) kept.phone = sale.chat.phone
    updateSale({ profile: undefined, customer: "", remember: blankRemember, delivery: plan.version ? locate(plan, kept) : kept })
  }
  function selectCustomer(c: Customer, address?: Address, previous?: RestaurantOrder) {
    if (!menu || pendingId.current) return
    if (previous) { startRepeat({ previous, customer:c, address }); return }
    if (sale.chat) {
      if (!window.confirm("Substituir o rascunho do WhatsApp por um pedido separado?")) return
      const input = { ...blankDelivery, phone: c.phone, address: address?.address ?? "", reference: address?.reference ?? "" }
      updateSale({ ...blankSale, chat: undefined, customer: c.name, profile: c, orderType: "Pickup",
        delivery: plan.version ? locate(plan, input, address?.point) : { ...input, point: address?.point } })
    } else linkCustomer(c, address)
    if (address) updateSale({ orderType: "Delivery" })
    setBook(false)
    setShowNewOrder(true)
  }
  // Inside a delivery being keyed in, the channel, type and any address already typed stay.
  const inDelivery = showNewOrder && orderType === "Delivery"
  /** Repeated by staff, an online order becomes one of theirs. The dedicated Caixa only takes counter orders. */
  function repeatChannel(previous: RestaurantOrder, type: RestaurantOrder["orderType"]) {
    return inDelivery ? source : counter ? "Counter" : previous.source === "Online" ? type === "Delivery" ? "Phone" : "Counter" : previous.source
  }
  /** What the items of an earlier order cost then, without its fee and before its discounts. */
  function itemsBefore({ total, delivery, benefits }: RestaurantOrder) {
    return Math.round((total - (delivery?.fee ?? 0) + (benefits?.discount ?? 0) + (benefits?.cashback ?? 0)) * 100) / 100
  }
  /** Repeats at once; only an unfinished order that would be replaced needs a confirmation. */
  function startRepeat(next: NonNullable<typeof proposal>) {
    if (draft.length || sale.chat) setProposal(next)
    else applyRepeat(next)
  }
  function applyRepeat({ previous, customer:c, address }: NonNullable<typeof proposal>) {
    if (!menu || pendingId.current) return
    const type = inDelivery ? "Delivery" : previous.orderType
    const channel = repeatChannel(previous, type)
    const job = previous.delivery
    const typed = inDelivery && !!delivery.address.trim()
    // Clientes without a saved address and orders without a profile use the address of the order itself.
    const place = typed ? delivery : address ?? (c && !inDelivery ? undefined : job)
    const info = { ...blankDelivery, phone: c?.phone ?? job?.phone ?? "", address: place?.address ?? "", reference: place?.reference ?? "" }
    const point = typed ? delivery.point : job && sameAddress(job.address, info.address) && job.latitude != null && job.longitude != null
      ? { lat: job.latitude, lng: job.longitude } : address?.point
    const input = { ...info, draft: typed ? delivery.draft : job?.address === info.address ? job.draft : undefined }
    const again = repeatOrder(previous, channel, menu, createLocalId)
    updateSale({
      delivery: plan.version ? locate(plan, input, point) : { ...input, point },
      remember: blankRemember, customer: c?.name ?? previous.customer, profile: c,
      chat: undefined, source: channel, orderType: type, notes: draft.length || sale.chat ? "" : notes,
      draft: again.lines, cartMenu: again.lines.length ? menu : null,
      repeated: { id: createLocalId(), number: previous.number, now: again.subtotal,
        before: itemsBefore(previous), unavailable: again.unavailable, flags: again.flags,
        address: type === "Delivery" ? info.address : undefined, otherAddress: type === "Delivery" && !!job && !!info.address && !sameAddress(job.address, info.address) },
    })
    setProposal(undefined)
    setBook(false)
    setShowNewOrder(true)
  }
  /** Repeats for the customer on screen, at the saved address of that order or else the first one. */
  function repeatFor(c: Customer, previous: RestaurantOrder) {
    startRepeat({ previous, customer: c, address: (previous.delivery && savedAddress(c, previous.delivery.address)) ?? c.addresses[0] })
  }
  // From the history. A linked customer comes back with today's profile, found by the phone on the order.
  async function reorder(previous: RestaurantOrder) {
    const phone = previous.delivery?.phone ?? previous.contactPhone
    if (previous.customerId === undefined || !phone) { startRepeat({ previous }); return }
    try {
      const { customer: found } = await request<{ customer: Customer | null }>("/api/customers", { method: "POST",
        body: JSON.stringify({ action: "phone", phone: phoneKey(phone) }) })
      if (found?.id === previous.customerId) repeatFor(found, previous)
      else startRepeat({ previous })
    } catch (error) { setApiError(error instanceof Error ? error.message : "Não foi possível consultar o cliente.") }
  }
  // What an order's dialog can do, in Pedidos and opened from Pedidos online.
  const orderActions = { access, correct, reorder: (previous: RestaurantOrder) => void reorder(previous), finish: dispatch ? undefined : advanceOrder, leftovers: !terminal && menu.items.some(i => i.packaging?.length),
    receive: !cashier ? undefined : dispatch ? (id: string) => { setDoneMessage(""); setReceiving(id) } : (id: string, finish?: boolean) => { setSelectedOrder(id); setAfterPay(finish ? { id, finish } : undefined); setListing(false); setActiveView("cash") } }
  const repeating = repeat ? repeatOrder(repeat, repeatChannel(repeat, repeat.orderType), menu, createLocalId) : null
  const stale = cartMenu !== null && (cartMenu.version !== menu.version ||
    (cartMenu.stockVersion !== menu.stockVersion && draft.some(line =>
      !menu.items.some(item => item.id === line.productId && available(item, menu.items)))))
  const catalog = (stale && cartMenu ? cartMenu : menu).items
  const items = saleItems(catalog, source)
  const subtotal = draftTotal(draft, items)
  // Against the menu the open order uses, so a card and the order never disagree on a price.
  const offered = showNewOrder ? readyShortcuts(combinations.shortcuts, source, { ...menu, items: catalog }) : []
  function addCombination(shortcut: ReadyShortcut) {
    const added = addShortcut(draft, shortcut, createLocalId)
    const { flags, unavailable } = { flags: added.flags, unavailable: shortcut.unavailable }
    // An earlier notice keeps its own warnings; the picker stays mounted, so its id does not change.
    const open = repeated && !repeated.dismissed ? repeated : undefined
    updateSale({ draft: added.lines, cartMenu: cartMenu ?? menu, ...(flags.length || unavailable.length ? { repeated: {
      ...(open ?? { id: repeated?.id ?? "", shortcut: true, before: 0, now: 0 }),
      flags: [...repeated?.flags ?? [], ...flags], unavailable: [...open?.unavailable ?? [], ...unavailable] } } : {}) })
    return added.first
  }
  const shipping = orderType === "Delivery"
  // Pagar: counter, pickup and table orders saved outside the Caixa by whoever runs the open drawer.
  const canReceiveNow = !terminal && activeView !== "cash" && !shipping && !!cash && !cash.closedAt && canOperateShift(staff, cash.openedBy)
  const plainTotal = (Math.round(subtotal * 100) + (shipping ? cents(delivery.fee) ?? 0 : 0)) / 100
  const saveMode = shipping ? rememberMode(profile, delivery, phoneMatch) : null
  const usedLabels = (profile?.addresses ?? []).map(a => a.label.trim().toLowerCase())
  const addressLabel = remember.label.trim() || nextLabel(profile?.addresses ?? [])
  const rememberIssue = !saveMode || !remember.on ? ""
    : saveMode === "new" && !customer.trim() ? "Informe o nome do cliente para salvar o cadastro."
    : saveMode !== "update" && usedLabels.includes(addressLabel.toLowerCase()) ? "Já existe um endereço com este nome no cadastro. Escolha outro nome."
    : ""
  // New deliveries start with no payment choice: "prepaid" without Já pago means none was made.
  // The choice is checked against the methods in force now, which a manager may have changed since it was made.
  const doorSale = { source, orderType: "Delivery" } as const
  const paidMethod = shipping && delivery.paid ? methodsFor(doorSale).find(m => m.id === delivery.paid) : undefined
  const unpaidChoice = !shipping ? "" : delivery.collection !== "prepaid" ? plansFor(doorSale).some(m => m.id === delivery.collection) ? "" : "Escolha o recebimento."
    : !delivery.paid ? "Escolha o recebimento." : payingIssue(paidMethod, { terminalId: delivery.paidTerminal, confirmed: delivery.paidConfirmed })
  // Recebimento is the last step, so its problems stay there instead of sending the operator back to the address.
  const issue = shipping ? placeIssue(delivery) || areaIssue(plan,delivery) || rememberIssue : ""
  const quote = quoted.quote
  const total = quote ? quote.priced.totalCents / 100 : plainTotal
  // What the customer pays besides the fee typed in the form, which may itself be discounted.
  const paymentIssue = shipping ? unpaidChoice || collectionIssue(delivery, total - (cents(delivery.fee) ?? 0) / 100) : ""
  // The type can change after the items are in, so the order itself is checked too.
  const unpacked = takesPackaging(orderType) ? withoutPackaging(draft, items) : []
  const incomplete = draft.some(line => linePreview(line, items).missing.length > 0)
  // Preview of the server's rule: Preparo plus the open work at the busiest station on the order's route, capped.
  const busy = kitchenDelay(load, ticketStations(draft.flatMap(line => { try { return [linePreview(line, items)] } catch { return [] } })))
  const prep = prepMinutes(draft, items) + busy
  const arrival = Math.round((arrivalTime(clock + prep * 60000, delivery.minutes, clock).getTime() - clock) / 60000)
  const area = plan.areas.find(a => a.id === delivery.areaId)?.name ?? "Padrão da loja"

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
    if (submitting.current || !online) return
    if (unconfirmed) { await sendOrder({ ...unconfirmed, createdAt: new Date().toISOString() }); return }
    if (!menu || stale) return
    const lines = draft.map(line => ({
      ...line, stations: previewLine(line, items).stations,
    }))
    if (issue || paymentIssue) { setApiError(issue || paymentIssue); return }
    if (quoted.pending || quoted.error) return
    if (incomplete || unpacked.length || savingOrder || !lines.length) return

    const now = new Date()
    const order: NewRestaurantOrder = {
      id: drafts.id(), draftHolder: drafts.holder,
      menuVersion: menu.version,
      source, chatMessageId: sale.chat?.id,
      customerId: profile?.id, customerVersion: profile?.version,
      customer: customer.trim(),
      orderType,
      lines,
      ...(notes.trim() ? { notes: notes.trim() } : {}),
      status: "new",
      createdAt: now.toISOString(),
      promisedAt: new Date(now.getTime() + prep * 60_000).toISOString(),
      total, delivery: shipping ? delivery : undefined,
      ...(quote ? { benefits: { ...benefits, expectedCents: quote.priced.totalCents }, ...(benefits.manual && approval ? { approval } : {}) } : {}),
      ...(!shipping && payMethod ? { preferredMethod: payMethod } : {}),
      remember: saveMode && remember.on ? { label: addressLabel } : undefined,
      payment: shipping && paidMethod ? { ...paidWith(paidMethod, { terminalId: delivery.paidTerminal, confirmed: delivery.paidConfirmed }), tendered: delivery.paid === "cash" ? delivery.tendered : "" } : undefined,
    }
    pendingId.current = order.id
    receiveAfterSave.current = canReceiveNow && (event.nativeEvent as SubmitEvent).submitter?.getAttribute("name") === "receive"
    // The draft goes first, so a refresh during the submission still finds everything.
    await sendOrder(order, () => Promise.race([drafts.save(), new Promise(done => setTimeout(done, 2000))]))
  }

  async function sendOrder(order: NewRestaurantOrder, before?: () => Promise<unknown>) {
    submitting.current = true
    setSavingOrder(true)
    try {
      await before?.()
      if (pendingId.current !== order.id) return
      await createOrderRequest(order)
      confirmOrder(order.id)
    } catch (error) {
      if (pendingId.current !== order.id) return
      // Only a refusal proves that nothing was saved.
      if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
        pendingId.current = ""
        setUnconfirmed(undefined)
        setApiError(error.message)
        if (benefits.manual && error.status === 403) setApproval(old => ({ login: old?.login ?? "", pin: "" }))
        // Learns at once if another tab has the draft or the order exists.
        void drafts.save(true)
      } else setUnconfirmed(order)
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


  const repeatRows = customerNow && <RepeatOrders orders={lastOrders.map(({ order, times }) => {
    const { subtotal, unavailable, flags } = repeatOrder(order, repeatChannel(order, inDelivery ? "Delivery" : order.orderType), menu, () => "")
    return { order, times, today: { subtotal, before: itemsBefore(order), problems: [...unavailable.map(name => "Indisponível: " + name), ...flags.map(flag => flag.text)] } }
  })} offer={!profile} disabled={savingOrder} repeat={order => repeatFor(customerNow, order)} />

  const stockAlert = !terminal && lowStock > 0 && activeView !== "stock" && <Notice severity="warning"
    action={access["stock.manage"] && <Button onClick={() => setActiveView("stock")}>Ver estoque</Button>}>
    Estoque baixo · {lowStock} {lowStock === 1 ? "ingrediente" : "ingredientes"} no mínimo ou abaixo.
  </Notice>

  return help(
    <Screen>
      <TopBar terminal={!!terminal}>
        <Brand />
        {terminal ? <TerminalTitle>{terminalLabels[terminal]}</TerminalTitle>
          : <ViewNav items={views} active={activeView} select={setActiveView} />}
        {home && <ViewNav items={[home, "orders"].flatMap(view => views.filter(item => item.view === view))} active={activeView} select={view => setListing(view === "orders")} />}
        {terminal && <FullscreenButton />}
        <Connection state={connection} compact={searches} />
        {search(views)}
        {operator}
      </TopBar>
      {!terminal && activeView === "menu" && menu.canEdit ? <MenuManager key={visit} menu={menu} product={menuProduct} start={menuTabs.find(tab => found?.view === "menu" && tab === found.tab)} /> : <Page>
        {apiError && (activeView !== "kitchen" || connection === "offline") && <Notice severity="error"
          action={online ? <Button onClick={() => setApiError("")}>Fechar</Button> : <Button onClick={retry}>Tentar novamente</Button>}>{apiError}</Notice>}
        {!terminal && online && access["printers.manage"] && activeView !== "manager" && <PrinterAlert />}
        {!terminal && access["cash.operate"] && <PixAlert hidden={activeView === "cash"} open={() => setActiveView("cash")} />}
        {!terminal && access["online.view"] && <OnlineAlert hidden={activeView === "online"} open={() => setActiveView("online")} />}
        {!demo && !terminal && access["orders.view"] && access["messaging.view"] && <WhatsappAlert hidden={activeView === "messaging"} open={() => setActiveView("messaging")} />}
        {activeView !== "messaging" && activeView !== "kitchen" && activeView !== "cash" && <AgentClosed everywhere openCash={cashier && !terminal ? () => setActiveView("cash") : undefined} />}
        {demo && !terminal && activeView !== "ifood" && <MarketAlert open={() => setActiveView("ifood")} />}
        {activeView !== "manager" && stockAlert}
        {((activeView === "cash" && cashier) || activeView === "delivery") && access["orders.create"] && <div className="float-right mb-3 ml-4 max-[760px]:float-none max-[760px]:mb-3.5 max-[760px]:ml-0">
          <Button variant="contained" color="primary" className="min-w-[170px] max-[760px]:w-full" onClick={startSale}>
            {started ? "Continuar pedido" : forDelivery ? "Nova entrega" : "Novo pedido"}
          </Button>
        </div>}
        {cashier && !counter && activeView !== "cash" && !receiving && <PendingPayment login={staff.login} />}
        {draftMessage && <Notice severity="info" action={<Button onClick={() => setDraftMessage("")}>Fechar</Button>}>{draftMessage}</Notice>}
        {started && <DraftNotice draft={{ customer, orderType, items: draft.reduce((sum, line) => sum + line.quantity, 0) }}
          unconfirmed={!!unconfirmed} disabled={!online || savingOrder} resume={() => setShowNewOrder(true)} discard={() => void discardSale(drafts.id())} />}
        {takesOrders && drafts.list.map(saved => <DraftNotice key={saved.id} draft={saved} disabled={!online || savingOrder || !!unconfirmed}
          resume={() => void resumeDraft(saved.id)} discard={() => void discardSale(saved.id)} />)}
        {doneMessage && <Notice severity="success">{doneMessage}</Notice>}
        {activeView === "kitchen" && updates()}
        {(dispatch || activeView === "delivery") && updates(true)}
        <ScreenGuard key={activeView}><Fragment key={visit}>{activeView === "online" && !terminal ? <OnlineBoard access={access} order={(opened, close) => <OrderDialog {...opened} {...orderActions} key={opened.id} close={close} />} />
        : activeView === "messaging" && !demo && !terminal && access["messaging.view"] ? <WhatsappBoard access={access} openCash={cashier ? () => setActiveView("cash") : undefined} order={(opened, close, repeat) => <OrderDialog {...opened} {...orderActions} {...(repeat ? { reorder: repeat, reorderLabel: "Repetir no rascunho" } : {})} key={opened.id} close={close} />} />
        : activeView === "ifood" && demo && !terminal ? <IfoodBoard access={access} menu={menu} />
          : activeView === "messaging" && demo && !terminal && access["messaging.view"]
          ? <Messaging reply={access["messaging.reply"]} newId={createLocalId} draftId={sale.chat?.id}
              start={(message, thread, match) => {
                if (sale.chat?.id === message.id) { setShowNewOrder(true); return }
                if (pendingId.current) { setApiError("Confira o pedido pendente antes de iniciar outro."); return }
                if ((sale.chat || draft.length || customer || delivery.phone || delivery.address || notes) &&
                  !window.confirm("Substituir o rascunho atual pelo pedido de " + thread.name + "?")) return
                const phone = phoneKey(thread.phone)
                const input = { ...blankDelivery, phone }
                updateSale({ ...blankSale, chat: { id: message.id, body: message.body, phone },
                  profile: match, customer: match?.name ?? thread.name, source: "WhatsApp", orderType: "Pickup",
                  delivery: plan.version ? locate(plan, input) : input, remember: { ...blankRemember, on: false } })
                setShowNewOrder(true)
              }} />
          : activeView === "delivery"
          ? <DeliveryBoard correct={correct} plan={plan} newId={createLocalId} orders={orders.filter(o => !o.canceled)} couriers={couriers} access={access} areas={!terminal && access["delivery.areas"]}
              receive={!cashier ? undefined : dispatch ? id => { setDoneMessage(""); setReceiving(id) } : id => { setSelectedOrder(id); setActiveView("cash") }}
              here={dispatch} find={find} leave={forget} start={deliveryTabs.find(tab => found?.view === "delivery" && tab === found.tab)} />
          : !terminal && access["stock.manage"] && activeView === "stock"
          ? <StockBoard menu={menu} start={stockStart} leave={() => setStockStart(undefined)}
              access={access} edit={editProduct} finance={(section, focus) => { setFinanceStart({ section, focus }); setActiveView("finance") }}/>
          : canOpenFinance(access) && activeView === "finance"
          ? finance
          : canOpenManagement(access) && activeView === "manager"
          ? <ManagerPanel orders={activeOrders} staff={staff} drawer={cash} order={access["orders.view"] ? (opened, close) => <OrderDialog {...opened} {...orderActions} key={opened.id} close={close} /> : undefined} crm={(section, focus) => { setCrmStart({ section, focus }); setActiveView(["offers", "coupons", "campaigns", "calendar", "simulator", "results", "limits"].includes(section) ? "promotions" : "customers") }} finance={(section, focus) => { setFinanceStart({ section, focus }); setActiveView("finance") }}
              stockAlert={stockAlert} open={(view, section, find) => { setStockStart(section); setFind(find); setActiveView(view) }} />
          : (activeView === "customers" && !terminal && canOpenCustomers(access)) || (activeView === "promotions" && !terminal && canOpenPromotions(access))
          ? crmBoard(activeView)
          : (counter || cashier) && activeView === "cash"
          ? <CashBoard correct={correct} benefits={programs?.offers || programs?.loyalty ? setRebate : undefined} key={selectedOrder} dedicated={counter} couriers={couriers} orders={activeOrders}
              finished={orders.filter(o => o.status === "completed")} staff={staff} drawer={cash} initialOrder={selectedOrder}
              afterPay={afterPay?.id === selectedOrder ? afterPay : undefined} paid={returnAfterPay} />
          : access["kitchen.view"] && activeView === "kitchen"
          ? <KitchenBoard start={find} leave={forget} canWaste={!terminal && (access["stock.waste"] || access["stock.manage"])} orders={activeOrders} canAdvance={access["kitchen.advance"]} canMark={access["ingredients.availability"]} canProduce={!terminal && (access["stock.produce"] || access["stock.manage"])} stockVersion={menu?.stockVersion} />
          : <OrdersBoard {...orderActions} started={started} find={find} leave={forget}
              customers={() => { if (dispatch && !started) updateSale({ source: "Phone", orderType: "Delivery" }); setBook(true) }} key={lastCreated}
              history={orders.filter(o => o.canceled || o.status === "completed")} orders={activeOrders}
              openDelivery={counter ? undefined : () => { setListing(false); setActiveView("delivery") }}
              create={startSale} />}</Fragment></ScreenGuard>
      </Page>}
      <PageFooter version={version}>{!terminal && access["staff.manage"] && !cash && !menu.stockVersion && activeView === "orders" && demo
        && <Button variant="text" className="underline" disabled={!online} onClick={resetDemo}>Restaurar pedidos de demonstração</Button>}</PageFooter>

      {dispatch && receiving && (() => {
        const order = orders.find(o => o.id === receiving)
        return order && <ReceiveDialog order={order} orders={orders.filter(o => !o.canceled && o.status !== "completed")} couriers={couriers}
          drawer={cash} staff={staff} close={() => setReceiving("")} done={message => { setReceiving(""); setDoneMessage(message) }} />
      })()}
      {rebate && <BenefitsDialog order={rebate} approver={!access["orders.discount"]} close={done => { if (done) setDoneMessage("Benefícios alterados · #" + rebate.number); setRebate(undefined) }} />}
      {change && <OrderCorrection {...change} plan={plan} menu={menu} newId={createLocalId}
        deliveryOnly={dispatch} shiftId={!dispatch && cash && !cash.closedAt ? cash.id : undefined}
        needsApproval={change.action !== "edit" && (!access[change.action === "cancel" ? "orders.cancel" : "orders.refund"]
          || (!access["orders.refund"] && !!change.order.receipt && (change.order.receipt.parts ?? [change.order.receipt]).some(part => part.online)))}
        close={done => { if (done) setDoneMessage("Alteração registrada · #" + change.order.number); setChange(undefined) }} />}
      {showNewOrder && <Modal variant="workspace" aria-labelledby="new-title" onCancel={event => {
        if (savingOrder) event.preventDefault()
        else setShowNewOrder(false)
      }}><form noValidate className={entryForm} onKeyDown={event => {
        if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault()
      }} onSubmit={createOrder}>
        <MenuPicker packed={takesPackaging(orderType)} startDetails={forDelivery || !!profile || !!sale.chat} key={(cartMenu ?? menu).version + ":" + (repeated?.id ?? "")} menuItems={items} lines={draft}
          update={lines => updateSale({ draft: lines, cartMenu: lines.length ? cartMenu ?? menu : null })} newId={createLocalId} total={total} fee={shipping ? (cents(delivery.fee) ?? 0) / 100 : null}
          summary={[customer.trim(), sourceLabels[source], typeLabels[orderType], shipping && delivery.paid && "Já pago", draft.length > 0 && busy > 0 && "Cozinha cheia +" + busy + " min", !shipping && draft.length > 0 && "Pronto em ~" + prep + " min", shipping && !issue && (plan.version ? area + " · " : "") + "Chegada em ~" + arrival + " min"].filter(Boolean).join(" · ")}
          note={{ value: notes, change: notes => updateSale({ notes }) }}
          frequent={frequent} flags={repeated?.flags}
          cartNotice={repeated && !repeated.dismissed && <RepeatNotice repeated={repeated} dismiss={() => updateSale({ repeated: { ...repeated, dismissed: true } })} />}
          suggestion={repeatRows}
          together={avoid ? pickSuggestions(draft, suggestions, items, takesPackaging(orderType), avoid) : undefined}
          benefits={asksPrice && <OrderBenefits state={quoted} asked={benefits} change={benefits => updateSale({ benefits })} disabled={savingOrder} discount={access["orders.discount"] || access["orders.editOpen"]}
            method={shipping ? undefined : { value: payMethod, options: plansFor({ source, orderType }).map(m => [m.id, m.name] as const), change: method => updateSale({ method }) }} />}
          combinations={{ list: offered, add: addCombination, ...(combinations.canPin && online ? { pin: () => setPinning("pin"), manage: () => setPinning("manage") } : {}) }}
          issue={issue} saving={savingOrder} unconfirmed={!!unconfirmed} blocked={!online || ((stale || !!unpacked.length) && !unconfirmed) || quoted.pending || !!quoted.error} receiveLabel={canReceiveNow ? "Pagar" : undefined}
          close={() => setShowNewOrder(false)}
          checkout={shipping ? { title: "Recebimento", issue: paymentIssue, content: <Collection source={source} value={delivery}
            update={delivery => updateSale({ delivery })} total={total} takesCash={cashier} /> } : undefined}
          notice={<>
            {unconfirmed && !savingOrder && <Notice severity="warning" role="alert">Envio não confirmado. Tente novamente: o pedido não será duplicado.</Notice>}
            {stale && !unconfirmed && <Notice severity="warning" role="alert"
              action={<Button type="button" onClick={() => reviewCart(menu)}>Atualizar pedido</Button>}>O cardápio mudou. Confira o total após atualizar.</Notice>}
            {!!unpacked.length && !unconfirmed && <p className="mb-2 text-danger" role="alert">Sem embalagem para {orderType === "Delivery" ? "entrega" : "levar"}: {unpacked.join(", ")}. Retire do pedido ou confira o estoque.</p>}
            {apiError && <p className="mb-2 text-danger" role="alert">{apiError}</p>}
            {approval && benefits.manual && <ApprovalFields needs={discountNeeds(access)} value={approval} change={setApproval} />}
          </>}>
          {sale.chat && <div className="grid gap-2 [overflow-wrap:anywhere]">
            <strong>WhatsApp · Simulação · {sale.chat.phone}</strong>
            <p className="whitespace-pre-wrap">{sale.chat.body}</p>
            <Button type="button" disabled={savingOrder} onClick={() => updateSale({ chat: undefined })}>Desvincular conversa</Button>
          </div>}
          <div className={actionLine}>
            {!sale.chat && <Button type="button" onClick={() => setBook(true)} disabled={savingOrder}>{profile ? "Trocar cliente" : "Buscar cliente"}</Button>}
            {profile && <Button type="button" disabled={savingOrder} onClick={unlinkCustomer}>{sale.chat ? "Desvincular cadastro" : "Desvincular"}</Button>}
          </div>
          {profile && repeatRows}
          <Field label="Nome ou identificação" readOnly={!!profile} value={customer} onChange={(event) => updateSale({ customer: event.target.value })} placeholder="Ex.: Mesa 4 ou Ana Souza" />
          {!counter && !sale.chat && <ChoiceGroup label="Canal" value={source} change={source => updateSale({ source })} disabled={savingOrder}
            options={channels.filter(id => !dispatch || id !== "Kiosk").map(id => [id, sourceLabels[id]] as const)} />}
          {!dispatch && <ChoiceGroup label="Tipo" value={orderType} change={orderType => updateSale({ orderType, ...(orderType !== "Dine in" && isTable(customer) ? { customer: "" } : {}) })} disabled={savingOrder}
            options={orderTypes.filter(id => !sale.chat || id !== "Dine in").map(id => [id, typeLabels[id]] as const)} />}
          {orderType === "Dine in" && !profile && !sale.chat && <TableButtons value={customer} disabled={savingOrder} choose={customer => updateSale({ customer })} />}
          {shipping && <DeliveryFields source={source} fixedPhone={!!sale.chat} plan={plan} value={delivery} update={delivery => updateSale({ delivery })} total={total}
            customer={profile ? <SavedAddresses title={`Endereços de ${profile.name}`} addresses={profile.addresses} disabled={savingOrder}
                selected={a => sameAddress(a.address, delivery.address)} choose={a => linkCustomer(profile, a)}
                other={{ pressed: !!delivery.address.trim() && !savedAddress(profile, delivery.address), choose: otherAddress }} />
              : phoneMatch && <>
                <PhoneMatch customer={phoneMatch} others={household} disabled={savingOrder}
                  use={c => linkCustomer(c, delivery.address.trim() ? undefined : c.addresses[0])} />
                {repeatRows}
              </>}
            save={saveMode && <RememberCustomer mode={saveMode} name={profile?.name ?? customer.trim()} on={remember.on} label={remember.label}
              suggested={nextLabel(profile?.addresses ?? [])} used={usedLabels} change={remember => updateSale({ remember })} problem={rememberIssue} disabled={savingOrder} />} />}
        </MenuPicker>
      </form></Modal>}
      {showNewOrder && pinning === "pin" && <PinShortcut online={online} done={setCombinations} close={() => setPinning(undefined)}
        shortcut={readyShortcut({ name: "", lines: draft }, source, { ...menu, items: catalog })} />}
      {showNewOrder && pinning === "manage" && <ManageShortcuts online={online} done={setCombinations} close={() => setPinning(undefined)} shortcuts={combinations.shortcuts} />}
      {book && <CustomerBook orders={orders} close={() => setBook(false)}
        initial={profile ?? phoneMatch ?? undefined} select={selectCustomer} seed={{ name:customer, phone:delivery.phone, addresses:delivery.address
          ? [{ label:"Casa", address:delivery.address, reference:delivery.reference, ...(delivery.point ? { point: delivery.point } : {}) }] : [] }} />}
      {repeat && repeating && <Modal aria-labelledby="repeat-title" onCancel={() => setProposal(undefined)}>
        <div className={reviewContent}>
          <Typography variant="h2" id="repeat-title">Repetir #{repeat.number}</Typography>
          {(!!draft.length || sale.chat) && <strong className="text-danger">Ao continuar, o rascunho atual será substituído.</strong>}
          <p>Pedido anterior · {money(repeat.total)}</p>
          {repeating.lines.map(line => <p key={line.id}>{line.quantity}× {line.name} · {money(previewLine(line,repeating.items).price*line.quantity)}
            {line.notes && " · " + line.notes}</p>)}
          {repeating.unavailable.map((name,i) => <strong key={i} className="text-danger">{name} · indisponível</strong>)}
          {repeating.flags.map(flag => <strong key={flag.id} className="text-danger">{repeating.lines.find(line => line.id === flag.id)?.name} · {flag.text}</strong>)}
          <strong>Itens com preços de hoje · {money(repeating.subtotal)}</strong>
          <div className={actionLine}>
            <Button onClick={() => setProposal(undefined)}>Voltar</Button>
            <Button variant="contained" color="primary" disabled={savingOrder || !online} onClick={() => { if (proposal) applyRepeat(proposal) }}>Substituir rascunho</Button>
          </div>
        </div>
      </Modal>}
    </Screen>
  )
}

export default App
