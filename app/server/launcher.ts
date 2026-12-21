// Runs the Windows package: creates or starts its private PostgreSQL, applies migrations and serves Primos.
// Usage: Primos.cmd [stop], or "service" from PrimosService.exe. Data lives in PRIMOS_HOME, outside the version folder, so updates never replace it.
import { execFileSync, fork, spawnSync, type ChildProcess } from "node:child_process"
import { createHash, randomBytes } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { connect, createServer } from "node:net"
import { delimiter, join, resolve } from "node:path"
import pg from "pg"
import { appDirectory, version } from "./paths.ts"

const home = resolve(process.env.PRIMOS_HOME ?? join(process.env.ProgramData ?? "C:\\ProgramData", "Primos"))
const programs = join(appDirectory, "..", "pgsql", "bin")
const cluster = join(home, "pg17")
// By full path: other tools on PATH, such as Git's, carry programs with the same names.
const system = join(process.env.SystemRoot ?? "C:\\Windows", "System32")
const configFile = join(home, "config.json")
const pipe = "\\\\.\\pipe\\primos-" + createHash("sha256").update(home.toLowerCase()).digest("hex").slice(0, 16)
type Config = { apiPort: number; databasePort: number; databasePassword: string; adminPassword: string }

function run(program: string, args: string[], env = process.env) {
  // pg_ctl's server would inherit a pipe and keep this call waiting, so output goes nowhere.
  const result = spawnSync(join(programs, program + ".exe"), args, { env, windowsHide: true, stdio: "ignore" })
  if (result.error) throw result.error
  return result.status
}

// Windows lends ports from 49152 up to any program that opens a connection, so the database looks below them.
const databasePorts = 15440

async function freePort(from: number): Promise<number> {
  // Try every interface: a server on 0.0.0.0 does not stop Windows from also binding 127.0.0.1.
  for (let port = from; port < from + 100; port++) {
    const taken = await new Promise<boolean>(done => {
      const socket = connect({ port, host: "127.0.0.1" })
      socket.once("connect", () => { socket.destroy(); done(true) })
      socket.once("error", () => done(false))
    })
    if (taken) continue
    const free = await new Promise<boolean>(done => {
      const probe = createServer().once("error", () => done(false))
      probe.listen(port, "127.0.0.1", () => probe.close(() => done(true)))
    })
    if (free) return port
  }
  throw new Error("Nenhuma porta livre a partir de " + from + ".")
}

/** The folder holds passwords and customer data, and ProgramData is readable by every Windows user by default. */
function restrictHome() {
  const user = /S-1-[\d-]+/.exec(execFileSync(join(system, "whoami.exe"), ["/user", "/fo", "csv", "/nh"], { encoding: "utf8", windowsHide: true }))![0]
  execFileSync(join(system, "icacls.exe"), [home, "/inheritance:r", "/grant:r",
    ...["S-1-5-18", "S-1-5-32-544", user].map(sid => `*${sid}:(OI)(CI)F`)], { windowsHide: true, stdio: "ignore" })
}

async function configure(): Promise<Config> {
  if (existsSync(configFile)) return JSON.parse(readFileSync(configFile, "utf8"))
  // The service host may already have written its log.
  if (existsSync(home) && readdirSync(home).some(name => name !== "logs"))
    throw new Error(`${home} tem arquivos, mas não config.json. Nada foi alterado.`)
  mkdirSync(home, { recursive: true })
  restrictHome()
  const secret = () => randomBytes(32).toString("hex")
  const config = { apiPort: await freePort(3001), databasePort: await freePort(databasePorts), databasePassword: secret(), adminPassword: secret() }
  writeFileSync(configFile, JSON.stringify(config, null, 2), { flag: "wx" })
  return config
}

/** Returns the port in use. It can differ from the configured one for this run only, so an earlier version still finds its own. */
async function startDatabase(config: Config) {
  if (!existsSync(cluster)) {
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
  // Still running after a crash of this launcher: keep using it.
  const active = () => run("pg_ctl", ["-D", cluster, "status"]) === 0
  if (active()) return Number(readFileSync(join(cluster, "postmaster.pid"), "utf8").split("\n")[3])
  // One log file per weekday, reused the next week, in pg17/log. postgres.log only receives start failures.
  const logging = "-c logging_collector=on -c log_filename=postgresql-%a.log -c log_truncate_on_rotation=on -c log_rotation_age=1d -c log_rotation_size=0"
  const start = (port: number) =>
    run("pg_ctl", ["-D", cluster, "-l", join(home, "postgres.log"), "-w", "-t", "120", "-o", logging + " -p " + port, "start"]) === 0
  if (start(config.databasePort)) return config.databasePort
  // Another program may hold the port, as after an update that had the database stopped. Still active means only slow.
  if (!active()) {
    const other = await freePort(databasePorts)
    if (start(other)) {
      console.log(`A base de dados não abriu na porta ${config.databasePort}. Usando a porta ${other}.`)
      return other
    }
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
  let applied: string[] = []
  try {
    if ((await client.query(`SELECT to_regclass('"_prisma_migrations"') AS name`)).rows[0].name)
      applied = (await client.query('SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL'))
        .rows.map(row => row.migration_name)
  } finally { await client.end() }
  if (applied.some(name => !included.includes(name)))
    throw new Error(`A base foi atualizada por uma versão mais nova que a ${version}. Nada foi alterado.`)
  if (included.every(name => applied.includes(name))) return

  const node = (...args: string[]) => spawnSync(process.execPath, args, { cwd: appDirectory, env, windowsHide: true, encoding: "utf8" })
  if (applied.length) {
    const backup = node("scripts/db-backup.ts", "before-" + version.replaceAll(".", "-"))
    if (backup.status !== 0) throw new Error("A cópia antes da atualização falhou. Nada foi alterado.\n" + backup.stderr)
    console.log(backup.stdout.trim())
  }
  const migration = node("node_modules/prisma/build/index.js", "migrate", "deploy")
  if (migration.status !== 0) throw new Error("A atualização da base falhou.\n" + migration.stdout + migration.stderr)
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
    const databasePort = await startDatabase(config)
    const env = {
      ...process.env, PRIMOS_HOME: home, PATH: programs + delimiter + process.env.PATH, CHECKPOINT_DISABLE: "1",
      // Prisma's config loader would cache inside the program folder, which the service account cannot write.
      JITI_FS_CACHE: "false",
      // Named outright, or Prisma prepares a download folder there too.
      PRISMA_SCHEMA_ENGINE_BINARY: join(appDirectory, "node_modules", "@prisma", "engines", "schema-engine-windows.exe"),
      DATABASE_URL: `postgresql://primos:${config.databasePassword}@127.0.0.1:${databasePort}/primos`,
      API_HOST: "127.0.0.1", API_PORT: String(config.apiPort),
    }
    await prepareDatabase(config, databasePort, env)
    if (!stopping) {
      // Not the input: this process is waiting on that pipe, and Windows would block a child that opens it too.
      const running = child = fork(join(appDirectory, "server", "service.ts"), { cwd: appDirectory, env, stdio: ["ignore", "inherit", "inherit", "ipc"] })
      void announce(running, `http://127.0.0.1:${config.apiPort}`)
      const code = await new Promise<number | null>((done, fail) => { running.once("exit", done); running.once("error", fail) })
      if (!stopping) throw new Error("O servidor parou sozinho (código " + code + ").")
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
