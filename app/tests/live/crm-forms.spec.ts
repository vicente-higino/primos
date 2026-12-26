import { randomUUID } from "node:crypto"
import { expect, test, type Locator, type Page } from "@playwright/test"
import { always, everyItem } from "../../src/crm/offers"
import { signIn } from "./session"
import { openView } from "../management"

// Forms a manager fills in a customer's profile and around it, and what a role with less access gets instead.
test.use({ actionTimeout: 6_000 })
const button = (scope: Page | Locator, name: string | RegExp) => scope.getByRole("button", { name, exact: typeof name === "string" })

test("balances, rewards, levels, tags, templates and anonymizing", async ({ page, hasTouch }, info) => {
  test.setTimeout(100_000)
  const headers = await signIn(page), tag = info.project.name, phone = tag === "phone" ? "21981110001" : "21981110002"
  const send = async (path: string, data?: object) => { const r = await page.request.fetch("/api/" + path, { headers, data, method: data ? "POST" : "GET" }); expect(r.ok(), path + " " + await r.text()).toBe(true); return r.json() }
  const run = async (action: string, body: object) => (await send("crm", { action, requestId: randomUUID(), ...body })).id as number
  const publish = async (kind: string, name: string, definition: object) => { const id = await run("saveOffer", { kind, name, campaignId: null, definition }); await run("publishOffer", { id, revision: (await send("crm/offers?kinds=" + kind)).find((o: { id: number }) => o.id === id).revision }); return id }
  const programs = [await publish("points", "Pontos " + tag, { rules: always, of: everyItem, minCents: 0, includeFee: false, includeDiscounted: true, includeCashback: false, whenRedeeming: true, methods: [], rounding: "down", holdDays: 0, enrolled: false, term: "pontos", earn: { mode: "amount", cents: 100, points: 1 }, welcome: 0 }),
    await publish("tiers", "Níveis " + tag, { period: "always", days: 365, graceDays: 0, levels: [{ id: "ouro", name: "Ouro", tone: "warning", spentCents: 50_000, orders: 5, points: 100, cashback: 0, benefits: "" }] })]
  await publish("reward", "Doce " + tag, { text: "", instructions: "", points: 50, combine: "together", rules: always, limits: {}, benefits: [{ kind: "amount", cents: 300, of: everyItem }] })
  const name = "Carla Formulários " + tag, customer = await send("customers", { action: "save", profile: { name, phone, addresses: [] } })
  await run("saveSegment", { name: "Lista " + tag, rules: null }).then(id => run("setMembers", { id, add: [customer.id], remove: [] }))
  await run("saveTag", { name: "Etiqueta " + tag, tone: "info", archived: false })
  const tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click()
  const go = async (board: string, area: string, item?: string) => {
    await openView(page, board, tap)
    await tap(button(page.getByRole("group", { name: "Áreas de " + board }), area))
    if (item) await tap(button(page.getByRole("navigation", { name: area }), item))
  }
  const said = (text: string) => expect(page.getByRole("status").filter({ hasText: text }).first()).toBeVisible()
  await page.reload()
  await go("Clientes", "Cadastro", "Clientes")
  await page.getByRole("searchbox").first().fill(phone)
  await tap(button(page, new RegExp(name)))
  await tap(button(page, "Ajustar saldo"))
  const form = page.getByRole("dialog")
  await form.getByLabel("Quantidade").fill("80")
  await form.getByLabel("Motivo", { exact: true }).fill("Cartão antigo")
  await tap(form.getByLabel("É saldo trazido de um controle anterior"))
  await tap(button(form, "Somar").last())
  await said("Saldo ajustado.")
  const profile = async () => send("crm/customers/" + customer.id)
  expect((await profile()).loyalty.points.available).toBe(80)
  await tap(button(page, "Dar recompensa"))
  await tap(button(form, new RegExp("Doce " + tag)))
  await form.getByLabel("Motivo", { exact: true }).fill("Desculpas pelo atraso")
  await tap(button(form, "Dar recompensa"))
  await said("Recompensa entregue.")
  await tap(button(page, "Definir nível"))
  await tap(button(form, "Ouro"))
  await form.getByLabel("Motivo", { exact: true }).fill("Convidado")
  await tap(button(form, "Definir nível"))
  await said("Nível definido.")
  expect((await profile()).loyalty).toMatchObject({ tier: { name: "Ouro" }, grants: [{ name: "Doce " + tag, state: "available" }] })

  await go("Clientes", "Segmentos", "Etiquetas")
  await tap(button(page, "Aplicar em lote"))
  await tap(button(form, "Etiqueta " + tag))
  await tap(button(form, new RegExp("Lista " + tag)))
  await expect(form.getByRole("status")).toContainText("1 cliente")
  await tap(button(form, "Aplicar etiqueta"))
  await said("Etiqueta aplicada.")

  await go("Clientes", "Contato")
  await page.getByRole("region", { name: "Texto de permissão" }).getByRole("textbox").first().fill("Aceito receber ofertas do Primos pelo WhatsApp. " + tag)
  await tap(button(page, "Salvar texto"))
  await said("Texto salvo.")
  await tap(button(page, "Novo modelo"))
  await form.getByLabel("Nome").fill("Pontos " + tag)
  await form.getByLabel("Mensagem").fill("Olá, {primeiro_nome}! {nada}")
  await expect(button(form, "Salvar modelo")).toBeDisabled()
  await form.getByLabel("Mensagem").fill("Olá, {primeiro_nome}!")
  await expect(form.getByText("Prévia com cliente fictício")).toBeVisible()
  await tap(button(form, "Salvar modelo"))
  await said("Modelo salvo.")

  await page.goto("/#/clientes")
  await go("Clientes", "Cadastro", "Clientes")
  if (await button(page, "Voltar à lista").count()) await tap(button(page, "Voltar à lista"))
  await page.getByRole("searchbox").first().fill(phone)
  await tap(button(page, new RegExp(name)))
  await tap(button(page, "Dados"))
  await tap(button(page, "Anonimizar cliente"))
  await form.getByLabel("Pedido ou motivo").fill("Pedido do cliente")
  await form.getByLabel("Digite ANONIMIZAR").fill("anonimizar")
  await tap(button(form, "Anonimizar"))
  await said("Cliente anonimizado.")
  expect(JSON.stringify(await profile())).not.toContain("Formulários")

  // Someone who may only look: no other board, no actions, and the server refuses them too.
  const role = "Consulta " + tag, login = "consulta." + tag, password = "uma-senha-bem-comprida-" + tag
  await send("manager", { action: "createRole", name: role, permissions: ["orders.view", "orders.create", "customers.view"] })
  const { roles } = await send("manager")
  await send("manager", { action: "add", login, roleId: roles.find((r: { name: string }) => r.name === role).id, password })
  const session = await (await page.request.post("/api/session", { headers: { authorization: headers.authorization }, data: { login, secret: password } })).json()
  const less = { authorization: session.deviceToken ? "Bearer " + session.deviceToken : headers.authorization, "x-staff-session": session.token }
  const denied = async (action: string, body: object) => (await page.request.post("/api/crm", { headers: less, data: { action, requestId: randomUUID(), ...body } })).status()
  expect(await denied("adjust", { customerId: customer.id, currency: "points", amount: 5, reason: "x" })).toBe(403)
  expect((await page.request.get("/api/crm/results?from=2026-01-01&to=2026-01-02", { headers: less })).status()).toBe(403)
  await page.evaluate(([device, staff]) => { localStorage.setItem("primos-device-token-v1", device); localStorage.setItem("primos-staff", staff) }, [less.authorization.slice(7), session.token])
  await page.goto("/#/clientes")
  await page.reload()
  const nav = page.getByRole("navigation", { name: "Visualização" })
  await expect(button(nav, "Clientes")).toBeVisible()
  await expect(button(nav, "Promoções")).toHaveCount(0)
  await expect(button(page.getByRole("group", { name: "Áreas de Clientes" }), "Indicadores")).toHaveCount(0)
  await expect(button(page, "Novo cliente")).toHaveCount(0)
  for (const id of programs) { const { revision } = (await send("crm/offers?kinds=points,tiers")).find((o: { id: number }) => o.id === id); await run("setOffer", { id, revision, status: "archived" }) }
})
