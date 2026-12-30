import { normalize } from "../../../src/search.ts"
import { randomBytes, randomInt } from "node:crypto"
import { Prisma, type OnlineOrder, type WaChat } from "../../../generated/prisma/client.ts"
import { fits, plannable, type MethodInfo } from "../../../src/payments.ts"
import { cardProblem } from "../../../src/store/card.ts"
import type { StoreConfig } from "../../../src/store/config.ts"
import { codeLetters, type Details } from "../../../src/store/model.ts"
import { pixProblem } from "../../../src/store/pix.ts"
import { db } from "../../db.ts"
import { paymentConfig } from "../../payments/config.ts"
import type { Tx } from "../../stock.ts"
import { cardsReady, pixReady } from "../../store/ahead.ts"
import { cameBack, openCharge } from "../../store/charges.ts"
import { detailsOf, lockRow } from "../../store/orders.ts"
import { digest, publishedConfig, readState } from "../../store/state.ts"
import type { Deps } from "./agent.ts"
import { lockChat, note, say, windowMs } from "./inbox.ts"
import { taps, words, type Choice } from "./words.ts"

/*
 * Pix and cards paid in the chat, before the kitchen starts (owner request, 2026-12-27). The money follows the rules of the
 * online store and the Totem in store/charges.ts: only the provider's own answer says it arrived, the order exists only
 * then, and what cannot be made goes back by itself. Nothing about a card passes through the chat: it is typed on the
 * provider's page. What the customer writes or sends proves nothing.
 */
const minute = 60_000
export const agentActor = { actor: "Atendente virtual", deviceId: "whatsapp" }

/** A way to pay, by the id its button carries. `ahead`: now, through the provider. Otherwise on delivery or pickup. */
export type PayOption = { id: string; method: string; name: string; /** Without "agora" or "ao receber". */ base: string; /** As the customer reads it: "Pix na entrega". */ label: string; category: MethodInfo["category"]; ahead?: "pix" | "card" }
type Type = "Delivery" | "Pickup"

/**
 * Methods that only exist for the provider's page, such as "Pix Online", are no way to pay a courier (owner report,
 * 2026-12-27). Told by the name, or by being the store's own while another of the same kind is taken at the door.
 */
export function atDoor<T extends Pick<MethodInfo, "id" | "name" | "category">>(methods: T[], online: string[]) {
  const named = (m: T) => /\b(on ?line|site|internet|mercado pago)\b/.test(normalize(m.name).replace(/[^a-z0-9]+/g, " "))
  return methods.filter(m => !named(m) && !(online.includes(m.id) && methods.some(o => o !== m && o.category === m.category && !named(o) && !online.includes(o.id))))
}

/** The ones Pagamentos accepts for this kind of order, those of the published store that a provider confirms first. */
export async function payOptions(tx: Tx, type: Type | undefined): Promise<PayOption[]> {
  const { methods } = await paymentConfig(tx), usable = plannable(methods).filter(m => m.active), at = (m: MethodInfo) => (type ? [type] : ["Delivery", "Pickup"] as const).some(orderType => fits(m, { source: "WhatsApp", orderType }))
  const store = (await publishedConfig(await readState(tx), tx))?.config, config = pixReady() || cardsReady() ? store : undefined, now: PayOption[] = []
  const add = (ahead: "pix" | "card", { method }: StoreConfig["pix"] | StoreConfig["card"], base: string) => { const m = usable.find(x => x.id === method && at(x)); if (m) now.push({ id: "now:" + ahead, method, name: base + " agora", label: base + " agora", base, category: m.category, ahead }) }
  if (config?.pix.on && pixReady() && !pixProblem(config.pix, methods)) add("pix", config.pix, "Pix")
  if (config?.card.on && cardsReady() && !cardProblem(config.card, methods)) add("card", config.card, "Cartão")
  const online = [store?.pix.on && store.pix.method, store?.card.on && store.card.method].filter(m => !!m) as string[]
  return [...now, ...atDoor(usable.filter(at), online).map(m => ({ id: m.id, method: m.id, name: now.length ? m.name + " ao receber" : m.name, label: now.length ? m.name + (type === "Delivery" ? " na entrega" : type === "Pickup" ? " na retirada" : " ao receber") : m.name, base: m.name, category: m.category }))]
}

export type Ahead = { card: boolean; details: Details; menuVersion: number; areaVersion: number; when: number }
/** Writes down what will be paid, with the chat held. The provider hears of it after this is saved. */
export async function startPaying(tx: Tx, chat: Pick<WaChat, "id">, quoteId: string, { card, details, menuVersion, areaVersion, when }: Ahead, now: number) {
  const published = (await publishedConfig(await readState(tx), tx))!, payBy = new Date(now + published.config[card ? "card" : "pix"].minutes * minute)
  // Apart from the online store in every list, limit and figure, as the Totem's.
  const made = await tx.onlineOrder.create({ data: { id: quoteId, totem: true, whatsapp: true, state: "paying", payBy, deadline: payBy, tokenHash: digest(randomBytes(32).toString("hex")), digest: "", code: Array.from({ length: 5 }, () => codeLetters[randomInt(codeLetters.length)]).join(""),
    orderType: details.kind === "delivery" ? "Delivery" : "Pickup", details: details as unknown as Prisma.InputJsonValue, totalCents: details.totalCents, menuVersion, areaVersion, storeVersion: published.version, promisedAt: new Date(when), createdAt: new Date(now),
    events: { create: { action: "Enviado", ...agentActor } } } })
  await openCharge(tx, { ...made, payBy }, card, now)
  await tx.waQuote.update({ where: { id: quoteId }, data: { state: "paying" } })
  await note(tx, chat.id, agentActor.actor, "Pediu o pagamento de " + words.reais(details.totalCents))
}

/** The request this chat is paying for now, or that was just paid and is becoming an order. */
export async function payingOf(chatId: number, tx: Tx | typeof db = db) {
  const quote = await tx.waQuote.findFirst({ where: { chatId, state: "paying" }, orderBy: { createdAt: "desc" }, select: { id: true } })
  const row = quote && await tx.onlineOrder.findUnique({ where: { id: quote.id }, select: { id: true, state: true, totalCents: true, payBy: true } })
  return row && (row.state === "paying" || row.state === "submitted") ? row : null
}
/** The customer changed their mind. False when the money arrived first, and then the order goes on. */
export async function cancelPaying(tx: Tx, id: string, now: number) {
  const row = await lockRow(tx, id)
  if (row.state !== "paying") return false
  await tx.onlineOrder.update({ where: { id }, data: { state: "canceled", decidedAt: new Date(now), decidedBy: agentActor.actor } })
  await tx.onlineEvent.create({ data: { onlineId: id, action: "Cancelado no WhatsApp", ...agentActor } })
  await tx.waQuote.updateMany({ where: { id }, data: { state: "void" } })
  return true
}

/**
 * The chat goes to somebody else, or to silence, with a code still open. Paid later it would make an order nobody expects
 * any more, without the allergy just told or beside the one the team made. The code ends, but not here: the provider is
 * asked first, since the money may have arrived already. True when there was one. Call with the chat held.
 */
export const endPaying = async (tx: Tx, chatId: number) => (await tx.waQuote.updateMany({ where: { chatId, state: "paying" }, data: { state: "ending" } })).count > 0
/** Ends those codes, also while stopped or off, when nobody could tell the customer what became of a payment. */
async function endLoose(all: boolean, now: number) {
  let changed = false
  for (const { id, chatId } of await db.waQuote.findMany({ where: { state: { in: all ? ["ending", "paying"] : ["ending"] } }, select: { id: true, chatId: true } })) {
    const open = async () => (await db.onlineOrder.findUnique({ where: { id }, select: { state: true } }))?.state
    if (await open() === "paying") await cameBack(id)
    const state = await open()
    // Paid: it is becoming an order, and acceptance closes the summary.
    if (state === "submitted") continue
    changed = await db.$transaction(async tx => {
      await lockChat(tx, chatId)
      if (state === "paying") return cancelPaying(tx, id, now)
      return (await tx.waQuote.updateMany({ where: { id, state: { in: ["ending", "paying"] } }, data: { state: state === "accepted" ? "used" : "void" } })).count > 0
    }) || changed
  }
  return changed
}
/** A paid order whose number cannot be told now. Somebody of the team does it. */
async function flagUntold() {
  let changed = false
  const rows = await db.waQuote.findMany({ where: { state: "used", createdAt: { gt: new Date(Date.now() - windowMs) }, order: { canceledAt: null, payments: { some: { charge: { isNot: null } } } } }, select: { id: true, chatId: true, order: { select: { number: true } } } })
  for (const { id, chatId, order } of rows) {
    if (await db.waOutbound.count({ where: { key: "primos:order:" + id } })) continue
    const reason = "Pedido #" + order!.number + " pago, e o cliente ainda não foi avisado"
    changed = (await db.waChat.updateMany({ where: { id: chatId, state: { not: "human" }, withdrawnAt: null, reason: { not: reason } }, data: { state: "waiting", reason, version: { increment: 1 } } })).count > 0 || changed
    await db.waChat.updateMany({ where: { id: chatId, state: "waiting", waitingSince: null }, data: { waitingSince: new Date() } })
  }
  return changed
}

/** The only reasons written for a customer. Others were written for the team. */
const telling = / (em falta|sem embalagem|saiu do cardápio|mudou no cardápio)\b/
type Row = Prisma.OnlineOrderGetPayload<{ include: { charges: { include: { refunds: true } }; order: { select: { number: true; promisedAt: true; delivery: { select: { arrival: true } } } } } }>
type News = { key: string; kind: "payment" | "order"; body: string; choices?: Choice[]; more?: string; /** The request can no longer be paid. */ end?: boolean }
/** What the customer has to hear about this request now. Each is said once. */
function newsOf(row: Row, now: number): News | null {
  const [charge] = row.charges, { id } = row, card = !!detailsOf(row).method?.card, retry = [taps.again(id), taps.otherPay(id), taps.human]
  if (row.state === "accepted" && row.order) {
    const { number, promisedAt, delivery } = row.order
    return { key: "order:" + id, kind: "order", choices: [taps.human], body: words.ordered(number, row.totalCents, +(delivery?.arrival ?? promisedAt), !!delivery, card ? "Pago com cartão" : "Pago com Pix"), end: true }
  }
  // Money for something that did not become an order, whatever the reason.
  const back = row.charges.some(c => c.state === "confirmed" && c.refunds.length > 0)
  if (row.state === "rejected") return { key: "rejected:" + id, kind: "payment", body: words.unmade(telling.test(row.message ?? "") ? row.message! : "", back), choices: [taps.human], end: true }
  if ((row.state === "expired" || row.state === "canceled") && back) return { key: "returned:" + id, kind: "payment", body: words.returned, choices: [taps.human], end: true }
  // Paid and neither an order nor returned, as after a restored copy. A person decides, and nobody is asked to pay again.
  if (row.charges.some(c => c.state === "confirmed")) return null
  if (row.state === "expired") return { key: "expired:" + id, kind: "payment", body: words.payExpired, choices: retry, end: true }
  if (row.state !== "paying" || !charge || !row.payBy || +row.payBy <= now) return null
  if (charge.review) return { key: "review:" + charge.id, kind: "payment", body: words.payReview, choices: [taps.human] }
  if (charge.state === "waiting" && !charge.cancelAsked && card && charge.url) return { key: "pay:" + charge.id, kind: "payment", body: words.payCard(row.totalCents, charge.url, +row.payBy), choices: taps.paying(id) }
  if (charge.state === "waiting" && !charge.cancelAsked && !card && charge.payload) return { key: "pay:" + charge.id, kind: "payment", body: words.payPix(row.totalCents, +row.payBy), choices: taps.paying(id), more: charge.payload }
  if (charge.state === "refused" && card) return { key: "refused:" + charge.id, kind: "payment", body: words.payRefused, choices: [taps.otherPay(id), taps.human] }
  if (["refused", "failed", "expired", "canceled"].includes(charge.state)) return { key: "failed:" + charge.id, kind: "payment", body: words.payFailed, choices: retry, end: true }
  return null
}

/** Whether a code or link may still be paid, asked again at the moment it leaves. */
export async function stillPayable(tx: Tx, key: string, now: number) {
  const charge = await tx.pixCharge.findUnique({ where: { id: key.split(":")[2] }, select: { state: true, cancelAsked: true, online: { select: { state: true, payBy: true } } } })
  return charge?.state === "waiting" && !charge.cancelAsked && charge.online.state === "paying" && +(charge.online.payBy ?? 0) > now
}

/** Reads where each payment is and writes what the customer has to know. A crash only delays it to the next round. */
export async function tellPayments(deps: Deps) {
  const config = await deps.read(), now = deps.now(), quiet = !config || (await db.waState.findUniqueOrThrow({ where: { id: 1 } })).stopped
  const ended = await endLoose(quiet, now)
  if (!config || quiet) return await flagUntold() || ended
  // Requests ended by a restored copy were settled, one way or another, long ago.
  const rows = await db.onlineOrder.findMany({ where: { whatsapp: true, createdAt: { gt: new Date(now - windowMs) }, OR: [{ decidedBy: null }, { decidedBy: { not: "restauração" } }] }, orderBy: { createdAt: "asc" },
    include: { charges: { orderBy: { createdAt: "desc" }, include: { refunds: true } }, order: { select: { number: true, promisedAt: true, delivery: { select: { arrival: true } } } } } })
  let changed = ended
  for (const row of rows) {
    const news = newsOf(row, now), key = news && "primos:" + news.key
    if (!news || await db.waOutbound.count({ where: { key: key! } })) continue
    changed = await db.$transaction(async tx => {
      const quote = await tx.waQuote.findUnique({ where: { id: row.id }, select: { chatId: true } }), chat = quote && await lockChat(tx, quote.chatId)
      if (!chat || chat.account !== config.account || await tx.waOutbound.count({ where: { key: key! } })) return false
      if (news.key.startsWith("failed:")) { if (!await cancelPaying(tx, row.id, now)) return false }
      else if (news.end) await tx.waQuote.updateMany({ where: { id: row.id, state: { in: ["paying", "ending"] } }, data: { state: news.kind === "order" ? "used" : "void" } })
      if (news.kind === "order") {
        await tx.waChat.update({ where: { id: chat.id }, data: { cart: Prisma.DbNull, misses: 0, version: { increment: 1 } } })
        await note(tx, chat.id, agentActor.actor, "Registrou o pedido #" + row.order!.number + ", já pago")
      }
      await say(tx, config, chat, { kind: news.kind, key: news.key, body: news.body, choices: news.choices }, now)
      // The code goes alone, so one long press copies exactly it.
      if (news.more) await say(tx, config, chat, { kind: "payment", key: news.key + ":code", body: news.more }, now)
      return true
    }) || changed
  }
  return changed
}
export type Paying = NonNullable<Awaited<ReturnType<typeof payingOf>>> & Pick<OnlineOrder, "id">
