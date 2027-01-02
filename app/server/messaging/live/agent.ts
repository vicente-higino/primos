import { randomUUID } from "node:crypto"
import { Prisma, type WaChat, type WaMessage } from "../../../generated/prisma/client.ts"
import { normalize } from "../../../src/search.ts"
import { hoursOf } from "../../../src/store/config.ts"
import { nextOpening, openWindow, whenText } from "../../../src/store/hours.ts"
import { available } from "../../../src/recipes.ts"
import { db } from "../../db.ts"
import { DeliveryError } from "../../delivery.ts"
import { deliveryPlan } from "../../areas.ts"
import { ordersChanged } from "../../live.ts"
import { readyLoad } from "../../load.ts"
import { MenuInvalid } from "../../menu.ts"
import { createOrder } from "../../orders.ts"
import { PaymentError } from "../../payments/config.ts"
import { CrmError } from "../../crm/common.ts"
import type { Tx } from "../../stock.ts"
import { areaAt } from "../../store/orders.ts"
import { publishedConfig, readState, todayOf } from "../../store/state.ts"
import { localMonth } from "../ai/provider.ts"
import { cameBack, pixSoon } from "../../store/charges.ts"
import { applyDecision, askedAbout, cartOf, checkQuestion, clarify, dropPoint, goesBy, nearAddress, dropOut, nextStep, payQuestion, picked, pickQuestion, pinKey, placeAsks, resolvePlace, sale, said as paidWith, tenderOf, type Answer, type Asked, type LiveCart, type LiveLine, type Priced, type Sale } from "./cart.ts"
import { change, numberOf } from "./change.ts"
import type { LiveConfig } from "./config.ts"
import { recentTurns, type Turn } from "./history.ts"
import { lateAfter, left, lockChat, note, pauseChat, readStopped, reasons, say, voidQuotes } from "./inbox.ts"
import { agentActor, cancelPaying, payingOf, payOptions, startPaying, type PayOption, type Paying } from "./payments.ts"
import { areaNamed, feeAsk, feeSpan } from "./fees.ts"
import { programsOn } from "../../crm/quote.ts"
import { clock } from "../../crm/common.ts"
import { announced } from "../../store/catalog.ts"
import type { MenuItem } from "../../../src/catalog.ts"
import { flat, onlyTakesOff, pizzaOf, plainlyOff, quantitySaid, saucesOf, smallest, wordsOf } from "./listing.ts"
import { asksWhoAnswers, onlyPraise, warm } from "./subjects.ts"
import { asksChange, infoAsk, type Info } from "./info.ts"
import { addonAsk, namedIn, priceOf, quoted, recipeAsk } from "./prices.ts"
import { asksThenOrders, confirmsRecipe, firstThenChange, plainAddress, plainOrder, preparedOrder, priceAsk } from "./read.ts"
import { losesOnTop, agreed, another, brief, disputed, written, reading, secondBody, signature } from "./second.ts"
import { courtesy, howItGoes, isThanks, spelled, whichShown } from "./speech.ts"
import { noteRead } from "./performance.ts"
import { formOf, noteTurn, nothingHeard, type Heard } from "./replay.ts"
import { lastOrder, lastPlace, repeatAsk, samePlace } from "./repeat.ts"
import { readyIn } from "./ready.ts"
import { restaurantPoint } from "../../../src/settings.ts"
import { settingValues } from "../../settings.ts"
import { inviteUrl, openSession, ordersOf, pendingOnline, returnedChats, revokeSessions, sealLink, wentOn } from "./storeSession.ts"
import { askModel, cost, formOnly, ModelError, requestBody, withOptions, worstCost, type Decision } from "./model.ts"
import { beforeSummary, marks, missingName, taps, vague, words, type Choice } from "./words.ts"

const minute = 60_000
export const quoteLife = 15 * minute
/** Questions a number alone may answer. */
const numbered = new Set<LiveCart["asked"]>(["check", "choice", "number", "change", "line", "target", "pair"])
/** Only a timing hint. The whole batch still goes through the same checks and interpretation. */
export function pauseMs(last: Pick<WaMessage, "body" | "kind" | "choice">, cart: Pick<LiveCart, "asked" | "before"> = {}) {
  if (last.choice) return 0
  if (last.kind !== "text") return 2_500
  const text = normalize(last.body).replace(/\s+/g, " ")
  if (/^(?:(?:no |por |via )?pix|(?:cartao de )?(?:debito|credito))[.!]?$/.test(text)) return 300
  if (/^(?:retirada|retirar|vou buscar|vou retirar|retiro no balcao|eu passo ai pra pegar)[.!]?$/.test(text)) return 500
  // "2" is the whole answer to "Quantas unidades?". With nothing open it may be the start of "2 x-tudo".
  if (/^(?:\d{1,4}(?: reais)?|uma?|dois|duas|tres)[.!]?$/.test(text) && cart.asked && (numbered.has(cart.asked) || (cart.asked === "items" && cart.before))) return 1_200
  // A dangling conjunction, quantity or greeting often precedes another bubble.
  if (/[,+:…]$|\.{2,}$|\b(?:e|mais|sem|com|de|do|da|pra|para|meia|metade|quero|queria|manda|tira|coloca|troca|um|uma|dois|duas|tres)$|^\d{1,2}$|^(?:oi+|ola|bom dia|boa tarde|boa noite)[!.]*$/.test(text)) return 3_500
  if (/[?？]$|\b(?:pix|debito|credito|retirada|retirar|buscar|por favor|pfv?|obrigad[oa])[.!]*$/.test(text)) return 1_200
  return 2_500
}
const leaseMs = 60_000
/** For one chat in an hour. Beyond it, somebody has to look. */
export const hourly = { calls: 40, answers: 40 }
/** Answers in a row that led nowhere. */
const patience = 3

export type Deps = { read: () => Promise<LiveConfig | null>; fetch: typeof fetch; signal: AbortSignal; now: () => number
  /** Only for the calls to the model, which must not wait for each other. Without it they use `fetch`. */ ask?: typeof fetch
  /** Where customers see the menu (owner request, 2026-12-27). Null while the online store cannot be opened, and then the menu goes as text. */ menuLink: () => Promise<string | null>
  /** The store's address while customers may put an order together there and come back. Absent or null, nothing offers it. */ buildLink?: () => Promise<string | null>
  /** Only for tests of what the model's form goes through: nothing is read here first. */ askAlways?: true
  /** The whole conversation is read a second time before the summary. Off only in tests that are not about it. */ second?: true
  /** The model cannot look options up. On in the real agent (owner decision, 2026-12-30): the menu has their numbers, and the lookup only brought second calls. */ noLookup?: true }

/** The published hours of the store at this moment, and when they open or close next. */
export async function serviceHours(tx: Tx | typeof db, now: number): Promise<{ hours: boolean; open: boolean; change: number | null }> {
  const state = await readState(tx), published = await publishedConfig(state, tx)
  const all = published ? (["delivery", "pickup"] as const).filter(k => published.config.kinds[k]).map(k => hoursOf(published.config, k, todayOf(state))).filter(h => h.periods.length || h.special.length) : []
  const windows = all.map(h => openWindow(h, now)).filter(w => !!w)
  if (windows.length) return { hours: true, open: true, change: Math.max(...windows.map(w => w[1])) }
  const next = all.map(h => nextOpening(h, now)).filter(at => at !== null)
  return { hours: all.length > 0, open: false, change: next.length ? Math.min(...next) : null }
}
/** The menu and the ways to pay, read once for each answer. The summary and the order read them again in their own transaction. */
export type Shelf = { sale: () => Promise<Sale>; ways: (type: LiveCart["type"]) => Promise<PayOption[]> }
export function shelf(): Shelf {
  let sold: Promise<Sale> | undefined
  const ways = new Map<string, Promise<PayOption[]>>()
  return { sale: () => sold ??= db.$transaction(tx => sale(tx)), ways: type => { const key = type ?? "", known = ways.get(key) ?? db.$transaction(tx => payOptions(tx, type)); ways.set(key, known); return known } }
}

export const drawerOpen = async (tx: Tx | typeof db) => await tx.cashShift.count({ where: { closedAt: null } }) > 0

/** Whether orders can be made now: the published hours of the store, and an open drawer, since somebody has to cook. */
export async function openNow(tx: Tx | typeof db, now: number): Promise<{ open: true; until: number | null } | { open: false; when: string | null }> {
  const { hours, open, change } = await serviceHours(tx, now)
  if (hours && !open) return { open: false, when: change === null ? null : whenText(change, now) }
  if (!await drawerOpen(tx)) return { open: false, when: null }
  return { open: true, until: change }
}

const simple = (text: string) => normalize(text).replace(/[\s.,!?…]+$/g, "").replace(/\s+/g, " ").trim()
const teams = { health: { reason: reasons.allergy, body: () => words.allergy }, food: { reason: reasons.complaint, body: () => words.handoff }, delivery: { reason: reasons.complaint, body: () => words.handoff },
  payment: { reason: reasons.payment, body: () => words.payment }, cancel: { reason: reasons.cancel, body: () => words.handoff }, person: { reason: reasons.human, body: () => words.handoff } }
/**
 * Why the model says a person has to read it, once the fixed words found nothing. Correcting or giving up what is still
 * being put together needs nobody. A warning about health is never set aside.
 */
function forTeam(d: Decision, cart: LiveCart) {
  if (!d.team) return null
  if (cart.lines.length && (d.team === "cancel" && (d.intent === "discard" || d.edits.length) || (d.team === "food" || d.team === "delivery") && d.edits.length)) return null
  return teams[d.team]
}
/** The order, the food or the courier, told in the past. "Esqueceu a coca" and "chegou murcho" have no end of ways. */
const concerns = (text: string, /** The model read it, took it for small talk and saw nothing for the team in it. With warm words too, only a plain complaint counts. */ calm = false) => { if (onlyPraise(text)) return false; const said = simple(text); if (calm && warm(text)) return /\b(?:pessim\w+|horrive(?:l|is)|nojent\w+|sem gosto|doendo|doeu|que demora|ate agora nada|decepcion\w+|descaso)\b|\bnao (?:veio|vieram|mandaram|mandou|chegou|entregaram|recebi)\b/.test(said); return /\b(pessim\w+|horrivel|horriveis|ruins?|nojent\w+|sem gosto|dur[oa]s?|murch\w+|doendo|doeu|que demora|ate agora nada|decepcion\w+|absurdo|descaso)\b|\bnao (?:era|foi|veio|vieram|mandaram|mandou|chegou|entregaram|recebi|tinha)\b|\b(?:ja|que eu|ontem) (?:pedi|confirmei|paguei|comprei|fiz)\b|^(?:\w+ ){0,3}pedi\b.*\b(?:as|ha|faz|desde)\b/.test(said) || /\b(pedido|lanches?|pizzas?|batatas?|hamburgu\w+|x[ -]?\w+|comida|sacola|entrega|entregador|motoboy|troco|bebidas?|refri\w*|coca)\b/.test(said) && /\b\w{2,}(ou|eu|iu|aram|eram|iram)\b|\b(veio|vieram|foi|foram|tava|estava|tinha|to|estou|ate agora|ontem)\b/.test(said) }
const concernsMeal = (text: string) => /\b(?:veio|vieram|chegou|chegaram|tava|estava|foi|comi|comemos|pedi|pedimos|ontem|entrega|lanches?|pizzas?)\b/.test(normalize(text)) && !wishes.test(simple(text))
const wishes = /\b(?:quer\w*|gostaria|manda|me ve|pode|coloca|bota|traz|faz|repete|outr[oa]|mais|igual|mesm[oa])\b/
/**
 * A whole sentence that is no order, no question about the menu and nothing the server or the model could name. Asking "o que
 * você vai querer?" would leave whoever has a problem without an answer, so a person reads it.
 */
export function beyond(text: string, items: MenuItem[]) {
  const said = wordsOf(text), telling = said.filter(w => !courtesy.has(w) && w.length > 2)
  // A question gets the button to call somebody, and whoever says goodbye or will come back needs nobody.
  if (question(text) || /\b(?:obrigad\w+|valeu|foi mal|engano|numero errado|sem querer|mais tarde|(?:depois|ja|logo) (?:eu |te |lhe )*(?:falo|chamo|volto|peco|retorno|aviso)|vou (?:ver|mostrar|perguntar|pensar|falar|olhar|decidir))\b/.test(simple(text))) return false
  if (said.length < 6 || telling.length < 4 || wishes.test(simple(text).replace(/\bquer\w* (?:saber|dizer|falar|entender|reclamar|resolver|avisar)\b/g, ""))) return false
  if (/\b(?:cardapio|menu|lanches?|sanduiches?|bebidas?|comida|comer|porcao|porcoes|promoc\w+|sabor(?:es)?|opcao|opcoes|tamanhos?|combos?)\b/.test(simple(text))) return false
  const menu = new Set(items.flatMap(p => [p.name, p.category, ...p.removable, ...p.extras.map(e => e.label), ...p.groups.flatMap(g => g.options.map(o => o.label))]).flatMap(wordsOf).filter(w => w.length > 3))
  return !telling.some(w => menu.has(w) || menu.has(w.replace(/s$/, "")))
}
/** What came, or should have come, with no wish for anything beside it. */
const arrived = (text: string) => { const said = simple(text); return /\b(?:veio|vieram|chegou|chegaram|mandaram|entregaram|trouxeram|esqueceram|faltou|faltaram)\b/.test(said) && !/\b(?:quer\w*|gostaria|manda|me ve|pode|coloca|bota|traz|faz|dizer|falar|pedir)\b/.test(said) }
const notUnderstood = "O atendente não entendeu o cliente"
const question = (text: string) => /[?？❓❔]/u.test(text)
const isAck = (text: string) => /^(ok(ay)?|sim|s|isso( mesmo)?|certo|ta( bom)?|esta certo|tudo certo|beleza|blz|combinado|perfeito|pode ser|(muito )?obrigad[oa]|valeu|vlw|obg|brigad[oa]|entendi|show|otimo|(ta|esta) otimo|que otimo|sem problemas?|👍+|🙏+|👌+)$/u.test(simple(text)) || isThanks(text)
const isDone = (text: string) => /^((nao|ok|certo|beleza|por enquanto)[ ,]+)?((e |era )?(so|somente|apenas)( isso| isso ai| esse| esses| essas?)?( mesmo| por enquanto| por hoje)?|(nao quero )?mais nada|nada mais|acho que e (so )?isso|pode fechar|fecha( o pedido)?)([ ,]+((muito )?obrigad[oa]|valeu|por favor))?$/.test(simple(text))
const isConfirm = (text: string) => /^confirm(o|ado|ar|a|ei)?( (o )?pedido)?$/.test(simple(text))
/** A clear yes to "Posso confirmar?". An "ok" may only mean that they read it. */
const isYes = (text: string) => isConfirm(text) || /^(blz|beleza|ok|certo|perfeito|otimo|show|ta certo|ta bom)[ ,]+pode (confirmar|mandar|fazer)([ ,]+(sim|por favor|pfv?|obrigad[oa]))*$/.test(simple(text)) || /^(sim|s|isso|pode|esta certo|tudo certo|fechado)([ ,]+(sim|pode|ser|confirma(r|do)?|mandar|fazer|mesmo|isso|por favor|pfv?|obrigad[oa]))*$/.test(simple(text))
/** A "sim" written before the summary reached the phone answers something else. */
const readingMs = 3_000
const isGreeting = (text: string) => /^((oi+|ola|opa|e ai|alo|bom dia|boa tarde|boa noite|tudo bem|td bem|tem alguem( ai)?|alguem ai)[ ,!?]*)+$/.test(simple(text))
const asksOffers = (text: string) => /^(?:(?:oi+|ola|bom dia|boa tarde|boa noite)[ ,!]+)?(?:hoje )?(?:(?:voces|vcs) )?tem (?:algum[a]? )?(?:descontos?|promocao|promocoes|promo)(?: hoje| por ai)?$/.test(simple(text))
/** Only the menu, whatever the courtesy around it. Anything about a product goes on to be read. */
const isMenuAsk = (text: string) => { const said = simple(text).split(/[^\p{L}]+/u).filter(Boolean); return (said.includes("link") && said.every(w => menuWords.has(w) || ["pra", "para", "pedir", "fazer", "pedido"].includes(w))) || (said.some(w => /^(cardapios?|menu)$/.test(w)) && said.every(w => menuWords.has(w))) }
const menuWords = new Set("oi ola opa bom boa dia tarde noite tudo bem me nos manda mande mandar envia envie enviar passa passar mostra mostrar ver veja pode poderia consegue quero queria gostaria tem teria de do da dos o a um uma seu voces vcs ai aqui por favor pf pfv pfvr qual e cardapio cardapios menu completo online link hoje".split(" "))
const isDiscard = (text: string) => /^(cancela(r)?( (o |meu )?pedido| tudo)?|desisto|desisti|deixa( pra la)?|esquece|nao quero mais)([ ,.]+(nao quero mais( nada)?|(pode |quero )?cancela(r)?( tudo)?|desisti|deixa( pra la)?|esquece|obrigad[oa]|valeu|por favor))*$/.test(simple(text))
/** "Me avisa quando sair", with nothing else to do about it. */
const asksNotice = (text: string) => { const said = normalize(text); return /\bavis(a|ar|e|em|o)\b|\b(inform|cham)(a|ar|e)\b/.test(said) && /\b(quando|assim que|qnd|qdo)\b.{0,30}\b(sair|saindo|sai|saiu|estiver|tiver|ficar|pront[oa]|chegar|vindo|entregador)\b/.test(said) && !/\b(nao|sem|troc\w*|mais um\w*|adicion\w*|acrescent\w*|coloca|tira|cancel\w*|x|cachorro|pizza|coca)\b/.test(said) }
/** "Tá funcionando?", "vocês estão abertos?", "tão entregando ainda?", with no more than a greeting around. */
const asksOpen = (text: string) => /^((oi+|ola|opa|bom dia|boa (tarde|noite)|tudo bem)[ ,!.?]*)*((vcs?|voces?|ainda|hoje|ja|a loja|o restaurante|ai)\s+)*((ta|tao|esta|estao|to)\s+)?((vcs?|voces?|ainda|ja)\s+)*(funcionando|abert[oa]s?|atendendo|entregando|fazendo entregas?)(\s+(ainda|hoje|ja|agora|ai|por favor|pfv?|pra entrega|para entrega))*[ ?!.]*$/.test(simple(text))
// A status question must stand on its own. "Meu pedido" is just as common in a cancellation or a change.
const asksDelivery = (text: string) => /^((oi|ola|vcs|voces)[, ]+)*(tem|temos|faz|fazem) (entregas?|delivery)( hoje| agora)?$/.test(simple(text))
const statusWords = new Set("vai vao demorar demoram oi ola bom boa dia tarde noite e o a os as do da de meu minha pedido entrega entregador motoboy lanche pizza ja ainda ai aqui por favor pf pfv vcs voces podem me dizer saber queria quero qual como que onde quando esta ta ficou fica vai pra para pro buscar retirar chegar sair saiu entregar pronto pronta em preparo caminho falta muito mais tempo quanto demora demorando estou to aguardando esperando cade status andamento".split(" "))
function aboutOrder(text: string) {
  const phrase = simple(text)
  return /\b(aguardando|esperando|cade|onde|status|andamento|demora\w*|falta muito|saiu|pront[oa]|quanto tempo|meu pedido)\b/.test(phrase)
    && phrase.split(/[^a-z0-9]+/).every(word => !word || statusWords.has(word))
}

const states = { new: "foi recebido", preparing: "está em preparo", ready: "está pronto", completed: "foi concluído" } as const
/** "Deixa pra lá", when nothing was asked for yet. "Cancela" may be about an order made elsewhere. */
/** Whether a question alone is answered here from what Primos knows. The team's own answers never take its place. */
export const answersItself = (text: string) => isMenuAsk(text) || asksOpen(text) || asksDelivery(text) || !!feeAsk(text) || infoAsk(text)?.rest === ""
const isNevermind = (text: string) => /^((nao|ah|ok|entao)[ ,]+)?(deixa( pra la| quieto)?|esquece|nao quero mais( nada)?|nao quero nada)([ ,]+(obrigad[oa]|valeu|vlw))?$/.test(simple(text))
/** "Só estava perguntando o preço": they want nothing, and there is nothing to give up. */
const onlyAsked = (text: string) => /^((nao|ah|ok|nada|obrigad[oa])[ ,]+)*((eu|era|foi) )?(so|somente|apenas) (((eu )?(estava|tava|to|estou|queria|quis|fui)) )?(perguntando|perguntar|saber|olhando|olhar|vendo|ver|consultando|consultar|(pra|para|por) (saber|perguntar|ver|curiosidade)|curiosidade|uma (duvida|pergunta)|informacao)( mesmo)?( (o|os|do|dos|de|a|as) (precos?|valor(es)?|cardapio))?([ ,]+((muito )?obrigad[oa]|valeu|vlw|por enquanto))*$/.test(simple(text))
/** The last order this chat made that is still under way. */
export function activeOrder(tx: Tx | typeof db, chatId: number) {
  return tx.order.findFirst({ where: { ...ordersOf(chatId), canceledAt: null, status: { not: "completed" } }, orderBy: { createdAt: "desc" }, select: { id: true, number: true, status: true, promisedAt: true, delivery: { select: { arrival: true, state: true } } } })
}

type Claim = { chat: WaChat; lease: string; messages: WaMessage[]; text: string; open: Awaited<ReturnType<typeof openNow>>; order: Awaited<ReturnType<typeof activeOrder>>; shelf: Shelf; /** What the model answers on the way, for whoever looks into a mistake. */ heard: Heard }
/** Takes the chat for this process, or null when there is nothing to do or another one has it. */
function claim(chatId: number, config: LiveConfig, now: number, settle?: number) {
  return db.$transaction(async (tx): Promise<Claim | null> => {
    const [free] = await tx.$queryRaw<{ id: number }[]>`SELECT id FROM "WaChat" WHERE id = ${chatId} AND account = ${config.account} AND state = 'agent' AND "withdrawnAt" IS NULL AND ("leaseUntil" IS NULL OR "leaseUntil" < ${new Date(now)}) FOR UPDATE SKIP LOCKED`
    if (!free) return null
    const messages = await tx.waMessage.findMany({ where: { chatId, handledAt: null, origin: "customer" }, orderBy: { id: "asc" } }), last = messages.at(-1)
    if (!last) return null
    const row = await tx.waChat.findUniqueOrThrow({ where: { id: chatId } })
    if (+last.createdAt + (settle ?? pauseMs(last, cartOf(row))) > now) return null
    // Before anything is paid for. Left alone, it would come back every second.
    if (config.phones && !config.phones.has(row.phone)) { await pauseChat(tx, config, row, "Número fora dos atendidos", undefined, now); return null }
    // It waited here, through a stop or a failure. The answer would come out of nowhere.
    if (now - +last.at > lateAfter) { await pauseChat(tx, config, { ...row, waitingSince: row.waitingSince ?? last.at }, reasons.late, undefined, now); return null }
    const lease = randomUUID(), chat = await tx.waChat.update({ where: { id: chatId }, data: { leaseId: lease, leaseUntil: new Date(now + leaseMs) } })
    return { chat, lease, messages, text: messages.filter(m => m.kind === "text").map(m => m.body).join("\n"), open: await openNow(tx, now), order: await activeOrder(tx, chatId), shelf: shelf(), heard: nothingHeard() }
  })
}

const aheadOf = (quote: { cart: Prisma.JsonValue }) => !!(quote.cart as LiveCart | null)?.method?.startsWith("now:")
type Outcome =
  | { do: "answer"; body: string; choices?: Choice[]; cart?: LiveCart | null; miss?: boolean; /** Not sure enough to act on, so the whole conversation is read first. */ reread?: true; consent?: true; keepQuote?: true; key?: string; unpay?: string }
  | { do: "hand"; reason: string; body: string; cart?: LiveCart }
  | { do: "silent" }
  | { do: "order"; cart: LiveCart; place: Answer | null; answer?: Answer; /** Said before the next question. */ lead?: string; consent?: true; /** The payment given up for this. */ unpay?: string }
  | { do: "confirm"; quoteId: string }
  | { do: "invite"; origin: string }

/** Meters a call before making it. Null when the month or the hour has no room left for it. */
async function reserveCall(chatId: number, body: string, budget: number, now: number) {
  const month = localMonth(new Date(now)), microUsd = worstCost(body)
  return db.$transaction(async tx => {
    // One at a time, so two calls never take the same last cent.
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(3302, 1)`
    const spent = (await tx.waUsage.aggregate({ where: { month }, _sum: { microUsd: true } }))._sum.microUsd ?? 0
    if (spent + microUsd > budget) return { full: "budget" as const }
    if (await tx.waUsage.count({ where: { chatId, createdAt: { gt: new Date(now - 60 * minute) } } }) >= hourly.calls) return { full: "hour" as const }
    return { id: (await tx.waUsage.create({ data: { chatId, month, microUsd, createdAt: new Date(now) } })).id }
  })
}
const aiProblem = (text: string, now: number) => db.waState.update({ where: { id: 1 }, data: { aiProblem: text, aiProblemAt: text ? new Date(now) : null } })

async function interpret(deps: Deps, config: LiveConfig, claimed: Claim, text: string, cart: LiveCart, history: Turn[]) {
  const { shelf, heard } = claimed, d = await consult(deps, config, claimed, text, cart, history)
  if ("failed" in d) { heard.model.push({ failed: true }); return d }
  // Read once for each answer, so these are the very ones the model was sent.
  const current = await shelf.sale()
  heard.pay = (await shelf.ways(cart.type)).map(m => m.name); heard.menu = current.menu.version
  heard.model.push(formOf(d, current, heard.pay))
  return d
}
/** `passing`: the next message may well be read, so the customer is asked to send it again before anybody is called. */
async function consult(deps: Deps, config: LiveConfig, { chat, shelf, lease }: Claim, text: string, cart: LiveCart, history: Turn[]): Promise<Decision | { failed: string; passing?: true }> {
  const state = await db.waState.findUniqueOrThrow({ where: { id: 1 } })
  // Out of credit or with a refused key, the next call fails the same way. One in five minutes finds out when it is back.
  if (state.aiProblem && state.aiProblemAt && deps.now() - +state.aiProblemAt < 5 * minute) return { failed: state.aiProblem }
  const current = await shelf.sale(), methods = await shelf.ways(cart.type), began = Date.now()
  let body = requestBody({ products: current.products, categories: current.categories, payments: methods.map(m => m.name), cart, text, before: cart.before, history, lookup: !deps.noLookup })
  let budget = config.budgetMicroUsd, looked = false
  for (let attempt = 1; ; attempt++) {
    if (Buffer.byteLength(body) > 400_000) return { failed: "O cardápio é grande demais para o atendente" }
    if (attempt > 1) {
      // A stop, withdrawal, handoff or a new message can arrive while the model is choosing a tool.
      const live = await deps.read()
      if (!live || live.modelKey !== config.modelKey || live.account !== chat.account || live.askConsent !== config.askConsent ||
        (live.phones && !live.phones.has(chat.phone)) || (await db.waState.findUniqueOrThrow({ where: { id: 1 } })).stopped ||
        !await db.waChat.count({ where: { id: chat.id, version: chat.version, leaseId: lease, state: "agent", withdrawnAt: null } }))
        return { failed: "Conversa alterada durante a consulta", passing: true }
      budget = live.budgetMicroUsd
    }
    const room = await reserveCall(chat.id, body, budget, deps.now())
    if ("full" in room) return { failed: room.full === "budget" ? "Limite mensal da OpenAI atingido" : "Conversa longa demais para o atendente" }
    try {
      const { usage, choice, calls } = await askModel(config.modelKey, body, deps.signal, deps.ask ?? deps.fetch)
      await db.waUsage.update({ where: { id: room.id }, data: { state: "settled", microUsd: cost(usage.input_tokens, usage.output_tokens, usage.input_tokens_details), inputTokens: usage.input_tokens, outputTokens: usage.output_tokens } })
      if (state.aiProblem) await aiProblem("", deps.now())
      if (choice) return choice
      if (calls) {
        // A continuation uses the same retry allowance, budget and hourly limit as any other request.
        if (attempt >= 3 || deps.signal.aborted) return { failed: "A consulta de opções não serviu", passing: true }
        // A lookup that cannot be answered never costs the customer the message: the form is asked for without it.
        body = withOptions(body, calls, current.products) ?? formOnly(body)
        looked = true
        continue
      }
      if (attempt < (looked ? 3 : 2) && !deps.signal.aborted) { body = formOnly(body); continue }
      return { failed: "A resposta da OpenAI não serviu", passing: true }
    } catch (error) {
      if (!(error instanceof ModelError)) throw error
      // A refused call costs nothing. One whose answer was lost keeps its reservation.
      if (error.blocking) { await db.waUsage.delete({ where: { id: room.id } }); await aiProblem(error.message, deps.now()) }
      // A refusal that came fast gets a little time and another try. After a long silence the customer has waited enough.
      if (error.retry && !deps.signal.aborted && attempt < (error.lost || Date.now() - began > 5_000 ? 2 : 3)) { if (attempt > 1) await new Promise(done => setTimeout(done, 800)); continue }
      return { failed: error.message, ...(error.blocking ? {} : { passing: true as const }) }
    }
  }
}

/**
 * Before the summary, the whole conversation is read again without the order made so far. The same order twice goes on, and
 * so does what both readings of the model wrote when the server made something else of the words. The first reading counts
 * too: when only it says something else, two orders are shown and the customer says which. A summary nobody
 * could read again waits for a person.
 *
 * A doubt that only the server has, about what the model wrote plainly, is settled the same way before anybody is asked. When
 * the two readings part there, the whole orders are shown instead of a question about one detail.
 */
async function readTwice(deps: Deps, config: LiveConfig, claimed: Claim, outcome: Outcome, again = true): Promise<Outcome> {
  const { chat, shelf } = claimed, began = Date.now()
  if (!deps.second) return outcome
  // "Não entendi" is never the last word on it: the whole conversation may still tell, and then they only have to agree.
  const own_ = outcome.do === "order" && outcome.cart.pair?.own ? outcome.cart : null, lost = (outcome.do === "order" && !!outcome.answer && !outcome.answer.hand && (!!own_ || vague(outcome.answer.body))) || (outcome.do === "answer" && (outcome.reread || (!!outcome.miss && vague(outcome.body))))
  const cart = structuredClone(outcome.do === "order" ? outcome.cart : cartOf(chat)), { products } = await shelf.sale(), now = signature(cart.lines, products), form = cart.form?.of === now ? cart.form.items : null
  // What a recipe cannot go without is always asked. How many is too, unless it is only that each one is made in its own way.
  const counts = cart.review?.checks.filter(c => c.kind === "quantity") ?? [], unsure = counts.some(c => c.kind === "quantity" && !(c.split && c.actual > c.expected))
  const early = !lost && outcome.do === "order" && !!outcome.answer && !outcome.answer.hand && !!form && (outcome.answer.asked === "check" ? !!cart.review && cart.review.checks.every(c => c.kind !== "fixed") : outcome.answer.asked === "pair" ? !!cart.pair && !cart.pair.guess : /^(?:choice|only|sauces)$/.test(outcome.answer.asked ?? "") && !!another(cart.lines, { items: form }, products, []))
  if (!lost && !early && (outcome.do !== "order" || outcome.answer || outcome.place)) return outcome
  if ((cart.review && !early) || cart.pick || (lost && placeAsks.has(cart.asked))) return outcome
  if (!lost && !early && (!cart.type || !cart.method || !cart.lines.length)) return outcome
  // Something is still to be chosen, and will be asked.
  if (!lost && !early && cart.lines.some(l => { const p = products.find(x => x.id === l.productId); return !p || p.groups.some(g => (g.min ?? 1) > 0 && !g.defaultLabel && (g.halves ? !l.changes["1ª metade"] || !l.changes["2ª metade"] : (g.max ?? 1) > 1 ? false : !l.changes[g.label])) })) return outcome
  if (!lost && !early && cart.seen === now) return outcome
  // Where they live and what they are called say nothing about the order, so neither is sent again.
  const own = [cart.address?.street, cart.address?.complement, cart.address?.reference, cart.address?.district, cart.name].flatMap(part => part && part.trim().length > 2 ? [part.trim()] : [])
  const hidden = (text: string) => own.reduce((said, part) => said.replaceAll(new RegExp(part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), "[…]"), text)
  const conversation = (await recentTurns(chat, null, deps.now(), 60, 180)).map(t => ({ ...t, text: hidden(t.text) })), body = secondBody(products, conversation)
  // Nobody read it twice, so a person reads it before the customer does.
  const unchecked: Outcome = !lost && !early && outcome.do === "order" ? { ...outcome, cart: { ...outcome.cart, alone: true } } : outcome
  if (!conversation.some(t => t.from === "customer") || Buffer.byteLength(body) > 400_000) return unchecked
  const room = await reserveCall(chat.id, body, config.budgetMicroUsd, deps.now())
  if ("full" in room) return unchecked
  try {
    const { usage, choice } = await askModel(config.modelKey, body, deps.signal, deps.ask ?? deps.fetch, reading)
    claimed.heard.second.push(choice)
    await db.waUsage.update({ where: { id: room.id }, data: { state: "settled", microUsd: cost(usage.input_tokens, usage.output_tokens, usage.input_tokens_details), inputTokens: usage.input_tokens, outputTokens: usage.output_tokens } })
    const both = !lost && choice && form && outcome.do === "order" ? written(cart.lines, form, choice, products, conversation) : null
    // Nothing the server knows about words may change what both readings wrote and the order already says.
    const other = both === "same" ? both : choice && another(cart.lines, choice, products, conversation), sure = unsure || !choice || !form || outcome.do !== "order" ? null : both === "same" ? cart.lines : agreed(cart.lines, form, choice, products, conversation)
    /** Two whole orders, or only one when the server had none. */
    const choose = (first: LiveLine[], then: LiveLine[]): Outcome => {
      const alone = !first.length, pair = { key: randomUUID().slice(0, 8), lines: then, ...(alone ? { guess: true as const } : {}) }, told = (all: LiveLine[]) => all.map(l => brief(l, products))
      return { ...outcome as Extract<Outcome, { do: "order" }>, cart: { ...cart, lines: first, pair, asked: "pair", review: undefined, only: undefined, sauces: undefined, before: undefined, form: undefined }, answer: { body: alone ? words.guess(told(then)) : words.pair(told(first), told(then)), asked: "pair", choices: alone ? taps.guess(pair.key) : taps.pair(pair.key) } }
    }
    // Neither may take away in silence a meat the customer asked for on top.
    const fewer = [sure, both].find(x => x && x !== "same" && x !== cart.lines && losesOnTop(cart.lines, x, products, conversation)) as LiveLine[] | undefined
    if (fewer) return choose(cart.lines, fewer)
    // They wrote the same, and reading it back made something else of it.
    if (both && both !== "same" && (!sure || signature(sure, products) !== signature(both, products))) return choose(sure ?? cart.lines, both)
    if (sure && (early || lost || signature(sure, products) !== now)) return { ...outcome as Extract<Outcome, { do: "order" }>, ...(early || lost ? { answer: undefined } : {}), cart: { ...cart, lines: sure, seen: signature(sure, products), review: undefined, pair: undefined, only: undefined, sauces: undefined, last: undefined, before: undefined, form: undefined, ...(early || lost ? { asked: undefined } : {}) } }
    const part = !lost && outcome.do === "order" && form && choice ? disputed(cart.lines, form, choice, products, conversation, early) : null
    if (part) return part[1].length ? choose(part[0], part[1]) : outcome
    if (early) return !other && again && !deps.signal.aborted ? readTwice(deps, config, claimed, outcome, false) : outcome
    // A form that cannot be used says nothing about the order.
    if (!other && !lost) return again && !deps.signal.aborted ? readTwice(deps, config, claimed, outcome, false) : unchecked
    // A reading that cannot be used, or that left out the same product of the menu as the form did, answers no question.
    const doubted = own_ ? products.filter(p => own_.pair!.lines.at(-1)!.productId === p.id) : lost && outcome.do === "order" ? namedIn(missingName(outcome.answer!.body), products) : [], open = lost && (!other || (doubted.length > 0 && !doubted.some(p => cart.lines.some(l => l.productId === p.id))))
    // The same order twice. A doubt about nothing they can name goes away with it.
    if (!other || other === "same") return !open && choice?.items.length && outcome.do === "order" && cart.lines.length && (!lost || outcome.answer!.asked === "items") ? { ...outcome, answer: undefined, cart: { ...cart, before: undefined, asked: undefined, seen: now } } : outcome
    const pair = { key: randomUUID().slice(0, 8), lines: other, ...(lost ? { guess: true as const } : {}) }
    if (lost) {
      delete cart.before
      return { ...(outcome.do === "order" ? outcome : { do: "order" as const, ...(outcome.consent ? { consent: true as const } : {}) }), cart: { ...cart, pair }, place: null, answer: { body: words.guess(other.map(l => brief(l, products))), asked: "pair", choices: taps.guess(pair.key) } }
    }
    if (outcome.do !== "order") return outcome
    return { ...outcome, cart: { ...cart, pair }, answer: { body: words.pair(cart.lines.map(l => brief(l, products)), other.map(l => brief(l, products))), asked: "pair", choices: taps.pair(pair.key) } }
  } catch (error) {
    if (!(error instanceof ModelError)) throw error
    claimed.heard.second.push(null)
    if (error.blocking) await db.waUsage.delete({ where: { id: room.id } })
    // Asked again once. A summary nobody read twice is the one that can be wrong without a question.
    if (error.retry && again && !deps.signal.aborted && Date.now() - began < 5_000) return readTwice(deps, config, claimed, outcome, false)
    return unchecked
  }
}

/** Where the restaurant is and how to pay, from what the online store published and Pagamentos. Null when neither is known. */
async function infoText({ where, pay, hours, fee }: Info, open: Claim["open"], shelf: Shelf): Promise<string | null> {
  const parts: string[] = []
  // Closed, when it opens is told with everything.
  if (hours && open.open) parts.push(words.openUntil(open.until))
  if (fee) parts.push(words.feeRange(feeSpan(await deliveryPlan())))
  if (where) {
    const address = (await publishedConfig(await readState(db)))?.config.address.trim(), point = restaurantPoint((await settingValues()).RESTAURANT_POINT)
    if (address) parts.push(words.place(address, "https://www.google.com/maps/search/?api=1&query=" + (point ? point.lat + "," + point.lng : encodeURIComponent(address))))
  }
  if (pay) {
    const delivery = await shelf.ways("Delivery"), pickup = await shelf.ways("Pickup")
    if (delivery.length || pickup.length) parts.push(words.pays(delivery.map(m => m.name), pickup.map(m => m.name)))
  }
  return parts.length ? parts.join("\n\n") : null
}
/** What a message asks beside an order: where, how to pay and the like, then what the team wrote answers for. `rest` is everything else in it. */
async function aside(text: string, info: Info | null, ready: Awaited<ReturnType<typeof readyIn>>, asked: boolean, open: Claim["open"], shelf: Shelf) {
  const known = info?.rest ? await infoText(info, open, shelf) : null, left = known ? info!.rest : text, found = ready(left, asked)
  return known || found ? { told: [known, ...found?.found.map(a => a.text) ?? []].filter(Boolean).join("\n\n"), rest: found ? found.rest : left } : null
}
/** Said before whatever else the same message gets. */
const after = (note: string | null, next: Outcome): Outcome => !note ? next : next.do === "order" ? { ...next, lead: [note, next.lead].filter(Boolean).join("\n\n") } : next.do === "answer" || next.do === "hand" ? { ...next, body: note + "\n\n" + next.body } : next

/** The question about AI, by its key: the names in it may have changed since. The text finds one that was sent again. */
const asksAi = () => ({ OR: [{ key: { startsWith: "primos:" + marks.consent } }, { body: { in: [words.consent, words.consentAgain] } }] }) satisfies Prisma.WaOutboundWhereInput

/** Whether an order may be put together in the store now. While the chat is closed, only for another time, and only there. */
async function building(deps: Deps, open: boolean) {
  if (!await deps.buildLink?.()) return false
  return open || !!(await publishedConfig(await readState()))?.config.schedule.on
}
/**
 * "Montar pedido", under an answer that did not understand the order and under the question of what to change. Beside the
 * buttons it already has, never in the place of one: three are as many as WhatsApp shows without a list to open.
 */
async function offering(deps: Deps, { open, order }: Claim, outcome: Outcome): Promise<Outcome> {
  const answer = outcome.do === "answer" ? outcome : outcome.do === "order" ? outcome.answer : undefined
  if (!answer || order || !open.open || ("hand" in answer && answer.hand)) return outcome
  const misread = vague(answer.body) && (outcome.do !== "answer" || !!outcome.miss), own = answer.choices ?? []
  if ((!misread && answer.body !== words.edit) || own.length > 2 || own.some(c => c.id === taps.build.id) || !await building(deps, true)) return outcome
  const choices = [...own.filter(c => c.id !== taps.human.id), taps.build, ...(own.length < 2 || own.some(c => c.id === taps.human.id) ? [taps.human] : [])]
  return outcome.do === "order" ? { ...outcome, answer: { ...answer as Answer, choices } } : { ...outcome, choices } as Outcome
}

/** What to do with everything the customer wrote since the last answer. Nothing is written here. */
async function decide(deps: Deps, config: LiveConfig, claimed: Claim): Promise<Outcome> {
  const { chat, messages, order, open } = claimed, last = messages.at(-1)!, now = deps.now()
  let { text } = claimed
  // Before status, notices or consent: a change to a confirmed order always needs a person.
  if (order) {
    const phrase = normalize(text)
    const cancel = /\b(cancel\w*|desist\w*|nao (quero|mand\w*|envie))\b/.test(phrase)
    if (cancel || /\b(muda\w*|altera\w*|corrig\w*|troc\w*|tira\w*|retir\w* do|acrescent\w*|adicion\w*)\b/.test(phrase))
      return { do: "hand", reason: (cancel ? "Cancelamento" : "Alteração") + " do pedido #" + order.number, body: words.handoff }
  }
  // Never interpret a tap or a written yes while part of the same turn is unreadable.
  if (messages.some(m => m.kind === "audio")) return { do: "answer", body: words.audio, miss: true }
  const link = await deps.menuLink(), menuTap = (m: WaMessage) => !!m.choice?.startsWith("menu:")
  // Nothing here needs the model, so it does not wait for the question about AI either.
  if (link && messages.every(m => m.kind === "text" && (menuTap(m) || (!m.choice && (isMenuAsk(m.body) || isGreeting(m.body))))) && messages.some(m => menuTap(m) || isMenuAsk(m.body)) && !await payingOf(chat.id))
    return { do: "answer", body: open.open ? words.store(link) : words.closed(open.when) + "\n\n" + words.storeClosed(link), ...(!order && await building(deps, open.open) ? { choices: [taps.build, taps.human] } : {}), keepQuote: true }
  // Asked with the button. The items go with it, and nothing here needs the model either.
  if (messages.every(m => m.choice === taps.build.id)) {
    const origin = await deps.buildLink?.(), paying = await payingOf(chat.id)
    if (paying) return whilePaying(paying, claimed)
    const sent = await pendingOnline(chat.id)
    if (sent) return { do: "answer", body: sent.state === "paying" ? words.storePaying : words.received, choices: [taps.human], keepQuote: true }
    if (order) return { do: "answer", body: words.status(order.number, order.delivery?.state === "dispatched" ? "saiu para entrega" : states[order.status]), choices: [taps.human], keepQuote: true }
    if (origin) return { do: "invite", origin }
    return { do: "answer", ...await menuText(link, null), keepQuote: true }
  }
  // These answers do not end the pending consent conversation.
  const side = () => "info:" + randomUUID()
  const agreedAlready = !config.askConsent || !!chat.consentAt, info = messages.every(m => m.kind === "text" && !m.choice) ? infoAsk(text, cartOf(chat).asked) : null
  if (info && !info.rest && !(info.pay && await payingOf(chat.id))) {
    const told = await infoText(info, open, claimed.shelf)
    // In the middle of an order, its question comes again right after.
    if (told && open.open && agreedAlready && cartOf(chat).asked && !order && !await payingOf(chat.id)) return after(told, await takeOrder(deps, config, claimed, ""))
    if (told) return { do: "answer", body: open.open ? told : told + "\n\n" + words.closed(open.when), keepQuote: true, key: side() }
    if (info.hours && !open.open) return { do: "answer", body: words.closed(open.when), keepQuote: true, key: side() }
  }
  // The first thing many ask. Closed, it is answered with when it opens.
  if (open.open && !order && messages.every(m => m.kind === "text" && !m.choice) && (asksOpen(text) || asksDelivery(text)) && !cartOf(chat).asked && !await payingOf(chat.id)) return { do: "answer", body: asksDelivery(text) ? words.feeRange(feeSpan(await deliveryPlan())) : words.open(open.until), choices: [taps.menu], keepQuote: true, key: side() }
  const ready = await readyIn(claimed.shelf.sale), extra = messages.every(m => m.kind === "text" && !m.choice) ? await aside(text, info, ready, !!cartOf(chat).asked, open, claimed.shelf) : null
  if (extra && !extra.rest && !(info?.pay && await payingOf(chat.id))) {
    if (open.open && agreedAlready && cartOf(chat).asked && !order && !await payingOf(chat.id)) return after(extra.told, await takeOrder(deps, config, claimed, ""))
    return { do: "answer", body: open.open ? extra.told : extra.told + "\n\n" + words.closed(open.when), keepQuote: true, key: side() }
  }
  // Buttons under what came back from the store go on without that question (owner decision, 2026-12-31): none of them needs
  // the model. The first words they write still wait for it.
  const onlyTaps = !!cartOf(chat).chosen && messages.every(m => !!m.choice && !/^(say|ai):/.test(m.choice))
  if (config.askConsent && !chat.consentAt && !onlyTaps) {
    const prompt = await db.waOutbound.findFirst({
      where: { chatId: chat.id, kind: "agent", state: left, ...asksAi(),
        createdAt: { gt: new Date(Math.max(now - 30 * minute, +(chat.withdrawnAt ?? 0))) } },
      orderBy: { id: "desc" }, select: { id: true },
    })
    const ask = [taps.agree, taps.human]
    // Closed, there is no order to write down, so nothing is asked. What needs no model is still answered.
    if (!prompt) return open.open ? { do: "answer", body: words.consent, choices: ask, key: marks.consent + randomUUID() } : whileClosed(deps, config, claimed, text, link, undefined, false, last.choice ?? undefined)
    // A tap identifies the consent question even after a menu link. Free text must answer it directly.
    const direct = !question(last.body) && !last.choice && messages.length === 1 && /^(sim(,? pode( anotar)?)?|autorizo( o uso de ia)?|aceito)$/.test(simple(last.body))
      && (await lastPrompt(chat.id, last.at))?.id === prompt.id
    if (last.choice === taps.agree.id || direct) {
      // The order they had already written is not asked for again.
      const other = await db.waOutbound.findFirst({ where: { chatId: chat.id, NOT: { OR: [{ key: { startsWith: "primos:info:" } }, asksAi(), ...link ? [{ body: words.store(link) }] : []] } }, orderBy: { id: "desc" }, select: { createdAt: true } })
      const before = (await db.waMessage.findMany({ where: { chatId: chat.id, origin: "customer", kind: { in: ["text", "location"] }, id: { lt: last.id }, createdAt: { gt: new Date(Math.max(now - 30 * minute, +(other?.createdAt ?? 0))) } }, orderBy: { id: "desc" }, take: 10 })).reverse()
      const sent = before.findLast(m => m.kind === "location")
      text = before.filter(m => m.kind === "text" && !m.choice).map(m => m.body).filter(body => !isGreeting(body) && !isAck(body) && !isYes(body) && !asksOpen(body) && !asksDelivery(body) && infoAsk(body)?.rest !== "" && ready(body)?.rest !== "" && !(link && isMenuAsk(body))).join("\n")
      const also = await aside(text, infoAsk(text), ready, false, open, claimed.shelf), known = also?.told ?? null
      if (also) text = also.rest
      if (!open.open) { const next = after(known, await whileClosed(deps, config, claimed, text, link, sent, true)); return next.do === "answer" ? { ...next, consent: true } : next }
      if (!text && !sent) return after(known, { do: "answer", body: words.consentThanks, choices: [taps.menu], consent: true })
      const next = after(known, await takeOrder(deps, config, claimed, text, sent))
      return next.do === "answer" || next.do === "order" ? { ...next, consent: true } : next
    }
    if (/^(nao|n|nunca|prefiro nao)\b/.test(simple(last.body))) return { do: "hand", reason: reasons.refused, body: words.refused }
    if (!open.open) return whileClosed(deps, config, claimed, text, link, undefined, false, last.choice ?? undefined)
    return { do: "answer", body: words.consentAgain, choices: ask, miss: true, key: marks.consent + randomUUID() }
  }
  const paying = await payingOf(chat.id)
  if (paying) return whilePaying(paying, claimed)
  // Sent in the store, and nobody answered it yet. Another order now could be the same one twice.
  const sent = order ? null : await pendingOnline(chat.id)
  if (sent) return messages.every(m => m.kind === "text" && !m.choice && (isThanks(m.body) || isAck(m.body))) ? { do: "silent" } : { do: "answer", body: sent.state === "paying" ? words.storePaying : words.received, choices: [taps.human], keepQuote: true }
  // Before consent the same words refuse it, above.
  if (/\bn(?:ao)? quero (?:mais )?(?:falar|conversar|ser atendid[oa]|papo) (?:com|por|pel[oa]) (?:um |uma |o |a )?(?:robo|maquina|bot|ia)\b/.test(normalize(text))) return { do: "hand", reason: reasons.human, body: words.handoff }
  const file = messages.find(m => m.kind === "other")
  if (file) return { do: "hand", reason: reasons.file, body: words.file }
  const pin = messages.findLast(m => m.kind === "location")
  // The question about AI was answered long ago.
  const written = messages.filter(m => m.kind === "text" && !m.choice?.startsWith("ai:"))
  if (!written.length && !pin) return { do: "silent" }
  const pending = cartOf(chat).review?.checks[0]
  if (pending && !order) {
    if (!open.open) return { do: "answer", body: words.closed(open.when) }
    if (!last.choice && isDiscard(text)) return { do: "answer", body: words.discarded, cart: null }
    const cart = structuredClone(cartOf(chat))
    const direct = last.choice || (await lastPrompt(chat.id, last.at))?.key.startsWith("primos:check:" + pending.id + ":")
    const answer = direct && messages.length === 1 && !pin
      ? clarify(cart, last.body, last.choice, await claimed.shelf.sale()) : checkQuestion(pending)
    // How it goes and how it is paid do not settle the doubt, but nobody has to say them twice.
    if (answer && !answer.hand && !last.choice && !pin) await goes(cart, text, claimed.shelf)
    return { do: "order", cart, answer, place: answer ? null : await resolvePlace(cart) }
  }
  // "O segundo", under a question with buttons, is the second button. Beside a list of prices it is a product.
  if (written.length === 1 && !pin && !written[0].choice && whichShown(written[0].body, 10) !== null) {
    const prompt = await lastPrompt(chat.id, last.at), shown = prompt && !/ · /.test(prompt.body) ? prompt.choices.filter(c => /^(say|pay|type|pair):/.test(c.id)) : [], at = whichShown(written[0].body, shown.length)
    if (at !== null) { written[0] = { ...written[0], body: shown[at].title, choice: shown[at].id }; text = shown[at].title }
  }
  // A repeated tap from an older clarification cannot change or confirm the new summary.
  if (written.every(m => m.choice?.startsWith("clarify:")) && !pin) return { do: "silent" }
  const tapped = written.filter(m => m.choice && !m.choice.startsWith("say:")), spoken = written.filter(m => !tapped.includes(m)).map(m => m.choice ? m.choice.slice(4) : m.body), said = spoken.filter(body => !isAck(body) && !isYes(body))
  const yes = tapped.findLast(m => m.choice!.startsWith("ok:")), other = tapped.filter(m => !m.choice!.startsWith("ok:"))
  const confirmed = (quoteId: string): Outcome => open.open ? { do: "confirm", quoteId } : { do: "answer", body: words.closed(open.when) }
  // The button alone, or tapped twice. Followed by "tira a cebola" it is a change, and nothing is confirmed.
  if (yes && !spoken.some(question) && !said.length && !other.length && !pin) return confirmed(yes.choice!.slice(3))
  text = spoken.join("\n")
  // Asked next to an order: told first, and the order is read without it.
  const besides = extra?.told ?? null
  if (extra) text = extra.rest

  const quote = await db.waQuote.findFirst({ where: { chatId: chat.id, state: "open", expiresAt: { gt: new Date(now) } } })
  // "Isso", to the order just read back to them.
  if (cartOf(chat).pair && !pin && !said.length && !yes) return takeOrder(deps, config, claimed, text, undefined, other.map(m => m.choice!))
  if (!pin && !other.length && !said.length) {
    if (quote) {
      const prompt = await lastPrompt(chat.id, last.at)
      const shown = prompt !== null && prompt.key.startsWith("primos:quote:" + quote.id)
      if (shown && !question(text) && spoken.length === 1 && isYes(spoken[0]) && +last.at > +prompt.sent + readingMs) return confirmed(quote.id)
      return { do: "answer", body: shown ? words.confirm : words.review(quote.summary), choices: taps.confirm(quote.id, aheadOf(quote)),
        miss: shown, keepQuote: true, key: "quote:" + quote.id + ":" + randomUUID() }
    }
    // Thanks after an order, or an "ok" to nothing, need no answer.
    if (!cartOf(chat).asked && spoken.every(isThanks) || (order && spoken.every(isAck))) return { do: "silent" }
    if (spoken.some(isConfirm) && cartOf(chat).asked !== "near") {
      // It ran out, or there is nothing to confirm. Whatever was chosen is shown again.
      if (cartOf(chat).lines.length) return takeOrder(deps, config, claimed, "")
      return { do: "answer", body: words.noQuote + " " + words.items, choices: [taps.menu], miss: true }
    }
  }
  // Under a code that is no longer open. What was paid is already an order, or is on its way back.
  if (!said.length && other.at(-1)?.choice?.startsWith("paid:")) return order ? { do: "answer", body: words.status(order.number, states[order.status]), choices: [taps.human] } : { do: "answer", body: words.payNone, choices: [taps.human], keepQuote: true }
  if (order) {
    // Among what customers ask the most, and it is what already happens.
    if (asksNotice(text)) return { do: "answer", body: order.delivery?.state === "dispatched" ? words.status(order.number, "saiu para entrega") : words.willTell(order.number, !!order.delivery), choices: [taps.human], keepQuote: true }
    if (aboutOrder(text) || isGreeting(text)) {
      const when = +(order.delivery?.arrival ?? order.promisedAt)
      return { do: "answer", body: words.status(order.number, order.delivery?.state === "dispatched" ? "saiu para entrega" : states[order.status], when > now && (order.delivery || order.status !== "ready") ? when : undefined), choices: [taps.human] }
    }
    // A price is only told. Asking for the item is still for the team.
    const { menu } = await claimed.shelf.sale(), priced = messages.every(m => m.kind === "text" && !m.choice) ? priceAsk(text, menu.items) : null
    if (priced) return { do: "answer", body: words.asked(priced, null, true), choices: [taps.human], keepQuote: true }
    // It may be a change, one more thing or a new order. Making a second order by mistake is worse than asking.
    return { do: "hand", reason: "Sobre o pedido #" + order.number + ", em andamento", body: words.handoff }
  }
  if (quote && open.open && !pin && !tapped.length && aboutOrder(text) && /\b(tempo|demora\w*|falta muito)\b/.test(simple(text))) {
    const step = await db.$transaction(tx => nextStep(tx, chat, structuredClone(cartOf(chat)), now))
    if (!("body" in step)) return { do: "answer", body: words.estimate(step.when, !!step.order.delivery), choices: taps.confirm(quote.id, aheadOf(quote)), keepQuote: true }
  }
  if ((isNevermind(text) || onlyAsked(text)) && !cartOf(chat).lines.length) return { do: "answer", body: words.nothingNoted, choices: [taps.menu, taps.human], cart: null }
  // "Não quero mais nada" after choosing ends the choosing, and gives nothing up.
  if (isDiscard(text) || (isNevermind(text) && !/\bnada\b/.test(simple(text)))) return cartOf(chat).lines.length ? { do: "answer", body: words.discarded, cart: null } : { do: "hand", reason: reasons.cancel, body: words.handoff }
  if (!open.open) return after(besides, await whileClosed(deps, config, claimed, other.length && !said.length ? "" : text, link, pin, true, said.length ? undefined : other.at(-1)?.choice ?? undefined))
  const wantsEdit = /^(espera|pera|pera ai|calma|(?:espera[ ,]+)?(?:quero |preciso |vou )?(?:mudar|alterar|corrigir|trocar)(?: (?:o |meu |uma )?(?:pedido|coisa|algo))?)$/.test(simple(text))
  if (!pin && (wantsEdit || (!said.length && /^(edit|stop):/.test(other.at(-1)?.choice ?? ""))) && cartOf(chat).lines.length) return { do: "answer", body: words.edit, cart: { ...cartOf(chat), asked: "line" } }
  const look = other.at(-1)?.choice
  if (!pin && !said.length && look?.startsWith("menu:")) return { do: "answer", ...await menuText(link, look.slice(5)), ...(link && await building(deps, true) ? { choices: [taps.build, taps.human] } : {}), keepQuote: true }
  // Who answers is told plainly, whatever is in the order.
  if (!pin && asksWhoAnswers(text) && !cartOf(chat).lines.length) return { do: "answer", body: words.notice, choices: [taps.menu, taps.human], keepQuote: true }
  // Praise for what came asks for nothing.
  if (!pin && onlyPraise(text) && !cartOf(chat).asked && concernsMeal(text)) return { do: "silent" }
  const greeted = !pin && isGreeting(text) && !cartOf(chat).lines.length && await db.waOutbound.count({ where: { chatId: chat.id, OR: [{ key: { startsWith: "primos:" + marks.greeting } }, { body: { startsWith: words.greeting } }], state: left, createdAt: { gt: new Date(now - 30 * minute) } } }) > 0
  if (greeted) return { do: "answer", choices: [taps.menu, taps.human], body: words.greetingAgain, keepQuote: true }
  if (!pin && isGreeting(text) && !cartOf(chat).lines.length) return { do: "answer", key: marks.greeting + randomUUID(), choices: [taps.menu, taps.human], body: chat.consentAt || await db.waOutbound.count({ where: { chatId: chat.id } }) ? words.greeting : words.greeting + "\n\n" + words.notice }
  return after(besides, await takeOrder(deps, config, claimed, other.length && !said.length ? "" : text, pin ?? undefined, other.map(m => m.choice!)))
}

const asksPrice = (text: string) => /\?|\b(quanto|quantos|qto|qnto|precos?|valor(es)?|custam?|tem|teria|qual|quais)\b/.test(normalize(text))
const asksHours = (text: string) => /\b(horas?|horarios?|abrem?|abre[mn]?|abert[oa]s?|abrir|fecham?|fechad[oa]s?|funcionam?|funcionamento|atendem|atendendo)\b/.test(normalize(text))
/** Closed, only a new order is refused (owner request, 2026-12-27). Whatever can be told is told, and then when it opens. */
async function whileClosed(deps: Deps, config: LiveConfig, claimed: Claim, text: string, link: string | null, pin?: WaMessage, agreed = false, tapped?: string): Promise<Outcome> {
  const { chat, open } = claimed, own = cartOf(chat), shut = words.closed(open.open ? null : open.when), items = async () => (await claimed.shelf.sale()).menu.items
  const told = (body: string, more: { choices?: Choice[]; cart?: LiveCart } = {}): Outcome => ({ do: "answer", body: body + "\n\n" + shut, keepQuote: true, ...more })
  const only = async (): Promise<Outcome> => {
    const seen = !link || await db.waOutbound.count({ where: { chatId: chat.id, body: { contains: link }, state: left, createdAt: { gt: new Date(deps.now() - 30 * minute) } } }) > 0
    return { do: "answer", body: shut + (seen ? "" : "\n\n" + words.storeClosed(link!)) }
  }
  const menu = async (category: number | string | null) => { const { body, choices } = await menuText(link, category); return link ? told(words.storeClosed(link).replace(/^Enquanto isso, veja/, "Veja")) : told(body.replace(/\s*O que você vai querer\?$/, ""), { choices }) }
  const prices = async () => { const named = quoted(text, await items()); return named.length ? told(words.asked(named, link, true), link ? {} : { choices: [taps.menu] }) : null }
  if (tapped?.startsWith("menu:")) return menu(tapped.slice(5) || null)
  if (!text && !pin) return only()
  if (isMenuAsk(text)) return menu(null)
  const fee = feeAsk(text)
  // An address still to come was asked for to tell the fee. Reading one needs the model.
  if (fee || pin || (own.fee && agreed && !asksPrice(text) && !asksHours(text))) {
    if (fee && !pin && !agreed) { const next = await tellFee(own, fee.place); return next?.do === "answer" && !next.cart ? told(next.body) : told(words.feeRange(feeSpan(await deliveryPlan()))) }
    const next = await takeOrder(deps, config, { ...claimed, chat: { ...chat, cart: { ...own, fee: true } as unknown as Prisma.JsonObject } }, pin && !agreed ? "" : text, pin)
    if (next.do === "answer") return told(next.body, next.cart ? { cart: { ...next.cart, lines: own.lines } } : {})
    if (next.do !== "order") return only()
    const { cart, answer, lead } = next, kept = { ...cart, lines: own.lines }
    if (lead) { delete kept.fee; return told(lead, { cart: kept }) }
    if (answer && !answer.hand && next.place) return cart.type ? { do: "answer", body: answer.body, choices: answer.choices, cart: { ...kept, asked: answer.asked }, keepQuote: true } : told(words.outsideNow, { cart: { ...kept, asked: undefined, fee: undefined } })
    return only()
  }
  const asked = asksPrice(text) ? await prices() : null
  if (asked) return asked
  if (asksHours(text) || isGreeting(text) || !agreed) return only()
  const d = await interpret(deps, config, claimed, text, own, await recentTurns(chat, claimed.messages[0].id, deps.now()))
  if ("failed" in d) return only()
  const why = forTeam(d, own)
  if (why) return { do: "hand", reason: why.reason, body: why.body() + "\n\n" + shut }
  if (d.intent === "human") return { do: "hand", reason: reasons.human, body: words.handoff + "\n\n" + shut }
  if (d.intent === "status") return told(words.noOrderNow, { choices: [taps.human] })
  if (d.intent === "menu") return await prices() ?? menu(d.category)
  return only()
}

/** While a code or link is open, only paying, changing or giving up make sense. The provider is asked before anything is given up. */
async function whilePaying(paying: Paying, { chat, messages, text }: Claim): Promise<Outcome> {
  const choice = messages.findLast(m => m.choice && !m.choice.startsWith("say:"))?.choice ?? "", mine = choice.endsWith(":" + paying.id), wants = mine ? choice.split(":")[0] : "", gone = !choice && isDiscard(text)
  const words_ = messages.filter(m => m.kind === "text" && !m.choice).map(m => m.body), claims = wants === "paid" || messages.some(m => m.kind === "other") || /\b(paguei|comprovante|transferi|(fiz|mandei|enviei) o pix)\b/.test(normalize(text))
  const changes = ["stop", "other", "again"].includes(wants) || gone
  if (claims || changes) {
    await cameBack(paying.id)
    // It had arrived. The order and its number are on the way.
    if ((await payingOf(chat.id))?.state !== "paying") return { do: "silent" }
  }
  const cart = structuredClone(cartOf(chat)), unpay = paying.id
  if (paying.state !== "paying") return { do: "silent" }
  if (gone) return { do: "answer", body: words.discarded, cart: null, unpay }
  if (wants === "stop") return { do: "answer", body: words.edit, cart: { ...cart, asked: "line" }, unpay }
  if (wants === "other" || wants === "again") {
    if (wants === "other") { delete cart.method; delete cart.tender; delete cart.door }
    return { do: "order", cart, place: await resolvePlace(cart), unpay }
  }
  if (!claims && words_.length > 0 && words_.every(body => isAck(body) || isThanks(body))) return { do: "silent" }
  if (!claims && /\b(dinheiro|outro jeito|outra forma|ao receber|na (entrega|retirada|hora)|cartao|credito|debito)\b/.test(normalize(text))) return { do: "answer", body: words.payOther, choices: [taps.otherPay(paying.id), taps.paying(paying.id)[0], taps.human], keepQuote: true }
  return { do: "answer", body: claims ? words.payChecking : words.payWaiting(paying.totalCents, +paying.payBy!), choices: taps.paying(paying.id), keepQuote: true }
}

/** Only the latest reply can be answered with a bare yes. A pending or retried send has no reliable reading time. */
async function lastPrompt(chatId: number, at: Date) {
  const latest = await db.waOutbound.findFirst({
    where: { chatId, state: { not: "canceled" } }, orderBy: { id: "desc" },
    select: { id: true, key: true, attempts: true, firstTryAt: true, state: true, body: true, choices: true },
  })
  return latest?.firstTryAt && latest.firstTryAt <= at && latest.attempts === 1 && ["accepted", "sent", "delivered", "read"].includes(latest.state)
    ? { id: latest.id, key: latest.key, sent: latest.firstTryAt, body: latest.body, choices: (latest.choices ?? []) as Choice[] } : null
}

async function takeOrder(deps: Deps, config: LiveConfig, claimed: Claim, text: string, pin?: WaMessage, tapped: string[] = []): Promise<Outcome> {
  const { chat, shelf } = claimed, cart = structuredClone(cartOf(chat)), settling = !!pin || placeAsks.has(cart.asked)
  const go = async (next: LiveCart, answer?: Answer, note?: string): Promise<Outcome> => {
    const place = await resolvePlace(next)
    // While the address is being settled, what it still lacks comes before the items.
    if (!next.fee || answer) return { do: "order", cart: next, place, answer: answer ?? (settling && place ? place : undefined), lead: note }
    // A location is enough for the fee, unless the address says another place.
    const told = place && (!next.pin || place.hand || place.asked === "where") ? null : await feeHere(next)
    if (place) { if (told) delete next.fee; return { do: "order", cart: next, place, answer: place, lead: [note, told].filter(Boolean).join("\n") || undefined } }
    if (told) delete next.fee
    return { do: "order", cart: next, place, lead: [note, told].filter(Boolean).join("\n") || undefined }
  }
  // "X-duplo + bacon". Not in the names of the menu, which have that sign too.
  text = text.replace(/(?<=\p{L}) ?\+ ?(?=\p{L})/gu, " mais ")
  if (cart.review) return { do: "order", cart, answer: checkQuestion(cart.review.checks[0]), place: null }
  if (cart.pair) {
    const { key, lines, guess, own } = cart.pair, picked_ = guess && !tapped.length && (isYes(text) || isAck(text)) ? "2" : guess && /^(nao|n|nao e isso|errado|ta errado)$/.test(simple(text)) ? "0" : tapped.find(c => c.startsWith("pair:" + key + ":"))?.slice(-1) ?? /^(?:e )?(?:a |o )?(?:opcao )?(1|2|primeira?|segunda?|nenhuma)(?: opcao| das duas| mesmo| por favor)*$/.exec(simple(text))?.[1]?.replace(/^primeira?$/, "1").replace(/^segunda?$/, "2").replace("nenhuma", "0")
    delete cart.pair
    delete cart.asked
    if (picked_ === "0") return { do: "answer", body: words.edit, cart: { ...cart, asked: "line" } }
    if (picked_) { if (picked_ === "2") cart.lines = lines; if (!own) cart.seen = signature(cart.lines, (await shelf.sale()).products); return go(cart) }
  }
  // The next reading, and the next change, say these again.
  delete cart.alone
  delete cart.was
  for (const choice of tapped) await tap(cart, choice, shelf)
  if (pin) { cart.point = { lat: pin.latitude!, lng: pin.longitude! }; cart.pin = "said"; delete cart.near; cart.type = "Delivery"; if (!text) return go(cart) }
  if (!text) return go(cart)
  // Before the short answers: "quanto custa a entrega" would pass for a name.
  const fee = feeAsk(text)
  // "Quanto fica a entrega aqui?", with the location.
  if (fee && pin && !fee.place) { cart.fee = true; return go(cart) }
  if (fee) {
    const told = await tellFee(cart, fee.place)
    if (told) return pin && told.do === "answer" ? { cart, ...told, keepQuote: undefined } : told
    cart.fee = true
  }
  // "Mesmo endereço", alone or inside an order. With one already settled here, it is that one.
  const there = pin ? null : samePlace(text)
  if (there && repeatAsk(text) === null) {
    const old = cart.address?.street && cart.address.number ? null : await lastPlace(chat), settled = !!old || !!(cart.address?.street && cart.address.number)
    const moved: LiveCart = { ...cart, type: "Delivery", ...(old ?? {}), ...(settled ? {} : { asked: "address" }) }
    const told = old ? words.samePlace([old.address!.street, old.address!.number, old.address!.complement].filter(Boolean).join(", ")) : null
    if (!settled && !there.rest) return { do: "answer", body: words.noPlace, cart: moved, keepQuote: true }
    if (!there.rest) return go(moved, undefined, told ?? undefined)
    const next = await takeOrder(deps, config, { ...claimed, chat: { ...chat, cart: moved as unknown as Prisma.JsonObject } }, there.rest)
    return after(told, next.do === "answer" && next.cart === undefined ? { ...next, cart: moved, keepQuote: undefined } : next)
  }
  if (cart.pick) {
    const { pick } = cart, { products, menu } = await shelf.sale(), chosen = picked(pick, text), done = chosen && change(cart, products, pick.text, chosen)
    delete cart.pick
    delete cart.asked
    if (done && "lines" in done) return go({ ...cart, lines: done.lines, last: done.last })
    if (/^(nao[ ,]+)?(nenhum(a)?( deles)?|nao precisa( mais)?|deixa (assim|como (ta|esta)))$/.test(simple(text))) return go(cart)
    // Something else was answered or asked. What they wanted to change is still to be settled.
    const priced = priceAsk(text, menu.items), other = priced ? null : await goes(cart, text, shelf) ? cart : await local(cart, text, shelf)
    if (priced) return go({ ...cart, pick }, pickQuestion(pick), words.asked(priced, null, true))
    if (other) return go({ ...other, pick }, pickQuestion(pick))
    // Only the whole message can tell, read with what they had asked for.
    cart.before = pick.text
  }
  // A preparation reply must not reset exclusions or turn into another line.
  if (!cart.before && cart.lines.length && !question(text) && confirmsRecipe(cart, text, (await shelf.sale()).products))
    return go(cart, undefined, words.keptMeat)
  const quick = await local(cart, text, shelf)
  // "Retirada", while they are asked which pizza: it is kept, and the pizza is still to be chosen. Otherwise it would be missing from the order.
  if (cart.before && (quick ? quick.before : await goes(cart, text, shelf))) {
    const open = await lastPrompt(chat.id, claimed.messages.at(-1)!.at)
    if (open?.key.startsWith("primos:doubt:")) return go(quick ?? cart, { body: open.body, choices: open.choices, asked: cartOf(chat).asked })
  }
  if (quick) return go(quick)
  if (cart.asked === "payment" && /^((vou |quero |prefiro )?(pagar|pago) |e )?(agora|ja|adiantado|online|pelo (link|site))( mesmo)?$/.test(simple(text))) {
    const now = (await shelf.ways(cart.type)).filter(m => m.ahead)
    delete cart.door
    if (now.length === 1) { cart.method = now[0].id; delete cart.tender; return go(cart) }
    if (now.length) return go(cart, payQuestion(now))
  }
  // "Pix", when it can be now or at the door.
  if (/^((no|em|pago no|pago em|vai ser|quero pagar no) )?(pix|cartao|(cartao de |no )?(credito|debito))$/.test(simple(text))) {
    const some = askedAbout(text, (await shelf.ways(cart.type)).filter(m => !(cart.door && m.ahead)))
    if (some.length > 1) return go(cart, payQuestion(some))
  }
  if (await goes(cart, text, shelf)) { delete cart.asked; return go(cart) }
  // "Repetir o último pedido" needs no model. In the middle of an order, "a mesma coisa" may be one more of the same.
  const wish = repeatAsk(text)
  if (wish && (wish.earlier || !cart.lines.length)) {
    const last = await lastOrder(chat)
    // What else they wrote is still an order.
    if (!last && wish.rest) return takeOrder(deps, config, { ...claimed, chat: { ...chat, cart: cart as unknown as Prisma.JsonObject } }, wish.rest)
    if (!last) return { do: "answer", body: words.nothingBefore, choices: [taps.menu], keepQuote: true }
    const brought = { ...last.cart, ...(cart.pin && cart.point ? { type: "Delivery" as const, point: cart.point, pin: cart.pin, address: undefined, area: undefined } : {}) }, told = words.repeated(last.day, last.gone)
    if (!wish.rest) return go(brought, undefined, told)
    const next = await takeOrder(deps, config, { ...claimed, chat: { ...chat, cart: brought as unknown as Prisma.JsonObject } }, wish.rest)
    return after(told, next.do === "answer" && next.cart === undefined ? { ...next, cart: brought, keepQuote: undefined } : next)
  }
  // "Só isso" ends the choosing. Read next to the conversation, it could order everything again.
  if (cart.lines.length && isDone(text)) return go(cart)
  const { products: selling, menu: { items: listed } } = await shelf.sale()
  /** What was being asked, or the summary, comes again after the answer to something else. */
  const goOn = async (body: string): Promise<Outcome | null> => {
    if (!cart.lines.length && !cart.before) return null
    if (!cart.before) return after(body, await go(cart))
    const open = await lastPrompt(chat.id, claimed.messages.at(-1)!.at)
    return open?.key.startsWith("primos:doubt:") ? go(cart, { body: open.body, choices: open.choices, asked: cartOf(chat).asked }, body) : null
  }
  // Asking what is available never applies an offer. Pricing still checks eligibility at checkout.
  if (!pin && asksOffers(text)) {
    const publicOffers = await announced(clock(deps.now()).day, "WhatsApp")
    const body = publicOffers.length || (await programsOn()).offers || selling.some(p => /promo/i.test(p.name))
      ? words.promotions(publicOffers.slice(0, 5).map(o => o.text)) : words.noPromo
    return await goOn(body) ?? { do: "answer", body, choices: [taps.menu, taps.human], keepQuote: true }
  }
  if (/^(?:me )?(?:faz|da|consegue|aplica) (?:um )?desconto(?: pra mim| para mim)?$/.test(simple(text))) return { do: "hand", reason: reasons.human, body: words.handoff }
  // There are none (owner, 2026-12-28), unless one is running in Promoções or has a name on the menu.
  if (/\bpromo\w*\b/i.test(normalize(text)) && !selling.some(p => /promo/i.test(p.name)) && !(await programsOn()).offers) {
    const rest = text.split(/\s*(?:[,.;\n?!]|\be\b)\s*/i).filter(part => part && !/promo/i.test(normalize(part)) && !isGreeting(part) && !isThanks(part)).join(", ")
    if (!rest || !/[a-z]{4}/i.test(rest)) return (pin ? null : await goOn(words.noPromo)) ?? { do: "answer", body: words.noPromo, choices: [taps.menu], ...pin ? { cart } : { keepQuote: true } }
    return after(words.noPromo, await takeOrder(deps, config, { ...claimed, chat: { ...chat, cart: cart as unknown as Prisma.JsonObject } }, rest))
  }
  if (cart.lines.length && !cart.before && asksChange(text) && (await shelf.ways(cart.type)).some(m => m.category === "cash")) return go(cart, undefined, words.bringsChange)
  // "Quanto ficou?", of what is already in the order.
  if (cart.lines.length && !cart.before && /^((e|entao|ai|ta|ok|blz|beleza)[ ,]+)*(quanto|qnto|qto|qual) (que )?(e |foi )?(fic(?:a|ou)|deu|da|vai dar|o total|o valor|ta dando|ta|esta)( o)?( (tudo|total|ao todo|o pedido|pedido|meu pedido|no total|junto|ate agora|ate aqui|por enquanto))*$/.test(simple(text).replace(/[?!. ]+$/, ""))) return go(cart, undefined, cart.type && cart.method ? undefined : await soFar(cart, shelf))
  const more = cart.lines.length && !cart.before ? addonAsk(text, cart.lines, listed) : null
  if (more) return after(words.addonPrice(more.product, more.addon, more.cents), await go(cart))
  const recipe = !pin && !cart.before ? recipeAsk(text, listed) : null
  if (recipe) return await goOn(words.recipe(recipe.name, recipe.parts)) ?? { do: "answer", body: words.recipe(recipe.name, recipe.parts) + " " + words.items, choices: [taps.menu], keepQuote: true }
  // Without a summary yet, there is no time to tell.
  if (cart.lines.length && !cart.before && aboutOrder(text) && /\b(tempo|demora\w*)\b/.test(simple(text))) return after(words.timeLater, await go(cart))
  // "Duas latas", with one in the order: the two in all, or two more.
  const again = cart.lines.length && !cart.before && !cart.asked && !deps.askAlways ? /^(\d{1,2}|dois|duas|tres|quatro|cinco|seis) (.+)$/.exec(flat(text)) : null
  if (again) {
    const count = numberOf(again[1])!, one = (name: string) => flat(name).replace(/ \d+ ?(cm|g|ml|l)$/, "").split(" ").map(w => w.replace(/s$/, "")).join(" "), same = cart.lines.filter(l => one(l.name) === one(again[2]))
    if (same.length === 1 && count > same[0].quantity) {
      const { menu } = await shelf.sale(), line = same[0], actual = line.quantity + count
      line.quantity = actual
      const review = { version: menu.version, checks: [{ kind: "quantity" as const, id: randomUUID(), productId: line.productId, name: line.name, expected: count, actual, split: false }] }
      return go({ ...cart, review, asked: "check" }, checkQuestion(review.checks[0]))
    }
  }
  const small = smallest(selling, text, cart.before)
  if (small) return after(words.smallest(small.name), await takeOrder(deps, config, { ...claimed, chat: { ...chat, cart: cart as unknown as Prisma.JsonObject } }, small.text))
  /** The answer to a side question. An order being put together goes on right after it. */
  const beside = async (body: string): Promise<Outcome> => after(body, await go(cart))
  const prices = async (named: ReturnType<typeof quoted>): Promise<Outcome> => {
    const link = await deps.menuLink()
    // What ran out may be in the draft too, and is dealt with when they go on.
    if (cart.lines.length && !cart.before && !named.some(n => n.out)) return beside(words.asked(named, link, true))
    return { do: "answer", body: words.asked(named, link), ...link ? {} : { choices: [taps.menu] }, ...pin ? { cart } : { keepQuote: true } }
  }
  const here = !pin && !cart.before && !deps.askAlways
  if (here && cart.lines.length && /^ate que horas (?:posso|da pra) (?:buscar|retirar)$/.test(simple(text))) return beside(words.openUntil(claimed.open.open ? claimed.open.until : null))
  if (here) {
    const asked = priceAsk(text, listed)
    if (asked) return prices(asked)
  }
  // "Quanto tá o x-tudo de picanha?", "quero um": the question says of what.
  if (here && !cart.lines.length) text = asksThenOrders(text, selling) ?? text
  // Read here when every word is understood. The model gets the rest.
  let d: (Decision & { said?: string }) | { failed: string; passing?: true } | null = null
  if (here && cart.type === "Delivery" && cart.asked === "address" && !cart.address && !cart.point) d = await plainAddress(text)
  if (!d && here && cart.lines.length) {
    const changed = change(cart, selling, text)
    // After a price, "mais um" may be of what they have just asked about. The prices of the summary itself are of the order.
    if (changed && !("lines" in changed && changed.loose && / · (a partir de )?R\$/.test(beforeSummary((await lastPrompt(chat.id, claimed.messages.at(-1)!.at))?.body ?? "")))) {
      if ("lines" in changed) return go({ ...cart, lines: changed.lines, last: changed.last, asked: undefined })
      const pick = { text, ...changed.doubt }
      return go({ ...cart, pick }, pickQuestion(pick))
    }
  }
  if (here && ![...placeAsks, "name", "choice", "sauces", "only", "target"].includes(cart.asked)) {
    const orderText = cart.lines.length ? text : preparedOrder(text, selling)
    d = plainOrder(orderText, selling, cart.lines.length > 0)
    // An order and its correction in the same breath.
    const both = !d && !cart.lines.length ? firstThenChange(orderText, selling) : null
    if (both) {
      const made = applyDecision(cart, both.first, both.said, await shelf.sale(), await shelf.ways(cart.type)), changed = made.answer && made.answer.asked !== "payment" ? null : change(made.cart, selling, both.rest)
      if (changed && "lines" in changed) return go({ ...made.cart, lines: changed.lines, last: changed.last, asked: undefined }, undefined, made.lead)
    }
    if (d) { text = d.said ?? orderText; delete d.said }
  }
  // "Isso", to the only thing they were asked about.
  if (!d && cart.before && (isYes(text) || isAck(text)) && !isThanks(text)) {
    const offered = (await lastPrompt(chat.id, claimed.messages.at(-1)!.at))?.choices.filter(c => c.id.startsWith("say:")) ?? [], one = offered.length === 1 ? selling.find(p => p.name === offered[0].id.slice(4)) : undefined
    if (one && cart.lines.some(l => l.productId === one.id)) { delete cart.before; delete cart.asked; return go(cart) }
    if (one) {
      const pie = pizzaOf(selling, selling.indexOf(one) + 1, cart.before)
      const off = plainlyOff(one, cart.before)
      text = one.name
      d = { intent: "order", edits: [pie ?? { op: "add", line: null, product: selling.indexOf(one) + 1, quantity: quantitySaid(cart.before), without: off, choices: one.groups.flatMap((g, i) => { const named = g.halves || (g.max ?? 1) > 1 ? [] : g.options.filter(o => !o.stockOut && (" " + flat(cart.before!) + " ").includes(" " + flat(o.label) + " ")); return named.length === 1 ? [{ group: i + 1, option: g.options.indexOf(named[0]) + 1, quantity: 1, half: "both" as const }] : [] }), extras: [], note: null }], type: null, address: null, payment: null, change: null, name: null, doubt: null, category: null }
    }
  }
  const history_ = !d, history = d ? [] : await recentTurns(chat, claimed.messages[0].id, deps.now())
  d ??= await interpret(deps, config, claimed, text, cart, history)
  if ("failed" in d) {
    // Nobody knows what it said. It may change the order, so an earlier summary no longer confirms.
    if (d.passing && !(await lastPrompt(chat.id, claimed.messages.at(-1)!.at))?.key.startsWith("primos:retry:")) return { do: "answer", body: words.again, choices: [taps.human], ...pin ? { cart } : {}, key: "retry:" + randomUUID() }
    return { do: "hand", reason: d.failed, body: words.trouble }
  }
  const lost = (body: string, choices?: Choice[]): Outcome => ({ do: "answer", body, choices, miss: true })
  const nothing = !d.edits.length && !d.type && !d.address && d.payment === null && d.change === null && !d.name && !d.doubt
  const why = forTeam(d, cart)
  if (why) return { do: "hand", reason: why.reason, body: why.body() }
  if (d.intent === "human") return { do: "hand", reason: reasons.human, body: words.handoff }
  if (d.intent === "discard" && cart.lines.length && d.edits.length && deps.second) return { do: "answer", body: words.edit, cart: { ...cart, asked: "line" }, miss: true, reread: true }
  // Nothing was ordered, and nothing in the words speaks of an order made elsewhere.
  if (d.intent === "discard" && !cart.lines.length && !/\b(cancel\w*|desist\w*|pedido|pedi)\b/.test(simple(text))) return { do: "answer", body: words.nothingNoted, choices: [taps.menu, taps.human], cart: null }
  if (d.intent === "discard") return cart.lines.length ? { do: "answer", body: words.discarded, cart: null } : { do: "hand", reason: reasons.cancel, body: words.handoff }
  if (fee && nothing) return (await tellFee(cart, ""))!
  // "Quanto custa a pizza?" may come back with a doubt about the size, but nobody ordered anything yet.
  if (d.intent === "menu" && !d.edits.length && (nothing || d.doubt?.about === "product")) {
    const named = quoted(text, listed)
    if (named.length) return prices(named)
  }
  if (nothing && pin) return go(cart)
  if (nothing && d.intent === "order" && !cart.asked && cart.lines.length === 1) {
    const line = cart.lines[0], flat = (s: string) => simple(s).replace(/[^a-z0-9]+/g, " ").trim()
    const repeated = flat(text).replace(/^(quero )?(um |uma |1 )?/, "").replace(/ como eu falei$/, "").replace(/ (pra |para )?retirar$/, "")
    const names = Object.keys(line.changes).filter(k => k.startsWith("-")).map(k => flat(k.slice(1)))
    if (line.quantity === 1 && repeated === flat(line.name) + (names.length ? " sem " + names.join(" e ") : "")) return go(cart)
  }
  // "A média", of the fries already in it, changes nothing.
  if (nothing && !cart.asked && cart.lines.length && spelled(text).replace(/[^a-z0-9]+/g, " ").trim().split(" ").every(w => courtesy.has(w) || /^(o|a|os|as|um|uma)$/.test(w) || cart.lines.some(l => [l.name, ...Object.entries(l.changes).filter(([k]) => !/^[-+#]/.test(k)).map(([, v]) => v)].some(n => flat(n).split(" ").includes(w))))) return go(cart)
  // About something they already got, and the model found no order in it. A person reads it, whatever way it was said.
  // The form may also take the whole complaint for a product that is not on the menu.
  const unmet = !d.edits.length && d.doubt?.about === "missing" && !!d.doubt.text && !d.doubt.products.length && arrived(text)
  if (((nothing && concerns(text, d.intent === "unrelated" && d.team === null)) || unmet) && !cart.lines.length && !question(text) && ["unrelated", "unclear", "status", "order"].includes(d.intent)) return { do: "hand", reason: reasons.complaint, body: words.handoff }
  if (nothing) {
    const until = claimed.open.open ? claimed.open.until : null
    if (d.intent === "hours") return cart.lines.length && !cart.before ? beside(words.openUntil(until)) : { do: "answer", body: words.open(until), keepQuote: true }
    if (d.intent === "status" && cart.lines.length && !cart.before) return beside(words.timeLater)
    if (d.intent === "status") return { do: "answer", body: words.noOrder, choices: [taps.menu, taps.human], miss: true }
    // "Dá pra trocar a maionese por catupiry?" is about their order, and the menu does not answer it.
    if (d.intent === "menu" && cart.lines.length && !cart.before && /\b(?:da pra|da para|tem como|pode|posso|consegue|conseguem) (?:me )?(?:troc|tir|coloc|bot|mud|por\b|vir sem|vir com)/.test(simple(text))) return { do: "answer", body: words.edit, cart: { ...cart, asked: "line" } }
    if (d.intent === "menu") { const url = await deps.menuLink(); return { do: "answer", ...await menuText(url, d.category), ...(url && await building(deps, true) ? { choices: [taps.build, taps.human] } : {}), keepQuote: true } }
    if (d.intent === "unrelated" && !cart.lines.length) return lost(words.onlyOrders, [taps.menu, taps.human])
    // Nothing of a whole sentence was understood, with nothing being put together.
    if (["order", "unclear"].includes(d.intent) && !cart.lines.length && !cart.asked && !cart.before && !cart.type && !cart.method && !pin && beyond(text, listed)) return { do: "hand", reason: notUnderstood, body: words.lost }
    // Nothing understood: the exact question again, never a generic sentence.
    const copy = structuredClone(cart), place = await resolvePlace(copy)
    const step = place && settling ? place : await db.$transaction(tx => nextStep(tx, chat, copy, deps.now(), place))
    // Any question nobody understood, under a whole order, is no request to change it.
    const only = d.intent === "unrelated" || (question(text) && !cart.asked) ? words.onlyThis + " " : ""
    // "Deixa assim": what was in doubt is given up, and the rest of the order goes on.
    if (cart.before && cart.lines.length && d.intent === "order") { delete cart.before; delete cart.asked; return go(cart) }
    // "Ele é grande?", under the summary: it is shown again, with nothing to change.
    return "body" in step ? lost(only + step.body, only && step.asked === "items" ? [taps.menu, taps.human] : step.choices) : only ? go(cart, undefined, only.trim()) : lost(words.line)
  }
  const products = await shelf.sale(), methods = await shelf.ways(cart.type)
  const { cart: next, answer, lead } = applyDecision(cart, d, [cart.before, text].filter(Boolean).join("\n"), products, methods, history.filter(t => t.from === "customer").map(t => t.text).join("\n"))
  // A second doubt about the same request keeps the first words: "uma pizza sem cebola", "média", and then the flavour.
  if (answer && !next.review && (d.doubt || answer.asked === "choice")) next.before = [cart.before, text].filter(Boolean).join("\n").slice(-500)
  else delete next.before
  // Read here, where every word and every number was understood: that each one is made in its own way is no doubt.
  if (!history_ && answer?.asked === "check" && next.review?.checks.every(c => c.kind === "quantity" && c.split && c.actual > c.expected)) { delete next.review; delete next.asked; delete next.form; return go(next, undefined, lead) }
  // Only what the model wrote. What was read here has nothing to compare.
  if (next.form && history_) next.form.of = signature(next.lines, products.products)
  else delete next.form
  return go(next, answer, lead)
}

/** What the items cost now, before offers and delivery. */
async function soFar(cart: LiveCart, shelf: Shelf) {
  const { products, menu } = await shelf.sale()
  try { return words.soFar(cart.lines.reduce((sum, l) => { const p = products.find(x => x.id === l.productId), price = p && priceOf(p, menu.items, l.changes); if (!price || price.from) throw new Error("open"); return sum + price.cents * l.quantity }, 0)) } catch { return undefined }
}
/** The fee of the address in the cart, once there is one. */
async function feeHere(cart: LiveCart) {
  if (cart.type !== "Delivery" || !(cart.address || cart.pin) || cart.asked === "where") return null
  const place = areaAt(await deliveryPlan(), { areas: {} }, cart.point ?? null)
  if ("area" in place && !cart.address?.street) return words.feeAt(place.area.feeCents)
  return "area" in place ? words.fee(place.area.feeCents, cart.address?.street ? " em " + [cart.address.street, cart.address.number].filter(Boolean).join(", ") : "") : null
}
/** What the delivery costs, as far as it can be told. Null when an address was written, and has to be read first. */
async function tellFee(cart: LiveCart, place: string): Promise<Outcome | null> {
  const plan = await deliveryPlan()
  if (!plan.version) return { do: "hand", reason: "Entrega sem áreas configuradas", body: words.handoff }
  const { from, to } = feeSpan(plan), named = areaNamed(plan, place), body = named ? words.fee(named.feeCents, " para " + named.name) : from === to ? words.fee(from) : null
  if (body) return { do: "answer", body, keepQuote: true }
  if (/\d/.test(place)) return null
  const here = place ? null : await feeHere(cart)
  if (here) return { do: "answer", body: here, keepQuote: true }
  if (cart.type === "Pickup") return { do: "answer", body: words.fees(from, to), choices: [{ ...taps.delivery, title: "Quero entrega" }], cart: { ...cart, fee: true }, keepQuote: true }
  return { do: "answer", body: words.fees(from, to) + " " + words.feeWhere, cart: { ...cart, fee: true, asked: "address" }, keepQuote: true }
}

/** What a button means. One from an older message still says what it says, and what no longer exists is asked again. */
async function tap(cart: LiveCart, choice: string, shelf: Shelf) {
  const [kind, value] = [choice.slice(0, choice.indexOf(":")), choice.slice(choice.indexOf(":") + 1)]
  if (kind === "type" && (value === "Delivery" || value === "Pickup")) goesBy(cart, value)
  else if (kind === "pay" && value === "door") { cart.door = true; delete cart.method; delete cart.tender }
  else if (kind === "pay") {
    const method = (await shelf.ways(cart.type)).find(m => m.id === value)
    if (method) { cart.method = method.id; if (method.category !== "cash") delete cart.tender }
  } else if (kind === "change" && value === "exact") cart.tender = "exact"
  else if (["near", "elsewhere", "here", "written"].includes(kind) && cart.pin && value === pinKey(cart)) aboutPin(cart, kind)
  else if (kind === "other") { delete cart.method; delete cart.tender; delete cart.door }
}

/** What they said about the location they sent, only while it is still in question. */
function aboutPin(cart: LiveCart, said: string) {
  if (said === "near" && !cart.address?.street) cart.address = nearAddress(cart) ?? cart.address
  else if (said === "elsewhere" && !cart.address?.street) cart.near = null
  // The address belonged to another place, so it is asked for again.
  else if (said === "here" && cart.asked === "where") { delete cart.address; cart.pin = "sure" }
  else if (said === "written" && cart.asked === "where") dropPoint(cart)
}

/** "Retirada" and "no pix, troco pra 50", with nothing else in the message. Writes them in the cart, and says whether they were. */
async function goes(cart: LiveCart, text: string, shelf: Shelf) {
  const how = howItGoes(text)
  if (!how) return false
  const next = structuredClone(cart)
  if (how.type) goesBy(next, how.type)
  if (how.pays) {
    const paid = paidWith(text, (await shelf.ways(next.type)).filter(m => !(cart.door && m.ahead)))
    if (!paid) return false
    next.method = paid.method.id
    if (paid.method.category !== "cash") delete next.tender
    else if (paid.tender !== undefined) next.tender = paid.tender
  } else if (how.exact) {
    if (cart.asked !== "change") return false
    next.tender = "exact"
  }
  Object.assign(cart, next)
  for (const key of Object.keys(cart) as (keyof LiveCart)[]) if (!(key in next)) delete cart[key]
  return true
}

/** Short answers to the question just asked, exact enough to need no model. */
async function local(cart: LiveCart, text: string, shelf: Shelf): Promise<LiveCart | null> {
  const phrase = simple(text), methods = (await shelf.ways(cart.type)).filter(m => !(cart.door && m.ahead))
  // One of the options just shown, by its name.
  if (cart.asked === "choice" && !cart.before) for (const line of cart.lines) {
    const item = (await shelf.sale()).products.find(p => p.id === line.productId), group = item?.groups.find(g => !g.halves && (g.max ?? 1) === 1 && (g.min ?? 1) > 0 && !g.defaultLabel && !line.changes[g.label])
    const option = group?.options.filter(o => !o.stockOut && flat(o.label) === flat(text))
    if (group && option?.length === 1) return { ...cart, asked: undefined, lines: cart.lines.map(l => l === line ? { ...l, changes: { ...l.changes, [group.label]: option[0].label } } : l) }
    if (group) break
  }
  if (/^((e |vai ser |quero )?(para |pra )?(retirar|retirada|buscar|levar)|(vou )?(retirar|buscar)( ai)?)$/.test(phrase)) { const next = { ...cart }; goesBy(next, "Pickup"); delete next.asked; return next }
  if (/^(e |vai ser |quero )?(para |pra )?(entrega|entregar|delivery)$/.test(phrase)) { const next = { ...cart }; goesBy(next, "Delivery"); delete next.asked; return next }
  if (cart.asked === "payment" && methods.some(m => m.ahead) && /^((vou |quero |prefiro )?(pagar|pago) |e |so )*(na (entrega|retirada|hora|porta|loja)|ao receber|no (local|balcao)|ai|quando (chegar|receber|entregar(em)?|retirar|buscar)( ai)?)$/.test(phrase)) return { ...cart, door: true, method: undefined, tender: undefined, asked: undefined }
  const method = methods.filter(m => [m.name, m.label].some(name => simple(name) === phrase.replace(/^(no |em |pago no |pago em |vai ser |cartao de |no cartao de )/, "")))
  if (!method.length && !methods.some(m => m.ahead && ["pix", "cartao", "credito", "debito"].includes(phrase))) method.push(...methods.filter(m => simple(m.base) === phrase))
  if (method.length === 1) { const next = { ...cart, method: method[0].id, asked: undefined }; if (method[0].category !== "cash") delete next.tender; return next }
  if (cart.asked === "change" && /^(para |pra |com |troco (para |pra )?|uma (nota )?de |r\$ ?)*(\d{1,4}([.,]\d{1,2})?( reais)?|exato|certinho|sem troco|nao( precisa)?)$/.test(phrase)) {
    const tender = phrase === "nao" || phrase === "nao precisa" ? "exact" as const : tenderOf(phrase)
    return tender === null ? null : { ...cart, tender, asked: undefined }
  }
  const about = (said: string) => { const next = structuredClone(cart); aboutPin(next, said); delete next.asked; return next }
  if (cart.asked === "near" && !question(text)) {
    const number = /^(?:(?:sim|isso|e|s)(?: mesmo)?[ ,]+)?(?:(?:numero|n|nº|no) ?)?(\d{1,6}[a-z]?|s\/n|sem numero)$/.exec(phrase)?.[1]
    if (number) return { ...cart, address: nearAddress(cart, /\d/.test(number) ? number.toUpperCase() : "S/N"), asked: undefined }
    if (((isAck(text) || isYes(text)) && !isThanks(text)) || /^((sim|isso)[ ,]+)?(e )?(ness[ae]|ess[ae])( rua)?( mesm[ao])?$/.test(phrase) || phrase === "e") return about("near")
    if (/^(nao[ ,]*)?((nao )?e )?(outra( rua)?|nessa nao|essa nao)?$/.test(phrase)) return about("elsewhere")
  }
  if (cart.asked === "where") {
    if (/^((e|entrega|entregar|pode ser|pode entregar) )?(na |a )?(minha )?localizacao( que (eu )?mandei)?$/.test(phrase)) return about("here")
    if (/^((e|entrega|entregar|pode ser|pode entregar) )?(no |o )?(meu )?endereco( (escrito|que (eu )?(escrevi|mandei|passei)))?$/.test(phrase)) return about("written")
  }
  if (cart.asked === "sauces" && cart.sauces) {
    const kind = /\b(nenhum|todos|os dois|as duas|ambos|tudo|nada)\b/.test(phrase) ? "all" : /\b(cru|crua|tomate|cebola|pimentao|vinagrete)\b/.test(phrase) ? "raw" : /\b(prontos?|ketchup|catchup|katchup|mostarda|maionese)\b/.test(phrase) ? "bottled" : null
    if (kind) {
      const { products } = await shelf.sale(), next: LiveCart = { ...cart, asked: undefined, lines: cart.lines.map(l => { const product = cart.sauces!.includes(l.id) ? products.find(p => p.id === l.productId) : undefined; return product ? { ...l, changes: { ...l.changes, ...Object.fromEntries(saucesOf(product, kind).map(name => ["-" + name, "remove"])) } } : l }) }
      delete next.sauces; delete next.before
      return next
    }
  }
  if (cart.asked === "only" && cart.only) {
    const { line, remove } = cart.only, all = /^(e |pode ser |quero |o )*(complet[oa]|com tudo|normal|tudo)( mesmo)?$/.test(phrase)
    if (all || /^(e |pode ser |quero )*(so|somente|apenas|sem acompanhamentos?|sem nada|puro)\b/.test(phrase)) {
      const next = { ...cart, asked: undefined, lines: all ? cart.lines : cart.lines.map(l => l.id === line ? { ...l, changes: { ...l.changes, ...Object.fromEntries(remove.map(name => ["-" + name, "remove"])) } } : l) }
      delete next.only
      return next
    }
  }
  // "Completo", after being told that it goes with only what they named.
  if (/^(e |pode ser |quero |faz )*(o )?(complet[oa]|com tudo)( mesmo)?$/.test(phrase)) {
    const few = cart.lines.filter(l => Object.keys(l.changes).filter(k => k.startsWith("-")).length > 2)
    if (few.length === 1) return { ...cart, asked: undefined, lines: cart.lines.map(l => l === few[0] ? { ...l, changes: Object.fromEntries(Object.entries(l.changes).filter(([k]) => !k.startsWith("-"))) } : l) }
  }
  // "Tira o refri", with only one thing it can be.
  if (cart.lines.length) {
    const gone = onlyTakesOff(cart.lines, (await shelf.sale()).products, text)
    if (gone) return { ...cart, asked: undefined, lines: gone.set ? cart.lines.map(l => l.id === gone.line ? { ...l, changes: { ...Object.fromEntries(Object.entries(l.changes).filter(([key]) => !gone.drop?.includes(key))), ...gone.set } } : l) : cart.lines.filter(l => l.id !== gone.line) }
  }
  if (cart.asked === "number" && cart.address && /^((numero|n|nº|no) ?)?(\d{1,6}[a-z]?|s\/?n|sem numero)$/.test(phrase)) {
    const number = /\d+[a-z]?/.exec(phrase)?.[0].toUpperCase() ?? "S/N"
    return { ...cart, address: { ...cart.address, number }, asked: undefined }
  }
  if (cart.asked === "name" && /^[\p{L} .'-]{2,40}$/u.test(text.trim()) && text.trim().split(/\s+/).length <= 4) return { ...cart, name: text.trim().replace(/^(é |e |sou |meu nome é |pode ser )/i, ""), asked: undefined }
  return null
}

async function menuText(link: string | null, category: number | string | null): Promise<{ body: string; choices?: Choice[] }> {
  if (link) return { body: words.store(link) }
  const { menu, products, categories } = await db.$transaction(tx => sale(tx)), name = typeof category === "string" ? categories.find(c => c === category) : category === null ? undefined : categories[category - 1]
  if (!name) return { body: words.menu(categories.map(c => ({ name: c, items: products.filter(p => p.category === c).map(p => p.name) }))), choices: taps.category(categories) }
  return { choices: [{ ...taps.menu, title: "Ver outras opções" }], body: words.prices(name, products.filter(p => p.category === name && available(p, menu.items)).slice(0, 25).map(item => priceOf(item, menu.items))) }
}

const explained = (error: unknown) => error instanceof MenuInvalid || error instanceof CrmError || error instanceof PaymentError || error instanceof DeliveryError
class Changed extends Error {}

/** Shows the order with its own buttons. The ones of any earlier summary stop confirming in the same transaction. */
export async function offer(tx: Tx, config: Pick<LiveConfig, "mode">, chat: WaChat, cart: LiveCart, priced: Priced, now: number, lead = "") {
  await voidQuotes(tx, chat.id)
  const quote = await tx.waQuote.create({ data: { id: priced.order.id, chatId: chat.id, cart: { ...cart, kept: undefined, last: undefined, was: undefined, alone: undefined, form: undefined } as unknown as Prisma.InputJsonValue, summary: priced.summary, totalCents: priced.totalCents,
    expiresAt: new Date(now + quoteLife), createdAt: new Date(now) } })
  await say(tx, config, chat, { kind: "agent", key: "quote:" + quote.id, hold: cart.alone, choices: taps.confirm(quote.id, !!priced.ahead), body: (lead ? lead + "\n\n" : "") + words.review(priced.summary) }, now)
}

/** The order and the message with its number are saved together. Neither exists without the other. */
async function confirm(tx: Tx, config: LiveConfig, chat: WaChat, quoteId: string, now: number): Promise<{ number: string } | "paying" | null> {
  const quote = await tx.waQuote.findFirst({ where: { chatId: chat.id, id: quoteId }, include: { order: { select: { number: true, status: true, canceledAt: true } } } })
  // Sent again after the order was made: the same number, and never a second order.
  if (quote?.order) { await say(tx, config, chat, { kind: "agent", body: words.status(quote.order.number, quote.order.canceledAt ? "foi cancelado" : quote.order.status === "new" ? "já está confirmado" : states[quote.order.status]), choices: [taps.human] }, now); return null }
  const cart = structuredClone(quote?.state === "open" ? quote.cart as unknown as LiveCart : cartOf(chat))
  const gone = await dropOut(tx, cart), step = await nextStep(tx, chat, cart, now)
  await tx.waChat.update({ where: { id: chat.id }, data: { cart: { ...cart, asked: "body" in step ? step.asked : undefined } as unknown as Prisma.InputJsonValue } })
  if ("body" in step) {
    await voidQuotes(tx, chat.id)
    if (step.hand) await pauseChat(tx, config, chat, step.hand, step.body, now)
    else await say(tx, config, chat, { kind: "agent", body: (quote ? words.repriced : words.noQuote) + " " + (gone ? gone + "\n\n" : "") + step.body, choices: step.choices }, now)
    return null
  }
  const current = quote?.state === "open" && +quote.expiresAt > now
  if (!current || step.summary !== quote.summary || step.totalCents !== quote.totalCents) {
    await offer(tx, config, chat, cart, step, now, (current ? words.repriced : words.old) + (gone ? "\n" + gone : ""))
    return null
  }
  // The money first. The order is made when the provider says it arrived, by the same rules as the online store.
  // Whatever is still open in the store was this same order.
  await revokeSessions(tx, chat.id, now)
  if (step.ahead) { await startPaying(tx, chat, quote.id, step.ahead, now); return "paying" }
  const saved = await createOrder(tx, { ...step.order, id: quote.id }, agentActor, false, undefined, undefined, null, step.agreed)
  if (Math.round(saved.total * 100) !== quote.totalCents) throw new Changed()
  await tx.waQuote.update({ where: { id: quote.id }, data: { state: "used", orderId: saved.id } })
  await tx.waChat.update({ where: { id: chat.id }, data: { cart: Prisma.DbNull } })
  await note(tx, chat.id, agentActor.actor, "Registrou o pedido #" + saved.number)
  await say(tx, config, chat, { kind: "order", key: "order:" + quote.id, choices: [taps.human], body: words.ordered(saved.number, quote.totalCents, step.when, !!step.order.delivery, step.pay) }, now)
  return { number: saved.number }
}

const open_: Partial<Record<Asked, string>> = { items: "os itens", type: "entrega ou retirada", address: "o endereço", number: "o número da casa", district: "o bairro", pin: "a localização", near: "a rua", where: "o lugar da entrega", only: "os acompanhamentos", sauces: "quais molhos tirar",
  payment: "a forma de pagamento", change: "o troco", name: "o nome", choice: "uma opção do item", line: "qual item mudar", target: "qual item mudar", check: "um detalhe do item" }
/** Whoever takes over reads at once what was still in question, beside the draft. The words of the customer stay in the chat. */
async function leaveOpen(tx: Tx, chatId: number, cart: LiveCart, messages: WaMessage[]) {
  const check = cart.review?.checks[0], asked = check ? check.name + " (" + (check.kind === "quantity" ? "quantidade" : check.kind === "flavour" ? "sabor" : check.label.toLowerCase()) + ")" : cart.asked && open_[cart.asked]
  const before = cart.pick?.text ?? cart.before, parts = [asked && "Em aberto: " + asked, before && "Pedido antes da pergunta: “" + before.replace(/\s+/g, " ").slice(0, 120) + "”", cart.lines.length && messages.length > 1 && messages.length + " mensagens lidas juntas"].filter(Boolean)
  if (asked || before) await note(tx, chatId, "Atendente virtual", parts.join(" · "))
}

/** Writes the outcome, unless the chat changed while it was being worked out. */
async function finish(deps: Deps, { chat: before, lease, messages, heard }: Claim, outcome: Outcome) {
  const config = await deps.read(), now = deps.now()
  return db.$transaction(async tx => {
    // Held until the end, so a stop asked for now waits for this answer and then drops it.
    const stopped = await readStopped(tx)
    const chat = await lockChat(tx, before.id)
    // Another message, a pause, somebody of the team, the emergency stop or the switch in Gestão. All of them win.
    if (!chat || chat.leaseId !== lease) return "dropped"
    const free = { leaseId: null, leaseUntil: null }
    if (chat.version !== before.version || chat.state !== "agent" || chat.withdrawnAt || stopped || !config || (config.phones && !config.phones.has(chat.phone))) {
      await tx.waChat.update({ where: { id: chat.id }, data: free })
      return "dropped"
    }
    await tx.waMessage.updateMany({ where: { id: { in: messages.map(m => m.id) } }, data: { handledAt: new Date(now) } })
    const set = (data: Prisma.WaChatUpdateInput) => tx.waChat.update({ where: { id: chat.id }, data: { ...data, ...free, version: { increment: 1 } } })
    const json = (cart: LiveCart | null) => cart ? cart as unknown as Prisma.InputJsonValue : Prisma.DbNull
    const answered = await tx.waOutbound.count({ where: { chatId: chat.id, kind: "agent", createdAt: { gt: new Date(now - 60 * minute) } } })
    if (outcome.do !== "silent" && outcome.do !== "confirm" && answered >= hourly.answers) { await pauseChat(tx, config, chat, "Conversa longa demais para o atendente", words.trouble, now); return "handed" }
    if ("consent" in outcome && outcome.consent) { await tx.waChat.update({ where: { id: chat.id }, data: { consentAt: new Date(now) } }); await note(tx, chat.id, "Cliente", "Autorizou o uso de IA") }
    // The money may have arrived a moment ago. Then the order goes on, and nothing is changed.
    if ("unpay" in outcome && outcome.unpay && !await cancelPaying(tx, outcome.unpay, now)) { await set({}); return "silent" }
    // This already goes on from what came back from the store. After an answer to something else, the next question still comes.
    if (outcome.do !== "answer" && outcome.do !== "silent") await wentOn(tx, chat.id)
    const write = async () => { switch (outcome.do) {
      case "silent": await set({}); return "silent"
      case "confirm": {
        const result = await confirm(tx, config, chat, outcome.quoteId, now)
        await set({ misses: 0 })
        return result === "paying" ? "paying" : result ? "ordered" : "answered"
      }
      case "invite": {
        const { id, token } = await openSession(tx, chat.id, cartOf(chat).lines, now)
        await set({ misses: 0 })
        // Any summary already shown goes on confirming what it shows, until the items come back.
        await say(tx, config, chat, { kind: "agent", key: marks.invite + id, body: words.invite(inviteUrl(outcome.origin)), sealed: sealLink(token) }, now)
        return "answered"
      }
      case "hand":
        if (outcome.cart) await set({ cart: json(outcome.cart) })
        await pauseChat(tx, config, chat, outcome.reason, outcome.body, now)
        await leaveOpen(tx, chat.id, outcome.cart ?? cartOf(chat), messages)
        return "handed"
      case "answer": {
        const misses = outcome.miss ? chat.misses + 1 : 0
        // A third answer that leads nowhere helps nobody.
        if (misses >= patience) { await pauseChat(tx, config, chat, "O atendente não entendeu o cliente", words.lost, now); await leaveOpen(tx, chat.id, cartOf(chat), messages); return "handed" }
        if (!outcome.keepQuote || outcome.cart !== undefined) await voidQuotes(tx, chat.id)
        await set({ misses, ...(outcome.cart !== undefined ? { cart: json(outcome.cart) } : {}) })
        await say(tx, config, chat, { kind: "agent", body: outcome.body, choices: outcome.choices, key: outcome.key }, now)
        return "answered"
      }
      case "order": {
        const { cart, place, answer } = outcome
        await voidQuotes(tx, chat.id)
        const lead = [outcome.lead, await dropOut(tx, cart)].filter(Boolean).join("\n") || undefined
        const step = answer ?? await nextStep(tx, chat, cart, now, place)
        const { products } = await sale(tx), old = cartOf(chat), moved = old.lines.length > 0 && signature(cart.lines, products) !== signature(old.lines, products)
        // What it was, so whoever approves the answer sees at once what the last message changed.
        if (moved) cart.was = old.lines
        if (!("body" in step)) {
          delete cart.asked
          await set({ cart: json(cart), misses: 0 })
          await offer(tx, config, chat, cart, step, now, lead)
          return "answered"
        }
        const asked = cartOf(chat).asked, same = !!step.asked && step.asked === asked && !moved && JSON.stringify({ ...cart, asked: 0, was: 0, form: 0 }) === JSON.stringify({ ...cartOf(chat), asked: 0, was: 0, form: 0 })
        // Something was told before the question, so the message was understood.
        const misses = same && !lead ? chat.misses + 1 : 0
        cart.asked = step.asked
        await set({ cart: json(cart), misses })
        if (step.hand || misses >= patience) { await pauseChat(tx, config, chat, step.hand ?? "O atendente não entendeu o cliente", step.hand ? step.body : words.lost, now); await leaveOpen(tx, chat.id, cart, messages); return "handed" }
        const key = cart.review ? "check:" + cart.review.checks[0].id + ":" + randomUUID() : cart.before && answer && (answer.asked === "choice" || answer.body === words.quantity) ? "doubt:" + randomUUID() : undefined
        // The same question again, after a change: what is in the order now is shown first, so nobody wonders whether it was read.
        const noted = moved && !answer && !lead && !!step.asked && step.asked === asked && cart.lines.length > 0 && cart.lines.length <= 6
        await say(tx, config, chat, { kind: "agent", key, body: (lead ? lead + "\n\n" : noted ? words.noted(cart.lines.map(l => brief(l, products))) + "\n\n" : "") + step.body, choices: step.choices }, now)
        return "answered"
      }
    } }
    const result = await write()
    await noteRead(tx, chat, messages.map(m => m.id))
    await noteTurn(tx, chat, messages[0]?.id, heard, result)
    return result
  }, { timeout: 20_000, maxWait: 15_000 })
}

/** One answer for one chat. Safe to run in several processes at once, and to be cut at any point. */
export async function turn(chatId: number, deps: Deps, settle?: number) {
  const config = await deps.read()
  if (!config || (await db.waState.findUniqueOrThrow({ where: { id: 1 } })).stopped) return "off"
  await readyLoad()
  const claimed = await claim(chatId, config, deps.now(), settle)
  if (!claimed) return "none"
  return conclude(deps, claimed, async () => offering(deps, claimed, await readTwice(deps, config, claimed, await decide(deps, config, claimed))))
}
/** Works the answer out and writes it, or leaves the chat for the team. */
async function conclude(deps: Deps, claimed: Claim, work: () => Promise<Outcome>) {
  let result
  try {
    try { result = await finish(deps, claimed, await work()) } catch (error) {
      if (!explained(error) && !(error instanceof Changed)) throw error
      // The order was refused by its own rules after the summary was priced. Nothing was saved.
      result = await finish(deps, claimed, { do: "hand", reason: "Pedido recusado: " + (error instanceof Changed ? "o total mudou" : (error as Error).message).slice(0, 150), body: words.trouble })
    }
  } catch (error) {
    console.error("WhatsApp:", error instanceof Error ? error.name : "erro")
    // The team gets the chat, instead of a customer without an answer. If not even that can be saved, the lease ends by itself.
    result = await finish(deps, claimed, { do: "hand", reason: "Falha ao responder", body: words.trouble }).catch(() => "failed" as const)
  }
  // Asks for the code, or withdraws one given up, without waiting for the next round.
  if (result === "paying" || result === "answered") pixSoon()
  if (result !== "dropped" && result !== "failed") ordersChanged()
  return result
}

/**
 * Goes on by itself after the items came back from the store (owner decision, 2026-12-31): the next question, or the summary.
 * No message of the customer starts it and none is invented, so the time to answer them stays as it was. What they chose is
 * not read by any model.
 */
export async function goOn(deps: Deps) {
  const config = await deps.read()
  if (!config || (await db.waState.findUniqueOrThrow({ where: { id: 1 } })).stopped) return false
  let changed = false
  for (const chatId of await returnedChats(config.account, deps.now())) {
    if (deps.signal.aborted) break
    await readyLoad()
    const now = deps.now(), lease = randomUUID(), claimed = await db.$transaction(async (tx): Promise<Claim | null> => {
      const chat = await lockChat(tx, chatId)
      // Asked again with the chat held: a message, a person or another process may have come first.
      if (!chat || chat.state !== "agent" || chat.withdrawnAt || (chat.leaseUntil && +chat.leaseUntil >= now) || (config.phones && !config.phones.has(chat.phone))
        || await tx.waMessage.count({ where: { chatId, handledAt: null, origin: "customer" } }) || !await tx.waStoreSession.count({ where: { chatId, continueAt: { not: null } } })) return null
      return { chat: await tx.waChat.update({ where: { id: chatId }, data: { leaseId: lease, leaseUntil: new Date(now + leaseMs) } }), lease, messages: [], text: "", open: await openNow(tx, now), order: null, shelf: shelf(), heard: nothingHeard() }
    })
    if (!claimed) continue
    const cart = structuredClone(cartOf(claimed.chat))
    await conclude(deps, claimed, async () => ({ do: "order", cart, place: await resolvePlace(cart) }))
    changed = true
  }
  return changed
}

/** Only of the account in use: after a change of number, the old chats have nobody to be answered from. */
export async function waitingChats(account: string, now: number, settle?: number) {
  const pending = { handledAt: null, origin: "customer" }
  const chats = await db.waChat.findMany({
    where: { account, state: "agent", withdrawnAt: null, OR: [{ leaseUntil: null }, { leaseUntil: { lt: new Date(now) } }], messages: { some: pending } },
    orderBy: [{ inboundAt: "asc" }, { id: "asc" }], take: 20,
    select: { id: true, cart: true, messages: { where: pending, orderBy: { id: "desc" }, take: 1, select: { createdAt: true, body: true, kind: true, choice: true } } },
  })
  return chats.flatMap(({ id, cart, messages: [last] }) => last && +last.createdAt + (settle ?? pauseMs(last, cartOf({ cart }))) <= now ? [id] : [])
}
