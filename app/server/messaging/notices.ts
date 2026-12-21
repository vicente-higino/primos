import { phoneKey } from "../../src/customers.ts"
import { db } from "../db.ts"
import type { ChatNotice, Conversation, Prisma } from "../../generated/prisma/client.ts"
import { InputError } from "../http/context.ts"

type Tx = Prisma.TransactionClient
export const kinds = ["confirmed", "preparing", "ready", "departed", "completed", "canceled"] as const
type Kind = typeof kinds[number]
const texts = { confirmed: "confirmado", preparing: "em preparo", ready: "pronto para retirada",
  departed: "saiu para entrega", completed: "concluído", canceled: "cancelado" }
const pending = ["queued", "held", "failed", "approval"]
const suppressed = (reason: string) => ({ state: "suppressed", reason, due: null })
const day = 86400000

// Called inside the order transaction. No provider work or network access here.
export async function queueNotice(tx: Tx, orderId: string, kind: Kind, token = 0) {
  const order = await tx.order.findUniqueOrThrow({ where: { id: orderId },
    select: { number: true, orderType: true, chatMessage: { select: { conversationId: true } } } })
  const conversationId = order.chatMessage?.conversationId
  if (!conversationId || conversationId === "action-test") return
  await tx.$queryRaw`SELECT id FROM "Conversation" WHERE id = ${conversationId} FOR UPDATE`
  const chat = await tx.conversation.findUniqueOrThrow({ where: { id: conversationId } })
  if (kind === "confirmed" && chat.replyAt)
    await tx.conversation.update({ where: { id: conversationId }, data: { replyAt: null, version: { increment: 1 } } })
  if (kind === "ready" && order.orderType !== "Pickup") return
  const key = "demo:notice:" + orderId + ":" + kind + ":" + token
  if (await tx.chatNotice.findUnique({ where: { key } })) return
  if (kind !== "confirmed") await tx.chatNotice.updateMany({
    where: { orderId, state: { in: pending }, ...(kind === "preparing" ? { kind: { in: ["preparing", "ready"] } } : {}) },
    data: suppressed("Etapa superada"),
  })
  if (!chat.noticesEnabled.includes(kind)) return
  const status = !chat.consent ? suppressed("Sem autorização") : kind === "canceled"
    ? { state: "approval", due: new Date(Date.now() + day) } : { state: "queued", due: new Date() }
  await tx.chatNotice.create({ data: { key, conversationId, orderId, kind, ...status,
    body: "Pedido #" + order.number + " " + texts[kind] + "." } })
}

export async function optOut(tx: Tx, chat: Conversation) {
  const conversationId = chat.id
  await tx.chatNotice.updateMany({ where: { conversationId, state: { in: pending } }, data: suppressed("Cliente recusou avisos") })
  await tx.conversation.update({ where: { id: conversationId }, data: { consent: false, replyAt: null, mode: chat.mode === "automatic" ? "manual" : chat.mode } })
}

export type NoticeCommand =
  | { action: "consent"; enabled: boolean }
  | { action: "switch"; kind: Kind | "template"; enabled: boolean }
  | { action: "outcome"; outcome: "sent" | "failed" | "limited" | "uncertain" }
  | { action: "approve" | "retry" | "deliver" | "read"; noticeId: number }

export async function configure(tx: Tx, chat: Conversation, input: NoticeCommand) {
  const conversationId = chat.id
  const where = { id: conversationId }
  if (conversationId === "action-test") throw new InputError("Use uma conversa fictícia.", 409)
  if (input.action === "consent") {
    if (input.enabled) await tx.conversation.update({ where, data: { consent: true } })
    else await optOut(tx, chat)
    return input.enabled ? "Cliente autorizou avisos" : "Cliente recusou avisos"
  }
  if (input.action === "switch") {
    const enabled = new Set(chat.noticesEnabled)
    if (input.enabled) enabled.add(input.kind)
    else enabled.delete(input.kind)
    await tx.conversation.update({ where, data: { noticesEnabled: [...enabled] } })
    if (!input.enabled) await tx.chatNotice.updateMany({ where: { conversationId, kind: input.kind,
      state: { in: pending } }, data: suppressed("Aviso desativado") })
    return (input.enabled ? "Ativado · " : "Desativado · ") + (input.kind === "template" ? "modelo" : texts[input.kind])
  }
  if (input.action === "outcome") {
    await tx.conversation.update({ where, data: { nextOutcome: input.outcome } })
    return "Simulação de envio configurada"
  }
  const transitions = { approve: ["approval", "queued", "Cancelamento autorizado"], retry: ["failed", "queued", "Nova tentativa"],
    deliver: ["sent", "delivered", "Entrega simulada"], read: ["delivered", "read", "Leitura simulada"] }
  const [from, state, label] = transitions[input.action]
  const result = await tx.chatNotice.updateMany({ where: { id: input.noticeId, conversationId, state: from },
    data: { state, reason: null, due: state === "queued" ? new Date() : null } })
  if (!result.count) throw new InputError("Confira a etapa do aviso.", 409)
  return label + " · aviso " + input.noticeId
}

async function attempt(tx: Tx, chat: Conversation, notice: ChatNotice, now: Date) {
  const { id, orderId, kind, key, conversationId } = notice
  const save = (state: string, reason: string | null = null, due: Date | null = null) =>
    tx.chatNotice.update({ where: { id }, data: { state, reason, due } })
  // The local message is the simulated provider receipt. Reconcile before any retry.
  if (await tx.chatMessage.findUnique({ where: { eventId: key } })) return save("sent")
  if (notice.state === "uncertain") return save("failed", "Sem comprovante. Confira antes de tentar.")
  if (notice.state === "approval" || notice.state === "failed") return save("suppressed", "Aviso vencido")
  const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { delivery: true } })
  const phone = order.delivery?.phone ?? order.contactPhone
  if (!phone || phoneKey(phone) !== phoneKey(chat.phone)) return save("suppressed", "Telefone do pedido alterado")
  const current = order.canceledAt ? kind === "canceled" :
    kind === "confirmed" ? ["new", "preparing"].includes(order.status) :
    kind === "departed" ? order.delivery?.state === "dispatched" : order.status === kind
  if (!current || now.getTime() - notice.createdAt.getTime() >= day) return save("suppressed", "Etapa superada ou aviso vencido")
  if (!chat.consent || !chat.noticesEnabled.includes(kind) || conversationId === "action-test")
    return save("suppressed", "Envio não autorizado")
  const expiry = new Date(notice.createdAt.getTime() + day)
  if (chat.disconnected) return save("held", "Sem conexão", expiry)
  const recent = await tx.chatMessage.findFirst({ where: { conversationId, origin: "customer", deferred: false,
    createdAt: { gt: new Date(now.getTime() - day) } } })
  if (!recent && !chat.noticesEnabled.includes("template")) return save("held", "Fora de 24 h · aguarda modelo ou mensagem", expiry)
  const outcome = chat.nextOutcome
  if (outcome !== "sent") await tx.conversation.update({ where: { id: conversationId }, data: { nextOutcome: "sent" } })
  if (outcome === "failed") return save("failed", "Falha simulada", expiry)
  if (outcome === "limited") return save("queued", "Limite simulado · aguarde 15 s", new Date(now.getTime() + 15000))
  await tx.chatMessage.create({ data: { conversationId, origin: "bot", kind: "notice", eventId: key,
    body: (recent ? "" : "Modelo simulado · ") + notice.body } })
  return outcome === "uncertain" ? save("uncertain", "Verificando envio", new Date(now.getTime() + 5000)) : save("sent")
}

export async function processNotices(now = new Date()) {
  const due = await db.chatNotice.findMany({ where: { due: { lte: now } }, orderBy: [{ due: "asc" }, { id: "asc" }],
    take: 30, select: { id: true, conversationId: true, orderId: true } })
  let changed = false
  for (const { id, conversationId, orderId } of due) {
    await db.$transaction(async tx => {
      // Same lock order as dispatch and kitchen transitions.
      await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`
      await tx.$queryRaw`SELECT id FROM "Conversation" WHERE id = ${conversationId} FOR UPDATE`
      const notice = await tx.chatNotice.findUnique({ where: { id } })
      if (!notice?.due || notice.due > now) return
      const chat = await tx.conversation.findUniqueOrThrow({ where: { id: conversationId } })
      await attempt(tx, chat, notice, now)
      changed = true
    })
  }
  return changed
}
