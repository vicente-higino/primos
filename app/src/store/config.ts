import type { Hours, Period, SpecialDay, Today } from "./hours.ts"
import { cardProblem } from "./card.ts"
import type { DrawingConfig, FigureChoice } from "./drawing.ts"
import { pixProblem } from "./pix.ts"

/** What a manager publishes in Gestão → Loja online. It names products and methods by their own ids and never holds a price. */
export const orderKinds = ["delivery", "pickup", "table"] as const
export type OrderKind = typeof orderKinds[number]
export const kindLabels: Record<OrderKind, string> = { delivery: "Entrega", pickup: "Retirada", table: "Na mesa" }
export const kindType = { delivery: "Delivery", pickup: "Pickup", table: "Dine in" } as const

export type Picture = { id: string; alt: string; /** Point kept in view when cropped, 0 to 100. */ x: number; y: number }
export type ProductShow = {
  hidden?: boolean; featured?: boolean
  /** Kinds of order it is not sold for. */
  not?: OrderKind[]
  description?: string; /** Other words customers search for. */ aliases?: string
  /** What the restaurant states about it. Never worked out from the recipe. */
  labels?: string[]
  pictures?: Picture[]; hours?: Period[]; position?: number
  /** Products suggested with it. */
  suggest?: string[]
  /** How it is drawn without a photo. Missing follows the category, then the recipe. */
  drawing?: FigureChoice
  /** Ingredient ids of its drawing's layers, from the bottom up. Missing follows the recipe. */
  layers?: number[]
}
export type CategoryShow = { name: string; hidden?: boolean; description?: string; picture?: Picture; drawing?: FigureChoice }
export type Dated = { startsOn: string; endsOn: string }
export type Banner = Dated & { picture: Picture; title: string; path: string }

export const textFields = {
  about: "Sobre o restaurante", pickup: "Instruções de retirada", delivery: "Política de entrega", payment: "Instruções de pagamento",
  cancellation: "Cancelamento", privacy: "Aviso de privacidade", terms: "Termos de uso",
} as const
export type TextField = keyof typeof textFields

export type StoreConfig = {
  name: string; description: string
  /** Company name and CNPJ, shown at the foot of every page. */
  legalName: string; document: string
  phone: string; whatsapp: string; email: string; address: string; instagram: string; facebook: string
  color: string; logo: Picture | null; cover: Picture | null
  announcement: (Dated & { text: string }) | null
  banners: Banner[]
  texts: Record<TextField, string>
  faq: { question: string; answer: string }[]
  kinds: Record<OrderKind, boolean>
  hours: Period[]
  /** Null follows the delivery hours. */
  pickupHours: Period[] | null
  special: SpecialDay[]
  /** Minutes before closing when orders for now end. */
  cutoffMinutes: number
  schedule: { on: boolean; leadMinutes: number; days: number; slotMinutes: number; /** 0 is no limit. */ perSlot: number }
  /** Null uses the Preparo of each product. */
  prepMinutes: number | null
  /** Every limit: 0 is none. */
  limits: { active: number; interval: number; perInterval: number; deliveryPerInterval: number; pickupPerInterval: number; units: number; totalCents: number }
  minimumCents: number
  /** Areas of Entregas, by id. "default" is the standard fee when there are no areas. Missing means it sells. */
  areas: Record<string, { off?: boolean; minimumCents?: number }>
  payments: Record<OrderKind, string[]>
  /** Pix by the restaurant's own key, paid before preparation. `method` is the one of Pagamentos it is recorded with. */
  pix: { on: boolean; key: string; name: string; city: string; method: string; minutes: number }
  /** Card typed on Mercado Pago's page, paid before preparation. */
  card: { on: boolean; method: string; /** The most the customer may choose. 1 is a single payment. */ installments: number; minutes: number }
  /** `automatic` is for ordinary orders and `fromWhatsApp` for those started in a WhatsApp chat and finished here. Neither decides for the other. */
  acceptance: { automatic: boolean; fromWhatsApp: boolean; /** Minutes to answer before a request expires. */ minutes: number }
  categories: CategoryShow[]
  products: Record<string, ProductShow>
  recommend: { on: boolean; history: boolean }
  /** Drawings of the products without a photo, and how each ingredient looks in them. */
  drawings: DrawingConfig
  /** Slips that end with a QR code of the store, and the link it opens. An empty link is the home page. */
  slips: { receipt: boolean; packing: boolean; link: string }
  feedback: boolean
  /** Days before names, phones and addresses leave finished requests. */
  keepDays: number
  /** Lets search engines list the store. */
  indexed: boolean
}

export const defaultConfig: StoreConfig = {
  name: "Primos", description: "", legalName: "", document: "", phone: "", whatsapp: "", email: "", address: "", instagram: "", facebook: "",
  color: "#bb351d", logo: null, cover: null, announcement: null, banners: [],
  texts: { about: "", pickup: "", delivery: "", payment: "", cancellation: "", privacy: "", terms: "" }, faq: [],
  kinds: { delivery: false, pickup: true, table: false }, hours: [], pickupHours: null, special: [], cutoffMinutes: 15,
  schedule: { on: false, leadMinutes: 60, days: 3, slotMinutes: 30, perSlot: 6 }, prepMinutes: null,
  limits: { active: 0, interval: 15, perInterval: 0, deliveryPerInterval: 0, pickupPerInterval: 0, units: 50, totalCents: 100_000 },
  minimumCents: 0, areas: {}, payments: { delivery: [], pickup: [], table: [] }, pix: { on: false, key: "", name: "", city: "", method: "", minutes: 15 }, card: { on: false, method: "", installments: 1, minutes: 30 }, acceptance: { automatic: false, fromWhatsApp: false, minutes: 10 },
  categories: [], products: {}, recommend: { on: true, history: true }, drawings: { on: true, looks: {} }, slips: { receipt: false, packing: false, link: "" }, feedback: true, keepDays: 90, indexed: false,
}

/** Changes of today only. Tables follow pickup, as in the published hours. */
export type TodayHours = { delivery?: Today; pickup?: Today }
export const todayKey = (kind: OrderKind) => kind === "delivery" ? "delivery" : "pickup"
export const hoursOf = (config: Pick<StoreConfig, "hours" | "pickupHours" | "special">, kind: OrderKind, today?: TodayHours | null): Hours =>
  ({ periods: kind !== "delivery" && config.pickupHours ? config.pickupHours : config.hours, special: config.special, ...(today?.[todayKey(kind)] ? { today: today[todayKey(kind)] } : {}) })
export const inDates = ({ startsOn, endsOn }: Dated, day: string) => (!startsOn || startsOn <= day) && (!endsOn || endsOn >= day)

/** Contrast of white text over a colour, as WCAG 2 defines it. Buttons need 4.5. */
export function contrast(color: string) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16) / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05)
}

/** What still stops the store from opening, in the order a manager would solve it. */
export function missingToOpen(config: StoreConfig, facts: { methods: { id: string; category: string; delivery: boolean; pickup: boolean }[]; areas: boolean }) {
  const kinds = orderKinds.filter(k => config.kinds[k])
  return [
    !config.name.trim() && "Informe o nome da loja.",
    !kinds.length && "Ative entrega ou retirada.",
    kinds.some(k => !hoursOf(config, k).periods.length) && "Defina os horários de funcionamento.",
    ...(["delivery", "pickup"] as const).filter(k => config.kinds[k]).map(k => !facts.methods.some(m => m[k] && (config.payments[k].includes(m.id) || (config.pix.on && config.pix.method === m.id) || (config.card.on && config.card.method === m.id))) && `Escolha uma forma de pagamento para ${kindLabels[k].toLowerCase()}.`),
    config.pix.on && pixProblem(config.pix, facts.methods),
    config.card.on && cardProblem(config.card, facts.methods),
    config.kinds.delivery && !facts.areas && "Publique as áreas e a taxa em Entregas → Áreas.",
    (config.kinds.pickup && !config.address.trim()) && "Informe o endereço para retirada.",
    !config.phone.trim() && !config.whatsapp.trim() && "Informe um telefone de contato.",
    contrast(config.color) < 4.5 && "Escolha uma cor mais escura: o texto branco dos botões não fica legível.",
  ].filter((text): text is string => !!text)
}

export const pauses = { all: "Todos os pedidos", delivery: "Só entrega", pickup: "Só retirada" } as const
export type Pause = keyof typeof pauses
/** Switches that act at once, without publishing. */
export type Switches = { accepting: boolean; pause: Pause | null; pausedUntil: string | null; extraPrep: number; extraTravel: number; manualUntil: string | null; today: TodayHours | null }
export type Published = { version: number; config: StoreConfig }

export const rejections = {
  unavailable: ["Produto indisponível", "Um dos produtos acabou."],
  area: ["Fora da área de entrega", "Ainda não entregamos nesse endereço."],
  closing: ["Restaurante encerrando", "O restaurante está encerrando por hoje."],
  capacity: ["Capacidade esgotada", "A cozinha não consegue atender mais pedidos neste momento."],
  address: ["Endereço incompleto", "Não conseguimos confirmar o endereço."],
  payment: ["Pagamento não confirmado", "Não conseguimos confirmar o pagamento."],
  other: ["Outro motivo", "O restaurante não pôde aceitar este pedido."],
} as const
export type Rejection = keyof typeof rejections
