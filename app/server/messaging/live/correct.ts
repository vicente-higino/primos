import { Prisma } from "../../../generated/prisma/client.ts"
import type { WhatsappOrder } from "../../../src/whatsapp/model.ts"
import { previewLine } from "../../../src/recipes.ts"
import { db } from "../../db.ts"
import { DeliveryError } from "../../delivery.ts"
import { CrmError } from "../../crm/common.ts"
import { ordersChanged } from "../../live.ts"
import { readyLoad } from "../../load.ts"
import { MenuInvalid } from "../../menu.ts"
import { createOrder } from "../../orders.ts"
import { PaymentError } from "../../payments/config.ts"
import { offer, openNow } from "./agent.ts"
import { cartOf, nextStep, resolvePlace, sale, tenderOf, type Answer, type Asked, type LiveCart } from "./cart.ts"
import type { LiveConfig } from "./config.ts"
import { conflict, corrected, lockChat, note, pauseChat, readStopped, say, windowMs } from "./inbox.ts"
import { payingOf } from "./payments.ts"
import { noteCorrection } from "./performance.ts"
import { pendingOnline, revokeSessions } from "./storeSession.ts"
import { taps, words } from "./words.ts"

type By = { actor: string; deviceId: string; assign: boolean }
/** What is missing, said to the team. The customer hears the question itself. */
const missing: Partial<Record<Asked, string>> = {
  items: "Confira os itens do pedido.", choice: "Falta uma escolha em um dos itens.", type: "Escolha entrega ou retirada.", address: "Falta o endereço, ou a entrega não chega nele. Confira ou escolha a área.",
  number: "Falta o número da casa.", district: "Essa rua existe em mais de um bairro. Informe o bairro.", pin: "Não encontrei esse endereço no mapa. Escolha a área de entrega.",
  near: "Falta o endereço.", where: "A localização enviada fica longe do endereço. Confira e escolha a área.", payment: "Escolha a forma de pagamento.", change: "Confira o troco: o valor não cobre o total ou é alto demais.", name: "Falta o nome do cliente.",
}
const explain = (answer: Answer) => answer.asked ? missing[answer.asked] ?? answer.body : answer.hand ? "Confira o pedido: " + answer.hand.toLowerCase() + "." : answer.body

/** The order as the team left it. The point on their map is the one that counts, wherever it came from. */
function cartFrom(old: LiveCart, input: WhatsappOrder): LiveCart {
  const { address, type, point } = input
  return { lines: input.lines.map(l => ({ id: l.id, productId: l.productId, name: l.name, quantity: l.quantity, changes: l.changes, ...(l.notes ? { notes: l.notes } : {}) })), ...(type ? { type } : {}),
    ...(type === "Delivery" && address?.street ? { address, ...(input.area ? { area: input.area } : {}) } : {}),
    // Whoever corrects has already seen where it is. Without an address yet, it is still the customer's to explain.
    ...(type === "Delivery" && point ? { point, pin: address?.street ? "sure" as const : old.pin ?? "said" as const } : {}),
    ...(input.method ? { method: input.method } : {}), ...(input.tender ? { tender: tenderOf(input.tender) ?? "exact" } : input.send === "kitchen" || old.tender === "exact" ? { tender: "exact" as const } : {}), ...(input.name ? { name: input.name } : {}) }
}

/**
 * The team corrects what the agent took down (owner request, 2026-12-27). `customer`: the agent takes the chat back with
 * this order, and sends its summary or asks what is still missing. `kitchen`: the order is made now, on the word of whoever
 * registers it, and the customer is told its number. Prices, stock and areas follow the same rules as the agent.
 */
export async function correct(input: WhatsappOrder, by: By, current: LiveConfig | null, now = Date.now()): Promise<{ number: string | null; told: boolean }> {
  await readyLoad()
  const before = await db.waChat.findUnique({ where: { id: input.chatId } }) ?? conflict()
  const cart = cartFrom(cartOf(before), input)
  // Before the transaction: it reads the map. What it finds is kept, and an area chosen by hand settles any doubt.
  const tried = structuredClone(cart), place = input.send === "draft" ? null : await resolvePlace(tried)
  if (!place) Object.assign(cart, { address: tried.address, point: tried.point })
  const doubt = place && !(cart.area && cart.address?.street && cart.address.number) ? place : null
  try {
    const result = await db.$transaction(async tx => {
      const stopped = await readStopped(tx), chat = await lockChat(tx, input.chatId) ?? conflict(), config = current?.account === chat.account ? current : null
      if (chat.version !== input.version) conflict()
      if (chat.mutedAt) conflict("O atendente nunca responde este contato. Toque antes em Voltar a atender.")
      if (chat.assignee && chat.assignee !== by.actor && !by.assign) conflict("Conversa com " + chat.assignee + ". Peça para devolver.")
      if (await payingOf(chat.id, tx)) conflict("Há um pagamento aberto nesta conversa. Assuma o atendimento e tente de novo em um minuto.")
      const reaches = !!config && !stopped && (!config.phones || config.phones.has(chat.phone)) && now <= +(chat.inboundAt ?? 0) + windowMs
      const json = (value: LiveCart) => value as unknown as Prisma.InputJsonValue, learn = () => noteCorrection(tx, chat, cart, input.send, by.actor, now)
      const take = async (data: Prisma.WaChatUpdateInput) => {
        await pauseChat(tx, { mode: "on" }, { ...chat, state: "human" }, corrected, undefined, now)
        return tx.waChat.update({ where: { id: chat.id }, data: { reason: "", ...data, misses: 0, version: { increment: 1 } } })
      }
      if (input.send === "draft") {
        if (chat.state !== "human" || chat.assignee !== by.actor) conflict()
        if (await tx.waQuote.count({ where: { chatId: chat.id, state: { in: ["paying", "ending"] } } })) conflict("Há um pagamento aberto nesta conversa.")
        const { menu, products } = await sale(tx)
        for (const line of cart.lines) {
          const product = products.find(p => p.id === line.productId) ?? conflict("Produto indisponível. Confira o cardápio.")
          line.name = product.name
          try { previewLine(line, menu.items) } catch { conflict("O cardápio mudou. Confira as opções do pedido.") }
        }
        await learn()
        // The order goes on being put together, with whatever the customer warned about.
        await take({ cart: json(cart), reason: chat.reason })
        await note(tx, chat.id, by.actor, "Salvou o rascunho do pedido")
        return { number: null, told: false }
      }
      if (input.send === "customer") {
        if (!config || stopped) conflict("O atendente está desligado ou parado. Registre o pedido você.")
        if (chat.withdrawnAt) conflict("O cliente não quer ser atendido por IA. Registre o pedido você.")
        if (!reaches) conflict("O WhatsApp não aceita mais mensagens nesta conversa. Registre o pedido você.")
        if (!(await openNow(tx, now)).open) conflict("O atendente está respondendo que o restaurante está fechado. Abra o caixa ou registre o pedido você.")
        const step = await nextStep(tx, chat, cart, now, doubt)
        if ("body" in step && step.hand) return conflict(explain(step))
        await learn()
        await take({ state: "agent", waitingSince: null, assignee: null, cart: json({ ...cart, asked: "body" in step ? step.asked : undefined }) })
        await note(tx, chat.id, by.actor, "Corrigiu o pedido e devolveu ao atendente")
        // Somebody of the team has just read it, so it needs no approval.
        if ("body" in step) await say(tx, { mode: "on" }, chat, { kind: "agent", body: words.corrected + "\n\n" + step.body, choices: step.choices, actor: by.actor }, now)
        else await offer(tx, { mode: "on" }, chat, cart, step, now, words.corrected)
        return { number: null, told: true }
      }
      const step = await nextStep(tx, chat, cart, now, doubt)
      if ("body" in step) return conflict(explain(step))
      if (step.ahead) return conflict("Pix ou cartão agora é pago pelo cliente. Envie para ele confirmar ou escolha outra forma.")
      // The same order could still be open in the store.
      if (await pendingOnline(chat.id, tx)) return conflict("Este cliente já enviou o pedido pela loja. Veja em Pedidos online.")
      await revokeSessions(tx, chat.id, now)
      const saved = await createOrder(tx, step.order, { actor: by.actor, deviceId: by.deviceId }, false, undefined, undefined, null, step.agreed)
      await learn()
      await take({ state: "human", ...(reaches ? { waitingSince: null } : {}), assignee: by.actor, cart: Prisma.DbNull })
      await tx.waQuote.create({ data: { id: step.order.id, chatId: chat.id, cart: json(cart), summary: step.summary, totalCents: step.totalCents, state: "used", orderId: saved.id, expiresAt: new Date(now), createdAt: new Date(now) } })
      await note(tx, chat.id, by.actor, "Registrou o pedido #" + saved.number)
      if (reaches) await say(tx, { mode: "on" }, chat, { kind: "order", key: "order:" + step.order.id, choices: [taps.human], actor: by.actor, body: words.ordered(saved.number, step.totalCents, step.when, !!step.order.delivery, step.pay) + "\n\n" + step.summary }, now)
      return { number: saved.number, told: reaches }
    }, { timeout: 20_000, maxWait: 15_000 })
    ordersChanged()
    return result
  } catch (error) {
    if (error instanceof MenuInvalid || error instanceof DeliveryError || error instanceof CrmError || error instanceof PaymentError) return conflict(error.message)
    throw error
  }
}
