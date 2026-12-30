// Exercises the built Windows package (npm run package) in a temporary data folder, without Node.js or PostgreSQL on PATH.
import assert from "node:assert/strict"
import { spawn, spawnSync, execFileSync, type ChildProcess } from "node:child_process"
import { createServer } from "node:net"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import pg from "pg"
import { appDirectory, version } from "../server/paths.ts"
import { reservePorts } from "./package-ports.ts"

const built = join(appDirectory, "data", "package", version)
const windows = process.env.SystemRoot ?? "C:\\Windows"

test("the package runs, restarts, updates and refuses a downgrade", { skip: !existsSync(join(built, "manifest.json")), timeout: 360_000 }, async t => {
  const root = mkdtempSync(join(tmpdir(), "primos pacote "))
  const home = join(root, "dados")
  // A copy, since one step adds a migration to it and the other package tests read the built folder meanwhile.
  // The large parts nothing writes to are links.
  const folder = join(root, "programa")
  mkdirSync(join(folder, "app"), { recursive: true })
  for (const item of readdirSync(built)) if (!["app", "node", "pgsql"].includes(item)) cpSync(join(built, item), join(folder, item), { recursive: true })
  for (const item of readdirSync(join(built, "app"))) if (item !== "node_modules") cpSync(join(built, "app", item), join(folder, "app", item), { recursive: true })
  for (const part of ["node", "pgsql", join("app", "node_modules")]) symlinkSync(join(built, part), join(folder, part), "junction")
  const ports = await reservePorts()
  const env: NodeJS.ProcessEnv = { SystemRoot: windows, PATH: join(windows, "System32"), TEMP: tmpdir(), TMP: tmpdir(),
    USERPROFILE: process.env.USERPROFILE, PRIMOS_HOME: home, ...ports.env }
  const launch = (...args: string[]) => spawn(join(folder, "node", "node.exe"), [join(folder, "app", "server", "launcher.ts"), ...args],
    { env, cwd: root, windowsHide: true })
  let running: ChildProcess | undefined
  const migration = join(folder, "app", "prisma", "migrations", "299912310000_package_test")

  async function finish(child: ChildProcess) {
    let output = ""
    child.stdout!.on("data", chunk => { output += chunk })
    child.stderr!.on("data", chunk => { output += chunk })
    const code = await new Promise<number | null>(done => child.once("close", done))
    return { code, output }
  }
  async function start() {
    const child = running = launch()
    let output = ""
    await new Promise<void>((ready, fail) => {
      child.stderr!.on("data", chunk => { output += chunk })
      child.stdout!.on("data", chunk => { output += chunk; if (output.includes("Pronto: ")) ready() })
      child.once("exit", code => fail(new Error(`exit ${code}\n${output}`)))
    })
    return output
  }
  const config = () => JSON.parse(readFileSync(join(home, "config.json"), "utf8"))
  const url = (path: string) => `http://127.0.0.1:${config().apiPort}${path}`
  const get = async (path: string) => (await fetch(url(path))).json()
  const databaseUp = () => spawnSync(join(folder, "pgsql", "bin", "pg_ctl.exe"), ["-D", join(home, "pg17"), "status"]).status === 0
  const databasePort = () => Number(readFileSync(join(home, "pg17", "postmaster.pid"), "utf8").split("\n")[3])
  async function query(sql: string) {
    const client = new pg.Client({ host: "127.0.0.1", port: databasePort(), user: "primos", password: config().databasePassword, database: "primos" })
    await client.connect()
    try { return (await client.query(sql)).rows } finally { await client.end() }
  }
  async function stop() {
    const child = running!
    const exited = new Promise(done => child.once("exit", done))
    assert.equal((await finish(launch("stop"))).code, 0)
    await exited
    running = undefined
    assert.equal(databaseUp(), false)
  }

  try {
    await t.test("first start is empty, private and not a demo", async () => {
      // As left by a power cut during an earlier first start.
      mkdirSync(join(home, "logs"), { recursive: true })
      writeFileSync(join(home, "config.json.new"), '{"apiPort": 30')
      const files = () => [folder, built].flatMap(place => (readdirSync(place, { recursive: true }) as string[]).map(name => join(place, name)))
      const before = new Set(files())
      assert.ok(before.has(join(folder, "PrimosTray.exe")))
      await start()
      assert.deepEqual(files().filter(name => !before.has(name)), [], "The service account cannot write to the program folder")
      const health = await get("/api/health")
      assert.deepEqual([health.ok, health.demo, health.version], [true, false, version])
      assert.match(await (await fetch(url("/"))).text(), /<div id="root">/)
      assert.equal((await get("/api/setup")).needed, true)
      const opened = await fetch(url("/api/open"), { redirect: "manual" })
      assert.deepEqual([opened.status, opened.headers.get("location")], [302, "/"])
      assert.deepEqual(await query('SELECT origin, "lastNumber" FROM "ServiceState"'), [{ origin: "local", lastNumber: 1000 }])
      assert.equal((await query('SELECT count(*)::int AS n FROM "Order"'))[0].n, 0)
      // Only SYSTEM, Administrators and this user: no inherited entries for everyone else.
      const access = execFileSync("icacls", [home], { encoding: "utf8" })
      assert.equal(access.match(/\(OI\)\(CI\)\(F\)/g)?.length, 3, access)
      assert.doesNotMatch(access, /\(I\)/)
      const made = await fetch(url("/api/setup"), { method: "POST", body: JSON.stringify({ login: "ana", secret: "senha de teste" }) })
      assert.equal(made.status, 201)
    })
    await t.test("the bundled tools can rehearse without an installed PostgreSQL", async () => {
      const session = await (await fetch(url("/api/session"), { method: "POST", body: JSON.stringify({ login: "ana", secret: "senha de teste" }) })).json()
      const headers = { authorization: "Bearer " + session.deviceToken, "x-staff-session": session.token }
      const response = await fetch(url("/api/data/backup/rehearse"), { method: "POST", headers, body: "{}" })
      assert.equal(response.status, 200)
      assert.equal((await response.json()).rehearsal.result, "passed")
      assert.equal((await get("/api/health")).ok, true)
    })
    await t.test("a second start is refused and leaves the first alone", async () => {
      const second = await finish(launch())
      assert.equal(second.code, 1)
      assert.match(second.output, /já está aberto/)
      assert.equal((await get("/api/health")).ok, true)
    })
    await t.test("stop and start keep data and address", async () => {
      const before = config()
      await stop()
      await start()
      assert.deepEqual(config(), before)
      assert.equal((await get("/api/setup")).needed, false)
    })
    await t.test("a killed launcher recovers", async () => {
      const gone = new Promise(done => running!.once("exit", done))
      running!.kill()
      await gone
      // Its server notices and closes; PostgreSQL stays up and is picked up again.
      for (let i = 0; i < 100 && await fetch(url("/api/health")).then(() => true, () => false); i++) await new Promise(done => setTimeout(done, 100))
      assert.equal(databaseUp(), true)
      await start()
      assert.equal((await get("/api/setup")).needed, false)
      await stop()
    })
    await t.test("another program on the database port does not keep it from starting", async () => {
      const usual = config().databasePort
      assert.ok(usual < 49152, "Windows lends the ports above to any program")
      const other = createServer()
      await new Promise<void>((ready, fail) => other.once("error", fail).listen(usual, "127.0.0.1", ready))
      try {
        assert.match(await start(), /Usando a porta/)
        assert.notEqual(databasePort(), usual)
        assert.equal((await query('SELECT count(*)::int AS n FROM "Staff"'))[0].n, 1)
        // PostgreSQL outlives a killed launcher, which must find it on that port again.
        const gone = new Promise(done => running!.once("exit", done))
        running!.kill()
        await gone
        for (let i = 0; i < 100 && await fetch(url("/api/health")).then(() => true, () => false); i++) await new Promise(done => setTimeout(done, 100))
        await start()
        assert.equal((await get("/api/setup")).needed, false)
        await stop()
      } finally { other.close() }
      assert.equal(config().databasePort, usual)
      await start()
      assert.equal(databasePort(), usual)
      await stop()
    })
    await t.test("the service host logs, stops cleanly and never leaves a server behind", async () => {
      const host = async () => {
        const child = running = spawn(join(folder, "PrimosService.exe"), ["console", "Primos", home], { env, cwd: root, windowsHide: true })
        for (let i = 0; i < 300 && !await fetch(url("/api/health")).then(r => r.ok, () => false); i++) await new Promise(done => setTimeout(done, 100))
        assert.equal((await get("/api/health")).version, version)
        return child
      }
      const first = await host()
      assert.match(readFileSync(join(home, "logs", "primos.log"), "utf8"), /Primos \d.*\r\n.*Restaurant app listening/)
      assert.equal(readdirSync(join(home, "pg17", "log")).length, 1)
      first.stdin!.end()
      assert.equal(await new Promise(done => first.once("exit", done)), 0)
      assert.equal(databaseUp(), false)

      const second = await host()
      second.kill()
      for (let i = 0; i < 200 && databaseUp(); i++) await new Promise(done => setTimeout(done, 100))
      assert.equal(databaseUp(), false)
      assert.equal(await fetch(url("/api/health")).then(() => true, () => false), false)
      running = undefined
    })
    await t.test("an update saves a copy first, and the older version then refuses the base", async () => {
      const copies = () => existsSync(join(home, "backups")) ? readdirSync(join(home, "backups")).filter(name => name.includes("-before-")) : []
      assert.deepEqual(copies(), [])
      mkdirSync(migration)
      writeFileSync(join(migration, "migration.sql"), 'CREATE TABLE "PackageProbe" (id int);')
      await start()
      assert.equal(copies().length, 1)
      assert.equal((await query('SELECT count(*)::int AS n FROM "PackageProbe"'))[0].n, 0)
      assert.equal((await query('SELECT count(*)::int AS n FROM "Staff"'))[0].n, 1)
      await stop()
      rmSync(migration, { recursive: true })
      const older = await finish(launch())
      assert.equal(older.code, 1)
      assert.match(older.output, /versão mais nova/)
      assert.equal(databaseUp(), false)
    })
    await t.test("a data folder without its configuration is left alone", async () => {
      const saved = readFileSync(join(home, "config.json"))
      for (const file of ["config.json", "config-2.json"]) rmSync(join(home, file))
      const refused = await finish(launch())
      assert.equal(refused.code, 1)
      assert.match(refused.output, /Nada foi alterado/)
      writeFileSync(join(home, "config.json"), saved)
    })
  } finally {
    rmSync(migration, { recursive: true, force: true })
    if (running) await finish(launch("stop"))
    if (existsSync(join(home, "pg17")) && databaseUp())
      spawnSync(join(folder, "pgsql", "bin", "pg_ctl.exe"), ["-D", join(home, "pg17"), "-m", "fast", "-w", "stop"], { stdio: "ignore" })
    await ports.release()
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  }
})
