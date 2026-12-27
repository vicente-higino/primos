// Web server for playwright.live.config.ts: seeds a fresh, migrated verify_* database with fictional orders,
// starts the API on loopback and serves a production build of the client through `vite preview`.
import { spawn, spawnSync } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import { createInterface } from "node:readline"
import assert from "node:assert/strict"
import { changeOrder, saveOrder } from "../../server/orders.ts"
import { db } from "../../server/db.ts"
import { audit, enroll, manager, sale, setup } from "../operations.ts"
import { manage, roleByName } from "../../server/manager.ts"
import { recordCash } from "../../server/cash.ts"
import { fakeMercadoPago } from "../fake-mercado-pago.ts"
import { liveFolder, livePorts, served, sessionFile } from "./ports.ts"


const secret = await setup()
const cook = await manage({ action: "add", login: "cook", roleId: await roleByName("Cozinha") }, "terminal")
async function ready(paid = false) {
  const order = await saveOrder(await sale(), audit, false)
  if (paid) await recordCash({ action: "pay", orderId: order.id, method: "pix", shiftId: 1 }, manager, audit.deviceId)
  for (const { station } of order.stationTasks)
    for (const status of ["preparing", "ready"] as const) assert.ok("order" in await changeOrder(order.id, { station, status }, audit))
  return order.number
}
async function handoffOrders() {
  const late = await saveOrder(await sale(), audit, false)
  await db.order.update({ where: { id: late.id }, data: { promisedAt: new Date(Date.now() - 12 * 60_000) } })
  const later = await saveOrder(await sale(), audit, false)
  await db.order.update({ where: { id: later.id }, data: { promisedAt: new Date(Date.now() + 90 * 60_000) } })
  // One ready, unpaid counter order for each Playwright project.
  return { late: late.number, later: later.number, desktop: await ready(), phone: await ready(),
    desktopPaid: await ready(true), phonePaid: await ready(true) }
}

const orders = process.env.PRIMOS_SHIFT === "1" ? {} : await handoffOrders()
// The Delivery screen: a Caixa employee who did not open the drawer, and one unpaid prepaid delivery per project.
const desk = await manage({ action: "add", login: "entregas", roleId: await roleByName("Caixa") }, "terminal")
const deliveryDevice = (await enroll({ terminal: "Delivery" })).authorization.slice("Bearer ".length)
const kioskDevice = (await enroll({ terminal: "Kiosk" })).authorization.slice("Bearer ".length)
const prepaid = async () => (await saveOrder({ ...await sale(), orderType: "Delivery", source: "Phone", customer: "Cliente Fictício",
  delivery: { phone: "(21) 97777-0003", address: "Rua Fictícia, 30", reference: "", fee: "5.00", minutes: 30, collection: "prepaid", tendered: "" } },
audit, false)).number
const deliveries = process.env.PRIMOS_SHIFT === "1" ? {} : { desktop: await prepaid(), phone: await prepaid() }
const draft = await sale()
await db.$disconnect()

await fakeMercadoPago(livePorts.bank)
const api = spawn(process.execPath, ["server/index.ts"], { windowsHide: true, stdio: ["ignore", "pipe", "inherit"],
  env: { ...process.env, API_PORT: String(livePorts.api), API_HOST: "127.0.0.1", PRIMOS_MERCADO_PAGO_URL: `http://127.0.0.1:${livePorts.bank}` } })
// Keep reading the API's output for the whole run: an unread pipe fills up and stalls the API's next log line.
await new Promise<void>((found, fail) => {
  const lines = createInterface({ input: api.stdout })
  lines.on("line", line => {
    if (line.startsWith("Restaurant app listening")) found()
    console.log("[api] " + line)
  })
  api.once("exit", code => fail(new Error("API exited with code " + code)))
})
mkdirSync(liveFolder, { recursive: true })
// Test credentials for this disposable database only; the folder is ignored by Git.
writeFileSync(sessionFile, JSON.stringify({ secret, cook: cook.secret, login: audit.actor, orders, draft,
  desk: desk.secret, deliveryDevice, kioskDevice, deliveries }))

// A production build served by `vite preview`, as staff would run it. The dev server's dependency optimizer held
// requests for about a minute on a cold cache. Vite runs in its own processes, apart from the server modules.
function client() {
  const viteCli = ["node_modules/vite/bin/vite.js"]
  const viteEnv = { ...process.env, API_PORT: String(livePorts.api) }
  const built = spawnSync(process.execPath, [...viteCli, "build", "--config", "tests/live/vite.config.ts", "--logLevel", "warn"],
    { windowsHide: true, stdio: "inherit", env: viteEnv })
  assert.equal(built.status, 0, "client build failed")
  return spawn(process.execPath, [...viteCli, "preview", "--config", "tests/live/vite.config.ts",
    "--host", "127.0.0.1", "--port", String(livePorts.web), "--strictPort"], { windowsHide: true, stdio: "inherit", env: viteEnv })
}
const vite = served ? null : client()

const stop = () => { api.kill(); vite?.kill(); process.exit() }
process.once("SIGINT", stop)
process.once("SIGTERM", stop)
