import { Prisma } from "../../generated/prisma/client.ts"
import { documentIssue, plainDocument } from "../../src/financial/model.ts"
import type { PriceComparison, SupplierFields, SupplierItemInput, SupplierRow, SupplierView } from "../../src/financial/purchasing.ts"
import { db } from "../db.ts"
import { check, dayOf, reais, record, text, today, units, type Operator, type Tx } from "./common.ts"
import { installments } from "./bills.ts"
import { orderRows } from "./purchasing.ts"

export async function saveSupplier(tx: Tx, who: Operator, input: { id?: number; version?: number; fields: SupplierFields; items: SupplierItemInput[] }) {
  const { fields: f } = input
  const name = text(f.name), document = plainDocument(f.document)
  check(name && name.length <= 100, "Informe o nome do fornecedor.")
  check(!documentIssue(f.document), documentIssue(f.document))
  check(!f.email.trim() || /^\S+@\S+\.\S+$/.test(f.email.trim()), "Confira o e-mail.")
  check(f.termDays.every((d, i) => d >= 0 && d <= 365 && (!i || d > f.termDays[i - 1])), "Informe os prazos em ordem, como 30, 60.")
  const same = await tx.supplier.findFirst({ where: { id: input.id ? { not: input.id } : undefined, OR: [{ name: { equals: name, mode: "insensitive" } }, ...(document ? [{ document }] : [])] } })
  check(!same, "Já existe um fornecedor com este nome ou documento: " + same?.name + ".")
  const data = { name, legalName: text(f.legalName).slice(0, 140), document, contact: text(f.contact).slice(0, 120), phone: text(f.phone).slice(0, 30), whatsapp: text(f.whatsapp).slice(0, 30), email: f.email.trim().slice(0, 120), address: text(f.address).slice(0, 240),
    termDays: f.termDays, leadDays: f.leadDays, minimumOrder: f.minimumCents === null ? null : reais(f.minimumCents), notes: f.notes.trim().slice(0, 1000), active: f.active }
  let id = input.id
  if (id) {
    const { count } = await tx.supplier.updateMany({ where: { id, version: input.version }, data: { ...data, version: { increment: 1 } } })
    check(count, "O fornecedor mudou em outra tela. Confira e tente novamente.")
  } else id = (await tx.supplier.create({ data })).id
  check(new Set(input.items.map(i => i.ingredientId)).size === input.items.length, "Ingrediente repetido.")
  await tx.supplierItem.deleteMany({ where: { supplierId: id } })
  for (const item of input.items) {
    check(/^\d{1,9}([.,]\d{1,3})?$/.test(item.perPack) && Number(item.perPack.replace(",", ".")) > 0, "Confira a quantidade por embalagem.")
    await tx.supplierItem.create({ data: { supplierId: id, ingredientId: item.ingredientId, reference: text(item.reference).slice(0, 60), unit: text(item.unit).slice(0, 30) || "Unidade", perPack: item.perPack.replace(",", ".") } })
  }
  await record(tx, who, input.id ? "Fornecedor alterado" : "Fornecedor cadastrado", name, f.active ? "" : "Arquivado")
  return id
}

const owed = (sees: boolean) => Prisma.sql`SELECT "supplierId", sum(amount - settled) AS open, sum(amount - settled) FILTER (WHERE "dueOn" < ${today()}::date) AS overdue, sum(settled) AS paid FROM (${installments}) x WHERE NOT receivable AND NOT canceled AND "supplierId" IS NOT NULL AND (${sees} OR NOT restricted) GROUP BY 1`
/** Everything received, with or without an order, by the price really paid. */
const receipts = Prisma.sql`SELECT m.id, p."supplierId", p."ingredientId", (m."createdAt" AT TIME ZONE 'America/Sao_Paulo')::date AS "on", m.delta AS quantity, p.total / p.quantity AS price, p.total / p.quantity * m.delta AS total
  FROM "StockMovement" m JOIN "Purchase" p ON p.id = m."purchaseId" WHERE m.kind = 'receipt'`

export async function supplierRows(sees: boolean): Promise<SupplierRow[]> {
  return db.$queryRaw<SupplierRow[]>`
    SELECT s.id, s.version, s.name, s.contact, s.phone, s.active, round(coalesce(o.open, 0) * 100)::float8 AS open, round(coalesce(o.overdue, 0) * 100)::float8 AS overdue, round(coalesce(c.credit, 0) * 100)::float8 AS credit, to_char(r.last, 'YYYY-MM-DD') AS "lastOn"
    FROM "Supplier" s LEFT JOIN (${owed(sees)}) o ON o."supplierId" = s.id LEFT JOIN (SELECT "supplierId", sum(amount) AS credit FROM "SupplierCredit" GROUP BY 1) c ON c."supplierId" = s.id
      LEFT JOIN (SELECT "supplierId", max("on") AS last FROM (${receipts}) x GROUP BY 1) r ON r."supplierId" = s.id ORDER BY s.active DESC, s.name`
}

export async function supplierView(id: number, sees: boolean): Promise<SupplierView | null> {
  const s = await db.supplier.findUnique({ where: { id }, include: { items: { include: { ingredient: { select: { name: true, unit: true } } } }, credits: { orderBy: { id: "desc" }, take: 50 } } })
  if (!s) return null
  const row = (await supplierRows(sees)).find(r => r.id === id)!
  const [paid] = await db.$queryRaw<{ paid: number }[]>`SELECT round(coalesce(paid, 0) * 100)::float8 AS paid FROM (${owed(sees)}) o WHERE "supplierId" = ${id}`
  const months = await db.$queryRaw<{ month: string; total: number }[]>`SELECT to_char("on", 'YYYY-MM') AS month, round(sum(total) * 100)::float8 AS total FROM (${receipts}) r WHERE "supplierId" = ${id} GROUP BY 1 ORDER BY 1 DESC LIMIT 12`
  const ingredients = await db.$queryRaw<SupplierView["ingredients"]>`SELECT i.id, i.name, i.unit, sum(r.quantity)::float8 AS quantity, round(sum(r.total) * 100)::float8 AS total, count(*)::int AS times FROM (${receipts}) r JOIN "Ingredient" i ON i.id = r."ingredientId" WHERE r."supplierId" = ${id} GROUP BY i.id ORDER BY times DESC, total DESC LIMIT 20`
  const prices = await db.$queryRaw<SupplierView["prices"]>`SELECT i.id AS "ingredientId", i.name, i.unit, to_char(r."on", 'YYYY-MM-DD') AS "on", (r.price * 100)::float8 AS price FROM (${receipts}) r JOIN "Ingredient" i ON i.id = r."ingredientId" WHERE r."supplierId" = ${id} ORDER BY r.id DESC LIMIT 60`
  const [orders] = await db.$queryRaw<{ count: number; total: number; days: number | null; delivered: number; late: number }[]>`
    SELECT count(*)::int AS count, round(coalesce(sum(r.value), 0) * 100)::float8 AS total, avg(r.first - o."orderedOn")::float8 AS days, count(r.first)::int AS delivered, count(*) FILTER (WHERE r.first > o."expectedOn")::int AS late
    FROM "PurchaseOrder" o JOIN (SELECT "orderId", sum(value) AS value, min("receivedOn") AS first FROM "PurchaseReceipt" GROUP BY 1) r ON r."orderId" = o.id WHERE o."supplierId" = ${id}`
  const purchased = (await db.$queryRaw<{ total: number }[]>`SELECT round(coalesce(sum(total), 0) * 100)::float8 AS total FROM (${receipts}) r WHERE "supplierId" = ${id}`)[0].total
  return { id: s.id, version: s.version, name: s.name, legalName: s.legalName, document: s.document, contact: s.contact, phone: s.phone, whatsapp: s.whatsapp, email: s.email, address: s.address, termDays: s.termDays, leadDays: s.leadDays,
    minimumCents: s.minimumOrder && units(s.minimumOrder), notes: s.notes, active: s.active, items: s.items.map(i => ({ ingredientId: i.ingredientId, reference: i.reference, unit: i.unit, perPack: i.perPack.toString(), name: i.ingredient.name, stockUnit: i.ingredient.unit })),
    open: row.open, overdue: row.overdue, credit: row.credit, lastOn: row.lastOn, paid: paid?.paid ?? 0, purchased, orders: orders.count, average: orders.count ? Math.round(orders.total / orders.count) : null,
    lead: orders.delivered && orders.days !== null ? { days: Math.round(orders.days * 10) / 10, count: orders.delivered, late: orders.late } : null, months, ingredients, prices,
    credits: s.credits.map(c => ({ id: c.id, on: dayOf(c.on), amount: units(c.amount), reason: c.reason, actor: c.actor })), recent: await orderRows({ supplierId: id }, 10) }
}

export async function comparePrices(): Promise<PriceComparison> {
  const rows = await db.$queryRaw<{ ingredientId: number; name: string; unit: string; supplierId: number; supplier: string; price: number; average: number; on: string; times: number }[]>`
    SELECT i.id AS "ingredientId", i.name, i.unit, s.id AS "supplierId", s.name AS supplier, (array_agg(r.price ORDER BY r.id DESC))[1]::float8 * 100 AS price, (sum(r.total) / sum(r.quantity))::float8 * 100 AS average, to_char(max(r."on"), 'YYYY-MM-DD') AS "on", count(*)::int AS times
    FROM (${receipts}) r JOIN "Ingredient" i ON i.id = r."ingredientId" JOIN "Supplier" s ON s.id = r."supplierId" WHERE r."on" >= ${today()}::date - 365 GROUP BY i.id, s.id ORDER BY i.name, price`
  const groups = new Map<number, PriceComparison[number]>()
  for (const { ingredientId, name, unit, ...offer } of rows) {
    const group = groups.get(ingredientId) ?? { ingredientId, name, unit, offers: [] }
    group.offers.push(offer)
    groups.set(ingredientId, group)
  }
  return [...groups.values()].sort((a, b) => b.offers.length - a.offers.length || a.name.localeCompare(b.name, "pt-BR"))
}
