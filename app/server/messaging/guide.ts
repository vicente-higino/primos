import { isDeepStrictEqual } from "node:util"
import { takeover } from "./ai/recovery.ts"
import { randomUUID } from "node:crypto"
import { Prisma, type Conversation } from "../../generated/prisma/client.ts"
import { locate } from "../../src/areas.ts"
import { fits, plannable } from "../../src/payments.ts"
import { paymentConfig } from "../payments/config.ts"
import { phoneKey, type Address } from "../../src/customers.ts"
import type { NewRestaurantOrder } from "../../src/domain.ts"
import type { Guide, GuideCart } from "../../src/guide.ts"
import { money } from "../../src/ticketLabels.ts"
import { deliveryPlan } from "../areas.ts"
import { db } from "../db.ts"
import { deliveryData } from "../delivery.ts"
import { InputError } from "../http/context.ts"
import type { GuideCommand } from "../http/guide.ts"
import { currentMenu, MenuInvalid } from "../menu.ts"
import { priceOrder, saveOrder } from "../orders.ts"
import { checkDraftStock, unavailableIngredients, type Tx } from "../stock.ts"

function conflict(message = "A conversa mudou. Confira o pedido novamente."): never {
  throw new InputError(message, 409)
}

export async function quote(tx: Tx, chat: Conversation, cart: GuideCart) {
  if (!cart.lines.length || !cart.method) throw new InputError("Escolha os itens e a forma de pagamento.")
  const method = plannable((await paymentConfig(tx)).methods).find(m => m.id === cart.method)
  if (!method?.active || !fits(method, { source: "WhatsApp", orderType: cart.type })) throw new InputError("Forma de pagamento indisponível. Escolha outra.")
  const phone = phoneKey(chat.phone)
  const profile = await tx.customer.findFirst({ where: { phone, shared: false } })
  if (profile?.version !== cart.customerVersion) conflict("Cadastro alterado. Reabra a conversa e confira os dados.")
  const menu = await currentMenu(tx)
  if (menu.version !== cart.menuVersion) conflict("O cardápio mudou. Revise o pedido.")
  const now = new Date().toISOString()
  const order: NewRestaurantOrder = {
    id: randomUUID(), menuVersion: menu.version, source: "WhatsApp", customer: profile?.name ?? chat.name,
    customerId: profile?.id, customerVersion: profile?.version, notes: cart.notes, orderType: cart.type,
    status: "new", total: 0, createdAt: now, promisedAt: now,
    lines: cart.lines.map(line => ({ ...line, id: randomUUID(), stations: [] })),
    preferredMethod: cart.type === "Pickup" ? cart.method : undefined,
  }
  const out = await unavailableIngredients(tx)
  let priced
  try { priced = priceOrder(order, menu.items, false, out) }
  catch (error) {
    if (error instanceof MenuInvalid) throw error
    throw new InputError("Item ou opção indisponível. Revise o cardápio.")
  }
  await checkDraftStock(tx, priced.lines)
  const lines = priced.lines.map(line => {
    const details = [...new Set(line.parts.map(p => p.instruction).filter(Boolean))]
    return [line.quantity + "× " + line.name, ...details, line.notes].filter(Boolean).join(" · ")
  })
  if (cart.notes.trim()) lines.push("Observação · " + cart.notes.trim())
  if (cart.type === "Delivery") {
    const plan = await deliveryPlan(tx)
    if (plan.version !== cart.areaVersion) conflict("As taxas mudaram. Confira a entrega.")
    const saved = (profile?.addresses as Address[] | undefined)?.find(a => a.label === cart.savedLabel)
    if (cart.savedLabel && (!saved || cart.address !== saved.address || cart.reference !== saved.reference))
      conflict("Confira o endereço salvo.")
    priced.delivery = locate(plan, { phone, address: cart.address, reference: cart.reference,
      fee: "0", minutes: 45, collection: cart.method, tendered: "" }, saved?.point, cart.areaId)
    const delivery = deliveryData(priced, plan)!
    priced.total = delivery.fee.plus(priced.total).toNumber()
    lines.push("Entrega · " + [cart.address, cart.reference, delivery.areaName, money(delivery.fee.toNumber())].filter(Boolean).join(" · "))
  } else lines.push("Retirada na loja")
  lines.push("Pagamento · " + method.name + " · Total " + money(priced.total))
  return { order: priced, summary: lines.join("\n") }
}

const labels = { save: "Rascunho salvo", handoff: "Atendimento solicitado", review: "Resumo enviado para conferência",
  confirm: "Cliente confirmou o resumo", discard: "Rascunho descartado" }

export async function advanceGuide(input: GuideCommand, audit: { actor: string; deviceId: string }) {
  const { conversationId: id, action, version } = input
  if (id === "action-test") throw new InputError("Use uma conversa fictícia.")
  const accepted = await db.$transaction(async tx => {
    // Acceptance obtains the order service lock first in saveOrder and claims this exact version there.
    if (action !== "accept") await tx.$queryRaw`SELECT id FROM "Conversation" WHERE id = ${id} FOR UPDATE`
    const chat = await tx.conversation.findUnique({ where: { id } })
    if (!chat || chat.version !== version || chat.disconnected) conflict()
    if (chat.assignee && chat.assignee !== audit.actor) conflict("Assuma o atendimento primeiro.")
    const previous = chat.guide as Guide | null
    const cart = ("cart" in input && input.cart) || previous?.cart
    if (!cart) conflict()
    let guide: Guide | null = { stage: "draft", cart, ...(previous?.appliedMessageId && { appliedMessageId: previous.appliedMessageId }) }
    const post = (origin: "customer" | "bot", body: string) => tx.chatMessage.create({ data: {
      conversationId: id, origin, body, kind: "guide", actor: audit.actor, eventId: "demo:guide:" + randomUUID(),
    } })
    if (action === "discard") guide = null
    else if (action === "handoff") await post("customer", "Quero falar com um atendente sobre o pedido.")
    else if (action !== "save") {
      const { order, summary } = await quote(tx, chat, cart)
      if (action === "review") {
        const recap = await post("bot", "Confira o pedido antes de confirmar.\n" + summary)
        guide = { stage: "review", cart, summary, total: order.total, recapId: recap.id }
      } else {
        if (previous?.summary !== summary) conflict("O pedido mudou. Confira um novo resumo.")
        if (action === "accept") {
          if (previous.stage !== "confirmed" || !previous.messageId) conflict()
          return { ...order, chatMessageId: previous.messageId }
        }
        if (previous.stage !== "review") conflict()
        const message = await post("customer", "Confirmo o pedido. Aguardo o aceite da equipe.")
        guide = { stage: "confirmed", cart, summary, total: order.total, messageId: message.id }
      }
    }
    if (previous?.appliedMessageId && ("cart" in input || action === "discard")) {
      // The editor regenerates line IDs when opening a draft.
      const items = (draft: GuideCart) => draft.lines.map(({ productId, quantity, changes, notes }) =>
        ({ productId, quantity, changes, notes: notes ?? "" }))
      if (action === "discard" || !isDeepStrictEqual(items(previous.cart), items(cart)))
        await tx.simulatedAiReview.updateMany({ where: { messageId: previous.appliedMessageId,
          appliedBy: { not: null }, editedBy: null }, data: { editedBy: audit.actor } })
    }
    await tx.conversation.update({ where: { id }, data: {
      guide: guide ?? Prisma.DbNull, version: { increment: 1 }, replyAt: null,
      ...(action === "handoff" ? { aiPause: chat.aiPause ?? takeover, mode: "waiting", assignee: null } :
        { mode: chat.assignee ? "human" : action === "confirm" ? "waiting" : "manual" }),
      audit: { create: { actor: audit.actor, action: labels[action] } },
    } })
  })
  if (accepted) {
    const result = await saveOrder(accepted, audit, false, undefined, version)
    return { number: result.number }
  }
  return { ok: true }
}
