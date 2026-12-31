import type { TunnelStatus } from "../network.ts"
import type { StoreConfig, Switches } from "./config.ts"
import type { Drawable } from "./drawing.ts"
import type { Details } from "./model.ts"
import type { StoreNow } from "./status.ts"

// Shapes the staff API sends to Pedidos online and Gestão → Loja online.
export type StoreDoor = { on: boolean; local: string | null; origin: string | null; problem: string; built: boolean; /** Kept by the installed Primos. Off everywhere else. */ tunnel: TunnelStatus }
export type OnlineRow = {
  id: string; code: string; state: "submitted" | "accepted" | "rejected" | "expired" | "canceled"; details: Details
  /** Paid through the provider before it got here, and whether that money went back. */
  ahead: "paid" | "returning" | "returned" | null
  slot: string | null; promisedAt: string; deadline: string; createdAt: string; decidedAt: string | null; decidedBy: string | null
  issue: string | null; reason: string | null; message: string | null; note: string | null; cancelAsked: boolean
  /** Choices of each line as short texts, by line id. */
  about: Record<string, string[]>
  /** What ran out since it was sent. */
  short: string[]
  /** All of it can be left out, if the customer agrees. */
  without: boolean
  /** The phone matches a customer profile. Not proof of who is ordering. */
  known: { id: number; name: string } | null; linked: boolean
  /** The customer came from a WhatsApp chat and finished in the store. */
  startedInWhatsApp: boolean
  order: { id: string; number: string; status: string; canceled: boolean; heldUntil: string | null; revision: number; pix: { payBy: string; saidAt: string | null } | null } | null
  events: { action: string; detail: string; actor: string; at: string }[]
}
/** Online money to give back, or a refund that did not go through. `send`: it can go through the provider from here. */
export type PixReturn = { kind: "charge" | "refund"; id: string; /** With "#" for an order, or the code of a request that never became one. */ number: string; customer: string; cents: number; reason: string; at: string; reference: string | null; send: boolean }
export type OnlineInbox = { /** Only for whoever may refund. */ returns: PixReturn[]; rows: OnlineRow[]; switches: Switches; /** Which orders are accepted by themselves. */ automatic: { store: boolean; whatsapp: boolean }; /** Null while nothing was published. */ store: StoreNow | null; /** When this was read. The screen's own clock may be some seconds behind it. */ at: string }
/** Sent with every live update, for the notice on general screens. */
/** `on`: the store was published at least once, so its screen has something to show. */
export type OnlineSummary = { on: boolean; waiting: number; deadline: string | null; issues: number; calls: number; /** Online refunds that need someone. */ returns: number }
export type StoreAdmin = {
  draft: StoreConfig; draftVersion: number; published: { version: number; config: StoreConfig } | null
  versions: { version: number; note: string; actor: string; at: string }[]; switches: Switches; problems: string[]; door: StoreDoor; /** New codes come from the provider, which also confirms them. */ pixOnline: boolean; /** Cards can be paid on the provider's page. */ cardsReady: boolean
  /** A publication waiting for its time, and why the last one did not happen. */
  due: { at: string; note: string; actor: string } | null; dueProblem: string
  products: (Drawable & { availability: string })[]; categories: string[]
  /** What the recipes on sale use, by name. */
  ingredients: { id: number; name: string }[]
  methods: { id: string; name: string; category: string; delivery: boolean; pickup: boolean; dineIn: boolean }[]
  areas: { id: string; name: string; feeCents: number; minutes: number }[]; areasPublished: boolean
}
