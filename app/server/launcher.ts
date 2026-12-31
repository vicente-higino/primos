// Runs the Windows package: creates or starts its private PostgreSQL, applies migrations and serves Primos.
// Usage: Primos.cmd [stop], or "service" from PrimosService.exe. Data lives in PRIMOS_HOME, outside the version folder, so updates never replace it.
import { execFileSync, fork, spawnSync, type ChildProcess } from "node:child_process"
import { createHash, randomBytes } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { connect, createServer } from "node:net"
import { delimiter, join, resolve } from "node:path"
import pg from "pg"
import { appDirectory, portTaken, version } from "./paths.ts"

const home = resolve(process.env.PRIMOS_HOME ?? join(process.env.ProgramData ?? "C:\\ProgramData", "Primos"))
const programs = join(appDirectory, "..", "pgsql", "bin")
const cluster = join(home, "pg17")
// By full path: other tools on PATH, such as Git's, carry programs with the same names.
const system = join(process.env.SystemRoot ?? "C:\\Windows", "System32")
const configFile = join(home, "config.json")
/** The same content again. It holds the only passwords of the database, and a damaged disk may spoil one file. */
const spareFile = join(home, "config-2.json")
const pipe = "\\\\.\\pipe\\primos-" + createHash("sha256").update(home.toLowerCase()).digest("hex").slice(0, 16)
type Config = { apiPort: number; databasePort: number; databasePassword: string; adminPassword: string }

function run(program: string, args: string[], env = process.env) {
  // pg_ctl's server would inherit a pipe and keep this call waiting, so output goes nowhere.
  const result = spawnSync(join(programs, program + ".exe"), args, { env, windowsHide: true, stdio: "ignore" })
  if (result.error) throw result.error
  return result.status
}

/** Read by the installer, which waits longer for slow work than for a server that does not answer, and names what failed. */
function stage(name: "database" | "copy" | "migration" | "server") {
  try { writeFileSync(join(home, "start-stage.txt"), version + " " + name) } catch { /* A full disk must not be what stops Primos. */ }
}

// Tests start several launchers at once, each inside a block of its own (tests/package-ports.ts).
const testPorts = process.env.PRIMOS_TEST === "1" ? Number(process.env.PRIMOS_TEST_PORTS) || 0 : 0
const webPorts = testPorts || 3001
// Windows lends ports from 49152 up to any program that opens a connection, so the database looks below them.
const databasePorts = testPorts ? testPorts + 50 : 15440

async function isFree(port: number) {
  // Try every interface: a server on 0.0.0.0 does not stop Windows from also binding 127.0.0.1.
  const taken = await new Promise<boolean>(done => {
    const socket = connect({ port, host: "127.0.0.1" })
    socket.once("connect", () => { socket.destroy(); done(true) })
    socket.once("error", () => done(false))
  })
  return !taken && new Promise<boolean>(done => {
    const probe = createServer().once("error", () => done(false))
    probe.listen(port, "127.0.0.1", () => probe.close(() => done(true)))
  })
}

async function freePort(from: number): Promise<number> {
  for (let port = from; port < from + 100; port++) if (await isFree(port)) return port
  throw new Error("Nenhuma porta livre a partir de " + from + ".")
}

/** The folder holds passwords and customer data, and ProgramData is readable by every Windows user by default. */
function restrictHome() {
  const user = /S-1-[\d-]+/.exec(execFileSync(join(system, "whoami.exe"), ["/user", "/fo", "csv", "/nh"], { encoding: "utf8", windowsHide: true }))![0]
  execFileSync(join(system, "icacls.exe"), [home, "/inheritance:r", "/grant:r",
    ...["S-1-5-18", "S-1-5-32-544", user].map(sid => `*${sid}:(OI)(CI)F`)], { windowsHide: true, stdio: "ignore" })
}

/** Written beside and moved into place, so a power cut never leaves half a file with the passwords. */
function saveConfig(config: Config) {
  for (const file of [configFile, spareFile]) {
    writeFileSync(file + ".new", JSON.stringify(config, null, 2), { flush: true })
    renameSync(file + ".new", file)
  }
}

/** Null for a file that is missing or damaged. */
function readConfig(file: string): Config | null {
  try {
    const saved = JSON.parse(readFileSync(file, "utf8")) as Partial<Config> | null
    const port = (value: unknown) => Number.isInteger(value) && Number(value) > 0 && Number(value) < 65_536
    return saved && port(saved.apiPort) && port(saved.databasePort) && saved.databasePassword && saved.adminPassword ? saved as Config : null
  } catch { return null }
}

async function configure(): Promise<Config> {
  if (existsSync(configFile) || (existsSync(cluster) && readConfig(spareFile))) {
    const saved = readConfig(configFile), config = saved ?? readConfig(spareFile)
    if (!config) throw new Error(`O arquivo ${configFile} está danificado e não há outro igual. Nada foi alterado. Guarde esta pasta e recupere uma cópia de segurança.`)
    if (!saved) console.log("O arquivo config.json estava danificado ou faltando. Usando o outro exemplar.")
    // Installations from before the second file get theirs here.
    if (!saved || JSON.stringify(readConfig(spareFile)) !== JSON.stringify(config)) saveConfig(config)
    return config
  }
  // The service host may already have written its log, and a first start may have been cut short.
  if (existsSync(home) && readdirSync(home).some(name => !["logs", "config.json.new", "config-2.json.new"].includes(name)))
    throw new Error(`${home} tem arquivos, mas não config.json. Nada foi alterado.`)
  mkdirSync(home, { recursive: true })
  restrictHome()
  const secret = () => randomBytes(32).toString("hex")
  const config = { apiPort: await freePort(webPorts), databasePort: await freePort(databasePorts), databasePassword: secret(), adminPassword: secret() }
  saveConfig(config)
  return config
}

/** Returns the port in use. It can differ from the configured one for this run only, so an earlier version still finds its own. */
async function startDatabase(config: Config, stopping: () => boolean) {
  if (!existsSync(cluster)) {
    // Only a first start creates a database. Anything saved before means the restaurant's own is out of place.
    if (readdirSync(home).some(name => ["backups", "settings.key"].includes(name) || (name.startsWith("pg17.") && name !== "pg17.new")))
      throw new Error(`A base de dados não está em ${cluster}, mas esta pasta já foi usada. Nada foi alterado.`)
    // Build beside the final folder: an interrupted first start leaves nothing that looks finished.
    const unfinished = cluster + ".new", passwordFile = join(home, "initdb.tmp")
    rmSync(unfinished, { recursive: true, force: true })
    writeFileSync(passwordFile, config.adminPassword)
    try {
      if (run("initdb", ["-D", unfinished, "-U", "postgres", "--auth=scram-sha-256", "--pwfile=" + passwordFile,
        "--encoding=UTF8", "--locale=C", "--set", "listen_addresses=127.0.0.1", "--set", "port=" + config.databasePort]) !== 0)
        throw new Error("Não foi possível criar a base de dados.")
    } finally { rmSync(passwordFile, { force: true }) }
    renameSync(unfinished, cluster)
  }
  const active = () => run("pg_ctl", ["-D", cluster, "status"]) === 0
  // After a power cut PostgreSQL first repairs its files, and stopping it then would only start the repair over.
  async function waitUntilOpen() {
    for (const limit = Date.now() + 30 * 60_000; !stopping() && active() && Date.now() < limit;) {
      try {
        const port = Number(readFileSync(join(cluster, "postmaster.pid"), "utf8").split("\n")[3])
        const client = new pg.Client({ host: "127.0.0.1", port, user: "postgres", password: config.adminPassword, database: "postgres" })
        client.on("error", () => {})
        await client.connect()
        await client.end()
        return port
      } catch (error) {
        // 57P03: starting up. The others: not listening yet, or ending.
        if (!["57P03", "ECONNREFUSED", "ENOENT"].includes((error as { code?: string }).code ?? "")) throw error
        await new Promise(done => setTimeout(done, 500))
      }
    }
  }
  // Still running after a crash of this launcher: keep using it.
  if (active()) {
    const port = await waitUntilOpen()
    if (port) return port
  }
  // One log file per weekday, reused the next week, in pg17/log. postgres.log only receives start failures.
  const logging = "-c logging_collector=on -c log_filename=postgresql-%a.log -c log_truncate_on_rotation=on -c log_rotation_age=1d -c log_rotation_size=0"
  const start = (port: number) =>
    run("pg_ctl", ["-D", cluster, "-l", join(home, "postgres.log"), "-w", "-t", process.env.PRIMOS_DATABASE_WAIT ?? "120", "-o", logging + " -p " + port, "start"]) === 0
  if (start(config.databasePort)) return config.databasePort
  // Another program may hold the port, as after an update that had the database stopped. Still active means only slow, and
  // is asked again before each try: on a busy computer PostgreSQL may show up only after the first question.
  for (let tries = 0, from = databasePorts; tries < 3 && !stopping(); tries++) {
    if (active()) {
      console.log("A base de dados está demorando para abrir. Aguardando.")
      const port = await waitUntilOpen()
      if (port) return port
      continue
    }
    // A port seen free can be taken before PostgreSQL opens it, so more than one is tried.
    const other = await freePort(from)
    if (start(other)) {
      console.log(`A base de dados não abriu na porta ${config.databasePort}. Usando a porta ${other}.`)
      return other
    }
    from = other + 1
  }
  throw new Error("A base de dados não iniciou. Veja " + join(home, "postgres.log") + " e " + join(cluster, "log"))
}

const stopDatabase = () => { run("pg_ctl", ["-D", cluster, "-m", "fast", "-w", "stop"]) }

async function prepareDatabase(config: Config, port: number, env: NodeJS.ProcessEnv) {
  const server = { host: "127.0.0.1", port }
  const admin = new pg.Client({ ...server, user: "postgres", password: config.adminPassword, database: "postgres" })
  await admin.connect()
  try {
    // The password is generated above and hexadecimal, so it is safe inside the statement.
    if (!(await admin.query("SELECT 1 FROM pg_roles WHERE rolname = 'primos'")).rowCount)
      await admin.query(`CREATE ROLE primos LOGIN PASSWORD '${config.databasePassword}'`)
    if (!(await admin.query("SELECT 1 FROM pg_database WHERE datname = 'primos'")).rowCount)
      await admin.query("CREATE DATABASE primos OWNER primos")
  } finally { await admin.end() }

  const included = readdirSync(join(appDirectory, "prisma", "migrations"), { withFileTypes: true })
    .filter(entry => entry.isDirectory()).map(entry => entry.name)
  const client = new pg.Client({ ...server, user: "primos", password: config.databasePassword, database: "primos" })
  await client.connect()
  let applied: string[] = [], unfinished: string[] = []
  try {
    if ((await client.query(`SELECT to_regclass('"_prisma_migrations"') AS name`)).rows[0].name) {
      const rows: { name: string; finished: boolean }[] = (await client.query(
        'SELECT DISTINCT migration_name AS name, finished_at IS NOT NULL AS finished FROM "_prisma_migrations" WHERE rolled_back_at IS NULL')).rows
      applied = rows.filter(row => row.finished).map(row => row.name)
      unfinished = rows.filter(row => !row.finished && included.includes(row.name)).map(row => row.name)
    }
  } finally { await client.end() }
  if (applied.some(name => !included.includes(name)))
    throw new Error(`A base foi atualizada por uma versão mais nova que a ${version}. Nada foi alterado.`)
  if (included.every(name => applied.includes(name))) return

  const node = (...args: string[]) => spawnSync(process.execPath, args, { cwd: appDirectory, env, windowsHide: true, encoding: "utf8" })
  const label = "before-" + version.replaceAll(".", "-")
  if (applied.length) {
    stage("copy")
    const backup = node("scripts/db-backup.ts", label)
    if (backup.status !== 0) throw new Error("A cópia antes da atualização falhou. Nada foi alterado.\n" + backup.stderr)
    console.log(backup.stdout.trim())
  }
  stage("migration")
  // Each migration is one transaction: one cut in the middle changed nothing, but Prisma refuses to go on until told so.
  for (const name of unfinished) node("node_modules/prisma/build/index.js", "migrate", "resolve", "--rolled-back", name)
  const migration = node("node_modules/prisma/build/index.js", "migrate", "deploy")
  if (migration.status === 0) return
  // Windows starts a failing version again and again. One copy of what came before is enough, or they would push out the others.
  const folder = join(home, "backups")
  const repeated = existsSync(folder) ? readdirSync(folder).filter(name => name.endsWith(`-${label}.dump`)).sort().slice(1) : []
  for (const name of repeated) rmSync(join(folder, name))
  throw new Error("A atualização da base falhou.\n" + migration.stdout + migration.stderr)
}

/** The web port was free when Primos was installed. Another program may have taken it since. */
async function openWebPort(config: Config) {
  // The server of a launcher that was cut off needs a moment to close.
  for (const limit = Date.now() + 15_000; Date.now() < limit; await new Promise(done => setTimeout(done, 500)))
    if (await isFree(config.apiPort)) return
  await changeWebPort(config)
}

async function changeWebPort(config: Config) {
  const usual = config.apiPort
  // Kept from now on, so the address does not change at every start.
  config.apiPort = await freePort(webPorts)
  saveConfig(config)
  console.log(`A porta ${usual} está em uso por outro programa. O endereço deste computador agora usa a porta ${config.apiPort}.`)
}

/**
 * The server goes on without its database, answering every request with an error, and Windows sees nothing wrong. Ending
 * here makes Windows start everything again, and PostgreSQL repairs its files. Watches the program itself, not its
 * answers: a busy or recovering database is not a lost one.
 */
function watchDatabase(lost: () => void) {
  let missed = 0
  const timer = setInterval(() => {
    let alive = false
    try {
      process.kill(Number(readFileSync(join(cluster, "postmaster.pid"), "utf8").split("\n")[0]), 0)
      alive = true
    } catch (error) { alive = (error as NodeJS.ErrnoException).code === "EPERM" }
    missed = alive ? 0 : missed + 1
    if (missed === 2) lost()
  }, 5000)
  return () => clearInterval(timer)
}

/** Reports the address once the server really answers, not when its process starts. */
async function announce(server: ChildProcess, address: string) {
  while (server.exitCode === null && server.connected) {
    const answered = await fetch(address + "/api/health").then(response => response.ok, () => false)
    if (answered) return console.log("Pronto: " + address)
    await new Promise(done => setTimeout(done, 200))
  }
}

async function serve() {
  let child: ChildProcess | undefined
  let stopping = false
  const waiting: (() => void)[] = []
  const stop = () => {
    if (stopping) return
    stopping = true
    if (!child?.connected) return
    child.send("stop")
    // Open requests get ten seconds. PostgreSQL rolls back whatever is still unfinished.
    setTimeout(() => child?.kill(), 10_000).unref()
  }
  // The pipe is both the single-instance lock and the way to ask a running Primos to stop.
  const control = createServer(socket => {
    socket.on("error", () => {})
    socket.once("data", () => { waiting.push(() => socket.end("stopped")); stop() })
  })
  await new Promise<void>((ready, fail) => {
    control.once("error", (error: NodeJS.ErrnoException) =>
      fail(error.code === "EADDRINUSE" ? new Error("O Primos já está aberto neste computador.") : error))
    control.listen(pipe, ready)
  })
  process.on("SIGINT", stop)
  process.on("SIGBREAK", stop)
  // The Windows service holds this input open. It closes to ask for a stop, or when the service itself dies.
  if (process.argv[2] === "service") process.stdin.on("error", stop).on("end", stop).resume()
  let started = false
  try {
    console.log(`Primos ${version} · ${home}`)
    const config = await configure()
    started = true
    stage("database")
    const databasePort = await startDatabase(config, () => stopping)
    const env = {
      ...process.env, PRIMOS_HOME: home, PATH: programs + delimiter + process.env.PATH, CHECKPOINT_DISABLE: "1",
      // Prisma's config loader would cache inside the program folder, which the service account cannot write.
      JITI_FS_CACHE: "false",
      // Named outright, or Prisma prepares a download folder there too.
      PRISMA_SCHEMA_ENGINE_BINARY: join(appDirectory, "node_modules", "@prisma", "engines", "schema-engine-windows.exe"),
      DATABASE_URL: `postgresql://primos:${config.databasePassword}@127.0.0.1:${databasePort}/primos`,
      API_HOST: "127.0.0.1",
    } as NodeJS.ProcessEnv
    if (!stopping) await prepareDatabase(config, databasePort, env)
    if (!stopping) await openWebPort(config)
    stage("server")
    // Only the server knows whether it got the port: another program can take it after the check above.
    for (let tries = 0; !stopping; tries++) {
      env.API_PORT = String(config.apiPort)
      // Not the input: this process is waiting on that pipe, and Windows would block a child that opens it too.
      const running = child = fork(join(appDirectory, "server", "service.ts"), { cwd: appDirectory, env, stdio: ["ignore", "inherit", "inherit", "ipc"] })
      void announce(running, `http://127.0.0.1:${config.apiPort}`)
      let databaseLost = false
      const unwatch = watchDatabase(() => {
        databaseLost = true
        // Without its database there is nothing left to save, and an orderly stop would hide that something went wrong.
        running.kill()
      })
      const code = await new Promise<number | null>((done, fail) => { running.once("exit", done); running.once("error", fail) }).finally(unwatch)
      if (!stopping && databaseLost) throw new Error("A base de dados parou. O Primos vai abrir de novo.")
      if (!stopping && code === portTaken && tries < 5) await changeWebPort(config)
      else if (!stopping) throw new Error("O servidor parou sozinho (código " + code + ").")
    }
  } finally {
    if (started && existsSync(cluster)) stopDatabase()
    for (const reply of waiting) reply()
    control.close()
    process.stdin.destroy()
  }
}

function requestStop() {
  return new Promise<void>((done, fail) => {
    const socket = connect(pipe, () => socket.write("stop"))
    socket.once("error", (error: NodeJS.ErrnoException) => error.code === "ENOENT" ? done() : fail(error))
    socket.once("close", () => done())
    socket.resume()
  })
}

try {
  if (process.argv[2] === "stop") await requestStop()
  else await serve()
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}
