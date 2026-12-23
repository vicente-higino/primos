import { expect, test } from "@playwright/test"
import { session } from "./session"
/** A cheap phone on a slow connection: 1.6 Mbit/s, 150 ms, processor four times slower. Limits are generous; the figures are printed. */
test("opens on a slow phone", async ({ page, context }, info) => {
  test.skip(info.project.name !== "phone", "phone only")
  const tools = await context.newCDPSession(page), bytes = { sent: 0 }; await tools.send("Network.enable")
  tools.on("Network.loadingFinished", e => { bytes.sent += e.encodedDataLength })
  await tools.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: 1_600_000 / 8, uploadThroughput: 750_000 / 8 }); await tools.send("Emulation.setCPUThrottlingRate", { rate: 4 })
  const start = Date.now(); await page.goto("/"); await expect(page.getByRole("link", { name: new RegExp("^" + session.burger.name) }).first()).toBeVisible(); const menu = Date.now() - start, first = Math.round(bytes.sent / 1024)
  const search = await page.evaluate(async () => { const input = document.querySelector<HTMLInputElement>("input[type=search]")!, at = performance.now(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "x"); input.dispatchEvent(new Event("input", { bubbles: true })); await new Promise(r => requestAnimationFrame(() => setTimeout(r))); return performance.now() - at })
  await page.goto("/p/" + session.pizza.id); const flavour = page.getByRole("radio", { name: "Meio a meio" }); await expect(flavour).toBeVisible()
  const choose = await flavour.evaluate(async e => { const at = performance.now(); (e as HTMLElement).click(); await new Promise(r => requestAnimationFrame(() => setTimeout(r))); return performance.now() - at })
  console.log(`cardápio visível ${menu} ms, ${first} kB; busca ${Math.round(search)} ms; escolha ${Math.round(choose)} ms`)
  expect(menu).toBeLessThan(6_000); expect(first).toBeLessThan(400); expect(search).toBeLessThan(300); expect(choose).toBeLessThan(300)
})
