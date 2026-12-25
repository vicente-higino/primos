import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { randomUUID } from "node:crypto"
import { chromium, expect, test, type APIRequestContext, type BrowserContext, type Locator, type Page } from "@playwright/test"
import type { RestaurantOrder } from "../../src/domain"
import { session } from "./session"

// The real server and database, a real service worker and a browser profile kept on disk between restarts.
type Headers = Record<string, string>
const post = async (request: APIRequestContext, headers: Headers, path: string, data: unknown) => {
  const response = await request.post(path, { headers, data })
  expect(response.ok(), path + " " + await response.text()).toBe(true)
  return response.json()
}

async function desk(request: APIRequestContext, id: string) {
  const { deviceToken, token } = await post(request, {}, "/api/session", { login: session.login, secret: session.secret })
  const headers = { authorization: "Bearer " + deviceToken, "x-staff-session": token }
  await post(request, headers, "/api/manager", { action: "createRole", name: "Entregador " + id, permissions: ["delivery.own"] })
  const { roles } = await (await request.get("/api/manager", { headers })).json()
  const roleId = roles.find((role: { name: string }) => role.name === "Entregador " + id).id
  const accounts = await Promise.all(["ana", "bia"].map(async name => {
    const login = name + "." + id
    const { secret } = await post(request, headers, "/api/manager", { action: "add", login, roleId, courier: { name: login } })
    return { login, secret: secret as string }
  }))
  const { couriers } = await (await request.get("/api/queue", { headers })).json()
  const courier = (login: string) => couriers.find((c: { name: string }) => c.name === login).id as number
  const orders = async (): Promise<RestaurantOrder[]> => (await request.get("/api/orders", { headers })).json()
  const read = async (orderId: string) => (await orders()).find(order => order.id === orderId)!
  const step = async (orderId: string, action: string, fields = {}) =>
    post(request, headers, "/api/delivery", { action, orderId, version: (await read(orderId)).delivery!.version, ...fields })
  async function road(login: string) {
    const version = (await (await request.get("/api/menu", { headers })).json()).version
    const now = new Date().toISOString()
    const order: RestaurantOrder = await post(request, headers, "/api/orders", { ...session.draft, id: randomUUID(), menuVersion: version, createdAt: now, promisedAt: now,
      lines: session.draft.lines.map(line => ({ ...line, id: randomUUID() })), orderType: "Delivery", source: "Phone", customer: "Cliente Secreto " + id,
      delivery: { phone: "(21) 97777-0044", address: "Rua Sigilosa, 44", reference: "", fee: "5.00", minutes: 30, collection: "cash", tendered: "" } })
    for (const { station } of order.stationTasks) for (const status of ["preparing", "ready"])
      expect((await request.patch(`/api/orders/${order.id}/stations/${station}`, { headers, data: { status, revision: 0 } })).ok()).toBe(true)
    await step(order.id, "assign", { courierId: courier(login) })
    await step(order.id, "depart")
    return read(order.id)
  }
  return { headers, accounts, courier, read, step, road }
}

async function enter(page: Page, { login, secret }: { login: string; secret: string }) {
  await page.getByLabel("Usuário").fill(login)
  await page.getByLabel("Senha", { exact: true }).fill(secret)
  await page.getByRole("button", { name: "Entrar", exact: true }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Entregas · " + login })).toBeVisible()
}
const stopOf = (page: Page, order: RestaurantOrder) => page.getByRole("article").filter({ hasText: "#" + order.number })
const rowOf = (page: Page, order: RestaurantOrder, text = "") => page.getByRole("listitem").filter({ hasText: "#" + order.number + " · " + text })
const delivered = (order: RestaurantOrder) => order.delivery!.events.filter(event => event.state === "delivered").length

test.describe("a courier without signal", () => {
  let profile = "", context: BrowserContext, page: Page, tap: (loc: Locator) => Promise<void>
  const launch = async (info: { project: { use: object } }) => {
    const { viewport, isMobile, hasTouch, baseURL } = info.project.use as Record<string, never>
    context = await chromium.launchPersistentContext(profile, { viewport, isMobile, hasTouch, baseURL })
    page = context.pages()[0] ?? await context.newPage()
    tap = loc => hasTouch ? loc.tap() : loc.click()
  }
  test.beforeEach(async ({}, info) => { // eslint-disable-line no-empty-pattern
    profile = mkdtempSync(join(tmpdir(), "primos-courier-"))
    await launch(info)
  })
  test.afterEach(async () => {
    await context.close()
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })
  async function deliver(order: RestaurantOrder) {
    const stop = stopOf(page, order)
    await tap(stop.getByRole("button", { name: "Registrar entrega" }))
    await stop.getByLabel("Dinheiro recebido (R$)").fill("500,00")
    await tap(stop.getByRole("button", { name: "Confirmar entrega" }))
  }

  test("airplane mode, a reload and a browser restart keep the record and send it once", async ({ request }, info) => {
    test.setTimeout(60_000)
    const staff = await desk(request, "aviao-" + info.project.name), [ana] = staff.accounts
    const [order, failed] = [await staff.road(ana.login), await staff.road(ana.login)]
    await page.goto("/")
    await enter(page, ana)
    await expect(stopOf(page, order)).toContainText("Rua Sigilosa, 44")
    await page.evaluate(async () => { await navigator.serviceWorker.ready })
    await expect.poll(() => page.evaluate(async () => !!await caches.match("/"))).toBe(true)

    await context.setOffline(true)
    await deliver(order)
    await expect(rowOf(page, order, "Entrega")).toContainText("Aguardando envio")
    await page.reload()
    await expect(rowOf(page, order, "Entrega")).toContainText("Aguardando envio")
    const stop = stopOf(page, failed)
    await expect(stop).toContainText("Endereço e telefone indisponíveis sem conexão.")
    await page.screenshot({ path: info.outputPath("offline.png"), fullPage: true })

    // Reopened without signal, another delivery can still be recorded, with what to collect.
    await expect(stop).toContainText("Cobrar")
    await tap(stop.getByRole("button", { name: "Tentativa falhou" }))
    await tap(stop.getByRole("button", { name: "Cliente ausente" }))
    await tap(stop.getByRole("button", { name: "Confirmar falha" }))
    await tap(stop.getByRole("button", { name: "Registrar retorno" }))
    await tap(stop.getByRole("button", { name: "Devolvido à loja" }))
    await tap(stop.getByRole("button", { name: "Confirmar retorno" }))
    await expect(page.getByRole("listitem")).toHaveCount(3)

    const kept = await page.evaluate(async () => {
      const steps = await new Promise(done => { const open = indexedDB.open("primos-courier"); open.onsuccess = () => { const all = open.result.transaction("steps").objectStore("steps").getAll(); all.onsuccess = () => done(all.result) } })
      const files = await Promise.all((await caches.keys()).map(async name => (await (await caches.open(name)).keys()).map(entry => new URL(entry.url).pathname)))
      return { data: JSON.stringify([steps, { ...localStorage }]), files: files.flat() }
    })
    for (const secret of ["Secreto", "97777", "Sigilosa"]) expect(kept.data).not.toContain(secret)
    expect(kept.files.filter(path => path !== "/" && !path.startsWith("/assets/"))).toEqual([])
    expect((await staff.read(order.id)).delivery!.state, "the restaurant knows nothing yet").toBe("dispatched")

    await context.close()
    await launch(info)
    await page.goto("/")
    await expect(rowOf(page, order, "Entrega")).toContainText("Confirmado")
    await expect(rowOf(page, failed, "Retorno")).toContainText("Confirmado")
    await expect(page.getByRole("article")).toHaveCount(0)
    const [after, back] = [await staff.read(order.id), await staff.read(failed.id)]
    expect([after.delivery!.state, after.delivery!.tendered, delivered(after), after.paid]).toEqual(["delivered", 500, 1, false])
    expect([back.delivery!.state, back.delivery!.events.slice(-2).map(event => [event.state, event.reason])]).toEqual(["returned", [["failed", "Cliente ausente"], ["returned", "Devolvido à loja"]]])
  })

  test("a lost answer and a flickering signal still record one delivery", async ({ request }, info) => {
    const staff = await desk(request, "sinal-" + info.project.name), [ana] = staff.accounts, order = await staff.road(ana.login)
    await page.goto("/")
    await enter(page, ana)
    // The server receives the step twice and the phone never hears back.
    let lost = 0
    await page.route("**/api/delivery", async route => {
      if (lost === 2) return route.fallback()
      expect((await route.fetch()).status()).toBe(200)
      lost++
      await route.abort("connectionreset")
    })
    await deliver(order)
    const row = rowOf(page, order, "Entrega")
    await expect.poll(() => lost).toBeGreaterThan(0)
    await expect(row).toContainText("Aguardando envio")
    for (let i = 0; i < 3; i++) { await context.setOffline(true); await context.setOffline(false) }
    await expect(row).toContainText("Confirmado", { timeout: 20_000 })
    expect(lost).toBe(2)
    const after = await staff.read(order.id)
    expect([after.delivery!.state, delivered(after), after.delivery!.version]).toEqual(["delivered", 1, order.delivery!.version + 1])
  })

  test("a session that ended keeps the record for its owner only", async ({ request }, info) => {
    test.setTimeout(60_000)
    const staff = await desk(request, "sessao-" + info.project.name), [ana, bia] = staff.accounts
    const order = await staff.road(ana.login)
    await page.goto("/")
    await enter(page, ana)
    await context.setOffline(true)
    await deliver(order)
    await expect(rowOf(page, order)).toContainText("Aguardando envio")
    const ended = await page.evaluate(() => ({ authorization: "Bearer " + localStorage.getItem("primos-device-token-v1"), "x-staff-session": localStorage.getItem("primos-staff")! }))
    expect((await request.delete("/api/session", { headers: ended })).ok()).toBe(true)
    await context.setOffline(false)

    const notice = page.getByText("1 registro de entrega ainda não foi enviado. Entre com a mesma conta para enviar.")
    await expect(notice).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText("#" + order.number)).toHaveCount(0)
    await page.screenshot({ path: info.outputPath("signin.png") })
    await enter(page, bia)
    await expect(page.getByText("Nenhuma entrega atribuída.")).toBeVisible()
    await expect(page.getByRole("listitem")).toHaveCount(0)
    expect((await staff.read(order.id)).delivery!.state).toBe("dispatched")

    await page.getByRole("button", { name: new RegExp("^" + bia.login) }).click()
    await page.getByRole("button", { name: "Sair", exact: true }).click()
    await expect(notice).toBeVisible()
    await enter(page, ana)
    await expect(rowOf(page, order)).toContainText("Confirmado")
    expect(delivered(await staff.read(order.id))).toBe(1)
  })

  test("a delivery changed by the restaurant meanwhile becomes a conflict", async ({ request }, info) => {
    const staff = await desk(request, "conflito-" + info.project.name), [ana, bia] = staff.accounts
    const [moved, known] = [await staff.road(ana.login), await staff.road(ana.login)]
    await page.goto("/")
    await enter(page, ana)
    await context.setOffline(true)
    await deliver(moved)
    await deliver(known)
    await staff.step(moved.id, "fail", { reason: "Avisou por telefone" })
    await staff.step(moved.id, "return", { reason: "Vai sair de novo" })
    await staff.step(moved.id, "assign", { courierId: staff.courier(bia.login) })
    await staff.step(known.id, "deliver", { tendered: "300.00" })
    await context.setOffline(false)
    await expect(rowOf(page, moved)).toContainText("Esta entrega não está mais com você. Avise o restaurante.", { timeout: 20_000 })
    await expect(rowOf(page, known)).toContainText("Situação atual: Entregue.")
    await expect(rowOf(page, known)).toContainText("Dinheiro recebido R$ 500,00")
    await page.screenshot({ path: info.outputPath("conflicts.png"), fullPage: true })
    const [a, b] = [await staff.read(moved.id), await staff.read(known.id)]
    expect([a.delivery!.state, a.delivery!.courierId, b.delivery!.tendered, delivered(b)]).toEqual(["assigned", staff.courier(bia.login), 300, 1])
  })
})
