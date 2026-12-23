import type { Prisma } from "../../generated/prisma/client.ts"
import { sameAddress, type Address } from "../../src/customers.ts"
import { channelList, type DuplicatePair, type MergePreview, type MergeSide, type ProfileFields } from "../../src/crm/model.ts"
import { normalize } from "../../src/search.ts"
import { db } from "../db.ts"
import { buys, by, check, family, lockCrm, record, type Operator, type Tx } from "./common.ts"
import { consentsOf, fieldsIssue, fieldsOf, readFull } from "./profiles.ts"
import { balance, give, lotsOf, take } from "./wallet.ts"
import { stored } from "../customers.ts"

const person = { id: true, name: true, phone: true } as const
type Row = { a: number; b: number; phone: boolean; name: boolean; email: boolean; document: boolean; birthday: boolean }
/** Signs that two profiles may be one person. Only a suggestion: a shared number is common in a household. */
async function pairs(only: number | null, limit: number): Promise<DuplicatePair[]> {
  const rows = await db.$queryRaw<Row[]>`WITH c AS (SELECT id, phone, "searchName", email, document, "birthDay", "birthMonth", whatsapp FROM "Customer" WHERE "mergedIntoId" IS NULL AND "anonymizedAt" IS NULL AND status <> 'archived'),
      numbers AS (SELECT id, phone FROM c UNION SELECT id, whatsapp FROM c WHERE whatsapp IS NOT NULL UNION SELECT p."customerId", p.phone FROM "CustomerPhone" p JOIN c ON c.id = p."customerId"),
      found AS (SELECT x.id AS a, y.id AS b, 'phone' AS why FROM numbers x JOIN numbers y ON y.phone = x.phone AND y.id > x.id
        UNION SELECT x.id, y.id, 'email' FROM c x JOIN c y ON y.email = x.email AND y.id > x.id UNION SELECT x.id, y.id, 'document' FROM c x JOIN c y ON y.document = x.document AND y.id > x.id
        UNION SELECT x.id, y.id, 'birthday' FROM c x JOIN c y ON y."searchName" = x."searchName" AND y."birthDay" = x."birthDay" AND y."birthMonth" = x."birthMonth" AND y.id > x.id
        UNION SELECT x.id, y.id, 'name' FROM c x JOIN c y ON y."searchName" = x."searchName" AND y.id > x.id AND x."searchName" LIKE '% %')
    SELECT a, b, bool_or(why = 'phone') AS phone, bool_or(why = 'name') AS name, bool_or(why = 'email') AS email, bool_or(why = 'document') AS document, bool_or(why = 'birthday') AS birthday FROM found
    WHERE ${only}::int IS NULL OR a = ${only} OR b = ${only} GROUP BY a, b ORDER BY count(*) DESC, a, b LIMIT ${limit}`
  const people = new Map((await db.customer.findMany({ where: { id: { in: rows.flatMap(r => [r.a, r.b]) } }, select: person })).map(c => [c.id, c]))
  return rows.map(r => ({ a: people.get(r.a)!, b: people.get(r.b)!, reasons: [r.document && "mesmo documento", r.email && "mesmo e-mail", r.phone && "mesmo telefone", r.name && "mesmo nome", r.birthday && "mesmo aniversário"].filter(Boolean) as string[] }))
}
export const duplicates = () => pairs(null, 200)
export const duplicatesOf = (id: number) => pairs(id, 10)

const debtOf = async (tx: Tx | typeof db, customerId: number) => ((await tx.creditEntry.aggregate({ where: { customerId }, _sum: { amount: true } }))._sum.amount?.times(100).toNumber()) ?? 0
async function side(tx: Tx | typeof db, id: number): Promise<MergeSide | null> {
  const row = await readFull(tx, id)
  if (!row || row.mergedIntoId || row.anonymizedAt) return null
  const [got] = await tx.$queryRaw<{ orders: number; spent: number }[]>`WITH ${buys(await family(tx, id))} SELECT count(*)::int AS orders, coalesce(sum(net), 0)::float8 AS spent FROM buys`
  const cards = await tx.walletEntry.groupBy({ by: ["offerId"], where: { customerId: id, currency: "stamps" }, _sum: { amount: true } }), names = new Map((await tx.offer.findMany({ where: { id: { in: cards.map(c => c.offerId) } }, select: { id: true, name: true } })).map(o => [o.id, o.name]))
  const total = async (currency: "points" | "cashback") => (await tx.walletEntry.aggregate({ where: { customerId: id, currency }, _sum: { amount: true } }))._sum.amount ?? 0
  const tags = await tx.tag.findMany({ where: { id: { in: row.tags.map(t => t.tagId) } }, select: { name: true } })
  return { id, version: row.version, fields: fieldsOf(row), orders: got.orders, spentCents: got.spent, points: await total("points"), cashback: await total("cashback"), stamps: cards.map(c => ({ name: names.get(c.offerId)!, amount: c._sum.amount ?? 0 })).filter(c => c.amount), debt: await debtOf(tx, id),
    grants: await tx.rewardGrant.count({ where: { customerId: id, canceledAt: null, uses: { none: { state: { not: "released" } } } } }), coupons: await tx.coupon.count({ where: { customerId: id, status: "active" } }), notes: await tx.customerNote.count({ where: { customerId: id, removedAt: null } }), tags: tags.map(t => t.name), consents: await consentsOf(tx, id) }
}
/** When both sides said something, a no on either wins. */
const strictest = (a: MergeSide, b: MergeSide) => channelList.flatMap(channel => {
  const [x, y] = [a, b].map(s => s.consents.find(c => c.channel === channel)?.granted)
  return x === undefined && y === undefined ? [] : [{ channel, granted: (x ?? true) && (y ?? true) }]
})
export async function mergePreview(targetId: number, sourceId: number, tx: Tx | typeof db = db): Promise<MergePreview | null> {
  if (targetId === sourceId) return null
  const [target, source] = [await side(tx, targetId), await side(tx, sourceId)]
  if (!target || !source) return null
  const open = await tx.benefitUse.count({ where: { customerId: { in: [targetId, sourceId] }, state: "reserved" } })
  return { target, source, problem: open ? "Um dos clientes tem pedido em aberto com benefícios. Finalize ou cancele o pedido antes." : null,
    result: { points: target.points + source.points, cashback: target.cashback + source.cashback, debt: target.debt + source.debt, orders: target.orders + source.orders, consents: strictest(target, source) } }
}

type Moved = { from: number; to: number; currency: "points" | "cashback" | "stamps"; amount: number }
type Before = { target: ProfileFields; source: ProfileFields; moved: Moved[]; debt: number; coupons: number[]; grants: number[]; referrals: number[]; segments: number[]; children: number[]; after?: number; credit: { limit: string; dueDays: number; blocked: boolean } | null }
/** Moves every open lot with its own expiry, so the total and the days left stay the same. */
async function moveWallet(tx: Tx, from: number, to: number, who: Operator, tag: string, only?: Map<string, number>) {
  const moved: Moved[] = []
  for (const currency of ["points", "cashback", "stamps"] as const) {
    let left = only ? only.get(currency) ?? 0 : Infinity
    for (const lot of await lotsOf(tx, from, currency)) {
      const amount = Math.min(left, lot.left)
      if (amount <= 0) break
      const base = { currency, offerId: lot.offerId, offerVersion: lot.offerVersion, kind: "transfer" as const, amount, reason: "União de cadastros" }
      await take(tx, { ...base, customerId: from, lotId: lot.id, key: `${tag}:out:${lot.id}` }, who)
      await give(tx, { ...base, customerId: to, availableAt: lot.availableAt, expiresOn: lot.expiresOn?.toISOString().slice(0, 10) ?? null, key: `${tag}:in:${lot.id}` }, who)
      moved.push({ from, to, currency, amount }); left -= amount
    }
    // What the profile owes in points goes along too, or joining would erase it.
    const { debt } = await balance(tx, from, currency)
    if (debt > 0 && !only) {
      const [row] = await tx.walletEntry.findMany({ where: { customerId: from, currency, amount: { lt: 0 } }, orderBy: { id: "desc" }, take: 1 })
      const base = { currency, offerId: row.offerId, offerVersion: row.offerVersion, amount: debt, reason: "União de cadastros" }
      await give(tx, { ...base, customerId: from, kind: "transfer", key: `${tag}:debt-in:${currency}` }, who)
      await take(tx, { ...base, customerId: to, kind: "reversal", key: `${tag}:debt-out:${currency}` }, who)
    }
  }
  return moved
}
async function moveDebt(tx: Tx, from: number, to: number, cents: number, who: Operator, reason: string) {
  if (!cents) return
  const amount = cents / 100
  await tx.creditEntry.createMany({ data: [{ ...by(who), customerId: from, kind: "adjustment", amount: -amount, reason }, { ...by(who), customerId: to, kind: "adjustment", amount, reason }] })
}

export async function mergeCustomers(tx: Tx, who: Operator, body: { targetId: number; sourceId: number; targetVersion: number; sourceVersion: number; fields: ProfileFields; expected: { points: number; cashback: number; debt: number } }) {
  const { targetId, sourceId } = body
  check(targetId !== sourceId, "Escolha dois cadastros diferentes.")
  // Always in the same order, so two joins of the same pair cannot wait for each other.
  for (const id of [targetId, sourceId].sort((a, b) => a - b)) await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${id} FOR UPDATE`
  for (const id of [targetId, sourceId].sort((a, b) => a - b)) await tx.$queryRaw`SELECT "customerId" FROM "CreditAccount" WHERE "customerId" = ${id} FOR UPDATE`
  await lockCrm(tx)
  const preview = await mergePreview(targetId, sourceId, tx)
  check(preview, "Um dos cadastros já foi unido ou anonimizado.")
  check(!preview.problem, preview.problem ?? "")
  const { target, source, result } = preview
  check(target.version === body.targetVersion && source.version === body.sourceVersion && result.points === body.expected.points && result.cashback === body.expected.cashback && result.debt === body.expected.debt, "Os cadastros mudaram. Confira a prévia de novo.")
  // Nothing typed on either side is lost: numbers and addresses that were not chosen stay in the list.
  const f = body.fields, numbers = [...f.phones, ...[target, source].flatMap(s => [{ phone: s.fields.phone, label: "" }, ...s.fields.phones])].filter((p, i, all) => p.phone !== f.phone && all.findIndex(q => q.phone === p.phone) === i)
  const addresses = [...f.addresses]
  for (const a of [...target.fields.addresses, ...source.fields.addresses] as Address[]) if (!addresses.some(x => sameAddress(x.address, a.address))) {
    let label = a.label
    for (let n = 2; addresses.some(x => normalize(x.label) === normalize(label)); n++) label = `${a.label.slice(0, 34)} ${n}`
    addresses.push({ ...a, label })
  }
  const fields = { ...f, phones: numbers, addresses }, issue = fieldsIssue(fields)
  check(!issue, issue)
  const { id: mergeId } = await tx.customerMerge.create({ data: { targetId, sourceId, before: {}, actor: who.actor } })
  const ids = async (rows: Promise<{ id: number }[]>) => (await rows).map(r => r.id)
  const moved = await moveWallet(tx, sourceId, targetId, who, "merge:" + mergeId)
  const account = await tx.creditAccount.findUnique({ where: { customerId: sourceId } }), own = await tx.creditAccount.findUnique({ where: { customerId: targetId } })
  if (account && !own) await tx.creditAccount.create({ data: { customerId: targetId, limit: account.limit, dueDays: account.dueDays, blocked: account.blocked } })
  // A block on either side stays, and limits are never added together.
  if (account && own && account.blocked && !own.blocked) await tx.creditAccount.update({ where: { customerId: targetId }, data: { blocked: true, version: { increment: 1 } } })
  await moveDebt(tx, sourceId, targetId, source.debt, who, "União de cadastros")
  const before: Before = { target: target.fields, source: source.fields, moved, debt: source.debt, children: await ids(tx.customer.findMany({ where: { mergedIntoId: sourceId }, select: { id: true } })), credit: own && { limit: own.limit.toFixed(2), dueDays: own.dueDays, blocked: own.blocked },
    coupons: await ids(tx.coupon.findMany({ where: { customerId: sourceId }, select: { id: true } })), grants: await ids(tx.rewardGrant.findMany({ where: { customerId: sourceId }, select: { id: true } })), referrals: await ids(tx.referral.findMany({ where: { referrerId: sourceId, referredId: { not: targetId } }, select: { id: true } })),
    segments: (await tx.segmentMember.findMany({ where: { customerId: sourceId } })).map(s => s.segmentId) }
  await tx.coupon.updateMany({ where: { id: { in: before.coupons } }, data: { customerId: targetId } })
  await tx.rewardGrant.updateMany({ where: { id: { in: before.grants } }, data: { customerId: targetId } })
  await tx.referral.updateMany({ where: { id: { in: before.referrals } }, data: { referrerId: targetId } })
  await tx.segmentMember.createMany({ data: before.segments.map(segmentId => ({ segmentId, customerId: targetId })), skipDuplicates: true })
  for (const c of result.consents) if (target.consents.find(x => x.channel === c.channel)?.granted !== c.granted) await tx.consent.create({ data: { customerId: targetId, channel: c.channel, granted: c.granted, source: "merge", policy: (source.consents.find(x => x.channel === c.channel) ?? target.consents.find(x => x.channel === c.channel))!.policy, actor: who.actor } })
  await tx.customer.updateMany({ where: { mergedIntoId: sourceId }, data: { mergedIntoId: targetId } })
  // The joined profile leaves the number free for the one that stays.
  await tx.customer.update({ where: { id: sourceId }, data: { mergedIntoId: targetId, shared: true, status: "archived", version: { increment: 1 } } })
  const { version: after } = await write(tx, targetId, fields, who.actor)
  await tx.customerMerge.update({ where: { id: mergeId }, data: { before: JSON.parse(JSON.stringify({ ...before, after })) as Prisma.InputJsonObject } })
  await record(tx, who, "Cadastros unidos", "Cliente #" + targetId, `Cliente #${sourceId} · ${result.orders} pedidos · ${result.points} pontos`, { customerId: targetId })
  return targetId
}
async function write(tx: Tx, id: number, f: ProfileFields, actor: string) {
  const tags = (await tx.tag.findMany({ where: { id: { in: f.tagIds } }, select: { id: true } })).map(t => ({ tagId: t.id }))
  return tx.customer.update({ where: { id }, select: { version: true }, data: { name: f.name.trim(), searchName: normalize(f.name), phone: f.phone, shared: f.shared, preferredName: f.preferredName || null, business: f.business, whatsapp: f.whatsapp || null, email: f.email || null, document: f.document || null, birthDay: f.birthday?.day ?? null, birthMonth: f.birthday?.month ?? null, birthYear: f.birthday?.year ?? null,
    origin: f.origin || null, preferredSource: f.preferredSource, preferredMethod: f.preferredMethod, status: f.status, addresses: (f.addresses as Address[]).map(stored) as unknown as Prisma.InputJsonArray, preferences: f.preferences, actor, version: { increment: 1 },
    phones: { deleteMany: {}, create: f.phones.map(p => ({ phone: p.phone, label: p.label })) }, tags: { deleteMany: {}, create: tags } } })
}

/** Separates two profiles again. Refused once the joined balance was spent, since there would be nothing left to give back. */
export async function undoMerge(tx: Tx, who: Operator, body: { id: number }) {
  const row = await tx.customerMerge.findUnique({ where: { id: body.id } })
  check(row && !row.undoneAt, "Esta união já foi desfeita.")
  const { sourceId, targetId } = row, before = row.before as unknown as Before
  for (const id of [targetId, sourceId].sort((a, b) => a - b)) await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${id} FOR UPDATE`
  await lockCrm(tx)
  const target = await tx.customer.findUniqueOrThrow({ where: { id: targetId } })
  check(target.mergedIntoId === null && !target.anonymizedAt, "O cadastro principal foi unido a outro depois. Desfaça a outra união antes.")
  check(!await tx.benefitUse.count({ where: { customerId: { in: [sourceId, targetId] }, state: "reserved" } }), "Há pedido em aberto com benefícios. Finalize ou cancele o pedido antes.")
  const back = new Map<string, number>()
  for (const m of before.moved) back.set(m.currency, (back.get(m.currency) ?? 0) + m.amount)
  for (const [currency, amount] of back) {
    const held = (await lotsOf(tx, targetId, currency as "points")).reduce((sum, l) => sum + l.left, 0)
    check(held >= amount, "Parte do saldo unido já foi usada. A união não pode ser desfeita.")
  }
  check(!before.debt || await debtOf(tx, targetId) >= before.debt, "Parte da dívida unida já foi paga. A união não pode ser desfeita.")
  await moveWallet(tx, targetId, sourceId, who, "undo-merge:" + row.id, back)
  await moveDebt(tx, targetId, sourceId, before.debt, who, "União desfeita")
  if (before.credit) await tx.creditAccount.update({ where: { customerId: targetId }, data: { blocked: before.credit.blocked, version: { increment: 1 } } })
  await tx.coupon.updateMany({ where: { id: { in: before.coupons } }, data: { customerId: sourceId } })
  await tx.rewardGrant.updateMany({ where: { id: { in: before.grants } }, data: { customerId: sourceId } })
  await tx.referral.updateMany({ where: { id: { in: before.referrals } }, data: { referrerId: sourceId } })
  // Changes made after the join are kept. Otherwise both return exactly as they were.
  const untouched = target.version === before.after
  if (untouched) await write(tx, targetId, before.target, who.actor)
  await tx.customer.updateMany({ where: { id: { in: before.children } }, data: { mergedIntoId: sourceId } })
  await tx.customer.update({ where: { id: sourceId }, data: { mergedIntoId: null, shared: before.source.shared || (!untouched && target.phone === before.source.phone), status: before.source.status, version: { increment: 1 } } })
  await tx.customerMerge.update({ where: { id: row.id }, data: { undoneAt: new Date(), undoneBy: who.actor } })
  // Permissions stay as they are on both sides: joined ones were already the strictest.
  await record(tx, who, "União desfeita", "Cliente #" + targetId, "Cliente #" + sourceId, { customerId: targetId })
  return sourceId
}
