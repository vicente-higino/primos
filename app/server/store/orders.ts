import { openCharge, paidAhead, recordAhead, returnUnaccepted } from "./charges.ts"
import { randomInt, randomUUID } from "node:crypto"
import { Prisma, type OnlineOrder, type StoreState } from "../../generated/prisma/client.ts"
import { quote, type Area, type DeliveryPlan } from "../../src/areas.ts"
import { addressText } from "../../src/addresses.ts"
import type { MenuItem } from "../../src/catalog.ts"
import { channelItems } from "../../src/channelPrices.ts"
import { phoneKey } from "../../src/customers.ts"
import type { DeliveryInput } from "../../src/delivery.ts"
import type { NewRestaurantOrder } from "../../src/domain.ts"
import { ticketStations } from "../../src/kitchen.ts"
import { available, prepare, takesPackaging, withRemovals } from "../../src/recipes.ts"
import { missingRemovals, usesOut } from "../../src/stock.ts"
import { defaultConfig, hoursOf, kindLabels, kindType, pauses, rejections, type OrderKind, type Rejection, type StoreConfig } from "../../src/store/config.ts"
import { dayOf, openWindow, slotsOf, timeText, whenText } from "../../src/store/hours.ts"
import { codeLetters, type Check, type CheckInput, type CheckedLine, type Details, type Problem, type SubmitInput } from "../../src/store/model.ts"
import { deliveryPlan } from "../areas.ts"
import { CrmError, rootOf } from "../crm/common.ts"
import { freeDeliveryGap } from "../../src/crm/engine.ts"
import { pricedLines, priceSale } from "../crm/pricing.ts"
import { db } from "../db.ts"
import { MenuInvalid } from "../menu.ts"
import { DeliveryError } from "../delivery.ts"
import { createOrder } from "../orders.ts"
import { PaymentError } from "../payments/config.ts"
import { stockMenu, unavailableIngredients } from "../stock.ts"
import { benefitsOf } from "./benefits.ts"
import { readyLoad } from "../load.ts"
import { turn } from "./limits.ts"
import { busyNow, slotCounts } from "./capacity.ts"
import { hiddenOnline, kindState, methodsFor, preparation } from "./catalog.ts"
import { check, digest, lockStore, offered, publishedConfig, readState, todayOf, StoreError, type By, type Tx } from "./state.ts"

export const machine: By = { actor: "Loja online", deviceId: "loja-online" }
export const totem: By = { actor: "Totem", deviceId: "totem" }
/** The agent of the WhatsApp, for what was paid in the chat. */
const chatAgent: By = { actor: "Atendente virtual", deviceId: "whatsapp" }
export const customerActor = "Cliente"
const minute = 60_000

export const detailsOf = (row: Pick<OnlineOrder, "details">) => row.details as unknown as Details

export type Visitor = { accountId: number | null; customerId: number | null }
export const stranger: Visitor = { accountId: null, customerId: null }
type Work = { check: Check; config: StoreConfig; state: StoreState; plan: DeliveryPlan; areaId: string | null; prep: number; travel: number; items: MenuItem[]; table: string | null }

const reais = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })

/** The area a point belongs to, or why it cannot be told. Never picks one by itself when in doubt. */
export function areaAt(plan: DeliveryPlan, config: Pick<StoreConfig, "areas">, point: { lat: number; lng: number } | null): { area: { id: string; name: string; minutes: number; feeCents: number; minimumCents: number } } | { problem: string } {
  if (!plan.version) return { problem: "Entrega indisponível no momento." }
  const rules = (id: string) => config.areas[id] ?? {}
  if (!plan.areas.some(a => a.active)) return rules("default").off ? { problem: "Entrega indisponível no momento." }
    : { area: { id: "default", name: "", minutes: plan.minutes, feeCents: plan.feeCents, minimumCents: rules("default").minimumCents ?? 0 } }
  if (!point) return { problem: "Informe o endereço para calcular a entrega." }
  const { matches, area } = quote(plan, point)
  if (matches.length > 1) return { problem: "Este ponto fica no limite entre duas áreas. Ajuste o local no mapa ou fale com o restaurante." }
  if (!area || !matches.length) return { problem: "Ainda não entregamos nesse endereço." }
  if (rules(area.id).off) return { problem: "Não estamos entregando nessa região pela loja online agora." }
  return { area: { id: area.id, name: area.name, minutes: area.minutes ?? plan.minutes, feeCents: area.feeCents ?? plan.feeCents, minimumCents: rules(area.id).minimumCents ?? 0 } }
}

const paused = (state: ReturnType<typeof kindState>, kind: OrderKind, now: number) => {
  const name = kind === "delivery" ? "Entregas" : kind === "pickup" ? "Retiradas" : "Pedidos"
  if (state.reason === "paused") return name + " em pausa" + (state.until ? ". Voltamos " + whenText(Date.parse(state.until), now) + "." : " no momento.")
  if (state.reason === "full") return "A cozinha está no limite agora. Tente em alguns minutos" + (state.later ? " ou agende." : ".")
  return (state.reason === "ending" ? "Os pedidos de hoje já encerraram." : "Estamos fechados.") + (state.opensAt ? " Abrimos " + whenText(Date.parse(state.opensAt), now) + "." : "")
}

/** What is missing for free delivery. Before the address is known, only what holds in every area the store serves. */
function missingForFree(plan: DeliveryPlan, config: StoreConfig, area: { id: string; feeCents: number } | null, { pricing, candidates, settings }: Awaited<ReturnType<typeof priceSale>>): number | null {
  // A hard margin floor depends on the cost of items not chosen yet, so nothing can be promised.
  if (!pricing.lines.length || (settings.marginHard && settings.marginPercent !== null)) return null
  const areas = area ? [area] : plan.areas.filter(a => a.active && !config.areas[a.id]?.off).map(a => ({ id: a.id, feeCents: a.feeCents ?? plan.feeCents }))
  const gaps = areas.map(a => freeDeliveryGap({ lines: pricing.lines, feeCents: a.feeCents, facts: { ...pricing.facts, areaId: a.id === "default" ? null : a.id }, candidates, guard: pricing.guard }))
  return gaps.length && gaps.every(g => g !== null) ? Math.max(...gaps) : null
}

/**
 * The cart as the restaurant sees it now: prices, offers, fee, times and everything that stops it. The browser's own
 * figures are never read. It changes nothing.
 */
export async function evaluateCart(tx: Tx, input: CheckInput, who: Visitor, now: number): Promise<Work> {
  const state = await readState(tx), published = await publishedConfig(state, tx)
  check(published && state.accepting, "A loja não está recebendo pedidos agora.", "closed")
  const { config, version: storeVersion } = published, { kind } = input
  check(config.kinds[kind], kindLabels[kind] + " não está disponível na loja.", "closed")
  const menu = await stockMenu(tx), out = await unavailableIngredients(tx), plan = await deliveryPlan(tx), problems: Problem[] = [], online = channelItems(menu.items, "Online")
  const lines: CheckedLine[] = []
  for (const line of input.lines) {
    const item = menu.items.find(i => i.id === line.productId), show = item && config.products[item.id], bad = (text: string) => { problems.push({ code: "item", text, line: line.id }) }
    const gone = (name: string) => { bad(name + " não está mais disponível."); lines.push({ ...line, name, unitCents: 0, without: [] }) }
    if (!item || hiddenOnline(item, config)) { gone(item?.name ?? "Este produto"); continue }
    const without = missingRemovals(item, out).filter(name => !line.changes["-" + name]), changes = withRemovals(line.changes, without)
    let unitCents = 0
    try {
      const { price, parts } = prepare(online.find(i => i.id === item.id)!, changes, false, online)
      unitCents = Math.round(price * 100)
      const short = parts.find(p => usesOut(p, out))
      if (!available(item, menu.items)) bad(item.name + " está em falta hoje.")
      else if (short) bad(item.name + ": " + short.name + " em falta. Escolha outra opção.")
      else if (chosenOut(item, changes)) bad(item.name + ": " + chosenOut(item, changes) + " em falta. Escolha outra opção.")
      else if (item.packagingOut && takesPackaging(kindType[kind])) bad(item.name + " não está disponível para " + kindLabels[kind].toLowerCase() + " hoje.")
      else if (show?.not?.includes(kind)) bad(item.name + " não é vendido para " + kindLabels[kind].toLowerCase() + ".")
      else if (show?.hours?.length && !openWindow({ periods: show.hours, special: [] }, input.slot ? Date.parse(input.slot) : now)) bad(item.name + " não é servido neste horário.")
    } catch { bad("Confira as opções de " + item.name + ".") }
    lines.push({ ...line, changes, name: item.name, unitCents, without })
  }
  const valid = lines.filter(l => l.unitCents > 0 || !problems.some(p => p.line === l.id))
  // Table
  let table: string | null = null
  if (kind === "table") {
    const visit = input.visit ? await tx.tableVisit.findUnique({ where: { id: input.visit }, include: { table: true } }) : null
    if (!visit || visit.closedAt || +visit.expiresAt <= now) problems.push({ code: "store", text: "Esta mesa não está aberta para pedidos. Peça o código a um atendente." })
    else table = visit.table.name
  }
  // Place and fee
  const place = kind === "delivery" ? areaAt(plan, config, input.point) : null
  if (place && "problem" in place) problems.push({ code: "area", text: place.problem })
  const area = place && "area" in place ? place.area : null, feeCents = area?.feeCents ?? 0
  // Payment
  const methods = methodsFor(config, kind, await offered(tx)), method = input.method === null ? null : methods.find(m => m.id === input.method && !!m.prepay === !!input.prepay) ?? null
  if (input.method !== null && !method) problems.push({ code: "method", text: "Esta forma de pagamento não está mais disponível." })
  // Price, by the same calculation as the counter
  const asked = { codes: input.codes, rewards: who.customerId === null ? [] : input.rewards, choices: [], cashback: who.customerId === null ? 0 : input.cashback }
  const sale = { source: "Online" as const, orderType: kindType[kind], method: method?.id ?? null, areaId: area && area.id !== "default" ? area.id : null, feeCents }
  const costed = pricedLines(valid.map(({ id, productId, name, quantity, changes }) => ({ id, productId, name, quantity, changes })), menu.items, "Online")
  let sold
  try { sold = await priceSale(tx, sale, costed, who.customerId, asked, { at: now }) } catch (error) {
    if (!(error instanceof CrmError)) throw error
    problems.push({ code: "benefit", text: error.message })
    sold = await priceSale(tx, sale, costed, who.customerId, { codes: [], rewards: [], choices: [], cashback: 0 }, { at: now })
  }
  const { priced } = sold.pricing
  // Limits
  const units = lines.reduce((sum, l) => sum + l.quantity, 0), minimumCents = Math.max(config.minimumCents, area?.minimumCents ?? 0), { limits } = config
  if (priced.itemsCents < minimumCents && kind !== "table") problems.push({ code: "minimum", text: `O pedido mínimo é ${reais(minimumCents)}. Faltam ${reais(minimumCents - priced.itemsCents)}.` })
  if (limits.units && units > limits.units) problems.push({ code: "limit", text: `A loja aceita até ${limits.units} itens por pedido. Para mais, fale com o restaurante.` })
  if (limits.totalCents && priced.totalCents > limits.totalCents) problems.push({ code: "limit", text: `A loja aceita pedidos de até ${reais(limits.totalCents)}. Para mais, fale com o restaurante.` })
  // Time
  const stations = lines.length && !problems.some(p => p.code === "item") ? ticketStations(costedStations(menu.items, lines)) : []
  const prep = await preparation(tx, config, state, lines, menu.items, stations), travel = area ? area.minutes + state.extraTravel : 0
  const current = kindState(config, state, kind, now, await busyNow(tx, config, now)), slots: Check["slots"] = []
  if (current.later) {
    const lead = Math.max(config.schedule.leadMinutes, prep + travel), counts = await slotCounts(tx, now)
    for (const at of slotsOf(hoursOf(config, kind, todayOf(state)), { ...config.schedule, leadMinutes: lead }, now)) slots.push({ at: new Date(at).toISOString(), full: config.schedule.perSlot > 0 && (counts.get(at) ?? 0) >= config.schedule.perSlot })
  }
  if (input.slot) {
    const slot = slots.find(s => s.at === input.slot)
    if (!slot) problems.push({ code: "slot", text: "Este horário não está mais disponível. Escolha outro." })
    else if (slot.full) problems.push({ code: "slot", text: "Este horário lotou. Escolha outro." })
  } else if (!current.now) problems.push({ code: "store", text: paused(current, kind, now) + (current.later && slots.some(s => !s.full) && current.reason !== "full" ? " Você pode agendar." : "") })
  return { config, state, plan, areaId: area?.id ?? null, prep, travel, items: menu.items, table, check: {
    menuVersion: menu.version, storeVersion, lines, problems,
    itemsCents: priced.itemsCents, discountCents: priced.discountCents, feeCents: priced.feeCents, feeDiscountCents: priced.feeDiscountCents, cashbackCents: priced.cashbackCents, totalCents: priced.totalCents,
    offers: priced.applied.map(a => ({ name: a.name, cents: a.itemCents + a.feeCents, ...(a.code ? { code: a.code } : {}) })),
    refused: priced.excluded.filter(e => e.chosen).map(e => ({ name: e.name, reason: e.reason, ...(e.code ? { code: e.code } : {}) })),
    minimumCents, area: area && { name: area.name, minutes: area.minutes }, minutes: prep + travel, methods, slots,
    freeDeliveryCents: kind === "delivery" && plan.version && (area || !input.point) ? missingForFree(plan, config, area, sold) : null,
    ...(who.customerId === null ? {} : { benefits: await benefitsOf(tx, who.customerId) }) } }
}
/** Stations of the cart, only to read how busy they are. */
function costedStations(items: MenuItem[], lines: CheckedLine[]) {
  return lines.flatMap(l => { const item = items.find(i => i.id === l.productId); if (!item) return []; try { return [{ stations: prepare(item, l.changes, true, items).stations }] } catch { return [] } }) as Parameters<typeof ticketStations>[0]
}
/** A chosen option the stock no longer covers. */
function chosenOut(item: MenuItem, changes: Record<string, string>) {
  for (const group of item.groups) for (const option of group.options) if (option.stockOut
    && (group.halves ? [changes["1ª metade"], changes["2ª metade"]].includes(option.label) : (group.max ?? 1) > 1 ? !!changes["#" + option.id] : changes[group.label] === option.label)) return option.label
  return item.extras.find(e => e.stockOut && changes["+" + e.label])?.label
}

export async function checkCart(input: CheckInput, who: Visitor, now = Date.now()) {
  await readyLoad()
  return turn(() => db.$transaction(async tx => (await evaluateCart(tx, input, who, now)).check, { timeout: 15_000 }))
}

const newCode = () => Array.from({ length: 5 }, () => codeLetters[randomInt(codeLetters.length)]).join("")
const contentOf = ({ token: _t, again: _a, id: _i, link: _l, ...rest }: SubmitInput, session = "") => digest(JSON.stringify(rest) + session)
export const maximumPending = 60

/** An order that started in a WhatsApp chat: what takes and checks it, all inside the same transaction. See `whatsapp.ts`. */
export type Linked = {
  session: string
  /** Takes the locks of WhatsApp, which always come before the store's. */
  open: (tx: Tx) => Promise<{
    /** Why it cannot be sent, asked only after a repeat was recognized. The phone of the chat and the notes that stayed there. */
    ready: (lines: SubmitInput["lines"]) => Promise<{ phone: string; lines: SubmitInput["lines"] }>
    /** Something a person has to read before the kitchen gets it. */
    issue: (input: SubmitInput) => string | null
    close: (id: string) => Promise<void>
  }>
}
export type Submitted = { state: OnlineOrder["state"]; code: string; repeated: boolean }
/**
 * Saves what the customer sent. Answers the same for the same id and secret, however many times it arrives. Nothing here
 * is an order yet: numbers, tickets and stock belong to acceptance.
 */
export async function submit(sent: SubmitInput, who: Visitor, now = Date.now(), from?: Linked): Promise<Submitted> {
  const tokenHash = digest(sent.token), content = contentOf(sent, from?.session)
  await readyLoad()
  return turn(() => db.$transaction(async tx => {
    // Before the store's own lock, as everywhere a chat takes part. Ordinary orders never need a chat.
    const chat = await from?.open(tx)
    // Submissions take turns here, so the last place in a window or under a limit goes to one of them.
    await lockStore(tx)
    const saved = await tx.onlineOrder.findUnique({ where: { id: sent.id } })
    if (saved) {
      check(saved.tokenHash === tokenHash && saved.digest === content, "Este pedido já foi usado. Comece um novo.", "used")
      return { state: saved.state, code: saved.code, repeated: true }
    }
    const input = chat ? { ...sent, ...await chat.ready(sent.lines) } : sent
    check(await tx.onlineOrder.count({ where: { totem: false, OR: [{ state: "submitted" }, { state: "paying", payBy: { gt: new Date(now) } }] } }) < maximumPending, "Muitos pedidos esperando resposta. Tente em alguns minutos.", "busy")
    const work = await evaluateCart(tx, input, who, now), { check: result, config } = work, { kind } = input
    if (result.problems.length) throw new StoreError(result.problems[0].text, "changed")
    if (result.menuVersion !== input.menuVersion || result.totalCents !== input.expectedCents || result.lines.some(l => l.without.length))
      throw new StoreError("O cardápio ou os valores mudaram. Confira antes de enviar.", "changed")
    check(result.lines.length, "O carrinho está vazio.")
    const method = result.methods.find(m => m.id === input.method && !!m.prepay === !!input.prepay) ?? null
    check(method || kind === "table", "Escolha a forma de pagamento.")
    check(input.name.trim().length >= 2 || kind === "table", "Informe seu nome.")
    check(kind === "table" || /^\d{10,11}$/.test(phoneKey(input.phone)), "Confira o telefone com DDD.")
    if (kind === "delivery") check(input.place && input.place.street.trim().length >= 3 && input.place.number.trim() && input.place.district.trim(), "Complete rua, número e bairro.")
    const tenderedCents = method?.cash ? input.tenderedCents : null
    check(tenderedCents === null || (tenderedCents >= result.totalCents && tenderedCents <= result.totalCents + 100_000), "O troco precisa ser para um valor maior que o total.")
    const phone = phoneKey(input.phone)
    check(kind === "table" || await tx.onlineOrder.count({ where: { state: "submitted", details: { path: ["phone"], equals: phone } } }) < 3, "Você já tem pedidos esperando resposta. Aguarde o restaurante.", "waiting")
    check(!method?.first || await tx.onlineOrder.count({ where: { state: "paying", payBy: { gt: new Date(now) }, details: { path: ["phone"], equals: phone } } }) < 3, "Você já tem pagamentos abertos. Termine ou cancele um deles.", "waiting")
    // Nobody has paid these yet, and each one holds its ingredients.
    check(!method?.prepay || method.first || await tx.onlineOrder.count({ where: { order: { awaitingPix: true, canceledAt: null }, details: { path: ["phone"], equals: phone } } }) < 2, "Você já tem pedidos esperando pagamento. Pague ou cancele antes de fazer outro.", "waiting")
    if (!input.again && kind !== "table" && await tx.onlineOrder.count({ where: { state: { in: ["submitted", "accepted"] }, createdAt: { gte: new Date(now - 15 * minute) }, totalCents: result.totalCents, details: { path: ["phone"], equals: phone } } }))
      throw new StoreError("Você enviou um pedido igual há poucos minutos.", "duplicate")
    const slot = input.slot ? Date.parse(input.slot) : null, { travel, prep } = work
    const details: Details = { name: input.name.trim(), phone, kind, notes: input.notes.trim(), lines: result.lines,
      place: kind === "delivery" ? { ...input.place!, point: input.point } : null, area: work.areaId ? { id: work.areaId, name: result.area!.name, minutes: result.area!.minutes } : null, method, tenderedCents,
      itemsCents: result.itemsCents, discountCents: result.discountCents, feeCents: result.feeCents, feeDiscountCents: result.feeDiscountCents, cashbackCents: result.cashbackCents, totalCents: result.totalCents, offers: result.offers,
      asked: { codes: input.codes, rewards: who.customerId === null ? [] : input.rewards, cashback: who.customerId === null ? 0 : input.cashback }, prep, travel, table: work.table }
    const code = newCode(), link = input.link && await tx.storeLink.count({ where: { code: input.link, archivedAt: null } }) ? input.link : ""
    // Through the provider, the restaurant hears of it only when it is paid.
    const payBy = method?.first && result.totalCents > 0 ? new Date(now + config[method.card ? "card" : "pix"].minutes * minute) : null
    const made = await tx.onlineOrder.create({ data: { ...(payBy ? { state: "paying" as const, payBy } : {}), id: input.id, tokenHash, digest: content, code, ...(chat ? { startedInWhatsApp: true, issue: chat.issue(input) } : {}), orderType: kindType[kind], details: details as unknown as Prisma.InputJsonValue, totalCents: result.totalCents,
      menuVersion: result.menuVersion, storeVersion: result.storeVersion, areaVersion: work.plan.version, slot: slot === null ? null : new Date(slot), promisedAt: new Date(slot ?? now + (prep + travel) * minute), deadline: payBy ?? answerBy(config, slot, prep + travel, now),
      accountId: who.accountId, visitId: kind === "table" ? input.visit : null, link, createdAt: new Date(now), events: { create: { action: "Enviado", actor: customerActor } } } })
    if (payBy) await openCharge(tx, { ...made, payBy }, !!method?.card, now)
    await chat?.close(made.id)
    return { state: made.state, code, repeated: false }
  }, { timeout: 20_000, maxWait: 15_000 }))
}

/** Until when staff may answer. A booked order has time, but never past the start of its preparation. */
function answerBy({ acceptance }: StoreConfig, slot: number | null, work: number, now: number) {
  const start = slot === null ? now : slot - work * minute
  return new Date(now + (slot === null ? acceptance.minutes * minute : Math.max(acceptance.minutes * minute, Math.min(start - now, 12 * 60 * minute))))
}
/** Its Pix goes on to the restaurant's own key, after acceptance. Call with it locked. */
export async function withoutProvider(tx: Tx, row: OnlineOrder) {
  const { first: _, ...method } = detailsOf(row).method!
  await tx.onlineOrder.update({ where: { id: row.id }, data: { payBy: null, details: { ...detailsOf(row), method } as unknown as Prisma.InputJsonValue } })
}
/** Paid, or on its way without the provider: from here it is a request like any other. Call with it locked. */
export async function toRestaurant(tx: Tx, row: OnlineOrder, now: number) {
  const { prep, travel } = detailsOf(row), config = (await publishedConfig(await readState(tx), tx))?.config ?? defaultConfig
  await tx.onlineOrder.update({ where: { id: row.id }, data: { state: "submitted", deadline: answerBy(config, row.slot && +row.slot, prep + travel, now), ...(row.slot ? {} : { promisedAt: new Date(now + (prep + travel) * minute) }) } })
}
export async function lockRow(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM "OnlineOrder" WHERE id = ${id} FOR UPDATE`
  const row = await tx.onlineOrder.findUnique({ where: { id }, include: { account: { select: { customerId: true } } } })
  check(row, "Pedido online não encontrado.")
  return row
}
const event = (tx: Tx, onlineId: string, who: By, action: string, detail = "") => tx.onlineEvent.create({ data: { onlineId, actor: who.actor, deviceId: who.deviceId, action, detail: detail.slice(0, 500) } })

const money = (cents: number) => (cents / 100).toFixed(2)
const cut = (text: string, size: number) => text.length > size ? text.slice(0, size - 1) + "…" : text

/** What today's kitchen cannot make of an order agreed earlier. `without`: it can still go out without that. */
export function shortages(lines: CheckedLine[], items: MenuItem[], out: Set<number>, kind: Details["kind"]): { text: string; without: boolean }[] {
  const never = (text: string) => [{ text, without: false }]
  return lines.flatMap(line => {
    const item = items.find(i => i.id === line.productId)
    if (!item || item.availability !== "active") return never(line.name + " saiu do cardápio")
    if (item.stockOut) return never(line.name + " em falta")
    if (item.packagingOut && takesPackaging(kindType[kind])) return never(line.name + " sem embalagem")
    const missing = missingRemovals(item, out).filter(name => !line.changes["-" + name])
    try {
      const short = prepare(item, withRemovals(line.changes, missing), false, items).parts.find(p => usesOut(p, out))
      return short ? never(line.name + ": " + short.name + " em falta") : missing.length ? [{ text: line.name + ": " + missing.join(", ") + " em falta", without: true }] : []
    } catch { return never(line.name + " mudou no cardápio") }
  })
}

export type Acceptance = { /** Minutes added to what the customer was told. */ delay?: number; /** Staff agreed with the customer to go without what ran out. */ agreed?: boolean }
/** Turns the request into an order, with the price and terms the customer agreed to. Two operators together get one order. */
export async function accept(id: string, input: Acceptance, who: By, now = Date.now()) {
  await readyLoad()
  return db.$transaction(async tx => {
    const row = await lockRow(tx, id)
    if (row.state === "accepted" && row.orderId) throw new StoreError("Este pedido já foi aceito.", "done")
    check(row.state === "submitted", "Este pedido já foi encerrado. Atualize a lista.", "done")
    const d = detailsOf(row), delay = (input.delay ?? 0) * minute
    // Late answers never start a kitchen on something the customer gave up on.
    check(+row.deadline > now, "O prazo para aceitar terminou.", "done")
    const revision = await tx.menuRevision.findUniqueOrThrow({ where: { version: row.menuVersion } }), menu = { version: revision.version, items: revision.items as unknown as MenuItem[] }
    const today = await stockMenu(tx), out = await unavailableIngredients(tx), short = shortages(d.lines, today.items, out, d.kind), said = short.map(x => x.text).join(" · ")
    // Going without something is a choice for people. A product that left the menu is not.
    if (short.length && !(input.agreed && short.every(x => x.without))) throw new StoreError(said, "short")
    const planRow = await tx.deliveryPlan.findUnique({ where: { version: row.areaVersion } })
    const plan: DeliveryPlan = planRow ? { version: planRow.version, feeCents: planRow.feeCents, minutes: planRow.minutes, areas: planRow.areas as unknown as Area[] } : { version: 0, feeCents: 0, minutes: 45, areas: [] }
    if (row.visitId) { const visit = await tx.tableVisit.findUnique({ where: { id: row.visitId } }); check(visit && !visit.closedAt, "Esta mesa já foi fechada.") }
    // For now: the time starts when the restaurant says yes, as the customer is told while waiting.
    const slot = row.slot && +row.slot, travel = d.travel * minute, arrivalAt = (slot ?? now + (d.prep + d.travel) * minute) + delay, readyAt = arrivalAt - travel, start = readyAt - d.prep * minute
    // Nothing to pay means nothing to wait for. Otherwise the kitchen waits for the money, booked or not.
    const ahead = !!d.method?.prepay && d.totalCents > 0, first = ahead && !!d.method?.first, received = first ? await paidAhead(tx, id) : null
    check(!first || received, "O pagamento não está mais disponível. Atualize a lista.")
    const prepay = ahead && !first, payBy = prepay ? new Date(now + ((await publishedConfig(await readState(tx), tx))?.config.pix.minutes ?? 15) * minute) : null
    const heldUntil = slot && start > now + minute ? new Date(start) : payBy
    // In a chat, whoever writes is known by the number alone, as for an order paid at the door.
    const customerId = row.account?.customerId ?? (row.whatsapp ? (await tx.customer.findFirst({ where: { phone: phoneKey(d.phone), shared: false, mergedIntoId: null, anonymizedAt: null, status: { not: "archived" } }, select: { id: true } }))?.id : undefined)
    const profile = customerId ? await tx.customer.findUnique({ where: { id: (await rootOf(tx, customerId))! }, select: { id: true, name: true, version: true, mergedIntoId: true, anonymizedAt: true } }) : null
    const known = profile && profile.mergedIntoId === null && !profile.anonymizedAt ? profile : null
    const about = [d.table && "Mesa " + d.table, slot && "Agendado para " + timeText(slot) + (dayOf(slot) === dayOf(now) ? "" : " de " + dayOf(slot).slice(8) + "/" + dayOf(slot).slice(5, 7)),
      d.kind !== "delivery" && d.tenderedCents !== null && "Troco para " + reais(d.tenderedCents), d.notes].filter(Boolean).join(" · ")
    const place = d.place, method = d.method?.id
    const delivery: DeliveryInput | undefined = place && d.area ? { areaId: d.area.id, areaVersion: row.areaVersion, ...(place.point ? { point: place.point } : {}), phone: d.phone,
      address: cut(addressText({ street: place.street.trim(), district: place.district.trim(), city: place.city.trim() }, place.number, place.complement, place.cep), 240), reference: cut([place.reference, place.instructions].map(t => t.trim()).filter(Boolean).join(" · "), 160),
      fee: money(d.feeCents), minutes: d.area.minutes, collection: ahead ? "prepaid" : method!, tendered: d.tenderedCents === null ? "" : money(d.tenderedCents) } : undefined
    const sale: NewRestaurantOrder = { id: randomUUID(), source: row.whatsapp ? "WhatsApp" : row.totem ? "Kiosk" : "Online", orderType: kindType[d.kind], status: "new", customer: known?.name ?? (d.name || "Mesa " + d.table), ...(known ? { customerId: known.id, customerVersion: known.version } : {}),
      menuVersion: menu.version, createdAt: new Date(now).toISOString(), promisedAt: new Date(readyAt).toISOString(), total: d.totalCents / 100, ...(about ? { notes: cut(about, 200) } : {}),
      ...(delivery ? { delivery } : {}), ...(method && (!row.totem || row.whatsapp) && (!delivery || ahead) ? { preferredMethod: method } : {}), benefits: { ...d.asked, choices: [], expectedCents: d.totalCents },
      lines: d.lines.map(l => ({ id: randomUUID(), productId: l.productId, name: l.name, quantity: l.quantity, changes: l.changes, ...(l.notes ? { notes: l.notes } : {}), stations: [] })) }
    const order = await createOrder(tx, sale, who, false, undefined, undefined, null, { menu, plan, at: +row.createdAt, readyAt: new Date(readyAt), arrival: delivery ? new Date(arrivalAt) : null, heldUntil, awaitingPix: prepay, paid: !!received, contactPhone: delivery ? undefined : d.phone || undefined })
    check(Math.round(order.total * 100) === d.totalCents, "O total mudou. Recuse e peça para o cliente enviar de novo.")
    if (received) await recordAhead(tx, order, received, method!)
    if (row.whatsapp) await tx.waQuote.updateMany({ where: { id }, data: { orderId: order.id, state: "used" } })
    await tx.onlineOrder.update({ where: { id }, data: { state: "accepted", orderId: order.id, issue: null, payBy, promisedAt: new Date(arrivalAt), decidedAt: new Date(now), decidedBy: who.actor } })
    await event(tx, id, who, "Aceito", ["#" + order.number, input.delay && `+${input.delay} min`, input.agreed && short.length && "Combinado com o cliente: " + said].filter(Boolean).join(" · "))
    return { orderId: order.id, number: order.number, held: !!heldUntil }
  }, { timeout: 20_000, maxWait: 15_000 })
}

/** Errors staff can act on, kept with the request. */
export const explained = (error: unknown) => error instanceof StoreError || error instanceof MenuInvalid || error instanceof CrmError || error instanceof PaymentError || error instanceof DeliveryError
/** The automatic rule, one for ordinary orders and another for those started in a WhatsApp chat. A request it cannot accept waits for a person, with the reason. */
export async function acceptAutomatically(id: string, now = Date.now()) {
  const here = await db.onlineOrder.findUnique({ where: { id }, select: { totem: true, whatsapp: true, startedInWhatsApp: true, issue: true } })
  // What the customer wrote about their health waits for a person, as it would in the chat.
  if (!here || (here.startedInWhatsApp && here.issue)) return false
  if (here.totem) return acceptPaid(id, now, here.whatsapp ? chatAgent : totem)
  const state = await readState(), rules = (await publishedConfig(state))?.config.acceptance
  if (!rules?.[here.startedInWhatsApp ? "fromWhatsApp" : "automatic"] || (state.manualUntil && +state.manualUntil > now)) return false
  try { await accept(id, {}, machine, now); return true } catch (error) {
    if (!explained(error)) throw error
    await db.onlineOrder.updateMany({ where: { id, state: "submitted" }, data: { issue: (error as Error).message.slice(0, 300) } })
    return false
  }
}

/** Paid at the Totem or in a chat, so it cooks at once. What cannot be made goes back whole while the customer is still there. */
async function acceptPaid(id: string, now: number, who: By) {
  try { await accept(id, {}, who, now); return true } catch (error) {
    // Tried again at the next round, until its time to be answered ends and the money goes back.
    if (!explained(error)) { console.error(who.actor + ":", error instanceof Error ? error.name : ""); return false }
    if (error instanceof StoreError && error.code === "done") return false
    // Someone else may have ended it meanwhile.
    try { await reject(id, "unavailable", (error as Error).message.slice(0, 300), "", who); return true } catch (again) { if (again instanceof StoreError) return false; throw again }
  }
}

export async function reject(id: string, reason: Rejection, message: string, note: string, who: By) {
  return db.$transaction(async tx => {
    const row = await lockRow(tx, id)
    check(row.state === "submitted", "Este pedido já foi respondido. Atualize a lista.", "done")
    await tx.onlineOrder.update({ where: { id }, data: { state: "rejected", reason, message: message.trim() || rejections[reason][1], note: note.trim() || null, issue: null, decidedAt: new Date(), decidedBy: who.actor } })
    await returnUnaccepted(tx, id, who)
    await event(tx, id, who, "Recusado", rejections[reason][0] + (note.trim() ? " · " + note.trim() : ""))
  })
}
export async function annotate(id: string, issue: string, who: By) {
  return db.$transaction(async tx => {
    await lockRow(tx, id)
    await tx.onlineOrder.update({ where: { id }, data: { issue: issue.trim() || null } })
    await event(tx, id, who, issue.trim() ? "Falar com o cliente" : "Resolvido", issue.trim())
  })
}
/** More time to answer, while talking to the customer. */
export async function extend(id: string, minutes: number, who: By) {
  return db.$transaction(async tx => {
    const row = await lockRow(tx, id)
    check(row.state === "submitted" && +row.deadline > Date.now(), "Este pedido já foi respondido ou venceu.", "done")
    await tx.onlineOrder.update({ where: { id }, data: { deadline: new Date(+row.deadline + minutes * minute) } })
    await event(tx, id, who, "Prazo de resposta", `+${minutes} min`)
  })
}
/** The customer gives up. Before the answer it ends at once; afterwards staff decide in Pedidos. */
export async function cancelByCustomer(id: string) {
  return db.$transaction(async tx => {
    const row = await lockRow(tx, id), who = { actor: customerActor, deviceId: machine.deviceId }
    // Staff would not see it: these are not in Pedidos online.
    check(!row.totem, "Para cancelar, fale com o caixa.")
    if (row.state === "submitted" || row.state === "paying") {
      await returnUnaccepted(tx, id, who)
      await tx.onlineOrder.update({ where: { id }, data: { state: "canceled", issue: null, decidedAt: new Date(), decidedBy: customerActor } })
      await event(tx, id, who, "Cancelado pelo cliente")
      return
    }
    const order = row.orderId ? await tx.order.findUnique({ where: { id: row.orderId }, select: { status: true, canceledAt: true } }) : null
    check(row.state === "accepted" && order && !order.canceledAt && order.status === "new" && !row.cancelAskedAt, "Este pedido não pode mais ser cancelado por aqui. Fale com o restaurante.")
    await tx.onlineOrder.update({ where: { id }, data: { cancelAskedAt: new Date(), issue: "Cliente pediu o cancelamento" } })
    await event(tx, id, who, "Pediu o cancelamento")
  })
}

/** Requests nobody answered in time. */
export async function expireDue(now = new Date()) {
  const due = await db.onlineOrder.findMany({ where: { state: "submitted", deadline: { lte: now } }, select: { id: true } })
  let changed = false
  // What nobody finished paying. A card the provider still examines gets an hour more, and its money goes back if it comes later.
  for (const row of await db.onlineOrder.findMany({ where: { state: "paying", payBy: { lte: new Date(+now - 2 * minute) } }, select: { id: true } })) changed = await db.$transaction(async tx => {
    const locked = await lockRow(tx, row.id)
    if (locked.state !== "paying" || (+locked.payBy! + 60 * minute > +now && await tx.pixCharge.count({ where: { onlineId: row.id, review: true } }))) return false
    await tx.onlineOrder.update({ where: { id: row.id }, data: { state: "expired", message: "O pagamento não foi concluído a tempo.", decidedAt: now } })
    await event(tx, row.id, machine, "Pagamento não concluído")
    return true
  }) || changed
  for (const { id } of due) changed = await db.$transaction(async tx => {
    const row = await lockRow(tx, id)
    if (row.state !== "submitted" || +row.deadline > +now) return false
    await returnUnaccepted(tx, id, machine)
    await tx.onlineOrder.update({ where: { id }, data: { state: "expired", issue: null, decidedAt: now } })
    await event(tx, id, machine, "Venceu sem resposta")
    return true
  }) || changed
  return changed
}
export const pauseNames = pauses
