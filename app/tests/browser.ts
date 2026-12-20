// Run with a fresh, migrated verify_* database and Playwright available to Node.
import { createRequire } from "node:module"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { createInterface } from "node:readline"
import assert from "node:assert/strict"
import { db } from "../server/db.ts"
import { setup, manager } from "./operations.ts"

export async function browserTest(scenario: (helpers: {
  screen: (width: number, height: number, station?: string, device?: "desktop" | "mobile") => Promise<import("playwright").Page>
  button: (page: import("playwright").Page, name: string) => import("playwright").Locator
  fit: (page: import("playwright").Page, name: string) => Promise<void>
}) => Promise<void>) {
  const secret = await setup()
  const require = createRequire(import.meta.url)
  const { chromium } = require(process.env.PRIMOS_PLAYWRIGHT_CORE === "1" ? "playwright-core" : "playwright")
  const browser = await chromium.launch({ channel: "chrome", headless: true })
  const port = process.env.API_PORT || "35626"
  const base = "http://127.0.0.1:" + port
  const server = spawn(process.execPath, ["server/index.ts"], { windowsHide: true,
    env: { ...process.env, API_PORT: port, API_HOST: "127.0.0.1" }, stdio: ["ignore", "pipe", "inherit"] })
  const errors: string[] = []
  try {
    let pairingCode
    for await (const line of createInterface({ input: server.stdout })) {
      pairingCode = line.match(/session: (\d{8})/)?.[1]
      if (pairingCode) break
    }
    assert.ok(pairingCode)
    async function screen(width: number, height: number, station?: string, device?: "desktop" | "mobile") {
      const page = await browser.newPage({ viewport: { width, height }, hasTouch: device !== "desktop", isMobile: device === "mobile" })
      page.setDefaultTimeout(5000)
      page.on("pageerror", (e: Error) => errors.push(e.message))
      await page.goto(base)
      const terminal = station === "Kiosk" || station === "Cashier" || station === "Delivery"
      const assignment = terminal ? { terminal: station } : { station }
      const response = await page.request.post(base + "/api/pair", { data: { pairingCode, deviceName: "Chrome", ...assignment } })
      assert.ok(response.ok())
      const { token } = await response.json()
      const login = (!station || (terminal && station !== "Kiosk")) && await page.request.post(base + "/api/session", {
        headers: { authorization: "Bearer " + token }, data: { login: manager.login, secret } })
      await page.evaluate(([device, session]: string[]) => {
        localStorage.setItem("primos-device-token-v1", device)
        if (session) sessionStorage.setItem("primos-staff", session)
      }, [token, login && (await login.json()).token])
      await page.reload()
      if (station === "Kiosk") await page.locator(".kiosk").waitFor()
      else await page.getByText(/^(Servidor conectado|Conectado)$/).filter({ visible: true }).first().waitFor()
      return page
    }
    await scenario({ screen, button: (p, name) => p.getByRole("button", { name, exact: true }),
      async fit(page, name) {
        await page.screenshot({ path: "data/" + name + ".png" })
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
          [...document.querySelectorAll("dialog[open]")].every(d => d.scrollWidth <= d.clientWidth + 1)), "Overflow " + name)
      } })
    assert.deepEqual(errors, [])
  } catch (error) {
    for (const context of browser.contexts()) for (const p of context.pages())
      console.error((await p.locator("body").innerText()).slice(-240))
    throw error
  } finally {
    if (server.exitCode === null) {
      const exit = once(server, "exit")
      server.kill()
      await exit
    }
    await browser.close()
    await db.$disconnect()
  }
}
