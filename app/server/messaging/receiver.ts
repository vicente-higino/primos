import { db } from "../db.ts"
import { ordersChanged } from "../live.ts"
import { configuration, packet, status, type RelaySettings } from "../http/actionConnect.ts"
import { decodeJson, parse, readBounded } from "../http/context.ts"
import { settingValues } from "../settings.ts"
import { openPacket } from "./packets.ts"

type Event = ReturnType<typeof openPacket>

// Store only text from the designated tester, under a fictional identity.
// Registry entries and messages commit together, including on concurrent replays.
async function record(event: Event) {
  return db.$transaction(async tx => {
    const { key, kind, occurredAt, detail, message } = event
    const added = await tx.messagingReceipt.createMany({ data: [{ key, kind, occurredAt, detail }], skipDuplicates: true })
    if (!added.count) return false
    if (message) {
      const conversationId = "action-test"
      await tx.conversation.createMany({ data: [{ id: conversationId, name: "Teste de conexão", phone: "+5511900000104" }],
        skipDuplicates: true })
      await tx.chatMessage.createMany({ data: [{ ...message, conversationId, createdAt: occurredAt }], skipDuplicates: true })
    }
    return true
  })
}

export function relayClient(config: RelaySettings, address: string, send = fetch) {
  const url = new URL(address)
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash)
    throw new Error("O relay exige uma origem HTTPS.")
  async function call(method: "next" | "ack" | "status", body?: string) {
    const response = await send(new URL("/queue/" + method, url), {
      method: "POST", headers: { authorization: "Bearer " + config.WA_RELAY_TOKEN, "content-type": "application/json" },
      body, signal: AbortSignal.timeout(5000), redirect: "error",
    })
    if (!response.ok) throw new Error("Relay indisponível.")
    return response
  }
  return {
    async status() {
      return parse(status, decodeJson(await readBounded((await call("status")).body, 512)))
    },
    async receive() {
      const response = await call("next")
      if (response.status === 204) return false
      const { key, receipt, payload } = parse(packet, decodeJson(await readBounded(response.body, 101_000)))
      const event = openPacket(config, key, Buffer.from(payload, "base64"))
      if (await record(event)) {
        if (event.message) ordersChanged()
        else console.log("WhatsApp teste:", event.kind, event.detail ?? "", event.occurredAt.toISOString())
      }
      // A lost response is safe. Receipt identifies this particular queue entry, not later redeliveries.
      if ((await call("ack", JSON.stringify({ key, receipt }))).status !== 204) throw new Error("Confirmação pendente.")
      return true
    },
  }
}

export async function startReceiver() {
  const [database] = await db.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`
  if (database.name !== "verify_whatsapp_demo" || process.env.PRIMOS_TEST !== "1" ||
    (await db.serviceState.findUniqueOrThrow({ where: { id: 1 } })).origin !== "demo") throw new Error("Base protegida.")
  const values = await settingValues()
  const client = relayClient(configuration(values), values.WA_RELAY_URL ?? "")
  let stopped = false
  let delay = 3000
  const stop = () => { stopped = true }
  process.once("SIGINT", stop)
  process.once("SIGTERM", stop)
  async function poll() {
    try {
      const { pending, stalled, retried } = await client.status()
      if (stalled || retried) console.warn("Relay de teste", { pending, stalled, retried })
      for (let i = 0; !stopped && i < Math.min(pending - stalled, 25); i++)
        if (!await client.receive()) break
      delay = 3000
    } catch {
      console.warn("Falha ao receber eventos de teste. Nova tentativa automática.")
      delay = Math.min(60000, delay * 2)
    }
    if (!stopped) setTimeout(poll, delay).unref()
  }
  void poll()
}
