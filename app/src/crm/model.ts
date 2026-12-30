import type { OrderSource } from "../domain.ts"
import type { Guard, Priced } from "./engine.ts"
import type { Definitions, OfferKind, Standing, Status } from "./offers.ts"
import type { Changes, Peak } from "./habits.ts"
import type { Rhythm } from "./rhythm.ts"
import type { SegmentRules } from "./segments.ts"

// Shapes the server sends to Clientes, Promoções and Novo pedido.

export const channels = {
  marketing: "Ofertas e novidades", whatsapp: "Ofertas pelo WhatsApp", sms: "Ofertas por SMS", email: "Ofertas por e-mail",
  orders: "Avisos do pedido", loyalty: "Avisos de fidelidade", expiry: "Lembrete de vencimento", birthday: "Campanhas de aniversário",
} as const
export type Channel = keyof typeof channels
export const channelList = Object.keys(channels) as Channel[]
export const consentSources = { counter: "No balcão", phone: "Por telefone", form: "Formulário assinado", message: "Mensagem do cliente", request: "Pedido do titular", store: "Conta na loja online", merge: "União de cadastros", anonymized: "Anonimização" } as const
export type ConsentSource = keyof typeof consentSources
export type ConsentState = { channel: Channel; granted: boolean; at: string; source: string; policy: string; actor: string }

export const customerStatuses = { active: "Ativo", inactive: "Inativo", archived: "Arquivado", restricted: "Restrito" } as const
export type CustomerStatus = keyof typeof customerStatuses
export const preferenceKinds = { favorite: "Favorito", remove: "Sempre sem", add: "Sempre com", flavor: "Sabor", crust: "Borda", drink: "Bebida", delivery: "Entrega", payment: "Pagamento", allergy: "Alergia informada" } as const
export type PreferenceKind = keyof typeof preferenceKinds
export type Preference = { kind: PreferenceKind; text: string }
export const origins = ["Indicação", "Passou na frente", "Instagram", "Google", "iFood", "Panfleto", "Outro"] as const
export const tones = { neutral: "Cinza", ok: "Verde", info: "Azul", warning: "Amarelo", danger: "Vermelho", new: "Roxo" } as const
export type Tone = keyof typeof tones
export type Tag = { id: number; name: string; tone: Tone; archived: boolean; version: number; customers?: number }

export type Phone = { phone: string; label: string }
export type SavedAddress = { label: string; address: string; reference: string; point?: { lat: number; lng: number }; instructions?: string; archived?: boolean; areaId?: string
  street?: string; number?: string; complement?: string; district?: string; city?: string; state?: string; cep?: string }
export type ProfileFields = {
  name: string; phone: string; shared: boolean; preferredName: string; business: boolean; whatsapp: string; email: string; document: string
  birthday: { day: number; month: number; year: number | null } | null; origin: string; preferredSource: OrderSource | null; preferredMethod: string | null
  status: CustomerStatus; phones: Phone[]; addresses: SavedAddress[]; preferences: Preference[]; tagIds: number[]
}
export type Balance = { available: number; pending: number; reserved: number; debt: number; expiring: { on: string; amount: number } | null }
export type CardProgress = { offerId: number; name: string; stamps: number; needed: number; reward: string }
export type GrantView = { id: number; offerId: number; name: string; source: string; expiresOn: string | null; state: "available" | "reserved" | "used" | "canceled" | "expired" }
export type TierView = { name: string; tone: string; id: string; benefits: string; next: { name: string; spentCents: number; orders: number } | null; spentCents: number; orders: number; heldUntil: string | null; lapsesOn: string | null } | null
export type Loyalty = { enrolled: boolean; term: string | null; points: Balance; cashback: Balance; cards: CardProgress[]; grants: GrantView[]; tier: TierView; referralCode: string | null; programs: { points: boolean; cashback: boolean; cards: boolean; tiers: boolean; referral: boolean; enrollment: boolean } }
export type CustomerRow = { id: number; name: string; phone: string; status: CustomerStatus; tags: number[]; purchases: number; spentCents: number | null; lastOn: string | null; /** Null without purchases. */ rhythm: RhythmView | null }
/** Usual days between purchases, null while the history is short, and the sentence with the customer's own numbers. */
export type RhythmView = { status: Rhythm; usual: number | null; text: string }
export type CustomerPage = { rows: CustomerRow[]; total: number; more: boolean; /** The group asked for, and why each one is in it. */ group?: { label: string; why: string } }
export type Profile = ProfileFields & {
  id: number; version: number; registeredOn: string | null; anonymized: boolean; mergedInto: number | null; merged: { id: number; name: string; mergeId: number; at: string }[]
  loyalty: Loyalty; consents: ConsentState[]; coupons: CouponRow[]; notes: { id: number; body: string; restricted: boolean; actor: string; at: string }[]
  credit: { balance: number; limit: number; blocked: boolean } | null
  addressUse: { address: string; orders: number; lastOn: string }[]
  duplicates: DuplicatePair[]
}

export const timelineKinds = { orders: "Pedidos", payments: "Pagamentos", points: "Pontos e selos", cashback: "Cashback", benefits: "Cupons e recompensas", credit: "Fiado", notes: "Observações", profile: "Cadastro", consent: "Permissões" } as const
export type TimelineKind = keyof typeof timelineKinds
export type TimelineEntry = { key: string; kind: TimelineKind; at: string; title: string; detail: string; cents: number | null; actor: string | null; orderId: string | null; number: string | null }
export type Timeline = { rows: TimelineEntry[]; next: string | null }

export type Counted = { name: string; count: number }
export type CustomerStats = {
  orders: number; canceled: number; firstOn: string | null; lastOn: string | null; daysSince: number | null; daysBetween: number | null
  grossCents: number | null; netCents: number | null; ticketCents: number | null; discountCents: number | null; cashbackCents: number | null; contributionCents: number | null; contributionMissing: number
  products: Counted[]; combinations: Counted[]; changes: Counted[]; sources: Counted[]; methods: Counted[]; weekdays: Counted[]; hours: Counted[]; delivery: number; pickup: number; dineIn: number; withBenefit: number
  /** Taken with the items: chosen options and add-ons, apart. */
  options: Counted[]; extras: Counted[]
  rhythm: RhythmView | null; peak: Peak | null; trend: Changes; recentCents: { last30: number; last90: number; last365: number } | null
}

export type SegmentRow = { id: number; name: string; dynamic: boolean; rules: SegmentRules | null; archived: boolean; version: number; count: number }
export type DuplicatePair = { a: { id: number; name: string; phone: string }; b: { id: number; name: string; phone: string }; reasons: string[] }
export type MergeSide = { id: number; version: number; fields: ProfileFields; orders: number; spentCents: number; points: number; cashback: number; stamps: { name: string; amount: number }[]; grants: number; coupons: number; debt: number; notes: number; tags: string[]; consents: ConsentState[] }
export type MergePreview = { target: MergeSide; source: MergeSide; problem: string | null; result: { points: number; cashback: number; debt: number; orders: number; consents: { channel: Channel; granted: boolean }[] } }

export type OfferRow<K extends OfferKind = OfferKind> = {
  id: number; kind: K; name: string; status: Status; standing: Standing; version: number; revision: number; campaignId: number | null; changed: boolean
  /** The published terms, or the draft while there are none. */
  definition: Definitions[K]; draft: Definitions[K] | null; summary: string; uses: number; discountCents: number; image: boolean; updatedBy: string; at: string
}
export type CouponRow = { id: number; code: string; offerId: number; offer: string; batch: string; source: string; customerId: number | null; customer: string | null; segmentId: number | null; startsOn: string | null; endsOn: string | null
  maxUses: number | null; perCustomer: number | null; perDay: number | null; minCents: number | null; maxDiscountCents: number | null; status: "active" | "paused" | "canceled" | "used" | "expired" | "scheduled"; uses: number; discountCents: number; revenueCents: number }
export const objectives = { acquire: "Atrair novos clientes", recover: "Recuperar clientes inativos", frequency: "Aumentar a frequência", ticket: "Aumentar o ticket médio", product: "Promover produtos", weekday: "Melhorar dias fracos", pickup: "Aumentar retiradas", loyalty: "Fidelizar", repeat: "Incentivar a recompra" } as const
export type Objective = keyof typeof objectives
export type CampaignFields = { name: string; description: string; objective: Objective; segmentId: number | null; startsOn: string; endsOn: string; budget: number | null; maxUses: number | null; perCustomer: number | null; owner: string; notes: string }
export type CampaignRow = CampaignFields & { id: number; status: Status; standing: Standing; revision: number; offers: { id: number; name: string; standing: Standing }[]; uses: number; spentCents: number; audience: number | null }

export type ReviewRow = { id: number; kind: string; detail: string; customerId: number | null; customer: string | null; orderId: string | null; number: string | null; at: string; closedAt: string | null; closedBy: string | null; note: string }
export type Template = { id: number; name: string; channel: Channel; purpose: string; body: string; version: number }

export type CrmConfig = {
  /** Safeguards on promotions. Coupons and rewards follow them too; staff discounts have their own limit. */
  guard: Guard
  marginPercent: number | null; marginHard: boolean
  dailyBudget: number | null
  /** Above it, a staff discount needs promotions.override. */
  manualPercent: number
  /** The owner accepted how cashback enters the reports. */
  cashbackPolicy: { by: string; at: string } | null
  policy: string
  printOffers: boolean; printPoints: boolean
  activeDays: number; recoveredDays: number
  rfm: { days: number; recent: number; stale: number; often: number; spentCents: number; minimum: number }
  maxMessagesPerMonth: number
  /** Suggestions while an order is keyed in. Off until a manager turns it on. */
  suggest: boolean
}
export const defaultConfig: CrmConfig = { guard: {}, marginPercent: null, marginHard: false, dailyBudget: null, manualPercent: 1_000, cashbackPolicy: null, policy: "", printOffers: true, printPoints: false,
  activeDays: 30, recoveredDays: 60, rfm: { days: 180, recent: 30, stale: 90, often: 4, spentCents: 30_000, minimum: 20 }, maxMessagesPerMonth: 4, suggest: false }

// ---- Novo pedido and the Caixa

/** What the operator asked for. The server works everything out again. */
export type BenefitRequest = {
  codes: string[]; rewards: { offerId: number; grantId?: number }[]; choices: number[]; cashback: number
  manual?: { percent?: number; cents?: number; reason: string }
  /** Total on the operator's screen, in centavos. Another result is refused, so nobody charges an amount they did not see. */
  expectedCents: number
}
export const noBenefits: Omit<BenefitRequest, "expectedCents"> = { codes: [], rewards: [], choices: [], cashback: 0 }
export type Quote = {
  priced: Priced; earned: { points: number; cashback: number; stamps: number }
  loyalty: Loyalty | null; preferences: Preference[]; warning: string | null
  rewards: { offerId: number; grantId?: number; name: string; text: string; points: number; missing: number; problem: string | null }[]
  choices: { offerId: number; name: string; text: string }[]
  coupons: { code: string; name: string; endsOn: string | null }[]
  /** Methods that would open or close an offer, so the screen asks for one before the total is final. */
  asksMethod: boolean
}
export type TotemQuote = { totalCents: number; items: { name: string; cents: number }[] }
/** Discounts on a saved order, for receipts and lists. Reais, like the order's total. */
export type OrderBenefits = { discount: number; fee: number; cashback: number; items: { kind: string; name: string; amount: number; points: number }[] }
