import { randomBytes } from "node:crypto"
import { z } from "zod"
import { settingField, type SettingChanges, type SettingName } from "../../../src/settings.ts"
import type { WebhookStatus, WhatsappNumber } from "../../../src/whatsapp/model.ts"
import { cloud, NetworkError } from "../../cloudflare.ts"
import { db } from "../../db.ts"
import { InputError } from "../../http/context.ts"
import { saveSettings, settingValues } from "../../settings.ts"
import { ownKeys, sharedKey, type LiveConfig } from "./config.ts"
import { blocked, call } from "./provider.ts"
import { whatsappTunnelStatus } from "./tunnel.ts"

/*
 * Sets Action Connect up from one key (owner request, 2026-12-27): finds the number, registers the webhook and makes a key
 * that reaches only this number's profile. The key the owner types is saved to look after the webhook (owner decision,
 * 2026-12-27). It is used only in this file: messages always go with the limited key.
 */
type Values = Partial<Record<SettingName, string>>
/** Everything Primos reads. Nothing else is asked for. */
const events = ["message.received", "message.echo", "message.sent", "message.delivered", "message.read", "message.failed", "message.held", "contact.opted_out", "account.connected", "account.disconnected",
  "account.token_expired", "whatsapp.account.status_updated", "whatsapp.account.alert_received", "whatsapp.account.quality_updated"]
/** What the agent's own key never needs. */
const unused = ["api_keys", "usage", "profiles", "templates", "contacts", "broadcasts"]
const silent = "A Action Connect não respondeu"
const denied = new Set(["insufficient_scope", "resource_group_blocked", "read_only_key"])

class Refused extends Error {
  code: string
  status: number
  constructor(code: string, status: number, message: string) { super(message); this.code = code; this.status = status }
}
async function ask<T>(key: string, path: string, shape: z.ZodType<T>, signal: AbortSignal, send: typeof fetch, method = "GET", body?: object): Promise<T> {
  const { status, code, body: answer } = await call(key, path, signal, send, method, body)
  if (status < 200 || status > 299) throw new Refused(code, status, status === 401 ? code === "api_key_expired" ? "A chave da Action Connect venceu" : "A Action Connect recusou a chave"
    : blocked[code] ?? (status >= 400 && status < 500 && ![408, 429].includes(status) ? "A Action Connect não aceitou o pedido" : silent))
  const read = shape.safeParse(answer)
  if (!read.success) throw new Refused("", status, silent)
  return read.data
}

const id = z.string().regex(/^[\w:-]{1,128}$/)
const meShape = z.object({ api_key: z.object({ mode: z.string(), permission: z.string(), scope: z.string(), profile_ids: z.array(id).nullish() }) })
const accountsShape = z.object({ data: z.array(z.object({ id, profile_id: id, phone: z.string(), display_name: z.string().nullish(), status: z.string(), webhook_routed_here: z.boolean().optional() })) })
const hookShape = z.object({ id, url: z.string(), account_ids: z.array(z.string()).nullish(), active: z.boolean(), disabled_reason: z.string().nullish() })
const hooksShape = z.object({ data: z.array(hookShape) })

type Target = { host: string; secret: string; profile: string; account: string }
const urlOf = (host: string) => "https://" + host + "/action-connect"
/** Which webhook is this computer's, and the address it was given. */
const savedHook = (values: Values) => { const [hook, host] = (values.WA_LIVE_WEBHOOK ?? "").split("@"); return hook && host ? { id: hook, host } : null }

/** Writes this computer's webhook, over the one it already had. Others in the account are never touched. */
async function register(key: string, { host, secret, profile, account }: Target, own: string | undefined, signal: AbortSignal, send: typeof fetch) {
  const { data } = await ask(key, "webhooks", hooksShape, signal, send), url = urlOf(host)
  const found = data.find(hook => hook.url === url) ?? data.find(hook => hook.id === own)
  const body = { url, secret, events, profile_ids: [profile], account_ids: [account] }
  const { id: hook } = await ask(key, found ? "webhooks/" + encodeURIComponent(found.id) : "webhooks", z.object({ id }), signal, send, found ? "PATCH" : "POST", found ? { ...body, active: true } : body)
  return hook + "@" + host
}

/** The domains the Cloudflare token reaches. Null when they cannot be told. */
async function readZones(token?: string) {
  if (!token) return null
  try {
    const rows = await cloud(token, "/zones?per_page=50", z.array(z.object({ name: z.string() })))
    return rows.length ? rows.map(row => row.name) : null
  } catch (error) { if (error instanceof NetworkError) return null; throw error }
}
const parent = (host: string) => host.split(".").slice(1).join(".")
/** Names for the notices, right below the owner's own domains. One is an answer, several are a choice. */
function hostsFor(values: Values, zones: string[] | null) {
  const { NETWORK_DOMAIN: screens, COURIER_DOMAIN, MANAGER_DOMAIN, STORE_DOMAIN } = values, tunnels = [COURIER_DOMAIN, MANAGER_DOMAIN, STORE_DOMAIN].flatMap(host => host || [])
  const used = [...tunnels, ...screens ? [screens] : []]
  // Only Cloudflare knows where a domain begins: cutting seudominio.com.br would give com.br. Tunnels are always right below theirs.
  const inUse = zones ? zones.filter(zone => used.some(host => host === zone || host.endsWith("." + zone))) : [...new Set(tunnels.map(parent))]
  return (inUse.length ? inUse : zones ?? []).map(zone => "whatsapp." + zone).filter(host => !used.includes(host) && settingField("WA_LIVE_DOMAIN").pattern.test(host))
}

export type Connected = { ask: "number"; numbers: WhatsappNumber[] } | { ask: "domain"; hosts: string[] } | { ask: null; changes: SettingChanges }
/** Finds and prepares everything at the provider. Whoever calls saves the changes. */
export async function connectAccount({ key, account, domain }: { key: string; account?: string; domain?: string }, values: Values, signal: AbortSignal, send: typeof fetch): Promise<Connected> {
  const get = <T>(path: string, shape: z.ZodType<T>, method?: string, body?: object) => ask(key, path, shape, signal, send, method, body)
  try {
    const { api_key: mine } = await get("me", meShape)
    if (mine.mode !== "live" || mine.permission !== "write") throw new InputError("Use uma chave de produção com permissão de escrita.", 409)
    const active = (await get("accounts?status=active", accountsShape)).data.filter(row => row.status === "active")
    if (!active.length) throw new InputError("Nenhum número conectado nesta conta. Conecte o número na Action Connect e tente de novo.", 409)
    const chosen = account ? active.find(row => row.id === account) : active.length === 1 ? active[0] : undefined
    if (!chosen) return { ask: "number", numbers: active.map(row => ({ id: row.id, phone: row.phone, name: row.display_name ?? "" })) }
    if ((values.WA_LIVE_MODE ?? "off") !== "off" && values.WA_LIVE_ACCOUNT && values.WA_LIVE_ACCOUNT !== chosen.id) throw new InputError("Desligue o atendente antes de trocar de número.", 409)
    if (chosen.webhook_routed_here === false) throw new InputError("O WhatsApp não está entregando as mensagens deste número à Action Connect. Conecte o número lá de novo.", 409)
    const zones = await readZones(values.CLOUDFLARE_TOKEN), outside = (host: string) => !!zones && !zones.includes(parent(host))
    if (domain && outside(domain)) throw new InputError("Este endereço não está em um domínio da sua Cloudflare. Use um nome como whatsapp." + zones![0] + ".", 409)
    // A saved address outside the owner's domains never worked, so it is replaced.
    const saved = values.WA_LIVE_DOMAIN && !outside(values.WA_LIVE_DOMAIN) ? values.WA_LIVE_DOMAIN : null, hosts = hostsFor(values, zones)
    const host = domain ?? saved ?? (hosts.length === 1 ? hosts[0] : null)
    if (!host) return { ask: "domain", hosts }

    const fits = (row: z.infer<typeof meShape>["api_key"]) => row.mode === "live" && row.permission === "write" && row.scope === "profiles" && row.profile_ids?.length === 1 && row.profile_ids[0] === chosen.profile_id
    const sender = values.WA_LIVE_SEND_KEY
    const target: Target = { host, profile: chosen.profile_id, account: chosen.id,
      // The same one while it works, so a second try never leaves the two sides with different secrets.
      secret: values.WA_LIVE_WEBHOOK_SECRET && !sharedKey(values, "WA_LIVE_WEBHOOK_SECRET") ? values.WA_LIVE_WEBHOOK_SECRET : randomBytes(32).toString("hex") }
    let own = fits(mine) ? key : null
    if (own && ownKeys(values).test.includes(own)) throw new InputError("Use uma chave diferente da do teste de conexão.", 409)
    // Connecting again keeps the key made before, instead of leaving one more behind each time.
    if (!own && sender && !sharedKey(values, "WA_LIVE_SEND_KEY") && await ask(sender, "me", meShape, signal, send).then(row => fits(row.api_key), () => false)) own = sender
    // First the webhook: writing it twice changes nothing, while a key made and then lost stays in the account.
    const webhook = await register(key, target, savedHook(values)?.id, signal, send)
    own ??= (await get("api-keys", z.object({ key: z.string().regex(settingField("WA_LIVE_SEND_KEY").pattern) }), "POST",
      { name: "Primos · atendente do WhatsApp", mode: "live", scope: "profiles", profile_ids: [target.profile], permission: "write", blocked_groups: unused })).key
    // A limited key says nothing about the saved one, which goes on only while it is for the same number.
    const keeps = own !== key ? { WA_LIVE_ACCOUNT_KEY: key } : values.WA_LIVE_ACCOUNT_KEY && values.WA_LIVE_ACCOUNT !== chosen.id ? { WA_LIVE_ACCOUNT_KEY: null } : {}
    return { ask: null, changes: { ...keeps, WA_LIVE_PROFILE: target.profile, WA_LIVE_ACCOUNT: target.account, WA_LIVE_SEND_KEY: own, WA_LIVE_WEBHOOK_SECRET: target.secret, WA_LIVE_DOMAIN: host, WA_LIVE_WEBHOOK: webhook,
      WA_LIVE_NUMBER: [chosen.phone, chosen.display_name?.replace(/\p{Cc}/gu, " ").trim()].filter(Boolean).join(" · ").slice(0, 120) } }
  } catch (error) {
    if (!(error instanceof Refused)) throw error
    if (denied.has(error.code)) throw new InputError("Esta chave não pode preparar o atendente. Use a chave completa da conta, que começa com ak_live_.", 409)
    throw new InputError(error.message + ".", 409)
  }
}

/** Whether the provider still delivers here. Asked while the agent is on and its address answers. */
let checked = { mark: "", next: 0, ready: false, problem: "", testedAt: 0 }
const patience = 60_000
/**
 * Registers the webhook when its address changed, and turns it on again when the provider ended it after days of
 * failures. One that somebody paused or deleted there stays so: that is a way of stopping the agent.
 */
export async function keepWebhook(config: LiveConfig | null, signal: AbortSignal, send: typeof fetch, now: number, origin = whatsappTunnelStatus().origin) {
  if (!config || !origin) { checked = { mark: "", next: 0, ready: false, problem: "", testedAt: 0 }; return }
  const values = await settingValues(), account = values.WA_LIVE_ACCOUNT_KEY, host = new URL(origin).host, mark = [host, config.account, config.sendKey, config.secret, account].join(" ")
  if (checked.mark === mark && now < checked.next) return
  const before = checked.mark === mark ? checked : { mark, next: 0, ready: false, problem: "", testedAt: 0 }
  const own = savedHook(values), target = { host, secret: config.secret, profile: config.profile, account: config.account }
  let problem = "", hook = own?.id, key = account || config.sendKey
  try {
    // Revoked or expired there: the limited key may still be allowed.
    const { data } = await ask(key, "webhooks", hooksShape, signal, send).catch(error => {
      if (!(error instanceof Refused) || key === config.sendKey || !(error.status === 401 || denied.has(error.code))) throw error
      return ask(key = config.sendKey, "webhooks", hooksShape, signal, send)
    }), row = data.find(item => item.id === own?.id)
    if (own && !row) problem = "O webhook foi excluído na Action Connect. Conecte a conta de novo"
    else if (!row || row.url !== urlOf(host) || !row.account_ids?.includes(config.account)) {
      const made = await register(key, target, own?.id, signal, send)
      hook = made.split("@")[0]
      await saveSettings({ WA_LIVE_WEBHOOK: made }, { actor: "Servidor" })
    } else if (!row.active) {
      if (row.disabled_reason) await ask(key, "webhooks/" + encodeURIComponent(row.id), z.object({ id }), signal, send, "PATCH", { active: true })
      else problem = "O webhook está pausado na Action Connect. Reative lá ou conecte a conta de novo"
    }
  } catch (error) {
    if (!(error instanceof Refused)) throw error
    // Without the account's key, the provider does not say whether one of a single profile may see webhooks. This one is already registered.
    if (!denied.has(error.code)) problem = error.message
    else if (own?.host !== host) problem = "Conecte a conta de novo para mudar o endereço dos avisos"
  }
  // Its own test proves the whole way here, Cloudflare included. Without permission to ask, the first message tells.
  let { testedAt } = before
  if (!problem && hook && !testedAt) testedAt = await ask(key, "webhooks/test", z.unknown(), signal, send, "POST", { webhook_id: hook }).then(() => now, () => 0)
  checked = { mark, next: now + (problem ? 60_000 : 30 * 60_000), ready: !problem, problem, testedAt }
}

export async function webhookStatus(now = Date.now()): Promise<WebhookStatus> {
  const heardAt = (await db.waState.findUnique({ where: { id: 1 }, select: { heardAt: true } }))?.heardAt, last = heardAt?.toISOString() ?? null
  if (!whatsappTunnelStatus().origin) return { phase: "off", problem: "", heardAt: last }
  if (checked.problem) return { phase: "failed", problem: checked.problem + ".", heardAt: last }
  if (!checked.ready) return { phase: "working", problem: "", heardAt: last }
  if (!checked.testedAt || +(heardAt ?? 0) >= checked.testedAt) return { phase: "ready", problem: "", heardAt: last }
  return now < checked.testedAt + patience ? { phase: "working", problem: "", heardAt: last }
    : { phase: "failed", problem: "O teste da Action Connect não chegou a este computador. Confira se a Cloudflare bloqueia o endereço dos avisos.", heardAt: last }
}
