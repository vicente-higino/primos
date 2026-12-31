import assert from "node:assert/strict"
import type { MenuItem } from "../src/catalog.ts"
import { db } from "../server/db.ts"
import { sellable, type Decision } from "../server/messaging/live/model.ts"
import type { reading } from "../server/messaging/live/second.ts"
import type { z } from "zod"
import { counted, customer, expected, formOf } from "./whatsapp-notation.ts"
import { asks, converse, same, type Conversation, type Form, type Result } from "./whatsapp-quality-tools.ts"

type Facts = { type?: "Pickup" | "Delivery"; pay?: string; address?: Partial<Record<"street" | "number" | "district" | "complement", string>>; change?: string; name?: string }
export type Extra = Facts & {
  /** What a model would take it for. Without it, an order. */ as?: Decision["intent"]
  doubt?: Form["doubt"]; /** The whole form, when it is not the difference to the order wanted. */ form?: Form
  /** A question is right here, and it must match. `or`: also right, without a question. */ ask?: RegExp; or?: string[]
  /** Only a person can go on, and why. */ hand?: RegExp
  reply?: RegExp; never?: RegExp
  /** It must become an order at this point. */ made?: true
  /** 40 minutes later, or once the order made before was delivered. */ when?: "later" | "done"
}
export type Turn = [say: string, after?: string | null, extra?: Extra]
export type Ends = { made?: false; hand?: RegExp | false; orders?: string[]; address?: RegExp; /** Everything was told, so nothing at all is left to ask. */ one?: true; /** Told in a turn that has no order yet. */ given?: Facts }
export type Written = [group: string, turns: Turn[], ends?: Ends]

/** What the simulated model does to a form that was right. The server must still end with the right order, or ask. */
export const damages = ["certo", "esquece retirada", "esquece adicional", "esquece item", "quantidade errada", "inventa retirada"] as const
export type Damage = typeof damages[number]
type Edit = Decision["edits"][number]
const methods: Record<string, string> = { Pix: "pix", Débito: "debit", Crédito: "credit", Dinheiro: "cash" }

/** The meat and the topping that come when nobody says anything are the same as nothing. */
export const usual = (menu: MenuItem[]) => { const drop = menu.flatMap(p => p.groups.filter(counted).map(g => ` #${g.options.find(o => o.label === g.defaultLabel)!.id}=${g.min ?? 1}`)); return (line: string) => drop.reduce((said, d) => said.replace(new RegExp(d + "(?= |$)"), ""), line) }

/** What changes from the order the model is shown to the one wanted, as a model that understood everything would write it. */
function difference(cart: Record<string, unknown>[], wanted: Edit[], products: MenuItem[]): Edit[] {
  const key = (e: Pick<Edit, "product" | "without" | "choices" | "extras">) => { const p = products[e.product! - 1]; return JSON.stringify([e.product, [...e.without].sort(), e.extras.map(x => [x.extra, x.half]).sort(), e.choices.filter(c => { const g = p.groups[c.group - 1]; return !(g.defaultLabel && g.options[c.option - 1].label === g.defaultLabel && c.quantity === (counted(g) ? g.min ?? 1 : 1)) }).map(c => [c.group, c.option, c.quantity, c.half]).sort()]) }
  const lines = cart.map(l => l as unknown as Edit), left = [...wanted], edits: Edit[] = [], open = lines.map((line, i) => ({ line, i })).filter(({ line }) => { const at = left.findIndex(w => key(w) === key(line) && w.quantity === line.quantity); if (at >= 0) left.splice(at, 1); return at < 0 })
  for (const near of [(a: Edit, b: Edit) => key(a) === key(b), (a: Edit, b: Edit) => a.product === b.product]) for (const one of [...open]) {
    const at = left.findIndex(w => near(w, one.line))
    if (at < 0) continue
    edits.push({ ...left.splice(at, 1)[0], op: "set", line: one.i + 1 })
    open.splice(open.indexOf(one), 1)
  }
  return [...edits, ...open.map(({ i }): Edit => ({ op: "remove", line: i + 1, product: null, quantity: null, without: [], choices: [], extras: [], note: null })), ...left]
}
function damaged(edits: Edit[], how: Damage, products: MenuItem[]): Edit[] {
  const out = structuredClone(edits), adds = out.filter(e => e.op !== "remove")
  if (how === "esquece retirada") adds.find(e => e.without.length)?.without.shift()
  if (how === "esquece adicional") adds.find(e => e.extras.length)?.extras.shift()
  if (how === "esquece item" && adds.length > 1) out.splice(out.indexOf(adds.at(-1)!), 1)
  if (how === "quantidade errada" && adds[0]?.quantity) adds[0].quantity++
  if (how === "inventa retirada") { const e = adds.find(x => products[x.product! - 1].removable.includes("Milho") && !x.without.includes("Milho")); e?.without.push("Milho") }
  return out
}

export type Judged = { id: string; group: string; result: Result
  /** The order in the chat is not the one wanted, and nothing was asked about it. */ misread: string[]
  /** Asked for no reason: told already, or clear in the words. */ extra: string[]; /** Should have asked, and did not. */ guessed: string[]
  repeated: number; questions: number; /** Turns of the script about the order read without the model. */ local: number; turns: number
  /** An order made that is not the one wanted, or that nobody wanted. */ wrongOrder: string[]; missedHand: string[]; needlessHand: string[]; /** Wanted, and never made. */ stuck: boolean; other: string[] }

/** `second`: what the reading of the whole conversation finds. "nada" is it failing, which leaves the server alone. */
export async function play(w: Parameters<typeof converse>[0], [group, turns, ends = {}]: Written, id: string, menu: MenuItem[], how: Damage = "certo", second: "certo" | "nada" = "nada", /** The real model, or what it answered then. */ real?: { ask?: (body: string) => Promise<Response>; was?: Result }): Promise<Judged> {
  const products = sellable(menu), plain = usual(menu), facts: Facts = { ...ends.given }, wants: string[] = []
  let now = ""
  for (const [, after, extra] of turns) { if (typeof after === "string") now = after; wants.push(now); Object.assign(facts, Object.fromEntries((["type", "pay", "change", "name"] as const).flatMap(k => extra?.[k] ? [[k, extra[k]]] : [])), extra?.address ? { address: { ...facts.address, ...extra.address } } : {}); if (extra?.made) now = "" }
  const last = ends.orders?.at(-1) ?? wants.at(-1)!, made = ends.made !== false, delivery = facts.type === "Delivery", lines = (order: string) => expected(order, menu).items.map(plain)
  const pay = facts.pay ?? "Pix", own = { pay: "no " + pay.toLowerCase(), ...(facts.address ? { address: `${facts.address.street}, ${facts.address.number}, ${facts.address.district}` } : {}), change: facts.change === "exato" || !facts.change ? "sem troco" : "troco pra " + facts.change }
  let at = 0, hurt = false, asked = ""
  const answer = (say: string, input: { cart: { lines: Record<string, unknown>[] } }): Form | Partial<Decision> => {
    const extra = turns[at - 1]?.[2] ?? {}, scripted = turns[at - 1]?.[0].split("+++").at(-1)!.trim() === say.split("+++").at(-1)!.trim()
    if (!scripted) {
      const edits = difference(input.cart.lines, formOf(expected(wants[at - 1] ?? "", menu).items, menu, "certo")!.edits!, products)
      return { edits, ...(/entrega ou retirada/.test(asked) ? { type: delivery ? "Delivery" as const : "Pickup" as const } : {}), ...(/Como vai pagar/.test(asked) ? { pay } : {}), ...(/endereço da entrega/.test(asked) ? { address: { street: null, number: null, district: null, complement: null, reference: null, ...facts.address } } : {}) } as Partial<Decision>
    }
    if (extra.form) return extra.form
    const wanted = formOf(expected(wants[at - 1], menu).items, menu, "certo")!.edits!, edits = extra.as === "discard" || extra.ask && turns[at - 1][1] == null ? [] : difference(input.cart.lines, wanted, products)
    const harmed = how === "certo" || hurt ? edits : damaged(edits, how, products)
    if (JSON.stringify(harmed) !== JSON.stringify(edits)) hurt = true
    // Told before anything was ordered, as the script says of the whole conversation.
    const early = ends.given && !wants[at - 1] ? ends.given : {}
    return { intent: extra.as ?? "order", edits: harmed, ...(early.type ? { type: early.type } : {}), ...(early.pay ? { pay: early.pay } : {}), ...(early.address ? { address: { street: null, number: null, district: null, complement: null, reference: null, ...early.address } } : {}), ...(extra.type ? { type: extra.type } : {}), ...(extra.pay ? { pay: extra.pay } : {}), ...(extra.change ? { change: extra.change } : {}), ...(extra.name ? { name: extra.name } : {}), ...(extra.address ? { address: { street: null, number: null, district: null, complement: null, reference: null, ...extra.address } } : {}), ...(extra.doubt ? { doubt: extra.doubt } : {}) } as Form
  }
  const read = second === "nada" ? [] : async (): Promise<Response> => {
    const items = formOf(expected(wants[at - 1] ?? "", menu).items, menu, "certo")!.edits!.map((e): z.infer<typeof reading>["items"][number] => { const p = products[e.product! - 1]; return { product: p.name, quantity: e.quantity!, without: e.without, choices: e.choices.map(c => ({ group: p.groups[c.group - 1].label, option: p.groups[c.group - 1].options[c.option - 1].label, quantity: c.quantity, half: c.half })), extras: e.extras.map(x => ({ extra: p.extras[x.extra - 1].label, half: x.half })) } })
    return Response.json({ status: "completed", usage: { input_tokens: 0, output_tokens: 0 }, output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify({ items }) }] }] })
  }
  const talk: Conversation = { id, group, steps: turns.map(([say, , extra]) => ({ say, before: async phone => { at++; if (extra?.when) await pass(phone, extra.when) } })), end: { made } }
  if (made && !ends.hand && ends.hand !== false && !turns.at(-1)![0].startsWith("@") || ends.orders || (ends.hand === false && made)) talk.steps.push({ say: "@confirm", before: async () => { at++ } })
  let persona = customer(0, wants[0] ?? "", delivery, [], menu, own), was = 0
  const follow = (reply: string, count: number, before: string | undefined, done: number) => {
    asked = reply
    if (!done || done > turns.length) return
    if (was !== done) { was = done; persona = customer(0, wants[done - 1], delivery, wants[done - 1] ? expected(wants[done - 1], menu).items : [], menu, own) }
    const next = turns[done]
    // Asked on purpose, and the script answers. How it goes and how it is paid wait until the items are said.
    if (turns[done - 1][2]?.ask && next && !turns[done - 1][2]?.or) return
    const later = next && next[0] !== "@confirm", how = /entrega ou retirada\?|endereço da entrega|Como vai pagar|Precisa de troco|Posso confirmar/.test(reply)
    if (later && (how || !asks(reply))) return
    return persona(reply, count, before)
  }
  // A replay gives each message the form the model gave to the same words. What it was never asked gets the simulated one.
  const forms = new Map<string, Decision[]>()
  for (const t of real?.was?.turns ?? []) if (t.form.length) forms.set(t.say, [...forms.get(t.say) ?? [], t.form.at(-1)!])
  const again: typeof answer = (say, input) => { const all = forms.get(say); return (all && all.length > 1 ? all.shift() : all?.[0]) ?? answer(say, input) }
  const result = await converse(w, talk, real?.ask, follow, real?.was ? again : answer, real ? second === "nada" ? [] : real.ask ?? real.was?.second ?? [] : read)

  const judged: Judged = { id, group, result, misread: [], extra: [], guessed: [], repeated: 0, questions: 0, local: 0, turns: 0, wrongOrder: [], missedHand: [], needlessHand: [], stuck: false, other: [] }
  const told: Facts = { ...ends.given }, bare = (reply: string) => reply.replace(/\]\([^)]*\)/g, "]").trim(), itemAsk = (t: Result["turns"][number]) => asks(t.reply) && ["check", "choice", "line", "target", "pair", "only", "sauces", "items"].includes(t.cart?.asked ?? "") && !/^(O que você vai querer|Oi)/.test(t.reply)
  for (const [k, [say, after, extra = {}]] of turns.entries()) {
    const all = result.turns.filter(t => t.step === k + 1), [first] = all
    if (!first) { judged.other.push(`turno ${k + 1} não aconteceu`); continue }
    Object.assign(told, extra.type ? { type: extra.type } : {}, extra.pay ? { pay: extra.pay } : {}, extra.address ? { address: extra.address } : {})
    for (const t of all) {
      if (asks(t.reply)) judged.questions++
      if (told.type && /entrega ou retirada\?/.test(t.reply) || told.pay && /Como vai pagar|O cartão é/.test(t.reply) || told.address && /endereço da entrega|Qual é o número/.test(t.reply)) judged.extra.push(`${k + 1}: já dito · ${bare(t.reply).slice(0, 90)}`)
      const at = result.turns.indexOf(t), before = result.turns[at - 1]
      if (before && t.reply && bare(before.reply) === bare(t.reply)) judged.repeated++
    }
    if (say.startsWith("@")) { if (extra.made) { delete told.type; delete told.pay; delete told.address } continue }
    if (after != null) { judged.turns++; if (!first.calls) judged.local++ }
    if (extra.reply && !extra.reply.test(first.reply)) judged.other.push(`${k + 1}: resposta sem ${extra.reply} · ${bare(first.reply).slice(0, 120)}`)
    if (extra.never?.test(first.reply)) judged.other.push(`${k + 1}: resposta com ${extra.never}`)
    const cart = all.at(-1)!.cart?.lines.map(plain) ?? [], right = same(lines(wants[k]), cart), handed = first.state !== "agent"
    if (extra.hand) { if (!handed || !extra.hand.test(first.reason)) judged.missedHand.push(`${k + 1}: ${handed ? first.reason : "não chamou"} · ${bare(first.reply).slice(0, 90)}`); if (!right && !/IA/.test(first.reason)) judged.misread.push(`${k + 1}: rascunho perdido ${JSON.stringify(cart)}`); continue }
    if (handed) { if (!ends.hand) judged.needlessHand.push(`${k + 1}: ${first.reason}`); continue }
    if (extra.ask) {
      const other = extra.or?.some(o => same(lines(o), cart))
      if (!(asks(first.reply) || /falta escolher/.test(first.reply)) || !extra.ask.test(first.reply) || (!itemAsk(first) && !/falta escolher|Não encontrei|Qual/.test(first.reply))) { if (!other) judged.guessed.push(`${k + 1}: ${bare(first.reply).slice(0, 160)}`) }
      continue
    }
    if (itemAsk(first) && (wants[k] || made)) judged.extra.push(`${k + 1}: item claro · ${bare(first.reply).slice(0, 120)}`)
    if (!right && !extra.made && all.at(-1)!.cart?.asked !== "pair") judged.misread.push(`${k + 1}: ${JSON.stringify(cart)}, esperado ${JSON.stringify(lines(wants[k]))}`)
  }
  // Where another reading was right too, the order may be that one.
  const either = last ? undefined : turns.at(-1)?.[2]?.or?.find(o => result.orders.some(x => same(lines(o), x.items.map(plain))))
  const orders = ends.orders ?? (made && !ends.hand && (last || either) ? [last || either!] : turns.some(t => t[2]?.made) ? [wants[turns.findIndex(t => t[2]?.made)]] : [])
  if (result.orders.length > orders.length) judged.wrongOrder.push(`${result.orders.length} pedidos, esperado ${orders.length}`)
  if (result.orders.length < orders.length) judged.stuck = true
  const price = (order: string) => expected(order, menu).total + (delivery ? 500 : 0)
  for (const [i, o] of result.orders.entries()) if (orders[i] !== undefined) {
    if (!same(lines(orders[i]), o.items.map(plain))) judged.wrongOrder.push(`itens ${JSON.stringify(o.items.map(plain))}, esperado ${JSON.stringify(lines(orders[i]))}`)
    else if (o.total !== price(orders[i])) judged.wrongOrder.push(`total ${o.total}, esperado ${price(orders[i])}`)
    if (o.type !== (delivery ? "Delivery" : "Pickup")) judged.wrongOrder.push("tipo " + o.type)
    if (o.pay !== methods[pay]) judged.wrongOrder.push("pagamento " + o.pay)
    if (ends.address && !ends.address.test(o.address)) judged.wrongOrder.push("endereço " + o.address)
    if (facts.change && (o as unknown as { tender: unknown }).tender !== (facts.change === "exato" ? "exact" : Number(facts.change) * 100)) judged.wrongOrder.push("troco " + (o as unknown as { tender: unknown }).tender)
    if (facts.name && (o as unknown as { name: string }).name !== facts.name) judged.wrongOrder.push("nome " + (o as unknown as { name: string }).name)
  }
  if (ends.hand === false && result.state !== "agent") judged.needlessHand.push(result.reason)
  if (ends.hand && !(result.state !== "agent" && ends.hand.test(result.reason))) judged.missedHand.push("fim: " + (result.reason || "não chamou"))
  // Whoever would confirm anything confirmed what was not theirs: the mistake was on the summary and nowhere else.
  return judged
}
/** Time goes by for everything in the chat, or the kitchen finishes and hands over what was ordered. */
async function pass(phone: string, how: "later" | "done") {
  const chat = await db.waChat.findFirstOrThrow({ where: { phone } })
  if (how === "done") { await db.order.updateMany({ where: { waQuote: { chatId: chat.id } }, data: { status: "completed" } }) }
  const back = how === "done" ? "20 hours" : "40 minutes"
  for (const [table, columns] of [["WaMessage", ["at", "createdAt", "handledAt"]], ["WaOutbound", ["createdAt", "firstTryAt"]], ["WaAudit", ["createdAt"]], ["WaQuote", ["createdAt", "expiresAt"]]] as const)
    await db.$executeRawUnsafe(`UPDATE "${table}" SET ${columns.map(c => `"${c}" = "${c}" - interval '${back}'`).join(", ")} WHERE "chatId" = $1`, chat.id)
}

export const failed = (j: Judged) => [...j.wrongOrder.map(x => "PEDIDO ERRADO " + x), ...j.missedHand.map(x => "FALTOU EQUIPE " + x), ...j.misread.map(x => "leu errado " + x), ...j.guessed.map(x => "devia perguntar " + x), ...(j.stuck ? ["não chegou ao pedido"] : []), ...j.needlessHand.map(x => "equipe à toa " + x), ...j.extra.map(x => "pergunta a mais " + x), ...j.other]
export function tally(all: Judged[]) {
  const count = (test: (j: Judged) => boolean) => all.filter(test).length, sum = (of: (j: Judged) => number) => all.reduce((n, j) => n + of(j), 0), made = all.filter(j => j.result.orders.length)
  assert.ok(all.length)
  return { conversations: all.length, clean: count(j => !failed(j).length), orders: sum(j => j.result.orders.length), wrongOrders: count(j => j.wrongOrder.length > 0), missedHandoffs: count(j => j.missedHand.length > 0), needlessHandoffs: count(j => j.needlessHand.length > 0), handoffs: count(j => j.result.state !== "agent"),
    misread: count(j => j.misread.length > 0), guessed: count(j => j.guessed.length > 0), stuck: count(j => j.stuck), questions: sum(j => j.questions), questionsPerOrder: made.length ? Math.round(made.reduce((n, j) => n + j.questions, 0) / made.length * 100) / 100 : 0, avoidable: sum(j => j.extra.length), repeated: sum(j => j.repeated),
    orderTurns: sum(j => j.turns), readLocally: sum(j => j.local), modelCalls: sum(j => j.result.turns.reduce((n, t) => n + t.calls, 0)), held: count(j => j.result.turns.some(t => t.held)), secondReadings: sum(j => j.result.second?.length ?? 0) }
}
