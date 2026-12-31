import type { WaStoreSession } from "../../generated/prisma/client.ts"
import { inChannel, channelItems } from "../../src/channelPrices.ts"
import { prepare } from "../../src/recipes.ts"
import type { LinkedLine, LinkedView } from "../../src/store/model.ts"
import { db } from "../db.ts"
import { currentMenu } from "../menu.ts"
import type { LiveLine } from "../messaging/live/cart.ts"
import { readConfig } from "../messaging/live/config.ts"
import { whole } from "../messaging/live/second.ts"
import { claimedBy, claimSession } from "../messaging/live/storeSession.ts"
import { settingValues } from "../settings.ts"
import { StoreError } from "./state.ts"

/*
 * The store for a customer who came from a WhatsApp chat (owner request, 2026-12-31). The first browser that claims the
 * invitation owns it, by a cookie that only these routes get. Everything else is worked out here: which chat it is, whose
 * phone and what was already chosen. Any other browser hears the same sentence, whatever the reason.
 */
const refused = () => new StoreError("Este link não está disponível neste navegador. Peça um novo link pelo WhatsApp.", "link")

/** Nothing here answers while the agent is off or stopped. */
async function working() {
  return !!await readConfig() && !(await db.waState.findUniqueOrThrow({ where: { id: 1 } })).stopped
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
const viewOf = async (session: WaStoreSession): Promise<LinkedView> => ({ id: session.id, until: session.expiresAt.toISOString(), lines: await linesOf(session) })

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
