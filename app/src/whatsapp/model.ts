import type { SettingsView } from "../settings.ts"
import type { RestaurantOrder } from "../domain.ts"
import type { Point } from "../areas.ts"
import { whenText } from "../store/hours.ts"

/** What the WhatsApp screen and the server exchange about real customers. The simulation has its own shapes. */
/** The browser only offers randomUUID over HTTPS, and tablets may use plain HTTP on the local network. */
export function newId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = bytes[6] & 15 | 64; bytes[8] = bytes[8] & 63 | 128
  return [...bytes].map((b, i) => ([4, 6, 8, 10].includes(i) ? "-" : "") + b.toString(16).padStart(2, "0")).join("")
}
/** How long after the team's last answer the agent serves the customer again. */
export const returnHours = 2
export const allergyReason = "Alergia ou restrição alimentar"
/** Why a person was needed, when it still matters after somebody takes the conversation. In the order they are shown. */
export const seriousReasons: string[] = [allergyReason, "Reclamação", "Cancelamento ou reembolso", "Cliente falou de um pagamento"]
/** Characters of an answer changed before it is approved, unless it was already longer. */
export const rewriteLimit = 1000
export type ChatState = "agent" | "waiting" | "human"
export const chatStates: Record<ChatState, string> = { agent: "Atendente virtual", waiting: "Espera a equipe", human: "Com a equipe" }

export type OutboundState = "approval" | "queued" | "sending" | "uncertain" | "accepted" | "held" | "sent" | "delivered" | "read" | "failed" | "canceled"
/** Accepted by the provider says nothing about the customer's phone, so it never reads as delivered. */
export const outboundStates: Record<OutboundState, string> = {
  approval: "Espera aprovação", queued: "Na fila", sending: "Enviando", uncertain: "Sem confirmação", accepted: "Aceita, entrega não confirmada", held: "Retida pelo WhatsApp",
  sent: "Enviada", delivered: "Entregue", read: "Lida", failed: "Não entregue", canceled: "Não enviada",
}
export const outboundOf = (state: string): OutboundState => state in outboundStates ? state as OutboundState : "uncertain"

export type ChatRow = {
  id: number; phone: string; /** What the customer calls themself on WhatsApp. */ name: string; /** Name in Clientes, for whoever may see it. Empty when unknown or shared. */ customer: string; state: ChatState; reason: string; assignee: string | null; version: number
  /** Asked not to be served by AI. */
  withdrawn: boolean
  /** The team chose that the agent never answers this contact. */
  muted: boolean
  last: { text: string; mine: boolean; at: string } | null
  /** Since when the customer waits for somebody of the team, or null. What they write meanwhile never moves it. */
  since: string | null
  /** Sendings somebody has to look at, and answers waiting for approval. */
  problems: number; approvals: number
}
export type Entry = { id: string; at: string; body: string } & (
  | { from: "customer" | "phone"; location?: { lat: number; lng: number } }
  | { from: "agent" | "staff"; outboundId: number; state: OutboundState; problem: string; actor: string; canResolve: boolean; /** Whoever approves it may write it another way. */ mayEdit?: boolean; /** Buttons the customer sees under it. */ buttons?: string[] })
/** An order of a chat as the team edits it. Products and options are checked again on the server. */
export type OrderLine = { id: string; productId: string; name: string; quantity: number; changes: Record<string, string>; notes?: string }
export type OrderPlace = { street: string; number: string; complement: string; district: string; reference: string; city: string }
export type OrderDraft = { lines: OrderLine[]; type: "Delivery" | "Pickup" | null; address: OrderPlace | null; /** Where it is on the map, from the customer, the map or the team. */ point: Point | null; /** Chosen by hand. "default" is the fee of the store, outside every area. */ area: string | null; method: string | null; /** Cash the customer will pay with, as typed. Empty needs no change. */ tender: string; name: string }
export type WhatsappOrder = OrderDraft & { chatId: number; version: number; send: "customer" | "kitchen" | "draft" }
/** An address this customer already used or has saved. `address` is the whole text, as staff read it. */
export type ChatPlace = { label: string; address: string; place: OrderPlace; point: Point | null; area: string | null }
export type ChatProfile = {
  name: string; since: string | null; shared: boolean
  lastDelivery: { address: string; at: string } | null
  /** The latest used first. A shared number only has those of this chat. */ places: ChatPlace[]
  completed: number; total: number | null
  orders: RestaurantOrder[]; more: boolean
}
/** `ahead`: paid by the customer in the chat, before the order exists. */
export type OrderMethod = { id: string; name: string; cash: boolean; ahead: boolean; types: ("Delivery" | "Pickup")[] }
/** Something the customer wrote that matters to whoever serves them, by its reason and in their own words. */
export type ChatAlert = { reason: string; messages: { text: string; at: string }[] }
export type ChatView = ChatRow & {
  alerts: ChatAlert[]
  draft: OrderDraft; methods: OrderMethod[]
  /** Until when free text may be sent, or null when it may not. */
  openUntil: string | null
  cart: string[]
  quote: { text: string; expiresAt: string; totalCents: number } | null
  /** Waiting for a Pix or a card before the order exists. */
  paying: { cents: number; until: string } | null
  order: { id: string; number: string } | null
  entries: Entry[]; more: boolean
  audit: { id: number; actor: string; action: string; at: string }[]
}
export type Mode = "off" | "review" | "on"
export type WhatsappHealth = {
  mode: Mode; everyone: boolean; problem: string | null; demo: boolean
  stopped: { by: string; at: string } | null
  /** Whether the provider reaches this computer, and when it last did. */
  link: { phase: "off" | "working" | "ready" | "failed"; problem: string }; heardAt: string | null; sendProblem: string; aiProblem: string; account: string; quality: string
  spentMicroUsd: number; budgetMicroUsd: number; sends: number; sendLimit: number
}
/** The provider's notices. heardAt: when the last one came. */
export type WebhookStatus = { phase: "off" | "working" | "ready" | "failed"; problem: string; heardAt: string | null }
export type WhatsappNumber = { id: string; phone: string; name: string }
/** ask: what only the owner can tell. Nothing was changed yet. */
export type ConnectAnswer = { ask: "number"; numbers: WhatsappNumber[] } | { ask: "domain"; hosts: string[] } | { ask: null; view: SettingsView }
export const accountKey = /^(ak|rk)_live_\S{1,400}$/

export const chatFilters = { needs: "Precisam da equipe", mine: "Minhas conversas", approval: "Aguardando aprovação", problems: "Envios para conferir", all: "Todas" } as const
export type ChatFilter = keyof typeof chatFilters
/** Conversations of each filter, whatever page is shown. */
export type ChatCounts = Record<ChatFilter, number>
/** One page of the list. `next` starts the one after it. */
export type WhatsappView = { health: WhatsappHealth; chats: ChatRow[]; next: string | null; counts: ChatCounts; agents: string[] }

/** Minutes after which a wait stands out, and after which it is too long. */
export const waitLimits = { long: 5, late: 15 } as const
export function waitOf(since: string, now: number): { text: string; level: "new" | "long" | "late" } {
  const minutes = Math.max(0, Math.floor((now - Date.parse(since)) / 60_000)), hours = Math.floor(minutes / 60), days = Math.floor(hours / 24)
  return { level: minutes >= waitLimits.late ? "late" : minutes >= waitLimits.long ? "long" : "new",
    text: "Aguardando há " + (days > 1 ? days + " dias" : hours ? hours + " h" + (minutes % 60 && hours < 24 ? " " + minutes % 60 + " min" : "") : minutes ? minutes + " min" : "menos de 1 min") }
}
/** For the menu and the alert of every general screen. Counts conversations, as the filters do. */
export type WhatsappSummary = { on: boolean; waiting: number; approvals: number; problems: number; alert: string }

/** What decides whether the agent takes orders, sent only while it is running. `change`: when the published hours open or close next. */
export type AgentHours = { drawer: boolean; hours: boolean; open: boolean; change: string | null }
/** `unset`: it takes orders at any hour a drawer is open. */
export type AgentState = "open" | "unset" | "drawer" | "hours"
/** Worked out from the clock, since nothing reaches the screens at the moment the restaurant opens. */
export function agentService({ drawer, hours, open, change }: AgentHours, now: number): { state: AgentState; when: string } {
  const at = change ? Date.parse(change) : null, passed = at !== null && at <= now
  if (hours && open === passed) return { state: "hours", when: at !== null && !passed ? whenText(at, now) : "" }
  return { state: !drawer ? "drawer" : hours ? "open" : "unset", when: "" }
}
export const serviceText = (state: Exclude<AgentState, "open">, when = "") => ({
  drawer: "Nenhum caixa aberto: o atendente responde que o restaurante está fechado.",
  hours: "Fora do horário: o atendente responde que o restaurante está fechado." + (when ? ` Abre ${when}.` : ""),
  unset: "Sem horário publicado na loja online: o atendente recebe pedidos sempre que houver um caixa aberto.",
})[state]

/** Seconds that end each group of answers. The last group is whatever took longer. */
export const replyLimits = [5, 10, 20, 40, 60] as const
/** One day of the agent. Counts only, so they stay when the conversations are erased. */
export type DayFigures = {
  chats: number; orders: number; /** Made without anybody of the team in the conversation. */ alone: number; canceled: number
  /** Conversations handed over, by reason. */ handoffs: Record<string, number>; corrected: number
  /** Answers by how long they took, as in replyLimits. */ replies: number[]; calls: number; microUsd: number
}
export const noFigures: DayFigures = { chats: 0, orders: 0, alone: 0, canceled: 0, handoffs: {}, corrected: 0, replies: [...replyLimits.map(() => 0), 0], calls: 0, microUsd: 0 }
export type Snapshot = { lines: { name: string; quantity: number; changes: Record<string, string> }[]; type: "Delivery" | "Pickup" | null; method: string | null }
export const verdicts = { agent: "Erro do atendente", customer: "Cliente mudou", other: "Outro motivo" } as const
export type Verdict = keyof typeof verdicts
export type Correction = { id: number; /** Null once the conversation was erased. */ chatId: number | null; at: string; actor: string; sent: "customer" | "kitchen"; before: Snapshot; after: Snapshot; changed: string[]; verdict: Verdict | null; example: string }
export type Performance = { days: ({ day: string } & DayFigures)[]; corrections: Correction[]; /** Ready to download. */ examples: number }
export const changedText: Record<string, string> = { items: "itens", type: "entrega ou retirada", method: "pagamento", address: "endereço", name: "nome", notes: "observação" }
/** A line of a draft, as the team reads it. */
export const lineText = ({ name, quantity, changes }: Snapshot["lines"][number], notes?: string) => [quantity + "× " + name, ...Object.entries(changes).map(([k, v]) => k.startsWith("-") ? "sem " + k.slice(1).toLowerCase() : k.startsWith("+") ? "+ " + k.slice(1) : k.startsWith("#") ? "" : v), notes].filter(Boolean).join(" · ")
/** The days together. */
export const sumFigures = (days: DayFigures[]): DayFigures => days.reduce((sum, d) => ({ chats: sum.chats + d.chats, orders: sum.orders + d.orders, alone: sum.alone + d.alone, canceled: sum.canceled + d.canceled, corrected: sum.corrected + d.corrected, calls: sum.calls + d.calls, microUsd: sum.microUsd + d.microUsd,
  handoffs: Object.entries(d.handoffs).reduce((all, [reason, n]) => ({ ...all, [reason]: (all[reason] ?? 0) + n }), sum.handoffs), replies: sum.replies.map((n, i) => n + (d.replies[i] ?? 0)) }), noFigures)

export type WhatsappCommand = { chatId: number } & (
  | { action: "take" | "mute"; version: number; endPayment?: true }
  | { action: "release" | "resume" | "unmute" | /** The customer wrote, and nothing has to be answered. */ "settle"; version: number }
  | { action: "assign"; version: number; login: string; endPayment?: true }
  | { action: "reply"; id: string; body: string; endPayment?: true }
  | { action: "discard"; outboundId: number; /** The screen said that a payment is open and ends with this. Without it, the server refuses. */ endPayment?: true }
  | { action: "approve"; outboundId: number; /** Written another way by whoever approves it. */ body?: string }
  | { action: "arrived" | "resend"; outboundId: number }
  | { action: "erase" | "discardDraft"; version: number })

const accounts: Record<string, string> = { disconnected: "Número desconectado do WhatsApp", token: "O WhatsApp recusou o acesso ao número", restricted: "Número restrito pelo WhatsApp", alert: "Alerta do WhatsApp sobre a conta" }
/** What someone has to act on, the most serious first. */
export function whatsappWarnings(h: WhatsappHealth): string[] {
  if (h.mode === "off") return []
  const list = [h.problem, accounts[h.account], h.sendProblem, h.aiProblem,
    h.link.phase === "failed" ? "As mensagens não chegam: " + (h.link.problem || "sem conexão com a Cloudflare") : h.link.problem,
    h.quality === "RED" && "Qualidade do número: baixa", h.quality === "YELLOW" && "Qualidade do número: média",
    h.budgetMicroUsd > 0 && h.spentMicroUsd >= h.budgetMicroUsd ? "Limite mensal da OpenAI atingido" : h.budgetMicroUsd > 0 && h.spentMicroUsd >= h.budgetMicroUsd * 0.8 && "OpenAI acima de 80% do limite mensal",
    h.sendLimit > 0 && h.sends >= h.sendLimit && "Limite de envios em 24 horas atingido"]
  return list.filter(text => !!text) as string[]
}
