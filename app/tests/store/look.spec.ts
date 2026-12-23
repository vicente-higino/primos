import { mkdirSync } from "node:fs"
import { test } from "@playwright/test"
import { addBurger, session } from "./session"
// Pictures for review, not assertions.
const folder = "data/store-shots"
test("pictures", async ({ page }, info) => {
  mkdirSync(folder, { recursive: true })
  const shot = (name: string, fullPage = false) => page.screenshot({ path: `${folder}/${info.project.name}-${name}.png`, fullPage })
  await page.goto("/"); await page.getByRole("heading", { level: 1 }).waitFor(); await shot("home")
  await page.goto("/p/" + session.pizza.id); await page.getByRole("radio", { name: "Meio a meio" }).click(); await page.waitForTimeout(200); await shot("pizza")
  await page.goto("/p/" + session.combo.id); await page.waitForTimeout(200); await shot("combo")
  await addBurger(page); await page.goto("/carrinho"); await page.getByText(/^Total/).waitFor(); await shot("cart")
  await page.goto("/finalizar"); await page.waitForTimeout(600); await shot("checkout", true)
})
