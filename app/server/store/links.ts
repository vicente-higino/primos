import { randomInt } from "node:crypto"
import { db } from "../db.ts"
import { check, record, type By } from "./state.ts"

const letters = "abcdefghjkmnpqrstuvwxyz23456789"
export const storePath = /^\/(?:c\/[\w-]{1,80}|p\/[\w-]{1,64}|\?tipo=(?:entrega|retirada))?$/
export async function linkList() {
  const rows = await db.storeLink.findMany({ orderBy: { createdAt: "desc" } }), campaigns = await db.campaign.findMany({ select: { id: true, name: true } })
  const visits = await db.storeCount.groupBy({ by: ["link"], where: { kind: "visit", link: { not: "" } }, _sum: { count: true } })
  const sold = await db.$queryRaw<{ link: string; orders: number; cents: number; discount: number }[]>`SELECT o.link, count(*)::int AS orders, coalesce(sum(l.total) * 100, 0)::float8 AS cents, coalesce(sum(l.discount + l."feeDiscount" + l.cashback) * 100, 0)::float8 AS discount
    FROM "OnlineOrder" o JOIN "Order" l ON l.id = o."orderId" WHERE o.link <> '' AND l."canceledAt" IS NULL GROUP BY 1`
  return rows.map(r => { const s = sold.find(x => x.link === r.code); return { code: r.code, name: r.name, path: r.path, campaignId: r.campaignId, campaign: campaigns.find(c => c.id === r.campaignId)?.name ?? null, archived: !!r.archivedAt, createdAt: r.createdAt.toISOString(),
    visits: visits.find(v => v.link === r.code)?._sum.count ?? 0, orders: s?.orders ?? 0, revenueCents: Math.round(s?.cents ?? 0), discountCents: Math.round(s?.discount ?? 0) } })
}
export type LinkRow = Awaited<ReturnType<typeof linkList>>[number]
export async function saveLink(who: By, input: { code: string | null; name: string; path: string; campaignId: number | null }) {
  check(input.name.trim(), "Dê um nome ao link.")
  check(storePath.test(input.path), "Escolha um destino da loja.")
  return db.$transaction(async tx => {
    check(input.campaignId === null || await tx.campaign.count({ where: { id: input.campaignId } }), "Campanha não encontrada.")
    const data = { name: input.name.trim(), path: input.path, campaignId: input.campaignId }, code = input.code ?? Array.from({ length: 6 }, () => letters[randomInt(letters.length)]).join("")
    if (input.code) await tx.storeLink.update({ where: { code }, data }); else await tx.storeLink.create({ data: { ...data, code, actor: who.actor } })
    await record(tx, who, "Link da loja salvo", data.name)
    return code
  })
}
export const archiveLink = (who: By, code: string, archived: boolean) => db.$transaction(async tx => {
  const row = await tx.storeLink.update({ where: { code }, data: { archivedAt: archived ? new Date() : null } })
  await record(tx, who, archived ? "Link arquivado" : "Link reativado", row.name)
})
