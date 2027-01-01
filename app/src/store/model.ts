import type { MenuItem, Option } from "../catalog.ts"
import type { Choices } from "../recipes.ts"
import type { Banner, CategoryShow, OrderKind, Picture, TextField } from "./config.ts"
import type { Drawing, Piece } from "./drawing.ts"
import type { Hours, Period } from "./hours.ts"

// Shapes the store's public API sends and receives. Nothing here may carry costs, recipes, stock or staff.

/** The restaurant's neighbourhood, where the store's map opens without an address. */
export const home = { lat: -22.81, lng: -43.323 }

/** A product as customers see it. The price rules of recipes.ts work on it unchanged. */
export type StoreItem = MenuItem & {
  description?: string; aliases?: string; labels?: string[]; pictures?: Picture[]; featured?: boolean
  not?: OrderKind[]; hours?: Period[]; suggest?: string[]
  /** Sold only inside a combo. */
  inside?: boolean
  drawing?: Drawing
}
/** An option or add-on with what it adds to the drawing. Shapes and colours, and a name only for what may be left out. */
export type DrawnOption = Option & { look?: Piece[] }
/** How one kind of order can be placed at this moment. */
export type KindState = {
  now: boolean; later: boolean
  /** Why it cannot be ordered for now. */
  reason: "" | "closed" | "ending" | "paused" | "full"
  opensAt: string | null; closesAt: string | null; until: string | null
}
export type StoreView = {
  version: number; menuVersion: number; preview?: boolean
  name: string; description: string; legalName: string; document: string; phone: string; whatsapp: string; email: string; address: string; instagram: string; facebook: string
  color: string; logo: Picture | null; cover: Picture | null; announcement: string; banners: Banner[]
  texts: Record<TextField, string>; faq: { question: string; answer: string }[]
  /** Open at all. Off shows the menu without orders. */
  accepting: boolean
  kinds: Partial<Record<OrderKind, KindState>>
  hours: { delivery: Hours; pickup: Hours }
  /** Minutes until ready, and until the door for the nearest area. */
  estimate: { pickup: number; delivery: [number, number] | null }
  schedule: boolean; minimumCents: number; feeCents: [number, number] | null
  methods: Partial<Record<OrderKind, StoreMethod[]>>
  offers: { name: string; text: string }[]
  categories: CategoryShow[]; popular: string[]; items: StoreItem[]
  feedback: boolean; accounts: boolean
  /** Customers can sign in with a code sent by e-mail. */
  emailCodes: boolean
  at: string
}

export type Place = {
  street: string; number: string; district: string; city: string; complement: string; cep: string; reference: string; instructions: string
  point: { lat: number; lng: number } | null
}
export type CartLine = { id: string; productId: string; quantity: number; changes: Choices; notes: string }
/** `prepay`: paid before the kitchen starts, by a Pix code or, with `card`, on the provider's page. `first`: through the provider, before the restaurant sees the order. */
export type StoreMethod = { id: string; name: string; cash: boolean; prepay?: boolean; first?: boolean; card?: boolean }
export type CheckInput = {
  kind: OrderKind; lines: CartLine[]; codes: string[]; rewards: { offerId: number; grantId?: number }[]; cashback: number
  point: { lat: number; lng: number } | null; method: string | null; /** Paid before preparation, by Pix or card. */ prepay?: boolean; slot: string | null; visit?: string
}
export type Problem = { code: "item" | "store" | "area" | "minimum" | "limit" | "slot" | "method" | "benefit"; text: string; line?: string }
export type CheckedLine = CartLine & { name: string; unitCents: number; /** Ingredients that ran out, removed from this item. */ without: string[] }
export type Check = {
  menuVersion: number; storeVersion: number; lines: CheckedLine[]; problems: Problem[]
  itemsCents: number; discountCents: number; feeCents: number; feeDiscountCents: number; cashbackCents: number; totalCents: number
  offers: { name: string; cents: number; code?: string }[]; refused: { name: string; reason: string; code?: string }[]
  minimumCents: number; area: { name: string; minutes: number } | null
  /** Missing in items for free delivery: 0 when reached, null when there is nothing to promise. */
  freeDeliveryCents: number | null
  /** Minutes from now to the door or the counter. */
  minutes: number
  methods: StoreMethod[]
  slots: { at: string; full: boolean }[]
  benefits?: StoreBenefits
}
/** Balances of the signed-in customer, only with a profile linked by staff. */
export type StoreBenefits = {
  term: string | null; points: number; cashbackCents: number; tier: string | null
  cards: { name: string; stamps: number; needed: number; reward: string }[]
  rewards: { offerId: number; grantId?: number; name: string; points: number; missing: number }[]
  coupons: { code: string; name: string; endsOn: string | null }[]
}
export type SubmitInput = CheckInput & {
  /** Both made by the browser before sending, and kept until there is an answer. */
  id: string; token: string
  name: string; phone: string; place: Place | null; notes: string; tenderedCents: number | null
  expectedCents: number; menuVersion: number; link: string
  /** The customer confirmed a second order equal to a recent one. */
  again?: boolean
}

/** An order that started in a WhatsApp chat, for the only browser that may see it. `noted`: the chat has a note about the item, which stays there. */
export type LinkedLine = CartLine & { name: string; cents: number; noted?: true }
export type LinkedView = { id: string; until: string; lines: LinkedLine[]; /** Orders are not taken in the chat now, and when they are again, if known. Null while they are. */ closed: string | null }
/** `conflict`: the items changed in the chat too, and only the customer says which are right. */
export type Returned = { state: "returned" } | { state: "conflict"; revision: string; chat: string[]; store: string[] }
export type Step = "sent" | "confirmed" | "paid" | "scheduled" | "preparing" | "ready" | "dispatched" | "done"
export type Track = {
  /** Made at the restaurant's Totem: its code is the order's number, and the counter answers for it. */ totem?: true
  code: string; kind: OrderKind; state: /** Not paid yet, and unknown to the restaurant. */ "paying" | "submitted" | "accepted" | "rejected" | "expired" | "canceled" | "failed" | "returned"
  steps: { key: Step; label: string; at: string | null; done: boolean }[]
  /** What the customer reads first. */
  title: string; detail: string
  number: string | null; createdAt: string; updatedAt: string; deadline: string | null
  /** When it should arrive or be ready. */
  expectedAt: string | null; slot: string | null
  lines: { productId: string; quantity: number; name: string; changes: Choices; notes: string; cents: number; about: string[] }[]
  itemsCents: number; discountCents: number; cashbackCents: number; feeCents: number; feeDiscountCents: number; totalCents: number
  offers: { name: string; cents: number }[]
  payment: string; paid: boolean
  /** While the restaurant waits for the Pix. The code goes away when the time ends, unless the customer said it was paid. */
  pix: { code: string | null; cents: number; name: string; payBy: string; said: boolean; /** The provider confirms it without anyone. */ automatic: boolean; /** The code is being made. */ preparing: boolean
    /** By card instead: the provider's page, once there is one, and what happened there. */ card?: { url: string | null; state: "preparing" | "open" | "review" | "refused" | "failed" | "over" } } | null
  address: string; table: string
  canCancel: boolean; cancelAsked: boolean; canRate: boolean; canRepeat: boolean
}
export type StoreAccountView = {
  name: string; phone: string; email: string | null; linked: boolean; addresses: (Place & { label: string })[]; favorites: Favorite[]
  passkeys: { id: string; createdAt: string; usedAt: string | null }[]; sessions: { id: string; agent: string; createdAt: string; current: boolean }[]
  benefits: StoreBenefits | null; marketing: boolean | null
}
/** A code is on its way. `attempt` stays in the browser that asked: the code works only with it. */
export type EmailAttempt = { attempt: string; minutes: number; again: number }
/** `name`: the address is confirmed and has no account yet, so the same code goes again with a name. */
export type EmailResult = { ok: true } | { need: "name" }
/** A product liked, or a combination kept to order again. */
export type Favorite = { id: string; productId: string; name: string; changes: Choices; notes: string }
export type PastOrder = { id: string; code: string; at: string; kind: OrderKind; state: Track["state"]; open: boolean; totalCents: number; items: string; lines: CartLine[] }

export const events = {
  visit: "Visitas", menu: "Cardápio visto", product: "Produto visto", search: "Buscas", nothing: "Buscas sem resultado", add: "Colocado no carrinho", remove: "Retirado do carrinho",
  checkout: "Finalização iniciada", ready: "Dados preenchidos", suggest: "Sugestão vista", suggested: "Sugestão aceita",
} as const
export type EventKind = keyof typeof events

/** Two readable groups, without letters that look alike. */
export const codeLetters = "ACDEFHJKLMNPQRTUVWXY34679"

/** What the customer agreed to, kept with the request. */
export type Details = {
  name: string; phone: string; kind: OrderKind; lines: CheckedLine[]; notes: string
  place: Place | null; area: { id: string; name: string; minutes: number } | null
  method: StoreMethod | null; tenderedCents: number | null
  itemsCents: number; discountCents: number; feeCents: number; feeDiscountCents: number; cashbackCents: number; totalCents: number
  offers: Check["offers"]; asked: { codes: string[]; rewards: { offerId: number; grantId?: number }[]; cashback: number }
  prep: number; travel: number; table: string | null
}
