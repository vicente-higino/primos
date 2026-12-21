// A local adapter for fictional incoming messages, replies and linked-phone echoes.
// No provider credentials, webhooks or network calls.
import { reviewEvent } from "./ai/review.ts"
import { outage, renewal, risk, takeover } from "./ai/recovery.ts"
import { quote } from "./guide.ts"
import { configure, optOut } from "./notices.ts"
import { aiWithdrawal as withdrawal, type Guide } from "../../src/guide.ts"
import { db } from "../db.ts"
import type { Conversation, Prisma } from "../../generated/prisma/client.ts"
import type { ChatCommand } from "../http/messaging.ts"
import { InputError } from "../http/context.ts"

const examples = [
  { id: "ana", name: "Ana Lima", phone: "+5511900000101", body: "Boa noite! Quero dois lanches sem cebola para retirar." },
  { id: "rui", name: "Rui Alves", phone: "+5511900000102", body: "Vocês entregam no Centro? Quero uma pizza." },
  { id: "bia", name: "Bia Melo", phone: "+5511900000103", body: "Posso pedir uma porção de batata e um refrigerante?" },
]

export async function startSimulation() {
  await db.$transaction(async tx => {
    await tx.conversation.createMany({ data: examples.map(({ id, name, phone }) => ({ id, name, phone })), skipDuplicates: true })
    await tx.chatMessage.createMany({ data: examples.map(({ id, body }) =>
      ({ conversationId: id, eventId: "demo:start:" + id, body, origin: "customer" as const })), skipDuplicates: true })
  })
}

type Tx = Prisma.TransactionClient
const eligible = { enabled: true, role: { archivedAt: null, OR: [
  { system: true }, { permissions: { hasEvery: ["orders.view", "messaging.view", "messaging.reply"] } },
] } }

export async function agents() {
  const rows = await db.staff.findMany({ where: eligible, select: { login: true }, orderBy: { login: "asc" } })
  return rows.map(row => row.login)
}

function conflict(message = "A conversa mudou. Atualize e tente novamente."): never {
  throw new InputError(message, 409)
}

async function locked(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM "Conversation" WHERE id = ${id} FOR UPDATE`
  return await tx.conversation.findUnique({ where: { id } }) ?? conflict()
}

function change(tx: Tx, id: string, actor: string, action: string | null,
  data: Pick<Prisma.ConversationUpdateInput, "mode" | "assignee" | "disconnected" | "replyAt" | "aiPause" | "aiAfter">) {
  return tx.conversation.update({ where: { id }, data: { ...data, version: { increment: 1 },
    ...(action && { audit: { create: { actor, action } } }) } })
}

type Incoming = Pick<Prisma.ChatMessageUncheckedCreateInput, "eventId" | "body" | "origin" | "kind"> & { actor: string | null }
const echoes = { phone: "Celular principal", companion: "Segundo celular", web: "WhatsApp Web" }

async function ingest(tx: Tx, chat: Conversation, event: Incoming, recapId?: number) {
  const { origin, body, actor, eventId, kind = "text" } = event
  const conversationId = chat.id
  const inserted = await tx.chatMessage.createMany({ data: [{ conversationId, origin, body, actor, eventId,
    kind, deferred: chat.disconnected }], skipDuplicates: true })
  if (!inserted.count) {
    const saved = await tx.chatMessage.findUniqueOrThrow({ where: { eventId } })
    if (saved.conversationId !== conversationId || saved.origin !== origin || saved.body !== body ||
        saved.kind !== kind || saved.actor !== actor) conflict("Identificador já utilizado em outra mensagem.")
    return
  }
  if (!actor) conflict()
  if (origin === "staff" && (chat.disconnected || (chat.assignee && chat.assignee !== actor)))
    conflict("Reconecte a conversa ou assuma o atendimento antes de responder.")
  // A new customer message may change the order. Keep the cart, invalidate the old confirmation.
  const guide = chat.guide as Guide | null
  if (recapId) {
    if (conversationId === "action-test" || chat.disconnected || (chat.assignee && chat.assignee !== actor) ||
        origin !== "customer" || kind !== "guide" || !/^confirmo o pedido[.!]?$/i.test(body) ||
        guide?.stage !== "review" || guide.recapId !== recapId) conflict()
    const last = await tx.chatMessage.findMany({ where: { conversationId }, orderBy: { id: "desc" }, take: 2,
      select: { id: true, origin: true, kind: true, eventId: true } })
    if (last[0].eventId !== eventId || last[1]?.id !== recapId || last[1].origin !== "bot" ||
        last[1].kind !== "guide") conflict("Gere um novo resumo antes de confirmar.")
    const { summary, order } = await quote(tx, chat, guide.cart)
    if (summary !== guide.summary || order.total !== guide.total) conflict("O pedido mudou. Gere um novo resumo.")
    await wake(tx, conversationId)
    await tx.conversation.update({ where: { id: conversationId }, data: {
      guide: { ...guide, stage: "confirmed", messageId: last[0].id },
    } })
    await change(tx, conversationId, actor, "Cliente confirmou por mensagem simulada",
      { mode: chat.assignee ? "human" : "waiting", replyAt: null })
    return
  }
  if (origin !== "bot" && guide && guide.stage !== "draft")
    await tx.conversation.update({ where: { id: conversationId }, data: { guide: { stage: "draft", cart: guide.cart },
      audit: { create: { actor, action: "Nova mensagem · revisar o pedido guiado" } } } })
  const reason = origin === "customer" && (kind === "text" || kind === "voice") ? risk(body) : undefined
  const renew = chat.aiPause === withdrawal && origin === "customer" && kind === "text" &&
    /^autorizo o uso de ia[.!]?$/i.test(body.trim()) && !chat.disconnected
  const revision = origin === "customer" && guide && guide.stage !== "draft"
  const hold = renew ? renewal : chat.aiPause === withdrawal ? withdrawal :
    reason ?? (revision ? "Pedido alterado após o resumo" : undefined)
  if (origin === "customer" && /^(parar|sair|stop|cancelar avisos)[.!]?$/i.test(body.trim())) {
    await optOut(tx, chat)
    if (!hold) return change(tx, conversationId, actor, "Cliente recusou avisos", {})
  }
  if (hold && origin === "customer") {
    const message = await tx.chatMessage.findUniqueOrThrow({ where: { eventId }, select: { id: true } })
    if (!chat.disconnected && conversationId !== "action-test" && hold !== withdrawal && hold !== renewal)
      await reviewEvent(tx, "safety:" + message.id, message.id, actor, "paused", 0, hold)
    await change(tx, conversationId, actor, "IA pausada · " + hold, {
      aiPause: hold, aiAfter: message.id, replyAt: null, mode: chat.assignee ? "human" : "waiting",
    })
    return
  }
  if (chat.disconnected) {
    await change(tx, conversationId, actor, null, {})
  } else if (origin === "customer") {
    await wake(tx, conversationId)
    await change(tx, conversationId, actor, null, {
      replyAt: !chat.aiPause && chat.mode === "automatic" ? new Date(Date.now() + 15000) : null,
    })
  } else if (origin !== "bot") {
    const source = origin === "staff" ? "Primos" : echoes[origin]
    await change(tx, conversationId, actor, "Resposta manual · " + source,
      { aiPause: chat.aiPause ?? takeover, mode: "human", assignee: origin === "staff" ? actor : chat.assignee, replyAt: null })
  }
}

async function wake(tx: Tx, conversationId: string) {
  await tx.chatNotice.updateMany({ where: { conversationId, state: "held" }, data: { state: "queued", due: new Date(), reason: null } })
}

export function simulate(input: ChatCommand, actor: string, canAssign: boolean) {
  return db.$transaction(async tx => {
    const id = input.conversationId
    const chat = await locked(tx, id)
    if (input.action === "message") {
      const { origin, kind, body, eventId } = input
      return ingest(tx, chat, { origin, kind: input.recapId ? "guide" : kind, body, actor, eventId: "demo:event:" + eventId }, input.recapId)
    }
    if (input.version !== chat.version) conflict()
    if ("enabled" in input || "noticeId" in input || input.action === "outcome") {
      if (input.action === "approve" && chat.assignee && chat.assignee !== actor && !canAssign) conflict()
      const label = await configure(tx, chat, input)
      if (input.action === "switch" && input.kind === "template" && input.enabled) await wake(tx, id)
      return change(tx, id, actor, label, {})
    }
    if (input.action === "disconnect" || input.action === "reconnect") {
      const disconnect = input.action === "disconnect"
      if (chat.disconnected === disconnect || id === "action-test") conflict()
      const echo = !disconnect && await tx.chatMessage.findFirst({
        where: { conversationId: id, deferred: true, origin: { in: ["phone", "web", "companion"] } },
        orderBy: { id: "desc" }, select: { origin: true },
      })
      const { count } = disconnect ? { count: 0 } : await tx.chatMessage.updateMany({
        where: { conversationId: id, deferred: true }, data: { deferred: false },
      })
      if (!disconnect) await wake(tx, id)
      // A backlog is history. Never generate a reply for a message sent during an outage.
      await change(tx, id, actor, disconnect ? "Conexão interrompida" : "Reconectado · mensagens recuperadas: " + count,
        { disconnected: disconnect, aiPause: chat.aiPause ?? outage, replyAt: null, mode: echo ? "human" : chat.mode === "automatic" ? "waiting" : chat.mode })
      return
    }
    if (chat.disconnected) conflict("Reconecte a conversa primeiro.")
    if (input.action === "replay") {
      const last = await tx.chatMessage.findFirst({ where: { conversationId: id, origin: { not: "bot" } }, orderBy: { id: "desc" } })
      if (!last) conflict()
      await ingest(tx, chat, last)
      await change(tx, id, actor, "Evento repetido · sem duplicação", {})
      return
    }
    if (chat.assignee && chat.assignee !== actor && !canAssign) conflict("Conversa atribuída a outro atendente.")
    if (input.action === "automatic" || input.action === "resumeAi") {
      if (id === "action-test") conflict()
      if (chat.aiPause === withdrawal) conflict("Aguarde nova autorização do cliente.")
      if (input.action === "resumeAi") {
        if (!chat.aiPause || (chat.assignee && chat.assignee !== actor)) conflict()
        await change(tx, id, actor, "Assistência retomada pela equipe", { aiPause: null, replyAt: null })
      } else await change(tx, id, actor, chat.aiPause ? "Assistência e automático retomados" : "Automático ativado", { aiPause: null, mode: "automatic", assignee: null, replyAt: null })
    } else if (input.action === "release") {
      await change(tx, id, actor, "Devolvida à fila", { aiPause: chat.aiPause ?? takeover, mode: "waiting", assignee: null, replyAt: null })
    } else {
      const assignee = input.action === "assign" ? input.login : actor
      if (!await tx.staff.findFirst({ where: { ...eligible, login: assignee }, select: { login: true } }))
        conflict("Funcionário indisponível para atendimento.")
      await change(tx, id, actor, "Atribuída a " + assignee, { aiPause: chat.aiPause ?? takeover, mode: "human", assignee, replyAt: null })
    }
  })
}

export async function processReplies(now = new Date()) {
  const due = await db.conversation.findMany({ where: { mode: "automatic", disconnected: false, replyAt: { lte: now } },
    select: { id: true } })
  let changed = false
  for (const { id } of due) {
    await db.$transaction(async tx => {
      const chat = await locked(tx, id)
      if (chat.aiPause || chat.mode !== "automatic" || chat.disconnected || !chat.replyAt || chat.replyAt > now) return
      const last = await tx.chatMessage.findFirst({ where: { conversationId: id, kind: { not: "notice" } }, orderBy: { id: "desc" } })
      if (id === "action-test" || !last || last.origin !== "customer" || last.deferred ||
          now.getTime() - chat.replyAt.getTime() > 60000) {
        await change(tx, id, "Primos", "Resposta vencida · revisar atendimento", { aiPause: "Resposta automática vencida", replyAt: null, mode: "waiting" })
      } else {
        await tx.chatMessage.create({ data: { conversationId: id, origin: "bot", eventId: "demo:bot:" + last.id,
          body: "Recebemos sua mensagem. Para falar com a equipe, escreva “atendente”." } })
        await change(tx, id, "Primos", "Resposta automática simulada", { replyAt: null })
      }
      changed = true
    })
  }
  return changed
}

const fields = { id: true, body: true, origin: true, createdAt: true, kind: true,
  order: { select: { number: true, canceledAt: true, status: true } } }

export function history(conversationId: string, before: number) {
  return db.chatMessage.findMany({ where: { conversationId, deferred: false, id: { lt: before } },
    select: fields, orderBy: { id: "desc" }, take: 100 })
}

export function inbox(withGuide = false) {
  return db.conversation.findMany({
    orderBy: { name: "asc" },
    select: { aiPause: true, aiAfter: true, guide: withGuide, id: true, name: true, phone: true, version: true, mode: true, disconnected: true, assignee: true, replyAt: true,
      consent: true, noticesEnabled: true, nextOutcome: true,
      notices: { orderBy: { id: "desc" }, take: 50, select: { id: true, body: true, state: true, reason: true } },
      _count: { select: { messages: { where: { deferred: true } } } },
      audit: { orderBy: { id: "desc" }, take: 30, select: { id: true, action: true, actor: true, createdAt: true } },
      messages: { where: { deferred: false }, orderBy: { id: "desc" }, take: 100, select: fields },
    },
  })
}
