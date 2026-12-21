import type { Draft } from "./recipes.ts"
import type { Method } from "./cash.ts"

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

export type Guide = {
  stage: "draft" | "review" | "confirmed"
  cart: GuideCart
  total?: number
  summary?: string
  messageId?: number
}
