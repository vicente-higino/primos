import { Hono } from "hono"
import { RESPONSE_ALREADY_SENT } from "@hono/node-server/utils/response"
import { terminals } from "../../src/terminals.ts"
import { CashError } from "../cash.ts"
import { PaymentError } from "../payments/config.ts"
import { CustomerError } from "../customers.ts"
import { RepeatError } from "../once.ts"
import { DeliveryConflict, DeliveryError } from "../delivery.ts"
import { startDraftCleanup } from "../drafts.ts"
import { InventoryError } from "../inventory.ts"
import { startPrinting, stopPrinting } from "../printing/worker.ts"
import { BackupError } from "../backups.ts"
import { UpdateError } from "../releaseFile.ts"
import { ImportError } from "../exports.ts"
import { pauseWhileRestoring, startBackups } from "../restore.ts"
import { subscribe } from "../live.ts"
import { homeAddress, shareApi } from "../network.ts"
import { version } from "../paths.ts"
import { ManagementError } from "../manager.ts"
import { ApprovalError } from "../approval.ts"
import { MenuConflict, MenuInvalid } from "../menu.ts"
import { CorrectionError } from "../orders.ts"
import { registerAccess } from "./auth.ts"
import { registerCatalog } from "./catalog.ts"
import { InputError, loopbackHosts, peer, type Env } from "./context.ts"
import { registerFinancial } from "./financial.ts"
import { FinanceError } from "../financial/common.ts"
import { registerManagement } from "./management.ts"
import { registerAddresses, registerBaseMap } from "./maps.ts"
import { registerMarketplace } from "./ifood.ts"
import { MarketplaceError } from "../ifood/intake.ts"
import { simulator } from "../ifood/simulator.ts"
import { startMarketplace, stopMarketplace } from "../ifood/worker.ts"
import { startReplies, stopReplies } from "../messaging/replies.ts"
import { registerData } from "./data.ts"
import { registerCrm } from "./crm.ts"
import { CrmError, LimitError } from "../crm/common.ts"
import { startCrm } from "../crm/worker.ts"
import { registerDrafts } from "./drafts.ts"
import { registerHealth } from "./health.ts"
import { registerGuide } from "./guide.ts"
import { registerMessaging } from "./messaging.ts"
import { registerOrders } from "./orders.ts"
import { registerPayments } from "./payments.ts"
import { registerAgentAccess, registerPrintAgents } from "./printAgents.ts"
import { registerPrinters } from "./printers.ts"
import { registerQueue } from "./queue.ts"
import { registerSettings } from "./settings.ts"
import { registerWhatsapp } from "./whatsapp.ts"
import { startWhatsapp, stopWhatsapp } from "../messaging/live/worker.ts"
import { registerSettlement } from "./settlement.ts"
import { registerStations } from "./stations.ts"
import { registerStore } from "./store.ts"
import { registerTotem } from "./totem.ts"
import { StoreError } from "../store/state.ts"
import { startStoreWorker, startStore, stopStoreWorker } from "../store/worker.ts"

export function jsonHeaders(tls: boolean) {
  return {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-frame-options": "SAMEORIGIN",
    ...(tls ? { "strict-transport-security": "max-age=31536000" } : {}),
  }
}

const duplicates = new Map([
  ["/api/orders", "Este pedido já foi registrado. Confira a fila."],
  ["/api/inventory", "Cadastro já existente."],
  ["/api/financial", "Registro já existente. Atualize a tela."],
  ["/api/crm", "Registro já existente. Atualize a tela."],
  ["/api/online", "Registro já existente. Atualize a tela."],
  ["/api/delivery", "Entregador já cadastrado."],
  ["/api/manager", "Este cadastro já existe. Atualize a tela."],
  ["/api/printers/agents", "Já existe um computador com este nome."],
  ["/api/printers", "Nome de impressora ou solicitação já registrada."],
  ["/api/cash", "Caixa já aberto ou pagamento já registrado."],
])

export function createApp(options: {
  demo: boolean; tls: boolean; checkDatabase: () => Promise<unknown>
}) {
  // The listening service owns the queue. In-process node:test handlers use explicit worker steps.
  const live = !process.env.NODE_TEST_CONTEXT
  const workers = {
    start() {
      if (!live) return
      startPrinting()
      startStoreWorker()
      if (options.demo) {
        startMarketplace(simulator)
        startReplies()
      } else startWhatsapp()
    },
    stop() {
      stopPrinting()
      stopStoreWorker()
      stopMarketplace()
      stopReplies()
      stopWhatsapp()
    },
  }
  workers.start()
  if (live && !options.demo) startBackups()
  if (live) startDraftCleanup()
  if (live) startCrm()
  if (live) startStore()
  const app = new Hono<Env>()
  const headers = jsonHeaders(options.tls)
  app.notFound(c => c.json({ error: "Não encontrado." }, 404))
  app.onError((error, c) => {
    const path = c.req.path
    if (error instanceof InputError) return c.json({ error: error.message }, error.status)
    if (error instanceof ApprovalError) return c.json({ error: error.message }, error.status)
    if (error instanceof LimitError) return c.json({ error: error.message }, 403)
    if (error instanceof MenuConflict) {
      const message = path === "/api/menu" ? "Reabra o produto antes de publicar."
        : path.startsWith("/api/menu/") ? "Confira a prévia de novo."
        : path === "/api/corrections" ? "Reabra o pedido." : "Revise o pedido."
      return c.json({ error: "O cardápio mudou. " + message }, 409)
    }
    if (error instanceof DeliveryConflict) return c.json({ error: error.message, code: error.code }, 409)
    if (error instanceof MenuInvalid || error instanceof DeliveryError || (error instanceof CrmError && path === "/api/orders"))
      return c.json({ error: error.message }, path === "/api/orders" || path === "/api/menu" ? 400 : 409)
    if (error instanceof StoreError || error instanceof CorrectionError || error instanceof CashError || error instanceof PaymentError || error instanceof CrmError || error instanceof FinanceError || error instanceof RepeatError || error instanceof InventoryError
      || error instanceof ManagementError || error instanceof CustomerError || error instanceof MarketplaceError
      || error instanceof BackupError || error instanceof ImportError || error instanceof UpdateError)
      return c.json({ error: error.message }, 409)
    const duplicate = duplicates.get(path)
    if (duplicate && "code" in error && error.code === "P2002") return c.json({ error: duplicate }, 409)
    if (c.var.audit && c.req.method === "POST" && path === "/api/orders")
      return c.json({ error: "Não foi possível salvar o pedido." }, 500)
    if (c.var.audit && c.req.method === "PATCH" && path.startsWith("/api/orders/"))
      return c.json({ error: path.endsWith("/status") ? "Não foi possível atualizar o pedido." : "Não foi possível atualizar o preparo." }, 500)
    return c.json({ error: "Serviço temporariamente indisponível" }, 503)
  })

  app.use("*", async (c, next) => {
    await next()
    if (c.res !== RESPONSE_ALREADY_SENT)
      for (const [key, value] of Object.entries(headers)) {
        if (key === "content-type" && c.res.headers.has(key) && !c.res.headers.get(key)?.startsWith("application/json")) continue
        if (key === "cache-control" && c.res.headers.has(key)) continue
        c.res.headers.set(key, value)
      }
  })
  app.use("/api/*", pauseWhileRestoring)
  app.get("/api/health", async (c, next) => {
    if (c.req.method === "HEAD") return next()
    await options.checkDatabase()
    return c.json({ ok: true, database: "connected", demo: options.demo, version, terminals })
  })
  // The clock icon and the shortcuts open this, so they follow the domain saved in Gestão.
  app.get("/api/open", async (c, next) => {
    if (c.req.method === "HEAD") return next()
    return c.redirect(loopbackHosts.has(peer(c)) ? await homeAddress() : "/")
  })
  registerBaseMap(app)
  registerAgentAccess(app)
  registerAccess(app)
  // Hono otherwise maps HEAD to GET, including the long-lived stream.
  app.use("/api/*", async (c, next) => {
    if (c.req.method === "HEAD") return c.notFound()
    await next()
  })
  app.get("/api/events", c => {
    const { device, staff, sessionHash } = c.var
    subscribe(c.env.outgoing, device.id, staff ? sessionHash : undefined)
    return RESPONSE_ALREADY_SENT
  })
  registerQueue(app)
  registerAddresses(app)
  registerCatalog(app)
  if (options.demo) {
    registerMessaging(app)
    registerGuide(app)
    registerMarketplace(app)
  }
  registerWhatsapp(app, options.demo)
  registerOrders(app, options.demo)
  registerDrafts(app, options.demo)
  registerSettlement(app)
  registerPayments(app)
  registerStations(app)
  registerPrinters(app)
  registerPrintAgents(app)
  registerManagement(app, options.demo)
  registerFinancial(app)
  registerCrm(app)
  registerStore(app)
  registerTotem(app)
  registerHealth(app, options.demo)
  registerSettings(app, options.demo)
  registerData(app, options.demo, workers)
  shareApi(app.fetch)
  return app
}
