import { readFileSync } from "node:fs"
import { expect, type Page } from "@playwright/test"
import type { StoreItem } from "../../src/store/model"
import { ports, sessionFile } from "./ports"
export const session: { login: string; secret: string; burger: StoreItem; pizza: StoreItem; meats: StoreItem; combo: StoreItem; drink?: StoreItem; table: { code: string; pin: string }; customerId: number; /** Credential of a dedicated Totem. */ totem: string } = JSON.parse(readFileSync(sessionFile, "utf8"))
export const staff = "http://127.0.0.1:" + ports.api
let headers: Record<string, string> | undefined
/** Talks to the restaurant's own listener as the manager. */
export async function boss(page: Page) {
  if (!headers) { const login = await page.request.post(staff + "/api/session", { data: { login: session.login, secret: session.secret } }); expect(login.ok()).toBe(true); const { deviceToken, token } = await login.json(); headers = { authorization: "Bearer " + deviceToken, "x-staff-session": token } }
  return { headers, get: async (path: string) => (await page.request.get(staff + "/api/" + path, { headers })).json(), post: async (path: string, data: object) => { const reply = await page.request.post(staff + "/api/" + path, { headers, data }); expect(reply.ok(), path + " " + await reply.text()).toBe(true); return reply.json() } }
}
export async function signIn(page: Page) {
  const { headers } = await boss(page)
  await page.addInitScript(([device, token]) => { localStorage.setItem("primos-device-token-v1", device); if (!localStorage.getItem("primos-staff")) localStorage.setItem("primos-staff", token) }, [headers.authorization.slice(7), headers["x-staff-session"]])
  await page.goto(staff)
}
export const press = (page: Page) => { const mobile = page.viewportSize()!.width < 600; return async (target: ReturnType<Page["locator"]>) => mobile ? target.tap() : target.click() }
export async function addBurger(page: Page) { await page.goto("/p/" + session.burger.id); await press(page)(page.getByRole("button", { name: /Adicionar ao carrinho/ })) }
