import { readFileSync } from "node:fs"
import { expect, type Page } from "@playwright/test"

// Written by tests/live/serve.ts before the app starts.
export const session: { draft: import("../../src/domain").RestaurantOrder; pairingCode: string; secret: string; login: string; orders: Record<"late" | "later" | "desktop" | "phone" | "desktopPaid" | "phonePaid", string> } =
  JSON.parse(readFileSync("node_modules/.tmp/live/session.json", "utf8"))

/** Pairs this browser as a general screen and signs in the fictional manager, as a person would at the counter. */
export async function signIn(page: Page) {
  const paired = await page.request.post("/api/pair", { data: { pairingCode: session.pairingCode, deviceName: "Playwright" } })
  expect(paired.ok()).toBe(true)
  const { token } = await paired.json()
  const login = await page.request.post("/api/session", { headers: { authorization: "Bearer " + token },
    data: { login: session.login, secret: session.secret } })
  expect(login.ok()).toBe(true)
  const staff = (await login.json()).token
  await page.addInitScript(([device, staffToken]) => {
    localStorage.setItem("primos-device-token-v1", device)
    sessionStorage.setItem("primos-staff", staffToken)
  }, [token, staff])
  await page.goto("/")
  await expect(page.getByText(/^(Servidor conectado|Conectado)$/).filter({ visible: true }).first()).toBeVisible()
  return { authorization: "Bearer " + token, "x-staff-session": staff }
}
