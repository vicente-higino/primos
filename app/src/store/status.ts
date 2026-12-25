import { kindLabels, todayKey, type OrderKind, type Pause, type Switches } from "./config.ts"
import { closeAt, dayOf, hourText, nextOpening, openUntil, openWindow, timeText, whenText, windowsOf, type Hours, type Today } from "./hours.ts"
import type { KindState } from "./model.ts"

// What the store is doing at a moment. The server uses it for customers and Pedidos online for the staff, so both always agree.

/** What the staff's screen needs to tell the status by itself as time passes. */
export type StoreNow = { hours: Partial<Record<OrderKind, Hours>>; cutoffMinutes: number; scheduled: boolean; busy: Partial<Record<OrderKind, boolean>> }
type Rules = { hours: Hours; cutoffMinutes: number; scheduled: boolean; busy?: boolean }
type Held = { accepting: boolean; /** In force at that moment. */ pause: Pause | null; pausedUntil: string | null }

export function stateOf({ hours, cutoffMinutes, scheduled, busy }: Rules, { accepting, pause, pausedUntil }: Held, kind: OrderKind, at: number): KindState {
  const open = openWindow(hours, at), next = nextOpening(hours, at)
  const stopped = pause === "all" || pause === kind, ending = !!open && at >= open[1] - cutoffMinutes * 60_000
  const reason = stopped ? "paused" : !open ? "closed" : ending ? "ending" : busy ? "full" : ""
  return { now: accepting && !reason, later: accepting && kind !== "table" && scheduled && !stopped, reason,
    opensAt: next === null ? null : new Date(next).toISOString(), closesAt: open ? new Date(open[1]).toISOString() : null, until: stopped ? pausedUntil : null }
}

const clockText = (at: number) => hourText(timeText(at)), titles = { "": "Aberta agora", ending: "Encerrando", closed: "Fechada agora", paused: "Pausada", full: "Cozinha no limite" } as const
const order = ["", "ending", "full", "paused", "closed"] as const
/** An opening longer than this has no closing time worth telling. */
const long = 20 * 3_600_000

function detailOf(state: KindState, hours: Hours, cutoffMinutes: number, now: number) {
  const closes = state.closesAt ? Date.parse(state.closesAt) : null, ends = closes !== null && closes - now < long ? closes : null
  if (state.reason === "paused") {
    if (!state.until) return "Até alguém retomar"
    const until = Date.parse(state.until), back = openWindow(hours, until) ? until : nextOpening(hours, until)
    return back === null ? "" : "Volta " + whenText(back, now)
  }
  if (state.reason === "full") return "Novos pedidos voltam quando a fila baixar"
  if (state.reason === "ending") return "Sem novos pedidos" + (closes ? " · fecha às " + clockText(closes) : "")
  if (state.reason === "closed") return (state.opensAt ? "Abre " + whenText(Date.parse(state.opensAt), now) : "Sem próxima abertura nos horários") + (state.later ? " · aceita agendamentos" : "")
  return ends === null ? "" : "Até " + clockText(ends) + (cutoffMinutes ? " · último pedido às " + clockText(ends - cutoffMinutes * 60_000) : "")
}

/** "11h às 14h e 18h às 23h", for the day of the opening going on or, when closed, of this moment. */
export function dayHours(hours: Hours, now: number) {
  const day = dayOf(openWindow(hours, now)?.[0] ?? now), open = openWindow(hours, now)
  if (open && open[1] - open[0] >= 24 * 3_600_000) return "o dia todo"
  return windowsOf(hours, day).map(([from, to]) => clockText(from) + " às " + clockText(to)).join(" e ") || "fechada"
}
const noteOf = (hours: Hours, now: number) => hours.special.find(s => s.day === dayOf(openWindow(hours, now)?.[0] ?? now))?.note ?? ""
export const kindsOf = (store: StoreNow) => { const all = Object.keys(store.hours) as OrderKind[], usual = all.filter(k => k !== "table"); return usual.length ? usual : all }

export type Status = { tone: "open" | "warning" | "closed"; title: string; detail: string; /** Only when they differ. */ kinds: { kind: OrderKind; tone: Status["tone"]; text: string }[]; today: string[] }
const toneOf = (reason: KindState["reason"]) => reason === "" ? "open" as const : reason === "closed" ? "closed" as const : "warning" as const

/** One status for the staff, split by kind of order only when they are not the same. */
export function storeStatus(store: StoreNow | null, switches: Switches, now: number): Status {
  if (!store) return { tone: "closed", title: "Loja não publicada", detail: "", kinds: [], today: [] }
  const list = kindsOf(store).map(kind => ({ kind, hours: store.hours[kind]! })), days = list.map(({ kind, hours }) => dayHours(hours, now) + (noteOf(hours, now) && " · " + noteOf(hours, now)) + ((switches.today?.[todayKey(kind)]?.until ?? 0) > now ? " · mudado só hoje" : ""))
  const same = new Set(days).size === 1, today = same ? ["Hoje: " + days[0]] : list.map(({ kind }, i) => kindLabels[kind] + " hoje: " + days[i])
  if (!switches.accepting) return { tone: "closed", title: "Loja desligada", detail: "Não abre sozinha no horário", kinds: [], today }
  const pause = switches.pause && (!switches.pausedUntil || Date.parse(switches.pausedUntil) > now) ? switches.pause : null
  const each = list.map(({ kind, hours }) => { const state = stateOf({ ...store, hours, busy: store.busy[kind] }, { ...switches, pause }, kind, now); return { kind, reason: state.reason, detail: detailOf(state, hours, store.cutoffMinutes, now) } })
  const reason = order.find(r => each.some(e => e.reason === r)) ?? "closed", alike = each.every(e => e.reason === each[0].reason && e.detail === each[0].detail)
  return { tone: toneOf(reason), title: titles[reason], detail: alike ? each[0].detail : "", today,
    kinds: alike ? [] : each.map(e => ({ kind: e.kind, tone: toneOf(e.reason), text: titles[e.reason] + (e.detail && " · " + e.detail[0].toLowerCase() + e.detail.slice(1)) })) }
}

/** When the store opens again after the opening going on. Null while closed, or when it never closes. */
export function afterThis(store: StoreNow, kinds: OrderKind[], now: number): number | null {
  const found = kinds.flatMap(kind => { const hours = store.hours[kind], open = hours && openWindow(hours, now); if (!open || open[1] - now >= long) return []; const next = nextOpening(hours, open[1] - 1); return next === null ? [] : [next] })
  return found.length ? Math.min(...found) : null
}

export type TodayAction = "close" | "open"
/** The change of each chosen kind that this time really makes. Tables go with pickup. */
export function todayChanges(hours: Partial<Record<OrderKind, Hours>>, kinds: OrderKind[], action: TodayAction, to: number, at: number) {
  const changes: { delivery?: Today; pickup?: Today } = {}
  for (const kind of kinds) { const own = hours[kind], change = own && (action === "close" ? closeAt : openUntil)(own, to, at); if (change) changes[todayKey(kind)] = change }
  return changes
}
