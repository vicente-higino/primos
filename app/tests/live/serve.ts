// Web server for playwright.live.config.ts: seeds a fresh, migrated verify_* database with fictional orders,
// starts the API on loopback and serves a production build of the client through `vite preview`.
import { spawn, spawnSync } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import { createInterface } from "node:readline"
import assert from "node:assert/strict"
import { changeOrder, saveOrder } from "../../server/orders.ts"
import { db } from "../../server/db.ts"
import { audit, manager, sale, setup } from "../operations.ts"
import { manage, roleByName } from "../../server/manager.ts"
import { recordCash } from "../../server/cash.ts"

export const livePorts = { api: 35651, web: 5298 }
export const sessionFile = "node_modules/.tmp/live/session.json"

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
const draft = await sale()
await db.$disconnect()

const api = spawn(process.execPath, ["server/index.ts"], { windowsHide: true, stdio: ["ignore", "pipe", "inherit"],
  env: { ...process.env, API_PORT: String(livePorts.api), API_HOST: "127.0.0.1", GOOGLE_MAPS_API_KEY: "" } })
// Keep reading the API's output for the whole run: an unread pipe fills up and stalls the API's next log line.
const pairingCode = await new Promise<string>((found, fail) => {
  const lines = createInterface({ input: api.stdout })
  lines.on("line", line => {
    const code = line.match(/session: (\d{8})/)?.[1]
    if (code) found(code)
    else console.log("[api] " + line)
  })
  api.once("exit", code => fail(new Error("API exited with code " + code)))
})
assert.ok(pairingCode, "API did not print a pairing code")
mkdirSync("node_modules/.tmp/live", { recursive: true })
// Test credentials for this disposable database only; the folder is ignored by Git.
writeFileSync(sessionFile, JSON.stringify({ secret, cook: cook.secret, login: audit.actor, orders, draft }))

// A production build served by `vite preview`, as staff would run it. The dev server's dependency optimizer held
// requests for about a minute on a cold cache. Vite runs in its own processes, apart from the server modules.
const viteCli = ["node_modules/vite/bin/vite.js"]
const viteEnv = { ...process.env, API_PORT: String(livePorts.api) }
const built = spawnSync(process.execPath, [...viteCli, "build", "--config", "tests/live/vite.config.ts", "--logLevel", "warn"],
  { windowsHide: true, stdio: "inherit", env: viteEnv })
assert.equal(built.status, 0, "client build failed")
const vite = spawn(process.execPath, [...viteCli, "preview", "--config", "tests/live/vite.config.ts",
  "--host", "127.0.0.1", "--port", String(livePorts.web), "--strictPort"], { windowsHide: true, stdio: "inherit", env: viteEnv })

const stop = () => { api.kill(); vite.kill(); process.exit() }
process.once("SIGINT", stop)
process.once("SIGTERM", stop)
