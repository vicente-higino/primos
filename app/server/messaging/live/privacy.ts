import { Prisma } from "../../../generated/prisma/client.ts"
import { phoneKey } from "../../../src/customers.ts"
import { db } from "../../db.ts"
import type { Tx } from "../../stock.ts"
import { aiWithdrawal } from "../../../src/guide.ts"
import { eraseChats } from "./inbox.ts"

/** Numbers of a customer, with and without the country, as chats keep them. */
export async function phonesOf(tx: Tx, customerIds: number[]) {
  const own = await tx.customer.findMany({ where: { id: { in: customerIds } }, select: { phone: true, whatsapp: true } })
  const more = await tx.customerPhone.findMany({ where: { customerId: { in: customerIds } }, select: { phone: true } })
  return [...new Set([...own.flatMap(c => [c.phone, c.whatsapp ?? ""]), ...more.map(p => p.phone)].map(phoneKey).filter(p => p.length >= 10).map(p => "+55" + p))]
}
/** What a customer said to the restaurant, for the person who asked for it. */
export async function whatsappCopy(tx: Tx, customerIds: number[]) {
  const chats = await tx.waChat.findMany({ where: { phone: { in: await phonesOf(tx, customerIds) } }, select: { id: true, name: true, phone: true, consentAt: true, withdrawnAt: true } }), result = []
  for (const { id, ...chat } of chats) {
    const said = await tx.waMessage.findMany({ where: { chatId: id }, orderBy: { id: "asc" }, select: { origin: true, body: true, at: true } })
    const sent = await tx.waOutbound.findMany({ where: { chatId: id, state: { in: ["accepted", "sent", "delivered", "read"] } }, orderBy: { id: "asc" }, select: { body: true, createdAt: true } })
    result.push({ nome: chat.name, telefone: chat.phone, autorizouIaEm: chat.consentAt, retirouIaEm: chat.withdrawnAt,
      mensagens: [...said.map(m => ({ em: m.at, de: m.origin === "customer" ? "cliente" : "restaurante", texto: m.body })), ...sent.map(m => ({ em: m.createdAt, de: "restaurante", texto: m.body }))].sort((a, b) => +a.em - +b.em) })
  }
  return result
}
/** For an anonymized customer: the conversations end. A refusal of AI stays with the bare number, or it would be lost. */
export async function eraseWhatsapp(tx: Tx, phones: string[], orderIds: string[]) {
  const where: Prisma.WaChatWhereInput = { OR: [{ phone: { in: phones } }, { quotes: { some: { orderId: { in: orderIds } } } }, { storeSessions: { some: { online: { orderId: { in: orderIds } } } } }] }
  await eraseChats(tx, (await tx.waChat.findMany({ where, select: { id: true } })).map(c => c.id))
}

/** Who asked not to be served by AI and who is never answered, read before a copy replaces the data. */
export const refusals = () => db.waChat.findMany({ where: { OR: [{ withdrawnAt: { not: null } }, { mutedAt: { not: null } }] }, select: { account: true, phone: true, name: true, withdrawnAt: true, mutedAt: true } })
/** An older copy must not bring back a permission someone took away. */
export async function keepRefusals(tx: Tx, rows: Awaited<ReturnType<typeof refusals>>) {
  for (const { account, phone, name, mutedAt } of rows.filter(r => r.mutedAt)) await tx.waChat.upsert({ where: { account_phone: { account, phone } }, create: { account, phone, name, mutedAt, state: "human" }, update: { mutedAt, state: "human", reason: "", cart: Prisma.DbNull } })
  for (const { account, phone, withdrawnAt } of rows.filter(r => r.withdrawnAt)) await tx.waChat.upsert({ where: { account_phone: { account, phone } }, create: { account, phone, withdrawnAt, state: "waiting", reason: aiWithdrawal },
    update: { withdrawnAt, consentAt: null, reason: aiWithdrawal } })
}
