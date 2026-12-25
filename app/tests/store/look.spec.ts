import { mkdirSync } from "node:fs"
import { test } from "@playwright/test"
import { addBurger, session } from "./session"
// Pictures for review, not assertions.
const folder = "data/store-shots"
test("pictures", async ({ page }, info) => {
  mkdirSync(folder, { recursive: true })
  const shot = (name: string, fullPage = false) => page.screenshot({ path: `${folder}/${info.project.name}-${name}.png`, fullPage })
  await page.goto("/"); await page.getByRole("heading", { level: 1 }).waitFor(); await page.evaluate(() => document.fonts.ready); await shot("home"); await page.addStyleTag({ content: ".group { content-visibility: visible !important }" }); await shot("home-all", true)
  await page.goto("/p/" + session.burger.id); await page.waitForTimeout(200); await shot("burger")
  for (const box of (await page.getByRole("checkbox", { name: /^Sem / }).all()).slice(0, 3)) await box.click()
  await page.getByText("Adicionais").click(); await page.getByRole("button", { name: /^Mais 1 · / }).first().click(); await shot("burger-changed"); await shot("burger-all", true)
  const dog = (await (await page.request.get("/api/store/menu")).json()).items.find((i: { drawing?: { figure: string } }) => i.drawing?.figure === "hotdog")
  await page.goto("/p/" + dog.id); await page.getByRole("radio", { name: /^½/ }).click(); await page.waitForTimeout(200); await shot("hotdog")
  for (const name of ["Sem ketchup", "Sem batata palha"]) await page.getByRole("checkbox", { name }).click(); await page.getByRole("radio", { name: /^Salsicha/ }).click(); await shot("hotdog-changed")
  await page.goto("/p/" + session.pizza.id); await page.getByRole("radio", { name: "Meio a meio" }).click(); const flavours = page.getByRole("radiogroup", { name: /^Sabor da/ }).getByRole("radio"); await flavours.nth(3).click(); await flavours.nth(5).click(); await page.waitForTimeout(200); await shot("pizza")
  await page.goto("/p/" + session.combo.id); await page.waitForTimeout(200); await shot("combo")
  await addBurger(page); await page.goto("/carrinho"); await page.getByText(/^Total/).waitFor(); await shot("cart")
  await page.goto("/finalizar"); await page.waitForTimeout(600); await shot("checkout", true)
})
