import type { FileView } from "./model.ts"

export const purchaseStates = { request: "Lista de compras", draft: "Rascunho", ordered: "A receber", closed: "Encerrada", canceled: "Cancelada" } as const
export type PurchaseState = keyof typeof purchaseStates
export const packUnits = ["Caixa", "Pacote", "Fardo", "Quilograma", "Grama", "Litro", "Mililitro", "Unidade"] as const
/** Stock units in one purchase unit, when it is always the same. */
export const knownPack = (unit: string, stock: string) => unit === "Quilograma" && stock === "g" ? 1000 : unit === "Litro" && stock === "ml" ? 1000
  : (unit === "Grama" && stock === "g") || (unit === "Mililitro" && stock === "ml") || (unit === "Unidade" && stock === "un") ? 1 : null

/** A purchase another screen asks for. It travels as the focus `buy`, in JSON. */
export type PurchaseStart = { supplierId: number | null; lines: { ingredientId: number; unit: string; packs: string; perPack: string }[] }
const typedNumber = (n: number) => String(n).replace(".", ",")
/** A quantity in stock units, as people buy it: in the supplier's packs, or in kg and L. */
export function purchaseLine(ingredientId: number, quantity: number, stock: string, pack?: { unit: string; size: number } | null): PurchaseStart["lines"][number] {
  if (pack) return { ingredientId, unit: pack.unit, packs: typedNumber(Math.ceil(quantity / pack.size - 1e-9)), perPack: typedNumber(pack.size) }
  const unit = stock === "g" ? "Quilograma" : stock === "ml" ? "Litro" : "Unidade", size = knownPack(unit, stock) ?? 1
  return { ingredientId, unit, packs: typedNumber(Math.ceil(quantity / size * 1000 - 1e-9) / 1000), perPack: typedNumber(size) }
}
/** "2 caixas de 24", or nothing when the pack is only a weight. */
export const packsText = (packs: number, pack: { unit: string; size: number }, stock: string) => knownPack(pack.unit, stock) ? ""
  : `${packs.toLocaleString("pt-BR")} ${pack.unit.toLowerCase()}${packs === 1 ? "" : "s"} de ${pack.size.toLocaleString("pt-BR", { maximumFractionDigits: 3 })}`

export type OrderLineInput = { ingredientId: number | null; categoryId: string | null; description: string; unit: string; packs: string; perPack: string; priceCents: number }
export type OrderInput = { supplierId: number | null; expectedOn: string | null; freightCents: number; otherCents: number; discountCents: number; invoice: string; notes: string; termDays: number[]; lines: OrderLineInput[] }
export type OrderLineView = OrderLineInput & { id: number; name: string; stockUnit: string; landed: number | null; quantity: number; received: number; refused: number; returned: number; closed: boolean; purchaseId: number | null }
export type ReceiptView = { id: number; receivedOn: string; invoice: string; note: string; value: number; actor: string; billId: number | null; lines: { name: string; quantity: number; refused: number; reason: string; unit: string }[] }
export type OrderView = Omit<OrderInput, "lines"> & { id: number; version: number; state: PurchaseState; supplier: string | null; orderedOn: string | null; total: number; received: number; actor: string; at: string; reason: string
  late: boolean; lines: OrderLineView[]; receipts: ReceiptView[]; files: FileView[] }
export type OrderRow = Pick<OrderView, "id" | "state" | "supplier" | "orderedOn" | "expectedOn" | "total" | "received" | "late" | "invoice"> & { items: string }
export type LoosePurchase = { id: number; ingredient: string; unit: string; supplier: string; supplierId: number; received: number; value: number; reference: string; at: string }
export type PurchasesView = { rows: OrderRow[]; more: boolean; counts: Record<PurchaseState, number>; loose: LoosePurchase[] }
export type ReceiveInput = { orderId: number; receivedOn: string; invoice: string; note: string; lines: { lineId: number; quantity: string; refused: string; reason: string; expiresOn?: string }[]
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
