import { z } from "zod"
import { settingField, settingNames, type SettingName, type SettingsView } from "../../src/settings.ts"
import { accountKey, type ConnectAnswer } from "../../src/whatsapp/model.ts"
import { ordersChanged } from "../live.ts"
import { managerTunnelStatus, syncManagerTunnel } from "../managerTunnel.ts"
import { syncTunnel, tunnelStatus } from "../tunnel.ts"
import { syncProvider } from "../store/charges.ts"
import { storeCopyStatus, syncStoreCopy } from "../store/copy.ts"
import { syncStoreDoor } from "../store/door.ts"
import { storeTunnelStatus, syncStoreTunnel } from "../store/tunnel.ts"
import { networkStatus, refreshWays, syncNetwork } from "../network.ts"
import { checkAccount } from "../payments/mercadoPago.ts"
import { availableSettings, saveSettings, settingStates, settingValues } from "../settings.ts"
import { removeReview, reviewPage, usageReport } from "../messaging/ai/review.ts"
import { key } from "./common.ts"
import { inboxAccess } from "./messaging.ts"
import { checkConnection } from "./actionConnect.ts"
import { liveConfig, liveProblem } from "../messaging/live/config.ts"
import { connectAccount, webhookStatus } from "../messaging/live/connect.ts"
import { checkAccount as checkWhatsapp } from "../messaging/live/provider.ts"
import { syncWhatsappTunnel, whatsappTunnelStatus } from "../messaging/live/tunnel.ts"
import { InputError, operator, outside, parse, readJson, trusted, type Api, type RequestContext } from "./context.ts"

const changes = z.strictObject({
  values: z.partialRecord(z.enum(settingNames), z.string().trim().max(512).nullable())
    .refine(values => Object.keys(values).length > 0),
})

const domainNames = ["NETWORK_DOMAIN", "COURIER_DOMAIN", "MANAGER_DOMAIN", "STORE_DOMAIN", "WA_LIVE_DOMAIN"] as const
/** One name leads to one place. A second use would take the DNS record of the first. */
function checkDomains(values: Partial<Record<SettingName, string | null>>, now: Partial<Record<SettingName, string>>) {
  const used = domainNames.map(name => values[name] === undefined ? now[name] : values[name]).filter(Boolean)
  if (domainNames.some(name => values[name]) && new Set(used).size < used.length) throw new InputError("Este nome já é usado por outro endereço do Primos. Escolha outro.")
}

// Credentials must not cross the LAN, which may use plain HTTP.
function localOperator(c: RequestContext) {
  const { actor, deviceId } = operator(c, "settings.manage", true)
  if (!trusted(c)) throw new InputError("Altere as integrações no computador do servidor.", 403)
  return { actor, deviceId }
}

export function registerSettings(app: Api, demo: boolean) {
  const view = async (c: RequestContext): Promise<SettingsView> => ({ local: trusted(c), remote: !!outside(c), fields: await settingStates(demo), network: networkStatus(), tunnel: tunnelStatus(), managerTunnel: managerTunnelStatus(), storeTunnel: storeTunnelStatus(), storeCopy: storeCopyStatus(), whatsappTunnel: whatsappTunnelStatus(), whatsappWebhook: await webhookStatus() })
  app.get("/api/settings", async c => {
    operator(c, "settings.manage", true)
    return c.json(await view(c))
  })
  // Windows takes a second or two to answer, so this is apart from the settings, which every page of Integrações waits for.
  app.get("/api/settings/network", async c => {
    operator(c, "settings.manage", true)
    await refreshWays(60_000)
    return c.json({ ways: networkStatus().ways })
  })
  app.post("/api/settings", async c => {
    const by = localOperator(c)
    const { values } = parse(changes, await readJson(c))
    const available = availableSettings(demo)
    for (const name of settingNames) {
      const value = values[name]
      if (value === undefined) continue
      if (!available.includes(name)) throw new InputError()
      if (value !== null && !settingField(name).pattern.test(value))
        throw new InputError(settingField(name).label + ": " + settingField(name).invalid)
    }
    const now = await settingValues()
    checkDomains(values, now)
    // The store's map key is sent to every visitor. The one of the address search must never be.
    const [open, own] = (["STORE_MAPS_KEY", "GOOGLE_MAPS_API_KEY"] as const).map(name => values[name] === undefined ? now[name] : values[name])
    if (open && open === own) throw new InputError("O mapa da loja precisa de uma chave só dele. A da busca de endereços não pode aparecer na internet.")
    // Anything missing keeps it off, and a value taken away while it is on turns it off by itself.
    const mode = values.WA_LIVE_MODE ?? now.WA_LIVE_MODE
    if (values.WA_LIVE_MODE && values.WA_LIVE_MODE !== "off") {
      if (demo) throw new InputError("Esta base é de demonstração e não atende clientes reais.", 409)
      const problem = liveProblem(Object.fromEntries(settingNames.map(name => [name, (values[name] === undefined ? now[name] : values[name]) ?? undefined])))
      if (problem) throw new InputError("Para ligar o atendente, complete a configuração. " + problem)
    }
    if (values.WA_LIVE_PHONES === "todos" && mode && mode !== "off" && now.WA_LIVE_PHONES !== "todos" && values.WA_LIVE_MODE === undefined)
      throw new InputError("Desligue o atendente antes de abrir para todos, e ligue de novo quando a equipe estiver pronta.")
    if (values.MERCADO_PAGO_PIX === "on" || now.MERCADO_PAGO_PIX === "on") {
      const missing = (["MERCADO_PAGO_TOKEN", "MERCADO_PAGO_EMAIL"] as const).some(name => !(values[name] === undefined ? now[name] : values[name]))
      if (missing && (values.MERCADO_PAGO_PIX ?? now.MERCADO_PAGO_PIX) === "on") throw new InputError("Para ligar, salve o access token e o e-mail do restaurante. Para remover, desligue antes.")
    }
    await saveSettings(values, by)
    if ("NETWORK_DOMAIN" in values || "NETWORK_ADAPTER" in values || "CLOUDFLARE_TOKEN" in values) void syncNetwork()
    if ("COURIER_DOMAIN" in values || "CLOUDFLARE_TOKEN" in values) void syncTunnel()
    if (["MANAGER_DOMAIN", "MANAGER_TEAM", "MANAGER_AUDIENCE", "CLOUDFLARE_TOKEN"].some(name => name in values)) void syncManagerTunnel()
    if ("STORE_LISTENER" in values || "STORE_DOMAIN" in values) await syncStoreDoor()
    if ("STORE_LISTENER" in values || "STORE_DOMAIN" in values || "CLOUDFLARE_TOKEN" in values) void syncStoreTunnel()
    if (["STORE_COPY", "STORE_LISTENER", "STORE_DOMAIN", "CLOUDFLARE_TOKEN"].some(name => name in values)) void syncStoreCopy()
    if (Object.keys(values).some(name => name.startsWith("WA_LIVE_") || name === "CLOUDFLARE_TOKEN")) void syncWhatsappTunnel()
    if (Object.keys(values).some(name => name.startsWith("MERCADO_PAGO"))) await syncProvider()
    ordersChanged()
    return c.json(await view(c))
  })
  app.post("/api/settings/network/retry", async c => {
    localOperator(c)
    void syncNetwork()
    void syncTunnel()
    void syncManagerTunnel()
    void syncStoreTunnel()
    void syncStoreCopy()
    void syncWhatsappTunnel()
    return c.json(await view(c))
  })
  // Reads the account of the saved key. Runs only when the operator asks.
  app.post("/api/settings/mercado-pago/check", async c => {
    localOperator(c)
    const { MERCADO_PAGO_TOKEN: token } = await settingValues()
    if (!token) throw new InputError("Salve o access token antes de conferir.")
    let account
    try { account = await checkAccount(token) } catch { throw new InputError("O Mercado Pago não respondeu ou recusou o access token.", 409) }
    if (account.site_id && account.site_id !== "MLB") throw new InputError("Esta conta do Mercado Pago não é do Brasil.", 409)
    return c.json({ name: account.nickname ?? "" })
  })
  // Prepares Action Connect with the account's key, which is saved encrypted and never logged or returned.
  app.post("/api/settings/whatsapp-live/connect", async c => {
    const by = localOperator(c)
    if (demo) throw new InputError("Esta base é de demonstração e não atende clientes reais.", 409)
    const body = parse(z.strictObject({ key: z.string().trim().regex(accountKey), account: z.string().regex(settingField("WA_LIVE_ACCOUNT").pattern).optional(), domain: z.string().trim().regex(settingField("WA_LIVE_DOMAIN").pattern).optional() }),
      await readJson(c), "Confira a chave, que começa com ak_live_, e o endereço.")
    const now = await settingValues()
    checkDomains({ WA_LIVE_DOMAIN: body.domain }, now)
    const result = await connectAccount(body, now, AbortSignal.timeout(40_000), fetch)
    if (result.ask) return c.json(result satisfies ConnectAnswer)
    await saveSettings(result.changes, by)
    void syncWhatsappTunnel()
    ordersChanged()
    return c.json({ ask: null, view: await view(c) } satisfies ConnectAnswer)
  })
  // Asks Action Connect about the saved account. Sends nothing, and works while the agent is off.
  app.post("/api/settings/whatsapp-live/check", async c => {
    localOperator(c)
    if (demo) throw new InputError("Esta base é de demonstração e não atende clientes reais.", 409)
    const values = await settingValues(), problem = liveProblem(values)
    if (problem) throw new InputError(problem)
    const result = await checkWhatsapp(liveConfig({ ...values, WA_LIVE_MODE: "review" })!, AbortSignal.timeout(15_000), fetch)
    if (!result.ok) throw new InputError(result.problem + ".", 409)
    return c.json({ ok: true })
  })
  if (demo) {
    app.get("/api/settings/ai/usage", async c => {
      operator(c, "settings.manage", true)
      return c.json(await usageReport())
    })
    app.get("/api/settings/ai/reviews", async c => {
      operator(c, "settings.manage", true)
      inboxAccess(c)
      const { before } = parse(z.strictObject({ before: z.coerce.number().pipe(key).optional() }), c.req.query())
      return c.json(await reviewPage(before))
    })
    app.post("/api/settings/ai/reviews/remove", async c => {
      const by = localOperator(c)
      inboxAccess(c)
      const { id } = parse(z.strictObject({ id: key }), await readJson(c))
      await removeReview(id, by)
      return c.json({ ok: true })
    })
  }
  // Reads the provider's account with the saved key. Runs only when the operator asks.
  if (demo) app.post("/api/settings/whatsapp/check", async c => {
    localOperator(c)
    const { ACTION_CONNECT_KEY, ACTION_PROFILE, ACTION_ACCOUNT } = await settingValues()
    if (!ACTION_CONNECT_KEY || !ACTION_PROFILE || !ACTION_ACCOUNT)
      throw new InputError("Salve a chave de leitura, o perfil e a conta antes de conferir.")
    try { await checkConnection({ ACTION_CONNECT_KEY, ACTION_PROFILE, ACTION_ACCOUNT }) }
    catch { throw new InputError("Não foi possível verificar a conta e o perfil na Action Connect.", 409) }
    return c.json({ ok: true })
  })
}
