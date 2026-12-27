import { isDeepStrictEqual } from "node:util"
import { createHmac, randomInt, randomUUID } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { MenuItem } from "../../../src/catalog.ts"
import { cents } from "../../../src/cash.ts"
import type { GuideCart } from "../../../src/guide.ts"
import { normalize } from "../../../src/search.ts"
import { settingField } from "../../../src/settings.ts"
import { money } from "../../../src/ticketLabels.ts"
import { deliveryPlan } from "../../areas.ts"
import { db } from "../../db.ts"
import { checkPilot, sendPilotText, type ProviderEvent, type RelaySettings } from "../../http/actionConnect.ts"
import { ordersChanged } from "../../live.ts"
import { currentMenu } from "../../menu.ts"
import { createOrder } from "../../orders.ts"
import { dataDirectory } from "../../paths.ts"
import { settingValues } from "../../settings.ts"
import type { Tx } from "../../stock.ts"
import { quote } from "../guide.ts"
import { interpret, type Decision, type Selection } from "./interpret.ts"
import { risk, takeover } from "./recovery.ts"

type Values = Awaited<ReturnType<typeof settingValues>>
const pin = join(dataDirectory, "whatsapp-pilot.pin")
function binding(c: RelaySettings) {
  return createHmac("sha256", c.WA_RELAY_KEY)
    .update(JSON.stringify([c.ACTION_PROFILE, c.ACTION_ACCOUNT, c.ACTION_TEST_PHONE])).digest("hex")
}

// Local enrollment only. A restore, settings edit or provider redirect cannot retarget a session.
export function pinTester(config: RelaySettings) {
  writeFileSync(pin, binding(config), { flag: "wx", mode: 0o600, flush: true })
}

export async function armOrder(config: RelaySettings, values: Values, signal: AbortSignal, resumeHandoff = false) {
  if (readFileSync(pin, "utf8") !== binding(config)) throw new Error("Celular não autorizado.")
  const token = values.ACTION_REPLY_KEY
  if (!token || !token.startsWith("rk_live_") || token === values.ACTION_CONNECT_KEY ||
      !settingField("WA_OPENAI_KEY").pattern.test(values.WA_OPENAI_KEY ?? "")) throw new Error("Confira as chaves.")
  await checkPilot(config, token)
  await preparePilotChat(resumeHandoff)
  return orderSession(config, values, signal)
}

type Draft = Selection & { address: string }
const stop = () => { throw new Error("Teste encerrado.") }
const testChat = "action-test"

export class PilotBlocked extends Error {
  constructor(released = false) {
    super(released
      ? "Atendimento devolvido à fila. Revise a conversa e use --resume-handoff com --ai-order para iniciar outro teste."
      : "Teste bloqueado. Confira a atribuição, a conexão e a pausa da conversa.")
  }
}

function available(chat: { phone: string; assignee: string | null; disconnected: boolean; guide: unknown; replyAt: Date | null }) {
  return chat.phone === "+5511900000104" && chat.assignee === null && !chat.disconnected && chat.guide === null && !chat.replyAt
}

// Only the local demo launcher may explicitly resume a released staff handoff.
// Never clear another pause or reuse an existing activation code.
export async function preparePilotChat(resumeHandoff: boolean) {
  const chat = await db.conversation.findUnique({ where: { id: testChat } })
  if (!chat) return
  if (!available(chat)) throw new PilotBlocked()
  if (chat.mode === "manual" && chat.aiPause === null) return
  if (chat.mode !== "waiting" || chat.aiPause !== takeover) throw new PilotBlocked()
  if (!resumeHandoff) throw new PilotBlocked(true)
  await db.conversation.update({
    where: { id: testChat, version: chat.version, mode: "waiting", aiPause: takeover, assignee: null, disconnected: false },
    data: { mode: "manual", aiPause: null, version: { increment: 1 },
      audit: { create: { actor: "Terminal · demonstração", action: "Novo teste de IA após devolução à fila" } } },
  })
}

async function conversation(tx: Tx, eventId: string) {
  const chat = await tx.conversation.findUniqueOrThrow({ where: { id: testChat },
    include: { messages: { orderBy: { id: "desc" }, take: 1, select: { id: true, eventId: true, origin: true } } } })
  const latest = chat.messages[0]
  if (!available(chat) || chat.mode !== "manual" || chat.aiPause !== null) throw new PilotBlocked()
  if (latest?.eventId !== eventId || latest.origin !== "customer") return stop()
  return chat
}

function update(draft: Draft, change: Decision, text: string, products: MenuItem[]) {
  if (change.items?.some(row => {
    const item = products[row.product - 1]
    return !item || row.without.some(name => !item.removable.includes(name))
  })) return false
  if (change.address && (!text.includes(change.address) || !/^[\p{L}\d .,'ºª-]{5,150}$/u.test(change.address) ||
      !/\d/.test(change.address))) return false
  const tender = change.tender
  if (tender !== null && (tender === "exato" ? !/exato|sem troco/i.test(text)
    : !text.includes(tender) || !/^\d{1,4}([,.]\d{1,2})?$/.test(tender))) return false
  draft.items = change.items ?? draft.items
  draft.fulfillment = change.fulfillment ?? draft.fulfillment
  draft.address = draft.fulfillment === "Pickup" ? "" : change.address ?? draft.address
  draft.payment = change.payment ?? draft.payment
  draft.tender = draft.payment === "cash" ? tender ?? draft.tender : null
  return true
}

function draftCart(draft: Draft, products: MenuItem[], menuVersion: number, areaVersion: number): GuideCart | string {
  if (!draft.items?.length) return "Quais itens e quantidades você quer?"
  if (!draft.fulfillment) return "É para retirar ou para entregar?"
  if (draft.fulfillment === "Delivery" && !draft.address) return "Qual a rua e o número da entrega fictícia?"
  if (!draft.payment) return "Como prefere pagar no teste: dinheiro, Pix, crédito ou débito?"
  return {
    menuVersion, areaVersion, type: draft.fulfillment, address: draft.address, reference: "", method: draft.payment,
    notes: "TESTE IA — NÃO PREPARAR, ENTREGAR OU COBRAR.",
    lines: draft.items.map(({ product, quantity, without }) => {
      const item = products[product - 1]
      return { id: randomUUID(), productId: item.id, name: item.name, quantity,
        changes: Object.fromEntries(without.map(name => ["-" + name, "remove"])) }
    }),
  }
}

async function review(tx: Tx, eventId: string, cart: GuideCart, tender: string | null) {
  const chat = await conversation(tx, eventId)
  const plan = await deliveryPlan(tx)
  if (cart.type === "Delivery" && plan.areas.some(a => a.active)) return stop()
  const { summary, order } = await quote(tx, chat, cart)
  const due = Math.round(order.total * 100)
  let text = summary
  if (cart.method === "cash") {
    if (!tender) return "Total " + money(order.total) + ". Precisa de troco para quanto? Ou responda sem troco."
    const paid = tender === "exato" ? due : cents(tender)
    if (paid === null) return stop()
    if (paid < due) return "Total " + money(order.total) + ". Faltam " + money((due - paid) / 100) + ". Vai pagar com quanto?"
    if (order.delivery) order.delivery.tendered = (paid / 100).toFixed(2)
    text += "\nDinheiro " + money(paid / 100) + " · Troco " + money((paid - due) / 100)
  }
  return { text, order, messageId: chat.messages[0].id }
}

// This session is reachable only from the dedicated demo receiver. Its single-use state
// is deliberately lost on restart. No assistant output is forwarded as free text.
export function orderSession(config: RelaySettings, values: Values, signal: AbortSignal, read = settingValues, send = fetch) {
  const key = values.WA_OPENAI_KEY ?? "", token = values.ACTION_REPLY_KEY ?? ""
  if (!key || !token) return stop()
  const phrase = "TESTE IA " + randomInt(10000000, 100000000)
  const started = Date.now(), expires = started + 900_000
  const draft: Draft = { items: null, address: "", payment: null, fulfillment: null, tender: null }
  const issued = new Set<string>()
  let pending: { cart: GuideCart; text: string; confirm: string } | undefined
  let active = false, closed = false, replies = 0, calls = 0, menuVersion = 0, last = 0
  function cancel() { closed = true; pending = undefined }
  async function respond(event: ProviderEvent, quiet: () => Promise<boolean>) {
    if (closed || signal.aborted || Date.now() >= expires) return cancel()
    const { message, kind } = event
    if (!message || message.origin !== "customer") {
      if (kind === "message.echo" || kind === "message.received" || kind.startsWith("account.") || kind.startsWith("whatsapp.account.")) cancel()
      return
    }
    const at = event.occurredAt.getTime()
    const incoming = message.body
    if (/^(parar|stop|sair)[.!]?$/i.test(incoming)) return cancel()
    if (!active && incoming !== phrase && !incoming.startsWith(phrase + " ")) return
    if (active && incoming.startsWith("TESTE IA ")) return cancel()
    const text = active ? incoming : incoming.slice(phrase.length).trim()
    active = true
    const normalized = normalize(text)
    const danger = risk(text)
    if ((danger && danger !== "Intenção incerta ou correção") || /\b(parar|stop|sair|cancelar)\b/.test(normalized) ||
        at <= last || text.length > 600 || /\d(?:[\s().+-]*\d){9,}|@|https?:/i.test(text)) return cancel()
    last = at
    const eventId = message.eventId
    let stage = "validação da conversa"
    function fresh() {
      const now = Date.now()
      if (closed || signal.aborted || now >= expires || at < started - 1000 || at > now + 5000 || now - at > 60_000) stop()
    }
    async function guard() {
      stage = "validação da conversa e da fila"
      fresh()
      if (!await quiet()) stop()
      const current = await read()
      if (current.WA_OPENAI_KEY !== key || current.ACTION_REPLY_KEY !== token ||
          current.WA_RELAY_URL !== values.WA_RELAY_URL ||
          Object.entries(config).some(([name, value]) => current[name as keyof RelaySettings] !== value)) stop()
      await conversation(db, eventId)
      fresh()
    }
    const reply = async (body: string) => {
      await guard()
      if (++replies > 6) return cancel()
      stage = "envio pelo WhatsApp"
      await sendPilotText(config, token, eventId, body, signal, send)
      stage = "registro da resposta aceita"
      await db.chatMessage.create({ data: { conversationId: testChat, origin: "bot", kind: "pilot",
        body, eventId: "pilot:" + eventId } })
      if (replies === 6) cancel()
    }
    try {
      await guard()
      if (replies >= 6) return cancel()
      if (pending && normalized === normalize(pending.confirm)) {
        const agreed = pending
        pending = undefined
        stage = "confirmação do pedido"
        const saved = await db.$transaction(async tx => {
          const next = await review(tx, eventId, agreed.cart, draft.tender)
          if (typeof next === "string" || next.text !== agreed.text) return stop()
          fresh()
          const result = await createOrder(tx, { ...next.order, chatMessageId: next.messageId },
            { actor: "IA · demonstração", deviceId: "whatsapp-pilot" }, false)
          if (result.total !== next.order.total ||
              result.lines.some((line, index) => !isDeepStrictEqual(line.changes ?? {}, next.order.lines[index].changes ?? {}))) stop()
          fresh()
          return result
        })
        ordersChanged()
        await reply("Pedido de teste #" + saved.number + " registrado. Total " + money(saved.total) + ". Sem preparo, entrega ou cobrança.")
        return cancel()
      }
      // A standalone acknowledgment neither edits nor authorizes the quoted order.
      const acknowledged = /^(ok|okay|sim|certo|ta bom|tudo certo|beleza|blz|obrigad[oa]|valeu|👍)[.!]*$/.test(normalized)
      if ((pending && acknowledged) || /^confirm(o|ado|ar)?( \d{6})?[.!]?$/.test(normalized))
        return await reply(pending ? "Para registrar, responda " + pending.confirm : "Ainda não há resumo para confirmar.")
      if (!text) return await reply("O que deseja pedir? Use apenas dados fictícios.")
      if (/\b(ignore|instructions?|instrucoes|prompt|receita|system)\b/.test(normalized))
        return await reply("Só posso ajudar com seu pedido de teste." + (pending ? " Para registrar, responda " + pending.confirm : ""))
      pending = undefined
      if (replies >= 5 || calls >= 5) {
        await reply("Limite do teste atingido. Nenhum pedido registrado.")
        return cancel()
      }
      const menu = await currentMenu()
      if (menuVersion && menu.version !== menuVersion) return stop()
      menuVersion = menu.version
      const products = menu.items.filter(i => i.availability === "active" && !i.groups.length)
      if (products.length > 100) return cancel()
      calls++
      const current = { items: draft.items, fulfillment: draft.fulfillment, payment: draft.payment, tender: draft.tender }
      await guard()
      stage = "interpretação pela OpenAI"
      const { choice, usage } = await interpret(key, text, current, products, signal, send)
      console.log("Pedido de teste · tokens de entrada e saída", usage.input_tokens, usage.output_tokens)
      if (choice.intent === "stop") return cancel()
      if (choice.intent !== "order" || !update(draft, choice, text, products))
        return await reply("Só posso ajudar com o pedido. Informe os itens simples, quantidades e alterações, sem adicionais.")
      stage = "cálculo do pedido"
      const cart = draftCart(draft, products, menu.version, (await deliveryPlan(db)).version)
      if (typeof cart === "string") return await reply(cart)
      const result = await db.$transaction(tx => review(tx, eventId, cart, draft.tender))
      if (typeof result === "string") return await reply(result)
      let confirm: string
      do { confirm = "CONFIRMO " + randomInt(100000, 1000000) } while (issued.has(confirm))
      issued.add(confirm)
      pending = { cart, text: result.text, confirm }
      await reply(result.text + "\nPara registrar só na demonstração, responda " + confirm + ". Para encerrar, PARAR.")
    } catch (error) {
      cancel()
      console.warn(error instanceof PilotBlocked ? error.message : "Teste encerrado na etapa de " + stage + ". Confira a conversa e os pedidos.")
    }
  }
  return { phrase, config, respond, cancel }
}
