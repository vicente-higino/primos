import { Prisma } from "../../generated/prisma/client.ts"
import { db } from "../db.ts"
import type { Tx } from "./state.ts"

/** Takes the person out of what they sent and keeps items, prices and dates. */
const erase = (tx: Tx | typeof db, which: Prisma.Sql) => tx.$executeRaw`UPDATE "OnlineOrder" o SET note = NULL, message = NULL, issue = NULL, digest = '',
  details = (o.details || '{"name":"","phone":"","notes":"","place":null}'::jsonb) || jsonb_build_object('lines', (SELECT coalesce(jsonb_agg(l || '{"notes":""}'::jsonb ORDER BY n), '[]'::jsonb) FROM jsonb_array_elements(o.details->'lines') WITH ORDINALITY x(l, n)))
  WHERE ${which}`
/** For an anonymized customer: the account ends and the online orders keep only what was sold. */
export async function eraseOnline(tx: Tx, customerIds: number[], orderIds: string[]) {
  const accounts = (await tx.storeAccount.findMany({ where: { customerId: { in: customerIds } }, select: { id: true } })).map(a => a.id)
  await erase(tx, Prisma.sql`o."orderId" = ANY(${orderIds}) OR o."accountId" = ANY(${accounts})`)
  await tx.orderFeedback.updateMany({ where: { online: { OR: [{ orderId: { in: orderIds } }, { accountId: { in: accounts } }] } }, data: { comment: "" } })
  await tx.storeLinkCode.deleteMany({ where: { customerId: { in: customerIds } } })
  await tx.storeAccount.deleteMany({ where: { id: { in: accounts } } })
}
export async function onlineCopy(tx: Tx, customerIds: number[]) {
  const rows = await tx.storeAccount.findMany({ where: { customerId: { in: customerIds } }, include: { orders: { select: { code: true, createdAt: true, state: true, details: true }, orderBy: { createdAt: "asc" } } } })
  return rows.map(a => ({ nome: a.name, telefone: a.phone, enderecos: a.addresses, favoritos: a.favorites, criadaEm: a.createdAt, pedidos: a.orders.map(o => ({ codigo: o.code, em: o.createdAt, situacao: o.state, dados: o.details })) }))
}
/** Personal details of finished requests go after the days the owner chose. An order keeps its own, as every order does. */
export async function forgetOld(days: number, now = new Date()) {
  const before = new Date(+now - days * 86_400_000)
  return erase(db, Prisma.sql`o.state <> 'submitted' AND o."createdAt" < ${before} AND o.details->>'phone' || (o.details->>'name') <> '' AND (o."orderId" IS NULL OR EXISTS (SELECT FROM "Order" l WHERE l.id = o."orderId" AND (l."canceledAt" IS NOT NULL OR l.status = 'completed')))`)
}

export type Doors = { passkeys: Map<string, number>; accounts: Map<number, number | null>; last: number }
/** Who could sign in here before a copy replaces the data. */
export async function doors(): Promise<Doors> {
  const [{ last }] = await db.$queryRaw<{ last: number }[]>`SELECT CASE WHEN is_called THEN last_value ELSE 0 END::int AS last FROM "StoreAccount_id_seq"`
  return { last, passkeys: new Map((await db.storePasskey.findMany({ select: { id: true, accountId: true } })).map(k => [k.id, k.accountId])), accounts: new Map((await db.storeAccount.findMany({ select: { id: true, customerId: true } })).map(a => [a.id, a.customerId])) }
}
/** A copy never opens a door closed since: accounts erased, keys removed and profiles unlinked here stay so. */
export async function keepClosed(tx: Tx, { passkeys, accounts, last }: Doors) {
  for (const row of await tx.storeAccount.findMany({ where: { id: { lte: last } }, include: { passkeys: { select: { id: true } } } })) {
    if (!accounts.has(row.id)) { await tx.onlineOrder.updateMany({ where: { accountId: row.id }, data: { accountId: null } }); await tx.storeAccount.delete({ where: { id: row.id } }); continue }
    const gone = row.passkeys.filter(k => passkeys.get(k.id) !== row.id).map(k => k.id)
    if (gone.length) await tx.storePasskey.deleteMany({ where: { id: { in: gone } } })
    if (row.customerId !== null && accounts.get(row.id) !== row.customerId) await tx.storeAccount.update({ where: { id: row.id }, data: { customerId: null } })
  }
}
