import { randomInt } from "node:crypto"
import { settingField } from "../../src/settings.ts"
import { db } from "../db.ts"
import { ordersChanged } from "../live.ts"
import { acknowledgeTest, configuration, packet, status, type RelaySettings } from "../http/actionConnect.ts"
import { decodeJson, parse, readBounded } from "../http/context.ts"
import { settingValues } from "../settings.ts"
import { armOrder, pinTester, type orderSession } from "./ai/pilot.ts"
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
      const inserted = await tx.chatMessage.createMany({ data: [{ ...message, conversationId, createdAt: occurredAt }], skipDuplicates: true })
      return inserted.count === 1
    }
    return true
  })
}

type Values = Awaited<ReturnType<typeof settingValues>>

function matches(config: RelaySettings, initial: Values, current: Values) {
  return current.WA_RELAY_URL === initial.WA_RELAY_URL &&
    Object.entries(config).every(([key, value]) => current[key as keyof RelaySettings] === value)
}

// A code lives in this process for one attempt. Losing an acknowledgment or restarting
// the receiver must never turn a stored message into another outgoing request.
export function testSession(config: RelaySettings, initial: Values, signal: AbortSignal, read = settingValues, send = fetch) {
  const token = initial.ACTION_REPLY_KEY ?? ""
  if (!token || token === initial.ACTION_CONNECT_KEY || !settingField("ACTION_REPLY_KEY").pattern.test(token))
    throw new Error("Configure uma chave restrita só para a resposta de teste.")
  const started = Date.now(), expires = started + 600_000
  const phrase = "PRIMOS " + randomInt(10000000, 100000000)
  let armed = true
  async function respond(event: Event) {
    if (!armed || signal.aborted) return
    if (event.kind === "message.echo" || event.message?.body.toLowerCase() === "parar" ||
        event.kind === "account.disconnected" || event.kind === "account.token_expired") {
      armed = false
      console.log("Resposta de teste cancelada.")
      return
    }
    if (event.message?.origin !== "customer" || event.message.body !== phrase) return
    armed = false
    const at = event.occurredAt.getTime()
    const current = await read()
    const now = Date.now()
    if (signal.aborted || now >= expires || at < started - 1000 || at > now + 5000 || now - at > 60_000 ||
        current.ACTION_REPLY_KEY !== token || !matches(config, initial, current)) {
      console.log("Resposta cancelada. Confira o horário e a configuração.")
      return
    }
    await acknowledgeTest(config, token, event.message.eventId, signal, send)
    console.log("Resposta aceita pelo provedor. Confira a entrega no celular.")
  }
  return { phrase, respond, config }
}

export function relayClient(config: RelaySettings, address: string, send = fetch, session?: ReturnType<typeof testSession> | ReturnType<typeof orderSession>) {
  if (session && session.config !== config) throw new Error("Configuração de teste divergente.")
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
        if (session) {
          try { await session.respond(event, async () => (await this.status()).pending === 1) }
          catch { console.warn("Resposta de teste não confirmada. Confira o celular. Não haverá nova tentativa.") }
        }
        if (event.message) ordersChanged()
        else console.log("WhatsApp teste:", event.kind, event.detail ?? "", event.occurredAt.toISOString())
      }
      // A lost response is safe. Receipt identifies this particular queue entry, not later redeliveries.
      if ((await call("ack", JSON.stringify({ key, receipt }))).status !== 204) throw new Error("Confirmação pendente.")
      return true
    },
  }
}

export async function startReceiver(testReply = false, aiOrder = false, enroll = false, resumeHandoff = false) {
  const [database] = await db.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`
  if (database.name !== "verify_whatsapp_demo" || process.env.PRIMOS_TEST !== "1" ||
    (await db.serviceState.findUniqueOrThrow({ where: { id: 1 } })).origin !== "demo") throw new Error("Base protegida.")
  const values = await settingValues()
  const config = configuration(values)
  if (enroll) {
    pinTester(config)
    console.log("Celular autorizado para o teste de IA · final", config.ACTION_TEST_PHONE.slice(-4))
    return
  }
  if (testReply && aiOrder) throw new Error("Escolha um teste por vez.")
  const controller = new AbortController()
  const session = aiOrder ? await armOrder(config, values, controller.signal, resumeHandoff) : testReply ? testSession(config, values, controller.signal) : undefined
  const client = relayClient(config, values.WA_RELAY_URL ?? "", fetch, session)
  if (session && aiOrder) console.log("Pedido de demonstração · até 6 respostas reais em 15 minutos. Use dados fictícios. Envie antes do pedido na mesma mensagem:", session.phrase, "· PARAR cancela.")
  else if (session) console.log("Uma resposta real. Envie do celular de teste em até 10 minutos:", session.phrase, "· Ctrl+C cancela.")
  let stopped = false
  let delay = 3000
  const stop = () => { stopped = true; controller.abort() }
  process.once("SIGINT", stop)
  process.once("SIGTERM", stop)
  async function poll() {
    try {
      const current = await settingValues()
      if (!matches(config, values, current) || (aiOrder && current.WA_OPENAI_KEY !== values.WA_OPENAI_KEY) || (session && current.ACTION_REPLY_KEY !== values.ACTION_REPLY_KEY)) {
        stop()
        console.warn("Configuração alterada. Reinicie a demonstração para receber mensagens.")
        return
      }
      const { pending, stalled, retried } = await client.status()
      if (stalled || retried) console.warn("Relay de teste", { pending, stalled, retried })
      for (let i = 0; !stopped && i < Math.min(pending - stalled, 25); i++)
        if (!await client.receive()) break
      delay = 3000
    } catch {
      if (session && "cancel" in session) session.cancel()
      console.warn("Falha ao receber eventos de teste. Nova tentativa automática.")
      delay = Math.min(60000, delay * 2)
    }
    if (!stopped) setTimeout(poll, delay).unref()
  }
  void poll()
}
