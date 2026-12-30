// Starts the built Windows package (npm run package) after things that go wrong on a restaurant PC: a power cut in the
// middle of a migration, data out of place, a busy web port and a slow PostgreSQL.
// Each case has its own copy of one fictional data folder, so they run at the same time. Power cuts are simulated.
import assert from "node:assert/strict"
import { spawn, spawnSync, type ChildProcess } from "node:child_process"
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { randomUUID } from "node:crypto"
import test, { after, before, describe } from "node:test"
import pg from "pg"
import { appDirectory, version } from "../server/paths.ts"
import { reservePorts } from "./package-ports.ts"

const folder = join(appDirectory, "data", "package", version)
const windows = process.env.SystemRoot ?? "C:\\Windows"
const ports = await reservePorts()
const root = mkdtempSync(join(tmpdir(), "primos recupera "))
const running = new Set<ChildProcess>()
const homes: string[] = []

const environment = (home: string): NodeJS.ProcessEnv => ({ SystemRoot: windows, PATH: join(windows, "System32"), TEMP: tmpdir(), TMP: tmpdir(),
  USERPROFILE: process.env.USERPROFILE, PRIMOS_HOME: home, ...ports.env })
const tool = (home: string, ...args: string[]) => spawnSync(join(folder, "pgsql", "bin", "pg_ctl.exe"), ["-D", join(home, "pg17"), ...args], { stdio: "ignore" }).status
const config = (home: string) => JSON.parse(readFileSync(join(home, "config.json"), "utf8"))
const get = async (home: string, path: string) => (await fetch(`http://127.0.0.1:${config(home).apiPort}${path}`)).json()

/** Runs until Primos answers or gives up. */
async function launch(home: string, app = join(folder, "app"), extra: NodeJS.ProcessEnv = {}) {
  const child = spawn(join(folder, "node", "node.exe"), [join(app, "server", "launcher.ts")], { env: { ...environment(home), ...extra }, cwd: root, windowsHide: true })
  running.add(child)
  let output = ""
  const ended = new Promise<void>(done => child.once("close", () => { running.delete(child); done() }))
  const ready = await new Promise<boolean>(done => {
    child.stderr.on("data", chunk => { output += chunk })
    child.stdout.on("data", chunk => { output += chunk; if (output.includes("Pronto: ")) done(true) })
    void ended.then(() => done(false))
  })
  return { ready, output: () => output, stop: async () => {
    spawnSync(join(folder, "node", "node.exe"), [join(app, "server", "launcher.ts"), "stop"], { env: environment(home), cwd: root })
    await ended
  } }
}
async function query(home: string, port: number, sql: string) {
  const client = new pg.Client({ host: "127.0.0.1", port, user: "primos", password: config(home).databasePassword, database: "primos" })
  await client.connect()
  try { return (await client.query(sql)).rows } finally { await client.end() }
}
/** Changes the database of a stopped folder. */
async function edit(home: string, sql: string) {
  const { databasePort } = config(home)
  assert.equal(tool(home, "-w", "-l", join(home, "edit.log"), "-o", "-p " + databasePort, "start"), 0)
  try { await query(home, databasePort, sql) } finally { tool(home, "-m", "fast", "-w", "stop") }
}

const model = join(root, "modelo")
let copies = 0
function copy() {
  const n = ++copies, home = join(root, "dados " + n)
  cpSync(model, home, { recursive: true })
  writeFileSync(join(home, "config.json"), JSON.stringify({ ...config(home), apiPort: ports.port(100 + n * 10), databasePort: ports.port(105 + n * 10) }))
  homes.push(home)
  return home
}
/** The program folder of a version with one more migration. */
function nextVersion(name: string, sql: string) {
  const place = join(root, name), app = join(place, "app"), migration = join(app, "prisma", "migrations", "299912310000_probe")
  mkdirSync(app, { recursive: true })
  for (const item of readdirSync(join(folder, "app"))) if (item !== "node_modules") cpSync(join(folder, "app", item), join(app, item), { recursive: true })
  symlinkSync(join(folder, "app", "node_modules"), join(app, "node_modules"), "junction")
  symlinkSync(join(folder, "pgsql"), join(place, "pgsql"), "junction")
  mkdirSync(migration)
  writeFileSync(join(migration, "migration.sql"), sql)
  return app
}

describe("the package after something went wrong", { skip: !existsSync(join(folder, "manifest.json")), concurrency: 4, timeout: 300_000 }, () => {
  before(async () => {
    homes.push(model)
    mkdirSync(model)
    writeFileSync(join(model, "config.json"), JSON.stringify({ apiPort: ports.port(100), databasePort: ports.port(105), databasePassword: "a".repeat(64), adminPassword: "b".repeat(64) }))
    const first = await launch(model)
    assert.ok(first.ready, first.output())
    const made = await fetch(`http://127.0.0.1:${config(model).apiPort}/api/setup`, { method: "POST", body: JSON.stringify({ login: "ana", secret: "senha de teste" }) })
    assert.equal(made.status, 201)
    await first.stop()
  })
  after(async () => {
    for (const child of running) child.kill()
    for (const home of homes) if (existsSync(join(home, "pg17")) && tool(home, "status") === 0) tool(home, "-m", "immediate", "-w", "stop")
    await ports.release()
    rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })
  })

  test("a power cut in the middle of a migration does not block the next start", async () => {
    const home = copy()
    // Prisma notes the start of a migration first. Its changes are one transaction, so a cut leaves only that note.
    await edit(home, `INSERT INTO "_prisma_migrations" (id, checksum, migration_name, started_at) VALUES ('cut', 'x', '299912310000_probe', now())`)
    const app = nextVersion("sonda", 'CREATE TABLE "PackageProbe" (id int);')
    const started = await launch(home, app)
    assert.ok(started.ready, started.output())
    assert.equal((await get(home, "/api/setup")).needed, false)
    assert.equal((await query(home, config(home).databasePort, 'SELECT count(*)::int AS n FROM "PackageProbe"'))[0].n, 0)
    await started.stop()
  })

  test("a version that never starts does not push out the other copies", async () => {
    const home = copy(), app = nextVersion("quebrada", 'CREATE TABLE "PackageProbe" (id int);\nSELECT 1/0;')
    const names = () => readdirSync(join(home, "backups"))
    mkdirSync(join(home, "backups"), { recursive: true })
    for (let day = 10; day < 40; day++) writeFileSync(join(home, "backups", `primos-20250101-0000${day}.dump`), "")
    for (let i = 0; i < 4; i++) {
      const started = await launch(home, app)
      assert.equal(started.ready, false)
      assert.match(started.output(), /atualização da base falhou/)
      await new Promise(done => setTimeout(done, 1000))
    }
    assert.ok(names().filter(name => /-0000\d\d\.dump$/.test(name)).length >= 28, "Windows restarts the service again and again, and each start made a copy")
    assert.ok(names().some(name => name.includes("-before-")), "one copy from before stays")
  })

  test("a missing database is never replaced by an empty one", async () => {
    const home = copy()
    // As left by a cut between the two moves that bring the previous data back.
    renameSync(join(home, "pg17"), join(home, "pg17.0123456789abcdef0123456789abcdef.failed"))
    const started = await launch(home)
    assert.equal(started.ready, false, "it opened an empty restaurant")
    assert.match(started.output(), /Nada foi alterado/)
    assert.equal(existsSync(join(home, "pg17")), false)
  })

  test("another program on the web port does not keep it from starting", async () => {
    const home = copy(), usual = config(home).apiPort
    const other = createServer(socket => socket.destroy())
    await new Promise<void>((done, fail) => other.once("error", fail).listen(usual, "127.0.0.1", done))
    try {
      const started = await launch(home)
      assert.ok(started.ready, started.output())
      assert.notEqual(config(home).apiPort, usual)
      assert.match(started.output(), new RegExp(`porta ${usual}`))
      assert.equal((await get(home, "/api/setup")).needed, false)
      await started.stop()
    } finally { other.close() }
    // It stays there, so shortcuts and screens do not change address twice.
    const kept = config(home).apiPort
    const again = await launch(home)
    assert.ok(again.ready, again.output())
    assert.equal(config(home).apiPort, kept)
    await again.stop()
  })

  test("a database that dies under an open Primos is noticed, and everything opens again", async () => {
    const home = copy(), started = await launch(home)
    assert.ok(started.ready, started.output())
    const address = `http://127.0.0.1:${config(home).apiPort}/api/health`
    // Only the database of this test's own folder, and not its children: killed first, they make it start others, and one
    // caught halfway stays frozen, holding the files.
    const pid = Number(readFileSync(join(home, "pg17", "postmaster.pid"), "utf8").split("\n")[0])
    spawnSync(join(windows, "System32", "taskkill.exe"), ["/PID", String(pid), "/F"], { stdio: "ignore" })
    for (let i = 0; i < 400 && !/base de dados parou/.test(started.output()); i++) await new Promise(done => setTimeout(done, 100))
    assert.match(started.output(), /A base de dados parou/, "the server stayed open without its database")
    await started.stop()
    assert.equal(await fetch(address).then(() => true, () => false), false)
    // What Windows does next.
    const again = await launch(home)
    assert.ok(again.ready, again.output() + readdirSync(join(home, "pg17", "log")).map(name => readFileSync(join(home, "pg17", "log", name), "utf8")).join("\n").slice(-3000))
    assert.equal((await get(home, "/api/setup")).needed, false)
    await again.stop()
  })

  test("a damaged config.json is replaced by its other copy, and without one nothing is touched", async () => {
    const home = copy(), first = await launch(home)
    assert.ok(first.ready, first.output())
    await first.stop()
    const saved = config(home)
    writeFileSync(join(home, "config.json"), '{"apiPort": 30')
    const started = await launch(home)
    assert.ok(started.ready, started.output())
    assert.match(started.output(), /config\.json estava danificado ou faltando/)
    assert.deepEqual(config(home), saved)
    assert.equal((await get(home, "/api/setup")).needed, false)
    await started.stop()
    for (const file of ["config.json", "config-2.json"]) writeFileSync(join(home, file), "\0".repeat(200))
    const refused = await launch(home)
    assert.equal(refused.ready, false)
    assert.match(refused.output(), /danificado.*Nada foi alterado/)
    assert.ok(existsSync(join(home, "pg17", "PG_VERSION")))
  })

  test("a port taken between the check and the opening is replaced", async () => {
    const home = copy(), usual = config(home).apiPort, flag = join(home, "logs", "tomada.txt"), steal = join(root, "toma-porta.mjs")
    mkdirSync(join(home, "logs"), { recursive: true })
    // The first server finds its port held, although the launcher has just seen it free.
    writeFileSync(steal, `import { createServer } from "node:net"; import { existsSync, writeFileSync } from "node:fs"
      if (process.argv[1]?.endsWith("service.ts") && !existsSync(process.env.PRIMOS_TEST_FLAG)) {
        writeFileSync(process.env.PRIMOS_TEST_FLAG, "")
        await new Promise(done => createServer().listen(Number(process.env.API_PORT), "127.0.0.1", done))
      }`)
    const started = await launch(home, join(folder, "app"), { NODE_OPTIONS: "--import=" + pathToFileURL(steal).href, PRIMOS_TEST_FLAG: flag })
    assert.ok(started.ready, started.output())
    assert.ok(existsSync(flag))
    assert.notEqual(config(home).apiPort, usual)
    assert.match(started.output(), new RegExp(`porta ${usual}`))
    assert.equal((await get(home, "/api/setup")).needed, false)
    await started.stop()
  })

  test("without internet the restaurant starts, sells, prints and closes as usual", async () => {
    const home = copy(), log = join(home, "logs", "fora.txt"), block = join(root, "sem-internet.mjs")
    mkdirSync(join(home, "logs"), { recursive: true })
    // Every connection of the server's own programs that is not to this computer fails at once, and is written down.
    writeFileSync(block, `import net from "node:net"; import dns from "node:dns"; import { appendFileSync } from "node:fs"
      const local = host => !host || ["127.0.0.1", "::1", "localhost"].includes(host)
      const fail = host => { appendFileSync(process.env.PRIMOS_TEST_LOG, host + "\\n"); return Object.assign(new Error("getaddrinfo ENOTFOUND " + host), { code: "ENOTFOUND" }) }
      const connect = net.Socket.prototype.connect, lookup = dns.lookup, promised = dns.promises.lookup
      net.Socket.prototype.connect = function (...args) {
        const options = Array.isArray(args[0]) ? args[0][0] : args[0]
        if (typeof options !== "object" || options.path || local(options.host)) return connect.apply(this, args)
        process.nextTick(() => this.destroy(fail(options.host))); return this
      }
      dns.lookup = (host, options, done = options) => local(host) ? lookup(host, options, done) : process.nextTick(done, fail(host))
      dns.promises.lookup = (host, ...rest) => local(host) ? promised(host, ...rest) : Promise.reject(fail(host))`)
    const extra = { NODE_OPTIONS: "--import=" + pathToFileURL(block).href, PRIMOS_TEST_LOG: log, PRIMOS_CLOUDFLARE_URL: "https://cloudflare.invalid/client/v4" }
    const tried = () => existsSync(log) ? [...new Set(readFileSync(log, "utf8").trim().split("\n"))] : []
    let started = await launch(home, join(folder, "app"), extra)
    assert.ok(started.ready, started.output())

    let headers: Record<string, string> = {}
    const call = async (method: string, path: string, body?: object, status = 200) => {
      const response = await fetch(`http://127.0.0.1:${config(home).apiPort}/api/${path}`, { method, headers, body: body && JSON.stringify(body) })
      const text = await response.text()
      assert.equal(response.status, status, path + ": " + text)
      return JSON.parse(text)
    }
    async function service(quantity: number) {
      const session = await call("POST", "session", { login: "ana", secret: "senha de teste" })
      headers = { authorization: headers.authorization ?? "Bearer " + session.deviceToken, "x-staff-session": session.token }
      const menu = await call("GET", "menu")
      const item = menu.items.find((p: { station: string; groups: string[] }) => p.station === "Fryer" && !p.groups.length)
      const id = randomUUID(), now = new Date().toISOString()
      await call("POST", "orders", { id, menuVersion: menu.version, customer: "Teste", orderType: "Pickup", createdAt: now, promisedAt: now, status: "new", source: "Counter",
        total: item.base * quantity, lines: [{ productId: item.id, name: item.name, id: randomUUID(), quantity, stations: [item.station], changes: {} }] }, 201)
      const find = async () => (await call("GET", "queue")).orders.find((order: { id: string }) => order.id === id)
      return { id, find }
    }
    const first = await service(1)
    await call("POST", "cash", { action: "open", opening: "100" })
    for (const status of ["preparing", "ready"]) {
      const order = await first.find()
      for (const { station } of order.stationTasks) await call("PATCH", `orders/${first.id}/stations/${station}`, { status, revision: (await first.find()).revision })
    }
    assert.equal((await first.find()).status, "ready")
    const shift = (await query(home, config(home).databasePort, 'SELECT id FROM "CashShift"'))[0].id
    await call("POST", "cash", { action: "pay", shiftId: shift, method: "pix", orderId: first.id })
    await call("PATCH", `orders/${first.id}/status`, { status: "completed", revision: (await first.find()).revision })
    await query(home, config(home).databasePort, `INSERT INTO "PrintJob" (event, kind, label, content, "printerId", target) VALUES ('offline', 'test', 'x', 'Pedido', 1, 'virtual')`)
    const printed = async () => (await query(home, config(home).databasePort, `SELECT status FROM "PrintJob" WHERE event = 'offline'`))[0].status
    for (let i = 0; i < 50 && await printed() !== "captured"; i++) await new Promise(done => setTimeout(done, 100))
    assert.equal(await printed(), "captured")
    assert.equal((await call("POST", "data/backup")).copies.length, 1)
    assert.match(await (await fetch(`http://127.0.0.1:${config(home).apiPort}/`)).text(), /<div id="root">/)
    assert.deepEqual(tried(), [], "an ordinary service asks nothing of the internet")

    // What does need it says so, and the rest goes on. The names and the token are fictional.
    assert.match((await call("POST", "data/update/check", undefined, 409)).error, /Confira a internet/)
    await call("POST", "settings", { values: { NETWORK_DOMAIN: "caixa.exemplo.invalid", COURIER_DOMAIN: "entregas.exemplo.invalid", CLOUDFLARE_TOKEN: "token-ficticio-de-teste-1234567890" } })
    const network = async () => (await call("GET", "settings")).network
    for (let i = 0; i < 100 && !/internet/.test((await network()).problem); i++) await new Promise(done => setTimeout(done, 200))
    assert.match((await network()).problem, /Confira a internet/)
    await started.stop()

    started = await launch(home, join(folder, "app"), extra)
    assert.ok(started.ready, started.output())
    const second = await service(2)
    assert.equal((await second.find()).status, "new")
    assert.deepEqual(tried().sort(), ["cloudflare.invalid", "github.com"])
    await started.stop()
  })

  test("a PostgreSQL still recovering after a power cut is waited for", async () => {
    const home = copy(), { databasePort } = config(home)
    // Stands for a long recovery: PostgreSQL refuses connections until this command ends.
    writeFileSync(join(home, "pg17", "recovery.signal"), "")
    appendFileSync(join(home, "pg17", "postgresql.conf"), "\nhot_standby = off\nrestore_command = 'ping -n 7 127.0.0.1 >nul & exit 1'\n")
    tool(home, "-W", "-l", join(home, "edit.log"), "-o", "-p " + databasePort, "start")
    for (let i = 0; i < 50 && tool(home, "status") !== 0; i++) await new Promise(done => setTimeout(done, 100))
    const started = await launch(home)
    assert.ok(started.ready, started.output())
    assert.equal((await get(home, "/api/setup")).needed, false)
    await started.stop()
  })
})
