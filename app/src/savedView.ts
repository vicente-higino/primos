import type { QueueSnapshot } from "./api"
import type { Delivery } from "./delivery"
import { defaultPayments } from "./payments.ts"

/*
 * What a courier's phone needs to open Minhas entregas again without signal: which deliveries are open and what to
 * collect. Customer names, phones and addresses are never kept, so after a reload they return with the connection.
 */
const key = "primos-courier-view"
type SavedJob = Pick<Delivery, "state" | "version" | "collection" | "tendered" | "changeFloat" | "arrival"> & { id: string; number: string; total: number }
type SavedView = { session: string; login: string; role: string; device: string; seenAt: number; courier: { id: number; name: string }; jobs: SavedJob[]
  /** Names of the methods to collect with, by ID. */
  methods?: Record<string, string> }

/** Ties the view to one sign-in without keeping a second copy of the credential. */
const mark = (session: string) => session.slice(-8)

export function clearView() {
  try { localStorage.removeItem(key) } catch { /* nothing was stored */ }
}

export function saveView({ staff, device, couriers, orders, payments, seenAt = 0 }: QueueSnapshot, session: string | null) {
  const [courier] = couriers
  if (!staff || !device || !courier || !session) return clearView()
  const view: SavedView = { session: mark(session), login: staff.login, role: staff.role.name, device, seenAt, courier: { id: courier.id, name: courier.name },
    methods: Object.fromEntries((payments?.methods ?? []).filter(m => orders.some(o => o.delivery?.collection === m.id)).map(m => [m.id, m.name])),
    jobs: orders.flatMap(({ id, number, total, delivery }) => delivery ? [{ id, number, total, state: delivery.state, version: delivery.version,
      collection: delivery.collection, tendered: delivery.tendered, changeFloat: delivery.changeFloat, arrival: delivery.arrival }] : []) }
  try { localStorage.setItem(key, JSON.stringify(view)) } catch { /* the screen still works while it stays open */ }
}

export function savedView(session: string | null): QueueSnapshot | null {
  try {
    const view = JSON.parse(localStorage.getItem(key) ?? "null") as SavedView | null
    if (!view || !session || view.session !== mark(session)) return null
    return {
      device: view.device, seenAt: view.seenAt, station: null, menu: null, cash: null, terminal: null, notices: [], lowStock: 0,
      staff: { login: view.login, role: { id: 0, name: view.role }, permissions: ["delivery.own"] },
      payments: { ...defaultPayments, methods: [...Object.entries(view.methods ?? {}).map(([id, name]) => ({ ...defaultPayments.methods[1], id, name })),
        ...defaultPayments.methods.filter(m => !(m.id in (view.methods ?? {})))] },
      couriers: [{ ...view.courier, active: true }],
      orders: view.jobs.map(({ id, number, total, ...job }) => ({
        id, number, total, customer: "", orderType: "Delivery", source: "Phone", status: "ready", lines: [], stationTasks: [], createdAt: job.arrival, promisedAt: job.arrival,
        delivery: { ...job, phone: "", address: "", reference: "", fee: 0, courierId: view.courier.id, events: [] },
      })),
    }
  } catch { return null }
}

/** Keeps the page itself on the phone, so it opens without signal. Browsers offer this only over HTTPS. */
export function keepShell() {
  if (import.meta.env.PROD && "serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(() => {})
}
