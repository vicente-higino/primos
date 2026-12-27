import { expect, test, type Locator } from "@playwright/test"
import type { RestaurantOrder } from "../../src/domain"
import { randomUUID } from "node:crypto"
import { menuVersion, session, signIn } from "./session"

test("Entregas takes a delivery order and stays on the queue", async ({ page, hasTouch }, info) => {
  const errors: string[] = []
  page.on("pageerror", error => errors.push(error.message))
  const headers = await signIn(page)
  const tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click()
  const button = (name: string | RegExp, scope: Locator = page.locator("body")) => scope.getByRole("button", { name, exact: true })
  const dialog = page.getByRole("dialog")
  const type = (name: string) => dialog.getByRole("group", { name: "Tipo" }).getByRole("button", { name, exact: true })
  const details = async () => { if (!await type("Entrega").isVisible()) await tap(dialog.getByRole("button", { name: /^Dados/ })) }
  const close = async () => { await page.keyboard.press("Escape"); await expect(dialog).toHaveCount(0) }
  const customer = "Entrega Fictícia " + info.project.name

  // Looking at the delivery form must not turn the next counter order into a delivery.
  await tap(button("Entregas"))
  await tap(button("Nova entrega"))
  await expect(type("Entrega")).toHaveAttribute("aria-pressed", "true")
  await close()
  await tap(button("Pedidos"))
  await tap(button("Novo pedido"))
  await details()
  await expect(type("Entrega")).toHaveAttribute("aria-pressed", "false")
  await close()

  await tap(button("Entregas"))
  const open = button("Nova entrega")
  expect((await open.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath("entregas.png") })
  await tap(open)
  await expect(dialog.getByRole("group", { name: "Canal" }).getByRole("button", { name: "Telefone", exact: true })).toHaveAttribute("aria-pressed", "true")
  await dialog.getByLabel("Nome ou identificação").fill(customer)
  await close()
  await expect(button("Nova entrega")).toHaveCount(0)
  await tap(button("Continuar pedido"))
  await details()
  await dialog.getByLabel("Telefone", { exact: true }).fill(info.project.name === "phone" ? "21977770011" : "21977770012")
  await dialog.getByLabel("Endereço").fill("Rua Fictícia, 40")
  await page.screenshot({ path: info.outputPath("form.png") })
  await tap(button("Escolher itens", dialog))
  await tap(button("Adicionar " + session.draft.lines[0].name, dialog))
  const next = button("Ver pedido", dialog)
  if (await next.isVisible()) await tap(next)
  await tap(button("Continuar", dialog))
  await tap(dialog.getByRole("group", { name: "Recebimento" }).getByRole("button", { name: /^Pix/ }))
  await tap(button("Adicionar à fila", dialog))

  // Saved: still on Entregas, with the new delivery waiting for a courier.
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole("heading", { name: "Entregas", exact: true })).toBeVisible()
  await expect(page.getByText("Entrega adicionada à fila.")).toBeVisible()
  await expect(page.getByRole("article").filter({ hasText: customer })).toContainText("Rua Fictícia, 40")
  await expect(button("Nova entrega")).toBeVisible()
  const orders: RestaurantOrder[] = await (await page.request.get("/api/orders", { headers })).json()
  expect(orders.filter(order => order.customer === customer)).toEqual([expect.objectContaining({ orderType: "Delivery", source: "Phone", paid: false,
    delivery: expect.objectContaining({ collection: "pix", state: "waiting" }) })])
  expect(errors).toEqual([])
})

test("a departure recorded by mistake is undone from the message and from Mais", async ({ page, hasTouch }, info) => {
  const headers = await signIn(page)
  const tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click()
  const send = async (path: string, data: unknown) => {
    const response = await page.request.post(path, { headers, data })
    expect(response.ok(), path + " " + await response.text()).toBe(true)
    return response.json()
  }
  const name = "Entregador Engano " + info.project.name
  await send("/api/delivery", { action: "add", name })
  const { couriers } = await (await page.request.get("/api/queue", { headers })).json()
  const courierId = couriers.find((c: { name: string }) => c.name === name).id
  // Other files leave couriers here, and more than six turn the buttons into a list.
  // One still holding a delivery cannot be made unavailable.
  const held: RestaurantOrder[] = await (await page.request.get("/api/orders", { headers })).json()
  const busy = new Set(held.filter(o => ["assigned", "dispatched", "failed"].includes(o.delivery?.state ?? "")).map(o => o.delivery!.courierId))
  for (const c of couriers as { id: number; active: boolean }[]) if (c.active && c.id !== courierId && !busy.has(c.id)) await send("/api/delivery", { action: "availability", courierId: c.id, active: false })
  const numbers: string[] = []
  for (let i = 0; i < 2; i++) {
    const now = new Date().toISOString()
    const order: RestaurantOrder = await send("/api/orders", { ...session.draft, id: randomUUID(), menuVersion: await menuVersion(page, headers), createdAt: now, promisedAt: now,
      lines: session.draft.lines.map(line => ({ ...line, id: randomUUID() })), orderType: "Delivery", source: "Phone", customer: "Engano Fictício",
      delivery: { phone: "(21) 97777-0055", address: "Rua Fictícia, 55", reference: "", fee: "5.00", minutes: 30, collection: "cash", tendered: "" } })
    for (const { station } of order.stationTasks) for (const status of ["preparing", "ready"])
      expect((await page.request.patch(`/api/orders/${order.id}/stations/${station}`, { headers, data: { status, revision: 0 } })).ok()).toBe(true)
    await send("/api/delivery", { action: "assign", orderId: order.id, version: 0, courierId })
    numbers.push(order.number)
  }
  await tap(page.getByRole("button", { name: "Entregas", exact: true }))
  const ready = page.getByRole("region", { name: "Prontos para sair" }), road = page.getByRole("region", { name: "Em rota" })
  const row = (scope: Locator, number: string) => scope.getByRole("article").filter({ has: page.getByRole("heading", { name: new RegExp(`^#${number}\\b`) }) })
  const undo = page.getByRole("button", { name: "Desfazer", exact: true })
  // One tap chooses, the message takes it back, and Mais takes the courier off later.
  const free = page.getByRole("region", { name: "Sem entregador" }), choose = () => tap(row(free, numbers[0]).getByRole("button", { name: new RegExp("^" + name) }))
  await tap(row(ready, numbers[0]).getByRole("button", { name: /^Mais ações/ }))
  await tap(row(ready, numbers[0]).getByRole("button", { name: "Tirar entregador" }))
  await expect(page.getByText(`#${numbers[0]} sem entregador`)).toBeVisible()
  await page.screenshot({ path: info.outputPath("escolher.png") })
  await choose()
  await expect(row(ready, numbers[0])).toContainText(name)
  await tap(undo)
  await expect(row(free, numbers[0])).toHaveCount(1)
  await page.waitForTimeout(650)
  await choose()
  await expect(row(ready, numbers[0])).toHaveCount(1)
  await tap(page.getByRole("group", { name: "Saída de " + name }).getByRole("button", { name: "Registrar saída de todos" }))
  for (const number of numbers) await expect(row(road, number)).toHaveCount(1)
  expect((await undo.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await page.screenshot({ path: info.outputPath("desfazer.png") })
  await tap(undo)
  await expect(page.getByText("2 saídas desfeitas")).toBeVisible()
  for (const number of numbers) await expect(row(ready, number)).toContainText(name)
  await expect(undo).toHaveCount(0)

  // One alone, later: the message is gone, and Mais still has it.
  await tap(row(ready, numbers[0]).getByRole("button", { name: "Registrar saída", exact: true }))
  await expect(undo).toBeVisible()
  await tap(page.getByRole("button", { name: /^Para acerto/ }))
  await tap(page.getByRole("button", { name: /^Em aberto/ }))
  await expect(undo).toHaveCount(0)
  await tap(row(road, numbers[0]).getByRole("button", { name: /^Mais ações/ }))
  await tap(row(road, numbers[0]).getByRole("button", { name: "Desfazer saída" }))
  await expect(page.getByText(`Saída de #${numbers[0]} desfeita`)).toBeVisible()
  await expect(row(ready, numbers[0])).toHaveCount(1)
  await tap(row(ready, numbers[0]).getByRole("button", { name: /^Mais ações/ }))
  await expect(row(ready, numbers[0])).toContainText("Saída desfeita")
})
