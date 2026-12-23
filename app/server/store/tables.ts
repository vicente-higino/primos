import { randomBytes, randomInt, randomUUID } from "node:crypto"
import { db } from "../db.ts"
import { check, record, StoreError, type By } from "./state.ts"

export const visitHours = 5
const open = () => ({ closedAt: null, expiresAt: { gt: new Date() } })
/** Tables, who is open and what they asked for. The PIN is for staff to tell the party. */
export async function tableList() {
  const rows = await db.storeTable.findMany({ orderBy: { name: "asc" }, include: { visits: { where: open(), orderBy: { openedAt: "desc" }, take: 1, include: { calls: { where: { doneAt: null }, orderBy: { id: "asc" } }, _count: { select: { orders: { where: { state: "accepted" } } } } } } } })
  return rows.map(({ id, name, code, archivedAt, visits: [visit] }) => ({ id, name, code, archived: !!archivedAt,
    visit: visit ? { pin: visit.pin, openedAt: visit.openedAt.toISOString(), expiresAt: visit.expiresAt.toISOString(), orders: visit._count.orders, blocked: visit.misses >= maximumMisses, calls: visit.calls.map(c => ({ id: c.id, kind: c.kind as "help" | "bill", at: c.createdAt.toISOString() })) } : null }))
}
export type TableRow = Awaited<ReturnType<typeof tableList>>[number]
export const saveTable = (who: By, id: number | null, name: string) => db.$transaction(async tx => {
  check(name.trim(), "Informe o nome da mesa.")
  check(!await tx.storeTable.count({ where: { name: name.trim(), NOT: id === null ? undefined : { id } } }), "Já existe uma mesa com este nome.")
  if (id === null) { check(await tx.storeTable.count() < 200, "Limite de mesas atingido."); await tx.storeTable.create({ data: { name: name.trim(), code: randomBytes(6).toString("base64url") } }) }
  else await tx.storeTable.update({ where: { id }, data: { name: name.trim() } })
  await record(tx, who, "Mesa da loja online salva", name)
})
export const archiveTable = (who: By, id: number, archived: boolean) => db.$transaction(async tx => {
  const table = await tx.storeTable.update({ where: { id }, data: { archivedAt: archived ? new Date() : null } })
  if (archived) await tx.tableVisit.updateMany({ where: { tableId: id, closedAt: null }, data: { closedAt: new Date() } })
  await record(tx, who, archived ? "Mesa arquivada" : "Mesa reativada", table.name)
})
/** A party sits down. Any earlier party at the table loses access. */
export const openTable = (who: By, id: number) => db.$transaction(async tx => {
  await tx.$queryRaw`SELECT id FROM "StoreTable" WHERE id = ${id} FOR UPDATE`
  const table = await tx.storeTable.findUnique({ where: { id } })
  check(table && !table.archivedAt, "Mesa não encontrada.")
  await tx.tableVisit.updateMany({ where: { tableId: id, closedAt: null }, data: { closedAt: new Date() } })
  await tx.tableVisit.create({ data: { id: randomUUID(), tableId: id, pin: String(randomInt(1000, 10_000)), actor: who.actor, expiresAt: new Date(Date.now() + visitHours * 3_600_000) } })
  await record(tx, who, "Mesa aberta para pedidos", table.name)
})
export const closeTable = (who: By, id: number) => db.$transaction(async tx => {
  const { count } = await tx.tableVisit.updateMany({ where: { tableId: id, closedAt: null }, data: { closedAt: new Date() } })
  check(count, "Esta mesa já está fechada.")
  await record(tx, who, "Mesa fechada para pedidos", (await tx.storeTable.findUniqueOrThrow({ where: { id } })).name)
})
export const answerCall = (who: By, id: number) => db.tableCall.updateMany({ where: { id, doneAt: null }, data: { doneAt: new Date(), doneBy: who.actor } })

const maximumMisses = 8
/** The printed code names the table; the PIN proves the party is there. Wrong PINs close the door until staff open it again. */
export async function enterTable(code: string, pin: string) {
  const visit = await db.tableVisit.findFirst({ where: { ...open(), table: { code, archivedAt: null } }, orderBy: { openedAt: "desc" }, include: { table: { select: { name: true } } } })
  const refused = "Código incorreto ou mesa fechada. Confira com um atendente."
  check(visit, refused)
  // Counted before it is compared, so guesses sent together do not pass the limit.
  const counted = await db.tableVisit.updateMany({ where: { id: visit.id, misses: { lt: maximumMisses } }, data: { misses: { increment: 1 } } })
  check(counted.count && visit.pin === pin, refused)
  await db.tableVisit.update({ where: { id: visit.id }, data: { misses: { decrement: 1 } } })
  return { visit: visit.id, table: visit.table.name, until: visit.expiresAt.toISOString() }
}
export async function visitState(id: string) {
  const visit = await db.tableVisit.findFirst({ where: { id, ...open() }, include: { table: { select: { name: true } } } })
  return visit && { visit: visit.id, table: visit.table.name, until: visit.expiresAt.toISOString() }
}
export async function callStaff(id: string, kind: "help" | "bill") {
  const visit = await visitState(id)
  if (!visit) throw new StoreError("Esta mesa já foi fechada.", "closed")
  if (!await db.tableCall.count({ where: { visitId: id, kind, doneAt: null } })) await db.tableCall.create({ data: { visitId: id, kind } })
}
export const openCalls = () => db.tableCall.count({ where: { doneAt: null, visit: open() } })
