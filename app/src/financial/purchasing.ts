import type { FileView } from "./model.ts"

export const purchaseStates = { request: "Lista de compras", draft: "Rascunho", ordered: "A receber", closed: "Encerrada", canceled: "Cancelada" } as const
export type PurchaseState = keyof typeof purchaseStates
export const packUnits = ["Caixa", "Pacote", "Fardo", "Quilograma", "Grama", "Litro", "Mililitro", "Unidade"] as const
/** Stock units in one purchase unit, when it is always the same. */
export const knownPack = (unit: string, stock: string) => unit === "Quilograma" && stock === "g" ? 1000 : unit === "Litro" && stock === "ml" ? 1000
  : (unit === "Grama" && stock === "g") || (unit === "Mililitro" && stock === "ml") || (unit === "Unidade" && stock === "un") ? 1 : null

export type OrderLineInput = { ingredientId: number | null; categoryId: string | null; description: string; unit: string; packs: string; perPack: string; priceCents: number }
export type OrderInput = { supplierId: number | null; expectedOn: string | null; freightCents: number; otherCents: number; discountCents: number; invoice: string; notes: string; termDays: number[]; lines: OrderLineInput[] }
export type OrderLineView = OrderLineInput & { id: number; name: string; stockUnit: string; landed: number | null; quantity: number; received: number; refused: number; returned: number; closed: boolean; purchaseId: number | null }
export type ReceiptView = { id: number; receivedOn: string; invoice: string; note: string; value: number; actor: string; billId: number | null; lines: { name: string; quantity: number; refused: number; reason: string; unit: string }[] }
export type OrderView = Omit<OrderInput, "lines"> & { id: number; version: number; state: PurchaseState; supplier: string | null; orderedOn: string | null; total: number; received: number; actor: string; at: string; reason: string
  late: boolean; lines: OrderLineView[]; receipts: ReceiptView[]; files: FileView[] }
export type OrderRow = Pick<OrderView, "id" | "state" | "supplier" | "orderedOn" | "expectedOn" | "total" | "received" | "late" | "invoice"> & { items: string }
export type LoosePurchase = { id: number; ingredient: string; unit: string; supplier: string; supplierId: number; received: number; value: number; reference: string; at: string }
export type PurchasesView = { rows: OrderRow[]; more: boolean; counts: Record<PurchaseState, number>; loose: LoosePurchase[] }
export type ReceiveInput = { orderId: number; receivedOn: string; invoice: string; note: string; lines: { lineId: number; quantity: string; refused: string; reason: string }[]
  bill: { mode: "create"; installments?: { dueOn: string; cents: number }[] } | { mode: "link"; billId: number } | { mode: "none" } }

export type SupplierFields = { name: string; legalName: string; document: string; contact: string; phone: string; whatsapp: string; email: string; address: string; termDays: number[]; leadDays: number | null; minimumCents: number | null; notes: string; active: boolean }
export type SupplierItemInput = { ingredientId: number; reference: string; unit: string; perPack: string }
export type SupplierRow = { id: number; version: number; name: string; contact: string; phone: string; active: boolean; open: number; overdue: number; credit: number; lastOn: string | null }
export type SupplierView = SupplierFields & { id: number; version: number; items: (SupplierItemInput & { name: string; stockUnit: string })[]
  open: number; overdue: number; paid: number; credit: number; purchased: number; orders: number; average: number | null; lastOn: string | null; lead: { days: number; count: number; late: number } | null
  months: { month: string; total: number }[]; ingredients: { id: number; name: string; unit: string; quantity: number; total: number; times: number }[]
  prices: { ingredientId: number; name: string; unit: string; on: string; price: number }[]
  credits: { id: number; on: string; amount: number; reason: string; actor: string }[]; recent: OrderRow[] }
/** Price of one stock unit at each supplier, from what was really received. */
export type PriceComparison = { ingredientId: number; name: string; unit: string; offers: { supplierId: number; supplier: string; price: number; average: number; on: string; times: number }[] }[]
