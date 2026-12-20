import { expect, test, type Locator } from "@playwright/test"

test("Entregas lists the next action first and filters by courier with buttons", async ({ page, hasTouch }) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  await page.goto("/tests/browser/deliveries.html")
  const rows = page.getByRole("article")
  await expect(rows.getByRole("heading")).toHaveText([/^#15/, /^#14/, /^#12/, /^#11/, /^#13/])
  await expect(page.getByRole("button", { name: /Em aberto/ })).toContainText("5")
  await expect(page.getByRole("button", { name: /Para acerto/ })).toContainText("1")
  await expect(rows.nth(3)).toContainText(/Saiu há 2[12] min/)

  const phone = rows.first().getByRole("link", { name: "(21) 99999-0015" })
  await expect(phone).toHaveAttribute("href", "tel:21999990015")
  expect((await phone.boundingBox())!.height).toBeGreaterThanOrEqual(48)

  const filter = page.getByRole("group", { name: "Motoboy", exact: true })
  await expect(filter.getByRole("button")).toHaveText(["Todos", "Ana Teste", "Bruno Teste"])
  await expect(page.getByRole("combobox")).toHaveCount(0)
  await activate(filter.getByRole("button", { name: "Bruno Teste" }))
  await expect(rows.getByRole("heading")).toHaveText([/^#14/, /^#13/])
  await activate(page.getByRole("button", { name: "Limpar filtros" }))
  await expect(rows).toHaveCount(5)

  const cancel = rows.first().getByRole("button", { name: "Cancelar pedido" })
  const edit = rows.first().getByRole("button", { name: "Editar pedido" })
  const gap = (await cancel.boundingBox())!.y - ((await edit.boundingBox())!.y + (await edit.boundingBox())!.height)
  expect(gap).toBeGreaterThanOrEqual(24)
})
