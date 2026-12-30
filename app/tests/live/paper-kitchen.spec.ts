import { randomUUID } from "node:crypto"
import { expect, test, type Page } from "@playwright/test"
import { menuVersion, session, signIn } from "./session"
import { openSection, openView } from "../management"

const queue = async (page: Page, headers: Record<string, string>) => (await page.request.get("/api/orders", { headers })).json()

test("without kitchen screens an order needs one Pronto, or none at the table", async ({ page, hasTouch }, info) => {
  const errors: string[] = []
  page.on("pageerror", error => errors.push(error.message))
  const headers = await signIn(page)
  const press = (target: ReturnType<typeof page.getByRole>) => hasTouch ? target.tap() : target.click()
  const create = async (fields: object) => {
    const now = new Date().toISOString()
    const response = await page.request.post("/api/orders", { headers, data: { ...session.draft, menuVersion: await menuVersion(page, headers), createdAt: now, promisedAt: now,
      id: randomUUID(), lines: session.draft.lines.map(line => ({ ...line, id: randomUUID() })), ...fields } })
    expect(response.ok(), await response.text()).toBe(true)
    return response.json()
  }
  try {
    await openView(page, "Gestão", press)
    await openSection(page, "Estações", press)
    const choice = page.getByRole("group", { name: "Como a cozinha recebe os pedidos" })
    await press(choice.getByRole("button", { name: /Só comandas/ }))
    await expect(choice.getByRole("button", { name: /Só comandas/ })).toHaveAttribute("aria-pressed", "true")
    await expect(page.getByText(/Sem impressora de papel para comandas/)).toBeVisible()
    await page.screenshot({ path: info.outputPath("estacoes.png"), fullPage: true })

    const pickup = await create({ customer: "Retirada " + info.project.name }), table = await create({ customer: "Mesa " + info.project.name, orderType: "Dine in" })
    await openView(page, "Pedidos", press)
    const row = (number: string) => page.getByRole("article").filter({ has: page.getByRole("heading", { name: new RegExp(`^#${number}\\b`) }) })
    await expect(row(pickup.number)).toContainText("Na cozinha")
    await expect(row(pickup.number)).not.toContainText("Aguardando")
    await expect(page.getByRole("button", { name: /^Novo\b(?! pedido)/ })).toHaveCount(0)
    for (const button of await row(table.number).getByRole("button").all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(48)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({ path: info.outputPath("pedidos.png"), fullPage: true })

    await press(row(pickup.number).getByRole("button", { name: "Pronto #" + pickup.number }))
    await expect(row(pickup.number).getByRole("button", { name: "Receber e finalizar" })).toBeVisible()
    await expect(row(pickup.number).getByRole("button", { name: /^Pronto/ })).toHaveCount(0)

    // The table never had a Pronto.
    await press(row(table.number).getByRole("button", { name: "Receber e finalizar" }))
    const dialog = page.getByRole("dialog")
    await press(dialog.getByRole("button", { name: "Pix", exact: true }))
    await press(dialog.getByRole("button", { name: /^Registrar Pix e finalizar/ }))
    await expect(page.getByText(`Pagamento registrado e pedido finalizado · #${table.number}`)).toBeVisible()
    expect((await queue(page, headers)).find((o: { id: string }) => o.id === table.id)).toMatchObject({ status: "completed", paid: true })

    // A delivery leaves from Entregas, ready or not.
    const door = await create({ orderType: "Delivery", source: "Phone", customer: "Entrega " + info.project.name, total: session.draft.total + 5,
      delivery: { phone: "(21) 97777-0009", address: "Rua Fictícia, 90", reference: "", fee: "5.00", minutes: 30, collection: "pix", tendered: "" } })
    await page.request.post("/api/delivery", { headers, data: { action: "add", name: "Entregador " + info.project.name } })
    await openView(page, "Entregas", press)
    await expect(row(door.number)).toContainText("Na cozinha")
    await expect(row(door.number).getByRole("button", { name: /^Pronto/ })).toBeVisible()
    // Other tests may have left more than six couriers, and then the buttons are a list.
    const open = row(door.number).getByRole("button", { name: "Escolher entregador" }), list = row(door.number).getByRole("combobox", { name: "Escolher entregador" })
    await expect(open.or(list)).toBeVisible()
    if (await list.count()) {
      await list.selectOption({ label: "Entregador " + info.project.name + " · livre" })
      await press(row(door.number).getByRole("button", { name: "Atribuir" }))
    } else {
      await press(open)
      await press(row(door.number).getByRole("group", { name: "Escolher entregador" }).getByRole("button", { name: "Entregador " + info.project.name }))
    }
    await expect(row(door.number).getByRole("button", { name: "Registrar saída" })).toBeVisible()
    await page.screenshot({ path: info.outputPath("entregas.png"), fullPage: true })
    await press(row(door.number).getByRole("button", { name: "Registrar saída" }))
    await expect(row(door.number).getByRole("button", { name: "Registrar entrega" })).toBeVisible()

    await openView(page, "Cozinha", press)
    await expect(page.getByText("Cozinha só com comandas.")).toBeVisible()
    await expect(page.getByRole("button", { name: "Iniciar preparo" })).toHaveCount(0)
  } finally {
    // Every other test here works with screens.
    const back = await page.request.post("/api/stations", { headers, data: { action: "paper", paper: false } })
    expect(back.ok()).toBe(true)
  }
  expect(errors).toEqual([])
})
