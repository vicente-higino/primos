import type { CopyStatus, NetworkStatus, TunnelStatus } from "./network.ts"
import type { WebhookStatus } from "./whatsapp/model.ts"

// Integration settings edited in Gestão → Integrações. The server validates with the same patterns.

type Field = {
  label: string
  pattern: RegExp
  /** Shown when the value does not match the pattern. */
  invalid: string
  /** Never sent back to the browser. */
  secret?: boolean
  /** Used while nothing is saved. */
  initial?: string
  inputMode?: "numeric" | "decimal" | "tel" | "url"
  /** Fixed options, shown as buttons. */
  choices?: readonly (readonly [value: string, label: string])[]
}

export const settingFields = {
  RESTAURANT_POINT: {
    label: "Latitude e longitude do restaurante",
    pattern: /^-?(?:[0-8]?\d(?:\.\d{1,20})?|90(?:\.0{1,20})?), *-?(?:(?:\d{1,2}|1[0-7]\d)(?:\.\d{1,20})?|180(?:\.0{1,20})?)$/,
    invalid: "Confira a latitude (−90 a 90) e a longitude (−180 a 180). Use ponto decimal e separe os valores por vírgula.",
  },
  GOOGLE_MAPS_API_KEY: { label: "Chave da API", secret: true, pattern: /^[\w-]{20,200}$/, invalid: "Confira a chave: só letras, números, _ e -." },
  GOOGLE_GEOCODER_DAILY_LIMIT: { label: "Limite de consultas por dia", pattern: /^[1-9]\d{0,4}$/, invalid: "Use um número de 1 a 99999.", initial: "300", inputMode: "numeric" },
  NETWORK_DOMAIN: { label: "Endereço das telas", pattern: /^(?=.{4,200}$)([a-z\d]([a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,63}$/, invalid: "Use um nome como caixa.seudominio.com.br, sem https://.", inputMode: "url" },
  // The adapter, not its number: the router may give this computer another address. The options come from the server.
  NETWORK_ADAPTER: { label: "Endereço deste computador na rede", pattern: /^[^\p{Cc}]{1,150}$/u, invalid: "Escolha uma opção.", initial: "auto" },
  CLOUDFLARE_TOKEN: { label: "Token da Cloudflare", secret: true, pattern: /^[\w-]{30,200}$/, invalid: "Confira o token: só letras, números, _ e -." },
  COURIER_DOMAIN: { label: "Endereço dos entregadores", pattern: /^(?=.{4,200}$)([a-z\d]([a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,63}$/, invalid: "Use um nome como entregas.seudominio.com.br, sem https://.", inputMode: "url" },
  MANAGER_DOMAIN: { label: "Endereço da gerência", pattern: /^(?=.{4,200}$)([a-z\d]([a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,63}$/, invalid: "Use um nome como gestao.seudominio.com.br, sem https://.", inputMode: "url" },
  // Both come from Cloudflare Access. Neither is a secret: they say whose signature to accept.
  MANAGER_TEAM: { label: "Equipe do Cloudflare Access", pattern: /^[a-z\d]([a-z\d-]{0,61}[a-z\d])?\.cloudflareaccess\.com$/, invalid: "Use o nome como restaurante.cloudflareaccess.com, sem https://.", inputMode: "url" },
  MANAGER_AUDIENCE: { label: "Código AUD do aplicativo", pattern: /^[\da-f]{64}$/, invalid: "Copie o Application Audience (AUD) Tag: 64 letras e números." },
  STORE_LISTENER: { label: "Loja online neste computador", pattern: /^(on|off)$/, invalid: "Escolha uma opção.", initial: "off", choices: [["off", "Loja desligada"], ["on", "Loja ligada"]] },
  STORE_DOMAIN: { label: "Endereço da loja na internet", pattern: /^(?=.{4,200}$)([a-z\d]([a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,63}$/, invalid: "Use um nome como pedidos.seudominio.com.br, sem https://.", inputMode: "url" },
  STORE_COPY: { label: "Com este computador desligado", pattern: /^(on|off)$/, invalid: "Escolha uma opção.", initial: "off", choices: [["off", "Loja não abre"], ["on", "Mostrar o cardápio"]] },
  RESEND_API_KEY: { label: "Chave da API", secret: true, pattern: /^re_[\w-]{8,200}$/, invalid: "A chave começa com re_." },
  STORE_EMAIL_FROM: { label: "E-mail que envia os códigos", pattern: /^(?=.{6,200}$)[\w.+-]{1,64}@([a-z\d]([a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,63}$/, invalid: "Use um e-mail do domínio confirmado na Resend, como loja@seudominio.com.br." },
  // Below the 100 a day of Resend's free plan. The store counts any 24 hours, so no way of counting days passes it.
  STORE_EMAIL_DAILY_LIMIT: { label: "Limite de códigos em 24 horas", pattern: /^[1-9]\d{0,4}$/, invalid: "Use um número de 1 a 99999.", initial: "90", inputMode: "numeric" },
  // Shown to every visitor's browser by design, so it is not a secret here. Google limits it to the store's address.
  STORE_MAPS_KEY: { label: "Chave do mapa", pattern: /^[\w-]{20,200}$/, invalid: "Confira a chave: só letras, números, _ e -." },
  // About 9.300 a month, below the 10.000 loads Google gave each month when this was written.
  STORE_MAPS_DAILY_LIMIT: { label: "Limite de mapas por dia", pattern: /^[1-9]\d{0,4}$/, invalid: "Use um número de 1 a 99999.", initial: "300", inputMode: "numeric" },
  MERCADO_PAGO_PIX: { label: "Pix da loja online", pattern: /^(on|off)$/, invalid: "Escolha uma opção.", initial: "off", choices: [["off", "Conferido no Caixa"], ["on", "Confirmado pelo Mercado Pago"]] },
  MERCADO_PAGO_TOKEN: { label: "Access token", secret: true, pattern: /^(APP_USR|TEST)-[\w-]{20,300}$/, invalid: "O access token começa com APP_USR-." },
  // Mercado Pago asks for the payer's e-mail. It gets this one, never the customer's.
  MERCADO_PAGO_EMAIL: { label: "E-mail do restaurante nas cobranças", pattern: /^(?=.{6,200}$)[\w.+-]{1,64}@([a-z\d]([a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,63}$/, invalid: "Use um e-mail do restaurante, como pix@seudominio.com.br." },
  MERCADO_PAGO_SECRET: { label: "Assinatura secreta dos avisos", secret: true, pattern: /^[\w-]{16,200}$/, invalid: "Copie a assinatura secreta da tela Webhooks do Mercado Pago." },
  PRIMOS_AI_MODE: { label: "Assistência", pattern: /^(simulated|off)$/, invalid: "Escolha uma opção.", initial: "simulated", choices: [["simulated", "Simulada"], ["off", "Desligada"]] },
  PRIMOS_AI_BUDGET_USD: { label: "Limite mensal estimado (US$)", pattern: /^(?!0+([.,]0+)?$)\d{1,3}([.,]\d{1,2})?$/, invalid: "Use um valor de 0,01 a 999,99.", initial: "10", inputMode: "decimal" },
  ACTION_CONNECT_KEY: { label: "Chave de leitura", secret: true, pattern: /^rk_(test|live)_\S{1,400}$/, invalid: "A chave começa com rk_test_ ou rk_live_." },
  WA_OPENAI_KEY: { label: "Chave da OpenAI para o pedido de teste", secret: true, pattern: /^sk-[\w-]{20,480}$/, invalid: "Use a chave de API da OpenAI iniciada por sk-." },
  ACTION_REPLY_KEY: { label: "Chave de resposta de teste", secret: true, pattern: /^rk_(test|live)_\S{1,400}$/, invalid: "Use uma chave restrita de envio (rk_test_ ou rk_live_)." },
  ACTION_PROFILE: { label: "ID do perfil", pattern: /^[\w:-]{1,128}$/, invalid: "Confira o ID do perfil." },
  ACTION_ACCOUNT: { label: "ID da conta", pattern: /^[\w:-]{1,128}$/, invalid: "Confira o ID da conta." },
  ACTION_TEST_PHONE: { label: "Telefone de teste", pattern: /^\+[1-9]\d{7,14}$/, invalid: "Use o formato +5511900000000.", inputMode: "tel" },
  ACTION_WEBHOOK_SECRET: { label: "Segredo do webhook", secret: true, pattern: /^\S{16,512}$/, invalid: "O segredo tem 16 caracteres ou mais, sem espaços." },
  WA_RELAY_URL: { label: "Endereço do relay", pattern: /^https:\/\/[a-z\d.-]+(:\d{1,5})?\/?$/i, invalid: "Use um endereço https:// sem caminho.", inputMode: "url" },
  WA_RELAY_KEY: { label: "Chave de criptografia do relay", secret: true, pattern: /^[\da-f]{64}$/, invalid: "Use 64 caracteres hexadecimais minúsculos." },
  WA_RELAY_TOKEN: { label: "Token do relay", secret: true, pattern: /^[\da-f]{64}$/, invalid: "Use 64 caracteres hexadecimais minúsculos." },
  // WhatsApp with real customers. Nothing here is shared with the test connection above.
  WA_LIVE_MODE: { label: "Atendente virtual", pattern: /^(off|review|on)$/, invalid: "Escolha uma opção.", initial: "off", choices: [["off", "Desligado"], ["review", "Equipe aprova cada resposta"], ["on", "Responde sozinho"]] },
  WA_LIVE_PHONES: { label: "Quem é atendido", pattern: /^(todos|\+[1-9]\d{7,14}(\s*,\s*\+[1-9]\d{7,14}){0,19})$/, invalid: "Informe até 20 números como +5511900000000, separados por vírgula. Para abrir a todos os clientes, escreva todos." },
  WA_LIVE_PROFILE: { label: "ID do perfil", pattern: /^[\w:-]{1,128}$/, invalid: "Confira o ID do perfil." },
  WA_LIVE_ACCOUNT: { label: "ID da conta", pattern: /^[\w:-]{1,128}$/, invalid: "Confira o ID da conta." },
  WA_LIVE_SEND_KEY: { label: "Chave de envio", secret: true, pattern: /^rk_live_\S{1,400}$/, invalid: "Use uma chave restrita, que começa com rk_live_." },
  WA_LIVE_WEBHOOK_SECRET: { label: "Segredo do webhook", secret: true, pattern: /^\S{16,512}$/, invalid: "O segredo tem 16 caracteres ou mais, sem espaços." },
  WA_LIVE_DOMAIN: { label: "Endereço para os avisos", pattern: /^(?=.{4,200}$)([a-z\d]([a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,63}$/, invalid: "Use um nome como whatsapp.seudominio.com.br, sem https://.", inputMode: "url" },
  WA_LIVE_ACCOUNT_KEY: { label: "Chave da Action Connect", secret: true, pattern: /^(ak|rk)_live_\S{1,400}$/, invalid: "Use a chave que começa com ak_live_." },
  WA_LIVE_NUMBER: { label: "Número conectado", pattern: /^[^\p{Cc}]{1,120}$/u, invalid: "Confira o número." },
  WA_LIVE_WEBHOOK: { label: "Webhook", pattern: /^[\w:-]{1,128}@[a-z\d.-]{4,200}$/, invalid: "Confira o webhook." },
  WA_LIVE_OPENAI_KEY: { label: "Chave da OpenAI", secret: true, pattern: /^sk-[\w-]{20,480}$/, invalid: "Use uma chave de API iniciada por sk-." },
  WA_LIVE_CONSENT: { label: "Antes de usar a OpenAI", pattern: /^(ask|notice)$/, invalid: "Escolha uma opção.", initial: "ask", choices: [["ask", "Pedir autorização"], ["notice", "Só avisar"]] },
  WA_LIVE_BUDGET_USD: { label: "Limite da OpenAI por mês (US$)", pattern: /^(?!0+([.,]0+)?$)\d{1,3}([.,]\d{1,2})?$/, invalid: "Use um valor de 0,01 a 999,99.", initial: "10", inputMode: "decimal" },
  WA_LIVE_DAILY_SENDS: { label: "Limite de envios em 24 horas", pattern: /^[1-9]\d{0,4}$/, invalid: "Use um número de 1 a 99999.", initial: "500", inputMode: "numeric" },
  WA_LIVE_STORE: { label: "Permitir montar pedido na loja online", pattern: /^(on|off)$/, invalid: "Escolha uma opção.", initial: "off", choices: [["off", "Não"], ["on", "Sim"]] },
  WA_LIVE_KEEP_DAYS: { label: "Guardar conversas por (dias)", pattern: /^([1-9]|[1-8]\d|90)$/, invalid: "Use um número de 1 a 90.", initial: "30", inputMode: "numeric" },
} as const satisfies Record<string, Field>

/** One setting keeps both coordinates together when a manager moves or clears the pin. */
export function restaurantPoint(value?: string) {
  if (!value || !settingFields.RESTAURANT_POINT.pattern.test(value)) return
  const [lat, lng] = value.split(",").map(Number)
  return { lat, lng }
}

export type SettingName = keyof typeof settingFields
/** These point the owner's domain, or the account that charges and refunds, at one computer, so a restore never takes them from a copy. */
export const connectionSettings: readonly SettingName[] = ["WA_OPENAI_KEY", "ACTION_REPLY_KEY", "ACTION_TEST_PHONE", "ACTION_PROFILE", "ACTION_ACCOUNT", "ACTION_CONNECT_KEY", "ACTION_WEBHOOK_SECRET", "WA_RELAY_URL", "WA_RELAY_KEY", "WA_RELAY_TOKEN",
  "NETWORK_DOMAIN", "NETWORK_ADAPTER", "CLOUDFLARE_TOKEN", "COURIER_DOMAIN", "MANAGER_DOMAIN", "MANAGER_TEAM", "MANAGER_AUDIENCE", "STORE_LISTENER", "STORE_DOMAIN", "STORE_COPY",
  "MERCADO_PAGO_PIX", "MERCADO_PAGO_TOKEN", "MERCADO_PAGO_EMAIL", "MERCADO_PAGO_SECRET",
  // Two computers answering the same customers would be worse than none.
  "WA_LIVE_MODE", "WA_LIVE_PHONES", "WA_LIVE_PROFILE", "WA_LIVE_ACCOUNT", "WA_LIVE_SEND_KEY", "WA_LIVE_WEBHOOK_SECRET", "WA_LIVE_DOMAIN", "WA_LIVE_ACCOUNT_KEY", "WA_LIVE_NUMBER", "WA_LIVE_WEBHOOK", "WA_LIVE_OPENAI_KEY"]
/** Found or made at Action Connect from the account's key, so nobody types them (owner request, 2026-12-27). */
export const connectedFields: readonly SettingName[] = ["WA_LIVE_ACCOUNT_KEY", "WA_LIVE_NUMBER", "WA_LIVE_PROFILE", "WA_LIVE_ACCOUNT", "WA_LIVE_SEND_KEY", "WA_LIVE_WEBHOOK_SECRET", "WA_LIVE_WEBHOOK"]
export const settingNames = Object.keys(settingFields) as SettingName[]
export const settingField = (name: SettingName): Field => settingFields[name]

/** needs: what must be saved before the service can work. */
type Service = { id: string; title: string; demo?: boolean; installed?: boolean; fields: readonly SettingName[]; needs: readonly SettingName[] }
/** How Integrações lists the services. Each one opens on its own page. */
export const settingAreas = [
  // Used by the addresses below and by the online store.
  { name: "Contas", services: [
    { id: "cloudflare", title: "Cloudflare", installed: true, fields: ["CLOUDFLARE_TOKEN"], needs: ["CLOUDFLARE_TOKEN"] },
  ] },
  // Only the Windows package opens the network listener.
  { name: "Acesso às telas", services: [
    { id: "network", title: "Telas na rede (HTTPS)", installed: true, fields: ["NETWORK_DOMAIN", "NETWORK_ADAPTER"], needs: ["NETWORK_DOMAIN"] },
    { id: "couriers", title: "Entregadores fora do restaurante", installed: true, fields: ["COURIER_DOMAIN"], needs: ["COURIER_DOMAIN"] },
    { id: "managers", title: "Gerência fora do restaurante", installed: true, fields: ["MANAGER_DOMAIN", "MANAGER_TEAM", "MANAGER_AUDIENCE"], needs: ["MANAGER_DOMAIN", "MANAGER_TEAM", "MANAGER_AUDIENCE"] },
  ] },
  { name: "Loja online", services: [
    { id: "store", title: "Endereço da loja online", fields: ["STORE_LISTENER", "STORE_DOMAIN", "STORE_COPY"], needs: [] },
    { id: "mercado-pago", title: "Mercado Pago", fields: ["MERCADO_PAGO_PIX", "MERCADO_PAGO_TOKEN", "MERCADO_PAGO_EMAIL", "MERCADO_PAGO_SECRET"], needs: ["MERCADO_PAGO_TOKEN", "MERCADO_PAGO_EMAIL"] },
    { id: "email", title: "Códigos por e-mail da loja (Resend)", fields: ["RESEND_API_KEY", "STORE_EMAIL_FROM", "STORE_EMAIL_DAILY_LIMIT"], needs: ["RESEND_API_KEY", "STORE_EMAIL_FROM"] },
    { id: "store-map", title: "Mapa da loja (Google)", fields: ["STORE_MAPS_KEY", "STORE_MAPS_DAILY_LIMIT"], needs: ["STORE_MAPS_KEY"] },
  ] },
  { name: "WhatsApp", services: [
    { id: "whatsapp-live", title: "Atendente do WhatsApp", installed: true, fields: ["WA_LIVE_OPENAI_KEY", "WA_LIVE_PHONES", "WA_LIVE_MODE", "WA_LIVE_CONSENT", "WA_LIVE_STORE", "WA_LIVE_BUDGET_USD", "WA_LIVE_DAILY_SENDS", "WA_LIVE_KEEP_DAYS",
      "WA_LIVE_DOMAIN", "WA_LIVE_ACCOUNT_KEY", "WA_LIVE_NUMBER", "WA_LIVE_PROFILE", "WA_LIVE_ACCOUNT", "WA_LIVE_SEND_KEY", "WA_LIVE_WEBHOOK_SECRET", "WA_LIVE_WEBHOOK"],
      needs: ["WA_LIVE_PHONES", "WA_LIVE_DOMAIN", "WA_LIVE_PROFILE", "WA_LIVE_ACCOUNT", "WA_LIVE_SEND_KEY", "WA_LIVE_WEBHOOK_SECRET", "WA_LIVE_OPENAI_KEY"] },
  ] },
  { name: "Entregas", services: [
    { id: "restaurant", title: "Localização do restaurante", fields: ["RESTAURANT_POINT"], needs: ["RESTAURANT_POINT"] },
    { id: "google", title: "Google Maps (demonstração)", fields: ["GOOGLE_MAPS_API_KEY", "GOOGLE_GEOCODER_DAILY_LIMIT"], needs: ["GOOGLE_MAPS_API_KEY"] },
  ] },
  // Simulated assistance and the WhatsApp pilot work only on demo databases.
  { name: "Testes", services: [
    { id: "ai", title: "OpenAI (simulação)", demo: true, fields: ["PRIMOS_AI_MODE", "PRIMOS_AI_BUDGET_USD"], needs: [] },
    { id: "whatsapp", title: "WhatsApp · teste de conexão", demo: true, fields: ["ACTION_CONNECT_KEY", "ACTION_PROFILE", "ACTION_ACCOUNT",
      "ACTION_TEST_PHONE", "ACTION_WEBHOOK_SECRET", "WA_RELAY_URL", "WA_RELAY_KEY", "WA_RELAY_TOKEN", "ACTION_REPLY_KEY", "WA_OPENAI_KEY"], needs: ["ACTION_CONNECT_KEY", "ACTION_PROFILE", "ACTION_ACCOUNT"] },
  ] },
] as const satisfies readonly { name: string; services: readonly Service[] }[]
export type ServiceId = typeof settingAreas[number]["services"][number]["id"]
export const settingGroups: readonly (Service & { id: ServiceId })[] = settingAreas.flatMap(area => area.services as readonly (Service & { id: ServiceId })[])

/** What the Cloudflare token must be allowed to do, by what uses it. The screen and the refusals read it from here. */
export const cloudflareUses = [
  { id: "names", name: "Todos os endereços", permissions: ["Zona → Zona → Ler", "Zona → DNS → Editar"], settings: ["NETWORK_DOMAIN", "COURIER_DOMAIN", "MANAGER_DOMAIN", "STORE_DOMAIN", "WA_LIVE_DOMAIN"] },
  { id: "tunnels", name: "Entregadores, gerência, loja online e WhatsApp", permissions: ["Conta → Cloudflare Tunnel → Editar"], settings: ["COURIER_DOMAIN", "MANAGER_DOMAIN", "STORE_DOMAIN", "WA_LIVE_DOMAIN"] },
  { id: "copy", name: "Cardápio com este computador desligado", permissions: ["Conta → Workers Scripts → Editar", "Conta → Workers KV Storage → Editar", "Zona → Workers Routes → Editar"], settings: ["STORE_COPY"] },
] as const satisfies readonly { id: string; name: string; permissions: readonly string[]; settings: readonly SettingName[] }[]
export const permissionsFor = (id: typeof cloudflareUses[number]["id"]) => cloudflareUses.find(use => use.id === id)!.permissions
export const tokenMissing = "Informe o token em Integrações → Cloudflare."

/** unreadable: saved, but encrypted with another computer's key file, so it must be entered again. */
export type SettingState = { state: "empty" | "saved" | "unreadable"; value?: string; updatedAt?: string }
export type SettingsView = {
  /** May change values: the server computer, or a phone approved for the managers' address. */
  local: boolean
  /** Opened through the managers' address, which some of these values can close. */
  remote: boolean
  fields: Partial<Record<SettingName, SettingState>>
  network: NetworkStatus
  tunnel: TunnelStatus
  managerTunnel: TunnelStatus
  storeTunnel: TunnelStatus
  whatsappTunnel?: TunnelStatus
  whatsappWebhook?: WebhookStatus
  storeCopy: CopyStatus
}
/** null removes the saved value. */
export type SettingChanges = Partial<Record<SettingName, string | null>>

/** Where a service stands, in a few words. warn: someone has to act on it. */
export function serviceState(id: ServiceId, view: SettingsView): { text: string; warn?: boolean } {
  const { fields, needs } = settingGroups.find(group => group.id === id)!, state = (name: SettingName) => view.fields[name]?.state ?? "empty"
  if (fields.some(name => state(name) === "unreadable")) return { text: "Informe novamente", warn: true }
  const link = id === "network" ? view.network : id === "couriers" ? view.tunnel : id === "managers" ? view.managerTunnel : id === "store" ? view.storeTunnel : id === "whatsapp-live" ? view.whatsappTunnel : undefined
  if (link?.problem || (id === "whatsapp-live" && view.whatsappWebhook?.problem) || (id === "store" && view.storeCopy.problem)) return { text: "Com problema", warn: true }
  if (link?.phase === "working") return { text: "Conectando…" }
  if (link?.origin && id !== "whatsapp-live") return { text: "Funcionando" }
  if (id === "store") return { text: view.fields.STORE_LISTENER?.value === "on" ? "Ligada neste computador" : "Desligada" }
  if (id === "whatsapp-live" && ["review", "on"].includes(view.fields.WA_LIVE_MODE?.value ?? "off")) return { text: view.fields.WA_LIVE_PHONES?.value === "todos" ? "Ligado para todos" : "Ligado para números escolhidos" }
  if (id === "ai") return { text: view.fields.PRIMOS_AI_MODE?.value === "off" ? "Desligada" : "Simulada" }
  const saved = needs.filter(name => state(name) === "saved").length
  return saved === needs.length ? { text: "Configurado" } : saved ? { text: "Incompleto", warn: true } : { text: "Não configurado" }
}
