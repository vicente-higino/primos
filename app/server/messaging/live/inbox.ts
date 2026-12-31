import { randomUUID } from "node:crypto"
import { Prisma, type WaChat } from "../../../generated/prisma/client.ts"
import { aiWithdrawal } from "../../../src/guide.ts"
import { normalize } from "../../../src/search.ts"
import { returnHours, rewriteLimit, seriousReasons, type WhatsappCommand } from "../../../src/whatsapp/model.ts"
import { db } from "../../db.ts"
import { InputError } from "../../http/context.ts"
import type { Tx } from "../../stock.ts"
import { renewal, risk, takeover } from "../ai/recovery.ts"
import type { LiveConfig } from "./config.ts"
import { messageKey, type LiveEvent, type LiveMessage } from "./events.ts"
import { cancelPaying, endPaying, payingOf } from "./payments.ts"
import { noticeOf, stillTrue } from "./orderNotices.ts"
import { isThanks } from "./speech.ts"
import { hideLinks, inviteId, invitesOpen, ordersOf, revokeSessions } from "./storeSession.ts"
import { aboutCancel, aboutDelivery, aboutHealth, aboutPaid, asksForPerson, asksWhoAnswers, receiptOnlyAsked, someoneElse, undenied } from "./subjects.ts"
import { marks, words, type Choice } from "./words.ts"

const minute = 60_000
/** Free text is allowed for this long after the customer's last message. A few minutes are kept in hand. */
export const windowMs = 24 * 60 * minute - 5 * minute
/** An answer to something said longer ago than this is for a person to give. */
export const lateAfter = 10 * minute
export const reasons = {
  late: "Mensagem recebida com atraso", human: "Cliente pediu atendimento humano", allergy: "Alergia ou restrição alimentar",
  withdrawn: aiWithdrawal, renewed: renewal, takeover, refused: "Cliente não autorizou o uso de IA",
  cancel: "Cancelamento ou reembolso", payment: "Cliente falou de um pagamento", complaint: "Reclamação", file: "Cliente enviou um arquivo", stopped: "Atendente parado pela equipe", unapproved: "Resposta não aprovada a tempo",
} as const

/**
 * How much a reason matters to whoever serves the customer. Who has the chat is `state` and `assignee`: `reason` is why a
 * person was needed, so taking a chat never erases it, and a lesser one never takes the place of an allergy.
 */
const weight = (reason: string) => reason === reasons.withdrawn ? 4 : reason === reasons.allergy ? 3 : seriousReasons.includes(reason) ? 2 : !reason || reason === takeover || reason === corrected ? 0 : 1
export const corrected = "Pedido corrigido pela equipe"

export async function lockChat(tx: Tx, id: number) {
  await tx.$queryRaw`SELECT id FROM "WaChat" WHERE id = ${id} FOR UPDATE`
  return tx.waChat.findUnique({ where: { id } })
}
/** Taken before any chat. The emergency stop waits for whoever holds it, and nobody starts anything after it. */
export async function readStopped(tx: Tx) {
  const [state] = await tx.$queryRaw<{ stopped: boolean }[]>`SELECT stopped FROM "WaState" WHERE id = 1 FOR SHARE`
  return state.stopped
}
export const note = (tx: Tx, chatId: number, actor: string, action: string) => tx.waAudit.create({ data: { chatId, actor, action } })

/** What certainly left for the customer. One without an answer from the provider may never have arrived. */
export const left = { in: ["accepted", "held", "sent", "delivered", "read"] }
/** What the agent wrote and has not left yet. Order numbers and the team's own answers always go. */
const dropAnswers = (tx: Tx, chatId: number) => tx.waOutbound.updateMany({ where: { chatId, kind: "agent", state: { in: ["queued", "approval"] }, attempts: 0 }, data: { state: "canceled", due: null } })
export const voidQuotes = (tx: Tx, chatId: number) => tx.waQuote.updateMany({ where: { chatId, state: "open" }, data: { state: "void" } })

type Said = { kind: "agent" | "order" | "handoff" | "staff" | "notice" | "payment"; body: string; choices?: Choice[]; key?: string; actor?: string; /** Waits for a person to approve it, whatever the mode. */ hold?: boolean; /** Secret of the link in it, already encrypted. */ sealed?: string }
/**
 * Writes what will be sent, in the caller's transaction. Nothing contacts the provider here. A newer answer of the agent
 * replaces one still waiting, so a slow connection never delivers two at once.
 */
export async function say(tx: Tx, config: Pick<LiveConfig, "mode">, chat: Pick<WaChat, "id" | "inboundAt">, { kind, body, choices, key = randomUUID(), actor = "", hold = false, sealed }: Said, now = Date.now()) {
  const window = +(chat.inboundAt ?? 0) + windowMs, held = (config.mode === "review" || hold) && kind === "agent"
  if (kind === "agent") {
    const replaced = (await dropAnswers(tx, chat.id)).count > 0
    // Approving takes a person, so the customer waits for one. An answer that only replaces another keeps the first moment.
    if (held) await tx.waChat.updateMany({ where: { id: chat.id, ...(replaced ? { waitingSince: null } : {}) }, data: { waitingSince: new Date(now) } })
    else if (replaced) await tx.waChat.updateMany({ where: { id: chat.id, state: "agent" }, data: { waitingSince: null } })
  }
  const life = { agent: held ? 15 : 5, handoff: 15, notice: 15, payment: 15, staff: 60, order: 24 * 60 }[kind] * minute
  return tx.waOutbound.create({ data: { chatId: chat.id, key: "primos:" + key, kind, body: body.slice(0, 4000), actor, ...(sealed ? { sealed } : {}), ...(choices?.length ? { choices } : {}),
    state: held ? "approval" : "queued", due: held ? null : new Date(now), expiresAt: new Date(Math.min(window, now + life)), createdAt: new Date(now) } })
}

/** Buttons that mean the same whatever is written above them. The others point at a summary, a reading or a place told in the text. */
const plainTap = /^(human$|(menu|build|type|change|pay|say):)/
/** Whether whoever approves an answer may write it another way. What the customer agrees to, and who they are talking to, stay as the server wrote them. */
export const mayRewrite = ({ kind, key, body, choices }: { kind: string; key: string; body: string; choices: Prisma.JsonValue }) => kind === "agent" && !key.startsWith("primos:quote:") && !key.startsWith("primos:" + marks.invite) && !key.startsWith("primos:" + marks.consent)
  && !body.includes(words.notice) && ((choices ?? []) as Choice[]).every(c => plainTap.test(c.id))
/** The prices in a text, in cents. "R$ 5", "5,00" and "5 reais" are the same one. */
const prices = (text: string) => [...text.matchAll(/(R\$\s*)?(?<![\d.,])(\d[\d.]*)(?:,(\d{1,2}))?(?!\d)(\s*(?:reais|real|conto|contos|pila|pilas)\b)?/gi)]
  .flatMap(([, sign, whole, cents = "", said]) => sign || said || cents.length === 2 ? [Number(whole.replace(/\D/g, "")) * 100 + Number(cents.padEnd(2, "0"))] : [])

/** Stops the agent in this chat and leaves it for the team. Keeps the cart, so nobody has to ask everything again. */
export async function pauseChat(tx: Tx, config: Pick<LiveConfig, "mode">, chat: WaChat, reason: string, message?: string, now = Date.now()) {
  await dropAnswers(tx, chat.id)
  await voidQuotes(tx, chat.id)
  const paying = await endPaying(tx, chat.id)
  await tx.waChat.update({ where: { id: chat.id }, data: { state: chat.state === "human" ? "human" : "waiting", reason: weight(chat.reason) > weight(reason) ? chat.reason : reason, version: { increment: 1 }, misses: 0, leaseId: null, leaseUntil: null,
    // Whoever already waits keeps their place, whatever they write next.
    ...(chat.state === "human" ? {} : { waitingSince: chat.waitingSince ?? new Date(now) }) } })
  await tx.waMessage.updateMany({ where: { chatId: chat.id, handledAt: null }, data: { handledAt: new Date(now) } })
  await note(tx, chat.id, "Atendente virtual", "Pausado · " + reason)
  // Told once, however many messages follow.
  if (message && chat.state === "agent") await say(tx, config, chat, { kind: "handoff", body: message + (paying ? " " + words.payEnded : "") }, now)
}

/** Of something they already received. A draft cannot be cold, or have come without the fries. */
const hadMeal = /\b(veio|vieram|chegou|chegaram|recebi\w*|entreg(aram|ue)|reclam\w*|fri[oa]|gelad[oa]s?|estragad\w*|faltando|passei mal|intoxica\w*|cabelos?|bichos?|baratas?|insetos?|larvas?|mof\w+|azed\w*|ontem|comi|comemos)\b/
/** "Não mandaram o guaraná", and not the menu or a code, which the agent sends itself. */
const neverCame = (text: string) => /\bnao (?:me |nos )?(?:mandaram|entregaram|trouxeram|enviaram|colocaram|veio|vieram|recebi|recebemos)\b/.test(text) && !/\b(cardapio|menu|link|codigo|mensage(?:m|ns)|respostas?|confirmacao|avisos?|audio|foto)\b/.test(text)
/** About something they already received, and not about what is being taken down now. */
export const isComplaintOfMeal = (body: string) => hadMeal.test(normalize(body)) || neverCame(normalize(body)) || aboutDelivery(body)
/**
 * What somebody cannot eat, in the words people use for it: a condition, a way of eating, what happens when they do, and
 * what only the kitchen knows of an ingredient. "Não como cebola" is a taste, and so is "sem cebola, que me faz mal":
 * both are read as a removal. "Me fez mal" is about a meal, and a complaint.
 */
const diet = /\b(aplv|gluten|lactose|diabet\w*|hipertens\w*|pressao alta|vegan\w*|vegetarian\w*|restric\w+|dieta|reacao|urticaria|coceira|empol\w+|anticoagulante|kosher|halal|contem|tracos|soja|trigo|leite|castanhas?|nozes|camarao|crustaceos?|frutos do mar|falta de ar)\b|\bamendoim\b(?!.*\bm ?&? ?m)(?<!\bm ?&? ?m.{0,12}amendoim)|\bnao (?:posso|pode|podemos|podem) (?:com|nem|ter|encostar|chegar|usar)\b(?! (?:cartao|pix|dinheiro))|\bnao (?:como|come|comemos|comem) (?:nenhuma? )?(?:carnes?|nada (?:de origem )?animal|porco)\b|\bpass(?:o|a) mal\b(?! de fome)|(?<!\bsem .{2,40})\b(?:faz|fazem) (?:muito )?mal\b(?! passad)|\b(?:me|te|lhe|ele|ela) (?:incha\w*|fecha a garganta)|\bgarganta fech\w+|\bmesm[oa] (?:oleo|chapa|fritadeira)\b/
const pregnant = /\b(gravida|gestante|gravidez|amamentando)\b/
/** "O pagamento foi feito", in the many ways of saying it. Only the provider or somebody of the team knows. */
const saysPaid = /\b(?:pix|pagamento|transferencia|deposito|boleto) (?:ja )?(?:foi |ta |esta )?(?:feit[oa]|pag[oa]|enviad[oa]|mandad[oa]|realizad[oa]|efetuad[oa]|caiu)\b|\b(?:mandei|enviei|fiz|efetuei|realizei|depositei|passei|acabei de (?:mandar|enviar|fazer)) (?:o |a |seu |todo o )?(?:pagamento|transferencia|deposito|valor|dinheiro)\b|\b(?:ja |ta |esta |foi )+pag[oa]\b|\bacabei de (?:pagar|transferir|depositar)\b/
/** What a person must answer, whatever the model would make of it. */
export function handoffReason(body: string): { reason: string; message?: string } | null {
  const text = undenied(body), found = risk(text)
  if (found === aiWithdrawal) return { reason: reasons.withdrawn }
  if (found === reasons.allergy || diet.test(text) || aboutHealth(body) || (pregnant.test(text) && /[?？]|\b(pode|posso|caseir\w*|cru\w*|ovo)\b/.test(text))) return { reason: reasons.allergy, message: words.allergy }
  if (asksForPerson(body) || (/\b(atendente|humano|gerente|pessoa de verdade)\b|\bfalar com (alguem|uma pessoa|a equipe|o dono|a dona|voces)\b/.test(text) && !asksWhoAnswers(body) && !someoneElse(body))) return { reason: reasons.human, message: words.handoff }
  if (/\b(estorno|reembolso|dinheiro de volta)\b/.test(text) || aboutCancel(body)) return { reason: reasons.cancel, message: words.handoff }
  if (saysPaid.test(text) || aboutPaid(body) || (/\bcomprovante\b/.test(text) && !receiptOnlyAsked(body)) || /\b(ja paguei|paguei|transferi|(?:fiz|mandei|enviei|acabei de (?:fazer|mandar|enviar)) (?:(?:o|um) )?pix|(?:me )?cobraram duas vezes|(?:caiu|cairam|cobrou|cobraram|cobrad[oa]|debitou|debitaram|debitad[oa]|descontou|descontaram|passou|passaram|saiu)(?: \w+){0,3} (?:duas vezes|2 vezes|em dobro|dobrad[oa]))\b/.test(text)) return { reason: reasons.payment, message: words.payment }
  if (neverCame(text) || aboutDelivery(body) || /\b(?:ja |tem |ha |faz )+(?:mais de |quase )?(?:uma|duas|tres|meia|\d+) ?(?:horas?|h) (?:esperando|que pedi|e nada)\b|\bdemor(?:ando|ou|a) (?:demais|pra caramba)\b|\bdemorando\b.*\bfaz (?:mais de |quase )?(?:uma|duas|tres|meia|\d+) ?(?:horas?|h|minutos|min)\b/.test(text) || /\b(reclam\w*|(veio|chegou|esta|ta) (tudo )?(errad\w*|fri[oa]|gelad[oa]s?|faltando|estragad\w*)|(veio|chegou|chegaram|vieram|estava|tava|achei|encontrei)( \w+){0,3} (crua?s?|queimad\w*|azed\w*|mofad\w*|mofo|vencid\w*|cabelos?|bichos?|baratas?|insetos?|larvas?)|faltou|pass(?:ei|ou|amos|aram|ando) (?:muito )?mal(?! de fome)|intoxica\w*|vomit\w*|(?:fez|fizeram|caiu|cairam|deixou|deixaram)(?: \w+){0,3} (?:mal|doente|enjoad\w+|ruim)|(?:fiquei|ficou|ficamos|ficaram|to|ta|tao|estou|esta|estao) (?:\w+ )?(?:doente|enjoad\w+|com (?:enjoo|nausea|colica|febre|ansia|infeccao))|(?:meu|minha|cade o|cade a|nosso|nossa) (?:pedido|lanche|pizza|entrega)\b.*\b(?:ha|faz|tem) (?:mais de |quase |umas? )*(?:uma|duas|tres|meia|\d+) ?(?:horas?|h|minutos|min)|(?:mandaram|mandou|entregaram|entregou|veio|vieram|chegou|chegaram)\b.*\bfaltando|faltando (?:um|uma|o|a|meu|minha|os|as) (?:lanches?|batatas?|bebidas?|refris?|cocas?|pizzas?|itens|item)|esquec(?:eram|eu) (?:d?[oa]s? |d?[oe] |meus? |minhas? |uma? |de (?:mandar|colocar|por) )(?!perguntar|confirmar|dizer|falar|anotar)|(?:veio|vieram|mandaram|mandou|chegou)\b.*\bpedi(?:mos)?\b|\bpedi\b.*\b(?:veio|vieram|mandaram|mandou|chegou)\b|(?:meu |o |minha |a )(?:pedido|lanche|entrega|pizza) (?:ta |esta |veio |chegou )?(?:muito )?atrasad\w+|(?:to|estou|estamos|tamo) (?:aqui )?esperando (?:desde|ate agora|faz|ha)|procon|falta de respeito|(?:pedido|lanche|comida|pizza) (?:de outra pessoa|de outro cliente|dos outros)|(?:horas?|minutos) (?:de espera|esperando)|indisposi\w+|(?:fui|foi|fomos|foram|par(?:ar|ou|ei)|levei|levamos|levaram|internad[oa])(?: \w+){0,3} hospital|pronto socorro|infeccao|contaminad\w+|estragad\w*|podres?|derrub\w+|amassad\w+|revirad\w+|mal educad\w+|sangrando|(?:veio|vieram|chegou|mandaram|mandou)(?: \w+){0,4} (?:trocad|errad)\w+|nada d[oa] (?:meu |minha )?(?:pedido|lanche|pizza)|(?:pedido|lanche|pizza|que pedi)(?: \w+){0,3} nao cheg\w+|(?:to|estou|estamos|tamo) esperando ha\b|gross(?:o|eiro|eira) comigo|(?:gosto|cheiro) (?:\w+ )?(?:estranho|ruim|azedo|horrivel|esquisito)|diarreia|dor(?:es)? (?:de|na|no) (?:barriga|estomago)(?! de fome)|(?:veio|vieram|tinha|achei|encontrei|mordi)(?: \w+){0,3} (?:plasticos?|vidros?|metal|pedras?|pregos?|arames?|ossos?))\b|\b(cabelos?|bichos?|insetos?|larvas?|baratas?) (no|na|dentro|em cima)\b/.test(text)) return { reason: reasons.complaint, message: words.handoff }
  return null
}

/** Digits long enough to be a card never reach the database or the model. */
const hideCards = (text: string) => text.replace(/(?<![\d+])\d(?:[ .-]?\d){12,18}(?!\d)/g, "[número oculto]")

async function chatOf(tx: Tx, account: string, phone: string) {
  await tx.waChat.createMany({ data: [{ account, phone }], skipDuplicates: true })
  const [row] = await tx.$queryRaw<{ id: number }[]>`SELECT id FROM "WaChat" WHERE account = ${account} AND phone = ${phone} FOR UPDATE`
  return tx.waChat.findUniqueOrThrow({ where: { id: row.id } })
}

async function withdraw(tx: Tx, config: LiveConfig, chat: WaChat, now: number) {
  await pauseChat(tx, config, chat, reasons.withdrawn, undefined, now)
  // Also what a person was about to approve. An order already made still tells its number, unless they asked for silence.
  await tx.waOutbound.updateMany({ where: { chatId: chat.id, state: { in: ["queued", "approval"] }, attempts: 0 }, data: { state: "canceled", due: null } })
  await tx.waChat.update({ where: { id: chat.id }, data: { withdrawnAt: new Date(now), consentAt: null } })
}

/**
 * A person who answered and moved on leaves nobody in the chat. The customer's next message, this long after the last
 * thing the team did, goes to the agent again (owner decision, 2026-12-27), as a new conversation. Nobody who asked not to
 * be served by AI comes back, and what only a person may answer and is still unanswered goes to the queue.
 */
async function comeBack(tx: Tx, chat: WaChat, messageKey: string, now: number): Promise<WaChat> {
  if (chat.state !== "human" || chat.withdrawnAt) return chat
  const newest = { orderBy: { id: "desc" }, select: { createdAt: true } } as const, taken = [{ action: { startsWith: "Assumiu" } }, { action: { startsWith: "Atribuiu" } }]
  const last = Math.max(0, ...[await tx.waMessage.findFirst({ where: { chatId: chat.id, origin: "phone" }, ...newest }), await tx.waOutbound.findFirst({ where: { chatId: chat.id, kind: "staff" }, ...newest }),
    await tx.waAudit.findFirst({ where: { chatId: chat.id, OR: taken }, ...newest })].map(row => row ? +row.createdAt : 0))
  if (!last || now - last < returnHours * 60 * minute) return chat
  const waiting = await tx.waMessage.findMany({ where: { chatId: chat.id, origin: "customer", kind: "text", key: { not: messageKey }, createdAt: { gt: new Date(last) } }, orderBy: { id: "asc" }, take: 50, select: { body: true, createdAt: true } })
  const asked = waiting.find(m => handoffReason(m.body)), open = asked && handoffReason(asked.body)
  await voidQuotes(tx, chat.id)
  // Just before the message that brought it back, which already belongs to the new conversation.
  await tx.waAudit.create({ data: { chatId: chat.id, actor: "Atendente virtual", action: open ? "Voltou à fila · " + open.reason : `Voltou sozinho, ${returnHours} horas depois da equipe`, createdAt: new Date(now - 1) } })
  return tx.waChat.update({ where: { id: chat.id }, data: { state: open ? "waiting" : "agent", waitingSince: asked ? chat.waitingSince ?? asked.createdAt : null, reason: open?.reason ?? "", assignee: null, misses: 0, cart: Prisma.DbNull } })
}

async function received(tx: Tx, config: LiveConfig, message: LiveMessage, at: Date, now: number) {
  let chat = await chatOf(tx, config.account, message.phone)
  // A supplier or somebody of the family. What they say is nobody's business here.
  if (chat.mutedAt) return
  // The provider says an echo is only what was typed on the phone. Should one of our own come back, it is no takeover.
  const text = hideLinks(message.body)
  if (message.origin === "phone") {
    const ours = await tx.waOutbound.findMany({ where: { chatId: chat.id, attempts: { gt: 0 }, createdAt: { gt: new Date(now - 60 * minute) } }, select: { providerId: true, body: true } })
    if (ours.some(o => (o.providerId && messageKey(config, o.providerId) === message.key) || o.body === text)) return
  }
  const body = hideCards(text)
  const added = await tx.waMessage.createMany({ skipDuplicates: true, data: [{ chatId: chat.id, key: message.key, origin: message.origin, kind: message.kind, body, choice: message.choice,
    latitude: message.point?.lat, longitude: message.point?.lng, at, createdAt: new Date(now), ...(message.origin === "phone" ? { handledAt: new Date(now) } : {}) }] })
  if (!added.count) return
  if (message.origin === "phone") {
    // Someone of the team answered on the phone. Whatever was being worked out is thrown away.
    await pauseChat(tx, config, { ...chat, state: "human" }, takeover, undefined, now)
    await tx.waChat.update({ where: { id: chat.id }, data: { state: "human", waitingSince: null, ...(message.name && !chat.name ? { name: message.name } : {}) } })
    return
  }
  chat = await tx.waChat.update({ where: { id: chat.id }, data: { version: { increment: 1 }, ...(message.name ? { name: message.name } : {}),
    ...(!chat.inboundAt || at > chat.inboundAt ? { inboundAt: at } : {}) } })
  chat = await comeBack(tx, chat, message.key, now)
  // They wrote to a person, who may be looking at something else. Only a goodbye asks for nothing.
  if (chat.state === "human" && !chat.waitingSince && !(message.kind === "text" && isThanks(body))) chat = await tx.waChat.update({ where: { id: chat.id }, data: { waitingSince: at } })
  const done = () => tx.waMessage.updateMany({ where: { chatId: chat.id, handledAt: null }, data: { handledAt: new Date(now) } })
  if (message.kind === "text") {
    let found = handoffReason(body)
    // While the provider is confirming, "já paguei" needs no person: it is asked at once.
    if (found?.reason === reasons.payment && (message.choice || await tx.waQuote.count({ where: { chatId: chat.id, state: "paying" } }))) found = null
    // "Tá errado, eu queria dois" of an order still being put together is a correction, and not a complaint about a meal.
    if (found?.reason === reasons.complaint && !hadMeal.test(normalize(body)) && !aboutDelivery(body) && (chat.cart as { lines?: unknown[] } | null)?.lines?.length
      && !await tx.order.count({ where: { ...ordersOf(chat.id), canceledAt: null, createdAt: { gt: new Date(now - 24 * 60 * minute) } } })) found = null
    if (found?.reason === reasons.withdrawn) return withdraw(tx, config, chat, now)
    if (chat.withdrawnAt) {
      if (/^autorizo o uso de ia[.!]?$/.test(normalize(body))) {
        await tx.waChat.update({ where: { id: chat.id }, data: { withdrawnAt: null, consentAt: new Date(now), reason: renewal } })
        await note(tx, chat.id, "Cliente", "Autorizou o uso de IA de novo")
      }
      return done()
    }
    if (found && chat.state === "human" && weight(found.reason) > Math.max(1, weight(chat.reason))) {
      chat = await tx.waChat.update({ where: { id: chat.id }, data: { reason: found.reason } })
      await note(tx, chat.id, "Cliente", "Escreveu à equipe · " + found.reason)
    }
    if (found && chat.state !== "human") return pauseChat(tx, config, chat, found.reason, now - +at > lateAfter ? undefined : found.message, now)
  }
  if (chat.state !== "agent" || chat.withdrawnAt) return done()
  if (now - +at > lateAfter) return pauseChat(tx, config, { ...chat, waitingSince: chat.waitingSince ?? at }, reasons.late, undefined, now)
  // Nobody would answer it, so the team sees it at once.
  if ((await tx.waState.findUniqueOrThrow({ where: { id: 1 } })).stopped) return pauseChat(tx, config, chat, reasons.stopped, undefined, now)
}

const rank: Record<string, number> = { queued: 0, sending: 0, uncertain: 0, accepted: 1, held: 1.5, sent: 2, delivered: 3, read: 4 }
/** Notices of delivery arrive in any order. One never takes a message back to an earlier state. */
export async function settle(tx: Tx, where: Prisma.WaOutboundWhereInput, next: "accepted" | "sent" | "delivered" | "read" | "failed" | "held", problem = "", providerId?: string) {
  // Every writer takes the chat before its messages, or two of them could wait for each other.
  const seen = await tx.waOutbound.findFirst({ where, select: { id: true, chatId: true } })
  if (!seen) return false
  await lockChat(tx, seen.chatId)
  const row = await tx.waOutbound.findUnique({ where: { id: seen.id } })
  if (!row || row.state === "canceled" || row.state === "read") return false
  if (next === "failed" ? row.state === "delivered" : (rank[next] <= (rank[row.state] ?? -1) && row.state !== "failed")) return false
  await tx.waOutbound.update({ where: { id: row.id }, data: { state: next, problem: next === "failed" ? problem : "", due: null, ...(providerId && !row.providerId ? { providerId } : {}) } })
  if (next === "failed") await undelivered(tx, row.chatId, row.kind)
  return true
}
/** The customer did not get it, so somebody has to know. */
export async function undelivered(tx: Tx, chatId: number, kind: string) {
  const chat = await lockChat(tx, chatId)
  // Someone already waiting for the team keeps the reason they wait for. The message shows its own problem.
  if (chat?.state === "agent") await tx.waChat.update({ where: { id: chatId }, data: { state: "waiting", waitingSince: chat.waitingSince ?? new Date(), version: { increment: 1 },
    reason: kind === "order" ? "Pedido registrado, mas o cliente não foi avisado" : kind === "notice" ? "O cliente não recebeu o aviso do pedido" : kind === "payment" ? "O cliente não recebeu a mensagem do pagamento" : "O cliente não recebeu a resposta" } })
}

/** Records one event once, with everything it changes, or nothing at all. True when it was new. */
export function record(config: LiveConfig, event: LiveEvent, now = Date.now()) {
  return db.$transaction(async tx => {
    const added = await tx.waReceipt.createMany({ data: [{ key: event.key, kind: event.kind, at: event.at }], skipDuplicates: true })
    if (!added.count) return false
    if (event.type === "message") await received(tx, config, event.message, event.at, now)
    else if (event.type === "status") {
      const own: Prisma.WaOutboundWhereInput = { chat: { account: config.account, phone: event.phone }, OR: [{ providerId: event.providerId }, ...(event.reference ? [{ key: event.reference }] : [])] }
      await settle(tx, own, event.state, event.problem, event.providerId)
    } else if (event.type === "optOut") await withdraw(tx, config, await chatOf(tx, config.account, event.phone), now)
    else if (event.state === "quality") await tx.waState.update({ where: { id: 1 }, data: { quality: event.detail } })
    else if (event.state !== "other") await tx.waState.update({ where: { id: 1 }, data: { account: event.state } })
    return true
  })
}

export const conflict = (message = "A conversa mudou. Atualize e tente de novo."): never => { throw new InputError(message, 409) }
type Staff = { actor: string; assign: boolean }
export const eligible = { enabled: true, role: { archivedAt: null, OR: [{ system: true }, { permissions: { hasEvery: ["orders.view", "messaging.view", "messaging.reply"] } }] } } satisfies Prisma.StaffWhereInput

/** Whether the customer wrote after this moment and the agent has not read it yet. */
export const unreadSince = async (tx: Tx | typeof db, chatId: number, at: Date) => await tx.waMessage.count({ where: { chatId, origin: "customer", handledAt: null, createdAt: { gt: at } } }) > 0

/** Answers nobody approved in time. The customer is still waiting, so the team gets the chat. */
export async function expireApprovals(now: number) {
  const due = await db.waOutbound.findMany({ where: { state: "approval", expiresAt: { lte: new Date(now) } }, distinct: ["chatId"], select: { chatId: true } })
  for (const { chatId } of due) await db.$transaction(async tx => {
    const chat = await lockChat(tx, chatId)
    if (chat && await tx.waOutbound.count({ where: { chatId, state: "approval", expiresAt: { lte: new Date(now) } } })) await pauseChat(tx, { mode: "on" }, chat, chat.state === "agent" ? reasons.unapproved : chat.reason, undefined, now)
  })
  return due.length > 0
}

/** The emergency stop. Everything not sent yet is dropped, except order numbers, which wait for the restart. */
export async function setStopped(stopped: boolean, by: { actor: string; deviceId: string }) {
  await db.$transaction(async tx => {
    const [state] = await tx.$queryRaw<{ stopped: boolean }[]>`SELECT stopped FROM "WaState" WHERE id = 1 FOR UPDATE`
    if (state.stopped === stopped) conflict("O atendente já está " + (stopped ? "parado" : "ligado") + ". Atualize a tela.")
    await tx.waState.update({ where: { id: 1 }, data: { stopped, stoppedBy: stopped ? by.actor : "", stoppedAt: stopped ? new Date() : null } })
    if (stopped) {
      // The chats first, as everywhere.
      await tx.$queryRaw`SELECT id FROM "WaChat" WHERE state = 'agent' OR EXISTS (SELECT FROM "WaOutbound" o WHERE o."chatId" = "WaChat".id AND o.state IN ('queued', 'approval')) ORDER BY id FOR UPDATE`
      await tx.waOutbound.updateMany({ where: { state: { in: ["queued", "approval"] }, kind: { not: "order" }, attempts: 0 }, data: { state: "canceled", due: null } })
      await tx.waQuote.updateMany({ where: { state: "open" }, data: { state: "void" } })
      await tx.waQuote.updateMany({ where: { state: "paying" }, data: { state: "ending" } })
      // Whoever was being answered is handed over. After the restart the agent only takes chats given back to it.
      const chats = await tx.$queryRaw<{ id: number }[]>`UPDATE "WaChat" c SET state = 'waiting', reason = 'Atendente parado pela equipe', version = version + 1, "leaseId" = NULL, "leaseUntil" = NULL, "waitingSince" = COALESCE("waitingSince", now())
        WHERE state = 'agent' AND ("leaseId" IS NOT NULL OR cart IS NOT NULL OR EXISTS (SELECT FROM "WaMessage" m WHERE m."chatId" = c.id AND m."handledAt" IS NULL)) RETURNING id`
      // What waited for approval was dropped above.
      await tx.waChat.updateMany({ where: { state: "agent", waitingSince: { not: null } }, data: { waitingSince: null } })
      await tx.waMessage.updateMany({ where: { handledAt: null }, data: { handledAt: new Date() } })
      await tx.waAudit.createMany({ data: chats.map(({ id }) => ({ chatId: id, actor: by.actor, action: "Atendente parado pela equipe" })) })
    }
    await tx.managementEvent.create({ data: { ...by, action: stopped ? "Atendente do WhatsApp parado" : "Atendente do WhatsApp retomado", target: "WhatsApp", detail: "" } })
  })
}

export function command(input: WhatsappCommand, { actor, assign }: Staff, current: LiveConfig | null, now = Date.now()) {
  return db.$transaction(async tx => {
    if (input.action === "discardDraft") await readStopped(tx)
    const chat = await lockChat(tx, input.chatId) ?? conflict()
    // A chat of a number used before cannot be answered from the one in use now.
    const config = current?.account === chat.account ? current : null
    if ("version" in input && input.version !== chat.version) conflict()
    if (chat.mutedAt && !["unmute", "erase", "arrived"].includes(input.action)) conflict("O atendente nunca responde este contato. Toque antes em Voltar a atender.")
    if (chat.assignee && chat.assignee !== actor && !assign) conflict("Conversa com " + chat.assignee + ". Peça para devolver.")
    const set = (data: Prisma.WaChatUpdateInput, action: string) => tx.waChat.update({ where: { id: chat.id }, data: { ...data, version: { increment: 1 }, audit: { create: { actor, action } } } })
    // Looked at here, with the chat held: the screen may have been opened before the customer chose to pay.
    const mayEndPayment = async () => { if (!("endPayment" in input && input.endPayment) && (await payingOf(chat.id, tx))?.state === "paying") conflict("O cliente está pagando agora. Confira a conversa antes de interromper o pagamento.") }
    const take = async (login: string) => {
      await mayEndPayment()
      if (login !== actor && !await tx.staff.count({ where: { ...eligible, login } })) conflict("Funcionário indisponível para atendimento.")
      await pauseChat(tx, { mode: "on" }, { ...chat, state: "human" }, takeover, undefined, now)
      await set({ state: "human", assignee: login }, login === actor ? "Assumiu o atendimento" : "Atribuiu a " + login)
    }
    switch (input.action) {
      case "discardDraft":
        if (chat.state !== "human" || chat.assignee !== actor || !chat.cart) conflict()
        if (await tx.waQuote.count({ where: { chatId: chat.id, state: { in: ["paying", "ending"] } } })) conflict("Há um pagamento aberto nesta conversa.")
        await dropAnswers(tx, chat.id)
        await voidQuotes(tx, chat.id)
        await tx.waCorrection.deleteMany({ where: { chatId: chat.id, sentAt: null } })
        return set({ cart: Prisma.DbNull, misses: 0 }, "Descartou o rascunho do pedido")
      case "take": return take(actor)
      case "assign": return take(input.login)
      case "mute":
        await mayEndPayment()
        await pauseChat(tx, { mode: "on" }, { ...chat, state: "human" }, takeover, undefined, now)
        await revokeSessions(tx, chat.id, now)
        return set({ state: "human", assignee: null, reason: "", cart: Prisma.DbNull, waitingSince: null, mutedAt: new Date(now) }, "Marcou para nunca atender")
      case "unmute":
        if (!chat.mutedAt) conflict()
        return set({ state: "agent", assignee: null, reason: "", misses: 0, cart: Prisma.DbNull, mutedAt: null }, "Voltou a atender o contato")
      case "release":
        if (chat.state !== "human") conflict()
        return set({ state: "waiting", waitingSince: chat.waitingSince ?? new Date(now), assignee: null, reason: weight(chat.reason) ? chat.reason : "Devolvida à fila" }, "Devolveu à fila")
      case "settle":
        if (chat.state !== "human" || !chat.waitingSince) conflict()
        return set({ waitingSince: null }, "Marcou que não precisa responder")
      case "resume":
        if (!config) conflict("O atendente virtual está desligado.")
        if ((await tx.waState.findUniqueOrThrow({ where: { id: 1 } })).stopped) conflict("Retome o atendente antes.")
        if (chat.state === "agent") conflict()
        if (chat.withdrawnAt) conflict("O cliente não quer ser atendido por IA. Só ele pode autorizar de novo.")
        // Only what the customer says from now on. A summary from before the pause is never confirmed.
        await voidQuotes(tx, chat.id)
        return set({ state: "agent", waitingSince: null, assignee: null, reason: "", misses: 0 }, "Devolveu ao atendente virtual")
      case "reply": {
        if (!config) conflict("O envio pelo Primos está desligado. Responda pelo celular.")
        if ((await tx.waState.findUniqueOrThrow({ where: { id: 1 } })).stopped) conflict("O envio está parado. Responda pelo celular ou retome o atendente.")
        if (!config!.phones || config!.phones.has(chat.phone)) {
          if (now > +(chat.inboundAt ?? 0) + windowMs) conflict("Passaram 24 horas da última mensagem do cliente. O WhatsApp não aceita esta resposta.")
          // The same tap sent twice writes one answer.
          if (await tx.waOutbound.count({ where: { key: "primos:staff:" + input.id } })) return
          if (chat.state !== "human" || chat.assignee !== actor) await take(actor)
          await say(tx, config!, chat, { kind: "staff", body: input.body, key: "staff:" + input.id, actor }, now)
          await tx.waChat.update({ where: { id: chat.id }, data: { waitingSince: null } })
          return
        }
        return conflict("Este número não está entre os atendidos.")
      }
      case "approve": case "discard": {
        const row = await tx.waOutbound.findFirst({ where: { id: input.outboundId, chatId: chat.id, state: "approval" } }) ?? conflict("Esta resposta já foi decidida.")
        if (input.action === "approve" && (!config || +row.expiresAt < now)) conflict("Esta resposta venceu. Responda você ou assuma o atendimento.")
        // Written before the customer's last message, it may confirm what they have just changed. Once the agent has read that message, it either replaced this answer or had nothing to add.
        if (input.action === "approve" && await unreadSince(tx, chat.id, row.createdAt)) conflict("O cliente escreveu depois desta resposta. Espere a nova ou assuma o atendimento.")
        if (input.action === "discard") await mayEndPayment()
        const written = input.action === "approve" && input.body !== undefined && input.body !== row.body ? input.body : undefined
        if (written !== undefined) {
          if (!mayRewrite(row)) conflict("Esta resposta não pode ser mudada. Corrija o pedido, ou descarte e responda você.")
          if (written.length > Math.max(rewriteLimit, row.body.length)) conflict("A resposta ficou longa demais.")
          // Every price comes from the server, so a person may leave one out and never write another.
          const known = prices(row.body)
          if (prices(written).some(p => !known.includes(p))) conflict("Não mude nem acrescente preços. Para outro valor, corrija o pedido, ou descarte e responda você.")
        }
        await tx.waOutbound.update({ where: { id: row.id }, data: input.action === "approve" ? { state: "queued", actor, due: new Date(now), ...(written === undefined ? {} : { body: written }) } : { state: "canceled", actor } })
        if (input.action === "discard") return pauseChat(tx, { mode: "on" }, chat, "Resposta descartada pela equipe", undefined, now)
        if (chat.state === "agent") await tx.waChat.update({ where: { id: chat.id }, data: { waitingSince: null } })
        // Written by the team, the order that follows is not one the agent made alone.
        return note(tx, chat.id, actor, written === undefined ? "Aprovou a resposta" : "Mudou e aprovou a resposta")
      }
      case "arrived": case "resend": {
        const row = await tx.waOutbound.findFirst({ where: { id: input.outboundId, chatId: chat.id, state: { in: ["uncertain", "failed"] } } }) ?? conflict("Este envio já foi resolvido.")
        if (input.action === "arrived") {
          await tx.waOutbound.update({ where: { id: row.id }, data: { state: "delivered", problem: "", due: null } })
          return note(tx, chat.id, actor, "Conferiu no celular: a mensagem chegou")
        }
        if (!config) conflict("O envio pelo Primos está desligado. Responda pelo celular.")
        if (now > +(chat.inboundAt ?? 0) + windowMs) conflict("Passaram 24 horas da última mensagem do cliente. O WhatsApp não aceita esta resposta.")
        const invite = inviteId(row.key)
        if (invite && !await invitesOpen(tx, invite, now)) conflict("Este link não vale mais. O cliente pode pedir outro na conversa.")
        // It says how the order is. Sent again it still does, or it does not go.
        const notice = noticeOf(row.key)
        if (notice && !await stillTrue(tx, row.key)) conflict("O pedido mudou, e este aviso não vale mais.")
        // Someone looked at the phone and it is not there. Only then does it get a new key.
        await tx.waOutbound.update({ where: { id: row.id }, data: { state: "canceled", problem: "Enviada de novo" } })
        await say(tx, { mode: "on" }, chat, { kind: row.kind === "order" ? "order" : notice ? "notice" : "staff", body: row.body, choices: (row.choices as Choice[] | null) ?? undefined, key: "again:" + row.id + (invite ? ":" + marks.invite + invite : notice ? ":" + notice : ""), sealed: row.sealed ?? undefined, actor }, now)
        return note(tx, chat.id, actor, "Enviou de novo uma mensagem que não chegou")
      }
      case "erase":
        if (chat.state === "agent" && await tx.waMessage.count({ where: { chatId: chat.id, handledAt: null } })) conflict("Assuma o atendimento antes de apagar.")
        if (await tx.waQuote.count({ where: { chatId: chat.id, state: { in: ["paying", "ending"] } } })) conflict("Há um pagamento aberto nesta conversa. Assuma o atendimento e tente de novo em um minuto.")
        await eraseChats(tx, [chat.id])
        await tx.managementEvent.create({ data: { actor, action: "Conversa do WhatsApp apagada", target: "Conversa #" + chat.id, detail: "" } })
    }
  }, { timeout: 15_000 })
}

/** Takes away what was said. Whoever asked not to be served, or is never answered, keeps a bare row, or the next message would start the agent again. */
export async function eraseChats(tx: Tx, ids: number[]) {
  await tx.$queryRaw`SELECT id FROM "WaChat" WHERE id = ANY(${ids}) ORDER BY id FOR UPDATE`
  const where = { chatId: { in: ids } }
  // Without its summary nobody could tell what a payment was for. Money that comes even so goes back.
  for (const { id } of await tx.waQuote.findMany({ where: { ...where, state: { in: ["paying", "ending"] } }, select: { id: true } })) await cancelPaying(tx, id, Date.now())
  for (const table of [tx.waMessage, tx.waOutbound, tx.waQuote, tx.waAudit, tx.waStoreSession]) await (table as typeof tx.waMessage).deleteMany({ where })
  await tx.waCorrection.updateMany({ where, data: { chatId: null } })
  await tx.waChat.deleteMany({ where: { id: { in: ids }, withdrawnAt: null, mutedAt: null } })
  await tx.waChat.updateMany({ where: { id: { in: ids } }, data: { name: "", cart: Prisma.DbNull, inboundAt: null, waitingSince: null } })
}

/** Conversations end after the days the owner chose. Orders keep what every order keeps. */
export async function forgetConversations(days: number, now = Date.now()) {
  const before = new Date(now - days * 86_400_000), old = { createdAt: { lt: before } }
  await db.waOutbound.deleteMany({ where: old })
  await db.waQuote.deleteMany({ where: old })
  await db.waStoreSession.deleteMany({ where: old })
  await db.waMessage.deleteMany({ where: old })
  await db.waAudit.deleteMany({ where: old })
  await db.waReceipt.deleteMany({ where: { createdAt: { lt: new Date(now - 30 * 86_400_000) } } })
  await db.waChat.updateMany({ where: { withdrawnAt: { not: null }, mutedAt: null, inboundAt: { lt: before } }, data: { name: "", cart: Prisma.DbNull } })
  await db.waChat.deleteMany({ where: { withdrawnAt: null, mutedAt: null, createdAt: { lt: before }, OR: [{ inboundAt: null }, { inboundAt: { lt: before } }], messages: { none: {} }, outbound: { none: {} } } })
}
