import { randomUUID } from "node:crypto"
import { z } from "zod"
import { decodeJson, readBounded } from "../../http/context.ts"
import type { LiveConfig } from "./config.ts"
import type { Choice } from "./words.ts"

/** The only place that talks to Action Connect for real customers. Contract read on 2026-12-26: https://actionconnect.com.br/guia */
const base = "https://actionconnect.com.br/v1/"
const failure = z.object({ error: z.object({ code: z.string().max(80) }) })
const read = (response: Response) => readBounded(response.body, 65_536).then(decodeJson).catch(() => null)
const headers = (config: LiveConfig) => ({ authorization: "Bearer " + config.sendKey })

export type SendResult =
  | { state: "accepted"; id: string }
  /** Nothing was sent. The same message may go later. */
  | { state: "wait"; after: number; problem?: string }
  | { state: "refused"; problem: string }
  /** It may have been sent. Only the same key and body may be tried again. */
  | { state: "uncertain" }

const refusals: Record<string, string> = {
  outside_service_window: "Passaram 24 horas da última mensagem do cliente", contact_opted_out: "O cliente bloqueou ou pediu para não receber",
  idempotency_key_reused: "Envio repetido com outro conteúdo", invalid_request: "O provedor não aceitou a mensagem",
}
/** Every sending would fail the same way until someone acts. */
export const blocked: Record<string, string> = {
  unauthorized: "A chave de envio foi recusada", api_key_expired: "A chave de envio venceu", read_only_key: "A chave de envio é só de leitura", resource_group_blocked: "A chave não pode enviar mensagens",
  insufficient_scope: "A chave não pode enviar mensagens", plan_limit_reached: "O plano da Action Connect chegou ao limite", organization_paused: "A conta da Action Connect está pausada", account_not_active: "O número está desconectado",
}

/** One question or change that is not a message. Status 0: no answer. */
export async function call(key: string, path: string, signal: AbortSignal, send: typeof fetch, method = "GET", body?: object) {
  try {
    const response = await send(base + path, { method, redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]), body: body && JSON.stringify(body),
      headers: { authorization: "Bearer " + key, ...(body ? { "content-type": "application/json" } : {}), ...(method === "POST" ? { "Idempotency-Key": randomUUID() } : {}) } })
    const answer = await readBounded(response.body, 1_048_576).then(decodeJson).catch(() => null)
    return { status: response.status, code: failure.safeParse(answer).data?.error.code ?? "", body: answer }
  } catch { return { status: 0, code: "", body: null } }
}

const cut = (text: string, size: number) => text.length > size ? text.slice(0, size - 1) + "…" : text
/**
 * Up to three short answers are buttons. More of them, longer ones or a long text become a list, which opens with one more
 * tap. Limits of WhatsApp read on 2026-12-27: buttons take 1,024 characters of text and 20 of title; lists 4,096 and 24.
 */
export function contentOf(body: string, choices: Choice[]) {
  if (!choices.length) return { type: "text", text: { body } }
  const short = choices.length <= 3 && body.length <= 1024 && choices.every(c => c.title.length <= 20) && new Set(choices.map(c => c.title)).size === choices.length
  if (short) return { type: "interactive", interactive: { type: "button", body: { text: body }, action: { buttons: choices.map(({ id, title }) => ({ type: "reply", reply: { id, title } })) } } }
  return { type: "interactive", interactive: { type: "list", body: { text: body }, action: { button: "Escolher", sections: [{ title: "Opções",
    rows: choices.slice(0, 10).map(({ id, title }) => ({ id: id.slice(0, 200), title: cut(title, 24), ...(title.length > 24 ? { description: cut(title, 72) } : {}) })) }] } } }
}

export async function sendMessage(config: LiveConfig, message: { key: string; to: string; body: string; choices: Choice[] }, signal: AbortSignal, send: typeof fetch): Promise<SendResult> {
  let response: Response
  try {
    response = await send(base + "whatsapp/messages", { method: "POST", redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
      headers: { ...headers(config), "content-type": "application/json", "Idempotency-Key": message.key },
      body: JSON.stringify({ account_id: config.account, to: message.to, ...contentOf(message.body, message.choices), reference: message.key }) })
  } catch { return { state: "uncertain" } }
  const body = await read(response)
  if (response.ok) {
    const id = z.object({ id: z.string().min(1).max(256) }).safeParse(body).data?.id
    return id ? { state: "accepted", id } : { state: "uncertain" }
  }
  const code = failure.safeParse(body).data?.error.code ?? ""
  if (response.status === 429) return { state: "wait", after: Math.min(300, Math.max(1, Number(response.headers.get("Retry-After")) || 10)) * 1000 }
  if (code === "idempotency_in_progress") return { state: "wait", after: 5_000 }
  if (code in blocked || [401, 402, 403].includes(response.status)) return { state: "wait", after: 60_000, problem: blocked[code] ?? "A Action Connect recusou a conta" }
  if (response.status >= 500 || response.status === 408) return { state: "uncertain" }
  return { state: "refused", problem: refusals[code] ?? "O provedor recusou a mensagem" }
}

const found = z.object({ id: z.string(), account_id: z.string(), status: z.enum(["queued", "sending", "sent", "delivered", "read", "failed", "received", "cancelled"]) })
/** What became of a message, for when the notice of delivery did not come. Null when it cannot be told. */
export async function lookupMessage(config: LiveConfig, id: string, signal: AbortSignal, send: typeof fetch) {
  try {
    const response = await send(base + "whatsapp/messages/" + encodeURIComponent(id), { headers: headers(config), redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(5_000)]) })
    const row = response.ok ? found.safeParse(await read(response)).data : undefined
    return row?.id === id && row.account_id === config.account ? row.status : null
  } catch { return null }
}

/**
 * Whether the key reaches only this profile, and the number is this one and works. Asked before the first sending of each
 * run and every half hour. A mistake here would answer somebody else's customers.
 */
export async function checkAccount(config: LiveConfig, signal: AbortSignal, send: typeof fetch): Promise<{ ok: true } | { ok: false; problem: string; sure: boolean }> {
  const get = async (path: string) => {
    const response = await send(base + path, { headers: headers(config), redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(5_000)]) })
    return { status: response.status, body: await read(response) }
  }
  try {
    const me = await get("me"), account = await get("accounts/" + encodeURIComponent(config.account))
    if (me.status === 401 || account.status === 401) return { ok: false, sure: true, problem: blocked.unauthorized }
    if (me.status !== 200 || (account.status !== 200 && account.status !== 404)) return { ok: false, sure: false, problem: "A Action Connect não respondeu" }
    if (!z.object({ api_key: z.object({ mode: z.literal("live"), permission: z.literal("write"), scope: z.literal("profiles"), profile_ids: z.tuple([z.literal(config.profile)]) }) }).safeParse(me.body).success)
      return { ok: false, sure: true, problem: "A chave de envio precisa ser restrita a este perfil" }
    const row = z.object({ id: z.literal(config.account), profile_id: z.literal(config.profile), type: z.enum(["whatsapp_coex", "whatsapp_cloud"]), status: z.string(), webhook_routed_here: z.boolean(), phone: z.string() }).safeParse(account.body).data
    if (!row) return { ok: false, sure: true, problem: "A conta não é deste perfil" }
    if (row.status !== "active") return { ok: false, sure: true, problem: blocked.account_not_active }
    if (!row.webhook_routed_here) return { ok: false, sure: true, problem: "O WhatsApp não está entregando as mensagens à Action Connect" }
    // It would answer itself for ever.
    if (config.phones?.has(row.phone)) return { ok: false, sure: true, problem: "O número do restaurante está entre os atendidos" }
    return { ok: true }
  } catch { return { ok: false, sure: false, problem: "A Action Connect não respondeu" } }
}
