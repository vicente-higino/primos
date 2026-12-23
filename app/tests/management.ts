import { expect, type Locator, type Page } from "@playwright/test"
import { managementAreas } from "../src/management.ts"

/** Opens a section of Gestão from its home page, as staff do: phones go through the area. Needs the Gestão screen. */
export async function openSection(page: Page, name: string, press: (target: Locator) => Promise<void> = target => target.click()) {
  const home = page.getByRole("group", { name: "Seções da gestão" }), back = page.getByRole("button", { name: /^Voltar para / })
  await expect(home.or(back).filter({ visible: true }).first()).toBeVisible()
  // At most Loja online part → Loja online → home, or section → area → home.
  for (let i = 0; i < 3 && !await home.isVisible(); i++) {
    const label = await back.filter({ visible: true }).getAttribute("aria-label")
    await press(back.filter({ visible: true }))
    await expect(back.filter({ visible: true }).and(page.getByRole("button", { name: label!, exact: true }))).toHaveCount(0)
  }
  const area = managementAreas.find(a => (a.pages as readonly string[]).includes(name))
  if (name === "Hoje") return press(page.getByRole("button", { name: "Ver o dia" }))
  if (name === "Loja online") return press(home.getByRole("button", { name: /^(Abrir a loja online|Loja online)$/ }))
  const direct = home.getByRole("button", { name, exact: true })
  if (await direct.isVisible()) return press(direct)
  await press(home.getByRole("button", { name: area!.name, exact: true }))
  // An area with a single section opens it at once.
  const inside = page.getByRole("group", { name: area!.name, exact: true }).getByRole("button", { name, exact: true })
  await expect(inside.or(page.getByRole("heading", { level: 1, name, exact: true }))).toBeVisible()
  if (await inside.isVisible()) await press(inside)
}

/** Opens a screen from the main menu. Phones keep four there and the others behind one button. */
export async function openView(page: Page, name: string, press: (target: Locator) => Promise<void> = target => target.click()) {
  const nav = page.getByRole("navigation", { name: "Visualização" }), view = nav.getByRole("button", { name, exact: true })
  const more = nav.getByRole("button", { name: /^Mais telas/ })
  await expect(view.or(more).filter({ visible: true }).first()).toBeVisible()
  if (!await view.isVisible()) await press(more)
  await press(view)
}
