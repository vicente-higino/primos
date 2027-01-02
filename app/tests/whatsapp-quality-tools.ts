import { AsyncLocalStorage } from "node:async_hooks"
import pg from "pg"
import { db } from "../server/db.ts"
import { currentMenu } from "../server/menu.ts"
import { turn, type Deps } from "../server/messaging/live/agent.ts"
import type { LiveCart, LiveLine } from "../server/messaging/live/cart.ts"
import { cost, sellable, type Decision } from "../server/messaging/live/model.ts"
import { signature } from "../server/messaging/live/second.ts"
import { sendDue } from "../server/messaging/live/send.ts"
import type { MenuItem } from "../src/catalog.ts"
import { previewLine } from "../src/recipes.ts"
import { renamed, type Answered, type Example, type NamedForm, type WholeReading } from "../src/whatsapp/examples.ts"
import { orderKinds } from "../src/whatsapp/model.ts"
import type { world } from "./whatsapp-live-tools.ts"

/** What the model would answer, by names instead of positions. Fields left out are empty. */
export type Pick = { without?: string[]; /** Group: option, or first and second half. */ choices?: Record<string, string | [string, string]>; extras?: Record<string, number>; note?: string }
export type Edit = { op: "add" | "set"; line?: number; name: string; quantity: number } & Pick | { op: "remove"; line: number }
export type Form = Partial<Omit<Decision, "edits" | "payment" | "doubt" | "address">> & { edits?: Edit[]; pay?: string; address?: Partial<NonNullable<Decision["address"]>>; doubt?: { about: NonNullable<Decision["doubt"]>["about"]; products?: string[]; text?: string } }
export const add = (name: string, quantity = 1, pick: Pick = {}): Edit => ({ op: "add", name, quantity, ...pick })
export const set = (line: number, name: string, quantity = 1, pick: Pick = {}): Edit => ({ op: "set", line, name, quantity, ...pick })
export const drop = (line: number): Edit => ({ op: "remove", line })

export type Step = {
  /** `+++` separates messages sent one right after the other. `@confirm` and `[Pix]` are taps. */
  say: string
  /** The stand-in for the model. Only a guess at a real answer: `slip` marks one that is wrong on purpose. */
  model?: Form | Partial<Decision>; slip?: true
  /** What the real model answered then, in the order it was asked: the form of each call and the readings of the whole conversation. */
  recorded?: Answered[]; readings?: (WholeReading | null)[]
  /** Calls that fail before the model answers. */
  down?: number
  /** Arrives while the model is still thinking. */
  during?: string
  /** What must be, or must not be, in the reply, and in the order as it is then. */
  reply?: RegExp; never?: RegExp; cart?: string[]
  /** What happens before it, such as time going by. */
  before?: (phone: string) => Promise<unknown>
}
export type End = {
  /** Every line of the order or draft, such as "2 X-tudo -Cebola crua +Bacon=1". */
  items?: string[]; type?: "Delivery" | "Pickup"; pay?: string; tender?: number; /** Of what the customer pays, in cents. */ total?: number; address?: RegExp; name?: string
  /** The same, whether or not the usual options are written out. */ lines?: LiveLine[]
  /** Made, only written down, or neither. */
  made: boolean; /** More than one, for who comes back for another. */ orders?: number; /** Why the team has it, or that it must not have it. */ hand?: RegExp | false; notes?: RegExp
}
export type Conversation = { id: string; group: string; steps: Step[]; end: End; ask?: true; /** The draft already there. */ start?: Partial<LiveCart>; /** From a real conversation: a button the agent no longer shows is written instead. */ loose?: true }

/**
 * The file of WhatsApp → Desempenho → Baixar exemplos, as conversations. Only what the mistake was about is checked, since
 * whoever wrote the example may have left the rest out. `outside` needs something this menu lacks, and `toRead` has nothing
 * a test could compare.
 */
export function learnedTalks(rows: Example[], items: MenuItem[], methods: { id: string; name: string }[]) {
  const talks: Conversation[] = [], outside: string[] = [], toRead: string[] = []
  const back = (l: Example["order"]["lines"][number], id: string): LiveLine | null => { const product = items.find(p => p.name === l.name); if (!product) return null; const line = { id, productId: product.id, name: l.name, quantity: l.quantity, changes: renamed(l.changes, product, items, true) }; try { previewLine(line, items); return line } catch { return null } }
  for (const { id, kind, marked, say, order, start, steps } of rows) {
    const name = "apr-" + id, lines = start?.lines.map((l, i) => back(l, "s" + i)), method = methods.find(m => m.name === start?.method)?.id
    // What was there then cannot be put there now.
    if (lines?.some(l => !l)) { outside.push(name); continue }
    const talk = (end: End) => talks.push({ id: name, group: "Aprendidas", loose: true, end, ...(start ? { start: { lines: lines as LiveLine[], ...(start.type ? { type: start.type } : {}), ...(method ? { method } : {}), ...(start.asked ? { asked: start.asked as LiveCart["asked"] } : {}) } } : {}),
      steps: steps?.map(s => ({ say: s.say.join(" +++ "), ...(s.model ? { recorded: s.model } : {}), ...(s.second ? { readings: s.second } : {}) })) ?? say.map(text => ({ say: text })) })
    if (kind === "handoff") { talk({ made: false, hand: false }); continue }
    if (marked || !orderKinds.includes(kind)) { toRead.push(name); continue }
    if (kind === "type" && order.type) { talk({ made: false, type: order.type }); continue }
    if (kind === "method" && order.method) { const pay = methods.find(m => m.name === order.method)?.id; if (pay) talk({ made: false, pay }); else outside.push(name); continue }
    if (kind === "type" || kind === "method") { toRead.push(name); continue }
    const right = order.lines.flatMap(l => back(l, "l") ?? [])
    if (right.length === order.lines.length) talk({ made: false, lines: right }); else outside.push(name)
  }
  return { talks, outside, toRead }
}
export const show = (l: { name: string; quantity: number; changes: Record<string, string> }) => [l.quantity + " " + l.name, ...Object.entries(l.changes).map(([k, v]) => k.startsWith("-") ? k : k + "=" + v).sort()].join(" ")
const full = (edit: Partial<Decision["edits"][number]>): Decision["edits"][number] => ({ op: "add", line: null, product: null, quantity: null, without: [], choices: [], extras: [], note: null, ...edit })
const empty: Decision = { intent: "order", team: null, edits: [], type: null, address: null, payment: null, change: null, name: null, doubt: null, category: null }
/** What the model answered then, in the positions of this call. Null when it speaks of something this menu no longer has. */
export function recordedForm({ edits, doubt, payment, category, ...d }: NamedForm, products: MenuItem[], payments: string[]): Decision | null {
  const at = (names: string[], name: string) => { const found = names.indexOf(name); if (found < 0) throw new Error(name); return found + 1 }, names = products.map(p => p.name), categories = [...new Set(products.map(p => p.category))]
  try {
    return { ...d, payment: payment === null ? null : payments.indexOf(payment) + 1 || null, category: category === null ? null : at(categories, category), doubt: doubt && { ...doubt, products: doubt.products.map(n => at(names, n)) },
      edits: edits.map(({ product: name, choices, extras, ...e }) => {
        const n = name === null ? null : at(names, name), product = n === null ? undefined : products[n - 1]
        return { ...e, product: n, choices: choices.map(c => { const group = at(product?.groups.map(g => g.label) ?? [], c.group); return { ...c, group, option: at(product!.groups[group - 1].options.map(o => o.label), c.option) } }), extras: extras.map(x => ({ ...x, extra: at(product?.extras.map(y => y.label) ?? [], x.extra) })) }
      }) } as Decision
  } catch { return null }
}
/** Names to the positions of this call, as the real form has them. */
export function answerOf(form: Form | Partial<Decision>, products: MenuItem[], payments: string[]): Decision {
  const at = (name: string) => { const found = products.findIndex(p => p.name === name); if (found < 0) throw new Error("not on sale: " + name); return found }
  const { edits = [], pay, doubt, address, ...rest } = form as Form & Partial<Decision>
  return { ...empty, ...rest, address: address ? { street: null, number: null, complement: null, district: null, reference: null, ...address as Form["address"] } : null,
    ...(pay ? { payment: payments.findIndex(p => p.toLowerCase().startsWith(pay.toLowerCase())) + 1 || null } : {}),
    doubt: doubt ? { about: doubt.about, text: doubt.text ?? null, products: ((doubt.products ?? []) as (string | number)[]).map(p => typeof p === "number" ? p : at(p) + 1) } : null,
    edits: (edits as (Edit | Partial<Decision["edits"][number]>)[]).map(edit => {
      if (!("name" in edit)) return full(edit as Partial<Decision["edits"][number]>)
      const p = at(edit.name), product = products[p]
      return full({ op: edit.op, line: edit.line ?? null, product: p + 1, quantity: edit.quantity, without: edit.without ?? [], note: edit.note ?? null,
        choices: Object.entries(edit.choices ?? {}).flatMap<Decision["edits"][number]["choices"][number]>(([label, value]) => {
          const g = product.groups.findIndex(group => group.label === label), option = (name: string) => { const o = product.groups[g].options.findIndex(each => each.label === name); if (o < 0) throw new Error("no option " + name); return o + 1 }
          return typeof value === "string" ? [{ group: g + 1, option: option(value), quantity: 1, half: "both" as const }] : value.map((name, i) => ({ group: g + 1, option: option(name), quantity: 1, half: i ? "second" as const : "first" as const }))
        }),
        extras: Object.entries(edit.extras ?? {}).map(([label, quantity]) => { const e = product.extras.findIndex(x => x.label === label); if (e < 0) throw new Error("no add-on " + label); return { extra: e + 1, quantity, half: "both" as const } }) })
    }) }
}

export type Told = { /** Waited for a person, who approved it without reading. */ held?: true; /** Which step of the script it is. An answer in between has the one before it. */ step: number; say: string; reply: string; calls: number; /** The model was asked and this turn has no answer prepared. */ missing: number; bytes: number; ms: number; form: Decision[]; cart: { lines: string[]; asked?: string; type?: string; method?: string } | null; state: string; reason: string }
export type Result = { /** What the second readings answered, in order. */ second?: unknown[]; id: string; group: string; turns: Told[]; wrong: string[]; orders: { items: string[]; type: string; total: number; pay: string; address: string; notes: string }[]; state: string; reason: string; draft: string[]; clarified: number; /** Something failed or was read wrong on purpose, and the order came out right. */ recovered: boolean; /** Only of a paid run. */ microUsd: number }

/** The queries made to work out and write answers, to compare one version with another. Those of the test itself do not count. */
export const queries = { count: 0 }
const inside = new AsyncLocalStorage<true>()
const send = pg.Client.prototype.query as (...args: unknown[]) => unknown
pg.Client.prototype.query = function (this: unknown, ...args: unknown[]) { if (inside.getStore()) queries.count++; return send.apply(this, args) } as never

const media: Record<string, string> = { "@audio": "audio", "@photo": "image", "@sticker": "sticker" }
const buttons = (text: string) => [...text.matchAll(/\[([^\]]+)\]\(([^)]+)\)/g)].map(m => ({ title: m[1], id: m[2] }))
/** Asks for something the customer has to settle, and not whether to confirm. */
export const asks = (reply: string) => /\?/.test(reply) && !/Posso confirmar/.test(reply)
let phones = 0
const completed = (form: object) => Response.json({ status: "completed", usage: { input_tokens: 0, output_tokens: 0 }, output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(form) }] }] })
type World = Awaited<ReturnType<typeof world>>
/** One customer with a number of their own, from the first message to the last. With `ask`, the real model answers. */
export async function converse(w: World, talk: Conversation, ask?: (body: string) => Promise<Response>, follow?: (reply: string, count: number, last: string | undefined, /** Steps of the script already said. */ done: number) => string | undefined, /** The stand-in's answer to these words and to the order it is sent, when the steps have none. */ answer?: (say: string, input: { cart: { lines: Record<string, unknown>[] } }) => Form | Partial<Decision> | undefined, /** The second reading of the whole conversation: asked of the model, or what it answered then. */ second?: ((body: string) => Promise<Response>) | unknown[]): Promise<Result> {
  const phone = "+55119" + String(70_000_000 + ++phones), { items } = await currentMenu(), turns: Told[] = [], wrong: string[] = []
  let calls = 0, missing = 0, bytes = 0, down = 0, step: Step = talk.steps[0], form: Decision[] = [], during: string | undefined, spent = 0
  const confirms: string[] = [], read2: unknown[] = []
  let seconds = 0, asked = 0, reread = 0
  const chat = () => db.waChat.findUnique({ where: { account_phone: { account: "account-1", phone } } })
  const deps: Deps = { ...w.deps, askAlways: undefined, second: second || talk.steps.some(s => s.readings) ? true : undefined, noLookup: process.env.WA_LOOKUP === "1" ? undefined : true, read: async () => ({ ...w.config, phones: null, askConsent: !!talk.ask, dailySends: 1e6, budgetMicroUsd: 1e12 }),
    fetch: async (url, init) => {
      if (new URL(String(url)).hostname !== "api.openai.com") return w.deps.fetch(url, init)
      const body = String(init?.body)
      if (JSON.parse(body).text.format.name === "conferencia") {
        const then = second ? undefined : step.readings?.[reread++]
        const answered = then ? completed(then) : typeof second === "function" ? await second(body) : seconds < (second?.length ?? 0) ? Response.json({ status: "completed", usage: { input_tokens: 0, output_tokens: 0 }, output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(second![seconds]) }] }] }) : new Response("{}", { status: 400 })
        seconds++
        const copy = await answered.clone().json().catch(() => null)
        spent += cost(copy?.usage?.input_tokens ?? 0, copy?.usage?.output_tokens ?? 0, copy?.usage?.input_tokens_details)
        try { read2.push(JSON.parse(copy.output.find((o: { type: string }) => o.type === "message").content[0].text)) } catch { read2.push(null) }
        return answered
      }
      calls++
      bytes += Buffer.byteLength(body)
      if (during) { const text = during; during = undefined; await w.webhook(w.message(text, phone)) }
      if (down > 0) { down--; return new Response("{}", { status: 503 }) }
      if (ask) { const answered = await ask(body), copy = await answered.clone().json().catch(() => null); spent += cost(copy?.usage?.input_tokens ?? 0, copy?.usage?.output_tokens ?? 0, copy?.usage?.input_tokens_details); try { form.push(JSON.parse(copy.output.find((o: { type: string }) => o.type === "message").content[0].text)) } catch { /* A tool call has no form until the following response. */ } return answered }
      const input = JSON.parse(JSON.parse(body).input[2].content) as { payments: string[]; cart: { lines: Record<string, unknown>[] } }
      const then = step.recorded?.[asked++]
      if (then && "failed" in then) return new Response("{}", { status: 400 })
      const recorded = then && recordedForm(then, sellable(items), input.payments)
      if (recorded) { form.push(recorded); return completed(recorded) }
      const prepared = step.model ?? answer?.(step.say, input)
      if (!prepared) missing++
      const answered = answerOf(prepared ?? { intent: "unclear" }, sellable(items), input.payments)
      form.push(answered)
      return Response.json({ status: "completed", usage: { input_tokens: 0, output_tokens: 0 }, output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(answered) }] }] })
    } }
  if (talk.start) { const { cart } = await db.waChat.upsert({ where: { account_phone: { account: "account-1", phone } }, update: {}, create: { account: "account-1", phone, cart: talk.start as object } }); if (!cart) wrong.push("sem o pedido de antes") }
  const pending = [...talk.steps]
  let followups = 0, done = 0
  while (pending.length) {
    step = pending.shift()!
    const followup = follow?.(turns.at(-1)?.reply ?? "", followups, turns.at(-1)?.say, done)
    if (followup && turns.at(-1)?.state === "agent") {
      followups++
      pending.unshift(step)
      step = { say: followup }
    } else done++
    await step.before?.(phone)
    const from = w.state.phone.length, last = turns.at(-1)?.reply ?? "", all = turns.map(t => t.reply).join("\n")
    calls = missing = bytes = asked = reread = 0; form = []; down = step.down ?? 0; during = step.during
    // The customer has had time to read, and to answer.
    await db.waOutbound.updateMany({ where: { chat: { phone } }, data: { firstTryAt: new Date(Date.now() - 6_000) } })
    if (step.say.includes("@late")) await db.waQuote.updateMany({ where: { chat: { phone }, state: "open" }, data: { expiresAt: new Date(Date.now() - 60_000) } })
    const tap = (title: string | RegExp, where = last) => { const found = buttons(where).filter(b => typeof title === "string" ? b.title === title : title.test(b.title)).at(-1); if (!found) wrong.push(`turno ${turns.length + 1}: sem botão ${title}`); return found && w.tap(found.id, phone, found.title) }
    const seen = buttons(all).filter(b => b.id.startsWith("ok:")).map(b => b.id)
    for (const say of step.say.split("+++").map(s => s.trim())) {
      const title = /^\[(.+)\]$/.exec(say)?.[1]
      if (say === "@confirm" || say === "@late") { const id = seen.at(-1); if (id) confirms.push(id) }
      const event = title && talk.loose && !buttons(last).some(b => b.title === title) ? w.message(title, phone) : title ? tap(title) : say === "@confirm" || say === "@late" ? tap(/^Confirmar/, follow ? last : all) : say === "@edit" ? tap("Mudar pedido", all) : say === "@human" ? tap("Falar com atendente", all) : say === "@consent" ? tap("Sim, pode anotar", all)
        : say === "@old" ? w.tap(seen.length > 1 ? seen.at(-2)! : seen[0] ?? "ok:none", phone, "Confirmar pedido") : say === "@again" ? w.tap(confirms.at(-1) ?? "ok:none", phone, "Confirmar pedido")
        : say === "@audio" || say === "@photo" || say === "@sticker" ? { ...w.message("", phone), data: { account_id: "account-1", from: phone, message_id: "m" + Math.random().toString(36).slice(2), type: media[say], contact: { name: "Rui", phone }, message: { from: phone.slice(1), type: media[say] } } }
        : w.message(say, phone)
      if (event) { const status = await w.webhook(event); if (status !== 204) wrong.push(`turno ${turns.length + 1}: recusada ${status}`) }
    }
    const row = await chat(), start = performance.now()
    // A message that came while the model was thinking is read in the next round.
    let tries = 0
    for (let round = 0; row && round < 4; round++) {
      const result = await inside.run(true, () => turn(row.id, deps, 0))
      // Another conversation's sending holds the chat for a moment. The agent's own loop comes back a second later.
      if (result === "none" && tries++ < 100 && await db.waMessage.count({ where: { chatId: row.id, handledAt: null } })) { round--; await new Promise(done => setTimeout(done, 10)); continue }
      if (result === "none" || (result !== "dropped" && !await db.waMessage.count({ where: { chatId: row.id, handledAt: null } }))) break
    }
    const ms = performance.now() - start
    // Another conversation may be sending this one's message.
    for (let i = 0; row && i < 200 && await db.waOutbound.count({ where: { chatId: row.id, state: { in: ["queued", "sending"] } } }); i++) { await sendDue(deps); if (i) await new Promise(done => setTimeout(done, 5)) }
    // A summary nobody read twice waits for a person. Here they approve whatever is there, so a mistake still shows.
    const held = row ? await db.waOutbound.updateMany({ where: { chatId: row.id, state: "approval" }, data: { state: "queued", due: new Date() } }) : { count: 0 }
    for (let i = 0; held.count && i < 200 && await db.waOutbound.count({ where: { chatId: row!.id, state: { in: ["queued", "sending"] } } }); i++) { await sendDue(deps); if (i) await new Promise(done => setTimeout(done, 5)) }
    const now = await chat(), cart = now?.cart as LiveCart | null | undefined, reply = w.state.phone.slice(from).filter(p => p.to === phone).map(p => p.body).join("\n---\n")
    turns.push({ step: done, say: step.say, reply, calls, missing, bytes, ms, form, ...(held.count ? { held: true as const } : {}), cart: cart ? { lines: cart.lines.map(show), asked: cart.asked, type: cart.type, method: cart.method } : null, state: now?.state ?? "agent", reason: now?.reason ?? "" })
    const n = turns.length
    if (step.reply && !step.reply.test(reply)) wrong.push(`turno ${n}: resposta sem ${step.reply}`)
    if (step.never?.test(reply)) wrong.push(`turno ${n}: resposta com ${step.never}`)
    if (step.cart && !same(step.cart, cart?.lines.map(show) ?? [])) wrong.push(`turno ${n}: rascunho ${JSON.stringify(cart?.lines.map(show) ?? [])}, esperado ${JSON.stringify(step.cart)}`)
  }
  const row = await chat(), cart = row?.cart as LiveCart | null | undefined
  const made = await db.order.findMany({ where: { waQuote: { chat: { phone } } }, include: { lines: { orderBy: { position: "asc" } }, delivery: true, waQuote: { select: { cart: true } } }, orderBy: { createdAt: "asc" } })
  const orders = made.map(o => ({ items: o.lines.map(l => show({ name: l.name, quantity: l.quantity, changes: (l.choices ?? {}) as Record<string, string> })), type: o.orderType, total: Math.round(o.total.toNumber() * 100),
    pay: (o.waQuote!.cart as unknown as LiveCart).method ?? "", tender: (o.waQuote!.cart as unknown as LiveCart).tender, name: o.customer, address: o.delivery?.address ?? "", notes: o.lines.map(l => l.notes ?? "").join("|") }))
  const draft = cart?.lines.map(show) ?? [], { end } = talk
  if (orders.length !== (end.orders ?? (end.made ? 1 : 0))) wrong.push(`${orders.length} pedidos feitos, esperado ${end.orders ?? (end.made ? 1 : 0)}`)
  const got = end.made ? orders.at(-1) : cart && { items: draft, type: cart.type, total: undefined, pay: cart.method ?? "", tender: cart.tender, name: cart.name, address: [cart.address?.street, cart.address?.number, cart.address?.complement].filter(Boolean).join(", "), notes: cart.lines.map(l => l.notes ?? "").join("|") }
  if (end.items && !same(end.items, got?.items ?? [])) wrong.push(`itens ${JSON.stringify(got?.items ?? [])}, esperado ${JSON.stringify(end.items)}`)
  if (end.lines && signature(end.lines, items) !== signature(cart?.lines ?? [], items)) wrong.push(`itens ${JSON.stringify(draft)}, esperado ${JSON.stringify(end.lines.map(show))}`)
  if (!got && (end.type || end.pay)) wrong.push("nenhum pedido")
  if (got) for (const key of ["type", "pay", "tender", "name"] as const) if (end[key] !== undefined && got[key] !== end[key]) wrong.push(`${key} ${got[key]}, esperado ${end[key]}`)
  if (end.made && end.total !== undefined && orders.at(-1) && orders.at(-1)!.total !== end.total) wrong.push(`total ${orders.at(-1)!.total}, esperado ${end.total}`)
  if (end.address && !end.address.test(got?.address ?? "")) wrong.push(`endereço ${got?.address}, esperado ${end.address}`)
  if (end.notes && !end.notes.test(got?.notes ?? "")) wrong.push(`observação ${got?.notes}, esperado ${end.notes}`)
  const handed = row?.state !== "agent"
  if (end.hand === false ? handed : end.hand && !(handed && end.hand.test(row?.reason ?? ""))) wrong.push(`equipe: ${handed ? row?.reason : "não"}, esperado ${end.hand || "não"}`)
  const clarified = turns.filter(t => asks(t.reply)).length
  return { id: talk.id, group: talk.group, turns, wrong, orders, state: row?.state ?? "agent", reason: row?.reason ?? "", draft, clarified, recovered: !wrong.length && talk.steps.some(s => s.slip || s.down), microUsd: spent, ...(read2.length ? { second: read2 } : {}) }
}
/** "Sem refrigerante" is what a pizza has when nobody says anything. */
const canon = (line: string) => line.replace(/ Refrigerante=Sem refrigerante| Cobertura=Com cheddar(?! e)/, "").split(/ (?=[-+#]|\d[ªa] metade|[^ ]+=)/).sort().join("¦")
/** One line of two and two lines of one are the same order. */
const joined = (lines: string[]) => { const units = new Map<string, number>(); for (const line of lines) { const [, count, rest] = /^(\d+) (.*)$/.exec(line)!, key = canon(rest); units.set(key, (units.get(key) ?? 0) + Number(count)) } return JSON.stringify([...units].sort()) }
export const same = (a: string[], b: string[]) => joined(a) === joined(b)

/** Of the 225 real calls of the baseline: 785,380 tokens in 3,331,921 bytes, and 81 tokens in each answer. */
const perToken = 4.24, answerTokens = 81
/** The figures of a run, to compare versions. The cost is an estimate, unless the real model answered. */
export function summary(results: Result[], used: number) {
  const turns = results.flatMap(r => r.turns), ms = turns.map(t => t.ms).sort((a, b) => a - b), made = results.filter(r => r.orders.length), handed = results.filter(r => r.state !== "agent"), sum = (list: number[]) => list.reduce((a, b) => a + b, 0)
  return { conversations: results.length, correct: results.filter(r => !r.wrong.length).length, wrongOrders: results.filter(r => r.orders.length && r.wrong.some(x => /^(itens|total|type|pay|tender|name|endereço|observação|\d+ pedidos)/.test(x))).length,
    orders: made.length, handoffs: handed.length, needlessHandoffs: results.filter(r => r.wrong.some(x => x.startsWith("equipe: ") && !x.startsWith("equipe: não"))).length, recoveries: results.filter(r => r.recovered).length, clarifications: sum(results.map(r => r.clarified)), messagesPerOrder: made.length ? Math.round(sum(made.map(r => r.turns.length)) / made.length * 100) / 100 : 0,
    modelCalls: sum(turns.map(t => t.calls)), unprepared: sum(turns.map(t => t.missing)), promptTokens: Math.round(sum(turns.map(t => t.bytes)) / perToken), usd: Math.round((sum(results.map(r => r.microUsd)) || cost(sum(turns.map(t => t.bytes)) / perToken, sum(turns.map(t => t.calls)) * answerTokens)) / 10) / 100_000, queriesPerTurn: Math.round(used / turns.length * 10) / 10, p50Ms: Math.round(ms[Math.floor(ms.length / 2)]), p95Ms: Math.round(ms[Math.floor(ms.length * 0.95)]) }
}
