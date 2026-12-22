import { readFileSync } from "node:fs"
import { expect, type Page } from "@playwright/test"
import { sessionFile } from "./ports"

// Written by tests/live/serve.ts before the app starts.
export const session: { draft: import("../../src/domain").RestaurantOrder; cook: string; secret: string; login: string; orders: Record<"late" | "later" | "desktop" | "phone" | "desktopPaid" | "phonePaid", string>
    desk: string; deliveryDevice: string; kioskDevice: string; deliveries: Record<"desktop" | "phone", string> } =
  JSON.parse(readFileSync(sessionFile, "utf8"))

/** Earlier tests may publish a menu, and the server refuses orders written against an older version. */
export async function menuVersion(page: Page, headers: Record<string, string>): Promise<number> {
  const response = await page.request.get("/api/menu", { headers })
  expect(response.ok()).toBe(true)
  return (await response.json()).version
}

/** Start an enrolled general screen directly on Pedidos for workflow tests. */
export async function signIn(page: Page) {
  const login = await page.request.post("/api/session", { data: { login: session.login, secret: session.secret } })
  expect(login.ok()).toBe(true)
  const { deviceToken: token, token: staff } = await login.json()
  await page.addInitScript(([device, staffToken]) => {
    localStorage.setItem("primos-device-token-v1", device)
    // Shared by every tab, so never overwrite one that a later sign-in saved.
    if (!localStorage.getItem("primos-staff")) localStorage.setItem("primos-staff", staffToken)
  }, [token, staff])
  await page.goto("/")
  await expect(page.getByText(/^(Servidor conectado|Conectado)$/).filter({ visible: true }).first()).toBeVisible()
  return { authorization: "Bearer " + token, "x-staff-session": staff }
}
