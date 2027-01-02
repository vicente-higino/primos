import type { SettingsView } from "../settings.ts"
import type { RestaurantOrder } from "../domain.ts"
import type { Point } from "../areas.ts"
import type { Shown } from "./corrections.ts"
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
  | { from: "agent" | "staff"; outboundId: number; state: OutboundState; problem: string; actor: string; canResolve: boolean; /** Whoever approves it may write it another way. */ mayEdit?: boolean; /** The customer wrote after it, and the agent has not read that yet. It cannot be approved. */ late?: boolean; /** Buttons the customer sees under it. */ buttons?: string[] })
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
/** Beside the draft, for whoever supervises. Lines as the customer would read them. */
export type Reading = {
  /** What the customer's last message put in the order, and what it took out. */ added: string[]; gone: string[]
  /** What is still to be told before a summary. */ missing: string[]
  /** What the agent is asking about, or could not read. */ doubt: string | null
  /** The two readings of the whole conversation, when they are not the same order. */ pair: [string[], string[]] | null
  /** The conversation could not be read a second time, so nobody checked the summary. */ alone: boolean
}
export type ChatView = ChatRow & {
  /** Chosen by the customer in the store while a person had the chat. The draft stays as it was until somebody uses them. */
  returned: { at: string; lines: OrderLine[]; text: string[] } | null
  alerts: ChatAlert[]; reading: Reading
  draft: OrderDraft; methods: OrderMethod[]
  /** Until when free text may be sent, or null when it may not. */
  openUntil: string | null
  cart: string[]
  quote: { text: string; expiresAt: string; totalCents: number } | null
  /** Sent in the store from this chat, and not an order yet. */
  online: { code: string; paying: boolean; cents: number } | null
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
export type WhatsappView = { health: WhatsappHealth; chats: ChatRow[]; next: string | null; counts: ChatCounts; /** Who waits longest and nobody else has, whatever is shown. */ upNext: ChatRow[]; agents: string[] }

/** Minutes after which a wait stands out, and after which it is too long. */
export const waitLimits = { long: 5, late: 15 } as const
export function waitOf(since: string, now: number): { text: string; level: "new" | "long" | "late" } {
  const minutes = Math.max(0, Math.floor((now - Date.parse(since)) / 60_000)), hours = Math.floor(minutes / 60), days = Math.floor(hours / 24)
  return { level: minutes >= waitLimits.late ? "late" : minutes >= waitLimits.long ? "long" : "new",
    text: "Aguardando há " + (days > 1 ? days + " dias" : hours ? hours + " h" + (minutes % 60 && hours < 24 ? " " + minutes % 60 + " min" : "") : minutes ? minutes + " min" : "menos de 1 min") }
}
/** For the menu and the alert of every general screen. Counts conversations, as the filters do. */
export type WhatsappSummary = { on: boolean; needs: number; waiting: number; approvals: number; problems: number; alert: string }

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
  /** Counted since 2026-12-31. A day closed before has none, and is left out of these figures. */ more?: MoreFigures
}
export const noFigures: DayFigures = { chats: 0, orders: 0, alone: 0, canceled: 0, handoffs: {}, corrected: 0, replies: [...replyLimits.map(() => 0), 0], calls: 0, microUsd: 0 }
export type MoreFigures = {
  /** Every counted answer together, for the average. */ replySeconds: number
  /** Conversations handed over, by how long until somebody of the team did something, as in teamLimits, and those nobody took up. */ teamWaits: number[]; teamSeconds: number; untouched: number
  /** Questions of the agent before each order, and the same question twice in a row. */ questions: number; repeated: number
  /** Conversations with a summary nobody confirmed, and no order or person after it. */ unconfirmed: number
  /** Sendings without a confirmation, or not delivered. */ unsure: number
}
export const noMore: MoreFigures = { replySeconds: 0, teamWaits: [0, 0, 0, 0, 0], teamSeconds: 0, untouched: 0, questions: 0, repeated: 0, unconfirmed: 0, unsure: 0 }
/** Minutes that end each group of waits for the team. */
export const teamLimits = [2, 5, 15, 60] as const
/** What a manager may say a mistake of the agent was. */
export const mistakeKinds = { product: "Item errado", quantity: "Quantidade", detail: "Adicional ou opção", removal: "Ingrediente tirado", pizza: "Pizza", type: "Entrega ou retirada", method: "Pagamento", address: "Endereço", question: "Pergunta à toa", handoff: "Chamou a equipe à toa", other: "Outro" } as const
export type MistakeKind = keyof typeof mistakeKinds
/** The kinds that say something of the order. The others have no order to compare in the tests. */
export const orderKinds: MistakeKind[] = ["product", "quantity", "detail", "removal", "pizza", "type", "method"]
/** A first guess, from what the team changed. The manager says what it was. */
export function kindOf(before: Snapshot, after: Snapshot, changed: string[]): MistakeKind {
  const units = (s: Snapshot) => s.lines.reduce((all, l) => all.set(l.name, (all.get(l.name) ?? 0) + l.quantity), new Map<string, number>()), a = units(before), b = units(after)
  if (changed.includes("items")) {
    if ([...a.keys()].sort().join() !== [...b.keys()].sort().join()) return "product"
    if ([...a].some(([name, n]) => b.get(name) !== n)) return "quantity"
    const keys = (s: Snapshot, test: (key: string) => boolean) => s.lines.flatMap(l => Array.from({ length: l.quantity }, () => l.name + Object.entries(l.changes).filter(([k]) => test(k)).map(e => e.join("=")).sort().join())).sort().join("|"), differ = (test: (key: string) => boolean) => keys(before, test) !== keys(after, test)
    return differ(k => /metade/.test(k)) ? "pizza" : differ(k => k.startsWith("-")) ? "removal" : "detail"
  }
  return changed.includes("type") ? "type" : changed.includes("method") ? "method" : changed.includes("address") ? "address" : "other"
}
export type Snapshot = { lines: { name: string; quantity: number; changes: Record<string, string> }[]; type: "Delivery" | "Pickup" | null; method: string | null }
export const verdicts = { agent: "Erro do atendente", customer: "Cliente mudou", other: "Outro motivo" } as const
export type Verdict = keyof typeof verdicts
/** What the customer wrote before a correction. `sure`: the agent wrote what was corrected on reading it. Otherwise it is only what came before. */
export type CorrectionSource = { sure: boolean; said: { at: string; text: string }[]; reply: string | null; /** The order so far as an example, one message in each line and the answers marked, for the manager to check. */ talk: string }
/** Letters of an example, with the answers of the agent. */
export const exampleLimit = 6000
export type Correction = { id: number; /** Null once the conversation was erased. */ source: CorrectionSource | null; /** Null once the conversation was erased. */ chatId: number | null; at: string; actor: string; sent: "customer" | "kitchen" | "marked"; before: Shown; after: Shown; changed: string[]; verdict: Verdict | null; /** Said by the manager, or the first guess while nobody did. */ kind: MistakeKind; example: string; /** Version of Primos that fixed this mistake. */ fixed?: string }
/** Every case in the period. Only opening a case brings its messages, example and orders. */
export type CorrectionSummary = Pick<Correction, "id" | "at" | "verdict" | "kind" | "sent" | "fixed"> & { subject: string }
export type Performance = { days: ({ day: string } & DayFigures)[]; corrections: CorrectionSummary[]; /** Ready to download across all periods. */ examples: number; /** Of those, not downloaded yet and still to be fixed. */ fresh: number }
export const changedText: Record<string, string> = { items: "itens", type: "entrega ou retirada", method: "pagamento", address: "endereço", name: "nome", notes: "observação" }
/** The days together. */
export const sumFigures = (days: DayFigures[]): DayFigures => days.reduce((sum, d) => ({ chats: sum.chats + d.chats, orders: sum.orders + d.orders, alone: sum.alone + d.alone, canceled: sum.canceled + d.canceled, corrected: sum.corrected + d.corrected, calls: sum.calls + d.calls, microUsd: sum.microUsd + d.microUsd,
  handoffs: Object.entries(d.handoffs).reduce((all, [reason, n]) => ({ ...all, [reason]: (all[reason] ?? 0) + n }), sum.handoffs), replies: sum.replies.map((n, i) => n + (d.replies[i] ?? 0)) }), noFigures)
/** The later figures, only of the days that have them, with what they are a share of. Null when none has. */
export function sumMore(days: DayFigures[]): (MoreFigures & { orders: number; answers: number }) | null {
  const own = days.filter(d => d.more)
  if (!own.length) return null
  const add = (a: number[], b: number[]) => a.map((n, i) => n + (b[i] ?? 0))
  return own.reduce((sum, d) => ({ orders: sum.orders + d.orders, answers: sum.answers + d.replies.reduce((a, b) => a + b, 0), replySeconds: sum.replySeconds + d.more!.replySeconds, teamWaits: add(sum.teamWaits, d.more!.teamWaits), teamSeconds: sum.teamSeconds + d.more!.teamSeconds, untouched: sum.untouched + d.more!.untouched,
    questions: sum.questions + d.more!.questions, repeated: sum.repeated + d.more!.repeated, unconfirmed: sum.unconfirmed + d.more!.unconfirmed, unsure: sum.unsure + d.more!.unsure }), { ...noMore, orders: 0, answers: 0 })
}
/** The group where the middle one falls, from 0. Null when there is nothing. */
export function middle(groups: number[]): number | null {
  const all = groups.reduce((a, b) => a + b, 0)
  let seen = 0
  return all ? groups.findIndex(n => (seen += n) * 2 >= all) : null
}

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
