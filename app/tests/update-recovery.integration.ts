// Updates of the built Windows package (npm run package) cut off by a power failure at each step, then the next start.
// The installer's own code runs, with this file in the place of Windows Services: no administrator, no real service, and
// program and data folders in a temporary place. tests/updates.ps1 covers real services.
import assert from "node:assert/strict"
import { execFileSync, spawn, spawnSync, type ChildProcess } from "node:child_process"
import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign } from "node:crypto"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { createServer, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import test, { after, before, describe, type TestContext } from "node:test"
import { brotliDecompressSync } from "node:zlib"
import pg from "pg"
import { packageFiles, packFiles } from "../scripts/pack.ts"
import { appDirectory, version } from "../server/paths.ts"
import type { UpdateResult, UpdateView } from "../src/updates.ts"
import { reservePorts } from "./package-ports.ts"
import { downloadPieces, listName, missingPieces, piecesSize, readList, writeList } from "../server/updateFiles.ts"

const folder = join(appDirectory, "data", "package", version)
const windows = process.env.SystemRoot ?? "C:\\Windows"
const root = mkdtempSync(join(tmpdir(), "primos atualiza "))
const name = "PrimosTeste", old = "0.0.1", good = "0.0.2", broken = "0.0.3"
/** The same database as the old one, a change that PostgreSQL refuses, and one that takes long. */
const alike = "0.0.4", refusing = "0.0.5", slow = "0.0.6"
const versions = [old, good, broken, alike, refusing, slow]
/** A file in the data folder makes the good versions fail: once, always, or by never answering. */
const faults = `import { existsSync as there, readFileSync as read, rmSync as remove } from "node:fs"
const fault = process.env.PRIMOS_HOME + "/falha.txt", kind = there(fault) ? read(fault, "utf8") : ""
if (kind === "uma vez") remove(fault)
if (kind === "calada") await new Promise(done => setTimeout(done, 600_000))
if (kind) process.exit(1)
`
/** A key pair for this run only. The owner's release key is never read. */
const keys = [0, 1].map(() => generateKeyPairSync("rsa", { modulusLength: 2048 }))
const probe = join("prisma", "migrations", "299912310000_probe")
const computers: Computer[] = []
const ports = await reservePorts()
const wait = (ms: number) => new Promise(done => setTimeout(done, ms))

const environment = (): NodeJS.ProcessEnv => ({ SystemRoot: windows, PATH: join(windows, "System32"), TEMP: tmpdir(), TMP: tmpdir(), USERPROFILE: process.env.USERPROFILE, ...ports.env })
const link = (target: string, path: string) => symlinkSync(target, path, "junction")

/** One restaurant PC: its versions, data, services and power. */
class Computer {
  readonly place: string
  readonly home: string
  registered: string
  listed = old
  /** Free bytes on the disk, or empty for the real figure. */
  free = ""
  /** Minutes that a silent server gets, or empty for the real five. */
  minutes = ""
  /** Something to do before the installer gets its answer. */
  meanwhile?: (verb: string, value: string) => Promise<void> | void
  /** Cuts the power when the installer asks for this. */
  cutAt?: (verb: string, value: string) => boolean
  service?: ChildProcess
  installer?: ChildProcess
  server!: Server
  constructor(n: number) {
    this.place = join(root, "pc " + n, "programas")
    this.home = join(root, "pc " + n, "dados")
    for (const each of versions) {
      const target = this.version(each)
      mkdirSync(target, { recursive: true })
      for (const file of ["PrimosService.exe", "UpdateRecovery.exe"]) cpSync(join(root, "comum", each, file), join(target, file))
      for (const part of ["app", "node", "pgsql"]) link(join(root, "comum", each, part), join(target, part))
    }
    cpSync(join(root, "modelo"), this.home, { recursive: true })
    const config = JSON.parse(readFileSync(join(this.home, "config.json"), "utf8"))
    writeFileSync(join(this.home, "config.json"), JSON.stringify({ ...config, apiPort: ports.port(100 + n * 10), databasePort: ports.port(105 + n * 10) }))
    this.registered = this.version(old)
    computers.push(this)
  }
  version(each: string) { return join(this.place, "versions", each) }
  get address() { return `http://127.0.0.1:${JSON.parse(readFileSync(join(this.home, "config.json"), "utf8")).apiPort}` }
  get steps() { return join(this.place, "update-steps.txt") }
  get saved() { return join(this.place, "before-update") }
  get result(): UpdateResult { return JSON.parse(readFileSync(join(this.place, "update-result.json"), "utf8")) }
  /** What a person would record while a version is open. */
  async record() {
    await this.query('CREATE TABLE "Late" (id int)')
    await this.query('INSERT INTO "Late" VALUES (1)')
  }
  async recorded() { return (await this.query(`SELECT count(*)::int AS n FROM pg_tables WHERE tablename = 'Late'`))[0].n === 1 }
  async answers(each: string) { for (let i = 0; i < 600 && await this.health() !== each; i++) await wait(100) }

  async open() {
    this.server = createServer(async (request, response) => {
      const url = new URL(request.url!, "http://x"), verb = url.pathname.slice(1), value = url.searchParams.get("value")!
      await this.meanwhile?.(verb, value)
      if (this.cutAt?.(verb, value)) { this.cutAt = undefined; return void this.powerCut() }
      if (verb === "register") this.registered = value
      if (verb === "list") this.listed = value
      if (verb === "start") this.start()
      if (verb === "stop") await this.stop()
      response.end(verb === "free" ? this.free : verb === "minutes" ? this.minutes : verb === "installed" ? this.registered : verb === "stopped" && !this.service ? "yes" : "")
    })
    await new Promise<void>(done => this.server.listen(0, "127.0.0.1", done))
    return this
  }
  /** Settings the real service would receive from Windows. */
  extra: NodeJS.ProcessEnv = {}
  start() {
    if (this.service) return
    const child = this.service = spawn(join(this.registered, "PrimosService.exe"), ["console", name, this.home], { env: { ...environment(), ...this.extra }, windowsHide: true, stdio: ["pipe", "ignore", "ignore"] })
    child.once("exit", () => { if (this.service === child) this.service = undefined })
  }
  async stop() {
    const child = this.service
    if (!child) return
    const ended = new Promise(done => child.once("exit", done))
    child.stdin!.end()
    await ended
  }
  postgres(...args: string[]) { return spawnSync(join(folder, "pgsql", "bin", "pg_ctl.exe"), ["-D", join(this.home, "pg17"), ...args], { stdio: "ignore" }).status }
  /** Ends every program of this computer at once, with nothing saved. */
  powerCut() {
    for (const child of [this.installer, this.service]) if (child) spawnSync(join(windows, "System32", "taskkill.exe"), ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" })
    if (existsSync(join(this.home, "pg17", "postmaster.pid"))) this.postgres("-m", "immediate", "-w", "stop")
  }
  async run(each: string, verb: "install" | "recover") {
    const { port } = this.server.address() as AddressInfo
    const child = this.installer = spawn(join(this.version(each), "UpdateRecovery.exe"), [verb, name, this.home],
      { env: { ...environment(), PRIMOS_TEST_WINDOWS: `http://127.0.0.1:${port}/` }, windowsHide: true })
    let output = ""
    child.stdout.setEncoding("utf8").on("data", text => { output += text })
    const code = await new Promise<number | null>(done => child.once("close", done))
    this.installer = undefined
    return { code, output: output.trim() }
  }
  /** Windows starts the registered version by itself, and that version asks the helper to look. */
  async powerBack() {
    this.start()
    return this.run(basename(this.registered), "recover")
  }
  async health() { return fetch(this.address + "/api/health").then(async response => response.ok ? (await response.json()).version as string : "", () => "") }
  async query(sql: string) {
    const config = JSON.parse(readFileSync(join(this.home, "config.json"), "utf8"))
    const client = new pg.Client({ host: "127.0.0.1", port: config.databasePort, user: "primos", password: config.databasePassword, database: "primos" })
    await client.connect()
    try { return (await client.query(sql)).rows } finally { await client.end() }
  }
  /** Runs this version with the restaurant's account and nothing left of the update. */
  async settled(each: string) {
    assert.equal(await this.health(), each)
    assert.equal(basename(this.registered), each)
    assert.equal(this.listed, each)
    assert.deepEqual(await this.query('SELECT login FROM "Staff"'), [{ login: "ana" }])
    assert.equal((await this.query(`SELECT count(*)::int AS n FROM pg_tables WHERE tablename = 'PackageProbe'`))[0].n, [old, alike].includes(each) ? 0 : 1)
    assert.equal(existsSync(this.steps), false)
    assert.equal(existsSync(this.saved), false, "the copy of the data beside the programs is gone")
  }
  async close() {
    this.powerCut()
    this.server?.closeAllConnections()
    this.server?.close()
  }
}
/** GitHub's part: whole files, and pieces of the large one. */
async function publish(files: () => Record<string, Buffer | string>, asked: string[] = []) {
  const site = createServer((request, response) => {
    const name = request.url!.slice(1), found = files()[name], range = /^bytes=(\d+)-(\d+)$/.exec(request.headers.range ?? "")
    asked.push(name)
    if (found === undefined) return void response.writeHead(404).end()
    if (!range) return void response.end(found)
    response.writeHead(206).end(Buffer.from(found).subarray(Number(range[1]), Number(range[2]) + 1))
  })
  await new Promise<void>(done => site.listen(0, "127.0.0.1", done))
  return { url: `http://127.0.0.1:${(site.address() as AddressInfo).port}/`, close: () => { site.closeAllConnections(); site.close() } }
}
/** The release of the good version, for a copy that has the old one. */
function changedFiles() {
  const base = join(root, "comum", name + "-Files-" + good)
  const index = readFileSync(base + ".idx"), pack = readFileSync(base + ".bin"), list = brotliDecompressSync(index)
  const changes = { index: basename(base) + ".idx", pack: basename(base) + ".bin", indexSha256: createHash("sha256").update(list).digest("hex") }
  const files = release(good, keys[0], { changes })
  const pieces = missingPieces(readList(list.toString()), readList(readFileSync(join(root, "comum", old, listName), "utf8")))
  return { ...files, changes, index, pack, list, pieces }
}
/** A published release whose "setup program" is random bytes, so nothing here can be installed. */
function release(offered: string, key = keys[0], more = {}) {
  const file = `${name}-Setup-${offered}.exe`, setup = randomBytes(300_000)
  const manifest = Buffer.from(JSON.stringify({ version: offered, file, size: setup.length, sha256: createHash("sha256").update(setup).digest("hex"), notes: "", ...more }))
  return { file, setup, manifest, signature: sign("sha256", manifest, key.privateKey).toString("base64") }
}
/** Another program that has a file open, until the returned function runs. */
async function hold(pc: Computer, file: string) {
  const holder = spawn(join(pc.version(old), "UpdateRecovery.exe"), ["hold", file], { env: environment(), windowsHide: true, stdio: ["pipe", "pipe", "ignore"] })
  await new Promise(done => holder.stdout.once("data", done))
  return async () => {
    const ended = new Promise(done => holder.once("close", done))
    holder.stdin.end()
    await ended
  }
}
let numbers = 0
/** Its programs end with the test. Left open until the last one, eleven of them took several GB of memory. */
function computer(test: TestContext) {
  const pc = new Computer(++numbers)
  test.after(() => pc.close())
  return pc.open()
}

describe("an update cut off by a power failure", { skip: !existsSync(join(folder, "manifest.json")), concurrency: 4, timeout: 900_000 }, () => {
  before(async () => {
    const compiler = join(windows, "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe"), helper = join(root, "UpdateRecovery.exe")
    execFileSync(compiler, ["/nologo", "/codepage:65001", "/main:UpdateRecovery", "/reference:System.ServiceProcess.dll", "/out:" + helper,
      join(appDirectory, "installer", "PrimosService.cs"), join(appDirectory, "tests", "update-recovery.cs")], { stdio: ["ignore", "inherit", "inherit"] })
    for (const each of versions) {
      const place = join(root, "comum", each), app = join(place, "app")
      mkdirSync(app, { recursive: true })
      // Without the 19,000 map files, which are treated like the other 16,000 and doubled the time of this suite.
      for (const item of readdirSync(join(folder, "app"))) if (!["node_modules", "data"].includes(item)) cpSync(join(folder, "app", item), join(app, item), { recursive: true })
      link(join(folder, "app", "node_modules"), join(app, "node_modules"))
      for (const part of ["node", "pgsql"]) link(join(folder, part), join(place, part))
      cpSync(join(folder, "PrimosService.exe"), join(place, "PrimosService.exe"))
      cpSync(helper, join(place, "UpdateRecovery.exe"))
      const { n, e } = keys[0].publicKey.export({ format: "jwk" })
      const base64 = (part = "") => Buffer.from(part, "base64url").toString("base64")
      writeFileSync(join(place, "release-key.xml"), `<RSAKeyValue><Modulus>${base64(n)}</Modulus><Exponent>${base64(e)}</Exponent></RSAKeyValue>`)
      writeFileSync(join(app, "package.json"), JSON.stringify({ ...JSON.parse(readFileSync(join(app, "package.json"), "utf8")), version: each }))
      if (![old, alike].includes(each)) {
        mkdirSync(join(app, probe))
        writeFileSync(join(app, probe, "migration.sql"), 'CREATE TABLE "PackageProbe" (id int);' + (each === refusing ? " SELECT 1/0;" : each === slow ? " SELECT pg_sleep(45);" : ""))
      }
      if ([good, alike].includes(each)) writeFileSync(join(app, "server", "service.ts"), faults + readFileSync(join(app, "server", "service.ts"), "utf8"))
      if (each === broken) writeFileSync(join(app, "server", "service.ts"), "process.exit(1)")
    }
    await packFiles(join(root, "comum", good), join(root, "comum", name + "-Files-" + good), 1)
    // Only the sums in the installed version's list are read, so nothing is compressed for it.
    const installed = join(root, "comum", old)
    writeFileSync(join(installed, listName), writeList(packageFiles(installed).map(path => {
      const bytes = readFileSync(join(installed, path))
      return { path, size: bytes.length, offset: 0, packed: 0, sha256: createHash("sha256").update(bytes).digest("hex") }
    })))
    // The restaurant's data, made by the old version.
    const home = join(root, "modelo")
    mkdirSync(home)
    writeFileSync(join(home, "config.json"), JSON.stringify({ apiPort: ports.port(100), databasePort: ports.port(105), databasePassword: "a".repeat(64), adminPassword: "b".repeat(64) }))
    const first = spawn(join(root, "comum", old, "PrimosService.exe"), ["console", name, home], { env: environment(), windowsHide: true, stdio: ["pipe", "ignore", "ignore"] })
    for (let i = 0; i < 900 && !await fetch(`http://127.0.0.1:${ports.port(100)}/api/health`).then(r => r.ok, () => false); i++) await wait(100)
    const made = await fetch(`http://127.0.0.1:${ports.port(100)}/api/setup`, { method: "POST", body: JSON.stringify({ login: "ana", secret: "senha de teste" }) })
    assert.equal(made.status, 201)
    const ended = new Promise(done => first.once("exit", done))
    first.stdin.end()
    await ended
  })
  after(async () => {
    for (const each of computers) await each.close()
    await ports.release()
    await wait(500)
    rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })
  })

  test("while the data is being saved: the previous version simply continues", async test => {
    const pc = await computer(test)
    pc.cutAt = verb => verb === "close"
    await pc.run(good, "install")
    assert.ok(existsSync(pc.steps))
    const { code, output } = await pc.powerBack()
    assert.equal(code, 0)
    assert.match(output, /interrompida antes de trocar/)
    for (let i = 0; i < 300 && await pc.health() !== old; i++) await wait(100)
    await pc.settled(old)
    assert.deepEqual([pc.result.outcome, pc.result.cause, pc.result.kept], ["failed", "interrupted", false])
    assert.equal((await pc.powerBack()).code, 3, "nothing is left to settle")
  })

  test("before the new version started: it is finished", async test => {
    const pc = await computer(test)
    let changed = false
    pc.cutAt = verb => { if (verb === "register") changed = true; return changed && verb === "start" }
    await pc.run(good, "install")
    assert.equal(basename(pc.registered), good)
    pc.listed = good // Setup records it.
    assert.deepEqual(await pc.powerBack(), { code: 0, output: "" })
    await pc.settled(good)
    assert.deepEqual([pc.result.outcome, pc.result.from, pc.result.to], ["updated", old, good])
  })

  test("with a new version that does not start: the previous one returns with its data", async test => {
    const pc = await computer(test)
    let changed = false
    pc.cutAt = verb => { if (verb === "register") changed = true; return changed && verb === "start" }
    await pc.run(broken, "install")
    pc.listed = broken
    const { code, output } = await pc.powerBack()
    assert.equal(code, 0, output)
    assert.match(output, /0\.0\.1 voltou com os dados de antes/)
    await pc.settled(old)
    assert.ok(readdirSync(pc.home).some(item => item.endsWith(".failed")), "the database that did not open is kept")
  })

  test("without room to go back: nothing changes, and it says how much space is missing", async test => {
    const pc = await computer(test)
    pc.start()
    for (let i = 0; i < 600 && await pc.health() !== old; i++) await wait(100)
    pc.free = "1200000000"
    const asked: string[] = []
    pc.meanwhile = verb => { asked.push(verb) }
    const { code, output } = await pc.run(good, "install")
    assert.equal(code, 1)
    assert.match(output, /Falta espaço livre no disco. Libere pelo menos \d+ GB/)
    assert.deepEqual([pc.result.outcome, pc.result.cause], ["failed", "space"])
    assert.deepEqual(asked.filter(verb => verb === "stop"), [], "the restaurant never closed")
    for (let i = 0; i < 600 && await pc.health() !== old; i++) await wait(100)
    pc.free = ""
    await pc.settled(old)
    assert.equal((await pc.run(good, "install")).code, 0, "works once there is room")
    await pc.settled(good)
  })
  test("while the data is being put back: it is put back, and never replaced by an empty database", async test => {
    const pc = await computer(test)
    pc.cutAt = (verb, value) => verb === "register" && value.endsWith(old)
    await pc.run(broken, "install")
    // The moment between the two moves inside that step.
    assert.match(readFileSync(pc.steps, "utf8"), /returning\n$/)
    renameSync(join(pc.home, "pg17"), join(pc.home, "pg17.0123456789abcdef0123456789abcdef.failed"))
    pc.listed = broken
    const { code, output } = await pc.powerBack()
    assert.equal(code, 0, output)
    await pc.settled(old)
  })

  test("after the data was put back: it is not put back again over newer orders", async test => {
    const pc = await computer(test)
    let back = false
    pc.cutAt = (verb, value) => { if (verb === "register") back = value.endsWith(old); return back && verb === "start" }
    await pc.run(broken, "install")
    assert.equal(basename(pc.registered), old)
    rmSync(join(pc.saved, "PG_VERSION"))
    const { code, output } = await pc.powerBack()
    assert.equal(code, 0, output)
    await pc.settled(old)
  })

  test("with the data back but the new version still in place: that version cannot spoil the data", async test => {
    const pc = await computer(test)
    pc.cutAt = (verb, value) => verb === "register" && value.endsWith(old)
    await pc.run(broken, "install")
    assert.equal(basename(pc.registered), broken)
    pc.listed = broken
    const { code, output } = await pc.powerBack()
    assert.equal(code, 0, output)
    await pc.settled(old)
  })

  test("a new version takes nothing until the installer lets it", async test => {
    const pc = await computer(test)
    writeFileSync(pc.steps, [pc.version(old), "copying", "trying", ""].join("\n"))
    pc.registered = pc.version(alike)
    pc.start()
    const health = () => fetch(pc.address + "/api/health").then(async response => ({ status: response.status, ...await response.json() }), () => ({ status: 0, trial: false }))
    for (let i = 0; i < 600 && !(await health()).trial; i++) await wait(100)
    assert.deepEqual(await health(), { status: 503, ok: false, trial: true, database: "connected", version: alike })
    const refused = await fetch(pc.address + "/api/setup", { method: "POST", body: JSON.stringify({ login: "bia", secret: "outra senha de teste" }) })
    assert.equal(refused.status, 503)
    const jobs = () => pc.query(`SELECT status FROM "PrintJob"`)
    await pc.query(`INSERT INTO "PrintJob" (event, kind, label, content, "printerId", target) VALUES ('trial', 'test', 'x', 'Pedido', 1, 'virtual')`)
    await wait(3000)
    assert.deepEqual(await jobs(), [{ status: "pending" }], "nothing is printed that the previous version would print again")
    assert.notEqual(readFileSync(join(pc.home, "version-in-use.txt"), "utf8"), alike)
    writeFileSync(pc.steps, [pc.version(old), "copying", "trying", "opened", "trying", ""].join("\n"))
    await pc.answers(alike)
    assert.equal(await pc.health(), alike)
    assert.equal(readFileSync(join(pc.home, "version-in-use.txt"), "utf8"), alike)
    for (let i = 0; i < 100 && (await jobs())[0].status !== "captured"; i++) await wait(100)
    assert.deepEqual(await jobs(), [{ status: "captured" }])
  })

  test("in use when the power failed, and then it does not open: the previous one keeps the orders both can read", async test => {
    const pc = await computer(test)
    pc.meanwhile = async (verb, value) => { if (verb === "restarts" && value === "yes") await pc.record() }
    pc.cutAt = (verb, value) => verb === "restarts" && value === "yes"
    await pc.run(alike, "install")
    writeFileSync(join(pc.home, "falha.txt"), "sempre")
    pc.meanwhile = undefined
    const { code, output } = await pc.powerBack()
    assert.equal(code, 0, output)
    assert.match(output, /0\.0\.1 voltou com todos os dados/)
    await pc.settled(old)
    assert.ok(await pc.recorded(), "an order recorded after the update was lost")
    assert.deepEqual([pc.result.outcome, pc.result.kept], ["returned", false])
  })

  test("in use with a changed database, and the return cut off too: what was recorded is kept and told", async test => {
    const pc = await computer(test)
    pc.meanwhile = async (verb, value) => { if (verb === "restarts" && value === "yes") await pc.record() }
    pc.cutAt = (verb, value) => verb === "restarts" && value === "yes"
    await pc.run(good, "install")
    writeFileSync(join(pc.home, "falha.txt"), "sempre")
    pc.meanwhile = undefined
    pc.cutAt = (verb, value) => verb === "register" && value.endsWith(old)
    await pc.powerBack()
    assert.match(readFileSync(pc.steps, "utf8"), /used\n/)
    const { code, output } = await pc.powerBack()
    assert.equal(code, 0, output)
    await pc.settled(old)
    assert.equal(await pc.recorded(), false)
    assert.deepEqual([pc.result.outcome, pc.result.kept], ["returned", true])
    // Opens the kept databases and looks for the record.
    await pc.stop()
    const found = []
    for (const kept of readdirSync(pc.home).filter(item => item.endsWith(".failed"))) {
      renameSync(join(pc.home, "pg17"), join(pc.home, "de lado"))
      renameSync(join(pc.home, kept), join(pc.home, "pg17"))
      assert.equal(pc.postgres("-w", "-l", join(pc.home, "x.log"), "-o", "-p " + new URL(pc.address).port.replace(/0$/, "5"), "start"), 0)
      found.push(await pc.recorded())
      pc.postgres("-m", "fast", "-w", "stop")
      renameSync(join(pc.home, "pg17"), join(pc.home, kept))
      renameSync(join(pc.home, "de lado"), join(pc.home, "pg17"))
    }
    assert.ok(found.includes(true), "the database with the newer records was deleted")
  })

  test("a first start that fails once is tried again instead of going back", async test => {
    const pc = await computer(test)
    writeFileSync(join(pc.home, "falha.txt"), "uma vez")
    const { code, output } = await pc.run(good, "install")
    assert.equal(code, 0, output)
    assert.equal(existsSync(join(pc.home, "falha.txt")), false, "it did fail")
    await pc.settled(good)
  })

  test("a long change of the database is waited for, and a silent server is not", async test => {
    const pc = await computer(test)
    // Shorter than the change itself, and long enough for the server to load with other tests beside it.
    pc.minutes = "0.5"
    const { code: waited, output } = await pc.run(slow, "install")
    assert.equal(waited, 0, output)
    await pc.settled(slow)
    const other = await computer(test)
    other.minutes = "0.5"
    writeFileSync(join(other.home, "falha.txt"), "calada")
    const { code } = await other.run(good, "install")
    assert.equal(code, 1)
    await other.settled(old)
    assert.deepEqual([other.result.outcome, other.result.cause], ["returned", "slow"])
  })

  test("a change that the database refuses: tried once, and the previous version returns", async test => {
    const pc = await computer(test), started: string[] = []
    pc.meanwhile = verb => { if (verb === "start") started.push(basename(pc.registered)) }
    const { code, output } = await pc.run(refusing, "install")
    assert.equal(code, 1, output)
    await pc.settled(old)
    assert.deepEqual([pc.result.outcome, pc.result.cause, pc.result.kept], ["returned", "migration", false])
    assert.deepEqual(started, [refusing, old])
  })

  test("a file held by another program after the recovery does not undo a version that works", async test => {
    const pc = await computer(test)
    let changed = false
    pc.cutAt = verb => { if (verb === "register") changed = true; return changed && verb === "start" }
    await pc.run(good, "install")
    const release = await hold(pc, join(pc.saved, "PG_VERSION"))
    try {
      assert.deepEqual(await pc.powerBack(), { code: 0, output: "" })
      assert.equal(await pc.health(), good)
      assert.equal(basename(pc.registered), good)
      assert.equal(pc.result.outcome, "updated")
      assert.equal(existsSync(pc.steps), false)
    } finally { await release() }
    // What stayed is removed by the next update.
    assert.equal((await pc.run(alike, "install")).code, 1, "0.0.4 has no use for the changed database, so it goes back")
    await pc.settled(good)
  })

  test("a failure between the copy and the change of version opens the previous one", async test => {
    const pc = await computer(test), release = await hold(pc, join(pc.home, "version-in-use.txt"))
    try { assert.equal((await pc.run(good, "install")).code, 1) } finally { await release() }
    await pc.answers(old)
    assert.equal(await pc.health(), old)
    assert.deepEqual([pc.result.outcome, pc.result.cause], ["failed", "locked"])
    // The start that finds the list of steps clears it, as the service does by itself.
    assert.equal((await pc.powerBack()).code, 0)
    await pc.settled(old)
  })

  test("the saved data is gone: nothing is deleted, and the result says that Primos is closed", async test => {
    const pc = await computer(test)
    pc.cutAt = (verb, value) => verb === "register" && value.endsWith(old)
    await pc.run(broken, "install")
    rmSync(join(pc.saved, "PG_VERSION"))
    const { code, output } = await pc.powerBack()
    assert.equal(code, 0)
    assert.match(output, /não estão completos/)
    assert.equal(pc.result.outcome, "closed")
    assert.ok(existsSync(pc.steps), "the next start tries again")
    assert.ok(existsSync(join(pc.home, "pg17", "PG_VERSION")))
    // A setup run by hand does not build on it.
    assert.equal((await pc.run(good, "install")).code, 1)
    assert.ok(existsSync(join(pc.home, "pg17", "PG_VERSION")))
  })

  test("two installs at the same time take turns", async test => {
    const pc = await computer(test)
    const ends = await Promise.all([pc.run(good, "install"), pc.run(good, "install")])
    assert.deepEqual(ends.map(end => end.code), [0, 0], ends.map(end => end.output).join("\n"))
    await pc.settled(good)
    assert.equal(pc.result.outcome, "updated")
  })

  test("a setup run by hand settles the interrupted one first", async test => {
    const pc = await computer(test)
    let changed = false
    pc.cutAt = verb => { if (verb === "register") changed = true; return changed && verb === "start" }
    await pc.run(broken, "install")
    const { code, output } = await pc.run(good, "install")
    assert.equal(code, 0, output)
    await pc.settled(good)
    assert.match(readFileSync(join(pc.place, "Primos.url"), "utf8"), new RegExp(pc.address))
  })

  test("the helper installs only what the release key signed, unchanged", async () => {
    const check = (files: ReturnType<typeof release>, change = (_place: string) => {}) => {
      const place = mkdtempSync(join(root, "versao "))
      writeFileSync(join(place, files.file), files.setup)
      writeFileSync(join(place, "latest.json"), files.manifest)
      writeFileSync(join(place, "latest.sig"), files.signature + "\n")
      change(place)
      const { status, stdout, stderr } = spawnSync(join(root, "comum", old, "PrimosService.exe"), ["verify", place], { encoding: "utf8", windowsHide: true })
      return status === 0 ? stdout.trim() : "refused: " + stderr.trim()
    }
    assert.equal(check(release(good)), good)
    assert.match(check(release(good, keys[1])), /refused: Assinatura/, "another key")
    const files = release(good)
    assert.match(check({ ...files, manifest: Buffer.from(files.manifest.toString().replace(good, "9.9.9")) }), /refused: Assinatura/)
    assert.match(check({ ...files, setup: Buffer.concat([files.setup, Buffer.from("x")]) }), /refused: O arquivo baixado/)
    assert.match(check({ ...files, signature: "" }), /refused/)
    assert.match(check(files, place => rmSync(join(place, "latest.sig"))), /refused/)
    assert.match(check(files, place => rmSync(join(place, files.file))), /refused/)
  })

  test("a download that breaks, changes or is badly signed installs nothing and can be tried again", async test => {
    const pc = await computer(test)
    let files = release(good), cut = false
    const site = createServer((request, response) => {
      const asked = request.url!.slice(1)
      if (asked === "latest.json") return void response.end(files.manifest)
      if (asked === "latest.sig") return void response.end(files.signature)
      if (asked !== files.file) return void response.writeHead(404).end()
      response.writeHead(200, { "content-length": files.setup.length })
      if (cut) response.write(files.setup.subarray(0, 100_000), () => setTimeout(() => response.destroy(), 100))
      else response.end(files.setup)
    })
    await new Promise<void>(done => site.listen(0, "127.0.0.1", done))
    // No service of this name exists here, so the last step has nothing to start.
    pc.extra = { PRIMOS_SERVICE: "PrimosTesteSemServico", PRIMOS_UPDATE_URL: `http://127.0.0.1:${(site.address() as AddressInfo).port}/` }
    try {
      pc.start()
      for (let i = 0; i < 300 && await pc.health() !== old; i++) await wait(100)
      const login = await (await fetch(pc.address + "/api/session", { method: "POST", body: JSON.stringify({ login: "ana", secret: "senha de teste" }) })).json()
      const headers = { authorization: "Bearer " + login.deviceToken, "x-staff-session": login.token }
      const call = async (path: string, body?: object) => {
        const response = await fetch(pc.address + "/api/data/update" + path, { method: path || body ? "POST" : "GET", headers, body: body && JSON.stringify(body) })
        return { status: response.status, ...await response.json() }
      }
      const attempt = async () => {
        assert.equal((await call("/check")).available.version, good)
        assert.equal((await call("", { version: good })).status, 200)
        for (let i = 0; i < 100 && (await call("")).phase !== "idle"; i++) await wait(100)
        assert.equal(existsSync(join(pc.home, "updates", "latest.json")), false, "nothing is left for the helper")
        return (await call("")).last.problem
      }
      cut = true
      assert.match(await attempt(), /download falhou/)
      assert.equal((await call("")).last.cause, "internet")
      const kept = join(pc.home, "updates", files.file + ".part")
      assert.ok(statSync(kept).size >= 100_000, "what arrived stays for the next try")
      // It is told after a restart too, and the part is still there.
      await pc.stop()
      pc.start()
      await pc.answers(old)
      assert.equal((await call("")).last.cause, "internet")
      assert.ok(existsSync(kept))
      cut = false
      const whole = files
      files = { ...files, setup: Buffer.from(files.setup).fill(0, 0, 10) }
      assert.match(await attempt(), /não confere/)
      files = whole
      assert.match(await attempt(), /iniciar a instalação/, "a good download goes as far as the helper")
      // The computer turns off in the middle of a download.
      writeFileSync(join(pc.home, "update-attempt.json"), JSON.stringify({ at: new Date().toISOString(), to: good, from: old, state: "downloading", cause: "", problem: "", returned: "" }))
      assert.deepEqual([(await call("")).last.outcome, (await call("")).last.cause], ["failed", "interrupted"])
      files = release("0.0.9", keys[1])
      const refused = await call("/check")
      assert.deepEqual([refused.status, /assinatura/.test(refused.error)], [409, true])
      assert.equal(await pc.health(), old)
    } finally { site.closeAllConnections(); site.close() }
  })

  test("only the changed files: Primos stays open until the new version is complete, then changes to it", async test => {
    const pc = await computer(test), files = changedFiles(), download = join(pc.home, "updates"), target = pc.version(good)
    assert.ok(files.pieces.length > 0 && piecesSize(files.pieces) < 1_000_000, `${piecesSize(files.pieces)} bytes to download`)
    for (const file of [listName, "release-key.xml"]) cpSync(join(root, "comum", old, file), join(pc.version(old), file))
    // Left by a try that did not start.
    rmSync(target, { recursive: true })
    mkdirSync(target)
    writeFileSync(join(target, "left.txt"), "")
    pc.start()
    for (let i = 0; i < 300 && await pc.health() !== old; i++) await wait(100)

    const site = await publish(() => ({ [files.changes.pack]: files.pack }))
    try { await downloadPieces(site.url + files.changes.pack, files.pieces, join(download, "files"), () => {}) } finally { site.close() }
    const downloaded = readdirSync(join(download, "files"))
    assert.ok(downloaded.length < 20, downloaded.length + " files")
    writeFileSync(join(download, "latest.json"), files.manifest)
    writeFileSync(join(download, "latest.sig"), files.signature)
    writeFileSync(join(download, listName), files.list)
    const work = join(pc.place, "update")
    const assemble = () => {
      rmSync(work, { recursive: true, force: true })
      mkdirSync(work)
      // The helper copies these two before anything else.
      for (const file of ["latest.json", "latest.sig"]) cpSync(join(download, file), join(work, file))
      return spawn(join(pc.version(old), "UpdateRecovery.exe"), ["assemble", download, work], { env: { ...environment(), PRIMOS_TEST_WINDOWS: `http://127.0.0.1:${(pc.server.address() as AddressInfo).port}/` }, windowsHide: true })
    }
    const finished = async (child = assemble()) => {
      let output = ""
      child.stdout.setEncoding("utf8").on("data", text => { output += text })
      const code = await new Promise<number | null>(done => child.once("close", done))
      return { code, output: output.trim() }
    }
    const refused = async (reason: RegExp, change: () => void, undo: () => void) => {
      change()
      const { code, output } = await finished()
      undo()
      assert.equal(code, 1)
      assert.match(output, reason)
      assert.deepEqual(readdirSync(target), ["left.txt"], "nothing took the place of a version")
    }
    const list = join(download, listName)
    await refused(/não confere/, () => writeFileSync(list, files.list.toString().replace("app/package.json", "app/package2.json")), () => writeFileSync(list, files.list))
    await refused(/Assinatura/, () => writeFileSync(join(download, "latest.sig"), release(good, keys[1]).signature), () => writeFileSync(join(download, "latest.sig"), files.signature))
    // The smallest one is copied early enough for the check to matter, whatever its place in the list.
    const one = join(download, "files", downloaded[0]), whole = readFileSync(one), other = Buffer.from(whole)
    other[0] ^= 1
    await refused(/arquivo não confere/, () => writeFileSync(one, other), () => writeFileSync(one, whole))

    await refused(/Falta espaço/, () => { pc.free = "1000" }, () => { pc.free = "" })

    // The power fails while the files are copied. The next try starts over.
    const cut = assemble()
    while (!existsSync(join(work, "version", "app"))) await wait(20)
    cut.kill()
    await new Promise(done => cut.once("close", done))
    assert.deepEqual(readdirSync(target), ["left.txt"])

    const began = Date.now()
    assert.deepEqual(await finished(), { code: 0, output: target })
    test.diagnostic(`${readList(files.list.toString()).length} files put together in ${Date.now() - began} ms`)
    assert.equal(await pc.health(), old, "still open")
    assert.ok(statSync(join(target, "app", "package-lock.json")).nlink > 1, "unchanged files are shared")
    assert.equal(statSync(join(target, "node", "node.exe")).nlink, 1, "programs in use would keep an older version from being deleted")
    const listed = readList(files.list.toString())
    for (const file of listed) assert.equal(statSync(join(target, file.path)).size, file.size)
    assert.equal(readdirSync(target, { recursive: true, withFileTypes: true }).filter(item => item.isFile()).length, listed.length + 1, "the listed files, the list and nothing else")
    const { code, output } = await pc.run(good, "install")
    assert.equal(code, 0, output)
    await pc.settled(good)
  })

  test("the server downloads only the changed files, and the whole setup when that fails", async test => {
    const pc = await computer(test), files = changedFiles(), asked: string[] = []
    let pack = files.pack
    const site = await publish(() => ({ "latest.json": files.manifest, "latest.sig": files.signature, [files.changes.index]: files.index, [files.changes.pack]: pack, [files.file]: files.setup }), asked)
    pc.extra = { PRIMOS_SERVICE: "PrimosTesteSemServico", PRIMOS_UPDATE_URL: site.url }
    try {
      pc.start()
      for (let i = 0; i < 300 && await pc.health() !== old; i++) await wait(100)
      const login = await (await fetch(pc.address + "/api/session", { method: "POST", body: JSON.stringify({ login: "ana", secret: "senha de teste" }) })).json()
      const headers = { authorization: "Bearer " + login.deviceToken, "x-staff-session": login.token }
      const call = async (path: string, body?: object) => (await fetch(pc.address + "/api/data/update" + path, { method: path || body ? "POST" : "GET", headers, body: body && JSON.stringify(body) })).json()
      const attempt = async () => {
        asked.length = 0
        await call("", { version: good })
        for (let i = 0; i < 200 && (await call("")).phase !== "idle"; i++) await wait(100)
        return (await call("")).last.problem
      }
      // The setup here is smaller than any real one, so the changes must be smaller still.
      assert.equal((await call("/check")).available.size, piecesSize(files.pieces))
      assert.match(await attempt(), /iniciar a instalação/)
      assert.ok(asked.length > 0 && asked.every(item => item === files.changes.pack), asked.join())

      // With an order in the kitchen, the finished download waits for a person.
      const menu = await (await fetch(pc.address + "/api/menu", { headers })).json(), now = new Date().toISOString()
      const item = menu.items.find((p: { station: string; groups: string[] }) => p.station === "Fryer" && !p.groups.length), id = randomUUID()
      const sent = await fetch(pc.address + "/api/orders", { method: "POST", headers, body: JSON.stringify({ id, menuVersion: menu.version, customer: "Teste", orderType: "Pickup", createdAt: now, promisedAt: now, status: "new", source: "Counter",
        total: item.base, lines: [{ productId: item.id, name: item.name, id: randomUUID(), quantity: 1, stations: [item.station], changes: {} }] }) })
      assert.equal(sent.status, 201, await sent.text())
      await call("", { version: good })
      let view: UpdateView = await call("")
      for (let i = 0; i < 200 && view.phase !== "waiting"; i++) { await wait(100); view = await call("") }
      assert.deepEqual([view.phase, view.activity], ["waiting", { orders: 1, charges: 0 }])
      assert.match((await call("", { version: good })).error, /já está em andamento/)
      assert.equal((await call("/install", {})).phase, "installing")
      for (let i = 0; i < 200 && (await call("")).phase !== "idle"; i++) await wait(100)
      assert.match((await call("")).last.problem, /iniciar a instalação/)
      assert.match((await call("/install", {})).error, /não está esperando/)
      await pc.query(`UPDATE "Order" SET "canceledAt" = now()`)

      pack = Buffer.alloc(pack.length)
      assert.match(await attempt(), /iniciar a instalação/)
      assert.equal(asked.at(-1), files.file)
      assert.equal(await pc.health(), old)
    } finally { site.close() }
  })

  test("a database left open by a crash is closed before its files are copied", async test => {
    const pc = await computer(test)
    pc.start()
    for (let i = 0; i < 300 && await pc.health() !== old; i++) await wait(100)
    await pc.query('CREATE TABLE "Late" (id int)')
    // The launcher and server die; PostgreSQL stays.
    execFileSync(join(windows, "System32", "taskkill.exe"), ["/PID", String(pc.service!.pid), "/T", "/F"], { stdio: "ignore" })
    while (pc.service) await wait(50)
    if (pc.postgres("status") !== 0) assert.equal(pc.postgres("-w", "-l", join(pc.home, "x.log"), "-o", "-p " + new URL(pc.address).port.replace(/0$/, "5"), "start"), 0)
    let open: number | null = null
    pc.cutAt = verb => { if (verb === "close") open = pc.postgres("status"); return false }
    const { code, output } = await pc.run(broken, "install")
    assert.equal(code, 1)
    assert.match(output, /0\.0\.1 voltou/)
    assert.equal(open, 3, "PostgreSQL was closed before the copy")
    await pc.settled(old)
    assert.equal((await pc.query('SELECT count(*)::int AS n FROM "Late"'))[0].n, 0, "the last changes came back too")
  })
})
