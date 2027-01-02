import type { Prisma, WaChat } from "../../../generated/prisma/client.ts"
import type { MenuItem } from "../../../src/catalog.ts"
import { normalize } from "../../../src/search.ts"
import { agentLine, looksPersonal, renamed, type Answered, type CartState, type ExampleStep, type NamedForm, type Replay, type WholeReading } from "../../../src/whatsapp/examples.ts"
import { exampleLimit, type Snapshot } from "../../../src/whatsapp/model.ts"
import { version } from "../../paths.ts"
import type { Tx } from "../../stock.ts"
import { cartOf, type LiveCart } from "./cart.ts"
import type { Decision } from "./model.ts"
import { taps } from "./words.ts"

/** What of a draft may be kept: never a name, an address or what was written by hand. */
export async function snapshot(tx: Tx, cart: LiveCart): Promise<Snapshot> {
  const id = cart.method, named = id && !id.startsWith("now:") ? (await tx.paymentMethod.findUnique({ where: { id }, select: { name: true } }))?.name : undefined
  return { lines: cart.lines.map(({ name, quantity, changes }) => ({ name, quantity, changes })), type: cart.type ?? null, method: !id ? null : id === "now:pix" ? "Pix agora" : id === "now:card" ? "Cartão agora" : named ?? id }
}

/** What the model answered in one turn, collected while it is worked out. */
export type Heard = { model: Answered[]; second: (WholeReading | null)[]; pay: string[]; menu: number }
export const nothingHeard = (): Heard => ({ model: [], second: [], pay: [], menu: 0 })
/** One turn, kept with the first message it read and erased with it. */
export type Trace = Heard & { version: string; start: CartState; /** Null once the order was made. */ end: CartState | null; ended: string }

/** The form by the names of the menu, since positions mean nothing on the next one. Where they live and who they are is only said to be there. */
export function formOf({ address, name, change, doubt, edits, payment, category, ...d }: Decision, { products, categories }: { products: MenuItem[]; categories: string[] }, payments: string[]): NamedForm {
  const stand = { street: "Rua Teste", number: "12", complement: "Teste", district: "Centro", reference: "Teste" }, label = (n: number | null) => n === null ? null : products[n - 1]?.name ?? "?"
  return { ...d, payment: payment === null ? null : payments[payment - 1] ?? "?", category: category === null ? null : categories[category - 1] ?? "?", change: change && /^(?:[\d.,\sR$]+|exato)$/i.test(change) ? change : null, name: name && "Fulano",
    address: address && Object.fromEntries((Object.keys(stand) as (keyof typeof stand)[]).map(key => [key, address[key] && stand[key]])) as NamedForm["address"],
    doubt: doubt && { ...doubt, products: doubt.products.map(n => label(n)!) },
    edits: edits.map(({ product: at, choices, extras, ...edit }) => {
      const product = at === null ? undefined : products[at - 1]
      return { ...edit, product: label(at), choices: choices.map(c => { const g = product?.groups[c.group - 1]; return { ...c, group: g?.label ?? "?", option: g?.options[c.option - 1]?.label ?? "?" } }), extras: extras.map(x => ({ ...x, extra: product?.extras[x.extra - 1]?.label ?? "?" })) }
    }) }
}

const stateOf = async (tx: Tx, cart: LiveCart): Promise<CartState> => ({ ...await snapshot(tx, cart), ...(cart.asked ? { asked: cart.asked } : {}) })
/** How a turn went, in the transaction that answers it. It goes with the message. */
export async function noteTurn(tx: Tx, chat: Pick<WaChat, "id" | "cart">, message: number | undefined, heard: Heard, result: string) {
  if (message === undefined) return
  const now = await tx.waChat.findUniqueOrThrow({ where: { id: chat.id }, select: { cart: true, state: true, reason: true } })
  const trace: Trace = { ...heard, version, start: await stateOf(tx, cartOf(chat)), end: now.cart ? await stateOf(tx, cartOf(now)) : null, ended: result === "handed" && now.reason ? "handed · " + now.reason : result }
  await tx.waMessage.update({ where: { id: message }, data: { trace: trace as unknown as Prisma.InputJsonValue } })
}

export type Known = { name: string; /** The draft and the summaries shown, since the draft is gone once the order is made. */ carts: LiveCart[] }
/** Words that say who or where they are. */
const telling = ({ name, carts }: Known) => new Set([name, ...carts.flatMap(c => [c.name ?? "", c.address?.street ?? ""])].flatMap(value => normalize(value).split(/[^a-z0-9]+/)).filter(w => w.length > 2 && !/^(rua|avenida|travessa|estrada|dos|das|casa|teste|centro)$/.test(w)))

/** An example goes into the project's tests, so it may say nothing of anybody. A person rewrites it, and this catches a slip. */
export function personal(text: string, known: Known | null): boolean {
  return text.split("\n").some(line => {
    return looksPersonal(line) || !!known && normalize(line).split(/[^a-z0-9]+/).some(w => telling(known).has(w))
  })
}
const without = (text: string, words: Set<string>) => text.replace(/\s+/g, " ").replace(/\S*(@|https?:|www\.)\S*/gi, "").replace(/\+?\d(?:[\s().+-]*\d){6,}/g, "").replace(/\b(rua|r|av|avenida|travessa|estrada)\b\.? +(?!teste\b)[^,\d]{1,40}/gi, "Rua Teste ")
  .replace(/[\p{L}\p{N}]+/gu, w => words.has(normalize(w)) ? "Teste" : w).replace(/ +/g, " ").trim()

export type Written = { body: string; kind: string; choice: string | null; draft: Prisma.JsonValue; handledAt: Date | null; trace: Prisma.JsonValue }
/** One turn of the conversation: what the agent read together, and what it answered. */
export type Turn = { say: string[]; reply: string; trace: Trace | null }
function line({ body, kind, choice, draft }: Written, known: Known): string[] {
  if (kind !== "text" || choice === taps.agree.id) return []
  const changed = (draft as { changed?: string[] } | null)?.changed ?? []
  // A message that only gave the address or the name says nothing else of use.
  if (changed.length && changed.every(c => c === "address" || c === "name")) return [changed.includes("address") ? "Rua Teste 12, Centro" : "Fulano"]
  const text = without(body, telling(known))
  return !text || agentLine.test(text) || personal(text, known) ? [] : [choice ? "[" + text + "]" : text]
}
/** In one line, and a line with any of the address says only that there is one. */
function answerLine(body: string, known: Known): string {
  const where = known.carts.flatMap(c => [c.address?.street, c.address?.complement, c.address?.reference]).flatMap(part => part && part.trim().length > 2 ? [normalize(part.trim())] : [])
  return body.split("\n").map(text => where.some(part => normalize(text).includes(part)) ? "Rua Teste 12, Centro" : without(text, telling(known))).filter(text => text && !personal(text, known)).join(" / ").slice(0, 300).trim()
}
/** A first version of the conversation for the manager to read, without what can be told to be personal. Never kept until they save it. */
export function turnsOf(messages: Written[], replies: { body: string; at: Date }[], known: Known): Turn[] {
  const turns: Turn[] = [], groups: Written[][] = []
  for (const m of messages) { const last = groups.at(-1); if (last && m.handledAt && +m.handledAt === +(last[0].handledAt ?? 0)) last.push(m); else groups.push([m]) }
  for (const [i, group] of groups.entries()) {
    const say = group.flatMap(m => line(m, known)), from = +(group[0].handledAt ?? 0), next = +(groups.slice(i + 1).find(g => g[0].handledAt)?.[0].handledAt ?? Infinity), until = Math.min(from + 60_000, next)
    const reply = from ? answerLine(replies.filter(r => +r.at >= from && +r.at < until).map(r => r.body).join("\n"), known) : "", trace = group.find(m => m.trace)?.trace as Trace | undefined ?? null, last = turns.at(-1)
    if (say.length) turns.push({ say, reply, trace })
    // The yes to being read by the model is what makes it read the message before.
    else if (last && trace?.model.length && !last.trace?.model.length) { last.trace = { ...trace, start: last.trace?.start ?? trace.start }; last.reply = reply || last.reply }
  }
  // The end is where the mistake is.
  while (turns.length > 1 && talkOf(turns).length > exampleLimit) turns.shift()
  return turns
}
/** One message in each line, and the answers marked. */
export const talkOf = (turns: Turn[]) => turns.flatMap(t => [...t.say, ...(t.reply ? ["Atendente: " + t.reply] : [])]).join("\n").slice(-exampleLimit)

const wordsOf = (text: string) => normalize(text).split(/[^a-z0-9]+/).filter(Boolean)
/** The same message, maybe with a name taken out of it. */
const alike = (a: string, b: string) => { const x = wordsOf(a), y = wordsOf(b); return x.length > 0 && x.filter(w => y.includes(w)).length * 2 >= Math.max(x.length, y.length) }
/** What the model wrote, with no word that is neither on the menu nor in what the manager read. */
function shownForm(form: Answered, said: string, labels: Set<string>): Answered {
  if ("failed" in form) return form
  const literal = (text: string | null) => text && (" " + wordsOf(said).join(" ") + " ").includes(" " + wordsOf(text).join(" ") + " ") ? text : null
  return { ...form, doubt: form.doubt && { ...form.doubt, text: literal(form.doubt.text) }, edits: form.edits.map(e => ({ ...e, without: e.without.filter(n => labels.has(n)), note: literal(e.note) })) }
}
const shownReading = (read: WholeReading | null, labels: Set<string>) => read && { items: read.items.filter(i => labels.has(i.product)).map(i => ({ ...i, without: i.without.filter(n => labels.has(n)), choices: i.choices.filter(c => labels.has(c.group) && labels.has(c.option)), extras: i.extras.filter(x => labels.has(x.extra)) })) }

/** What goes with the example the manager saved: each turn whose messages are still all there, as it was. What they wrote themselves has only its words. */
export function replayOf(example: string, turns: Turn[], items: MenuItem[]): Replay | null {
  const labels = new Set(items.flatMap(p => [p.name, ...p.removable, ...p.parts.map(x => x.name), ...p.extras.flatMap(e => [e.label, ...e.parts.map(x => x.name)]), ...p.groups.flatMap(g => [g.label, ...g.options.flatMap(o => [o.label, ...o.parts.map(x => x.name)])])]))
  const made = turns.flatMap((t, turn) => t.say.map(text => ({ text, turn }))), steps: (ExampleStep & { turn?: number })[] = []
  let at = 0
  for (const text of example.split("\n").map(l => l.trim()).filter(Boolean)) {
    const last = steps.at(-1)
    if (agentLine.test(text)) { const reply = text.replace(agentLine, ""); if (last && reply) last.reply = [last.reply, reply].filter(Boolean).join(" / "); continue }
    const rest = made.slice(at), same = rest.findIndex(m => m.text === text), found = same >= 0 ? same : rest.findIndex(m => alike(m.text, text)), turn = rest[found]?.turn
    if (found >= 0) at += found + 1
    if (last && turn !== undefined && last.turn === turn) last.say.push(text); else steps.push({ say: [text], ...(turn === undefined ? {} : { turn }) })
  }
  let from: Replay["from"] | undefined, start: CartState | undefined
  const told = steps.map(({ turn, ...step }): ExampleStep => {
    const { trace, say } = turn === undefined ? { trace: null, say: [] } : turns[turn]
    if (!trace || say.length !== step.say.length) return step
    start ??= trace.start
    if (trace.pay.length && !from?.pay.length) from = { version: trace.version, menu: trace.menu, pay: trace.pay }
    from ??= { version: trace.version, menu: trace.menu, pay: [] }
    return { ...step, ended: trace.ended, ...(trace.end ? { order: trace.end } : {}), ...(trace.model.length ? { model: trace.model.map(f => shownForm(f, step.say.join(" "), labels)) } : {}), ...(trace.second.length ? { second: trace.second.map(r => shownReading(r, labels)) } : {}) }
  })
  return from ? { from, ...(start && (start.lines.length || start.asked) ? { start } : {}), steps: told } : null
}
/** With options by name, as the rest of the file. */
export function replayNamed({ from, start, steps }: Replay, items: MenuItem[]): Replay {
  const named = (s: CartState): CartState => ({ ...s, lines: s.lines.map(l => ({ ...l, changes: renamed(l.changes, items.find(p => p.name === l.name), items) })) })
  return { from, ...(start ? { start: named(start) } : {}), steps: steps.map(s => s.order ? { ...s, order: named(s.order) } : s) }
}
