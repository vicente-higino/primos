import { channels, consentSources, type Channel, type ReviewRow } from "../../src/crm/model.ts"
import { db } from "../db.ts"
import { check, family, lockCrm, record, type Operator, type Tx } from "./common.ts"
import { consentsOf, readFull, fieldsOf } from "./profiles.ts"
import { debtsOf, give, lotsOf, take } from "./wallet.ts"
import { eraseOnline, onlineCopy } from "../store/personal.ts"
import { eraseWhatsapp, phonesOf, whatsappCopy } from "../messaging/live/privacy.ts"

/** Everything kept about one customer, for the person who asked for it. Notes staff wrote about them are part of it. */
export async function customerCopy(tx: Tx, who: Operator, id: number) {
  const row = await readFull(tx, id)
  check(row, "Cliente não encontrado.")
  const ids = await family(tx, id), own = { customerId: { in: ids } }
  const orders = await tx.order.findMany({ where: own, orderBy: { createdAt: "asc" }, include: { lines: { orderBy: { position: "asc" }, select: { name: true, quantity: true, notes: true } }, delivery: { select: { address: true, reference: true, phone: true } }, benefits: { where: { state: { not: "released" } }, select: { name: true } } } })
  const wallet = await tx.walletEntry.findMany({ where: own, orderBy: { id: "asc" }, select: { currency: true, kind: true, amount: true, createdAt: true, expiresOn: true } })
  const history = await tx.consent.findMany({ where: own, orderBy: { id: "asc" } }), tags = await tx.tag.findMany({ where: { id: { in: row.tags.map(t => t.tagId) } }, select: { name: true } })
  const notes = await tx.customerNote.findMany({ where: { ...own, removedAt: null }, orderBy: { id: "asc" }, select: { body: true, createdAt: true } }), credit = await tx.creditEntry.findMany({ where: own, orderBy: { id: "asc" }, select: { kind: true, amount: true, createdAt: true } })
  const lojaOnline = await onlineCopy(tx, ids), whatsapp = await whatsappCopy(tx, ids)
  await record(tx, who, "Dados do cliente exportados", "Cliente #" + id, "", { customerId: id })
  const { tagIds: _, ...fields } = fieldsOf(row)
  return { geradoEm: new Date().toISOString(), lojaOnline, whatsapp, cadastro: fields, registradoEm: row.registeredAt, etiquetas: tags.map(t => t.name), observacoes: notes,
    permissoes: history.map(c => ({ canal: channels[c.channel as Channel], permitiu: c.granted, origem: consentSources[c.source as keyof typeof consentSources] ?? c.source, em: c.createdAt })),
    pedidos: orders.map(o => ({ numero: o.number, em: o.createdAt, total: o.total, cancelado: !!o.canceledAt, observacao: o.notes, itens: o.lines, entrega: o.delivery, beneficios: o.benefits.map(b => b.name) })), saldos: wallet, fiado: credit }
}
/** What stops an anonymization, and what would be kept. */
export async function anonymizeCheck(tx: Tx | typeof db, id: number) {
  const ids = await family(tx, id), debt = (await tx.creditEntry.aggregate({ where: { customerId: { in: ids } }, _sum: { amount: true } }))._sum.amount
  const open = await tx.order.count({ where: { customerId: { in: ids }, canceledAt: null, status: { not: "completed" } } }), [{ bills }] = await tx.$queryRaw<{ bills: number }[]>`SELECT count(*)::int AS bills FROM "Bill" b JOIN "BillInstallment" i ON i."billId" = b.id WHERE b."customerId" = ANY(${ids}) AND b."canceledAt" IS NULL AND i.amount > (SELECT coalesce(sum(settled), 0) FROM "BillPayment" WHERE "installmentId" = i.id)`
  return { problems: [open && "Há pedidos em andamento.", debt && !debt.isZero() && "Há saldo de fiado em aberto.", bills && "Há contas a receber em nome do cliente."].filter(Boolean) as string[], orders: await tx.order.count({ where: { customerId: { in: ids } } }) }
}
/**
 * Removes what identifies the person from the profile and from past orders, and keeps amounts, dates and items, which the
 * accounts depend on. Balances end. It cannot be undone here, though older copies still hold the data.
 */
export async function anonymize(tx: Tx, who: Operator, body: { customerId: number; version: number; reason: string }) {
  check(body.reason.trim(), "Informe o pedido ou o motivo.")
  await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${body.customerId} FOR NO KEY UPDATE`
  await lockCrm(tx)
  const row = await tx.customer.findUnique({ where: { id: body.customerId } })
  check(row && row.version === body.version && row.mergedIntoId === null && !row.anonymizedAt, "Cadastro alterado em outra tela. Reabra o cliente.")
  const { problems } = await anonymizeCheck(tx, row.id)
  check(!problems.length, problems.join(" "))
  const ids = await family(tx, row.id), orders = (await tx.order.findMany({ where: { customerId: { in: ids } }, select: { id: true } })).map(o => o.id)
  const phones = await phonesOf(tx, ids)
  const names = (await tx.customer.findMany({ where: { id: { in: ids } }, select: { name: true } })).map(c => c.name)
  for (const c of await consentsOf(tx, row.id)) if (c.granted) await tx.consent.create({ data: { customerId: row.id, channel: c.channel, granted: false, source: "anonymized", policy: "", actor: who.actor } })
  await tx.customer.updateMany({ where: { id: { in: ids } }, data: { name: "Cliente removido", searchName: "", shared: true, phone: "", addresses: [], preferredName: null, whatsapp: null, email: null, birthDay: null, birthMonth: null, birthYear: null, document: null, origin: null, preferences: [], referralCode: null, enrolledAt: null, status: "archived", anonymizedAt: new Date(), version: { increment: 1 } } })
  for (const id of ids) for (const currency of ["points", "cashback", "stamps"] as const) {
    for (const lot of await lotsOf(tx, id, currency)) await take(tx, { customerId: id, currency, offerId: lot.offerId, offerVersion: lot.offerVersion, kind: "expire", amount: lot.left, lotId: lot.id, reason: "Cliente anonimizado", key: "removed:" + lot.id }, who)
    for (const debt of await debtsOf(tx, id, currency)) await give(tx, { customerId: id, currency, offerId: debt.offerId, offerVersion: debt.offerVersion, kind: "adjustment", amount: debt.open, reason: "Cliente anonimizado", key: "removed:" + debt.id }, who)
  }
  // While the numbers are still known.
  await eraseWhatsapp(tx, phones, orders)
  await tx.customerPhone.deleteMany({ where: { customerId: { in: ids } } })
  await tx.customerTag.deleteMany({ where: { customerId: { in: ids } } })
  await tx.segmentMember.deleteMany({ where: { customerId: { in: ids } } })
  await tx.customerNote.updateMany({ where: { customerId: { in: ids } }, data: { body: "Removida", removedAt: new Date(), removedBy: who.actor } })
  await tx.coupon.updateMany({ where: { customerId: { in: ids } }, data: { status: "canceled" } })
  await tx.rewardGrant.updateMany({ where: { customerId: { in: ids }, canceledAt: null, uses: { none: { state: { not: "released" } } } }, data: { canceledAt: new Date(), canceledBy: who.actor } })
  await tx.customerMerge.updateMany({ where: { OR: [{ sourceId: { in: ids } }, { targetId: { in: ids } }] }, data: { before: {}, undoneAt: new Date(), undoneBy: who.actor } })
  await tx.order.updateMany({ where: { id: { in: orders } }, data: { customer: "Cliente removido", contactPhone: null, notes: null } })
  // Kitchen notes often carry a name.
  await tx.orderLine.updateMany({ where: { orderId: { in: orders }, notes: { not: null } }, data: { notes: null } })
  await tx.$executeRaw`UPDATE "OrderCorrection" SET before = jsonb_set(before, '{lines}', (SELECT coalesce(jsonb_agg(l - 'notes'), '[]'::jsonb) FROM jsonb_array_elements(before->'lines') l)) WHERE "orderId" = ANY(${orders}) AND jsonb_typeof(before->'lines') = 'array'`
  await tx.$executeRaw`DELETE FROM "OrderDraft" WHERE (sale->>'customerId')::int = ANY(${ids})`
  await tx.$executeRaw`UPDATE "Delivery" SET phone = '', address = 'Removido', reference = '', "addressParts" = NULL, latitude = NULL, longitude = NULL WHERE "orderId" = ANY(${orders})`
  // Snapshots of corrections and saved slips repeat the same details.
  await tx.$executeRaw`UPDATE "OrderCorrection" SET before = ((before || '{"customer":"Cliente removido"}'::jsonb) - 'delivery' - 'contactPhone' - 'notes') #- '{pricing,facts,customer,birthday}' WHERE "orderId" = ANY(${orders})`
  await tx.$executeRaw`UPDATE "OrderPricing" SET data = jsonb_set(data, '{facts,customer,birthday}', 'null') WHERE "orderId" = ANY(${orders}) AND jsonb_typeof(data->'facts'->'customer') = 'object'`
  await eraseOnline(tx, ids, orders)
  await tx.printJob.updateMany({ where: { orderId: { in: orders } }, data: { content: "Removido", output: null } })
  await tx.$executeRaw`UPDATE "CrmEvent" SET detail = '' WHERE "customerId" = ANY(${ids})`
  // Fiado changes are logged by name in the general history.
  await tx.managementEvent.updateMany({ where: { target: { in: names }, action: { contains: "fiado", mode: "insensitive" } }, data: { target: "Cliente removido" } })
  await record(tx, who, "Cliente anonimizado", "Cliente #" + row.id, body.reason.trim(), { customerId: row.id })
}

/** Who withdrew a permission or asked to be removed, read before a copy replaces the data. */
export async function withdrawals() {
  const refused = await db.$queryRaw<{ id: number; phone: string; channel: string }[]>`SELECT c.id, c.phone, k.channel FROM (SELECT DISTINCT ON ("customerId", channel) "customerId", channel, granted FROM "Consent" ORDER BY "customerId", channel, id DESC) k JOIN "Customer" c ON c.id = k."customerId" WHERE NOT k.granted AND c."anonymizedAt" IS NULL`
  return { refused, removed: (await db.customer.findMany({ where: { anonymizedAt: { not: null }, mergedIntoId: null }, select: { id: true } })).map(c => c.id) }
}
/** An older copy must not bring back a permission someone withdrew. Removed people come back with it, so a manager is told. */
export async function keepWithdrawals(tx: Tx, { refused, removed }: Awaited<ReturnType<typeof withdrawals>>, who: { actor: string }) {
  for (const r of refused) {
    const customer = await tx.customer.findFirst({ where: { OR: [{ id: r.id, phone: r.phone }, { phone: r.phone, shared: false }], anonymizedAt: null }, select: { id: true } })
    const last = customer && await tx.consent.findFirst({ where: { customerId: customer.id, channel: r.channel }, orderBy: { id: "desc" } })
    if (customer && last?.granted) await tx.consent.create({ data: { customerId: customer.id, channel: r.channel, granted: false, source: "request", policy: "", actor: who.actor } })
  }
  for (const id of removed) if (await tx.customer.count({ where: { id, anonymizedAt: null } })) await tx.reviewItem.createMany({ skipDuplicates: true, data: [{ key: "restored:" + id, kind: "Dados restaurados", customerId: id, detail: "Este cliente tinha sido anonimizado e voltou com a cópia. Anonimize de novo." }] })
}

export async function reviewRows(closed: boolean): Promise<ReviewRow[]> {
  const rows = await db.reviewItem.findMany({ where: { closedAt: closed ? { not: null } : null }, orderBy: { id: "desc" }, take: 100 })
  const people = new Map((await db.customer.findMany({ where: { id: { in: rows.flatMap(r => r.customerId ?? []) } }, select: { id: true, name: true } })).map(c => [c.id, c.name])), orders = new Map((await db.order.findMany({ where: { id: { in: rows.flatMap(r => r.orderId ?? []) } }, select: { id: true, number: true } })).map(o => [o.id, o.number]))
  return rows.map(r => ({ id: r.id, kind: r.kind, detail: r.detail, customerId: r.customerId, customer: r.customerId ? people.get(r.customerId) ?? null : null, orderId: r.orderId, number: r.orderId ? orders.get(r.orderId) ?? null : null, at: r.createdAt.toISOString(), closedAt: r.closedAt?.toISOString() ?? null, closedBy: r.closedBy, note: r.note }))
}
export async function closeReview(tx: Tx, who: Operator, body: { id: number; note: string }) {
  check(body.note.trim(), "Escreva o que foi conferido.")
  const { count } = await tx.reviewItem.updateMany({ where: { id: body.id, closedAt: null, kind: { not: "Indicação" } }, data: { closedAt: new Date(), closedBy: who.actor, note: body.note.trim().slice(0, 500) } })
  check(count, "Este caso já foi conferido ou é decidido em Indicações.")
}
