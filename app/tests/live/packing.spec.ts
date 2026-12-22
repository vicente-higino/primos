import { randomUUID } from "node:crypto"
import { expect, test } from "@playwright/test"
import type { MenuItem } from "../../src/catalog"
import type { RestaurantOrder } from "../../src/domain"
import { menuVersion, session, signIn } from "./session"

test("one station finishes an order alone, two stations go through Embalagem", async ({ page, hasTouch }, info) => {
  const headers = await signIn(page)
  const { items }: { items: MenuItem[] } = await (await page.request.get("/api/menu", { headers })).json()
  const drink = items.find(item => item.station === "Drinks" && !item.groups.length)!
  async function create(withDrink: boolean): Promise<RestaurantOrder> {
    const lines: object[] = session.draft.lines.map(line => ({ ...line, id: randomUUID() }))
    if (withDrink) lines.push({ id: randomUUID(), name: drink.name, productId: drink.id, quantity: 1, stations: ["Drinks"] })
    const now = new Date().toISOString()
    const response = await page.request.post("/api/orders", { headers, data: { ...session.draft, menuVersion: await menuVersion(page, headers), id: randomUUID(), lines,
      createdAt: now, promisedAt: now, total: session.draft.total + (withDrink ? drink.base : 0) } })
    expect(response.ok(), await response.text()).toBe(true)
    return response.json()
  }
  const single = await create(false)
  const mixed = await create(true)
  const status = async (id: string) => (await (await page.request.get("/api/orders", { headers })).json())
    .find((order: RestaurantOrder) => order.id === id).status
  const press = (target: ReturnType<typeof page.getByRole>) => hasTouch ? target.tap() : target.click()
  const ticket = (station: string, { number }: RestaurantOrder) => page.getByRole("article")
    .filter({ has: page.getByRole("heading", { name: `${station} #${number}`, exact: true }) })
  const finish = async (station: string, order: RestaurantOrder) => {
    await press(ticket(station, order).getByRole("button", { name: "Iniciar preparo" }))
    await press(ticket(station, order).getByRole("button", { name: "Marcar como pronto" }))
    await expect(ticket(station, order)).toHaveCount(0)
  }

  await press(page.getByRole("button", { name: "Cozinha", exact: true }))
  await expect(ticket("Chapa", single)).toBeVisible()
  await expect(ticket("Embalagem", single)).toHaveCount(0)
  await finish("Chapa", single)
  expect(await status(single.id)).toBe("ready")

  await expect(ticket("Embalagem", mixed).getByRole("button", { name: /^Aguarda/ })).toBeDisabled()
  await finish("Chapa", mixed)
  await finish("Bebidas", mixed)
  expect(await status(mixed.id)).toBe("preparing")
  await page.screenshot({ path: info.outputPath("packing.png") })
  await finish("Embalagem", mixed)
  expect(await status(mixed.id)).toBe("ready")
})
