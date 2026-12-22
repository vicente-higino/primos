import { Prisma } from "../generated/prisma/client.ts"
import type { Customer } from "../src/customers.ts"
import type { DraftSummary, OpenedDraft, SavedSale, SaveResult } from "../src/drafts.ts"
import { findCustomer } from "./customers.ts"
import { db } from "./db.ts"

/** One employee on one registered screen. Nobody else can list, open, change or discard their drafts. */
export type Owner = { deviceId: string; login: string }

/** Kept this long after the last change, like a staff session without use. */
export const draftHours = 12
export const draftLimit = 30

/** Serializes saving, opening and sending one draft. */
export const lockDraft = (tx: Prisma.TransactionClient, id: string) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"draft:" + id}, 0))`

export async function purgeDrafts(now = Date.now()) {
  await db.orderDraft.deleteMany({ where: { updatedAt: { lt: new Date(now - draftHours * 3600_000) } } })
}

let timer: NodeJS.Timeout | undefined
export function startDraftCleanup() {
  // A failed pass, as during a restore, is made up by the next one.
  timer ??= setInterval(() => void purgeDrafts().catch(() => {}), 30 * 60_000).unref()
}

const content = (value: Prisma.JsonValue) => value as unknown as SavedSale

export async function listDrafts(owner: Owner): Promise<DraftSummary[]> {
  await purgeDrafts()
  const rows = await db.orderDraft.findMany({ where: owner, orderBy: { updatedAt: "desc" } })
  const ids = rows.flatMap(row => content(row.sale).customerId ?? [])
  const names = new Map((await db.customer.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map(c => [c.id, c.name]))
  return rows.map(({ id, sale, updatedAt }) => {
    const { customer, customerId, orderType, lines } = content(sale)
    return { id, orderType, updatedAt: updatedAt.toISOString(), items: lines.reduce((sum, line) => sum + line.quantity, 0),
      customer: (customerId !== undefined && names.get(customerId)) || customer }
  })
}

export function saveDraft(owner: Owner, id: string, holder: string, seq: number, sale: SavedSale): Promise<SaveResult> {
  return db.$transaction(async tx => {
    await lockDraft(tx, id)
    if (await tx.order.count({ where: { id } })) return { state: "sent" }
    const row = await tx.orderDraft.findUnique({ where: { id } })
    if (row && (row.deviceId !== owner.deviceId || row.login !== owner.login || row.holder !== holder)) return { state: "moved" }
    // A late save from the same tab changes nothing.
    if (row && row.seq >= seq) return { state: "saved" }
    if (!row && await tx.orderDraft.count({ where: owner }) >= draftLimit) return { state: "full" }
    const data = { seq, sale: sale as unknown as Prisma.InputJsonObject, updatedAt: new Date() }
    await tx.orderDraft.upsert({ where: { id }, create: { id, ...owner, holder, ...data }, update: data })
    return { state: "saved" }
  })
}

/** Hands the draft to one tab, with the customer and message as they are now. */
export function openDraft(owner: Owner, id: string, holder: string, chats: boolean): Promise<OpenedDraft | null> {
  return db.$transaction(async tx => {
    await lockDraft(tx, id)
    const { count } = await tx.orderDraft.updateMany({ where: { id, ...owner,
      updatedAt: { gte: new Date(Date.now() - draftHours * 3600_000) } }, data: { holder } })
    if (!count) return null
    const row = await tx.orderDraft.findUniqueOrThrow({ where: { id } })
    const sale = content(row.sale)
    const customer: Customer | null = sale.customerId === undefined ? null : await findCustomer(tx, sale.customerId)
    const message = sale.chatMessageId === undefined || !chats ? null : await tx.chatMessage.findFirst({
      where: { id: sale.chatMessageId, origin: "customer", deferred: false, order: null },
      select: { id: true, body: true, conversation: { select: { phone: true } } },
    })
    return { seq: row.seq, sale, customer, chat: message && { id: message.id, body: message.body, phone: message.conversation.phone } }
  })
}

export async function discardDraft(owner: Owner, id: string) {
  await db.$transaction(async tx => {
    await lockDraft(tx, id)
    await tx.orderDraft.deleteMany({ where: { id, ...owner } })
  })
}
