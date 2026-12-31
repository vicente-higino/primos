import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { once } from "node:events"
import { mkdirSync, mkdtempSync, renameSync, rmSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { getRequestListener } from "@hono/node-server"
import type { HealthView } from "../src/health.ts"

// Run against a fresh, migrated verify_ database with PRIMOS_TEST=1 and the PostgreSQL tools on PATH.
const home = process.env.PRIMOS_HOME = mkdtempSync(join(tmpdir(), "primos-saude-"))
const { db } = await import("../server/db.ts")
const { createApp } = await import("../server/http/app.ts")
const { closeStreams } = await import("../server/live.ts")
const { manage } = await import("../server/manager.ts")
const { savePresence } = await import("../server/presence.ts")
const { dailyBackup } = await import("../server/restore.ts")
const { sendOutside, setOutside } = await import("../server/outside.ts")
const { waits } = await import("../server/printing/agents.ts")
const { processOne } = await import("../server/printing/worker.ts")
const { enroll, isolated, manager, setup } = await import("./operations.ts")

type Headers = Record<string, string>
test("system health follows screens, printers and copies through failure and recovery", { skip: !isolated }, async t => {
  const app = createApp({ demo: false, tls: false, checkDatabase: async () => null })
  const server = createServer(getRequestListener(app.fetch, { overrideGlobalObjects: false }))
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  const address = server.address()
  assert.ok(address && typeof address !== "string")
  const origin = "http://127.0.0.1:" + address.port + "/api/"
  const post = (path: string, headers: Headers, body: unknown = {}) => fetch(origin + path, { method: "POST", headers, body: JSON.stringify(body) })
  async function login(name: string, secret: string) {
    const device = await enroll()
    const response = await post("session", device, { login: name, secret })
    assert.equal(response.status, 200)
    return { ...device, "x-staff-session": (await response.json() as { token: string }).token }
  }
  /** Opens a live stream as a screen does. Returns how to close it. */
  async function stream(headers: Headers) {
    const controller = new AbortController()
    const response = await fetch(origin + "events", { headers, signal: controller.signal })
    assert.equal(response.status, 200)
    await response.body!.getReader().read()
    return () => controller.abort()
  }
  async function until(check: () => Promise<boolean>, message: string) {
    for (const limit = Date.now() + 5000; !await check(); await new Promise(done => setTimeout(done, 25))) assert.ok(Date.now() < limit, message)
  }
  try {
    const secret = await setup()
    const boss = await login(manager.login, secret)
    const read = async (headers: Headers = boss) => {
      const response = await fetch(origin + "manager/health", { headers })
      assert.equal(response.status, 200)
      return await response.json() as HealthView
    }
    async function screen(name: string, assignment: Parameters<typeof enroll>[0]) {
      const headers = await enroll(assignment)
      const { id } = await db.device.findFirstOrThrow({ where: { name: "Teste", ...assignment, logins: { none: {} } }, orderBy: { createdAt: "desc" } })
      await db.device.update({ where: { id }, data: { name } })
      return { headers, id, state: async () => (await read()).devices!.list.find(device => device.id === id)! }
    }

    await t.test("screens", async t => {
      const grill = await screen("Tablet da chapa", { station: "Grill" })
      const kiosk = await screen("Totem", { terminal: "Kiosk" })
      // Registered but never heard from.
      assert.deepEqual([(await grill.state()).state, (await grill.state()).lastSeenAt], ["inactive", null])

      const leave = await stream(grill.headers)
      assert.equal((await grill.state()).state, "active")
      assert.equal((await post("presence", kiosk.headers)).status, 204)
      assert.equal((await post("presence", {})).status, 401)
      assert.equal((await kiosk.state()).state, "disconnected", "communicates without a live stream")

      // Asleep: the stream is still open but nothing confirms the heartbeats.
      t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 90_000 })
      assert.equal((await grill.state()).state, "disconnected")
      assert.equal((await post("presence", grill.headers)).status, 204)
      assert.equal((await grill.state()).state, "active", "recovers with the next confirmation")
      t.mock.timers.reset()

      leave()
      await until(async () => (await grill.state()).state === "disconnected", "closing the stream")
      assert.ok((await grill.state()).lastSeenAt)
      const back = await stream(grill.headers)
      assert.equal((await grill.state()).state, "active")

      // Requests never write. One batch saves everyone, and saved times are what a restarted server starts from.
      assert.equal((await db.device.findUniqueOrThrow({ where: { id: grill.id } })).lastSeenAt, null)
      const { lastSeenAt } = await grill.state()
      await savePresence()
      const saved = (await db.device.findUniqueOrThrow({ where: { id: grill.id } })).lastSeenAt!
      assert.ok(Math.abs(saved.getTime() - Date.parse(lastSeenAt!)) < 5, saved.toISOString() + " " + lastSeenAt)
      const old = await screen("Tablet guardado", { station: "Pizza" })
      await db.device.update({ where: { id: old.id }, data: { lastSeenAt: new Date(Date.now() - 3600_000) } })
      assert.equal((await old.state()).state, "disconnected")
      await db.device.update({ where: { id: old.id }, data: { lastSeenAt: new Date(Date.now() - 30 * 3600_000) } })
      assert.equal((await old.state()).state, "inactive")

      await manage({ action: "revokeDevice", id: grill.id }, "terminal")
      const { devices } = await read()
      assert.ok(!devices!.list.some(device => device.id === grill.id), "revoked screens leave the list even with a stream open")
      assert.deepEqual(devices!.revoked.map(device => device.name), ["Tablet da chapa"])
      await savePresence()
      assert.equal(await db.device.count({ where: { id: grill.id } }), 0)
      back()
    })

    await t.test("printers and print computers", async () => {
      const printer = async () => (await read()).printing!.printers.find(row => row.id === 1)!
      const { id, version: _version, ...settings } = await db.printer.findUniqueOrThrow({ where: { id: 1 } })
      await db.printJob.deleteMany()
      assert.equal((await printer()).state, "unknown")
      const slip = async (target = settings.target) => {
        const { id: job } = await db.printJob.create({ data: { printerId: id, kind: "test", target, event: randomUUID(), label: "Teste", content: "Segredo da comanda" } })
        return async () => {
          await db.printJob.update({ where: { id: job }, data: { availableAt: new Date() } })
          await processOne()
        }
      }
      await db.printer.update({ where: { id }, data: { simulation: "offline" } })
      const attempt = await slip()
      await attempt()
      assert.deepEqual([(await printer()).state, (await read()).printing!.retry], ["unavailable", 1])
      await attempt()
      await attempt()
      assert.equal((await read()).printing!.failed, 1)
      await db.printer.update({ where: { id }, data: { simulation: "unknown" } })
      await (await slip())()
      assert.deepEqual([(await printer()).state, (await read()).printing!.uncertain], ["check", 1])
      await db.printer.update({ where: { id }, data: { simulation: "normal" } })
      await (await slip())()
      assert.equal((await printer()).state, "ok", "recovers with the next slip handed over")
      assert.equal((await read()).printing!.failed, 1, "the failed slip still needs someone")
      await db.printer.update({ where: { id }, data: { enabled: false } })
      assert.equal((await printer()).state, "paused")

      const installed = await post("printers/agents", boss, { action: "install", id: null, name: "Balcão", server: "http://127.0.0.1" })
      const code = /"code":"([\w-]{43})"/.exec((await installed.json() as { installer: string }).installer)![1]
      const { token } = await (await post("print-agent/enroll", {}, { code })).json() as { token: string }
      const agent = { authorization: "Bearer " + token }
      const { id: agentId } = await db.printAgent.findFirstOrThrow()
      await db.printer.update({ where: { id }, data: { enabled: true, target: "agent:" + agentId + ":Térmica" } })
      assert.deepEqual([(await printer()).state, (await printer()).note], ["unavailable", "Balcão desligado ou sem conexão"])
      waits.poll = 50
      const queues = [{ Name: "Térmica", DriverName: "Generic", PortName: "USB001" }]
      await post("print-agent/poll", agent, { queues: [] })
      assert.equal((await printer()).note, "Não encontrada em Balcão")
      await post("print-agent/poll", agent, { queues })
      assert.equal((await printer()).state, "unknown", "earlier results belong to another destination")
      assert.equal((await read()).printing!.agents[0].state, "active")
      assert.match((await read()).printing!.issues!.join(), /desatualizado/)
      const info = { version: 2, startup: "boot", spooler: false }
      await post("print-agent/poll", agent, { info })
      assert.match((await printer()).note, /Serviço de impressão/)
      assert.deepEqual((await read()).printing!.agents[0].info, info)
      await post("print-agent/poll", agent, { info: { ...info, spooler: true }, queues })
      assert.deepEqual((await read()).printing!.issues, [])
      waits.online = -1
      assert.equal((await printer()).state, "unavailable")
      assert.equal((await read()).printing!.agents[0].state, "disconnected")
      waits.online = 35_000
      await post("print-agent/poll", agent, { queues })
      assert.equal((await printer()).state, "unknown")
      await savePresence()
      assert.ok((await db.printAgent.findFirstOrThrow()).lastSeenAt)
      assert.ok(!JSON.stringify(await read()).match(new RegExp(token + "|Segredo da comanda")))
    })

    await t.test("copies here and outside", async () => {
      const backups = async () => {
        const { backups } = (await read()).data!
        assert.ok(backups !== "unavailable")
        return backups
      }
      assert.deepEqual(await backups(), { latest: null, latestTested: false, attempt: null, seconds: null, daily: true, dailyFailed: false, overdue: false, outside: null })
      const { PATH } = process.env
      process.env.PATH = ""
      try { await dailyBackup() } finally { process.env.PATH = PATH }
      assert.equal((await backups()).dailyFailed, true)
      assert.equal((await backups()).attempt?.problem, "tools")
      await dailyBackup()
      assert.equal((await backups()).attempt?.problem, null)
      assert.equal((await backups()).latestTested, true, "the rehearsal restored this very copy")
      assert.ok((await backups()).seconds! > 0)
      assert.equal((await backups()).rehearsal?.result, "passed")
      assert.equal((await backups()).dailyFailed, false)
      assert.ok((await backups()).latest)

      const folder = join(home, "pendrive")
      await setOutside(folder, "senha de teste longa")
      renameSync(folder, folder + "-fora")
      await assert.rejects(sendOutside())
      const failure = (await backups()).outside!
      assert.deepEqual([failure.sentAt, failure.failed, failure.late, failure.problem, failure.testedAt], [null, true, false, "missing", null])
      assert.ok(failure.failedAt)
      mkdirSync(folder)
      await sendOutside()
      const { outside } = await backups()
      assert.equal(outside!.failed, false)
      assert.ok(outside!.sentAt)
      const text = JSON.stringify(await read())
      for (const hidden of ["pendrive", home.split(/[\\/]/).at(-1)!, "postgres", ".dump", "tokenHash", "secret"]) assert.ok(!text.includes(hidden), hidden)
      const { disk } = (await read()).data!
      assert.ok(disk !== "unavailable" && disk.free > 0 && disk.total >= disk.free)
    })

    await t.test("each role sees only its own sections", async () => {
      const role = async (name: string, permissions: string[]) => {
        await manage({ action: "createRole", name, permissions }, "terminal")
        const { id: roleId } = await db.role.findFirstOrThrow({ where: { name } })
        const account = "u" + roleId
        return login(account, (await manage({ action: "add", login: account, roleId }, "terminal")).secret!)
      }
      const manager = await read()
      assert.deepEqual(manager.store, { local: "off", tunnel: "unset" })
      assert.deepEqual(manager.mercadoPago, { credentials: false, automaticPix: false })
      const limited = await read(await role("Sem integrações", ["devices.manage", "store.publish"]))
      assert.deepEqual(limited.store, manager.store)
      assert.equal(limited.mercadoPago, null)
      const sections = ({ devices, printing, data }: HealthView) => [!!devices, !!printing, !!data]
      assert.deepEqual(sections(await read()), [true, true, true])
      const screens = await read(await role("Só telas", ["devices.manage"]))
      assert.deepEqual(sections(screens), [true, false, false])
      assert.equal(screens.store, null)
      assert.equal(screens.mercadoPago, null)
      assert.deepEqual(sections(await read(await role("Só impressão", ["printers.manage"]))), [false, true, false])
      assert.deepEqual(sections(await read(await role("Só dados", ["data.manage"]))), [false, false, true])
      const status = async (headers: Headers) => (await fetch(origin + "manager/health", { headers })).status
      assert.equal(await status(await role("Só relatórios", ["reports.view", "audit.view"])), 403)
      assert.equal(await status(await enroll({ station: "Grill" })), 403)
      assert.equal(await status(await enroll({ terminal: "Kiosk" })), 403)
      assert.equal(await status(await enroll()), 428)
      assert.equal(await status({}), 401)
    })
  } finally {
    closeStreams()
    server.closeAllConnections()
    server.close()
    await db.$disconnect()
    rmSync(home, { recursive: true, force: true })
  }
})
