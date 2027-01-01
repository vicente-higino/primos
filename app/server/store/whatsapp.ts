import { Prisma, type WaChat, type WaStoreSession } from "../../generated/prisma/client.ts"
import type { MenuItem } from "../../src/catalog.ts"
import { channelItems, inChannel } from "../../src/channelPrices.ts"
import { phoneKey } from "../../src/customers.ts"
import { prepare } from "../../src/recipes.ts"
import type { CartLine, CheckedLine, LinkedLine, LinkedView, Returned, SubmitInput } from "../../src/store/model.ts"
import { db } from "../db.ts"
import { currentMenu } from "../menu.ts"
import { openNow } from "../messaging/live/agent.ts"
import { cartOf, sale, type LiveCart, type LiveLine } from "../messaging/live/cart.ts"
import { readConfig, type LiveConfig } from "../messaging/live/config.ts"
import { handoffReason, lockChat, note, pauseChat, readStopped, voidQuotes } from "../messaging/live/inbox.ts"
import { payingOf } from "../messaging/live/payments.ts"
import { brief, signature, whole } from "../messaging/live/second.ts"
import { cartRevision, claimedBy, claimSession, lockSession, pendingOnline, returnSession, selectionText, submitSession } from "../messaging/live/storeSession.ts"
import { settingValues } from "../settings.ts"
import { unavailableIngredients, type Tx } from "../stock.ts"
import { turn } from "./limits.ts"
import { checkCart, shortages, stranger, submit } from "./orders.ts"
import { check, readState, StoreError } from "./state.ts"
import { storeTunnelStatus } from "./tunnel.ts"

/*
 * The store for a customer who came from a WhatsApp chat (owner request, 2026-12-31). The first browser that claims the
 * invitation owns it, by a cookie that only these routes get. Everything else is worked out here: which chat it is, whose
 * phone and what was already chosen. Any other browser hears the same sentence, whatever the reason.
 */
const refused = () => new StoreError("Este link não está disponível neste navegador. Peça um novo link pelo WhatsApp.", "link")

/** The owner's switch, off by default. */
const allowed = async () => (await settingValues()).WA_LIVE_STORE === "on"
/**
 * Where an order may be put together, or null. What can be told from here: the switch, a published store that takes orders,
 * its address and the number to go back to. The tunnel being ready does not prove that customers reach it.
 */
export async function buildLink() {
  const values = await settingValues()
  if (values.WA_LIVE_STORE !== "on" || !connectedNumber(values.WA_LIVE_NUMBER)) return null
  const { origin } = storeTunnelStatus(), state = await readState()
  return origin && state.published !== null && state.accepting ? origin : null
}
/** Nothing here answers while it is off, or while the agent is off or stopped. */
async function working() {
  return await allowed() && !!await readConfig() && !(await db.waState.findUniqueOrThrow({ where: { id: 1 } })).stopped
}
/** The number the agent answers, as WhatsApp's links want it. Never the one typed in Loja online, which may be another. */
export const connectedNumber = (saved: string | undefined) => { const digits = (saved ?? "").split(" · ")[0].replace(/\D/g, ""); return /^\d{10,13}$/.test(digits) ? digits.length <= 11 ? "55" + digits : digits : null }
export const agentNumber = async () => connectedNumber((await settingValues()).WA_LIVE_NUMBER)

/** What the page may show of the items in the chat. A note may be the team's own, so it is only told that there is one. */
async function linesOf(session: WaStoreSession): Promise<LinkedLine[]> {
  const { items } = await currentMenu(), online = channelItems(items, "Online")
  return (session.cart as unknown as LiveLine[] | null ?? []).map(line => {
    const item = items.find(i => i.id === line.productId), changes = item ? whole(item, line.changes) : line.changes
    let cents = 0
    if (item) try { cents = Math.round(prepare(inChannel(item, "Online"), changes, true, online).price * 100) } catch { /* The check of the cart says what is wrong. */ }
    return { id: line.id, productId: line.productId, name: item?.name ?? line.name, quantity: line.quantity, changes, notes: "", cents, ...(line.notes ? { noted: true as const } : {}) }
  })
}
async function viewOf(session: WaStoreSession): Promise<LinkedView> {
  const open = await openNow(db, Date.now())
  return { id: session.id, until: session.expiresAt.toISOString(), lines: await linesOf(session), closed: open.open ? null : open.when ?? "" }
}

export async function claimInvite(token: string, browser: string) {
  const session = await working() ? await claimSession(token, browser) : null
  if (!session) throw refused()
  return viewOf(session)
}
/** Again, after the page was reloaded. */
export async function openInvite(browser: string | undefined) {
  const session = browser && await working() ? await claimedBy(browser) : null
  if (!session) throw refused()
  return viewOf(session)
}

/** Prices, times and limits of the ordinary store, for nobody in particular: an account signed in here may be somebody else's. */
export async function checkInvite(browser: string | undefined, input: Parameters<typeof checkCart>[0]) {
  await openInvite(browser)
  return checkCart(input, stranger)
}

const paused = "O atendimento pelo WhatsApp está pausado agora. Fale com o restaurante."
type Held = { chat: WaChat; session: WaStoreSession; /** The agent is on, not stopped, and this is a chat of its number. */ working: boolean }
/** Takes the stop, the chat and the session, always in this order. The session found first only tells which chat to take. */
async function hold(tx: Tx, id: string, browser: string | undefined, config: LiveConfig | null): Promise<Held> {
  const hint = browser ? await tx.waStoreSession.findUnique({ where: { id }, select: { chatId: true } }) : null
  if (!hint) throw refused()
  const stopped = await readStopped(tx), chat = await lockChat(tx, hint.chatId), session = chat && await lockSession(tx, id, browser!)
  if (!chat || !session) throw refused()
  return { chat, session, working: !!config && !stopped && chat.account === config.account && !chat.mutedAt }
}
/** What this session may still do. Asked after a repeat was recognized, which always gets its answer. */
function usable({ session, working }: Held, now: number) {
  check(session.state !== "submitted", "Este pedido já foi enviado pela loja.", "sent")
  check(session.state !== "returned", "Seus itens já voltaram para o WhatsApp. Continue por lá.", "back")
  if (session.state !== "claimed" || +session.expiresAt <= now) throw refused()
  check(working, paused, "paused")
}

/** A note of the chat stays with its item, without the page ever seeing it. */
function withNotes(lines: CartLine[], session: WaStoreSession): CartLine[] {
  const kept = new Map((session.cart as unknown as LiveLine[] | null ?? []).map(l => [l.id, l]))
  return lines.map(line => { const old = kept.get(line.id), own = old?.productId === line.productId ? old.notes : undefined
    return own ? { ...line, notes: [own, line.notes].filter(Boolean).join(". ").slice(0, 200) } : line })
}
/** The items by their names of today, in the terms of the chat. What it cannot sell stops here, and nothing is taken off or changed. */
async function understood(tx: Tx, lines: CartLine[]): Promise<{ lines: LiveLine[]; products: MenuItem[] }> {
  const { menu, products } = await sale(tx), listed = channelItems(menu.items, "WhatsApp"), problems: string[] = [], out = await unavailableIngredients(tx)
  const found = lines.map((line): LiveLine => {
    const item = products.find(p => p.id === line.productId), name = item?.name ?? menu.items.find(i => i.id === line.productId)?.name ?? "Um dos itens"
    if (!item) problems.push(name + " não está disponível pelo WhatsApp agora.")
    else try { prepare(inChannel(item, "WhatsApp"), line.changes, false, listed) } catch { problems.push("Confira as opções de " + name + ".") }
    return { id: line.id, productId: line.productId, name, quantity: line.quantity, changes: line.changes, ...(line.notes ? { notes: line.notes } : {}) }
  })
  if (!problems.length) problems.push(...shortages(found.map(l => ({ ...l, notes: "", unitCents: 0, without: [] }) satisfies CheckedLine), menu.items, out, "pickup").filter(x => !x.without).map(x => x.text + "."))
  if (found.reduce((n, l) => n + l.quantity, 0) > 60) problems.push("São muitos itens para o WhatsApp. Finalize por aqui.")
  check(!problems.length, [...new Set(problems)].join(" "), "items")
  return { lines: found, products }
}
/** The same items, whatever comes by itself in each. */
const revisionOf = (lines: LiveLine[], products: MenuItem[]) => cartRevision(lines.map(l => { const p = products.find(x => x.id === l.productId); return p ? { ...l, changes: whole(p, l.changes) } : l }))

export type ReturnInput = { id: string; key: string; lines: CartLine[]; /** Which of the two the customer chose, and what the chat had when they were asked. */ keep?: { choice: "store" | "chat"; revision: string } }
/**
 * "Continuar no WhatsApp" (owner decision, 2026-12-31). The items take the place of the draft, settled as when the customer
 * picks one of two readings, and the agent goes on by itself (`goOn`). It makes no order, charges nothing, and counts as
 * no message of the customer. With a person in the chat, the items wait for them and nothing is said.
 */
export async function returnItems(browser: string | undefined, input: ReturnInput, now = Date.now()): Promise<Returned> {
  // Read before the transaction, which never waits for another connection.
  const config = await allowed() ? await readConfig() : null
  return turn(() => db.$transaction(async (tx): Promise<Returned> => {
    const held = await hold(tx, input.id, browser, config), { chat, session } = held, content = JSON.stringify([input.lines, input.keep])
    if (session.state === "returned" && await returnSession(tx, session, { key: input.key, content, lines: [] }, now) === "repeated") return { state: "returned" }
    usable(held, now)
    check(!await payingOf(chat.id, tx), "Já há um pagamento aberto na conversa do WhatsApp. Termine por lá.", "paying")
    const person = chat.state !== "agent" || !!chat.withdrawnAt, open = person ? null : await openNow(tx, now)
    check(!open || open.open, "Pelo WhatsApp, os pedidos estão fechados agora" + (open && !open.open && open.when ? ". Abrem " + open.when : "") + ". Seus itens continuam aqui.", "closed")
    const { lines: mine, products } = await understood(tx, withNotes(input.lines, session)), cart = cartOf(chat), revision = cartRevision(cart.lines)
    let lines = mine
    if (!person && cart.lines.length && revision !== session.cartRevision && revisionOf(cart.lines, products) !== revisionOf(mine, products)) {
      const untouched = revisionOf(session.cart as unknown as LiveLine[], products) === revisionOf(mine, products)
      if (!untouched && input.keep?.revision !== revision) return { state: "conflict", revision, chat: cart.lines.map(l => brief(l, products)), store: mine.map(l => brief(l, products)) }
      // Nothing was changed in the store, or the customer said so: what they wrote in the chat meanwhile is the order.
      if (untouched || input.keep?.choice === "chat") lines = cart.lines
    }
    check(await returnSession(tx, session, { key: input.key, content, lines }, now) === "returned", refused().message, "link")
    await note(tx, chat.id, "Cliente", "Escolheu os itens na loja")
    if (person) {
      await tx.waStoreSession.update({ where: { id: session.id }, data: { continueAt: null } })
      await tx.waChat.update({ where: { id: chat.id }, data: { version: { increment: 1 }, waitingSince: chat.waitingSince ?? new Date(now) } })
      return { state: "returned" }
    }
    // Where it goes, how it is paid and whose it is were already said. Questions about the items before these are over.
    const { type, address, point, pin, near, method, tender, name, area, door, kept } = cart
    const next: LiveCart = { ...JSON.parse(JSON.stringify({ type, address, point, pin, near, method, tender, name, area, door, kept })) as Partial<LiveCart>, lines, seen: signature(lines, products), chosen: { text: selectionText(lines, products), at: now } }
    await voidQuotes(tx, chat.id)
    // An answer being worked out for the items of before is thrown away, and the message it was for is read again.
    const after = await tx.waChat.update({ where: { id: chat.id }, data: { cart: next as unknown as Prisma.InputJsonValue, version: { increment: 1 }, misses: 0, leaseId: null, leaseUntil: null } })
    const said = input.lines.map(l => handoffReason(l.notes)).find(found => found)
    if (said) await pauseChat(tx, config!, after, said.reason, said.message, now)
    return { state: "returned" }
  }, { timeout: 20_000, maxWait: 15_000 }))
}

export type LinkedSubmit = Omit<SubmitInput, "phone" | "link" | "rewards" | "cashback" | "visit"> & { session: string; /** Send these items though the chat has others now. */ anyway?: boolean }
/** "Finalizar aqui": an ordinary order of the store, with the phone of the chat. The page never gets it, and cannot choose another. */
export async function submitInvite(browser: string | undefined, { session: id, anyway, ...input }: LinkedSubmit, now = Date.now()) {
  const config = await allowed() ? await readConfig() : null
  return submit({ ...input, phone: "", link: "", rewards: [], cashback: 0 }, stranger, now, { session: id, open: async tx => {
    const held = await hold(tx, id, browser, config), { chat, session } = held
    return {
      ready: async lines => {
        usable(held, now)
        check(chat.state === "agent" && !chat.withdrawnAt, "Uma pessoa da equipe está cuidando da sua conversa. Termine o pedido com ela pelo WhatsApp.", "team")
        check(!await tx.waMessage.count({ where: { chatId: chat.id, handledAt: null, origin: "customer" } }), "Você acabou de escrever no WhatsApp. Aguarde a resposta e envie de novo.", "message")
        check(!await payingOf(chat.id, tx) && !await pendingOnline(chat.id, tx), "Já há um pedido seu em andamento. Termine por lá.", "paying")
        const phone = phoneKey(chat.phone)
        check(/^\d{10,11}$/.test(phone), "Não foi possível usar o número desta conversa. Fale com o restaurante pelo WhatsApp.", "number")
        const noted = withNotes(lines, session), { items } = await currentMenu(tx), now_ = cartOf(chat).lines
        check(anyway || !now_.length || cartRevision(now_) === session.cartRevision || revisionOf(now_, items) === revisionOf(noted.map(l => ({ ...l, name: "" })), items), "Os itens mudaram na conversa do WhatsApp depois que você abriu a loja.", "draft")
        return { phone, lines: noted }
      },
      issue: sent => { const found = [sent.notes, ...lines_(sent)].map(text => handoffReason(text)).find(x => x); return found ? found.reason : null },
      close: async onlineId => {
        check(await submitSession(tx, session, onlineId, now) === "submitted", refused().message, "link")
        await voidQuotes(tx, chat.id)
        await tx.waChat.update({ where: { id: chat.id }, data: { cart: Prisma.DbNull, version: { increment: 1 }, misses: 0, leaseId: null, leaseUntil: null } })
        await note(tx, chat.id, "Cliente", "Enviou o pedido pela loja")
      },
    }
  } })
}
const lines_ = ({ lines }: Pick<SubmitInput, "lines">) => lines.map(l => l.notes)
