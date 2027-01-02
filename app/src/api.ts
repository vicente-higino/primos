import type { SuggestionRules } from "./crm/suggest"
import type { BulkEdit, MenuReview } from "./menuChanges"
import type { MarketSummary } from "./marketplace"
import type { OnlineSummary } from "./store/admin"
import type { AgentHours, WhatsappSummary } from "./whatsapp/model"
import type { KitchenLoad, TimesFilter, TimesReport } from "./times"
import type { AddressMatch, AddressRequest } from "./addresses"
import type { DeliveryPlan, Point } from "./areas"
import type { Terminal } from "./terminals"
import type { ConflictCode, Courier, CourierStep, DeliveryCommand, DispatchState } from "./delivery"
import type { ManagerData, ManagementCommand } from "./manager"
import type { Drawer, LeftCash, ShiftFilter } from "./cash"
import type { PaymentConfig } from "./payments"
import type { Employee } from "./staff"
import type { DraftSummary, OpenedDraft, SavedSale, SaveResult } from "./drafts"
import type { MenuShortcuts, ShortcutCommand } from "./shortcuts"
import { clearView } from "./savedView.ts"
/** Kept by the browser, so closing the tab does not sign out. All its tabs share it, and Sair ends it in each. */
const sessionKey = "primos-staff"
const restoredKey = "primos-restored"
/** The signed-in session of this browser, for telling one sign-in from the next. */
export function currentSession() {
  try { return localStorage.getItem(sessionKey) } catch { return null }
}
function staffHeaders(): Record<string, string> {
  const session = localStorage.getItem(sessionKey)
  return session ? { "x-staff-session": session } : {}
}

/** The signed-in session of this browser, to notice when another tab changes it. */
export const sessionToken = () => localStorage.getItem(sessionKey)

/** False while a phone outside the restaurant waits for a manager's approval. It keeps its registration meanwhile. */
export async function login(login: string, secret: string) {
  const { token, deviceToken } = await request<{ token?: string; deviceToken?: string }>("/api/session", {
    method: "POST", body: JSON.stringify({ login, secret }),
  })
  if (deviceToken) localStorage.setItem(deviceTokenKey, deviceToken)
  if (!token) return false
  localStorage.setItem(sessionKey, token)
  sessionStorage.removeItem(restoredKey)
  history.replaceState(null, "", "#/telas")
  return true
}

/** True on first run, while the server has no staff account. */
export async function needsSetup() {
  return (await request<{ needed: boolean }>("/api/setup", undefined, false)).needed
}

export function createFirstManager(login: string, secret: string) {
  return request("/api/setup", { method: "POST", body: JSON.stringify({ login, secret }) }, false)
}

export function logout() {
  void request("/api/session", { method: "DELETE", keepalive: true }).catch(() => {})
  localStorage.removeItem(sessionKey)
  clearView()
  window.location.reload()
}

/** Restored data ends every session. The sign-in screen says why. */
export function signInAfterRestore() {
  sessionStorage.setItem(restoredKey, "1")
  localStorage.removeItem(sessionKey)
  window.location.reload()
}
export const dataRestored = () => sessionStorage.getItem(restoredKey) !== null

import type { Menu, IngredientEntry } from "./catalog"
import type { FailedSlip, SlipCommand } from "./printing"
import type { StationCommand, StationInfo, StationsView } from "./stations"
import type { NewRestaurantOrder, OrderLine, RestaurantOrder, OrderStatus, Station, StationTaskStatus } from "./domain"

const deviceTokenKey = "primos-device-token-v1"

export class ApiError extends Error {
  readonly status: number
  /** Set when the server will never accept this courier step. */
  readonly code?: ConflictCode

  constructor(message: string, status: number, code?: ConflictCode) {
    super(message)
    this.name = "ApiError"
    this.status = status
    this.code = code
  }
}

function storedDeviceToken(): string | null {
  try {
    return localStorage.getItem(deviceTokenKey)
  } catch {
    return null
  }
}

export function hasDeviceToken(): boolean {
  return Boolean(storedDeviceToken())
}

export function clearDeviceToken(): void {
  clearView()
  try {
    localStorage.removeItem(deviceTokenKey)
  } catch {
    // Keep the app usable in private browser modes with restricted storage.
  }
}

/** The browser describes a lost connection in English. Not an ApiError: the server may have received the request. */
function noAnswer(cause: unknown, signal?: AbortSignal | null) {
  // Whoever canceled on purpose tells it apart by the original error.
  if (signal?.aborted && !(cause instanceof Error && cause.name === "TimeoutError")) return cause
  return new Error("Sem resposta do servidor. Confira a conexão.", { cause })
}

async function send(path: string, init?: RequestInit, authenticated = true) {
  const headers = new Headers(init?.headers)
  // A file goes as it is, with its own type.
  if (!(init?.body instanceof Blob)) headers.set("content-type", "application/json")
  const token = authenticated ? storedDeviceToken() : null
  if (token) for (const [name, value] of Object.entries(staffHeaders())) headers.set(name, value)
  if (token) headers.set("authorization", `Bearer ${token}`)
  const response = await fetch(path, {
    ...init,
    headers,
  }).catch(error => { throw noAnswer(error, init?.signal) })
  if (!response.ok) {
    const value: unknown = await response.json().catch(() => null)
    const message = value && typeof value === "object" && "error" in value && typeof value.error === "string"
      ? value.error
      : `Falha na API (${response.status})`
    const code = value && typeof value === "object" && "code" in value ? value.code as ConflictCode : undefined
    throw new ApiError(message, response.status, code)
  }
  return response
}

export async function request<T>(path: string, init?: RequestInit, authenticated = true): Promise<T> {
  return await (await send(path, init, authenticated)).json().catch(() => null) as T
}

/** A protected file as an address for an image. Release it with URL.revokeObjectURL. */
export const fileAddress = async (path: string) => {
  const response = await send(path)
  return URL.createObjectURL(await response.blob().catch(error => { throw noAnswer(error) }))
}

/** Saves a protected file. A plain link cannot carry the device and staff credentials. */
export async function download(path: string, name: string) {
  saveFile(await fileAddress(path), name)
}
/** Saves what is already in the page. */
export function saveFile(url: string, name: string) {
  Object.assign(document.createElement("a"), { href: url, download: name }).click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export function getServerHealth(): Promise<{ ok: boolean; database: string; demo: boolean; version?: string; terminals?: Terminal[] }> {
  return request<{ ok: boolean; database: string; demo: boolean; version?: string }>("/api/health", undefined, false)
}

export async function dedicate(deviceName: string, assignment: Terminal | Station[]) {
  const { token } = await request<{ token: string }>("/api/device/dedicate", {
    method: "POST", body: JSON.stringify({ deviceName, ...typeof assignment === "string" ? { assignment } : { assignment: assignment[0], otherStations: assignment.slice(1) } }),
  })
  localStorage.removeItem(sessionKey)
  localStorage.setItem(deviceTokenKey, token)
  history.replaceState(null, "", location.pathname)
  location.reload()
}

// A different tab may have dedicated or revoked this browser, or signed someone in or out.
export function watchDevice() {
  const changed = (event: StorageEvent) => {
    if (event.key === deviceTokenKey || event.key === sessionKey || event.key === null) location.reload()
  }
  window.addEventListener("storage", changed)
  return () => window.removeEventListener("storage", changed)
}

// Native EventSource cannot send our bearer header. Keep credentials out of URLs.
export type QueueNotice = { delivery: boolean; message: string }
export type QueueSnapshot = {
  /** The kitchen has no screens: slips only, and one Pronto for the whole order. */
  paper?: boolean
  /** Kitchen slips to print again or check, with orders.view. */
  slips?: FailedSlip[]
  stations?: StationInfo[]; orders: RestaurantOrder[]; station: Station | null; otherStations?: Station[]; menu: Menu | null; staff: Employee | null; cash: Drawer | null
  /** While no shift is open: what the last one left in the drawer. */
  left?: LeftCash | null
  couriers: Courier[]; terminal: Terminal | null; notices: QueueNotice[]; lowStock: number; plan?: DeliveryPlan
  /** Minutes of open work per station, for the deadline preview. Absent on station screens and without orders.create. */
  load?: KitchenLoad
  /** Payment methods in force, for every screen that shows or receives money. */
  payments?: PaymentConfig
  /** Whether there are offers or a loyalty program in force. Both false: Novo pedido asks the server for no price. */
  programs?: { offers: boolean; loyalty: boolean }
  /** iFood orders waiting for staff; general screens only. */
  marketplace?: MarketSummary
  /** Customers of the online store waiting for staff. */
  onlineOrders?: OnlineSummary
  /** Customers of the WhatsApp waiting for the team. */
  whatsapp?: WhatsappSummary
  /** Whether the agent of the WhatsApp takes orders now; only while it runs. */
  agent?: AgentHours
  /** This phone's registration; courier screen only. */
  device?: string
  restaurant?: Point
  /** When this browser received it. */
  seenAt?: number
}
/**
 * On the managers' address, Cloudflare answers with its own sign-in page once the visit it allowed is over. A request
 * cannot follow it, so it looks like a lost connection. Nothing else redirects this page.
 */
export const visitOver = () => fetch("/", { redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(10_000) })
  .then(response => response.type === "opaqueredirect" || response.status === 403, () => false)

export function watchOrders(
  onSnapshot: (snapshot: QueueSnapshot) => void,
  onOffline: () => void,
  onLocked: () => void,
  onUnauthorized: () => void,
): () => void {
  const initialDevice = storedDeviceToken()
  function rejected() {
    // A late failure from an old stream must not erase a replacement credential.
    if (initialDevice === storedDeviceToken()) onUnauthorized()
    else location.reload()
  }
  let menu: Menu | null = null
  // Tells the server this screen is really receiving. A sleeping or unplugged one stops, even if its stream stays open.
  let confirmed = 0
  function confirmHeartbeat() {
    if (Date.now() - confirmed < 25_000) return
    confirmed = Date.now()
    void request("/api/presence", { method: "POST", signal: AbortSignal.timeout(10_000) }).catch(error => {
      // Not offered through the couriers' internet address.
      if (error instanceof ApiError && error.status === 404) confirmed = Infinity
    })
  }
  let stopped = false
  let delay = 1000
  let heard = Date.now()
  let retry: number | undefined
  let current: AbortController | undefined

  async function connect() {
    const controller = new AbortController()
    current = controller
    // A connection just being opened is not a silent one.
    heard = Date.now()
    const { signal } = controller
    const timeout = () => window.setTimeout(() => controller.abort(), 40_000)
    let watchdog = timeout()
    try {
      const response = await fetch("/api/events", {
        headers: { ...staffHeaders(), Authorization: `Bearer ${storedDeviceToken() ?? ""}`, Accept: "text/event-stream" },
        signal,
      })
      if (stopped) return
      if (response.status === 428) return onLocked()
      if (response.status === 401) return rejected()
      if (!response.ok || !response.body || !response.headers.get("content-type")?.startsWith("text/event-stream")) {
        throw new Error("Fluxo de pedidos indisponível")
      }
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
      let pending = ""
      while (!signal.aborted) {
        const { done, value } = await reader.read()
        if (done) break
        window.clearTimeout(watchdog)
        watchdog = timeout()
        heard = Date.now()

        // Our server emits LF-delimited frames. Coalesce changes in each batch
        // and serialize reads so an older snapshot cannot replace a newer one.
        const frames = (pending + value).split("\n\n")
        pending = frames.pop() ?? ""
        if (frames.some(frame => frame.startsWith(": heartbeat"))) confirmHeartbeat()
        if (!frames.some(frame => frame.startsWith("data:"))) continue
        const queue = await request<{ stockVersion: number; terminal: "Kiosk"; version: number; offers?: boolean } | { paper: boolean; slips?: FailedSlip[]; stockVersion: number; terminal: Exclude<Terminal, "Kiosk"> | null; lowStock: number; plan?: DeliveryPlan; load?: KitchenLoad; payments?: PaymentConfig; programs?: { offers: boolean; loyalty: boolean }; marketplace?: MarketSummary; onlineOrders?: OnlineSummary; whatsapp?: WhatsappSummary; agent?: AgentHours; notices: QueueNotice[]; couriers: Courier[]; cash: Drawer | null; left?: LeftCash | null; staff: Employee | null; device?: string; restaurant?: Point; stations: StationInfo[]; orders: RestaurantOrder[]; station: Station | null; otherStations: Station[]; version: number | null }>("/api/queue", { signal })
        if (queue.version === null) menu = null
        else if (queue.version !== menu?.version || queue.stockVersion !== menu.stockVersion) menu = await request<Menu>("/api/menu", { signal })
        if (!signal.aborted) {
          delay = 1000
          if (queue.terminal === "Kiosk") onSnapshot({ orders: [], station: null, menu, staff: null, cash: null, couriers: [], terminal: "Kiosk", notices: [], lowStock: 0, programs: { offers: !!queue.offers, loyalty: false } })
          else onSnapshot({ paper: queue.paper, slips: queue.slips, stations: queue.stations, orders: queue.orders, station: queue.station, otherStations: queue.otherStations, menu, staff: queue.staff, cash: queue.cash, left: queue.left, couriers: queue.couriers,
            terminal: queue.terminal ?? null, notices: queue.notices, lowStock: queue.lowStock, plan: queue.plan, load: queue.load, payments: queue.payments, programs: queue.programs, marketplace: queue.marketplace, onlineOrders: queue.onlineOrders, whatsapp: queue.whatsapp, agent: queue.agent, device: queue.device, restaurant: queue.restaurant })
        }
      }
    } catch (error) {
      if (!stopped && error instanceof ApiError && error.status === 428) return onLocked()
      if (!stopped && error instanceof ApiError && error.status === 401) return rejected()
    } finally {
      window.clearTimeout(watchdog)
      controller.abort()
    }
    if (stopped) return
    onOffline()
    // Not all at the same instant: after a restart every screen of the restaurant is waiting.
    retry = window.setTimeout(() => { retry = undefined; void connect() }, delay * (.7 + Math.random() * .6))
    delay = Math.min(delay * 2, 15_000)
  }

  // A network change can leave a streaming response open until the watchdog fires.
  const disconnect = () => current?.abort()
  window.addEventListener("offline", disconnect)
  // A tablet that slept, or a tab back in front, may hold a stream that died without a word. The server speaks every 15 seconds.
  const wake = () => {
    if (stopped || document.hidden) return
    delay = 1000
    if (retry !== undefined) {
      window.clearTimeout(retry)
      retry = undefined
      void connect()
    } else if (Date.now() - heard > 20_000) {
      heard = Date.now()
      disconnect()
    }
  }
  document.addEventListener("visibilitychange", wake)
  window.addEventListener("online", wake)
  window.addEventListener("pageshow", wake)
  void connect()
  return () => {
    window.removeEventListener("offline", disconnect)
    document.removeEventListener("visibilitychange", wake)
    window.removeEventListener("online", wake)
    window.removeEventListener("pageshow", wake)
    stopped = true
    window.clearTimeout(retry)
    current?.abort()
  }
}

export function createOrder(order: NewRestaurantOrder): Promise<RestaurantOrder> {
  // No answer in this time counts as unconfirmed. Sending the same order again is safe.
  return request<RestaurantOrder>("/api/orders", { method: "POST", body: JSON.stringify(order), signal: AbortSignal.timeout(20_000) })
}

const draftPath = (id: string) => "/api/drafts/" + encodeURIComponent(id)

/** Unfinished orders of this employee on this screen. */
export function listDrafts() {
  return request<{ drafts: DraftSummary[] }>("/api/drafts", { signal: AbortSignal.timeout(10_000) })
}

/** `leaving` lets the request outlive the page. */
export function saveDraft(id: string, body: { holder: string; seq: number; sale: SavedSale }, leaving = false) {
  return request<SaveResult>(draftPath(id), { method: "PUT", body: JSON.stringify(body), keepalive: leaving, signal: AbortSignal.timeout(10_000) })
}

export function openDraft(id: string, holder: string) {
  return request<OpenedDraft>(draftPath(id) + "/open", { method: "POST", body: JSON.stringify({ holder }), signal: AbortSignal.timeout(10_000) })
}

export function discardDraft(id: string) {
  return request(draftPath(id), { method: "DELETE", signal: AbortSignal.timeout(10_000) })
}

export function getStations(signal: AbortSignal) {
  return request<StationsView>("/api/stations", { signal })
}

export function changeStations(command: StationCommand) {
  return request<StationsView>("/api/stations", { method: "POST", body: JSON.stringify(command) })
}

export function settleSlip(command: SlipCommand) {
  return request<{ ok: true }>("/api/slips", { method: "POST", body: JSON.stringify(command) })
}

/** A network that went silent must not leave a button saving for minutes. The server refuses a repeat, so nothing happens twice. */
const answerWithin = 15_000

export function updateStationTask(id: string, station: Station, status: StationTaskStatus, revision = 0): Promise<RestaurantOrder> {
  return request<RestaurantOrder>(`/api/orders/${encodeURIComponent(id)}/stations/${encodeURIComponent(station)}`, {
    method: "PATCH", signal: AbortSignal.timeout(answerWithin),
    body: JSON.stringify({ status, revision }),
  })
}

export function advanceOrder(id: string, status: OrderStatus, revision = 0): Promise<RestaurantOrder> {
  return request<RestaurantOrder>(`/api/orders/${encodeURIComponent(id)}/status`, {
    method: "PATCH", signal: AbortSignal.timeout(answerWithin),
    body: JSON.stringify({ status, revision }),
  })
}

export function resetDemoOrders(): Promise<RestaurantOrder[]> {
  return request<RestaurantOrder[]>("/api/demo/reset", { method: "POST" })
}

export function ingredientList() {
  return request<IngredientEntry[]>("/api/ingredients")
}

export type IngredientCommand = { action: "availability"; id: number; available: boolean } | { action: "edit"; id: number; name: string; unit: string; menuVersion: number }
  | { action: "create"; name: string; unit: string } | { action: "merge"; id: number; into: number; menuVersion: number } | { action: "hide"; id: number; hidden: boolean }
  | { action: "highlight"; id: number; station: Station; highlighted: boolean }

export function changeIngredient(command: IngredientCommand) {
  return request<IngredientEntry[]>("/api/ingredients", { method: "POST", body: JSON.stringify(command) })
}

export function publishProduct(version: number, product: unknown) {
  return request<Menu>("/api/menu", { method: "POST", body: JSON.stringify({ version, product }) })
}

/** An id for one confirmed operation. randomUUID is missing on screens that use plain HTTP. */
export function requestId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = bytes[6] & 0x0f | 0x40
  bytes[8] = bytes[8] & 0x3f | 0x80
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("")
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-")
}

/** The answer was lost. recorded is false once the server said the operation was not saved, and undefined while unknown. */
export class Unconfirmed extends Error {
  recorded?: false
  constructor(recorded?: false) {
    super(recorded === false ? "Não foi registrado." : "Sem confirmação do servidor.")
    this.recorded = recorded
  }
}

export async function requestRecorded(id: string) {
  const { recorded } = await request<{ recorded: boolean }>("/api/cash/requests/" + id, { signal: AbortSignal.timeout(8_000) })
  return recorded
}

/**
 * Sends an operation that must happen once. A refusal throws ApiError. When the answer is lost, asks the server
 * whether it was saved and throws Unconfirmed unless it was. Sending again with the same id never repeats it.
 */
export async function sendOnce(path: string, id: string, body: object) {
  try {
    await request(path, { method: "POST", body: JSON.stringify({ ...body, requestId: id }), signal: AbortSignal.timeout(10_000) })
  } catch (error) {
    // An expired session says nothing about an earlier attempt with this id.
    if (error instanceof ApiError && error.status < 500 && error.status !== 401 && error.status !== 428) throw error
    const recorded = await requestRecorded(id).catch(() => undefined)
    if (!recorded) throw new Unconfirmed(recorded)
  }
}

/** Without a digest these only review. With the digest of a review they publish it. */
export function changeProducts(ids: string[], edit: BulkEdit, digest?: string) {
  return request<MenuReview>("/api/menu/bulk", { method: "POST", body: JSON.stringify({ ids, edit, digest }) })
}
export function importMenuSheet(file: File, digest?: string) {
  return request<MenuReview>("/api/menu/sheet" + (digest ? "?digest=" + digest : ""), { method: "POST", body: file })
}

export function receiptItems(id: number, signal?: AbortSignal) {
  return request<{ lines: OrderLine[]; demo: boolean; order?: RestaurantOrder }>("/api/cash/receipts/" + id + "/items", { signal })
}

export function shiftHistory(before?: number, { who, from, to, difference }: ShiftFilter = {}) {
  const query = new URLSearchParams({ ...(before === undefined ? {} : { before: String(before) }), ...(who ? { who } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}), ...(difference ? { difference: "1" } : {}) })
  return request<{ shifts: Drawer[]; more: boolean; /** Who opened closed shifts, for whoever may see them all. */ people?: string[] }>("/api/cash/history" + (query.size ? "?" + query : ""))
}

export function getManagement(signal: AbortSignal) {
  return request<ManagerData>("/api/manager", { signal })
}

export function getTimes(filter: TimesFilter, signal: AbortSignal) {
  const query = new URLSearchParams({ days: String(filter.days), part: filter.part, week: filter.week })
  return request<TimesReport>("/api/manager/times?" + query, { signal })
}

export function changeAccess(command: ManagementCommand) {
  return request<{ secret?: string }>("/api/manager", { method: "POST", body: JSON.stringify(command) })
}

export function deliveryCommand(command: DeliveryCommand) {
  return request("/api/delivery", { method: "POST", body: JSON.stringify(command), signal: AbortSignal.timeout(answerWithin) })
}

/** Null when the answer was not ours. */
export function sendCourierStep(step: CourierStep, signal: AbortSignal) {
  return request<{ ok: boolean; id: string; state: DispatchState } | null>("/api/delivery", { method: "POST", body: JSON.stringify(step), signal })
}

/** Courier accounts not linked to a courier yet. */
export function courierLogins(signal: AbortSignal) {
  return request<string[]>("/api/delivery/logins", { signal })
}

export function submitKioskOrder(order: NewRestaurantOrder) {
  return request<{ number: string; total: number; follow: string | null }>("/api/orders", {
    method: "POST", body: JSON.stringify(order), signal: AbortSignal.timeout(15_000),
  })
}

export function findAddress(input: AddressRequest, signal: AbortSignal) {
  return request<AddressMatch[] | null>("/api/addresses", { method: "POST", signal, body: JSON.stringify(input) })
}

/** Closed orders of an earlier service day (YYYY-MM-DD), newest first, in pages. */
export function ordersOnDay(day: string, offset = 0, signal?: AbortSignal) {
  return request<{ orders: RestaurantOrder[]; more: boolean }>(`/api/orders/history?day=${day}&offset=${offset}`, { signal })
}

/** Closed orders of any day by number, name or phone, newest first, in pages. */
export function searchOrders(query: string, offset: number, signal: AbortSignal) {
  return request<{ orders: RestaurantOrder[]; more: boolean }>("/api/orders/search", { method: "POST", signal, body: JSON.stringify({ query, offset }) })
}

/** What goes with what, read before an order starts. Off unless a manager turned it on. */
export const suggestionRules = (signal?: AbortSignal) => request<SuggestionRules>("/api/crm/suggestions", { signal })
/** Ids of the products in most orders lately, most frequent first, and the combinations to offer. */
export function frequentProducts(signal?: AbortSignal) {
  return request<{ products: string[] } & MenuShortcuts>("/api/menu/frequent", { signal })
}

export function changeShortcuts(command: ShortcutCommand) {
  return request<MenuShortcuts>("/api/menu/shortcuts", { method: "POST", body: JSON.stringify(command) })
}

/** A customer's 30 most recent orders. */
export function customerOrders(id: number, signal?: AbortSignal) {
  return request<RestaurantOrder[]>(`/api/customers/${id}/orders`, { signal })
}
