import { Prisma } from "../../generated/prisma/client.ts"
import { share } from "../../src/analysis.ts"
import { creditDays, equalParts } from "../../src/financial/model.ts"
import { type LoosePurchase, type OrderInput, type OrderRow, type OrderView, type PurchaseState, type PurchasesView, type ReceiveInput } from "../../src/financial/purchasing.ts"
import { financialDate } from "../../src/finance.ts"
import { money } from "../../src/ticketLabels.ts"
import { db } from "../db.ts"
import { stockReceipt } from "../inventory.ts"
import { bumpStock, expiryDate, lockStock, move } from "../stock.ts"
import { assertOpen, br, by, check, date, dayOf, reais, record, text, today, units, type Operator, type Tx } from "./common.ts"
import { createBill, creditBalance } from "./bills.ts"
import { postEntry } from "./entries.ts"

const D = Prisma.Decimal
const quantity = (value: string, message = "Confira as quantidades.") => {
  check(/^\d{1,9}([.,]\d{1,3})?$/.test(value), message)
  return new D(value.replace(",", "."))
}
export const stockCategory = "estoque"

async function lockOrder(tx: Tx, id: number) {
  await tx.$queryRaw`SELECT id FROM "PurchaseOrder" WHERE id = ${id} FOR UPDATE`
  const order = await tx.purchaseOrder.findUnique({ where: { id }, include: { lines: { orderBy: { position: "asc" }, include: { ingredient: true, category: true } }, supplier: true } })
  check(order, "Compra não encontrada.")
  return order
}

export async function saveOrder(tx: Tx, who: Operator, input: OrderInput & { id?: number; version?: number; state: "request" | "draft" }) {
  check(input.lines.length && input.lines.length <= 100, "Adicione pelo menos um item.")
  check(input.state === "request" || input.supplierId, "Escolha o fornecedor.")
  if (input.supplierId) check((await tx.supplier.findUnique({ where: { id: input.supplierId } }))?.active, "Escolha um fornecedor ativo.")
  const ids = input.lines.flatMap(l => l.ingredientId ?? []), used = input.lines.flatMap(l => l.categoryId ?? [])
  const items = new Map((await tx.ingredient.findMany({ where: { id: { in: ids } } })).map(i => [i.id, i]))
  const categories = new Map((await tx.financeCategory.findMany({ where: { id: { in: used } } })).map(c => [c.id, c]))
  const lines = input.lines.map((line, position) => {
    const item = line.ingredientId ? items.get(line.ingredientId) : undefined, category = line.categoryId ? categories.get(line.categoryId) : undefined
    check(line.ingredientId ? item && item.mergedIntoId === null : category && !category.archivedAt && !category.income && !category.automatic && !category.restricted, "Escolha o ingrediente ou a categoria de cada item.")
    const packs = quantity(line.packs), perPack = quantity(line.perPack)
    check(packs.gt(0) && perPack.gt(0) && packs.mul(perPack).decimalPlaces() <= 3 && packs.mul(perPack).lt(1e9), "Confira a conversão de unidades.")
    return { position, ingredientId: item?.id ?? null, categoryId: item ? null : category!.id, description: text(line.description).slice(0, 120) || (item?.name ?? category!.name), unit: text(line.unit).slice(0, 30), packs, perPack, price: reais(line.priceCents) }
  })
  const data = { supplierId: input.supplierId, status: input.state, expectedOn: input.expectedOn ? date(input.expectedOn) : null, freight: reais(input.freightCents), other: reais(input.otherCents), discount: reais(input.discountCents),
    invoice: text(input.invoice).slice(0, 60), notes: input.notes.trim().slice(0, 1000), termDays: input.termDays }
  if (!input.id) {
    const row = await tx.purchaseOrder.create({ data: { ...by(who), ...data, lines: { create: lines } } })
    await record(tx, who, input.state === "request" ? "Lista de compras criada" : "Compra criada", "Compra #" + row.id, lines.length + " itens")
    return row.id
  }
  const order = await lockOrder(tx, input.id)
  check(order.version === input.version, "A compra mudou. Confira e tente novamente.")
  check(["request", "draft"].includes(order.status), "Este pedido já foi feito.")
  await tx.purchaseOrderLine.deleteMany({ where: { orderId: order.id } })
  await tx.purchaseOrder.update({ where: { id: order.id }, data: { ...data, version: { increment: 1 }, lines: { create: lines } } })
  await record(tx, who, "Compra alterada", "Compra #" + order.id, lines.length + " itens")
  return order.id
}

/** Freight, other costs and discount are shared by price, so the stock carries what the goods really cost. */
export async function placeOrder(tx: Tx, who: Operator, id: number, version: number, on: string) {
  await lockStock(tx)
  const order = await lockOrder(tx, id)
  check(order.version === version, "A compra mudou. Confira e tente novamente.")
  check(["request", "draft"].includes(order.status), "Este pedido já foi feito.")
  check(order.supplier?.active, "Escolha um fornecedor ativo.")
  check(order.lines.every(l => l.price.gt(0)), "Informe o preço de cada item.")
  check(on <= today(), "A data do pedido não pode ser futura.")
  const prices = order.lines.map(l => units(l.price)), total = prices.reduce((a, b) => a + b, 0) + units(order.freight) + units(order.other) - units(order.discount)
  check(total > 0, "O desconto passa do valor da compra.")
  const landed = share(total, prices)
  for (const [i, line] of order.lines.entries()) {
    check(landed[i] > 0, "O desconto passa do valor de um item.")
    let purchaseId: number | undefined
    if (line.ingredient) {
      check(line.ingredient.tracked, "Cadastre o saldo de " + line.ingredient.name + " no Estoque antes de comprar.")
      const amount = line.packs.mul(line.perPack)
      purchaseId = (await tx.purchase.create({ data: { ingredientId: line.ingredient.id, supplierId: order.supplier.id, quantity: amount, total: reais(landed[i]), reference: (order.invoice || "Pedido " + id).slice(0, 160), actor: who.actor, billed: true } })).id
    }
    await tx.purchaseOrderLine.update({ where: { id: line.id }, data: { landed: reais(landed[i]), purchaseId } })
  }
  await tx.purchaseOrder.update({ where: { id }, data: { status: "ordered", orderedOn: date(on), version: { increment: 1 } } })
  await bumpStock(tx)
  await record(tx, who, "Pedido de compra feito", "Compra #" + id + " · " + order.supplier.name, money(total / 100))
}

async function finishOrder(tx: Tx, id: number) {
  if (!await tx.purchaseOrderLine.count({ where: { orderId: id, closed: false } }))
    await tx.purchaseOrder.update({ where: { id }, data: { status: await tx.purchaseReceipt.count({ where: { orderId: id, items: { some: { quantity: { gt: 0 } } } } }) ? "closed" : "canceled" } })
}
/** The rest of a line will not come. */
export async function closeLine(tx: Tx, line: { id: number; orderId: number }) {
  await tx.purchaseOrderLine.update({ where: { id: line.id }, data: { closed: true } })
  await finishOrder(tx, line.orderId)
}

/**
 * One delivery: stock, cost, supplier price and the bill, in one transaction. What was refused at the door enters none of
 * them and stays to be delivered. The value of each delivery comes from the running total, so all of them add up to the order.
 */
export async function receiveGoods(tx: Tx, who: Operator, input: ReceiveInput) {
  await lockStock(tx)
  const order = await lockOrder(tx, input.orderId)
  check(order.status === "ordered", "Esta compra não espera entrega.")
  check(input.receivedOn <= today(), "A data do recebimento não pode ser futura.")
  await assertOpen(tx, input.receivedOn)
  const invoice = text(input.invoice).slice(0, 60)
  const receipt = await tx.purchaseReceipt.create({ data: { ...by(who), orderId: order.id, receivedOn: date(input.receivedOn), invoice, note: text(input.note).slice(0, 240), value: 0 } })
  const byCategory = new Map<string, number>()
  let value = 0, moved = 0
  for (const entry of input.lines) {
    const line = order.lines.find(l => l.id === entry.lineId)
    check(line, "Item não encontrado.")
    const amount = quantity(entry.quantity), refused = quantity(entry.refused)
    if (amount.isZero() && refused.isZero()) continue
    check(!line.closed, line.description + " já foi encerrado.")
    check(refused.isZero() || text(entry.reason), "Informe o motivo da recusa.")
    const whole = line.packs.mul(line.perPack), received = line.received.plus(amount)
    check(received.lte(whole) && line.received.plus(refused).lte(whole), "Quantidade acima do saldo de " + line.description + ".")
    const worth = (q: Prisma.Decimal) => Math.round(line.landed!.times(100).times(q).div(whole).toNumber())
    const part = worth(received) - worth(line.received)
    let movementId: number | undefined
    if (amount.gt(0) && line.purchaseId) { movementId = (await stockReceipt(tx, by(who), line.purchaseId, amount, invoice ? "NF " + invoice : "Compra #" + order.id, expiryDate(entry.expiresOn))).id }
    await tx.purchaseReceiptItem.create({ data: { receiptId: receipt.id, lineId: line.id, quantity: amount, refused, reason: text(entry.reason).slice(0, 240), value: reais(part), movementId } })
    await tx.purchaseOrderLine.update({ where: { id: line.id }, data: { received, closed: received.eq(whole) } })
    const category = line.ingredientId ? stockCategory : line.categoryId!
    byCategory.set(category, (byCategory.get(category) ?? 0) + part)
    value += part
    moved++
  }
  check(moved, "Informe o que chegou.")
  await tx.purchaseReceipt.update({ where: { id: receipt.id }, data: { value: reais(value) } })
  const splits = [...byCategory].filter(([, cents]) => cents > 0).map(([categoryId, cents]) => ({ categoryId, costCenterId: null, cents }))
  if (value > 0 && input.bill.mode === "create") {
    const days = creditDays(input.receivedOn, order.termDays), parts = equalParts(value, days.length)
    const installments = input.bill.installments ?? days.map((dueOn, i) => ({ dueOn, cents: parts[i] }))
    await createBill(tx, who, { receivable: false, description: "Compra #" + order.id, supplierId: order.supplierId, customerId: null, courierId: null, party: "", issuedOn: input.receivedOn, competenceOn: input.receivedOn, document: "",
      invoice: invoice || order.invoice, notes: "", estimated: false, splits, installments: installments.filter(i => i.cents > 0) }, { receiptId: receipt.id, internal: true })
  } else if (value > 0 && input.bill.mode === "link") {
    const { billId } = input.bill
    await tx.$queryRaw`SELECT id FROM "Bill" WHERE id = ${billId} FOR UPDATE`
    const bill = await tx.bill.findUnique({ where: { id: billId } })
    check(bill && !bill.canceledAt && !bill.receivable && !bill.receiptId && bill.supplierId === order.supplierId, "Escolha uma conta deste fornecedor, sem outra compra.")
    check(units(bill.total) === value, "A conta tem " + money(units(bill.total) / 100) + " e a mercadoria recebida " + money(value / 100) + ".")
    await assertOpen(tx, dayOf(bill.competenceOn))
    // The goods are now in stock and become a cost when consumed. Keeping the expense too would count them twice.
    const rows = new Map((await tx.financeCategory.findMany({ where: { id: { in: splits.map(s => s.categoryId) } } })).map(c => [c.id, c]))
    await tx.billSplit.deleteMany({ where: { billId } })
    await tx.billSplit.createMany({ data: splits.map((s, position) => { const c = rows.get(s.categoryId)!; return { billId, position, categoryId: c.id, amount: reais(s.cents), categoryName: c.name, line: c.line, cashClass: c.cashClass, fixed: c.fixed } }) })
    await tx.bill.update({ where: { id: billId }, data: { receiptId: receipt.id, version: { increment: 1 } } })
  }
  await tx.purchaseOrder.update({ where: { id: order.id }, data: { version: { increment: 1 }, invoice: order.invoice || invoice } })
  await finishOrder(tx, order.id)
  await bumpStock(tx)
  await record(tx, who, "Mercadoria recebida", "Compra #" + order.id + " · " + (order.supplier?.name ?? ""), [money(value / 100), br(input.receivedOn), invoice && "NF " + invoice].filter(Boolean).join(" · "))
  return receipt.id
}

export async function closeOrder(tx: Tx, who: Operator, id: number, version: number, reason: string) {
  await lockStock(tx)
  const order = await lockOrder(tx, id)
  check(order.version === version, "A compra mudou. Confira e tente novamente.")
  check(!["closed", "canceled"].includes(order.status), "Compra já encerrada.")
  check(text(reason), "Informe o motivo.")
  await tx.purchaseOrderLine.updateMany({ where: { orderId: id }, data: { closed: true } })
  await tx.purchase.updateMany({ where: { orderLine: { orderId: id }, closed: false }, data: { closed: true, version: { increment: 1 } } })
  await finishOrder(tx, id)
  await tx.purchaseOrder.update({ where: { id }, data: { reason: text(reason).slice(0, 240), version: { increment: 1 } } })
  await bumpStock(tx)
  await record(tx, who, order.status === "ordered" ? "Saldo da compra cancelado" : "Compra cancelada", "Compra #" + id, text(reason))
}

/** Goods that go back after entering the stock. They leave at the average cost, and the supplier owes what was charged. */
export async function returnGoods(tx: Tx, who: Operator, input: { purchaseId: number; quantity: string; on: string; reason: string }) {
  await lockStock(tx)
  const purchase = await tx.purchase.findUnique({ where: { id: input.purchaseId }, include: { ingredient: true, returns: true } })
  check(purchase, "Compra não encontrada.")
  check(text(input.reason), "Informe o motivo.")
  check(input.on <= today(), "A data não pode ser futura.")
  await assertOpen(tx, input.on)
  const amount = quantity(input.quantity), before = purchase.returns.reduce((sum, r) => sum.plus(r.quantity), new D(0))
  check(amount.gt(0) && before.plus(amount).lte(purchase.received), "Quantidade maior que a recebida nesta compra.")
  check(amount.lte(purchase.ingredient.onHand), "Quantidade maior que o saldo físico.")
  const worth = (q: Prisma.Decimal) => Math.round(purchase.total.times(100).times(q).div(purchase.quantity).toNumber())
  const value = worth(before.plus(amount)) - worth(before)
  await move(tx, by(who), purchase.ingredient, { kind: "supplierReturn", purchaseId: purchase.id, delta: amount.negated(), reason: text(input.reason).slice(0, 160) })
  const movement = await tx.stockMovement.findFirstOrThrow({ where: { purchaseId: purchase.id, kind: "supplierReturn" }, orderBy: { id: "desc" } })
  const row = await tx.supplierReturn.create({ data: { ...by(who), purchaseId: purchase.id, on: date(input.on), quantity: amount, value: reais(value), reason: text(input.reason).slice(0, 240), movementId: movement.id } })
  if (value) {
    await tx.$queryRaw`SELECT id FROM "Supplier" WHERE id = ${purchase.supplierId} FOR UPDATE`
    await tx.supplierCredit.create({ data: { ...by(who), supplierId: purchase.supplierId, amount: reais(value), on: date(input.on), reason: "Devolução de " + purchase.ingredient.name, returnId: row.id } })
  }
  await bumpStock(tx)
  await record(tx, who, "Devolução a fornecedor", purchase.ingredient.name, [amount.toString().replace(".", ",") + " " + purchase.ingredient.unit, money(value / 100), text(input.reason)].join(" · "))
}

/** The supplier paid a credit back in money. */
export async function cashCredit(tx: Tx, who: Operator, input: { supplierId: number; cents: number; account: string; on: string; note: string }) {
  const available = await creditBalance(tx, input.supplierId)
  check(input.cents > 0 && input.cents <= available, "Crédito disponível: " + money(available / 100) + ".")
  const { name } = await tx.supplier.findUniqueOrThrow({ where: { id: input.supplierId } })
  const entry = await postEntry(tx, who, { kind: "refund", on: input.on, cents: input.cents, to: input.account, description: "Crédito devolvido · " + name, note: input.note })
  await tx.supplierCredit.create({ data: { ...by(who), supplierId: input.supplierId, amount: reais(-input.cents), on: date(input.on), reason: "Devolvido em dinheiro", entryId: entry.id } })
  await record(tx, who, "Crédito de fornecedor recebido", name, money(input.cents / 100))
}
export async function addCredit(tx: Tx, who: Operator, input: { supplierId: number; cents: number; on: string; reason: string }) {
  check(text(input.reason) && input.cents > 0, "Informe o valor e o motivo.")
  await assertOpen(tx, input.on)
  await creditBalance(tx, input.supplierId)
  const { name } = await tx.supplier.findUniqueOrThrow({ where: { id: input.supplierId } })
  await tx.supplierCredit.create({ data: { ...by(who), supplierId: input.supplierId, amount: reais(input.cents), on: date(input.on), reason: text(input.reason).slice(0, 240) } })
  await record(tx, who, "Crédito de fornecedor", name, money(input.cents / 100) + " · " + text(input.reason))
}

/** A purchase made directly in Estoque, without an order: its bill, or the word that it needs none. */
export async function billLoose(tx: Tx, who: Operator, input: { purchaseId: number; installments: { dueOn: string; cents: number }[] | null; invoice: string }) {
  await tx.$queryRaw`SELECT id FROM "Purchase" WHERE id = ${input.purchaseId} FOR UPDATE`
  const row = await tx.purchase.findUnique({ where: { id: input.purchaseId }, include: { ingredient: true, orderLine: true } })
  check(row && row.closed && !row.billed && !row.orderLine && row.received.gt(0), "Compra indisponível. Atualize a lista.")
  await tx.purchase.update({ where: { id: row.id }, data: { billed: true } })
  if (!input.installments) return void await record(tx, who, "Compra sem conta a pagar", "Compra #" + row.id + " · " + row.ingredient.name)
  const value = Math.round(row.total.times(100).times(row.received).div(row.quantity).toNumber())
  const last = await tx.stockMovement.findFirstOrThrow({ where: { purchaseId: row.id, kind: "receipt" }, orderBy: { id: "desc" } })
  const on = financialDate(last.createdAt.getTime())
  await createBill(tx, who, { receivable: false, description: "Compra de " + row.ingredient.name, supplierId: row.supplierId, customerId: null, courierId: null, party: "", issuedOn: on, competenceOn: on, document: "", invoice: input.invoice || row.reference.slice(0, 60),
    notes: "", estimated: false, splits: [{ categoryId: stockCategory, costCenterId: null, cents: value }], installments: input.installments }, { internal: true })
}

// ---- Reading

const include = { supplier: true, files: { where: { removedAt: null }, omit: { data: true } }, lines: { orderBy: { position: "asc" }, include: { ingredient: { select: { name: true, unit: true } }, category: { select: { name: true } }, items: { select: { refused: true } }, purchase: { select: { returns: { select: { quantity: true } } } } } },
  receipts: { orderBy: { id: "asc" }, include: { bill: { select: { id: true } }, items: { include: { line: { include: { ingredient: { select: { unit: true } } } } } } } } } satisfies Prisma.PurchaseOrderInclude
const totalOf = (o: { lines: { price: Prisma.Decimal }[]; freight: Prisma.Decimal; other: Prisma.Decimal; discount: Prisma.Decimal }) => o.lines.reduce((sum, l) => sum + units(l.price), 0) + units(o.freight) + units(o.other) - units(o.discount)

export async function orderView(id: number): Promise<OrderView | null> {
  const o = await db.purchaseOrder.findUnique({ where: { id }, include })
  if (!o) return null
  return { id: o.id, version: o.version, state: o.status, supplierId: o.supplierId, supplier: o.supplier?.name ?? null, expectedOn: o.expectedOn && dayOf(o.expectedOn), orderedOn: o.orderedOn && dayOf(o.orderedOn), freightCents: units(o.freight), otherCents: units(o.other),
    discountCents: units(o.discount), invoice: o.invoice, notes: o.notes, termDays: o.termDays, total: totalOf(o), received: o.receipts.reduce((sum, r) => sum + units(r.value), 0), actor: o.actor, at: o.createdAt.toISOString(), reason: o.reason,
    late: o.status === "ordered" && !!o.expectedOn && dayOf(o.expectedOn) < today(),
    lines: o.lines.map(l => ({ id: l.id, ingredientId: l.ingredientId, categoryId: l.categoryId, description: l.description, unit: l.unit, packs: l.packs.toString(), perPack: l.perPack.toString(), priceCents: units(l.price), name: l.description, stockUnit: l.ingredient?.unit ?? "un",
      landed: l.landed && units(l.landed), quantity: l.packs.mul(l.perPack).toNumber(), received: l.received.toNumber(), refused: l.items.reduce((sum, i) => sum + i.refused.toNumber(), 0), returned: l.purchase?.returns.reduce((sum, r) => sum + r.quantity.toNumber(), 0) ?? 0, closed: l.closed, purchaseId: l.purchaseId })),
    receipts: o.receipts.map(r => ({ id: r.id, receivedOn: dayOf(r.receivedOn), invoice: r.invoice, note: r.note, value: units(r.value), actor: r.actor, billId: r.bill?.id ?? null,
      lines: r.items.map(i => ({ name: i.line.description, quantity: i.quantity.toNumber(), refused: i.refused.toNumber(), reason: i.reason, unit: i.line.ingredient?.unit ?? "un" })) })),
    files: o.files.map(f => ({ id: f.id, name: f.name, type: f.type, size: f.size, at: f.createdAt.toISOString(), actor: f.actor })) }
}

export async function orderRows(where: Prisma.PurchaseOrderWhereInput, take: number, skip = 0): Promise<OrderRow[]> {
  const rows = await db.purchaseOrder.findMany({ where, orderBy: [{ id: "desc" }], take, skip, include: { supplier: { select: { name: true } }, lines: { orderBy: { position: "asc" }, select: { description: true, price: true } }, receipts: { select: { value: true } } } })
  return rows.map(o => ({ id: o.id, state: o.status, supplier: o.supplier?.name ?? null, orderedOn: o.orderedOn && dayOf(o.orderedOn), expectedOn: o.expectedOn && dayOf(o.expectedOn), total: totalOf(o), received: o.receipts.reduce((sum, r) => sum + units(r.value), 0),
    late: o.status === "ordered" && !!o.expectedOn && dayOf(o.expectedOn) < today(), invoice: o.invoice, items: o.lines.slice(0, 4).map(l => l.description).join(", ") + (o.lines.length > 4 ? ` e mais ${o.lines.length - 4}` : "") }))
}
export async function loosePurchases(): Promise<LoosePurchase[]> {
  const rows = await db.purchase.findMany({ where: { closed: true, billed: false, orderLine: null, received: { gt: 0 } }, orderBy: { id: "asc" }, take: 100, include: { ingredient: true, supplier: true } })
  return rows.map(r => ({ id: r.id, ingredient: r.ingredient.name, unit: r.ingredient.unit, supplier: r.supplier.name, supplierId: r.supplierId, received: r.received.toNumber(), value: Math.round(r.total.times(100).times(r.received).div(r.quantity).toNumber()), reference: r.reference, at: r.createdAt.toISOString() }))
}
export async function purchasesView(state: PurchaseState, offset: number): Promise<PurchasesView> {
  const rows = await orderRows({ status: state }, 51, offset)
  const groups = new Map((await db.purchaseOrder.groupBy({ by: ["status"], _count: true })).map(g => [g.status, g._count]))
  return { rows: rows.slice(0, 50), more: rows.length > 50, loose: await loosePurchases(),
    counts: { request: groups.get("request") ?? 0, draft: groups.get("draft") ?? 0, ordered: groups.get("ordered") ?? 0, closed: groups.get("closed") ?? 0, canceled: groups.get("canceled") ?? 0 } }
}
