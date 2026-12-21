// A local adapter for fictional incoming messages, replies and linked-phone echoes.
// No provider credentials, webhooks or network calls.
import { db } from "../db.ts"
import type { MessageOrigin } from "../../generated/prisma/enums.ts"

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

export type SimulatedEvent = { conversationId: string; origin: MessageOrigin; body: string; eventId: string }

export async function simulate(event: SimulatedEvent, actor: string) {
  if (event.conversationId !== "action-test" && !examples.some(example => example.id === event.conversationId)) return false
  const eventId = "demo:event:" + event.eventId
  return db.$transaction(async tx => {
    if (!await tx.conversation.findUnique({ where: { id: event.conversationId } })) return false
    await tx.chatMessage.createMany({ data: [{ ...event, actor, eventId }], skipDuplicates: true })
    const saved = await tx.chatMessage.findUniqueOrThrow({ where: { eventId } })
    return saved.conversationId === event.conversationId && saved.origin === event.origin
      && saved.body === event.body && saved.actor === actor
  })
}

export function inbox() {
  return db.conversation.findMany({
    orderBy: { name: "asc" },
    select: { id: true, name: true, phone: true,
      messages: { orderBy: { id: "desc" }, take: 100,
        select: { id: true, body: true, origin: true, createdAt: true,
          order: { select: { number: true, canceledAt: true, status: true } } } },
    },
  })
}
