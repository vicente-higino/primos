import type { Draft } from "./recipes.ts"
import type { Method } from "./cash.ts"

export const aiWithdrawal = "Cliente retirou a autorização para IA"

export type GuideCart = {
  menuVersion: number
  customerVersion?: number
  lines: Draft[]
  notes: string
  type: "Pickup" | "Delivery"
  address: string
  reference: string
  savedLabel?: string
  areaId?: string
  areaVersion: number
  method: Method | ""
}

export type CheckoutIntent = {
  repeat: boolean
  type?: "Pickup" | "Delivery"
  method?: Method
  saved?: boolean
  address?: string
}

export type CartPreview = {
  changes: { name: string; details: string[]; before: number; after: number }[]
  before: number
  after: number
}

export type Guide = {
  recapId?: number
  appliedMessageId?: number
  stage: "draft" | "review" | "confirmed"
  cart: GuideCart
  total?: number
  summary?: string
  messageId?: number
}
