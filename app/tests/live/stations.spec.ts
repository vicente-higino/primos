import { expect, test } from "@playwright/test"
import { signIn } from "./session"
import { openSection, openView } from "../management"

test("create, rename, order and archive a station in Gestão", async ({ page, hasTouch }, info) => {
  const errors: string[] = []
  page.on("pageerror", error => errors.push(error.message))
  page.on("dialog", dialog => void dialog.accept())
  await signIn(page)
  const press = (target: ReturnType<typeof page.getByRole>) => hasTouch ? target.tap() : target.click()
  const button = (name: string) => page.getByRole("button", { name, exact: true })
  const name = "Montagem " + info.project.name
  const renamed = "Bancada " + info.project.name
  const active = page.getByRole("list", { name: "Estações em uso" }).getByRole("listitem")
  const row = (text: string) => active.filter({ has: page.getByText(text, { exact: true }) })

  await openView(page, "Gestão", press)
  await openSection(page, "Estações", press)
  await expect(row("Chapa")).toContainText("produtos")
  await expect(button("Arquivar Chapa")).toBeDisabled()
  await expect(row("Embalagem").getByRole("button")).toHaveCount(1)

  await press(button("Nova estação"))
  const dialog = page.getByRole("dialog")
  await dialog.getByLabel("Nome da estação").fill("chapa")
  await press(dialog.getByRole("button", { name: "Criar estação" }))
  await expect(dialog.getByRole("alert")).toContainText("Já existe")
  await dialog.getByLabel("Nome da estação").fill(name)
  await press(dialog.getByRole("button", { name: "Criar estação" }))
  await expect(dialog).toHaveCount(0)
  await expect(row(name)).toContainText("Sem uso")

  await press(button("Subir " + name))
  await expect(active.nth(-3)).toContainText(name)
  await press(button("Renomear " + name))
  await dialog.getByLabel("Nome da estação").fill(renamed)
  await press(dialog.getByRole("button", { name: "Salvar nome" }))
  await expect(row(renamed)).toBeVisible()
  for (const target of await active.getByRole("button").all()) expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await row(renamed).scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath("stations.png"), fullPage: true })

  // The new name is on the other screens without a reload.
  await press(button("Cozinha"))
  await expect(page.getByRole("button", { name: new RegExp("^" + renamed) })).toBeVisible()
  await openView(page, "Gestão", press)
  await openSection(page, "Estações", press)
  await press(button("Arquivar " + renamed))
  await expect(row(renamed)).toHaveCount(0)
  await expect(page.getByRole("list", { name: "Estações arquivadas" })).toContainText(renamed)
  await press(button("Cozinha"))
  await expect(page.getByRole("button", { name: /^Chapa/ })).toBeVisible()
  await expect(page.getByRole("button", { name: new RegExp("^" + renamed) })).toHaveCount(0)
  expect(errors).toEqual([])
})
